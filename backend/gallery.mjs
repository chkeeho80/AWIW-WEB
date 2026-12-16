import { pictureKnowledge } from './reminique-knowledge.mjs';
import { intentHistory } from './reminique-lora-pairs.mjs';
import { pairingSignalIds } from './reminique-library-scope.mjs';
import { openGalleryDatabase } from './gallery-schema.mjs';
import { promises as fs, constants, watch as watchDirectory } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { managedComfyPaths, managedComfyOutputDirectory } from './comfy-managed-paths.mjs';
import { randomUUID,createHash } from 'node:crypto';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { GALLERY_METADATA_REVISION,galleryMetadataRevision,galleryMetadataRevisionSql,normalizeGeneration,normalizeCachedGeneration,generationModelReferences } from './gallery-metadata.mjs';
import { encodeGalleryMetadata, decodeGalleryMetadata } from './gallery-metadata-codec.mjs';
import { filterGenerationModelRelations } from './gallery-model-relations.mjs';
import { createImageMetadataReader } from './gallery-metadata-reader.mjs';
import { createGallerySearch } from './gallery-search.mjs';
import { normalizeGalleryTags } from './gallery-tags.mjs';
import { createGalleryQueries, galleryMediaScope as mediaScope } from './gallery-queries.mjs';
import { galleryAssetSummary as dto, workflowPresence } from './gallery-records.mjs';
import { createGalleryPresence } from './gallery-presence.mjs';
import { createGalleryRelationsIndex } from './gallery-relations-index.mjs';
import { createGalleryModelLinks } from './gallery-model-links.mjs';
import { modelHashes,referenceHashes,hashMatch,matchedHash,strongHash,nameMatch,kindMatch,uniqueFilenameMatch } from './resource-evidence.mjs';
import { registerSourceBatch } from './source-registration.mjs';
import { createGalleryPreparationIssues } from './gallery-preparation-issues.mjs';
import { createGalleryThumbnailRenderer } from './gallery-thumbnail.mjs';
import { createGalleryTable } from './gallery-table.mjs';
import { createGalleryVideoProcessor } from './gallery-video.mjs';
import {AUDIO_MIME,isAudio,audioThumbnail,normalizeCachedMusicSettings} from './gallery-audio.mjs';
import { isVideo, galleryMediaTypeSql } from './gallery-media-types.mjs';
import { createGalleryProductionLinks } from './gallery-production-links.mjs';
import { createGalleryOrigins, ORIGIN_SECTIONS, CANVAS_ROLES } from './gallery-origins.mjs';
import { createGalleryCharacterLinks } from './gallery-character-links.mjs';
import { createGalleryWaveforms, waveformBins } from './gallery-waveform.mjs';
import { measureRuntimeSync, runtimeLatencySnapshot, runtimeLatencySince } from './runtime-latency-probe.mjs';
import { createCatalogReadWorker } from './catalog-read-worker.mjs';
import { createGalleryFacetRevision } from './gallery-facet-revision.mjs';
import { createGalleryTableRevision } from './gallery-table-revision.mjs';

const IMAGE_MIME={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.avif':'image/avif'};
const MIME={...AUDIO_MIME,...IMAGE_MIME,'.mp4':'video/mp4','.webm':'video/webm','.mov':'video/quicktime','.m4v':'video/mp4','.mkv':'video/x-matroska','.avi':'video/x-msvideo'};
const key=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
const inside=(root,p)=>{const r=path.relative(key(root),key(p));return r===''||r!=='..'&&!r.startsWith('..'+path.sep)&&!path.isAbsolute(r);};
const failure=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const signature=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].map(String).join(':');
const identity=s=>[s.dev,s.ino].map(String).join(':');
const json=(s,fallback=null)=>{try{return JSON.parse(s);}catch{return fallback;}};
const now=()=>new Date().toISOString();
const finite=(n,d,min,max)=>Number.isInteger(Number(n))&&Number(n)>=min&&Number(n)<=max?Number(n):d;
const metadataRevisionSql=galleryMetadataRevisionSql;

