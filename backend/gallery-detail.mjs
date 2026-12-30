// One item's detail: its models, related pictures and what Reminique reads of it.
// Part of the Gallery service (gallery.mjs), split out by what it does. It gets only what it uses; live holds the
// service's values that change while it runs, read when they are used.
import { GALLERY_METADATA_REVISION, galleryMetadataRevision, generationModelReferences, normalizeCachedGeneration } from './gallery-metadata.mjs';
import { decodeGalleryMetadata } from './gallery-metadata-codec.mjs';
import { galleryAssetSummary as dto, workflowPresence } from './gallery-records.mjs';
import { filterGenerationModelRelations } from './gallery-model-relations.mjs';
import { promises as fs } from 'node:fs';
import { hashMatch, kindMatch, matchedHash, modelHashes, nameMatch, referenceHashes, strongHash, uniqueFilenameMatch } from './resource-evidence.mjs';
import { normalizeCachedMusicSettings } from './gallery-audio.mjs';
import { isAudio } from './gallery-media-types.mjs';
import { normalizeGalleryTags } from './gallery-tags.mjs';
import path from 'node:path';
import { blendOfPrompt } from '../shared/model-blend.js';
import { galleryModelCheck } from './gallery-relations-index.mjs';
import { imageModelReader } from './reminique-image-knowledge.mjs';
import { savedGeneration } from './reminique-recovery.mjs';
import { generationArchive, pictureKnowledge } from './reminique-knowledge.mjs';
import { productionCandidate, editReceipts, recordedEdits } from './reminique-production.mjs';
import { fileSignature as signature, pathKey as key } from './file-paths.mjs';
import { failure, json, metadataRevisionSql, now } from './gallery-common.mjs';

