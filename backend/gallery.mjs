import { CANVAS_ROLES, ORIGIN_SECTIONS, createGalleryOrigins } from './gallery-origins.mjs';
import { createCatalogReadWorker } from './catalog-read-worker.mjs';
import { createGalleryFacetRevision } from './gallery-facet-revision.mjs';
import { createGalleryModelLinks } from './gallery-model-links.mjs';
import { createGalleryPreparationIssues } from './gallery-preparation-issues.mjs';
import { createGalleryPresence } from './gallery-presence.mjs';
import { createGalleryProductionLinks } from './gallery-production-links.mjs';
import { createGalleryQueries, galleryMediaScope as mediaScope } from './gallery-queries.mjs';
import { createGalleryRelationsIndex } from './gallery-relations-index.mjs';
import { createGallerySearch } from './gallery-search.mjs';
import { createGalleryTable } from './gallery-table.mjs';
import { createGalleryTableRevision } from './gallery-table-revision.mjs';
import { createGalleryPlacementRevision } from './gallery-placement-revision.mjs';
import { createGalleryThumbnailRenderer } from './gallery-thumbnail.mjs';
import { createGalleryVideoProcessor } from './gallery-video.mjs';
import { createGalleryWaveforms } from './gallery-waveform.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { createImageMetadataReader } from './gallery-metadata-reader.mjs';
import { fileURLToPath } from 'node:url';
import { promises as fs } from 'node:fs';
import { galleryMediaTypeSql, isVideo } from './gallery-media-types.mjs';
import { galleryMetadataRevision } from './gallery-metadata.mjs';
import { intentHistory } from './reminique-lora-pairs.mjs';
import { pairingSignalIds } from './reminique-library-scope.mjs';
import { isAudio } from './gallery-audio.mjs';
import { managedComfyPaths } from './comfy-managed-paths.mjs';
import { measureRuntimeSync } from './runtime-latency-probe.mjs';
import { openGalleryDatabase } from './gallery-schema.mjs';
import path from 'node:path';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { key, failure, json, now, metadataRevisionSql } from './gallery-common.mjs';
import { createGalleryLinkSync } from './gallery-link-sync.mjs';
import { createGalleryFileAccess } from './gallery-file-access.mjs';
import { createGalleryPreparation } from './gallery-preparation.mjs';
import { createGalleryIndexing } from './gallery-indexing.mjs';
import { createGalleryDetail } from './gallery-detail.mjs';
import { createGalleryFileOperations } from './gallery-file-operations.mjs';
import { createGalleryRoutes } from './gallery-routes.mjs';
import { initializeGalleryMaintenance, shrinkGalleryFileIfWanted, startMetadataCompaction } from './gallery-metadata-compaction.mjs';