export async function createGalleryService({dataDir,memoryHistory,appRoot=fileURLToPath(new URL('..',import.meta.url)),library,resolveResources,getRelationCatalog,createRelationResolver,subscribeRelations,getCachedVersion,requestFilenameLookup,answerFilenameMatch,localFilenameAnswer,localFilenameAnswers,localFilenameAnswersFor,watchDebounceMs=800,preparationDelayMs=0,videoProcessorOptions={},waveformOptions={},onActivity=()=>{}}={}){
  const activityObserver=onActivity;onActivity=event=>{try{activityObserver(event);}catch{ /* Logging cannot block the operation. */ }};
  await fs.mkdir(dataDir,{recursive:true});
  const db=openGalleryDatabase(dataDir);
  let searchIndex,presenceIndex,modelLinks,relationIndex,preparationIssues,cacheReal;
  let relationResolver=null,relationCatalogDirty=true,relationTimer=null,relating=null;
  const cacheDir=path.join(dataDir,'gallery-thumbnails');
  // These factories own only SQLite projections. Close the catalog if their
  // setup or cache validation fails, before any workers or watchers can start.
  try{
    db.exec('CREATE TABLE IF NOT EXISTS gallery_director_films(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE, provenance TEXT NOT NULL)');
    db.exec('CREATE TABLE IF NOT EXISTS gallery_video_generations(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE, signature TEXT NOT NULL, generation TEXT NOT NULL)');
    db.exec('CREATE TABLE IF NOT EXISTS gallery_music_generations(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE, signature TEXT NOT NULL, generation TEXT NOT NULL)');
    db.exec('CREATE TABLE IF NOT EXISTS gallery_music_videos(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE, signature TEXT NOT NULL, provenance TEXT NOT NULL)');
    db.exec("CREATE TABLE IF NOT EXISTS gallery_image_postprocessing(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE, signature TEXT NOT NULL, preview_path TEXT NOT NULL DEFAULT '', preview_signature TEXT NOT NULL DEFAULT '', provenance TEXT NOT NULL)");
    searchIndex=createGallerySearch(db);
    presenceIndex=createGalleryPresence(db,{metadataRevisionSql});
    modelLinks=createGalleryModelLinks(db,{getCachedVersion});
    relationIndex=createGalleryRelationsIndex(db,{prepareReferences:modelLinks.prepare,decorateRelations:modelLinks.decorate,resolveResources:references=>(relationResolver||resolveResources||fallbackRelations)(references,{remote:false})});
    preparationIssues=createGalleryPreparationIssues(db);
    await fs.mkdir(cacheDir,{recursive:true});
    if((await fs.lstat(cacheDir)).isSymbolicLink())throw failure(403,'The Gallery thumbnail cache cannot be a symbolic link.');
    cacheReal=await fs.realpath(cacheDir);
  }catch(cause){
    try{db.close();}catch(error){throw new AggregateError([cause,error],'Gallery initialization and database cleanup failed.',{cause});}
    throw cause;
  }
  const scans=new Map(),watchers=new Map(),watchStarts=new Set(),removingSources=new Set(),thumbnailJobs=new Map(),thumbnailJobSources=new Map(),thumbnailWaiters=[],deletionSources=new Map(),metadataJobs=new Map(),thumbnailRequests=new Map();
  let closed=false,catalogDisposed=false,stopPromise=null,closePromise=null,thumbnailActive=0,preparing=null,preparationTimer=null,preparationSourceCursor=0,searchTimer=null,searching=null;
  const renderThumbnail=createGalleryThumbnailRenderer({scratchDir:cacheReal,validateScratch:async()=>{if(key(await fs.realpath(cacheDir))!==key(cacheReal)||(await fs.lstat(cacheDir)).isSymbolicLink())throw failure(403,'The Gallery thumbnail cache moved.');}});
  const videoProcessor=createGalleryVideoProcessor({...videoProcessorOptions,scratchDir:cacheReal,validateScratch:async()=>{if(key(await fs.realpath(cacheDir))!==key(cacheReal)||(await fs.lstat(cacheDir)).isSymbolicLink())throw failure(403,'The Gallery thumbnail cache moved.');}});
  const waveforms=createGalleryWaveforms({...waveformOptions,scratchDir:cacheReal,validateScratch:async()=>{if(key(await fs.realpath(cacheDir))!==key(cacheReal)||(await fs.lstat(cacheDir)).isSymbolicLink())throw failure(403,'The Gallery waveform cache moved.');}});
  const waveformRequests=new Set();
  const startup=new Set(),progressTimes=new Map(),progressTimers=new Map();
  const metadataReader=createImageMetadataReader();
  const queries=createGalleryQueries({db,searchIndex,presenceIndex,isScanning:id=>scans.has(id),isWatching:id=>!!watchers.get(id)?.watcher});
  const facetReader=createCatalogReadWorker({kind:'gallery-facets',filename:path.join(dataDir,'gallery.sqlite3')});
  const {listSources,listImages,listCollections}=queries;
  const productionLinks=createGalleryProductionLinks(db);
  // The sections of the library by where a thing was made (gallery-origins.mjs).
  const origins=createGalleryOrigins(db);let originWorksProvider=null,legacyPlaced=false;
  const managedSourceIds=()=>{const managed=key(managedComfyPaths(appRoot).outputDirectory);return listSources().filter(source=>key(source.path)===managed).map(source=>source.id);};
  // Sorting the output folders into sections reads every image of the managed output, so it runs again only when the
  // catalog's images (or the managed sources) changed, not on every list a person opens.
  const catalogImagesRevision=createGalleryFacetRevision(db,{readOnly:true});let foldersPlaced='';
  // A cheap mark that changes whenever anything in the library catalog was written.
  const catalogRevision=()=>`${db.prepare('SELECT total_changes() AS n').get().n}:${db.prepare('PRAGMA data_version').get().data_version}`;
  function recordOrigins(rows){if(closed)throw failure(503,'Gallery is closed.');const made=origins.record(rows),ids=managedSourceIds(),placed=catalogImagesRevision()+'|'+ids.join(',');
    const folders=placed===foldersPlaced?{added:0}:origins.recordFolders(ids);foldersPlaced=placed;if(made.added||folders.added)queries.invalidateFolders();return{added:made.added+folders.added};}
  // How many things stand in each section, and in each canvas (used now / earlier takes), for one kind of media.
  async function originCounts(query={}){const media=mediaScope(query.mediaType),where=media.sql?' AND '+media.sql:'';
    const sections=Object.fromEntries(ORIGIN_SECTIONS.map(feature=>[feature,db.prepare(`SELECT COUNT(*) AS n FROM images i WHERE i.id IN(SELECT image_id FROM gallery_origin WHERE feature=?)${where}`).get(feature,...media.args).n]));
    const roles=[...CANVAS_ROLES.used,...CANVAS_ROLES.discarded],marks=list=>list.map(()=>'?').join(',');
    const rows=db.prepare(`SELECT l.work_id AS id,COUNT(DISTINCT CASE WHEN l.role IN(${marks(CANVAS_ROLES.used)}) THEN l.image_id END) AS used,COUNT(DISTINCT l.image_id) AS total FROM gallery_production_links l JOIN images i ON i.id=l.image_id WHERE l.role IN(${marks(roles)})${where} GROUP BY l.work_id`).all(...CANVAS_ROLES.used,...roles,...media.args);
    let names=[];try{names=typeof originWorksProvider==='function'?await originWorksProvider():[];}catch{names=[];}
    const named=new Map(names.map(work=>[work.id,work])),works=rows.map(row=>({id:row.id,name:named.get(row.id)?.name||'',trashed:named.get(row.id)?.trashed===true,used:row.used,discarded:row.total-row.used})).sort((a,b)=>Number(a.trashed)-Number(b.trashed)||a.name.localeCompare(b.name));
    return{sections,canvas:{used:works.reduce((sum,work)=>sum+work.used,0),discarded:works.reduce((sum,work)=>sum+work.discarded,0),works}};}
  const characterLinks=createGalleryCharacterLinks(db);
  let characterLinksProvider=null,characterRefreshing=null;
  function syncCharacterLinks(rows){const result=characterLinks.replace(rows);if(result.changed)queries.invalidateFolders();return result;}
  function setCharacterLinksProvider(provider){if(provider!==null&&typeof provider!=='function')throw new TypeError('Use a Character relationship provider.');characterLinksProvider=provider;}
  async function refreshCharacterLinks(){
    if(!characterLinksProvider||closed)return;
    if(characterRefreshing)return characterRefreshing;
    characterRefreshing=Promise.resolve().then(()=>characterLinksProvider()).then(syncCharacterLinks).catch(()=>{const result=characterLinks.refresh();if(result.changed)queries.invalidateFolders();}).finally(()=>{characterRefreshing=null;});
    return characterRefreshing;
  }
  productionLinks.replace([]);
  let productionLinksProvider=null,productionRefreshing=null,productionProviderRevision=0;
  let productionLinksState={status:'not-configured',count:0};
  const productionStatus=state=>state&&state.status!=='not-configured'&&(state.status!=='ready'||state.count>0)?{productionLinks:state}:{};
  function syncProductionLinks(rows){
    if(closed)throw failure(503,'Gallery is closed.');
    const result=productionLinks.replace(rows);if(result.changed)queries.invalidateFolders();
    // (Earlier work is set aside once per start, after the canvases have said what is theirs.)
    if(rows.length&&!legacyPlaced){legacyPlaced=true;try{if(origins.recordLegacy(managedSourceIds()).added)queries.invalidateFolders();}catch{legacyPlaced=false;}}
    productionLinksState={status:'ready',count:result.count};return{...productionLinksState,...result};
  }
  function setProductionLinksProvider(provider){
    if(provider!==null&&typeof provider!=='function')throw new TypeError('Use a production relationship provider.');
    productionLinksProvider=provider;productionProviderRevision++;
    syncProductionLinks([]);productionLinksState={status:provider?'pending':'not-configured',count:0};
  }
  async function refreshProductionLinks({force=false,onStage}={}){
    if(closed)throw failure(503,'Gallery is closed.');
    if(productionRefreshing)return productionRefreshing;
    if(!productionLinksProvider)return{...productionLinksState};
    const provider=productionLinksProvider,revision=productionProviderRevision;
    productionRefreshing=(async()=>{
      try{
        const rows=await provider({force,...(typeof onStage==='function'?{onStage}:{})});
        if(closed||revision!==productionProviderRevision)return{...productionLinksState};
        syncProductionLinks(rows);
      }catch{
        if(closed||revision!==productionProviderRevision)return{...productionLinksState};
        // An unavailable derived projection must not hide the user's assets or
        // turn a normal Gallery read into an error. Never copy provider errors.
        syncProductionLinks([]);productionLinksState={status:'unavailable',reason:'production-links-provider-unavailable',count:0};
      }
      return{...productionLinksState};
    })().finally(()=>{productionRefreshing=null;});
    return productionRefreshing;
  }
  function productionAliases({assetIds}={}){
    if(closed)throw failure(503,'Gallery is closed.');
    if(!Array.isArray(assetIds)||assetIds.length>1000||assetIds.some(id=>typeof id!=='string'||!id||id.length>200))throw failure(400,'Choose bounded exact asset IDs.');
    const rows=db.prepare('SELECT i.id,i.signature,i.relative_path,s.path FROM images i JOIN sources s ON s.id=i.source_id').all();
    const identity=row=>String(row.signature||'').split(':').slice(0,2).join(':');
    const file=row=>key(path.resolve(row.path,row.relative_path));
    const selected=new Set(assetIds);
    return rows.filter(row=>selected.has(row.id)).map(row=>({assetId:row.id,signature:row.signature,
      aliases:rows.filter(other=>other.id!==row.id&&(file(other)===file(row)||(identity(row)!==':'&&identity(row)===identity(other))))
        .map(other=>({assetId:other.id,signature:other.signature})).sort((a,b)=>a.assetId.localeCompare(b.assetId))}));
  }
  // Which library items these files on disk are (null where a file is not listed). Read only; nothing is indexed here.
  function assetsAtFiles(files){
    if(closed)throw failure(503,'Gallery is closed.');
    if(!Array.isArray(files)||files.length>50000||files.some(file=>typeof file!=='string'||!path.isAbsolute(file)))throw failure(400,'Use bounded absolute file paths.');
    const sources=listSources(),read=db.prepare('SELECT id,signature FROM images WHERE source_id=? AND relative_key=?');
    return files.map(file=>{const full=path.resolve(file);
      for(const s of sources){if(!inside(s.path,full))continue;const relative=path.relative(s.path,full),found=read.get(s.id,process.platform==='win32'?relative.toLowerCase():relative);if(found)return{assetId:found.id,signature:found.signature};}
      return null;});
  }
  // Only read saved outputs and their exact Library references. Avoid the
  // full gallery, raw file paths and metadata parsing for unrelated files.
  function reminiqueReceipts(collect, evidence) {
    if (evidence) {
      // Classify only owned outputs. A reference or an unrelated version
      // with the same id must not acquire a project's constraints.
      for (const row of db.prepare(`SELECT o.image_id AS id,o.feature,NULL AS role FROM gallery_origin o
          WHERE o.feature IN ('test','film','internal','set-studio')
          UNION ALL SELECT l.image_id AS id,NULL,l.role FROM gallery_production_links l
          JOIN images i ON l.image_id=i.id AND l.signature=i.signature
          WHERE l.generated=1`).iterate()) evidence.catalog(row);
    }
    for (const [table, field, kind] of [
      ['gallery_video_generations','generation','video'],
      ['gallery_music_generations','generation','sound'],
      ['gallery_image_postprocessing','provenance','image'],
      ['gallery_music_videos','provenance','musicVideo'],
      ['gallery_director_films','provenance','film'],
    ]) {
      const pin = kind === 'film' ? '' : ' AND r.signature=i.signature';
      for (const row of db.prepare(`SELECT r.image_id AS id,i.signature,r.${field} AS receipt
          FROM ${table} r JOIN images i ON r.image_id=i.id${pin}
          WHERE i.availability='available'`).iterate()) {
        const value = json(row.receipt);
        if (value) {
          if (evidence?.checkRevisions) evidence.catalog(row);
          collect(kind, row.id, value);
        }
      }
    }
  }
  function reminiqueAssets(ids) {
    const found = new Map();
    for (let i = 0; i < ids.length; i += 500) {
      const page = ids.slice(i,i+500);
      const sql = `SELECT i.id,i.file AS name,i.format FROM images i JOIN sources s ON i.source_id=s.id
        WHERE i.id IN (${page.map(() => '?').join(',')}) AND i.availability='available' AND s.status<>'error'`;
      for (const row of db.prepare(sql).iterate(...page)) {
        const media = isAudio(row.format) ? 'audio' : isVideo(row.format) ? 'video' : 'image';
        found.set(row.id, { id:row.id, name:row.name, media });
      }
    }
    return found;
  }
  function productionCatalog({assetIds}={}){
    if(closed)throw failure(503,'Gallery is closed.');
    if(assetIds!==undefined&&(!Array.isArray(assetIds)||assetIds.length>200000||assetIds.some(id=>typeof id!=='string'||!id||id.length>200)))throw failure(400,'Use bounded exact asset IDs.');
    const select=`SELECT i.id,i.signature,i.format,i.file,i.availability,i.width,i.height,i.modified,i.thumbnail_signature,i.summary,s.status AS source_status,
      f.provenance AS film,v.signature AS video_signature,v.generation AS video_generation,
      m.signature AS music_signature,m.generation AS music_generation FROM images i JOIN sources s ON s.id=i.source_id
      LEFT JOIN gallery_director_films f ON f.image_id=i.id LEFT JOIN gallery_video_generations v ON v.image_id=i.id
      LEFT JOIN gallery_music_generations m ON m.image_id=i.id`;
    const requested=assetIds===undefined?null:[...new Set(assetIds)],rows=requested===null?db.prepare(select).all():[];
    if(requested)for(let offset=0;offset<requested.length;offset+=500){const ids=requested.slice(offset,offset+500);rows.push(...db.prepare(select+' WHERE i.id IN('+ids.map(()=>'?').join(',')+')').all(...ids));}
    const items=[],directorFilms=[],videoGenerations=[],musicGenerations=[];
    for(const r of rows){
      const mediaType=isAudio(r.format)?'audio':isVideo(r.format)?'video':'image',summary=json(r.summary,{});
      const revision=createHash('sha256').update(r.thumbnail_signature||r.signature).digest('hex').slice(0,16),url=`/api/gallery/images/${encodeURIComponent(r.id)}`;
      items.push({id:r.id,signature:r.signature,format:r.format,file:r.file,title:summary.audio?.title||path.parse(r.file).name,mediaType,width:r.width,height:r.height,modified:r.modified,
        availability:r.source_status==='error'?'unverified':r.availability,thumbnailUrl:url+'/thumbnail?v='+revision,mediaUrl:url+'/file'});
      const film=json(r.film);if(film&&typeof film.projectId==='string'&&typeof film.exportId==='string')directorFilms.push({assetId:r.id,projectId:film.projectId,exportId:film.exportId});
      for(const [generation,storedSignature,target]of[[r.video_generation,r.video_signature,videoGenerations],[r.music_generation,r.music_signature,musicGenerations]]){
        const value=json(generation);if(storedSignature===r.signature&&value&&typeof value.environmentId==='string'&&typeof value.promptId==='string'&&Number.isSafeInteger(value.fileIndex))target.push({assetId:r.id,signature:r.signature,environmentId:value.environmentId,promptId:value.promptId,fileIndex:value.fileIndex});
      }
    }
    return{items,directorFilms,videoGenerations,musicGenerations};
  }
  function source(id){const row=db.prepare('SELECT * FROM sources WHERE id=?').get(id);if(!row)throw failure(404,'The Gallery folder could not be found.');return row;}
  function row(id){const r=db.prepare('SELECT i.*,p.metadata_state,p.thumbnail_state,s.path AS source_path,s.identity AS source_identity,s.name AS source_name,s.status AS source_status FROM images i JOIN sources s ON s.id=i.source_id LEFT JOIN preparation p INDEXED BY preparation_image_status ON p.image_id=i.id AND p.signature=i.signature WHERE i.id=?').get(id);if(!r)throw failure(404,'The image could not be found.');return r;}
  const thumbName=(r,sig=r.signature)=>createHash('sha256').update('awiw-thumb-v1:384:webp:'+r.id+':'+sig).digest('hex')+'.webp';
  // Library table: every picture on one surface (gallery-table.mjs). Reads cached thumbnails only.
  const table=createGalleryTable({db,dataDir,catalogRevision:createGalleryTableRevision(db),openCachedThumbnail:name=>cacheFile(name),thumbnailName:thumbName,resolveBases:()=>queries.resolvedBases().bases,isClosed:()=>closed});
  function writeProgress(id,p){p.updatedAt=now();measureRuntimeSync('gallery.progressWrite',()=>db.prepare('UPDATE sources SET progress=? WHERE id=?').run(JSON.stringify(p),id));const s=source(id);if(s)measureRuntimeSync('gallery.progressActivity',()=>onActivity({kind:'scan',sourceKind:'gallery',data:{id,name:s.name,path:s.path,progress:p},issues:['error','complete'].includes(p.status)?preparationIssues.list({sourceId:id,limit:50}).items:[]}));}
  function clearProgressTimer(id){clearTimeout(progressTimers.get(id));progressTimers.delete(id);}
  function preparationProgress(id,force=false){
    if(closed||removingSources.has(id)||deletionSources.has(id))return;
    // Metadata and search completion both request progress. Coalesce them,
    // including search becoming idle after a single document. Keep a trailing
    // publication so the last result appears even when no more work arrives.
    const remaining=1000-(Date.now()-(progressTimes.get(id)||0));
    if(!force&&remaining>0){
      if(!progressTimers.has(id)){const timer=setTimeout(()=>{progressTimers.delete(id);preparationProgress(id);},remaining);timer.unref?.();progressTimers.set(id,timer);}
      return;
    }
    clearProgressTimer(id);progressTimes.set(id,Date.now());
    const s=source(id),p=json(s.progress);if(!p||scans.has(id))return;
    const counts=db.prepare("SELECT COUNT(*) AS total,SUM(metadata_state='ready') AS metadataReady,SUM(metadata_state='failed') AS metadataFailed,SUM(metadata_state='skipped') AS metadataSkipped,SUM(thumbnail_state='ready') AS thumbnailReady,SUM(thumbnail_state='failed') AS thumbnailFailed,SUM(thumbnail_state='skipped') AS thumbnailSkipped,SUM(metadata_state='pending' OR thumbnail_state='pending') AS pending FROM preparation p INDEXED BY preparation_progress JOIN images i INDEXED BY images_progress_availability ON i.id=p.image_id WHERE p.source_id=? AND i.availability='available'").get(id);
    p.metadata={completed:counts.metadataReady||0,total:counts.total,failed:counts.metadataFailed||0};p.thumbnails={completed:counts.thumbnailReady||0,total:counts.total,failed:counts.thumbnailFailed||0};
    if(counts.thumbnailSkipped)p.thumbnails.skipped=counts.thumbnailSkipped;
    if(counts.metadataSkipped)p.metadata.skipped=counts.metadataSkipped;
    const search=searchIndex.counts('WHERE i.source_id=?',[id]);p.search={completed:search.completed,total:search.total,failed:search.failed};
    const relations=relationIndex.counts(id);p.relations={completed:relations.completed,total:relations.total,failed:relations.failed,pending:relations.pending};
    // Cache three compact projections at the same throttled publication. GETs
    // only select this saved view and never walk cached metadata or originals.
    const mediaCounts=Object.fromEntries(db.prepare(`SELECT ${galleryMediaTypeSql('i.')} AS mediaType,COUNT(*) AS total,
      SUM(metadata_state='ready') AS metadataReady,SUM(metadata_state='failed') AS metadataFailed,SUM(metadata_state='skipped') AS metadataSkipped,
      SUM(thumbnail_state='ready') AS thumbnailReady,SUM(thumbnail_state='failed') AS thumbnailFailed,SUM(thumbnail_state='skipped') AS thumbnailSkipped,
      SUM(metadata_state='pending' OR thumbnail_state='pending') AS pending FROM preparation p INDEXED BY preparation_progress
      JOIN images i INDEXED BY images_progress_media_availability ON i.id=p.image_id WHERE p.source_id=? AND i.availability='available' GROUP BY mediaType`).all(id).map(row=>[row.mediaType,row]));
    const mediaSearch=searchIndex.countsByMedia(id),mediaRelations=relationIndex.countsByMedia(id),empty={total:0,completed:0,failed:0,pending:0};
    p.media=Object.fromEntries(['image','video','audio'].map(mediaType=>{
      const counts=mediaCounts[mediaType]||{},search=mediaSearch[mediaType]||empty,relations=mediaRelations[mediaType]||empty;
      const failed=(counts.metadataFailed||0)+(counts.thumbnailFailed||0)+search.failed+relations.failed,pending=counts.pending||search.pending||relations.pending;
      const metadata={completed:counts.metadataReady||0,total:counts.total||0,failed:counts.metadataFailed||0},thumbnails={completed:counts.thumbnailReady||0,total:counts.total||0,failed:counts.thumbnailFailed||0};
      if(counts.metadataSkipped)metadata.skipped=counts.metadataSkipped;if(counts.thumbnailSkipped)thumbnails.skipped=counts.thumbnailSkipped;
      return[mediaType,{metadata,thumbnails,search:{completed:search.completed,total:search.total,failed:search.failed},relations,
        status:s.paused||s.status==='paused'?'paused':s.status==='error'?'error':pending?'running':failed?'error':'complete',
        phase:pending?'preparing':'complete',current:'',error:s.status==='error'?p.error:failed?`${failed} preparation task(s) failed. Other assets remain available. Resume to retry.`:''}];
    }));
    const failed=(counts.metadataFailed||0)+(counts.thumbnailFailed||0)+search.failed+relations.failed,pending=counts.pending||search.pending||relations.pending;
    if(!['error','paused'].includes(s.status)){p.phase=pending?'preparing':'complete';}p.status=s.paused||s.status==='paused'?'paused':s.status==='error'?'error':pending?'running':failed?'error':'complete';p.current=pending?p.current:'';if(s.status==='ready')p.error=failed?`${failed} preparation task(s) failed. Other assets remain available. Resume to retry.`:'';writeProgress(id,p);
  }
  function scheduleSearch(){
    if(closed||searchTimer||searching||deletionSources.size)return;
    searchTimer=setImmediate(()=>{searchTimer=null;searching=Promise.resolve().then(()=>{
      const result=measureRuntimeSync('gallery.searchStep',()=>searchIndex.step()),presence=measureRuntimeSync('gallery.presenceStep',()=>presenceIndex.step());for(const id of result.sources)if(!removingSources.has(id))preparationProgress(id);return result.more||presence.more;
    }).catch(()=>false).then(more=>{searching=null;if(!closed){scheduleRelations();if(more)scheduleSearch();}});});searchTimer.unref?.();
  }
  function refreshRelationCatalog(){
    if(!relationCatalogDirty)return;
    relationIndex.updateCatalog(getRelationCatalog?getRelationCatalog():{models:library?.listResourceModels?.()||[]});
    relationResolver=createRelationResolver?.()||null;relationCatalogDirty=false;
  }
  function scheduleRelations({catalogChanged=false}={}){
    if(catalogChanged)relationCatalogDirty=true;
    if(closed||relationTimer||relating||deletionSources.size)return;
    // Yield between small batches; preparation and foreground model operations
    // have priority. The pending queue is durable across process restarts.
    relationTimer=setTimeout(()=>{
      relationTimer=null;
      if(scans.size||deletionSources.size||library?.isForegroundBusy?.()){scheduleRelations();return;}
      relating=Promise.resolve().then(()=>measureRuntimeSync('gallery.relationStep',()=>{refreshRelationCatalog();return relationIndex.step();}))
        .then(result=>{for(const id of result.sources)if(!removingSources.has(id))preparationProgress(id);return result.more;})
        .catch(error=>{if(!closed)console.error('Related asset preparation failed:',error.message);return false;})
        .then(more=>{relating=null;if(!closed&&more)scheduleRelations();});
    },25);relationTimer.unref?.();
  }
  const unsubscribeRelations=subscribeRelations?.(event=>{if(closed)return;if(event?.type==='filename-lookup')relationIndex.invalidateReferences([event.reference]);scheduleRelations({catalogChanged:true});});
  const unsubscribeModels=library?.subscribe?.(event=>{if(['scan-started','scan-finished','hash-finished','source-removed','model-record-removed','file-action'].includes(event.type))scheduleRelations({catalogChanged:true});});
  function enqueuePreparation(r,{cachedNames=null}={}){
    if(deletionSources.has(r.source_id)||r.availability==='missing')return;
    const old=db.prepare('SELECT * FROM preparation WHERE image_id=?').get(r.id);
    if(old?.signature===r.signature){
      if(r.metadata_revision!==galleryMetadataRevision(r.format)||r.metadata_signature!==r.signature)db.prepare("UPDATE preparation SET metadata_state='pending',metadata_error='',metadata_reason='' WHERE image_id=? AND metadata_state IN ('ready','skipped')").run(r.id);
      if(cachedNames&&r.thumbnail_signature===r.signature&&!cachedNames.has(thumbName(r)))db.prepare("UPDATE preparation SET thumbnail_state='pending' WHERE image_id=?").run(r.id);
      return;
    }
    db.prepare("INSERT INTO preparation(image_id,source_id,signature,metadata_state,thumbnail_state) VALUES(?,?,?,?,?) ON CONFLICT(image_id) DO UPDATE SET signature=excluded.signature,metadata_state=excluded.metadata_state,thumbnail_state=excluded.thumbnail_state,error='',metadata_error='',metadata_reason='',thumbnail_error='',thumbnail_reason='',thumbnail_limit_bytes=NULL").run(r.id,r.source_id,r.signature,r.metadata_signature===r.signature&&r.metadata_revision===galleryMetadataRevision(r.format)?'ready':'pending',r.thumbnail_signature===r.signature?'ready':'pending');
  }
  async function validateRoot(s){const info=await fs.lstat(s.path,{bigint:true}).catch(()=>{throw failure(409,'The registered Gallery folder is unavailable.');});if(!info.isDirectory()||info.isSymbolicLink()||identity(info)!==s.identity)throw failure(409,'The registered Gallery folder changed. Register it again.');const real=await fs.realpath(s.path);if(key(real)!==key(s.path))throw failure(409,'The Gallery folder points to a different location.');}
  async function checked(s,relative){
    if(typeof relative!=='string'||path.isAbsolute(relative)||relative.includes('\0'))throw failure(403,'Invalid Gallery file path.');
    const full=path.resolve(s.path,relative);if(!inside(s.path,full))throw failure(403,'The image is outside the registered Gallery folder.');await validateRoot(s);
    let current=s.path;for(const part of path.relative(s.path,full).split(path.sep).filter(Boolean)){current=path.join(current,part);const info=await fs.lstat(current);if(info.isSymbolicLink())throw failure(403,'Linked Gallery files are not opened.');}
    const real=await fs.realpath(full);if(!inside(s.path,real)||key(real)!==key(full))throw failure(403,'The image is outside its Gallery folder.');return full;
  }
  async function openFile(r,{revision=true}={}){
    const s={path:r.source_path,identity:r.source_identity};const full=await checked(s,r.relative_path);
    const handle=await fs.open(full,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
    try{const info=await handle.stat({bigint:true});if(!info.isFile())throw failure(404,'The image is not a file.');const pathInfo=await fs.lstat(full,{bigint:true});if(signature(info)!==signature(pathInfo)||revision&&signature(info)!==r.signature)throw failure(409,'The image changed. Rescan its folder.');await validateRoot(s);return{handle,mime:MIME[path.extname(r.file).toLowerCase()],size:Number(info.size)};}catch(e){await handle.close();throw e;}
  }
  function audioWaveform(id,{bins,signal}={}){
    const read=()=>{const record=db.prepare('SELECT i.id,i.source_id,i.file,i.format,i.relative_path,i.signature,s.path AS source_path,s.identity AS source_identity FROM images i JOIN sources s ON s.id=i.source_id WHERE i.id=?').get(id);if(!record)throw failure(404,'The audio asset could not be found.');return record;};
    const task=(async()=>{
      if(closed)throw failure(503,'Gallery is closed.');
      const record=read();if(!isAudio(record.format))throw failure(400,'Choose an audio asset for a waveform preview.');
      if(removingSources.has(record.source_id)||deletionSources.has(record.source_id))throw failure(409,'This Gallery folder has an active file operation.');
      const opened=await openFile(record);
      try{return await waveforms.read({...opened,bins,signal,revision:createHash('sha256').update(record.id+':'+record.signature).digest('hex'),assertCurrent:async()=>{if(closed)throw failure(503,'Gallery is closed.');const current=read();if(current.signature!==record.signature)throw failure(409,'The audio changed. Rescan its folder.');const verified=await openFile(current);await verified.handle.close();}});}
      finally{await opened.handle.close();}
    })().finally(()=>waveformRequests.delete(task));
    waveformRequests.add(task);return task;
  }
  async function readImageForEdit(id,{original:originalBytes=false}={}){
    const r=row(id);
    if(!['.png','.jpg','.jpeg','.webp','.avif'].includes(path.extname(r.file).toLowerCase()))throw failure(400,'Choose a still image for editing.');
    if(removingSources.has(r.source_id)||deletionSources.has(r.source_id))throw failure(409,'This Gallery folder has an active file operation.');
    const original=await openFile(r);let opened=original;
    try{
      opened=originalBytes?original:await openImagePreview(r)||original;
      if(opened.size>64*1024*1024)throw failure(413,'Images for editing must be at most 64 MB.');
      const buffer=Buffer.alloc(opened.size);let offset=0;
      while(offset<buffer.length){const {bytesRead}=await opened.handle.read(buffer,offset,buffer.length-offset,offset);if(!bytesRead)throw failure(409,'The image changed. Rescan its folder.');offset+=bytesRead;}
      if(signature(await original.handle.stat({bigint:true}))!==r.signature)throw failure(409,'The image changed. Rescan its folder.');
      if(opened.previewSignature&&signature(await opened.handle.stat({bigint:true}))!==opened.previewSignature)throw failure(409,'The HDR preview changed. Save the HDR image again.');
      return{buffer,name:opened.previewSignature?path.parse(r.file).name+'.png':r.file};
    }finally{if(opened!==original)await opened.handle.close();await original.handle.close();}
  }
  // A tone-mapped preview is part of one immutable HDR save, never a replacement
  // for its original. Both revisions are checked before the derived SDR pixels
  // can be used by the 8-bit editor or thumbnail renderer.
  async function openImagePreview(r){
    const saved=db.prepare('SELECT signature,preview_path,preview_signature FROM gallery_image_postprocessing WHERE image_id=?').get(r.id);
    if(!saved?.preview_path)return null;
    if(saved.signature!==r.signature||r.availability!=='available')throw failure(409,'The HDR image changed. Save it again before using its preview.');
    // The preview lives in the output folder it was saved in, which is not the picture's folder once the picture moved.
    const owner=[{path:r.source_path,identity:r.source_identity},...db.prepare('SELECT path,identity FROM sources').all()].find(s=>inside(s.path,saved.preview_path));
    if(!owner)throw failure(409,'The HDR preview is outside the registered Gallery folders. Save it again before using its preview.');
    const relative=path.relative(owner.path,saved.preview_path);
    const preview=await openFile({...r,source_path:owner.path,source_identity:owner.identity,relative_path:relative,file:path.basename(saved.preview_path),signature:saved.preview_signature});
    return{...preview,previewSignature:saved.preview_signature};
  }
  async function cacheFile(filename){
    if(!/^[\da-f]{64}\.webp$/.test(filename))throw failure(403,'Invalid Gallery thumbnail identity.');
    const full=path.join(cacheDir,filename);
    if(key(await fs.realpath(cacheDir))!==key(cacheReal)||(await fs.lstat(cacheDir)).isSymbolicLink())throw failure(403,'The Gallery thumbnail cache moved.');
    let info;try{info=await fs.lstat(full);}catch(e){if(e.code==='ENOENT')return null;throw e;}
    if(info.isSymbolicLink()||!info.isFile()||!inside(cacheReal,await fs.realpath(full)))throw failure(403,'Invalid thumbnail cache file.');
    const handle=await fs.open(full,constants.O_RDONLY|(constants.O_NOFOLLOW||0));const opened=await handle.stat();
    if(opened.dev!==info.dev||opened.ino!==info.ino||opened.size!==info.size){await handle.close();throw failure(409,'The cached thumbnail changed.');}
    return{handle,mime:'image/webp',size:opened.size,cacheKey:filename};
  }
  async function discardThumbnail(r,sig){
    if(!sig||sig===row(r.id).thumbnail_signature)return;
    const name=thumbName(r,sig),cached=await cacheFile(name);if(!cached)return;await cached.handle.close();
    await fs.unlink(path.join(cacheDir,name)).catch(()=>{});
  }
  async function thumbnail(id,options={}){
    if(closed)throw failure(503,'Gallery is closed.');
    const r=row(id);
    if(removingSources.has(r.source_id)||deletionSources.has(r.source_id))throw failure(409,'This Gallery folder has an active file operation.');
    // Include cache lookup and queue admission: a request may yield before a
    // renderer job exists, so waiting for thumbnailJobs alone leaves a race.
    const task=thumbnailFile(id,options);thumbnailRequests.set(task,r.source_id);try{return await task;}finally{thumbnailRequests.delete(task);}
  }
  async function thumbnailCache(filename){
    const cached=await cacheFile(filename);
    if(closed){await cached?.handle.close();throw failure(503,'Gallery is closed.');}
    return cached;
  }
  // Never fall through to decoding an original or serving a previous revision.
  async function cachedPicturePreview({id,revision},signal){
    const r=row(id);
    if(closed||r.signature!==revision||r.thumbnail_signature!==revision||r.availability!=='available'||
       r.source_status!=='ready'||removingSources.has(r.source_id)||deletionSources.has(r.source_id))return;
    const cached=await thumbnailCache(thumbName(r));
    if(!cached)return;
    try{
      if(cached.size<=2*1024*1024)return await cached.handle.readFile({signal});
    }finally{await cached.handle.close();}
  }
  async function thumbnailFile(id,{fresh=false,background=false}={}){
    if(closed)throw failure(503,'Gallery is closed.');
    const r=row(id);
    if(removingSources.has(r.source_id)||deletionSources.has(r.source_id))throw failure(409,'This Gallery folder has an active file operation.');
    // A registered asset owns its derived file even while the original is offline
    // or being replaced. Original-file actions still go through openFile().
    if(!fresh&&r.thumbnail_signature){const cached=await thumbnailCache(thumbName(r,r.thumbnail_signature));if(cached)return cached;}
    const name=thumbName(r);
    const cached=await thumbnailCache(name);if(cached){db.prepare('UPDATE images SET thumbnail_signature=? WHERE id=? AND signature=?').run(r.signature,id,r.signature);db.prepare("UPDATE preparation SET thumbnail_state='ready',thumbnail_error='',thumbnail_reason='',thumbnail_limit_bytes=NULL WHERE image_id=? AND signature=?").run(id,r.signature);return cached;}
    const omitted=db.prepare("SELECT thumbnail_error,thumbnail_reason FROM preparation WHERE image_id=? AND signature=? AND thumbnail_state='skipped'").get(id,r.signature);
    if(omitted)throw Object.assign(failure(413,omitted.thumbnail_error),{reasonCode:omitted.thumbnail_reason});
    if(!thumbnailJobs.has(name)){
      if(thumbnailJobs.size>=120)throw failure(429,'Thumbnail processing is busy. Try again shortly.');
      const job=(async()=>{
        if(thumbnailActive>=2)await new Promise((resolve,reject)=>{const waiter={resolve,reject};background?thumbnailWaiters.push(waiter):thumbnailWaiters.unshift(waiter);});
        if(closed)throw failure(503,'Gallery is closed.');thumbnailActive++;
        let original=null,preview=null;
        try{
          original=await openFile(r);
          if(closed)throw failure(503,'Gallery is closed.');
          if(!isAudio(r.format)&&!isVideo(r.format))preview=await openImagePreview(r);
          const output=await (isAudio(r.format)?audioThumbnail:isVideo(r.format)?videoProcessor.thumbnail:renderThumbnail)({...preview||original,filename:r.file,width:r.width,height:r.height,assertCurrent:async()=>{if(closed)throw failure(503,'Gallery is closed.');if(signature(await original.handle.stat({bigint:true}))!==r.signature||preview&&signature(await preview.handle.stat({bigint:true}))!==preview.previewSignature)throw failure(409,'The asset changed while creating its thumbnail.');}});
          if(closed||removingSources.has(r.source_id)||row(id).signature!==r.signature)throw failure(409,'The image index changed while creating its thumbnail.');
          if(key(await fs.realpath(cacheDir))!==key(cacheReal)||(await fs.lstat(cacheDir)).isSymbolicLink())throw failure(403,'The Gallery thumbnail cache moved.');
          const temporary=path.join(cacheDir,'.'+name+'.'+randomUUID()+'.tmp');
          try{await fs.writeFile(temporary,output,{flag:'wx'});await fs.rename(temporary,path.join(cacheDir,name));}finally{await fs.unlink(temporary).catch(()=>{});}
          db.prepare('UPDATE images SET thumbnail_signature=? WHERE id=? AND signature=?').run(r.signature,id,r.signature);
          db.prepare("UPDATE preparation SET thumbnail_state='ready',thumbnail_error='',thumbnail_reason='',thumbnail_limit_bytes=NULL WHERE image_id=? AND signature=?").run(id,r.signature);
          await discardThumbnail(r,r.thumbnail_signature);
        }finally{await preview?.handle.close();await original?.handle.close();thumbnailActive--;thumbnailWaiters.shift()?.resolve();}
      })().finally(()=>{thumbnailJobs.delete(name);thumbnailJobSources.delete(name);});thumbnailJobs.set(name,job);thumbnailJobSources.set(name,r.source_id);
    }
    try{await thumbnailJobs.get(name);}catch(error){if(!closed){preparationIssues.record(id,r.signature,'thumbnails',error);preparationProgress(r.source_id);}throw error;}if(closed)throw failure(503,'Gallery is closed.');
    const current=row(id);if(current.signature!==r.signature)throw failure(409,'The image changed. Request its new thumbnail.');
    const result=await thumbnailCache(name);if(!result)throw failure(503,'The thumbnail was evicted. Try again.');return result;
  }
  async function readMetadata(r,options={}){
    if(closed)throw failure(503,'Gallery is closed.');
    if(deletionSources.has(r.source_id))throw failure(409,'This Gallery folder has an active file operation.');
    const task=readMetadataFile(r,options);metadataJobs.set(task,r.source_id);try{return await task;}finally{metadataJobs.delete(task);}
  }
  async function readMetadataFile(r,{background=false}={}){
    const opened=await openFile(r);
    try{
      const metadata=await readOpenedMetadata(r,opened,{background});
      if(signature(await opened.handle.stat({bigint:true}))!==r.signature||closed||row(r.id).signature!==r.signature)throw failure(409,'The image changed while reading metadata.');
      publishMetadata(r,metadata);
      scheduleSearch();
      return metadata;
    }finally{await opened.handle.close();}
  }
  async function readOpenedMetadata(r,opened,{background=false}={}){
    if(isVideo(r.format)||isAudio(r.format))return (isAudio(r.format)?videoProcessor.readAudio:videoProcessor.read)(opened.handle,opened.size,{filename:r.file,assertCurrent:async()=>{if(closed||signature(await opened.handle.stat({bigint:true}))!==r.signature)throw failure(409,'The video changed while reading metadata.');}});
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
  function schedulePreparation(){
    if(closed||preparing||preparationTimer||deletionSources.size)return;
    const run=()=>{preparationTimer=null;preparing=prepareOne().catch(()=>false).then(more=>{preparing=null;if(!closed&&more)schedulePreparation();});};
    preparationTimer=preparationDelayMs>0?setTimeout(run,preparationDelayMs):setImmediate(run);preparationTimer.unref?.();
  }
  function clearPreparationTimer(){if(preparationTimer){preparationDelayMs>0?clearTimeout(preparationTimer):clearImmediate(preparationTimer);preparationTimer=null;}}
  async function prepareOne(){
    if(closed||deletionSources.size)return;
    const availableSources=db.prepare("SELECT id FROM sources WHERE paused=0 AND status='ready' ORDER BY id").all();let next=null;
    for(let i=0;i<availableSources.length;i++){
      const s=availableSources[preparationSourceCursor++%availableSources.length];
      next=db.prepare("SELECT p.image_id FROM preparation p INDEXED BY preparation_metadata_queue JOIN images i ON i.id=p.image_id WHERE p.source_id=? AND p.metadata_state='pending' AND i.availability='available' LIMIT 1").get(s.id)||db.prepare("SELECT p.image_id FROM preparation p INDEXED BY preparation_thumbnail_queue JOIN images i ON i.id=p.image_id WHERE p.source_id=? AND p.thumbnail_state='pending' AND i.availability='available' LIMIT 1").get(s.id);
      if(next)break;
    }
    if(!next){for(const s of availableSources)preparationProgress(s.id,true);return false;}
    const r=row(next.image_id),p=json(source(r.source_id).progress);if(p){p.current=r.file;writeProgress(r.source_id,p);}
    let task=db.prepare('SELECT * FROM preparation WHERE image_id=?').get(r.id);
    if(task.metadata_state==='pending')try{await readMetadata(r,{background:true});}catch(error){if(!closed)preparationIssues.record(r.id,r.signature,'metadata',error);}
    if(closed||removingSources.has(r.source_id)||source(r.source_id).paused)return true;
    task=db.prepare('SELECT * FROM preparation WHERE image_id=?').get(r.id);
    if(task?.signature===r.signature&&task.thumbnail_state==='pending')try{const file=await thumbnail(r.id,{fresh:true,background:true});await file.handle.close();}catch(error){if(!closed)preparationIssues.record(r.id,r.signature,'thumbnails',error);}
    if(!closed){preparationProgress(r.source_id);scheduleRelations();}return true;
  }
  function stopWatch(id){
    const item=watchers.get(id);if(!item)return;clearTimeout(item.timer);item.watcher?.close();watchers.delete(id);
    const scan=scans.get(id);if(scan?.watchEntry===item)scan.cancel=true;
  }
  const currentWatch=(id,item)=>!closed&&!removingSources.has(id)&&watchers.get(id)===item;
  function queueWatch(id,filename,{retry=false}={}){
    const item=watchers.get(id);if(!item||!currentWatch(id,item))return;
    if(!retry){if(!filename)item.full=true;else if(item.paths.size<512)item.paths.add(String(filename));else item.full=true;}
    clearTimeout(item.timer);
    item.timer=setTimeout(async()=>{
      if(!currentWatch(id,item)||source(id).paused)return;
      if(scans.has(id)||deletionSources.has(id)){queueWatch(id,null,{retry:true});return;}
      const paths=item.full?null:[...item.paths];item.paths.clear();item.full=false;
      try{await scanSource(id,{watchEntry:item,paths});}
      catch(error){if(currentWatch(id,item))db.prepare('UPDATE sources SET watch_error=? WHERE id=?').run(error.message,id);}
    },Math.max(25,watchDebounceMs));item.timer.unref?.();
  }
  function startWatch(id,{reconcile=true}={}){
    if(closed)return Promise.resolve();stopWatch(id);const s=source(id);if(!s.watch_enabled||removingSources.has(id))return Promise.resolve();
    const item={watcher:null,timer:null,paths:new Set(),full:false,starting:true,cancelReconcile:false};watchers.set(id,item);
    const task=(async()=>{
      try{
        await validateRoot(s);if(!currentWatch(id,item))return;
        item.watcher=watchDirectory(s.path,{recursive:true,persistent:false},(_event,filename)=>queueWatch(id,filename));item.watcher.on('error',error=>{if(currentWatch(id,item)){stopWatch(id);db.prepare('UPDATE sources SET watch_error=? WHERE id=?').run(error.message,id);}});
        db.prepare("UPDATE sources SET watch_error='' WHERE id=?").run(id);item.starting=false;
        if(reconcile&&!s.paused&&!item.cancelReconcile){if(scans.has(id))queueWatch(id);else await scanSource(id,{watchEntry:item});}
      }catch(error){if(currentWatch(id,item)){stopWatch(id);db.prepare("UPDATE sources SET status='error',error=?,watch_error=? WHERE id=?").run(error.message,error.message,id);const p=json(source(id).progress);if(p){p.status='error';p.error=error.message;writeProgress(id,p);}}}
    })().finally(()=>watchStarts.delete(task));watchStarts.add(task);return task;
  }
  async function registerSource(p,{scan=true,watch=true,managedOutput=false}={}){
    if(typeof watch!=='boolean')throw failure(400,'Folder watching must be enabled or disabled.');
    if(typeof p!=='string'||!path.isAbsolute(p)||p.length>32768)throw failure(400,'Enter the full image folder path.');
    const full=await fs.realpath(p).catch(()=>{throw failure(400,'The image folder does not exist.');});const info=await fs.lstat(full,{bigint:true});if(!info.isDirectory())throw failure(400,'Choose a folder.');
    const ownedOutput=managedOutput&&key(full)===key(managedComfyPaths(appRoot).outputDirectory);
    if((inside(dataDir,full)||inside(full,dataDir))&&!ownedOutput)throw failure(400,'Choose an image folder separate from the AWIW data folder.');
    const existing=db.prepare('SELECT * FROM sources').all();if(existing.some(s=>inside(s.path,full)||inside(full,s.path)))throw failure(409,'This folder overlaps an existing Gallery folder.');
    const id='gallery_source_'+randomUUID();db.prepare('INSERT INTO sources(id,path,path_key,name,identity,watch_enabled) VALUES(?,?,?,?,?,?)').run(id,full,key(full),path.basename(full)||full,identity(info),watch?1:0);
    onActivity({kind:'source',sourceKind:'gallery',data:{id,name:path.basename(full)||full,path:full}});
    // Attach before the first scan so concurrent changes are observed, without
    // starting a second full reconciliation for registration or batch imports.
    if(watch)await startWatch(id,{reconcile:false});
    if(scan)await scanSource(id);return listSources().find(s=>s.id===id);
  }
  const addSource=(p,options)=>registerSource(p,options);
  async function addManagedOutputSource(environment){
    // Every AWIW managed environment uses the same visible product output root.
    // Browser requests cannot opt into indexing private application state.
    const output=environment?managedComfyOutputDirectory(environment,{appRoot}):managedComfyPaths(appRoot).outputDirectory;
    if(!output)throw failure(400,'Choose an AWIW managed environment.');
    await fs.mkdir(output,{recursive:true});
    if(key(await fs.realpath(output))!==key(output)||(await fs.lstat(output)).isSymbolicLink())throw failure(403,'The AWIW output folder was redirected.');
    const existing=listSources().find(s=>key(s.path)===key(output));
    if(existing)return existing;
    return registerSource(output,{managedOutput:true});
  }
  async function indexImageAsset(filename,{outputRoot,expectedSignature,previewPath='',postprocessing}={}){
    if(closed)throw failure(503,'Gallery is closed.');
    if(typeof filename!=='string'||!path.isAbsolute(filename)||!IMAGE_MIME[path.extname(filename).toLowerCase()])throw failure(400,'Choose a saved still image.');
    const full=path.resolve(filename),info=await fs.lstat(full,{bigint:true});
    if(!info.isFile()||info.isSymbolicLink()||key(await fs.realpath(full))!==key(full))throw failure(403,'Only an unchanged regular image can be indexed.');
    const revision=signature(info);
    if(expectedSignature!==undefined&&revision!==expectedSignature)throw failure(409,'The saved image changed before it could be indexed.');
    const output=typeof outputRoot==='string'&&path.isAbsolute(outputRoot)&&inside(outputRoot,full)?path.resolve(outputRoot):path.dirname(full);
    let previewRevision='';
    if(previewPath){
      if(typeof previewPath!=='string'||!path.isAbsolute(previewPath)||!inside(output,previewPath)||key(previewPath)===key(full)||path.extname(previewPath).toLowerCase()!=='.png')throw failure(400,'Choose the matching SDR preview inside the saved image folder.');
      previewPath=path.resolve(previewPath);const preview=await fs.lstat(previewPath,{bigint:true});
      if(!preview.isFile()||preview.isSymbolicLink()||key(await fs.realpath(previewPath))!==key(previewPath))throw failure(403,'The SDR preview must be an unchanged regular image.');
      previewRevision=signature(preview);
    }
    const provenance=postprocessing===undefined?null:JSON.stringify(postprocessing);
    if(provenance&&Buffer.byteLength(provenance)>1024*1024)throw failure(413,'The image postprocessing record is too large.');
    let registered=listSources().find(s=>inside(s.path,full));
    if(!registered){const managed=managedComfyPaths(appRoot).outputDirectory;registered=await registerSource(output,{scan:false,watch:false,managedOutput:key(output)===key(managed)});}
    const s=source(registered.id);
    if(removingSources.has(s.id)||deletionSources.has(s.id))throw failure(409,'This image folder has an active file operation.');
    if(scans.has(s.id))await scans.get(s.id).promise;
    if(closed)throw failure(503,'Gallery is closed.');
    if(removingSources.has(s.id)||deletionSources.has(s.id))throw failure(409,'This image folder has an active file operation.');
    await validateRoot(s);
    // Existing sources may cover a parent of outputRoot. Reuse the normal
    // registered-file checks so linked intermediate folders are rejected too.
    await checked(s,path.relative(s.path,full));
    if(previewPath)await checked(s,path.relative(s.path,previewPath));
    if(signature(await fs.lstat(full,{bigint:true}))!==revision||previewPath&&signature(await fs.lstat(previewPath,{bigint:true}))!==previewRevision)throw failure(409,'The saved image or its preview changed before indexing.');
    const relative=path.relative(s.path,full),relativeKey=process.platform==='win32'?relative.toLowerCase():relative;
    let record=db.prepare('SELECT id,source_id,format,signature,availability FROM images WHERE source_id=? AND relative_key=?').get(s.id,relativeKey);
    if(record){db.prepare("UPDATE images SET size=?,modified=?,signature=?,availability='available' WHERE id=?").run(Number(info.size),new Date(Number(info.mtimeMs)).toISOString(),revision,record.id);record={...record,signature:revision,availability:'available'};}
    else{const id='image_'+randomUUID(),format=path.extname(relative).slice(1).toLowerCase();db.prepare('INSERT INTO images(id,source_id,relative_path,relative_key,file,folder,format,size,modified,signature,seen_token) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,s.id,relative,relativeKey,path.basename(relative),path.dirname(relative)==='.'?'':path.dirname(relative),format,Number(info.size),new Date(Number(info.mtimeMs)).toISOString(),revision,'');record={id,source_id:s.id,format,signature:revision};}
    if(provenance||previewPath)db.prepare('INSERT INTO gallery_image_postprocessing(image_id,signature,preview_path,preview_signature,provenance) VALUES(?,?,?,?,?) ON CONFLICT(image_id) DO UPDATE SET signature=excluded.signature,preview_path=excluded.preview_path,preview_signature=excluded.preview_signature,provenance=excluded.provenance').run(record.id,revision,previewPath,previewRevision,provenance||'{}');
    enqueuePreparation(record);queries.invalidateFolders();schedulePreparation();scheduleSearch();
    memoryHistory?.saved(record.id, Boolean(provenance),postprocessing);
    return{assetId:record.id,sourceId:s.id,path:full};
  }
  async function indexSavedOutput(filename,{film,musicVideo,voiceVideo,audioTrack,videoGeneration,musicGeneration,expectedSignature,outputRoot}={},mediaType='video'){
    const music=mediaType==='audio',generation=music?musicGeneration:voiceVideo?{...structuredClone(voiceVideo),kind:'voice-video',...(audioTrack?{audioTrack:structuredClone(audioTrack)}:{})}:videoGeneration,generationTable=music?'gallery_music_generations':'gallery_video_generations';
    if(closed)throw failure(503,'Gallery is closed.');
    if(typeof filename!=='string'||!path.isAbsolute(filename)||!(music?isAudio:mediaType==='image'?(ext=>['png','jpg','jpeg','webp'].includes(String(ext).toLowerCase())):isVideo)(path.extname(filename).slice(1)))throw failure(400,`Choose a saved ${music?'music':mediaType==='image'?'picture':'video'} file.`);
    const full=path.resolve(filename),info=await fs.lstat(full,{bigint:true});
    if(!info.isFile()||info.isSymbolicLink()||key(await fs.realpath(full))!==key(full))throw failure(403,'Only an unchanged regular film can be indexed.');
    if(expectedSignature!==undefined&&signature(info)!==expectedSignature)throw failure(409,'The saved video changed before it could be indexed.');
    const generationText=generation?JSON.stringify(generation):null;
    const musicVideoText=musicVideo?JSON.stringify(musicVideo):null;
    if(musicVideoText&&musicVideoText.length>2*1024*1024)throw failure(413,'The music video production record is too large.');
    if(generationText&&generationText.length>256*1024)throw failure(413,'The video generation record is too large.');
    let registered=listSources().find(s=>inside(s.path,full));
    if(!registered){
      const managed=managedComfyPaths(appRoot).outputDirectory;
      if(generation){
        const output=typeof outputRoot==='string'&&path.isAbsolute(outputRoot)&&inside(outputRoot,full)?outputRoot:path.dirname(full);
        registered=await registerSource(output,{scan:false,watch:false,managedOutput:key(output)===key(managed)});
      }else registered=inside(managed,full)?await addManagedOutputSource():await addSource(path.dirname(full),{scan:false});
    }
    const s=source(registered.id);if(removingSources.has(s.id)||deletionSources.has(s.id))throw failure(409,'This film folder has an active file operation.');
    if(scans.has(s.id))await scans.get(s.id).promise;
    if(closed)throw failure(503,'Gallery is closed.');if(removingSources.has(s.id)||deletionSources.has(s.id))throw failure(409,'This film folder has an active file operation.');
    await validateRoot(s);
    let parent=path.dirname(full);while(key(parent)!==key(s.path)){const entry=await fs.lstat(parent);if(!entry.isDirectory()||entry.isSymbolicLink()||key(await fs.realpath(parent))!==key(parent))throw failure(403,'Film folders cannot be redirected.');parent=path.dirname(parent);}
    const current=await fs.lstat(full,{bigint:true});if(signature(current)!==signature(info))throw failure(409,'The film changed before it could be indexed.');
    if(closed)throw failure(503,'Gallery is closed.');
    const relative=path.relative(s.path,full),relativeKey=process.platform==='win32'?relative.toLowerCase():relative;
    let record=db.prepare('SELECT id,source_id,format,signature,availability FROM images WHERE source_id=? AND relative_key=?').get(s.id,relativeKey);
    if(record&&generation){
      const saved=db.prepare(`SELECT signature,generation FROM ${generationTable} WHERE image_id=?`).get(record.id),previous=json(saved?.generation);
      if(saved&&saved.signature!==signature(info)&&previous?.environmentId===generation.environmentId&&previous?.promptId===generation.promptId&&previous?.fileIndex===generation.fileIndex)throw failure(409,'This recorded media was replaced after its settings were linked. Its previous generation settings cannot be attached to the changed file.');
    }
    if(record){db.prepare("UPDATE images SET size=?,modified=?,signature=?,availability='available' WHERE id=?").run(Number(info.size),new Date(Number(info.mtimeMs)).toISOString(),signature(info),record.id);record={...record,signature:signature(info),availability:'available'};}
    else{const id='image_'+randomUUID(),format=path.extname(relative).slice(1).toLowerCase();db.prepare('INSERT INTO images(id,source_id,relative_path,relative_key,file,folder,format,size,modified,signature,seen_token) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,s.id,relative,relativeKey,path.basename(relative),path.dirname(relative)==='.'?'':path.dirname(relative),format,Number(info.size),new Date(Number(info.mtimeMs)).toISOString(),signature(info),'');record={id,source_id:s.id,format,signature:signature(info)};}
    if(film){const provenance=JSON.stringify(film);if(provenance.length>256*1024)throw failure(413,'The saved film provenance is too large.');db.prepare('INSERT INTO gallery_director_films VALUES(?,?) ON CONFLICT(image_id) DO UPDATE SET provenance=excluded.provenance').run(record.id,provenance);}
    if(generationText)db.prepare(`INSERT INTO ${generationTable} VALUES(?,?,?) ON CONFLICT(image_id) DO UPDATE SET signature=excluded.signature,generation=excluded.generation`).run(record.id,signature(info),generationText);
    if(musicVideoText)db.prepare('INSERT INTO gallery_music_videos VALUES(?,?,?) ON CONFLICT(image_id) DO UPDATE SET signature=excluded.signature,provenance=excluded.provenance').run(record.id,signature(info),musicVideoText);
    enqueuePreparation(record);queries.invalidateFolders();schedulePreparation();scheduleSearch();
    memoryHistory?.saved(record.id,true,film||musicVideo||generation);
    return{assetId:record.id,sourceId:s.id,path:full};
  }
  const indexSavedFilm=(filename,options)=>indexSavedOutput(filename,options,'video');
  const indexGeneratedMusic=(filename,options)=>indexSavedOutput(filename,options,'audio');
  // A picture the app saved into its output folder itself (a frame picked from a Set studio spin video).
  const indexSavedImage=(filename,options)=>indexSavedOutput(filename,options,'image');
  async function refreshSavedFilm(filename){
    if(closed)throw failure(503,'Gallery is closed.');
    const registered=listSources().find(s=>inside(s.path,filename));if(!registered)return;
    const relative=path.relative(registered.path,filename),relativeKey=process.platform==='win32'?relative.toLowerCase():relative;
    const record=db.prepare('SELECT id FROM images WHERE source_id=? AND relative_key=?').get(registered.id,relativeKey);if(!record)return;
    try{await fs.lstat(filename);}catch(error){if(error.code!=='ENOENT')throw error;if(closed)throw failure(503,'Gallery is closed.');db.prepare("UPDATE images SET availability='missing' WHERE id=?").run(record.id);db.prepare('DELETE FROM preparation WHERE image_id=?').run(record.id);queries.invalidateFolders();scheduleSearch();}
  }
  async function scanSource(id,{watchEntry=null,paths=null,trigger=watchEntry?'watch':'manual'}={}){
    if(closed)throw failure(503,'Gallery is closed.');if(removingSources.has(id))throw failure(409,'This Gallery folder is being removed.');
    if(deletionSources.has(id))throw failure(409,'This Gallery folder has an active file operation.');
    if(watchEntry&&!currentWatch(id,watchEntry))return;
    const s=source(id),active=scans.get(id);
    if(active){
      // The active traversal may already have enumerated the changed folder.
      // Keep one follow-up reconciliation instead of acknowledging and losing
      // an explicit refresh. Overlapping requests share that full scan; normal
      // watcher notifications still use their existing debounced subtree scan.
      if(!active.followup||!watchEntry)active.followup={trigger,watchEntry};
      return listSources().find(x=>x.id===id);
    }
    if(s.paused)return listSources().find(x=>x.id===id);
    // A successful notification for one file cannot verify a previously failed
    // folder traversal. Recover that source with a complete reconciliation.
    if(paths&&s.status==='error')paths=null;
    const control={cancel:false,promise:null,watchEntry};
    const progress={runId:randomUUID(),trigger,status:'running',phase:'discovering',discovered:0,total:null,indexed:0,unchanged:0,updated:0,added:0,missing:0,metadata:{completed:0,total:null,failed:0},thumbnails:{completed:0,total:null,failed:0},search:{completed:0,total:null,failed:0},current:'',startedAt:now(),updatedAt:now(),error:''};
    let skipped=0;db.prepare("UPDATE sources SET status='scanning',error='',scan=? WHERE id=?").run(JSON.stringify({count:0,skipped}),id);writeProgress(id,progress);scans.set(id,control);
    const assertActive=()=>{if(control.cancel||closed)throw failure(409,'Scan paused. Previously indexed images are retained.');};
    control.promise=(async()=>{
      try{
        await validateRoot(s);assertActive();const targets=[];
        for(const candidate of paths?.length?paths:['']){
          if(typeof candidate!=='string'||path.isAbsolute(candidate)||candidate.includes('\0'))throw failure(403,'Invalid watcher path.');
          const full=path.resolve(s.path,candidate);if(!inside(s.path,full))throw failure(403,'Invalid watcher path.');
          const relative=path.relative(s.path,full);
          if(relative.split(path.sep).includes('.awiw-image-previews'))continue;
          if(!targets.some(t=>inside(t.full,full))){for(let i=targets.length-1;i>=0;i--)if(inside(full,targets[i].full))targets.splice(i,1);targets.push({full,relative});}
        }
        const files=[],seen=new Set(),queue=targets.map(t=>({...t,depth:0}));
        while(queue.length){
          assertActive();const current=queue.pop();if(current.depth>64)throw failure(400,'The folder hierarchy is too deep.');
          let info;try{info=await fs.lstat(current.full);}catch(error){if(error.code==='ENOENT'||error.code==='ENOTDIR')continue;throw error;}
          if(info.isSymbolicLink()){skipped++;continue;}
          if(current.relative)await checked(s,current.relative);
          if(info.isDirectory()){
            const dir=await fs.opendir(current.full);
            for await(const entry of dir){assertActive();if(entry.isSymbolicLink()){skipped++;continue;}const full=path.join(current.full,entry.name),relative=path.relative(s.path,full);
              if(entry.isDirectory()&&entry.name!=='.awiw-image-previews')queue.push({full,relative,depth:current.depth+1});
              else if(entry.isFile()&&MIME[path.extname(entry.name).toLowerCase()]){files.push({full,relative});progress.discovered++;if(progress.discovered>250000)throw failure(400,'This folder exceeds the 250,000 media file scan limit.');if(progress.discovered%256===0){progress.current=relative;writeProgress(id,progress);await yieldTurn();}}
            }
          }else if(info.isFile()&&MIME[path.extname(current.full).toLowerCase()]){files.push(current);progress.discovered++;}
        }
        progress.total=files.length;progress.phase='indexing';writeProgress(id,progress);
        const cachedNames=paths?null:new Set(await fs.readdir(cacheDir));
        for(let offset=0;offset<files.length;offset+=64){
          assertActive();const batch=[];
          for(const file of files.slice(offset,offset+64)){
            let info;try{info=await fs.lstat(file.full,{bigint:true});}catch(error){if(error.code==='ENOENT'){skipped++;continue;}throw error;}
            if(info.isSymbolicLink()||!info.isFile()){skipped++;continue;}batch.push({...file,info});
          }
          measureRuntimeSync('gallery.scanBatch',()=>{db.exec('BEGIN');try{
            for(const file of batch){
              const rel=file.relative,relkey=process.platform==='win32'?rel.toLowerCase():rel,sig=signature(file.info);
              let old=db.prepare('SELECT id,source_id,format,signature,availability,metadata_signature,metadata_revision,thumbnail_signature FROM images WHERE source_id=? AND relative_key=?').get(id,relkey);
              if(old){seen.add(old.id);if(old.signature===sig&&old.availability==='available')progress.unchanged++;
                else{db.prepare("UPDATE images SET size=?,modified=?,signature=?,availability='available' WHERE id=?").run(Number(file.info.size),new Date(Number(file.info.mtimeMs)).toISOString(),sig,old.id);progress.updated++;old={...old,signature:sig,availability:'available'};}
              }else{
                const imageId='image_'+randomUUID(),ext=path.extname(rel).toLowerCase();
                db.prepare('INSERT INTO images(id,source_id,relative_path,relative_key,file,folder,format,size,modified,signature,seen_token) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(imageId,id,rel,relkey,path.basename(rel),path.dirname(rel)==='.'?'':path.dirname(rel),ext==='.jpeg'?'jpg':ext.slice(1),Number(file.info.size),new Date(Number(file.info.mtimeMs)).toISOString(),sig,'');old={id:imageId,source_id:id,format:ext==='.jpeg'?'jpg':ext.slice(1),signature:sig};seen.add(imageId);progress.added++;
              }
              enqueuePreparation(old,{cachedNames});progress.indexed++;progress.current=rel;
            }
            db.exec('COMMIT');
          }catch(error){db.exec('ROLLBACK');throw error;}});
          queries.invalidateFolders();db.prepare('UPDATE sources SET scan=? WHERE id=?').run(JSON.stringify({count:progress.indexed,skipped}),id);writeProgress(id,progress);scheduleSearch();await yieldTurn();
        }
        await validateRoot(s);assertActive();
        const candidates=targets.some(t=>!t.relative)?db.prepare('SELECT id,relative_path,availability FROM images WHERE source_id=?').all(id):targets.flatMap(t=>{
          const relativeKey=process.platform==='win32'?t.relative.toLowerCase():t.relative,prefix=relativeKey+path.sep;
          return db.prepare('SELECT id,relative_path,availability FROM images WHERE source_id=? AND (relative_key=? OR (relative_key>=? AND relative_key<?))').all(id,relativeKey,prefix,prefix+'\u{10ffff}');
        });
        for(let offset=0;offset<candidates.length;offset+=128){
          assertActive();db.exec('BEGIN');try{for(const old of candidates.slice(offset,offset+128)){
            if(!seen.has(old.id)&&old.availability!=='missing'&&targets.some(t=>inside(t.full,path.join(s.path,old.relative_path)))){db.prepare("UPDATE images SET availability='missing' WHERE id=?").run(old.id);db.prepare('DELETE FROM preparation WHERE image_id=?').run(old.id);progress.missing++;}
          }db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}await yieldTurn();
        }
        assertActive();progress.phase='preparing';db.prepare("UPDATE sources SET status='ready',error='',scan=?,last_scan_at=? WHERE id=?").run(JSON.stringify({count:progress.indexed,skipped}),now(),id);writeProgress(id,progress);
      }catch(error){
        if(!closed&&!removingSources.has(id)){const paused=control.cancel||source(id).paused;progress.status=paused?'paused':'error';progress.error=paused?'':error.message;db.prepare("UPDATE sources SET status=?,error=?,scan=? WHERE id=?").run(paused?'paused':'error',paused?'':error.message,JSON.stringify({count:progress.indexed,skipped}),id);writeProgress(id,progress);}
      }finally{
        scans.delete(id);
        if(!closed&&!removingSources.has(id)){
          if(control.followup&&!source(id).paused&&!deletionSources.has(id))void scanSource(id,control.followup).catch(()=>{});
          preparationProgress(id,true);schedulePreparation();scheduleSearch();
        }
      }
    })();return listSources().find(x=>x.id===id);
  }
  async function pauseSource(id){
    const s=source(id);db.prepare("UPDATE sources SET paused=1,status='paused' WHERE id=?").run(id);const scan=scans.get(id);if(scan)scan.cancel=true;const item=watchers.get(id);if(item){clearTimeout(item.timer);item.cancelReconcile=true;}
    const p=json(s.progress);if(p){p.status='paused';writeProgress(id,p);}return listSources().find(x=>x.id===id);
  }
  async function waitForScans(){
    // A finishing scan can admit its coalesced successor. Drain until the
    // source owner is idle rather than observing only the first snapshot.
    for(;;){
      const pending=[...startup,...watchStarts,...[...scans.values()].map(scan=>scan.promise)];
      if(!pending.length)return;
      await Promise.allSettled(pending);
    }
  }
  async function resumeSource(id){
    source(id);db.prepare("UPDATE sources SET paused=0,error='' WHERE id=?").run(id);
    // Admit the refresh through the same owner while a prior scan drains.
    // Waiting here would release concurrent API requests in separate waves,
    // each scheduling another traversal after the first follow-up began.
    // A deliberate rescan can retry videos after decoder installation or a
    // temporary limit. Ordinary watcher events do not loop over omissions.
    for(const stage of ['metadata','thumbnail'])db.prepare(`UPDATE preparation SET ${stage}_state='pending',${stage}_error='',${stage}_reason='' WHERE source_id=? AND ${stage}_state='skipped' AND ${stage}_reason LIKE 'video-%'`).run(id);
    db.prepare("UPDATE preparation SET metadata_error=CASE WHEN metadata_state='failed' THEN '' ELSE metadata_error END,metadata_reason=CASE WHEN metadata_state='failed' THEN '' ELSE metadata_reason END,thumbnail_error=CASE WHEN thumbnail_state='failed' THEN '' ELSE thumbnail_error END,thumbnail_reason=CASE WHEN thumbnail_state='failed' THEN '' ELSE thumbnail_reason END,metadata_state=CASE WHEN metadata_state='failed' THEN 'pending' ELSE metadata_state END,thumbnail_state=CASE WHEN thumbnail_state='failed' THEN 'pending' ELSE thumbnail_state END,error='' WHERE source_id=?").run(id);
    searchIndex.retry(id);relationIndex.retry(id);scheduleSearch();
    return scanSource(id);
  }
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
    if(closed)throw failure(503,'Gallery is closed.');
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
  async function reminiquePicture(id,excluded,signal,experience){
    const picture=await detail(id,{remote:false});
    signal?.throwIfAborted();
    const r=row(id);
    if(r.source_status!=='ready'||r.metadata_signature!==r.signature||r.metadata_revision!==galleryMetadataRevision(r.format))
      throw failure(409,'The picture index is updating.');
    const checked=await openFile(r);
    await checked.handle.close();
    signal?.throwIfAborted();
    const current=row(id);
    if(current.signature!==r.signature||current.metadata!==r.metadata||current.source_status!=='ready'||excluded.has(id)
      ||modelLinks.revision(current,picture.generationReferences)!==picture.modelLinksRevision)
      throw failure(409,'The picture changed.');
    return pictureKnowledge({picture,library,db,excluded,experience});
  }

  async function detail(id,{remote=false,_attempt=0}={}){
    if(closed)throw failure(503,'Gallery is closed.');
    let r=row(id),metadata=decodeGalleryMetadata(r.metadata);if(!Array.isArray(metadata?.references)||!Array.isArray(metadata?.parameters))metadata=null;
    if(remote){const checked=await openFile(r);await checked.handle.close();if(r.metadata_signature!==r.signature)metadata=null;}
    const requiredRevision=galleryMetadataRevision(r.format),legacyExif=requiredRevision>GALLERY_METADATA_REVISION&&r.metadata_revision<requiredRevision;
    if(r.availability==='missing')metadata||={status:'not_read',source:'',metadataFormat:'unknown',positive:'',negative:'',parameters:[],references:[],workflow:null,promptGraph:null,keys:[],raw:{},width:r.width,height:r.height};
    else if(!metadata||legacyExif&&r.metadata_signature===r.signature&&r.source_status==='ready'){metadata=await readMetadata(r);r=row(id);}else if(r.metadata_signature!==r.signature||r.metadata_revision!==requiredRevision){enqueuePreparation(r);schedulePreparation();}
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
    if(closed)throw failure(503,'Gallery is closed.');
    const current=row(id);if(remote&&current.signature!==r.signature)throw failure(409,'The image index changed while reading its details.');
    if(modelLinks.revision(current,generationReferences)!==modelLinksRevision){if(_attempt<1)return detail(id,{_attempt:_attempt+1});throw failure(409,'The image model links changed. Reload the image details.');}
    if(!remote&&_attempt<1&&(current.metadata_signature!==r.metadata_signature||current.metadata_revision!==r.metadata_revision))return detail(id,{_attempt:_attempt+1});
    if(remote){const verified=await openFile(r);await verified.handle.close();}
    const known=relations.filter(relation=>relation.remote),primary=known.find(relation=>['checkpoint','diffusion'].includes(relation.reference.kind))||known[0];
    const previous=json(r.summary,{});
    const civitaiStatus=relations.some(relation=>relation.error)?'error':known.length?(known.length===relations.length?'identified':'partial'):remote?'unresolved':previous.civitaiStatus||'not-checked';
    const summary={metadataSource:metadata.source,metadataStatus:metadata.status,...workflowPresence(metadata),width:metadata.width,height:metadata.height,baseModel:primary?.remote.baseModel||'',modelName:primary?.remote.name||'',referenceCount:metadata.references.length,civitaiStatus,checkedAt:remote?now():previous.checkedAt||primary?.remote.checkedAt||null,...(metadata.video?{video:metadata.video,duration:metadata.video.duration}:{}),...(metadata.audio?{audio:metadata.audio,duration:metadata.audio.duration}:{})};
    const summaryText=JSON.stringify(summary);
    if(current.summary!==summaryText)db.prepare('UPDATE images SET summary=? WHERE id=? AND metadata_signature=? AND metadata_revision=?').run(summaryText,id,r.metadata_signature,r.metadata_revision);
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
    return{...dto({...current,metadata_signature:r.metadata_signature,metadata_revision:r.metadata_revision,summary:summaryText}),width:metadata.width,height:metadata.height,path:path.join(r.source_path,r.relative_path),sourcePath:r.source_path,metadata:effective,originalMetadata:metadata,generationReferences,modelLinksRevision,annotation,relations,...(musicVideo?{musicVideo}:{}),...(directorFilm?{directorFilm}:{}),...(videoGeneration?{videoGeneration}:{}),...(voiceVideo?{voiceVideo,audioTrack:voiceVideo.audioTrack}:{}),...(musicGeneration?{musicGeneration}:{}),...(radioGeneration?{radioGeneration}:{}),...(voiceGeneration?{voiceGeneration}:{}),...(postprocessing?{postprocessing}:{}),collections:db.prepare('SELECT collection_id FROM collection_images WHERE image_id=?').all(id).map(x=>x.collection_id)};
  }
  function assertFileOperation(id){
    // Stop rejects new work, but a leased file operation must still be able to
    // commit or roll back filesystem changes before the catalog is disposed.
    if(catalogDisposed||closed&&![...deletionSources.values()].some(entry=>!entry.released&&entry.snapshots.has(id)))throw failure(503,'Gallery is closed.');
  }
  function getDeletionAsset(id){
    assertFileOperation(id);const r=row(id),full=path.resolve(r.source_path,r.relative_path);
    if(!inside(r.source_path,full)||key(full)===key(r.source_path))throw failure(409,'The recorded image path is outside its Gallery folder.');
    return{id,kind:'image',sourceId:r.source_id,path:full,name:r.file,signature:r.signature,root:r.source_path,rootIdentity:r.source_identity,availability:dto(r).availability};
  }
  async function refreshDeletionAsset(id){
    if(closed)throw failure(503,'Gallery is closed.');
    const before=getDeletionAsset(id),r=row(id),entry=deletionSources.get(r.source_id),snapshot=entry?.snapshots.get(id);
    if(!snapshot||entry.released)throw failure(409,'The image needs a file-operation lease before refreshing.');
    const assertSnapshot=()=>{
      if(closed)throw failure(503,'Gallery is closed.');
      const current=getDeletionAsset(id);
      if(deletionSources.get(r.source_id)!==entry||entry.released||entry.snapshots.get(id)!==snapshot||
        ['sourceId','path','root','rootIdentity','signature','availability'].some(field=>current[field]!==before[field]||snapshot[field]!==before[field]))throw failure(409,'The indexed image changed while refreshing the file operation.');
      if(current.availability!=='available')throw failure(409,'Verify the Gallery folder before changing this file.');
    };
    assertSnapshot();
    const indexedIdentity=r.signature.split(':');
    if(indexedIdentity.length!==5)throw failure(409,'The indexed file identity is invalid. Rescan its folder.');
    const opened=await openFile(r,{revision:false});
    try{
      const info=await opened.handle.stat({bigint:true}),nextSignature=signature(info);
      if(identity(info)!==indexedIdentity.slice(0,2).join(':'))throw failure(409,'The indexed file was replaced. Rescan its folder before deleting.');
      const current={...r,signature:nextSignature};
      const needsMetadata=nextSignature!==r.signature;
      // Read under the caller's existing lease. Publish nothing until the
      // current file, path and catalog binding agree after metadata preparation.
      const metadata=needsMetadata?await readOpenedMetadata(current,opened):null;
      const full=await checked({path:r.source_path,identity:r.source_identity},r.relative_path),pathInfo=await fs.lstat(full,{bigint:true});
      if(!pathInfo.isFile()||pathInfo.isSymbolicLink()||signature(pathInfo)!==nextSignature||signature(await opened.handle.stat({bigint:true}))!==nextSignature)throw failure(409,'The image changed while refreshing its metadata.');
      await validateRoot({path:r.source_path,identity:r.source_identity});
      if(signature(await fs.lstat(full,{bigint:true}))!==nextSignature||signature(await opened.handle.stat({bigint:true}))!==nextSignature)throw failure(409,'The image changed before refreshing its metadata could be saved.');
      assertSnapshot();
      if(needsMetadata){
        db.exec('BEGIN IMMEDIATE');
        try{
          const updated=db.prepare("UPDATE images SET size=?,modified=?,signature=?,availability='available' WHERE id=? AND source_id=? AND signature=?").run(Number(info.size),new Date(Number(info.mtimeMs)).toISOString(),nextSignature,id,r.source_id,r.signature);
          if(updated.changes!==1)throw failure(409,'The indexed image changed while refreshing its metadata.');
          db.prepare("INSERT INTO preparation(image_id,source_id,signature,metadata_state,thumbnail_state) VALUES(?,?,?,?,?) ON CONFLICT(image_id) DO UPDATE SET signature=excluded.signature,metadata_state=excluded.metadata_state,thumbnail_state=excluded.thumbnail_state,error='',metadata_error='',metadata_reason='',thumbnail_error='',thumbnail_reason='',thumbnail_limit_bytes=NULL").run(id,r.source_id,nextSignature,'pending',r.thumbnail_signature===nextSignature?'ready':'pending');
          publishMetadata(current,metadata);db.exec('COMMIT');
        }catch(error){db.exec('ROLLBACK');throw error;}
        queries.invalidateFolders();scheduleSearch();scheduleRelations();
      }
      const refreshed=getDeletionAsset(id);entry.snapshots.set(id,refreshed);return refreshed;
    }finally{await opened.handle.close();}
  }
  async function acquireGalleryLease(ids,{sourceIds=[],missingRecords=false}={}){
    if(closed)throw failure(503,'Gallery is closed.');
    const snapshots=new Map([...new Set(ids)].map(id=>[id,getDeletionAsset(id)])),sources=[...new Set([...sourceIds,...[...snapshots.values()].map(a=>a.sourceId)])];
    for(const sourceId of sources){const s=source(sourceId);if(removingSources.has(sourceId)||deletionSources.has(sourceId))throw failure(409,'This Gallery folder has an active file operation.');if(missingRecords&&(!['ready','paused'].includes(s.status)||scans.has(sourceId)))throw failure(409,'Only confirmed missing files can have their records removed. Scan the Gallery folder first.');}
    let finish;const finished=new Promise(resolve=>{finish=resolve;});
    const entries=sources.map(sourceId=>{const entry={snapshots,released:false,rescan:false,finished};deletionSources.set(sourceId,entry);clearProgressTimer(sourceId);return[sourceId,entry];});clearPreparationTimer();
    if(searchTimer){clearImmediate(searchTimer);searchTimer=null;}if(relationTimer){clearTimeout(relationTimer);relationTimer=null;}
    const release=()=>{
      const released=[];
      for(const [sourceId,entry] of entries){if(entry.released)continue;entry.released=true;if(deletionSources.get(sourceId)===entry)deletionSources.delete(sourceId);released.push([sourceId,entry]);}
      finish();
      for(const [sourceId,entry] of released){if(closed)continue;if(entry.rescan&&!source(sourceId).paused)void scanSource(sourceId,{trigger:'file-action'}).catch(()=>{});preparationProgress(sourceId,true);}
      if(!closed){schedulePreparation();scheduleSearch();scheduleRelations();}
    };
    try{
      for(const [sourceId,entry] of entries){const scan=scans.get(sourceId);if(scan){entry.rescan=true;scan.cancel=true;await scan.promise;}}
      await preparing;
      await Promise.allSettled([...metadataJobs].filter(([,target])=>sources.includes(target)).map(([task])=>task));
      await Promise.allSettled([...thumbnailRequests].filter(([,target])=>sources.includes(target)).map(([task])=>task));
      await Promise.allSettled([...thumbnailJobs].filter(([name])=>sources.includes(thumbnailJobSources.get(name))).map(([,task])=>task));
      await searching;await relating;
      for(const [id,before] of snapshots){const current=getDeletionAsset(id);
        if(current.path!==before.path||current.signature!==before.signature)throw failure(409,'The image changed while preparing the file operation.');
        if(missingRecords?current.availability!=='missing':current.availability!=='available')throw failure(409,missingRecords?'Only confirmed missing files can have their records removed. Scan the Gallery folder first.':'Verify the Gallery folder before changing this file.');}
      for(const sourceId of sources)await validateRoot(source(sourceId));return release;
    }catch(cause){release();throw cause;}
  }
  const acquireAssetLease=(ids,{sourceIds=[]}={})=>acquireGalleryLease(ids,{sourceIds});
  const acquireDeletionLease=id=>acquireAssetLease([id]);
  async function removeImageRecord(id){
    if(closed)throw failure(503,'Gallery is closed.');
    const before=getDeletionAsset(id);
    if(before.availability!=='missing')throw failure(409,'Only confirmed missing files can have their records removed. Scan the Gallery folder first.');
    const release=await acquireGalleryLease([id],{missingRecords:true});
    try{
      const s=source(before.sourceId);
      const assertUnchanged=()=>{
        if(closed)throw failure(503,'Gallery is closed.');
        const current=getDeletionAsset(id);
        if(['sourceId','path','root','rootIdentity','signature','availability'].some(field=>current[field]!==before[field])||!['ready','paused'].includes(source(before.sourceId).status))throw failure(409,'The indexed file changed. Reload its details before removing its record.');
      };
      const assertAbsent=async()=>{
        await validateRoot(s);
        // A genuinely absent subfolder is valid. Access failures and redirected
        // parents are not proof that the original file is missing.
        let parent=s.path;
        for(const part of path.relative(s.path,path.dirname(before.path)).split(path.sep).filter(Boolean)){
          parent=path.join(parent,part);
          try{const info=await fs.lstat(parent);if(!info.isDirectory()||info.isSymbolicLink()||key(await fs.realpath(parent))!==key(parent))throw failure(409,'The file location cannot be verified. Scan the Gallery folder again.');}
          catch(cause){if(cause.code==='ENOENT')break;throw failure(409,'The file location cannot be verified. Scan the Gallery folder again.');}
        }
        try{await fs.lstat(before.path);}
        catch(cause){if(cause.code==='ENOENT')return;throw failure(409,'The file location cannot be verified. Scan the Gallery folder again.');}
        throw failure(409,'The file exists again. Scan the Gallery folder to restore it to the library.');
      };
      assertUnchanged();await assertAbsent();await assertAbsent();assertUnchanged();
      // Only catalog rows are removed. Foreign keys also remove this asset's
      // search, collections, preparation and provenance projections. Originals,
      // companion files and cached previews are never changed by this action.
      db.prepare('DELETE FROM images WHERE id=?').run(id);
      queries.invalidateFolders();
      return{removed:true,id};
    }finally{release();}
  }
  function assertMoveDestination({sourceId,path:target,id}){
    if(catalogDisposed)throw failure(503,'Gallery is closed.');
    const s=source(sourceId);if(!inside(s.path,target)||key(s.path)===key(target))throw failure(409,'The destination is outside its registered Gallery folder.');
    const relative=path.relative(s.path,target),relativeKey=process.platform==='win32'?relative.toLowerCase():relative;
    if(db.prepare('SELECT id FROM images WHERE source_id=? AND relative_key=? AND id<>?').get(sourceId,relativeKey,id))throw failure(409,'The destination already has a saved Gallery record. Choose another folder.');
  }
  function getMoveReceipt(operationId){if(catalogDisposed)throw failure(503,'Gallery is closed.');const receipt=db.prepare('SELECT result FROM gallery_move_receipts WHERE operation_id=?').get(operationId);return receipt?json(receipt.result):null;}
  async function commitMove({id,operationId,sourceId,path:target,previousPath,signature:expectedSignature}){
    assertFileOperation(id);const receipt=getMoveReceipt(operationId);if(receipt){if(receipt.id!==id)throw failure(409,'The move operation identity was reused.');return receipt;}
    const r=row(id),entry=deletionSources.get(r.source_id),snapshot=entry?.snapshots.get(id),destination=source(sourceId);
    if(!snapshot||!deletionSources.has(sourceId))throw failure(409,'The source and destination need a file-operation lease.');
    if(key(path.join(r.source_path,r.relative_path))!==key(previousPath))throw failure(409,'The indexed image location changed.');
    assertMoveDestination({sourceId,path:target,id});await validateRoot(destination);
    let parent=path.dirname(target);while(true){const stat=await fs.lstat(parent);if(!stat.isDirectory()||stat.isSymbolicLink())throw failure(409,'The destination folder changed.');if(parent===path.dirname(parent))break;parent=path.dirname(parent);}
    const info=await fs.lstat(target,{bigint:true}),nextSignature=signature(info);
    if(!info.isFile()||info.isSymbolicLink()||nextSignature!==expectedSignature||key(await fs.realpath(target))!==key(target))throw failure(409,'The moved image changed before indexing.');
    // Image IDs are stable. Copy the small cached thumbnail to its new file revision,
    // while leaving the old cache intact until the metadata transaction succeeds.
    let thumbnailSignature=r.thumbnail_signature;
    if(r.thumbnail_signature===r.signature){
      const cached=await cacheFile(thumbName(r,r.signature));
      if(cached){await cached.handle.close();const next=path.join(cacheDir,thumbName(r,nextSignature));if(next!==path.join(cacheDir,thumbName(r,r.signature)))await fs.copyFile(path.join(cacheDir,thumbName(r,r.signature)),next,constants.COPYFILE_EXCL).catch(e=>{if(e.code!=='EEXIST')throw e;});thumbnailSignature=nextSignature;}else thumbnailSignature='';
    }
    if(signature(await fs.lstat(target,{bigint:true}))!==nextSignature)throw failure(409,'The moved image changed during cache preparation.');
    const relative=path.relative(destination.path,target),relativeKey=process.platform==='win32'?relative.toLowerCase():relative,result={kind:'image',id,sourceId,path:target,availability:'available'};
    assertFileOperation(id);
    db.exec('BEGIN IMMEDIATE');try{
      db.prepare("UPDATE images SET source_id=?,relative_path=?,relative_key=?,file=?,folder=?,size=?,modified=?,signature=?,metadata_signature=?,thumbnail_signature=?,availability='available' WHERE id=?").run(sourceId,relative,relativeKey,path.basename(target),path.dirname(relative)==='.'?'':path.dirname(relative),Number(info.size),new Date(Number(info.mtimeMs)).toISOString(),nextSignature,r.metadata_signature===r.signature?nextSignature:r.metadata_signature,thumbnailSignature,id);
      db.prepare('UPDATE preparation SET source_id=?,signature=? WHERE image_id=?').run(sourceId,nextSignature,id);
      db.prepare('UPDATE gallery_video_generations SET signature=? WHERE image_id=? AND signature=?').run(nextSignature,id,r.signature);
      db.prepare('UPDATE gallery_music_generations SET signature=? WHERE image_id=? AND signature=?').run(nextSignature,id,r.signature);
      db.prepare('UPDATE gallery_music_videos SET signature=? WHERE image_id=? AND signature=?').run(nextSignature,id,r.signature);
      // An HDR picture keeps its saved preview and edit settings when it moves (the preview stays where it was saved).
      db.prepare('UPDATE gallery_image_postprocessing SET signature=? WHERE image_id=? AND signature=?').run(nextSignature,id,r.signature);
      productionLinks.moveSignature(id,r.signature,nextSignature);
      db.prepare('INSERT INTO gallery_move_receipts VALUES(?,?,?)').run(operationId,id,JSON.stringify(result));db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    queries.invalidateFolders();return result;
  }
  function getDeletionReceipt(operationId){
    if(catalogDisposed)throw failure(503,'Gallery is closed.');const receipt=db.prepare('SELECT result FROM gallery_deletion_receipts WHERE operation_id=?').get(operationId);
    return receipt?json(receipt.result):null;
  }
  async function commitDeletion({id,deleteMetadata,operationId}={}){
    assertFileOperation(id);
    if(typeof deleteMetadata!=='boolean'||typeof operationId!=='string'||!operationId||operationId.length>200)throw failure(400,'Provide a deletion operation and metadata choice.');
    const receipt=db.prepare('SELECT * FROM gallery_deletion_receipts WHERE operation_id=?').get(operationId);
    if(receipt){if(receipt.image_id!==id||receipt.delete_metadata!==Number(deleteMetadata))throw failure(409,'The deletion operation identity was reused.');return json(receipt.result);}
    const current=getDeletionAsset(id),entry=deletionSources.get(current.sourceId);
    const snapshot=entry?.snapshots.get(id);if(!snapshot)throw failure(409,'The image needs a deletion lease.');
    if(current.path!==snapshot.path||current.signature!==snapshot.signature)throw failure(409,'The indexed image changed during deletion.');
    const s=source(current.sourceId);await validateRoot(s);
    let parent=s.path;
    for(const part of path.relative(s.path,path.dirname(current.path)).split(path.sep).filter(Boolean)){
      parent=path.join(parent,part);try{const info=await fs.lstat(parent);if(!info.isDirectory()||info.isSymbolicLink()||key(await fs.realpath(parent))!==key(parent))throw failure(409,'The deleted image location changed.');}catch(cause){if(cause.code==='ENOENT')break;throw cause;}
    }
    const absent=async()=>{try{await fs.lstat(current.path);}catch(cause){if(cause.code==='ENOENT')return;throw failure(409,'The deleted image location cannot be verified.');}throw failure(409,'The image file still exists or was replaced.');};
    await absent();await validateRoot(s);await absent();assertFileOperation(id);
    const r=row(id),result={kind:'image',id,recordRemoved:deleteMetadata,availability:deleteMetadata?'removed':'missing'};
    if(deleteMetadata)for(const sig of new Set([r.signature,r.thumbnail_signature].filter(Boolean))){const name=thumbName(r,sig),cached=await cacheFile(name);if(cached){await cached.handle.close();await fs.unlink(path.join(cacheDir,name));}}
    // Cache I/O yields; prove the original has not reappeared before committing.
    await validateRoot(s);await absent();assertFileOperation(id);
    db.exec('BEGIN IMMEDIATE');try{
      if(deleteMetadata)db.prepare('DELETE FROM images WHERE id=?').run(id);
      else{db.prepare("UPDATE images SET availability='missing' WHERE id=?").run(id);db.prepare('DELETE FROM preparation WHERE image_id=?').run(id);}
      db.prepare('INSERT INTO gallery_deletion_receipts VALUES(?,?,?,?)').run(operationId,id,Number(deleteMetadata),JSON.stringify(result));db.exec('COMMIT');
    }catch(cause){db.exec('ROLLBACK');throw cause;}
    queries.invalidateFolders();return result;
  }
  const galleryTableMedia=value=>{if(value!==undefined&&!['image','video'].includes(value))throw failure(400,'The library table shows pictures or videos.');};
  async function handle({method,path:route,query={},body={},signal}){
    if(!/^\/api\/gallery(?:\/|$)/.test(route))return null;if(closed)throw failure(503,'Gallery is closed.');
    const annotationBody=body;
    const q=query instanceof URLSearchParams?Object.fromEntries(query):query||{};body=body||{};
    const recentTiming=route==='/api/gallery/recent'&&method==='GET'&&q.timing==='1'?{started:performance.now(),background:runtimeLatencySnapshot(),productionReused:Boolean(productionRefreshing),projection:{}}:null;
    if(route==='/api/gallery/recent'&&q.timing!==undefined&&q.timing!=='1')throw failure(400,'Choose the numeric recent-media timing view.');
    const productionStarted=recentTiming?performance.now():0;
    // A later page of the same list keeps the links its first page just read:
    // re-reading them for every page made scrolling through the library wait.
    const laterPage=route==='/api/gallery/images'&&Number(q.offset)>0;
    const productionState=laterPage?{...productionLinksState}:method==='GET'&&['/api/gallery/sources','/api/gallery/images','/api/gallery/recent','/api/gallery/collections','/api/gallery/facets','/api/gallery/origins','/api/gallery/table'].includes(route)?await refreshProductionLinks(recentTiming?{onStage:(stage,ms)=>{const row=recentTiming.projection[stage]||={ms:0,calls:0};row.ms+=ms;row.calls++;}}:{}):null;
    if(recentTiming)recentTiming.productionMs=performance.now()-productionStarted;
    const characterStarted=recentTiming?performance.now():0;
    if(!laterPage&&method==='GET'&&['/api/gallery/sources','/api/gallery/images','/api/gallery/recent','/api/gallery/collections','/api/gallery/facets','/api/gallery/origins','/api/gallery/table'].includes(route))await refreshCharacterLinks();
    if(recentTiming)recentTiming.characterMs=performance.now()-characterStarted;
    if(route==='/api/gallery/preparation/issues'){
      if(method!=='GET')throw failure(405,'Method not allowed');
      if(q.sourceId)source(q.sourceId);
      mediaScope(q.mediaType);
      return{data:preparationIssues.list({sourceId:q.sourceId,mediaType:q.mediaType,offset:finite(q.offset,0,0,100000000),limit:finite(q.limit,50,1,200)})};
    }
    if(route==='/api/gallery/sources/batch'){
      if(method!=='POST')throw failure(405,'Method not allowed');
      return{data:await registerSourceBatch(body.paths,{register:p=>addSource(p,{scan:false}),scan:scanSource})};
    }
    // Files of my library that share only a name with what pictures wrote: one list, one answer per file.
    if(route==='/api/gallery/name-matches'){
      const model=id=>{const found=library?.getModel?.(id);return found&&found.availability==='available'&&found.file?found:null;},reference=found=>({kind:found.kind,name:String(found.file).split(/[\\/]/).at(-1)});
      if(method==='POST'){
        if(!answerFilenameMatch)throw failure(503,'File-name answers are unavailable.');
        const found=typeof body.modelId==='string'?model(body.modelId):null;if(!found)throw failure(404,'That model is not in the library.');
        answerFilenameMatch(reference(found),body.choice,found.id);scheduleRelations();
      }else if(method!=='GET')throw failure(405,'Method not allowed.');
      const counted=new Map(db.prepare("SELECT model_id id,COUNT(*) n FROM gallery_model_relations WHERE basis IN ('filename','filename · confirmed by user') GROUP BY model_id").all().map(row=>[row.id,row.n]));
      const answers=new Map((localFilenameAnswers?.()||[]).map(answer=>[answer.modelId,answer.choice]));
      const found=[...new Set([...counted.keys(),...answers.keys()])].map(model).filter(Boolean);
      const resolved=[];for(let at=0;at<found.length;at+=200){const part=found.slice(at,at+200).map(reference);resolved.push(...(resolveResources?await resolveResources(part,{remote:false}):await fallbackRelations(part)));}
      const items=found.map((value,index)=>{const own=(resolved[index]?.candidates||[]).find(candidate=>candidate.id===value.id),answer=answers.get(value.id)||'';
        return answer||own?.offer?{modelId:value.id,name:value.metadataSummary?.title||value.displayName||value.name,file:reference(value).name,kind:value.kind,pictures:counted.get(value.id)||0,answer}:null;}).filter(Boolean)
        .sort((a,b)=>(a.answer?1:0)-(b.answer?1:0)||b.pictures-a.pictures||a.file.localeCompare(b.file));
      return{data:{items,waiting:items.filter(item=>!item.answer).length,relations:relationIndex.counts()}};
    }
    if(route==='/api/gallery/sources'){
      if(method==='GET')return{data:{items:listSources(q),...productionStatus(productionState)}};
      if(method==='POST')return{status:201,data:await addSource(body.path)};
    }
    let match=route.match(/^\/api\/gallery\/sources\/([^/]+)(\/scan|\/cancel|\/watch|\/pause|\/resume)?$/);
    if(match){const id=match[1];source(id);if(removingSources.has(id)||deletionSources.has(id))throw failure(409,'This Gallery folder has an active file operation.');
      if(method==='POST'&&['/scan','/resume'].includes(match[2]))return{status:202,data:await resumeSource(id)};
      if(method==='POST'&&['/cancel','/pause'].includes(match[2]))return{data:await pauseSource(id)};
      if(method==='POST'&&match[2]==='/watch'){if(typeof body.enabled!=='boolean')throw failure(400,'Folder watching must be enabled or disabled.');db.prepare("UPDATE sources SET watch_enabled=?,watch_error='' WHERE id=?").run(body.enabled?1:0,id);if(body.enabled)await startWatch(id);else stopWatch(id);return{data:listSources().find(s=>s.id===id)};}
      if(method==='DELETE'&&!match[2]){if(deletionSources.has(id))throw failure(409,'Wait for this folder file operation before removing it.');removingSources.add(id);clearProgressTimer(id);progressTimes.delete(id);try{stopWatch(id);const scan=scans.get(id);if(scan){scan.cancel=true;await scan.promise;}await preparing;await Promise.allSettled([...thumbnailJobs].filter(([name])=>thumbnailJobSources.get(name)===id).map(([,job])=>job));if(closed)throw failure(503,'Gallery is closed.');const old=db.prepare("SELECT id,signature,thumbnail_signature FROM images WHERE source_id=?").all(id);const removedSource=source(id);db.prepare('DELETE FROM sources WHERE id=?').run(id);onActivity({kind:'source',sourceKind:'gallery',action:'removed',data:removedSource});queries.invalidateFolders();for(const r of old)for(const sig of new Set([r.signature,r.thumbnail_signature].filter(Boolean))){const cached=await cacheFile(thumbName(r,sig));if(cached){await cached.handle.close();await fs.unlink(path.join(cacheDir,thumbName(r,sig))).catch(()=>{});}}return{data:{removed:true}};}finally{removingSources.delete(id);}}
    }
    if(route==='/api/gallery/facets'&&method==='GET')return{data:await facetReader.read({query:q,characterIds:db.prepare('SELECT awiw_gallery_character_ids() AS ids').get().ids})};
    if(route==='/api/gallery/recent'){
      if(method!=='GET')throw failure(405,'Recent media is read-only.');
      const queryStarted=recentTiming?performance.now():0,filters={...q};delete filters.timing;
      const result=queries.listRecentImages(filters);
      return{data:{...result,...(recentTiming?{timings:{productionMs:recentTiming.productionMs,characterMs:recentTiming.characterMs,queryMs:performance.now()-queryStarted,totalMs:performance.now()-recentTiming.started,productionReused:recentTiming.productionReused,projection:recentTiming.projection,background:runtimeLatencySince(recentTiming.background)}}:{})}};
    }
    if(route==='/api/gallery/origins'&&method==='GET')return{data:await originCounts(q)};
    if(route==='/api/gallery/table'||route==='/api/gallery/table/status'){
      if(method!=='GET')throw failure(405,'The library table is read-only.');
      galleryTableMedia(q.mediaType);
      return{data:await(route.endsWith('/status')?table.status(q.mediaType||'image'):table.read(q.mediaType||'image'))};
    }
    match=route.match(/^\/api\/gallery\/table\/sheets\/(\d{1,4})$/);
    if(match){
      if(!['GET','HEAD'].includes(method))throw failure(405,'The library table is read-only.');
      galleryTableMedia(q.mediaType);
      // A sheet asked for by the version it was drawn at never changes under that address: the browser keeps it.
      const file=await table.sheet(q.mediaType||'image',Number(match[1])),drawn=file.cacheKey.split(':').slice(0,2).join('-');
      if(typeof q.v==='string'&&q.v===drawn)file.immutable=true;
      return{file};
    }
    if(route==='/api/gallery/images'&&method==='GET')return{data:{...listImages(q),...productionStatus(productionState)}};
    if(route==='/api/gallery/batch'&&method==='POST'){
      if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>500||body.ids.some(value=>typeof value!=='string'))throw failure(400,'Select between 1 and 500 Gallery images.');
      const ids=[...new Set(body.ids)];for(const id of ids)row(id);
      if(body.action==='favorite'){if(typeof body.favorite!=='boolean')throw failure(400,'Favorite must be enabled or disabled.');}
      else if(body.action==='collection'){if(typeof body.collectionId!=='string'||!db.prepare('SELECT id FROM collections WHERE id=?').get(body.collectionId)||!['add','remove'].includes(body.mode))throw failure(400,'Choose an existing collection and add or remove action.');}
      else throw failure(400,'This batch action is not supported.');
      db.exec('BEGIN');try{for(const id of ids){if(body.action==='favorite')db.prepare('UPDATE images SET favorite=? WHERE id=?').run(body.favorite?1:0,id);else if(body.mode==='add')db.prepare('INSERT OR IGNORE INTO collection_images VALUES(?,?)').run(body.collectionId,id);else db.prepare('DELETE FROM collection_images WHERE collection_id=? AND image_id=?').run(body.collectionId,id);}db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}
      return{data:{updated:ids.length,ids}};
    }
    match=route.match(/^\/api\/gallery\/images\/([^/]+)(\/file|\/thumbnail|\/waveform|\/resolve|\/favorite|\/annotation|\/collections|\/model-links|\/model-lookup|\/record)?$/);
    if(match){const id=match[1];
      if(match[2]==='/waveform'){
        if(method!=='GET')throw failure(405,'Use GET for an audio waveform preview.');
        const entries=query instanceof URLSearchParams?[...query]:Object.entries(query);
        if(entries.length>1||entries.some(([key])=>key!=='bins'))throw failure(400,'Choose only a waveform bin count.');
        return{data:await audioWaveform(id,{bins:waveformBins(q.bins),signal})};
      }
      if(match[2]==='/record'){if(method!=='DELETE')throw failure(405,'Method not allowed');return{data:await removeImageRecord(id)};}
      if(!match[2]&&method==='GET')return{data:await detail(id)};
      if(match[2]==='/file'&&['GET','HEAD'].includes(method)){const r=row(id);return{file:await openFile(r)};}
      if(match[2]==='/thumbnail'&&['GET','HEAD'].includes(method))return{file:await thumbnail(id)};
      if(match[2]==='/resolve'&&method==='POST')return{data:await detail(id,{remote:true})};
      if(match[2]==='/model-lookup'&&method==='POST'){
        if(body.force!==undefined&&typeof body.force!=='boolean')throw failure(400,'Retry must be enabled or disabled.');
        if(!requestFilenameLookup)throw failure(503,'Civitai filename lookup is unavailable.');
        // One visible image grants lookup scope. Verify its current registered
        // original before queuing names, never every image in a scanned folder.
        const before=row(id),verified=await openFile(before);await verified.handle.close();
        const current=row(id);
        if(current.signature!==before.signature||current.metadata_signature!==current.signature||current.metadata_revision!==galleryMetadataRevision(current.format))throw failure(409,'Image metadata is still being prepared. Reload its details shortly.');
        const details=await detail(id);
        // The user's answer to an offered file-name match: it is kept per file name, so it holds for every picture that names that file.
        if(body.choice!==undefined){
          if(!answerFilenameMatch)throw failure(503,'Civitai filename lookup is unavailable.');
          const asked=details.relations.find(relation=>relation.referenceKey===body.referenceKey);
          if(!asked||!asked.canLink||asked.userLink)throw failure(409,'The model reference changed. Reload the image details.');
          if(body.modelId!==undefined&&(typeof body.modelId!=='string'||body.choice!=='clear'&&!(asked.candidates||[]).some(candidate=>candidate.id===body.modelId&&candidate.offer)&&!(asked.candidates||[]).some(candidate=>candidate.id===body.modelId&&String(candidate.basis).startsWith('filename'))))throw failure(409,'The model reference changed. Reload the image details.');
          answerFilenameMatch(asked.reference,body.choice,body.modelId);scheduleRelations();return{data:await detail(id)};
        }
        for(const relation of details.relations){
          // A model waiting for the user's yes or no about a library file is not sent to Civitai meanwhile.
          if(!relation.canLink||relation.userLink||relation.remote||(relation.candidates||[]).some(candidate=>['exact','resource'].includes(candidate.confidence)||candidate.offer))continue;
          requestFilenameLookup(relation.reference,{force:body.force===true});
        }
        return{data:await detail(id)};
      }
      if(match[2]==='/model-links'&&['POST','DELETE'].includes(method)){
        const before=row(id),verified=await openFile(before);await verified.handle.close();
        const current=row(id);if(current.signature!==before.signature)throw failure(409,'The image changed. Reload its details before changing model links.');
        if(current.metadata_revision!==galleryMetadataRevision(current.format))throw failure(409,'Image metadata is still being prepared. Reload its details shortly.');
        const references=generationModelReferences(normalizeCachedGeneration(decodeGalleryMetadata(current.metadata,{}),{filename:current.file}));
        if(method==='POST')modelLinks.link(current,references,body);else modelLinks.unlink(current,references,body);
        scheduleRelations();return{data:await detail(id)};
      }
      if(match[2]==='/favorite'&&method==='POST'){row(id);db.prepare('UPDATE images SET favorite=? WHERE id=?').run(body.favorite?1:0,id);return{data:{id,favorite:!!body.favorite}};}
      if(match[2]==='/annotation'&&method==='POST'){
        if(!annotationBody||typeof annotationBody!=='object'||Array.isArray(annotationBody))throw failure(400,'Image annotations must be an object.');
        const current=row(id),saved=json(current.annotation,{});
        const annotation=saved&&typeof saved==='object'&&!Array.isArray(saved)?{...saved}:{};
        for(const k of ['positive','negative','notes'])if(body[k]!==undefined){if(typeof body[k]!=='string'||body[k].length>32768)throw failure(400,'Image annotations are limited to 32,768 characters.');annotation[k]=body[k];}
        if(body.tags!==undefined)annotation.tags=normalizeGalleryTags(body.tags,{strict:true});
        // A title the user gives a sound or picture. The file and its own tags stay as they are; an empty title takes it away.
        if(body.title!==undefined){if(typeof body.title!=='string'||body.title.length>160||/[ -]/.test(body.title))throw failure(400,'A title is one line of at most 160 characters.');const title=body.title.trim();if(title)annotation.title=title;else delete annotation.title;}
        // Publish the saved annotation and its search projection together.
        // A manual edit is immediately searchable even when its source is paused.
        db.exec('SAVEPOINT gallery_annotation_write');
        try{
          db.prepare('UPDATE images SET annotation=? WHERE id=?').run(JSON.stringify(body.reset===true?{}:annotation),id);
          searchIndex.update(id);db.exec('RELEASE gallery_annotation_write');
        }catch(error){db.exec('ROLLBACK TO gallery_annotation_write; RELEASE gallery_annotation_write');throw error;}
        preparationProgress(current.source_id);scheduleSearch();
        return{data:await detail(id)};
      }
      if(match[2]==='/collections'&&method==='POST'){row(id);if(!Array.isArray(body.ids)||body.ids.length>100)throw failure(400,'Choose at most 100 collections.');const ids=[...new Set(body.ids)];if(ids.some(cid=>!db.prepare('SELECT id FROM collections WHERE id=?').get(String(cid))))throw failure(400,'A collection no longer exists.');db.exec('BEGIN');try{db.prepare('DELETE FROM collection_images WHERE image_id=?').run(id);for(const cid of ids)db.prepare('INSERT INTO collection_images VALUES(?,?)').run(cid,id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}return{data:{id,collections:ids}};}
    }
    if(route==='/api/gallery/collections'){
      if(method==='GET')return{data:{items:listCollections(q),...productionStatus(productionState)}};
      if(method==='POST'){const name=typeof body.name==='string'?body.name.trim():'';if(!name||name.length>120)throw failure(400,'Enter a collection name (up to 120 characters).');if(db.prepare('SELECT id FROM collections WHERE name=?').get(name))throw failure(409,'A collection already uses this name.');const id='collection_'+randomUUID();db.prepare('INSERT INTO collections VALUES(?,?,?)').run(id,name,now());return{status:201,data:{id,name}};}
    }
    match=route.match(/^\/api\/gallery\/collections\/([^/]+)$/);
    if(match&&method==='DELETE'){db.prepare('DELETE FROM collections WHERE id=?').run(match[1]);return{data:{removed:true}};}
    throw failure(405,'This Gallery action is not supported.');
  }
  // Stop producers before HTTP drains their consumers. In particular, waiting
  // for prepareOne() before terminating its metadata worker can deadlock close.
  // This phase deliberately leaves SQLite open for admitted requests to unwind.
  function stop(){
    if(stopPromise)return stopPromise;
    const cleanup=[];
    const attempt=work=>{try{cleanup.push(Promise.resolve(work()));}catch(error){cleanup.push(Promise.reject(error));}};
    closed=true;attempt(()=>table.close());attempt(()=>unsubscribeRelations?.());attempt(()=>unsubscribeModels?.());
    if(relationTimer){clearTimeout(relationTimer);relationTimer=null;}
    for(const id of progressTimers.keys())clearProgressTimer(id);progressTimes.clear();
    clearPreparationTimer();if(searchTimer){clearImmediate(searchTimer);searchTimer=null;}
    for(const id of watchers.keys())attempt(()=>stopWatch(id));
    for(const waiting of thumbnailWaiters.splice(0))waiting.reject(failure(503,'Gallery is closed.'));
    for(const scan of scans.values())scan.cancel=true;
    attempt(()=>metadataReader.close());attempt(()=>videoProcessor.close());attempt(()=>waveforms.close());
    stopPromise=Promise.allSettled(cleanup).then(results=>{
      const errors=results.filter(result=>result.status==='rejected').map(result=>result.reason);
      if(errors.length)throw new AggregateError(errors,'Gallery background work could not be stopped.',{cause:errors[0]});
    });
    return stopPromise;
  }
  function close(){
    if(closePromise)return closePromise;
    const stopped=stop();
    closePromise=(async()=>{
      const errors=[];
      try{await stopped;}catch(error){errors.push(...(error instanceof AggregateError?error.errors:[error]));}
      await Promise.allSettled([...startup,...watchStarts]);
      await Promise.allSettled([...scans.values()].map(scan=>scan.promise));
      await Promise.allSettled([preparing,searching,relating]);
      // Include requests still validating a file/cache before a worker exists.
      // Their finally blocks own the original descriptors and need the catalog
      // until they settle; renderer jobs alone do not cover that admission gap.
      await Promise.allSettled([...metadataJobs.keys(),...thumbnailRequests.keys(),...thumbnailJobs.values(),...waveformRequests]);
      await Promise.allSettled([...new Set([...deletionSources.values()].map(entry=>entry.finished))]);
      await facetReader.close();
      try{db.close();catalogDisposed=true;}catch(error){errors.push(error);}
      if(errors.length)throw new AggregateError(errors,'Gallery cleanup failed.',{cause:errors[0]});
    })();
    return closePromise;
  }
  for(const item of db.prepare('SELECT id,watch_enabled,paused FROM sources').all()){
    const persisted=source(item.id);
    const previous=json(persisted.progress)||{metadata:{completed:0,total:null,failed:0},thumbnails:{completed:0,total:null,failed:0}};
    if(previous.startedAt&&['complete','error','paused'].includes(previous.status))onActivity({kind:'scan',sourceKind:'gallery',baseline:true,imported:true,data:{id:item.id,name:persisted.name,path:persisted.path,progress:previous}});
    if(item.paused){if(item.watch_enabled)startWatch(item.id);continue;}
    writeProgress(item.id,{...previous,runId:randomUUID(),trigger:'startup',status:'running',phase:'discovering',discovered:0,total:null,indexed:0,unchanged:0,updated:0,added:0,missing:0,current:'',startedAt:now(),error:''});db.prepare("UPDATE sources SET status='scanning',error='' WHERE id=?").run(item.id);
    const task=(async()=>{await yieldTurn();if(closed||removingSources.has(item.id)||source(item.id).paused)return;if(item.watch_enabled)await startWatch(item.id);else await scanSource(item.id,{trigger:'startup'});})().finally(()=>startup.delete(task));startup.add(task);
  }
  scheduleSearch();
  // What a person put into a collection is kept: no tidying up elsewhere in the app takes it away (2026-11-29: the place pictures
  // once kept on characters live on in a collection of their own).
  const collectedAssetIds=()=>db.prepare('SELECT DISTINCT image_id FROM collection_images').all().map(row=>row.image_id);
  return{cachedPicturePreview,reminiqueSignalIds:(ids,tests,media)=>pairingSignalIds(db,ids,tests,media),reminiquePairHistory:options=>intentHistory({...options,db}),reminiquePicture,queries,listCollections,collectedAssetIds,warmTable:async(mediaType='image')=>{if(closed)return;/* What the canvases and characters have claimed is known first, so the first list made after a start leaves it out. */await refreshProductionLinks().catch(()=>{});await refreshCharacterLinks().catch(()=>{});if(!closed)await table.read(mediaType);},activityTarget(type,id){if(type==='image'){const r=db.prepare('SELECT i.file,i.favorite,i.format,i.relative_path,s.path AS source_path FROM images i JOIN sources s ON s.id=i.source_id WHERE i.id=?').get(id);return r?{name:r.file,path:path.join(r.source_path,r.relative_path),favorite:Boolean(r.favorite),mediaType:isAudio(r.format)?'audio':isVideo(r.format)?'video':'image'}:null;}if(type==='collection')return db.prepare('SELECT name FROM collections WHERE id=?').get(id)||null;return null;},activitySources:()=>db.prepare('SELECT id,name,path,progress FROM sources').all().map(s=>({...s,progress:json(s.progress),sourceKind:'gallery'})),handle,stop,close,waitForScans,async waitForSearch(options={}){for(;;){if(searchTimer){clearImmediate(searchTimer);searchTimer=null;}if(searching)await searching;if(closed)return;const result=searchIndex.step(options),presence=presenceIndex.step();for(const id of result.sources)preparationProgress(id);if(!result.more&&!presence.more)break;await yieldTurn();}for(const s of db.prepare('SELECT id FROM sources').all())preparationProgress(s.id,true);},async waitForPreparation(){await this.waitForScans();for(;;){clearPreparationTimer();if(preparing)await preparing;const more=await prepareOne();if(!more)break;}await this.waitForSearch();await this.waitForRelations();},async waitForRelations(options={}){await this.waitForSearch(options);for(;;){if(relationTimer){clearTimeout(relationTimer);relationTimer=null;}if(relating)await relating;if(closed)return;refreshRelationCatalog();const result=await relationIndex.step(options);for(const id of result.sources)preparationProgress(id);if(!result.more)break;await yieldTurn();}for(const s of db.prepare('SELECT id FROM sources').all())preparationProgress(s.id,true);},refreshRelations(){scheduleRelations({catalogChanged:true});},setCharacterLinksProvider,refreshCharacterLinks,syncCharacterLinks,recordOrigins,originCounts,setOriginWorksProvider(provider){originWorksProvider=typeof provider==='function'?provider:null;},setProductionLinksProvider,refreshProductionLinks,catalogRevision,syncProductionLinks,reminiqueReceipts,reminiqueAssets,productionCatalog,productionAliases,assetsAtFiles,listSources,addSource,addManagedOutputSource,indexImageAsset,indexSavedFilm,indexSavedImage,indexGeneratedMusic,refreshSavedFilm,scanSource,pauseSource,resumeSource,listImages,detail,readImageForEdit,relatedImages,getDeletionAsset,refreshDeletionAsset,acquireDeletionLease,acquireAssetLease,assertMoveDestination,commitMove,getMoveReceipt,commitDeletion,getDeletionReceipt,removeImageRecord};
}