export function createGalleryDetail({db,readImageForEdit,enqueuePreparation,library,localFilenameAnswer,localFilenameAnswersFor,modelLinks,openFile,preparationProgress,productionStatus,readMetadata,refreshCharacterLinks,refreshProductionLinks,refreshRelationCatalog,relationIndex,resolveResources,row,schedulePreparation,scheduleRelations,scheduleSearch,searchIndex,live}){
  async function fallbackRelations(references){
    if(!library?.listModels)return references.map(reference=>({reference,candidates:[],remote:null,status:'unresolved'}));
    const models=[];let offset=0;while(models.length<250000){const page=await library.listModels({offset,limit:120});models.push(...page.items);offset+=page.items.length;if(offset>=page.total||!page.items.length)break;}
    const available=models.filter(m=>m.availability==='available').map(m=>({...m,values:modelHashes(m)}));
    return references.map(reference=>{
      const local=available.filter(m=>kindMatch(reference,m)),hashes=referenceHashes(reference,local),named=uniqueFilenameMatch(reference,local);
      // Without a provider resolver, external IDs cannot be checked. Never
      // silently override them (or a conflicting hash) with a filename match.
      const external=['air','url','modelId','versionId','fileId'].some(key=>reference[key]!=null&&reference[key]!=='');
      const hasHash=!!reference.hash||!!reference.hashes?.length||!!reference.hashes&&Object.keys(reference.hashes).length>0;
      const candidates=external?[]:local.flatMap(m=>{
        if(hashMatch(hashes,m.values)){const evidence=matchedHash(hashes,m.values);return [{id:m.id,name:m.name,confidence:strongHash(evidence)?'exact':'candidate',basis:evidence.algorithm}];}
        if(hasHash||!nameMatch(reference.name,m))return [];
        // The same file name is offered; it is the model only once the user has said so.
        const mine=named?.id===m.id,said=mine?localFilenameAnswer?.(reference,m.id):null,answered=said?.choice||'';
        if(answered==='refused')return [];
        return [{id:m.id,name:m.name,confidence:answered==='confirmed'?'resource':'candidate',basis:answered==='confirmed'?'filename · confirmed by user':'filename',...(mine&&answered!=='confirmed'?{offer:true}:{})}];
      });
      return{reference,candidates,remote:null,status:candidates.some(c=>['exact','resource'].includes(c.confidence))?'matched':candidates.length?'candidate':'unresolved'};
    });
  }
  async function relatedImages(modelId,{limit=24,offset=0,productionScope,characterScope}={}){
    if(live.closed)throw failure(503,'Gallery is closed.');
    if(typeof modelId!=='string'||!modelId||modelId.length>256)throw failure(404,'The model could not be found.');
    limit=Number(limit);offset=Number(offset);
    if(!Number.isSafeInteger(limit)||limit<1||limit>120||!Number.isSafeInteger(offset)||offset<0)throw failure(400,'The related image page range is invalid.');
    if(!library?.getModel)throw failure(503,'The model library is unavailable.');
    const model=await library.getModel(modelId);if(!model)throw failure(404,'The model could not be found.');
    const productionState=await refreshProductionLinks();
    await refreshCharacterLinks();
    refreshRelationCatalog();scheduleRelations();
    const coverage={indexedImages:db.prepare('SELECT COUNT(*) AS n FROM images').get().n,metadataReadImages:db.prepare(`SELECT COUNT(*) AS n FROM images WHERE metadata_signature<>'' AND metadata_revision=${metadataRevisionSql()} AND metadata_signature=signature`).get().n};
    const result=relationIndex.forModel(modelId,{limit,offset,productionScope,characterScope}),items=[];
    // Relations are a prepared catalog view. Watchers invalidate changed files;
    // opening original media still performs the strict filesystem checks.
    // Never walk/stat every matching original merely to paint one result page.
    if(model.availability==='available'){
      const read=db.prepare(`SELECT i.id,i.source_id,i.relative_path,i.file,i.folder,i.format,i.size,i.modified,i.signature,i.metadata_signature,i.thumbnail_signature,i.metadata_revision,i.availability,i.width,i.height,i.favorite,i.summary,p.metadata_state,p.thumbnail_state,s.name AS source_name,s.status AS source_status FROM images i JOIN sources s ON s.id=i.source_id LEFT JOIN preparation p ON p.image_id=i.id WHERE i.id=?`);
      for(const link of result.items){const r=read.get(link.imageId);if(!r||r.availability!=='available'||r.source_status==='error')continue;const item=dto(r);items.push({...item,confidence:link.confidence,basis:link.basis,stale:item.stale||link.stale});}
    }
    return{items,total:model.availability==='available'?result.total:0,coverage,limit,offset,relationIndex:result.index,...productionStatus(productionState)};
  }
  // A knowledge lookup must not run the detail page's metadata repair,
  // remote resolution, summary writes or search queue maintenance.
  async function reminiquePicture(id,excluded,signal,experience,{preview=false,cachedExamples,readTests}={}){
    signal?.throwIfAborted();
    if(live.closed)throw failure(503,'Gallery is closed.');
    if(excluded.has(id))throw failure(409,'The picture changed.');
    const r=row(id);
    if(r.availability!=='available'||r.source_status!=='ready'||r.metadata_signature!==r.signature||
      r.metadata_revision!==galleryMetadataRevision(r.format))throw failure(409,'The picture index is updating.');
    const checked=await openFile(r);
    await checked.handle.close();
    signal?.throwIfAborted();
    if(live.closed)throw failure(503,'Gallery is closed.');
    const current=row(id);
    if(current.signature!==r.signature||current.file!==r.file||current.relative_path!==r.relative_path||
      current.source_path!==r.source_path||current.metadata!==r.metadata||current.source_status!=='ready'||
      current.availability!=='available'||current.metadata_signature!==r.signature||
      current.metadata_revision!==r.metadata_revision||excluded.has(id))throw failure(409,'The picture changed.');
    const indexed=relationIndex.forImage(id);
    const cached=decodeGalleryMetadata(current.metadata);
    if(indexed?.state!=='ready'||indexed.stale||!Array.isArray(indexed.relations)||
      !Array.isArray(cached?.references)||!Array.isArray(cached?.parameters))
      throw failure(409,'The picture index is updating.');
    const metadata=normalizeCachedGeneration(cached,{filename:current.file});
    const annotation=json(current.annotation,null);
    if (preview) {
      const recovery=savedGeneration(metadata,current.file,annotation);
      if (!recovery) throw failure(409,'The generation candidate changed.');
      return {prompt:recovery.prompt};
    }
    const post=db.prepare('SELECT provenance FROM gallery_image_postprocessing WHERE image_id=? AND signature=?').get(id,current.signature);
    const picture={id,file:current.file,width:metadata.width,height:metadata.height,originalMetadata:metadata,
      relations:indexed.relations,postprocessing:json(post?.provenance,null)};
    const makeReader=()=>imageModelReader({getModel:id=>library.getModel(id),localFilenameAnswersFor,matchesCatalog:galleryModelCheck(db)});
    const details=pictureKnowledge({picture,library,db,excluded,experience,reader:makeReader(),cachedExamples,annotation});
    // This cross-file lookup is local to the detail tab. It cannot change
    // pairing votes, the selected picture's settings or draft eligibility.
    if (experience || !readTests) return details;
    try {
      const archive=!post && generationArchive(metadata);
      const receipts=readImageForEdit ? editReceipts(db,id) : [];
      if (!archive && !receipts.length) return details;
      const tests=await readTests();
      if (receipts.length) {
        const edits=await recordedEdits({db,id,signature:current.signature,receipts,readImageForEdit,openFile,row,signal,excluded,tests});
        if (edits.length) details.edits=edits;
      }
      if (!archive) return details;
      const lookup=()=>productionCandidate({db,id,signature:current.signature,archive,reader:makeReader(),excluded,tests});
      signal?.throwIfAborted();
      const candidate=lookup();
      if (candidate) {
        const peer=row(candidate.other.id);
        if (peer.signature!==candidate.other.signature) return details;
        const opened=await openFile(peer);
        await opened.handle.close();
        signal?.throwIfAborted();
        const fresh=lookup();
        if (fresh?.other.id===peer.id && fresh.other.signature===peer.signature) details.production=fresh.info;
      }
    } catch {
      signal?.throwIfAborted(); // Optional evidence must never hide the selected picture.
    }
    return details;
  }

  async function detail(id,{remote=false,_attempt=0}={}){
    if(live.closed)throw failure(503,'Gallery is closed.');
    let r=row(id),damaged=false,metadata=decodeGalleryMetadata(r.metadata);if(!Array.isArray(metadata?.references)||!Array.isArray(metadata?.parameters))metadata=null;
    if(remote){const checked=await openFile(r);await checked.handle.close();if(r.metadata_signature!==r.signature)metadata=null;}
    const requiredRevision=galleryMetadataRevision(r.format),legacyExif=requiredRevision>GALLERY_METADATA_REVISION&&r.metadata_revision<requiredRevision;
    const unread=()=>({status:'not_read',source:'',metadataFormat:'unknown',positive:'',negative:'',parameters:[],references:[],workflow:null,promptGraph:null,keys:[],raw:{},width:r.width,height:r.height});
    if(r.availability==='missing')metadata||=unread();
    else if(!metadata||legacyExif&&r.metadata_signature===r.signature&&r.source_status==='ready'){
      // A video or sound cut short still has its record: the library shows what it knows and says the file is damaged.
      try{metadata=await readMetadata(r);}catch(error){if(error.reasonCode!=='video-decode-failed')throw error;damaged=true;metadata=unread();}
      r=row(id);
    }else if(r.metadata_signature!==r.signature||r.metadata_revision!==requiredRevision){enqueuePreparation(r);schedulePreparation();}
    // Correct legacy presentation/role labels from already-cached evidence.
    // This never reopens an original or requires a full library metadata scan.
    metadata=normalizeCachedGeneration(metadata,{filename:r.file});
    if(isAudio(r.format))metadata=normalizeCachedMusicSettings(metadata);
    const generationReferences=generationModelReferences(metadata);
    const modelLinksRevision=modelLinks.revision(r,generationReferences),linkedReferences=modelLinks.prepare(r,generationReferences);
    let relations;try{relations=resolveResources?await resolveResources(linkedReferences,{remote}):await fallbackRelations(linkedReferences);}catch(e){relations=linkedReferences.map(reference=>({reference,candidates:[],remote:null,status:'error',error:e.message}));}
    relations=modelLinks.decorate(relations);
    if(localFilenameAnswersFor)relations=relations.map(relation=>{const said=relation.userLink?[]:localFilenameAnswersFor(relation.reference).filter(answer=>answer.choice==='refused');return said.length?{...relation,localAnswers:said}:relation;});
    const candidateIds=[...new Set(relations.flatMap(relation=>(relation.candidates||[]).map(candidate=>candidate.id)))];
    const relationModels=candidateIds.length&&library?.listResourceModels?library.listResourceModels():candidateIds.map(id=>library?.getModel?.(id)).filter(Boolean);
    relations=filterGenerationModelRelations(relations,{models:relationModels});
    if(live.closed)throw failure(503,'Gallery is closed.');
    const current=row(id);if(remote&&current.signature!==r.signature)throw failure(409,'The image index changed while reading its details.');
    if(modelLinks.revision(current,generationReferences)!==modelLinksRevision){if(_attempt<1)return detail(id,{_attempt:_attempt+1});throw failure(409,'The image model links changed. Reload the image details.');}
    if(!remote&&_attempt<1&&(current.metadata_signature!==r.metadata_signature||current.metadata_revision!==r.metadata_revision))return detail(id,{_attempt:_attempt+1});
    if(remote){const verified=await openFile(r);await verified.handle.close();}
    const known=relations.filter(relation=>relation.remote),primary=known.find(relation=>['checkpoint','diffusion'].includes(relation.reference.kind))||known[0];
    const previous=json(r.summary,{});
    const civitaiStatus=relations.some(relation=>relation.error)?'error':known.length?(known.length===relations.length?'identified':'partial'):remote?'unresolved':previous.civitaiStatus||'not-checked';
    const summary={metadataSource:metadata.source,metadataStatus:metadata.status,...workflowPresence(metadata),width:metadata.width,height:metadata.height,baseModel:primary?.remote.baseModel||'',modelName:primary?.remote.name||'',referenceCount:metadata.references.length,civitaiStatus,checkedAt:remote?now():previous.checkedAt||primary?.remote.checkedAt||null,...(metadata.video?{video:metadata.video,duration:metadata.video.duration}:{}),...(metadata.audio?{audio:metadata.audio,duration:metadata.audio.duration}:{})};
    const summaryText=JSON.stringify(summary);
    if(!damaged&&current.summary!==summaryText)db.prepare('UPDATE images SET summary=? WHERE id=? AND metadata_signature=? AND metadata_revision=?').run(summaryText,id,r.metadata_signature,r.metadata_revision);
    // Keep annotation edits and newly resolved metadata immediately searchable.
    // An unchanged cached detail must not rewrite its index or aggregate the
    // entire library's preparation counts just because it was opened.
    if(db.prepare("SELECT 1 FROM gallery_search_queue WHERE image_id=? AND state='pending'").get(id)){
      searchIndex.update(id);preparationProgress(current.source_id);scheduleSearch();
    }
    // Resource resolution may yield while another request saves local edits.
    // Read their compact record at publication so tags and effective prompts
    // reflect the latest saved annotation rather than the earlier snapshot.
    const annotation=json(db.prepare('SELECT annotation FROM images WHERE id=?').get(id)?.annotation,{});
    if(Object.hasOwn(annotation,'tags'))annotation.tags=normalizeGalleryTags(annotation.tags);
    const effective={...metadata,...Object.fromEntries(['positive','negative'].filter(k=>typeof annotation[k]==='string').map(k=>[k,annotation[k]]))};
    const blend=blendOfPrompt(metadata.promptGraph);
    const directorFilm=json(db.prepare('SELECT provenance FROM gallery_director_films WHERE image_id=?').get(id)?.provenance,null);
    const mvRecord=db.prepare('SELECT signature,provenance FROM gallery_music_videos WHERE image_id=?').get(id);
    let musicVideo=null;
    if(mvRecord&&current.availability==='available'&&mvRecord.signature===current.signature){
      const filename=path.join(r.source_path,r.relative_path),info=await fs.lstat(filename,{bigint:true}).catch(()=>null);
      if(info?.isFile()&&!info.isSymbolicLink()&&signature(info)===mvRecord.signature&&key(await fs.realpath(filename).catch(()=>''))===key(filename))musicVideo=json(mvRecord.provenance,null);
    }
    const generationTable=isAudio(r.format)?'gallery_music_generations':'gallery_video_generations';
    const savedGeneration=db.prepare(`SELECT signature,generation FROM ${generationTable} WHERE image_id=?`).get(id);let recordedGeneration=null;
    if(savedGeneration&&current.availability==='available'&&savedGeneration.signature===current.signature){
      // A disabled watcher must not let replaced media inherit the old recipe.
      const filename=path.join(r.source_path,r.relative_path),info=await fs.lstat(filename,{bigint:true}).catch(()=>null);
      if(info?.isFile()&&!info.isSymbolicLink()&&signature(info)===savedGeneration.signature&&key(await fs.realpath(filename).catch(()=>''))===key(filename))recordedGeneration=json(savedGeneration.generation);
    }
    const radioGeneration=isAudio(r.format)&&recordedGeneration?.kind==='radio'?recordedGeneration:null;
    const voiceGeneration=isAudio(r.format)&&recordedGeneration?.kind==='voice'?recordedGeneration:null;
    const voiceVideo=!isAudio(r.format)&&recordedGeneration?.kind==='voice-video'?recordedGeneration:null;
    const musicGeneration=isAudio(r.format)&&!radioGeneration&&!voiceGeneration?recordedGeneration:null,videoGeneration=isAudio(r.format)||voiceVideo?null:recordedGeneration;
    if(musicGeneration?.settings)effective.music={...effective.music,settings:structuredClone(musicGeneration.settings)};
    if(radioGeneration?.settings)effective.radio={...effective.radio,settings:structuredClone(radioGeneration.settings)};
    if(voiceGeneration?.settings)effective.voice={kind:'tts',settings:structuredClone(voiceGeneration.settings),source:structuredClone(voiceGeneration.source||null),referenceSource:structuredClone(voiceGeneration.referenceSource||voiceGeneration.source||null)};
    if(voiceGeneration?.name&&!effective.audio?.title)effective.audio={...effective.audio,title:voiceGeneration.name};
    if(voiceVideo)effective.voiceVideo=structuredClone(voiceVideo);
    if(radioGeneration?.name&&!effective.audio?.title)effective.audio={...effective.audio,title:radioGeneration.name};
    const imageRecord=db.prepare('SELECT signature,provenance FROM gallery_image_postprocessing WHERE image_id=?').get(id);let postprocessing=null;
    if(imageRecord?.signature===current.signature&&current.availability==='available'){
      const filename=path.join(r.source_path,r.relative_path),info=await fs.lstat(filename,{bigint:true}).catch(()=>null);
      if(info?.isFile()&&!info.isSymbolicLink()&&signature(info)===imageRecord.signature&&key(await fs.realpath(filename).catch(()=>''))===key(filename))postprocessing=json(imageRecord.provenance,null);
    }
    return{...dto({...current,metadata_signature:r.metadata_signature,metadata_revision:r.metadata_revision,summary:summaryText}),width:metadata.width,height:metadata.height,path:path.join(r.source_path,r.relative_path),sourcePath:r.source_path,metadata:effective,originalMetadata:metadata,...(damaged?{damaged}:{}),...(blend?{blend}:{}),generationReferences,modelLinksRevision,annotation,relations,...(musicVideo?{musicVideo}:{}),...(directorFilm?{directorFilm}:{}),...(videoGeneration?{videoGeneration}:{}),...(voiceVideo?{voiceVideo,audioTrack:voiceVideo.audioTrack}:{}),...(musicGeneration?{musicGeneration}:{}),...(radioGeneration?{radioGeneration}:{}),...(voiceGeneration?{voiceGeneration}:{}),...(postprocessing?{postprocessing}:{}),collections:db.prepare('SELECT collection_id FROM collection_images WHERE image_id=?').all(id).map(x=>x.collection_id)};
  }
  return{get reminiquePicture(){return reminiquePicture;},get detail(){return detail;},get relatedImages(){return relatedImages;},get fallbackRelations(){return fallbackRelations;}};
}