export async function createGalleryService({dataDir,memoryHistory,appRoot=fileURLToPath(new URL('..',import.meta.url)),library,resolveResources,getRelationCatalog,createRelationResolver,subscribeRelations,getCachedVersion,requestFilenameLookup,answerFilenameMatch,localFilenameAnswer,localFilenameAnswersFor,watchDebounceMs=800,preparationDelayMs=0,videoProcessorOptions={},waveformOptions={},onActivity=()=>{}}={}){
  const activityObserver=onActivity;onActivity=event=>{try{activityObserver(event);}catch{ /* Logging cannot block the operation. */ }};
  await fs.mkdir(dataDir,{recursive:true});
  const db=openGalleryDatabase(dataDir);
  let searchIndex,presenceIndex,modelLinks,relationIndex,preparationIssues,cacheReal;
  let relationResolver=null,relationCatalogDirty=true,relationTimer=null,relating=null;
  const cacheDir=path.join(dataDir,'gallery-thumbnails');
  // These factories own only SQLite projections. Close the catalog if their
  // setup or cache validation fails, before any workers or watchers can start.
  try{
    initializeGalleryMaintenance(db);
    shrinkGalleryFileIfWanted(db,message=>console.log(message));
    db.exec('CREATE TABLE IF NOT EXISTS gallery_director_films(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE, provenance TEXT NOT NULL)');
    db.exec('CREATE TABLE IF NOT EXISTS gallery_video_generations(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE, signature TEXT NOT NULL, generation TEXT NOT NULL)');
    db.exec('CREATE TABLE IF NOT EXISTS gallery_music_generations(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE, signature TEXT NOT NULL, generation TEXT NOT NULL)');
    db.exec('CREATE TABLE IF NOT EXISTS gallery_music_videos(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE, signature TEXT NOT NULL, provenance TEXT NOT NULL)');
    db.exec("CREATE TABLE IF NOT EXISTS gallery_image_postprocessing(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE, signature TEXT NOT NULL, preview_path TEXT NOT NULL DEFAULT '', preview_signature TEXT NOT NULL DEFAULT '', provenance TEXT NOT NULL)");
    searchIndex=createGallerySearch(db);
    presenceIndex=createGalleryPresence(db,{metadataRevisionSql});
    modelLinks=createGalleryModelLinks(db,{getCachedVersion});
    relationIndex=createGalleryRelationsIndex(db,{prepareReferences:modelLinks.prepare,decorateRelations:modelLinks.decorate,resolveResources:references=>(relationResolver||resolveResources||g.fallbackRelations)(references,{remote:false})});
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
  // A mark that moves when what production links read from the library changes (gallery-placement-revision.mjs).
  const catalogRevision=createGalleryPlacementRevision(db);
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
  // What the service's parts (gallery-*.mjs, split by what they do) read from each other, when they use it.
  const g={
    get db(){return db;},
    get productionLinks(){return productionLinks;},
    get queries(){return queries;},
    get closed(){return closed;},
    get legacyPlaced(){return legacyPlaced;},set legacyPlaced(value){legacyPlaced=value;},
    get origins(){return origins;},
    get managedSourceIds(){return managedSourceIds;},
    get listSources(){return listSources;},
    get waveformRequests(){return waveformRequests;},
    get removingSources(){return removingSources;},
    get deletionSources(){return deletionSources;},
    get waveforms(){return waveforms;},
    get row(){return row;},
    get cacheDir(){return cacheDir;},
    get cacheReal(){return cacheReal;},
    get thumbName(){return thumbName;},
    get thumbnailRequests(){return thumbnailRequests;},
    get thumbnailJobs(){return thumbnailJobs;},
    get thumbnailJobSources(){return thumbnailJobSources;},
    get thumbnailActive(){return thumbnailActive;},set thumbnailActive(value){thumbnailActive=value;},
    get thumbnailWaiters(){return thumbnailWaiters;},
    get videoProcessor(){return videoProcessor;},
    get renderThumbnail(){return renderThumbnail;},
    get preparationIssues(){return preparationIssues;},
    get preparationProgress(){return preparationProgress;},
    get metadataJobs(){return metadataJobs;},
    get scheduleSearch(){return scheduleSearch;},
    get metadataReader(){return metadataReader;},
    get preparing(){return preparing;},set preparing(value){preparing=value;},
    get preparationTimer(){return preparationTimer;},set preparationTimer(value){preparationTimer=value;},
    get preparationDelayMs(){return preparationDelayMs;},
    get source(){return source;},
    get preparationSourceCursor(){return preparationSourceCursor;},set preparationSourceCursor(value){preparationSourceCursor=value;},
    get writeProgress(){return writeProgress;},
    get scheduleRelations(){return scheduleRelations;},
    get watchers(){return watchers;},
    get scans(){return scans;},
    get watchDebounceMs(){return watchDebounceMs;},
    get watchStarts(){return watchStarts;},
    get appRoot(){return appRoot;},
    get dataDir(){return dataDir;},
    get onActivity(){return onActivity;},
    get enqueuePreparation(){return enqueuePreparation;},
    get memoryHistory(){return memoryHistory;},
    get startup(){return startup;},
    get searchIndex(){return searchIndex;},
    get relationIndex(){return relationIndex;},
    get library(){return library;},
    get localFilenameAnswer(){return localFilenameAnswer;},
    get refreshRelationCatalog(){return refreshRelationCatalog;},
    get modelLinks(){return modelLinks;},
    get localFilenameAnswersFor(){return localFilenameAnswersFor;},
    get resolveResources(){return resolveResources;},
    get catalogDisposed(){return catalogDisposed;},
    get searchTimer(){return searchTimer;},set searchTimer(value){searchTimer=value;},
    get relationTimer(){return relationTimer;},set relationTimer(value){relationTimer=value;},
    get clearProgressTimer(){return clearProgressTimer;},
    get searching(){return searching;},
    get relating(){return relating;},
    get facetReader(){return facetReader;},
    get originCounts(){return originCounts;},
    get listImages(){return listImages;},
    get progressTimes(){return progressTimes;},
    get table(){return table;},
    get requestFilenameLookup(){return requestFilenameLookup;},
    get answerFilenameMatch(){return answerFilenameMatch;},
    get listCollections(){return listCollections;},
    get cachedPicturePreview(){return fileAccess.cachedPicturePreview;},
    get reminiquePicture(){return details.reminiquePicture;},
    get handle(){return routes.handle;},
    get waitForScans(){return indexing.waitForScans;},
    get setCharacterLinksProvider(){return linkSync.setCharacterLinksProvider;},
    get refreshCharacterLinks(){return linkSync.refreshCharacterLinks;},
    get syncCharacterLinks(){return linkSync.syncCharacterLinks;},
    get setProductionLinksProvider(){return linkSync.setProductionLinksProvider;},
    get refreshProductionLinks(){return linkSync.refreshProductionLinks;},
    get syncProductionLinks(){return linkSync.syncProductionLinks;},
    get reminiqueReceipts(){return linkSync.reminiqueReceipts;},
    get reminiqueAssets(){return linkSync.reminiqueAssets;},
    get productionCatalog(){return linkSync.productionCatalog;},
    get productionAliases(){return linkSync.productionAliases;},
    get assetsAtFiles(){return linkSync.assetsAtFiles;},
    get addSource(){return indexing.addSource;},
    get addManagedOutputSource(){return indexing.addManagedOutputSource;},
    get indexImageAsset(){return indexing.indexImageAsset;},
    get indexSavedFilm(){return indexing.indexSavedFilm;},
    get indexGeneratedMusic(){return indexing.indexGeneratedMusic;},
    get refreshSavedFilm(){return indexing.refreshSavedFilm;},
    get scanSource(){return indexing.scanSource;},
    get pauseSource(){return indexing.pauseSource;},
    get resumeSource(){return indexing.resumeSource;},
    get detail(){return details.detail;},
    get readImageForEdit(){return fileAccess.readImageForEdit;},
    get relatedImages(){return details.relatedImages;},
    get getDeletionAsset(){return fileOperations.getDeletionAsset;},
    get refreshDeletionAsset(){return fileOperations.refreshDeletionAsset;},
    get acquireDeletionLease(){return fileOperations.acquireDeletionLease;},
    get acquireAssetLease(){return fileOperations.acquireAssetLease;},
    get assertMoveDestination(){return fileOperations.assertMoveDestination;},
    get commitMove(){return fileOperations.commitMove;},
    get getMoveReceipt(){return fileOperations.getMoveReceipt;},
    get commitDeletion(){return fileOperations.commitDeletion;},
    get getDeletionReceipt(){return fileOperations.getDeletionReceipt;},
    get removeImageRecord(){return fileOperations.removeImageRecord;},
    get fallbackRelations(){return details.fallbackRelations;},
    get cacheFile(){return fileAccess.cacheFile;},
    get openFile(){return fileAccess.openFile;},
    get openImagePreview(){return fileAccess.openImagePreview;},
    get thumbnail(){return fileAccess.thumbnail;},
    get validateRoot(){return fileAccess.validateRoot;},
    get checked(){return fileAccess.checked;},
    get schedulePreparation(){return preparation.schedulePreparation;},
    get productionStatus(){return linkSync.productionStatus;},
    get readMetadata(){return preparation.readMetadata;},
    get readOpenedMetadata(){return preparation.readOpenedMetadata;},
    get publishMetadata(){return preparation.publishMetadata;},
    get clearPreparationTimer(){return preparation.clearPreparationTimer;},
    get productionRefreshing(){return linkSync.productionRefreshing;},
    get productionLinksState(){return linkSync.productionLinksState;},
    get startWatch(){return indexing.startWatch;},
    get stopWatch(){return indexing.stopWatch;},
    get audioWaveform(){return fileAccess.audioWaveform;},
    get prepareOne(){return preparation.prepareOne;},
  };
  const linkSync=createGalleryLinkSync(g);
  function source(id){const row=db.prepare('SELECT * FROM sources WHERE id=?').get(id);if(!row)throw failure(404,'The Gallery folder could not be found.');return row;}
  function row(id){const r=db.prepare('SELECT i.*,p.metadata_state,p.thumbnail_state,s.path AS source_path,s.identity AS source_identity,s.name AS source_name,s.status AS source_status FROM images i JOIN sources s ON s.id=i.source_id LEFT JOIN preparation p INDEXED BY preparation_image_status ON p.image_id=i.id AND p.signature=i.signature WHERE i.id=?').get(id);if(!r)throw failure(404,'The image could not be found.');return r;}
  const thumbName=(r,sig=r.signature)=>createHash('sha256').update('awiw-thumb-v1:384:webp:'+r.id+':'+sig).digest('hex')+'.webp';
  // Library table: every picture on one surface (gallery-table.mjs). Reads cached thumbnails only.
  const table=createGalleryTable({db,dataDir,catalogRevision:createGalleryTableRevision(db),openCachedThumbnail:name=>g.cacheFile(name),thumbnailName:thumbName,resolveBases:()=>queries.resolvedBases().bases,isClosed:()=>closed});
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
  const fileAccess=createGalleryFileAccess(g);
  const preparation=createGalleryPreparation(g);
  const indexing=createGalleryIndexing(g);
  const details=createGalleryDetail(g);
  const fileOperations=createGalleryFileOperations(g);
  const routes=createGalleryRoutes(g);
  // Old rows still hold each ComfyUI graph twice; rewrite them compactly while nothing else is busy.
  const stopCompaction=startMetadataCompaction(db,{log:message=>console.log(message),isBusy:()=>!!(preparing||searching||relating||deletionSources.size)});
  // Stop producers before HTTP drains their consumers. In particular, waiting
  // for prepareOne() before terminating its metadata worker can deadlock close.
  // This phase deliberately leaves SQLite open for admitted requests to unwind.
  function stop(){
    if(stopPromise)return stopPromise;
    const cleanup=[];
    const attempt=work=>{try{cleanup.push(Promise.resolve(work()));}catch(error){cleanup.push(Promise.reject(error));}};
    closed=true;stopCompaction();attempt(()=>table.close());attempt(()=>unsubscribeRelations?.());attempt(()=>unsubscribeModels?.());
    if(relationTimer){clearTimeout(relationTimer);relationTimer=null;}
    for(const id of progressTimers.keys())clearProgressTimer(id);progressTimes.clear();
    g.clearPreparationTimer();if(searchTimer){clearImmediate(searchTimer);searchTimer=null;}
    for(const id of watchers.keys())attempt(()=>g.stopWatch(id));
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
    if(item.paused){if(item.watch_enabled)g.startWatch(item.id);continue;}
    writeProgress(item.id,{...previous,runId:randomUUID(),trigger:'startup',status:'running',phase:'discovering',discovered:0,total:null,indexed:0,unchanged:0,updated:0,added:0,missing:0,current:'',startedAt:now(),error:''});db.prepare("UPDATE sources SET status='scanning',error='' WHERE id=?").run(item.id);
    const task=(async()=>{await yieldTurn();if(closed||removingSources.has(item.id)||source(item.id).paused)return;if(item.watch_enabled)await g.startWatch(item.id);else await g.scanSource(item.id,{trigger:'startup'});})().finally(()=>startup.delete(task));startup.add(task);
  }
  scheduleSearch();
  // What a person put into a collection is kept: no tidying up elsewhere in the app takes it away (2026-11-29: the place pictures
  // once kept on characters live on in a collection of their own).
  const collectedAssetIds=()=>db.prepare('SELECT DISTINCT image_id FROM collection_images').all().map(row=>row.image_id);
  return{cachedPicturePreview:g.cachedPicturePreview,reminiqueSignalIds:(ids,tests,media)=>pairingSignalIds(db,ids,tests,media),reminiquePairHistory:options=>intentHistory({...options,db}),reminiquePicture:g.reminiquePicture,queries,listCollections,collectedAssetIds,warmTable:async(mediaType='image')=>{if(closed)return;/* What the canvases and characters have claimed is known first, so the first list made after a start leaves it out. */await g.refreshProductionLinks().catch(()=>{});await g.refreshCharacterLinks().catch(()=>{});if(!closed)await table.read(mediaType);},activityTarget(type,id){if(type==='image'){const r=db.prepare('SELECT i.file,i.favorite,i.format,i.relative_path,s.path AS source_path FROM images i JOIN sources s ON s.id=i.source_id WHERE i.id=?').get(id);return r?{name:r.file,path:path.join(r.source_path,r.relative_path),favorite:Boolean(r.favorite),mediaType:isAudio(r.format)?'audio':isVideo(r.format)?'video':'image'}:null;}if(type==='collection')return db.prepare('SELECT name FROM collections WHERE id=?').get(id)||null;return null;},activitySources:()=>db.prepare('SELECT id,name,path,progress FROM sources').all().map(s=>({...s,progress:json(s.progress),sourceKind:'gallery'})),handle:g.handle,stop,close,waitForScans:g.waitForScans,async waitForSearch(options={}){for(;;){if(searchTimer){clearImmediate(searchTimer);searchTimer=null;}if(searching)await searching;if(closed)return;const result=searchIndex.step(options),presence=presenceIndex.step();for(const id of result.sources)preparationProgress(id);if(!result.more&&!presence.more)break;await yieldTurn();}for(const s of db.prepare('SELECT id FROM sources').all())preparationProgress(s.id,true);},async waitForPreparation(){await this.waitForScans();for(;;){g.clearPreparationTimer();if(preparing)await preparing;const more=await g.prepareOne();if(!more)break;}await this.waitForSearch();await this.waitForRelations();},async waitForRelations(options={}){await this.waitForSearch(options);for(;;){if(relationTimer){clearTimeout(relationTimer);relationTimer=null;}if(relating)await relating;if(closed)return;refreshRelationCatalog();const result=await relationIndex.step(options);for(const id of result.sources)preparationProgress(id);if(!result.more)break;await yieldTurn();}for(const s of db.prepare('SELECT id FROM sources').all())preparationProgress(s.id,true);},refreshRelations(){scheduleRelations({catalogChanged:true});},setCharacterLinksProvider:g.setCharacterLinksProvider,refreshCharacterLinks:g.refreshCharacterLinks,syncCharacterLinks:g.syncCharacterLinks,recordOrigins,originCounts,setOriginWorksProvider(provider){originWorksProvider=typeof provider==='function'?provider:null;},setProductionLinksProvider:g.setProductionLinksProvider,refreshProductionLinks:g.refreshProductionLinks,catalogRevision,syncProductionLinks:g.syncProductionLinks,reminiqueReceipts:g.reminiqueReceipts,reminiqueAssets:g.reminiqueAssets,productionCatalog:g.productionCatalog,productionAliases:g.productionAliases,assetsAtFiles:g.assetsAtFiles,listSources,addSource:g.addSource,addManagedOutputSource:g.addManagedOutputSource,indexImageAsset:g.indexImageAsset,indexSavedFilm:g.indexSavedFilm,indexGeneratedMusic:g.indexGeneratedMusic,refreshSavedFilm:g.refreshSavedFilm,scanSource:g.scanSource,pauseSource:g.pauseSource,resumeSource:g.resumeSource,listImages,detail:g.detail,readImageForEdit:g.readImageForEdit,relatedImages:g.relatedImages,getDeletionAsset:g.getDeletionAsset,refreshDeletionAsset:g.refreshDeletionAsset,acquireDeletionLease:g.acquireDeletionLease,acquireAssetLease:g.acquireAssetLease,assertMoveDestination:g.assertMoveDestination,commitMove:g.commitMove,getMoveReceipt:g.getMoveReceipt,commitDeletion:g.commitDeletion,getDeletionReceipt:g.getDeletionReceipt,removeImageRecord:g.removeImageRecord};
}
