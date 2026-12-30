// Reads each file's generation details and makes its thumbnail in the background, one at a time.
// Part of the Gallery service (gallery.mjs), split out by what it does. It gets only what it uses; live holds the
// service's values that change while it runs, read when they are used.
import { encodeGalleryMetadata } from './gallery-metadata-codec.mjs';
import { galleryMetadataRevision, normalizeGeneration } from './gallery-metadata.mjs';
import { galleryMediaTypeSql, isAudio, isVideo } from './gallery-media-types.mjs';
import { fileSignature as signature } from './file-paths.mjs';
import { workflowPresence } from './gallery-records.mjs';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { failure, json } from './gallery-common.mjs';

// A video or a sound still being written cannot be read yet: one that changed just now waits a little first.
const SETTLE_MS=4000,RESTING=`${galleryMediaTypeSql('i.')}<>'image' AND i.modified BETWEEN ? AND ?`;

export function createGalleryPreparation({db,deletionSources,metadataJobs,metadataReader,openFile,openImagePreview,preparationDelayMs,preparationIssues,preparationProgress,removingSources,row,scheduleRelations,scheduleSearch,source:sourceRow,thumbnail,videoProcessor,writeProgress,live}){
  let preparationTimer=null,preparationSourceCursor=0;
  async function readMetadata(r,options={}){
    if(live.closed)throw failure(503,'Gallery is closed.');
    if(deletionSources.has(r.source_id))throw failure(409,'This Gallery folder has an active file operation.');
    const task=readMetadataFile(r,options);metadataJobs.set(task,r.source_id);try{return await task;}finally{metadataJobs.delete(task);}
  }
  async function readMetadataFile(r,{background=false}={}){
    const opened=await openFile(r);
    try{
      const metadata=await readOpenedMetadata(r,opened,{background});
      if(signature(await opened.handle.stat({bigint:true}))!==r.signature||live.closed||row(r.id).signature!==r.signature)throw failure(409,'The image changed while reading metadata.');
      publishMetadata(r,metadata);
      scheduleSearch();
      return metadata;
    }finally{await opened.handle.close();}
  }
  async function readOpenedMetadata(r,opened,{background=false}={}){
    if(isVideo(r.format)||isAudio(r.format))return (isAudio(r.format)?videoProcessor.readAudio:videoProcessor.read)(opened.handle,opened.size,{filename:r.file,assertCurrent:async()=>{if(live.closed||signature(await opened.handle.stat({bigint:true}))!==r.signature)throw failure(409,'The video changed while reading metadata.');}});
    const native=await metadataReader.read(opened.handle,opened.size,{filename:r.file},{priority:background?'background':'foreground'});
    if(r.format!=='avif')return native;
    const preview=await openImagePreview(r);if(!preview)return native;
    try{
      const source=await metadataReader.read(preview.handle,preview.size,{}, {priority:background?'background':'foreground'});
      if(signature(await preview.handle.stat({bigint:true}))!==preview.previewSignature)throw failure(409,'The HDR preview changed while reading its generation data.');
      const saved=json(db.prepare('SELECT provenance FROM gallery_image_postprocessing WHERE image_id=?').get(r.id)?.provenance,{});
      // HDR's native graph describes color conversion, not a newly generated
      // image. Recover the preserved creation recipe from the matching SDR
      // preview while retaining the actual AVIF embedded fields for inspection.
      const expected=saved?.originalGeneration,keys=expected&&typeof expected==='object'&&!Array.isArray(expected)?Object.keys(expected):Object.keys(source.raw||{}).filter(name=>name!=='awiw_postprocessing');
      const raw=Object.fromEntries(keys.filter(name=>typeof source.raw?.[name]==='string').map(name=>[name,source.raw[name]]));
      const generation=normalizeGeneration(raw);
      return {...generation,width:native.width,height:native.height,format:native.format,bitDepth:native.bitDepth,
        generationSource:'sdr-preview-original-recipe',sourceGenerationRaw:generation.raw,raw:native.raw,keys:native.keys};
    }finally{await preview.handle.close();}
  }
  function publishMetadata(r,metadata){
    const previous=r.metadata_signature===r.signature?json(r.summary,{}):{};
    const summary={...previous,metadataSource:metadata.source,metadataStatus:metadata.status,...workflowPresence(metadata),width:metadata.width,height:metadata.height,referenceCount:metadata.references.length,civitaiStatus:previous.civitaiStatus||'not-checked',...(metadata.video?{video:metadata.video,duration:metadata.video.duration}: {}),...(metadata.audio?{audio:metadata.audio,duration:metadata.audio.duration}: {})};
    // Compact storage may omit duplicate graph bodies. Publish both presence
    // flags in the same UPDATE so list/presence SQL never has to restore them.
    db.prepare('UPDATE images SET metadata=?,metadata_revision=?,metadata_signature=?,width=?,height=?,summary=? WHERE id=? AND signature=?').run(encodeGalleryMetadata(metadata),galleryMetadataRevision(r.format),r.signature,metadata.width||0,metadata.height||0,JSON.stringify(summary),r.id,r.signature);
    if(metadata.status==='invalid')preparationIssues.record(r.id,r.signature,'metadata',new Error(metadata.error||'The embedded image metadata could not be read.'));
    else if(metadata.status==='unsupported')preparationIssues.record(r.id,r.signature,'metadata',Object.assign(new Error('This image format is not supported by the metadata reader.'),{reasonCode:'metadata-unsupported'}));
    else db.prepare("UPDATE preparation SET metadata_state='ready',metadata_error='',metadata_reason='' WHERE image_id=? AND signature=?").run(r.id,r.signature);
  }
  function schedulePreparation(wait=preparationDelayMs){
    if(live.closed||live.preparing||preparationTimer||deletionSources.size)return;
    const run=()=>{preparationTimer=null;live.preparing=prepareOne().catch(()=>false).then(more=>{live.preparing=null;if(!live.closed&&more)schedulePreparation(more==='later'?1000:undefined);});};
    preparationTimer=wait>0?setTimeout(run,wait):setImmediate(run);preparationTimer.unref?.();
  }
  function clearPreparationTimer(){if(preparationTimer){clearTimeout(preparationTimer);clearImmediate(preparationTimer);preparationTimer=null;}}
  async function prepareOne(){
    if(live.closed||deletionSources.size)return;
    // Direct saves enqueue individual files without scanning the directory.
    // Process only those queued rows. The folder itself remains unscanned.
    const availableSources=db.prepare("SELECT id FROM sources WHERE paused=0 AND status IN ('ready','idle') ORDER BY id").all(),now=Date.now(),fresh=[new Date(now-SETTLE_MS).toISOString(),new Date(now).toISOString()];let next=null;
    for(let i=0;i<availableSources.length;i++){
      const s=availableSources[preparationSourceCursor++%availableSources.length];
      next=db.prepare("SELECT p.image_id FROM preparation p INDEXED BY preparation_metadata_queue JOIN images i ON i.id=p.image_id WHERE p.source_id=? AND p.metadata_state='pending' AND i.availability='available' AND NOT ("+RESTING+") LIMIT 1").get(s.id,...fresh)||db.prepare("SELECT p.image_id FROM preparation p INDEXED BY preparation_thumbnail_queue JOIN images i ON i.id=p.image_id WHERE p.source_id=? AND p.thumbnail_state='pending' AND i.availability='available' AND NOT ("+RESTING+") LIMIT 1").get(s.id,...fresh);
      if(next)break;
    }
    if(!next){
      for(const s of availableSources)preparationProgress(s.id,true);
      const resting=db.prepare("SELECT 1 FROM images i JOIN preparation p ON p.image_id=i.id WHERE i.source_id=? AND i.availability='available' AND (p.metadata_state='pending' OR p.thumbnail_state='pending') AND "+RESTING+' LIMIT 1');
      return availableSources.some(s=>resting.get(s.id,...fresh))?'later':false;
    }
    const r=row(next.image_id);
    // The list knows the time of the last folder read; a file still being written has a later one and waits too.
    if(isVideo(r.format)||isAudio(r.format)){
      const info=await fs.lstat(path.resolve(r.source_path,r.relative_path)).catch(()=>null);
      if(info&&Date.now()-info.mtimeMs>=0&&Date.now()-info.mtimeMs<SETTLE_MS){db.prepare('UPDATE images SET modified=? WHERE id=?').run(info.mtime.toISOString(),r.id);return 'later';}
    }
    const p=json(sourceRow(r.source_id).progress);if(p){p.current=r.file;writeProgress(r.source_id,p);}
    let task=db.prepare('SELECT * FROM preparation WHERE image_id=?').get(r.id);
    if(task.metadata_state==='pending')try{await readMetadata(r,{background:true});}catch(error){if(!live.closed)preparationIssues.record(r.id,r.signature,'metadata',error);}
    if(live.closed||removingSources.has(r.source_id)||sourceRow(r.source_id).paused)return true;
    task=db.prepare('SELECT * FROM preparation WHERE image_id=?').get(r.id);
    if(task?.signature===r.signature&&task.thumbnail_state==='pending')try{const file=await thumbnail(r.id,{fresh:true,background:true});await file.handle.close();}catch(error){if(!live.closed)preparationIssues.record(r.id,r.signature,'thumbnails',error);}
    if(!live.closed){preparationProgress(r.source_id);scheduleRelations();}return true;
  }
  return{get schedulePreparation(){return schedulePreparation;},get readMetadata(){return readMetadata;},get readOpenedMetadata(){return readOpenedMetadata;},get publishMetadata(){return publishMetadata;},get clearPreparationTimer(){return clearPreparationTimer;},get prepareOne(){return prepareOne;}};
}
