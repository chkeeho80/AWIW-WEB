import { openAppDatabase } from './app-database.mjs';
import { civitaiModelRoleSignal } from './model-role-source-signals.mjs';
import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createCivitaiClient, parseIdentity, hashIdentity, allowedMedia, readBounded, fail, plainText, networkFailure } from './civitai-client.mjs';
import { resolveCivitaiHash } from './civitai-hash-resolution.mjs';
import { writeAll, fileIdentity, recoverDownloadStage, syncDirectory } from './civitai-download.mjs';
import { selectDownloadTransfer, downloadVerifiedAria2, recoverAria2Resume } from './download-transfer.mjs';
import { publishDownload } from './download-publication.mjs';
import { openCivitaiDownload } from './civitai-download-response.mjs';
import { modelHashes, referenceHash, referenceHashes, hashMatch, matchedHash, strongHash, modelName, nameMatch, uniqueFilenameMatch, kindMatch, sameFormat } from './resource-evidence.mjs';
import { createCivitaiSourceSync,sourceAssetRevision } from './civitai-source-sync.mjs';
import { createSourceSyncHttpHandler } from './civitai-source-sync-http.mjs';
import { previewVariants, verifyMedia, IMAGE_RESPONSE_BYTES, VIDEO_RESPONSE_BYTES } from './civitai-media.mjs';
import { createCivitaiMediaThumbnails } from './civitai-media-thumbnails.mjs';
import { createVideoPrefetch } from './video-prefetch.mjs';
import { createCivitaiFilenameLookup } from './civitai-filename-lookup.mjs';
import { createCivitaiCatalog } from './civitai-catalog.mjs';
import { createCivitaiCatalogHttpHandler } from './civitai-catalog-http.mjs';
import {createCivitaiDownloadReviews, assertCivitaiReviewedFile, civitaiReviewError} from './civitai-download-reviews.mjs';
import {civitaiSummaryBody, civitaiSummaryId, civitaiSummaryString, civitaiSummaryUuid} from './civitai-mcp-http.mjs';
import { createCivitaiSettings } from './civitai-settings.mjs';
import { createCivitaiSettingsHttpHandler, isCivitaiSettingsPath } from './civitai-settings-http.mjs';
import { createCivitaiOwnedFilesIndex, decorateCivitaiOwnedFiles } from './civitai-owned-files.mjs';
import { canLinkGalleryReference } from './gallery-model-links.mjs';
import { normalizeMediaRating, requireContentRatings, mediaAllowed } from './civitai-content-ratings.mjs';
import { validateDownloadPath, routeDownload, pathKey, inspectDownloadDirectory, assertDownloadDirectory, createDownloadDirectory, downloadRegistrationRoot } from './download-routing.mjs';
import { fileSignature as statSignature } from './file-paths.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

const now=()=>new Date().toISOString();
const parse=(s,f=null)=>{try{return JSON.parse(s);}catch{return f;}};
const revision=m=>[m.id,m.path,m.sizeBytes,m.modifiedAt,m.hash].join('|');
// A provisional AutoV1 match is written before the file has a SHA-256. It stays
// shown, still marked unverified, until the SHA-256 pass replaces it.
const matchFits=(rowRevision,item,provisional)=>rowRevision===revision(item)||provisional===true&&rowRevision===revision({...item,hash:''});
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const jobJson=field=>`json_extract(CASE WHEN json_valid(data) THEN data ELSE '{}' END,'$.${field}')`;
const primaryModelRole=value=>['checkpoint','checkpointtrained','diffusion','diffusionmodel','model'].includes(String(value||'').toLowerCase().replace(/[\s_-]/g,''));
function commonCachedGenerationBase(reference,versions,hashes,fileFits){
  const declared=(reference.hash?1:0)+(Array.isArray(reference.hashes)?reference.hashes.length:0);
  if(!primaryModelRole(reference.kind||reference.type)||!hashes.length||hashes.length!==declared||!hashes.every(hash=>hash.algorithm)
    ||reference.hashes!=null&&!Array.isArray(reference.hashes))return null;
  const matches=versions.filter(version=>version.files.some(fileFits));
  if(!matches.length)return null;
  let base='',identity='',sha256='';
  for(const version of matches){
    const value=typeof version.baseModel==='string'?version.baseModel.trim():'';
    if(!primaryModelRole(version.type)||!value||value.length>200||/[\x00-\x1f\x7f]/.test(value))return null;
    const next=value.normalize('NFKC').toLowerCase();
    if(identity&&identity!==next)return null;
    identity=next;base||=value;
    for(const file of version.files.filter(fileFits)){
      if(file.type&&!['model','prunedmodel','checkpoint','diffusion','diffusionmodel','unet'].includes(String(file.type).toLowerCase().replace(/[\s_-]/g,'')))return null;
      const digest=referenceHash('SHA256',file.hashes?.SHA256)?.digest;
      if(!digest||sha256&&sha256!==digest)return null;
      sha256=digest;
    }
  }
  // Matching cached files can share a generating base even when their Civitai
  // version identities are ambiguous. Publish only that common classification;
  // never choose a version, file, preview or trigger words on this evidence.
  return {baseModel:base,confidence:'resource',basis:'cached-hash'};
}
// Reading examples must not adapt media URLs (that registers new media),
// contact the provider, or use a provisional/old match for a replaced file.
export function createCachedExampleReader({db,settings,contentRatings}) {
  return item=>{
    const hash=item?.hashStatus==='ready' && referenceHash('SHA256',item.hash)?.digest;
    if (!hash || item.availability!=='available' || item.refreshState!=='current') return;
    const config=settings(), prefs=contentRatings();
    if (!config.configured || !config.mediaEnabled || !prefs?.configured) return;
    const row=db.prepare('SELECT data FROM matches WHERE asset_id=? AND revision=?').get(item.id,revision(item));
    const match=parse(row?.data), version=match?.version;
    if (match?.status!=='matched' || match.provisional || match.algorithm!=='SHA256' ||
        referenceHash(match.algorithm,match.digest)?.digest!==hash || !match.fileId ||
        !version?.id || (match.versionId!=null && match.versionId!==version.id) ||
        (match.modelId!=null && match.modelId!==version.modelId) || !kindMatch(version,item) || !Array.isArray(version.files) ||
        !version.files.some(file=>file?.id===match.fileId && referenceHash('SHA256',file.hashes?.SHA256)?.digest===hash) ||
        !Array.isArray(version.images)) return;
    const seen=new Set(), samples=[];
    for (const image of version.images) {
      if (image?.type!=='image' || typeof image.url!=='string' || !image.url || seen.has(image.url) ||
          !normalizeMediaRating(image).known || !mediaAllowed(image,prefs.mask)) continue;
      seen.add(image.url);
      samples.push({steps:image.meta?.steps,cfgScale:image.meta?.cfgScale});
    }
    if (samples.length) return {samples,triggerWords:version.triggerWords};
  };
}

// The cached previews of what the user saved (Studio drafts and Curate items in the records table, registered image
// collections, saved Curate feeds): the storage cap never removes them. A saved list that cannot be read throws, so
// that pass leaves the whole cache alone. Saved items name a preview by its id or by its remote address.
export async function savedCivitaiMedia({db,dataDir}){
  const texts=db.prepare("SELECT data FROM records WHERE kind IN ('curate','draft')").all().map(row=>row.data);
  for(const name of ['civitai-collections.json','civitai-curate.json'])try{texts.push(await fs.readFile(path.join(dataDir,name),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
  const ids=new Set(),addresses=new Set();
  for(const text of texts){for(const [id] of text.matchAll(/[a-f\d]{64}/g))ids.add(id);for(const [address] of text.matchAll(/https?:\/\/[^\s"'\\<>]+/g))addresses.add(address);}
  if(addresses.size)for(const row of db.prepare('SELECT id,url,fallback_url FROM media WHERE path IS NOT NULL').iterate())if(addresses.has(row.url)||addresses.has(row.fallback_url))ids.add(row.id);
  return ids;
}

export async function createCivitaiService({dataDir,library,fetchImpl=fetch,baseUrl='https://civitai.com',galleryProvider=()=>null,sourceSyncOptions={},videoPrefetchOptions={},filenameLookupOptions={},isForegroundBusy=()=>false,onActivity=()=>{},downloadReviewClock=Date.now,aria2Options={},getDownloadModelDefaults=()=>null}={}) {
  const activityObserver=onActivity;onActivity=event=>{try{activityObserver(structuredClone(event));}catch{ /* Logging cannot block the operation. */ }};
  await fs.mkdir(dataDir,{recursive:true});
  const cacheDir=path.join(dataDir,'civitai-media');await fs.mkdir(cacheDir,{recursive:true});
  const cacheAnchor=await fs.lstat(cacheDir,{bigint:true}),cacheRoot=await fs.realpath(cacheDir);
  if(cacheAnchor.isSymbolicLink()||!cacheAnchor.isDirectory())throw fail(409,'The preview cache must be a real directory.');
  async function checkCache(){const current=await fs.lstat(cacheDir,{bigint:true});if(current.isSymbolicLink()||!current.isDirectory()||current.dev!==cacheAnchor.dev||current.ino!==cacheAnchor.ino||await fs.realpath(cacheDir)!==cacheRoot)throw fail(409,'The preview cache directory changed. Restart after restoring it.');}
  async function openCached(id){await checkCache();const file=path.join(cacheDir,id),before=await fs.lstat(file,{bigint:true});if(before.isSymbolicLink()||!before.isFile())throw fail(409,'The cached preview is not a regular file.');const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));try{const opened=await handle.stat({bigint:true});await checkCache();if(opened.dev!==before.dev||opened.ino!==before.ino||opened.size!==before.size||opened.mtimeNs!==before.mtimeNs)throw fail(409,'The cached preview changed.');return handle;}catch(e){await handle.close();throw e;}}
  const db=openAppDatabase(path.join(dataDir,'civitai.sqlite3'));
  db.exec(`CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS versions(id INTEGER PRIMARY KEY,data TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS matches(asset_id TEXT PRIMARY KEY,revision TEXT NOT NULL,data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY,url TEXT NOT NULL,mime TEXT,path TEXT);
    CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,kind TEXT NOT NULL,data TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,data TEXT NOT NULL);
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS civitai_jobs_kind_review ON jobs(${jobJson('kind')},${jobJson('reviewId')});
    CREATE INDEX IF NOT EXISTS civitai_jobs_kind_status ON jobs(${jobJson('kind')},${jobJson('status')});
    CREATE INDEX IF NOT EXISTS civitai_jobs_kind ON jobs(${jobJson('kind')});`);
  const mediaColumns=new Set(db.prepare('PRAGMA table_info(media)').all().map(column=>column.name));
  if(!mediaColumns.has('expected_type'))db.exec("ALTER TABLE media ADD COLUMN expected_type TEXT NOT NULL DEFAULT 'image'");
  if(!mediaColumns.has('fallback_url'))db.exec('ALTER TABLE media ADD COLUMN fallback_url TEXT');
  // When a cached preview was last shown, so the storage cap lets the least recently seen go first (written at most hourly per preview).
  if(!mediaColumns.has('used_at'))db.exec('ALTER TABLE media ADD COLUMN used_at INTEGER');
  const mediaUseWritten=new Map(),noteMediaUse=id=>{const now=Date.now();if(now-(mediaUseWritten.get(id)||0)<3600000)return;mediaUseWritten.set(id,now);if(mediaUseWritten.size>20000)mediaUseWritten.clear();try{db.prepare('UPDATE media SET used_at=? WHERE id=?').run(now,id);}catch{/* the use time only orders the cache trim */}};
  library.attachCivitaiMetadata?.();
  const running=new Map(),mediaRequests=new Map(),registeredMedia=new Map(),modelSyncs=new Map(),resourceVersionCache=new Map();let closing=false,sourceSync=null,videoPrefetch=null,filenameLookup=null,mediaThumbnails=null,syncTail=Promise.resolve(),resourceDataVersion=null;
  const activeCalls=new Set(),lifecycleController=new AbortController();let closePromise;
  function admittedCall(run,externalSignal){
    if(closing)return Promise.reject(fail(503,'The Civitai service is stopping.'));
    const signal=externalSignal?AbortSignal.any([externalSignal,lifecycleController.signal]):lifecycleController.signal;
    const call=Promise.resolve().then(()=>{signal.throwIfAborted();return run(signal);}).catch(error=>{
      if(signal.aborted)throw fail(499,'The operation was cancelled.');
      throw error;
    });
    activeCalls.add(call);void call.finally(()=>activeCalls.delete(call)).catch(()=>{});return call;
  }
  function operation(run){
    return (value={},options={})=>{
      if(closing)return Promise.reject(fail(503,'The Civitai service is stopping.'));
      let input;
      try{if(!value||typeof value!=='object'||Array.isArray(value))throw new Error();input=structuredClone(value);}
      catch{return Promise.reject(fail(400,'Provide a Civitai action object.'));}
      return admittedCall(async signal=>structuredClone(await run(input,{signal})),options.signal);
    };
  }
  const currentModel=id=>{try{return library.getModel(id);}catch(error){if(error.statusCode===404)return null;throw error;}};
  const relationListeners=new Set();
  const notifyRelations=event=>{for(const listener of relationListeners){try{listener(event);}catch{}}};
  const subscribeRelations=listener=>{relationListeners.add(listener);return()=>relationListeners.delete(listener);};
  let settingsService;
  try{settingsService=await createCivitaiSettings({db,dataDir,library,getDownloadModelDefaults,
    checkCatalog:options=>client.request('/api/v1/models?limit=1',options),
    checkAccount:options=>client.request('/api/v1/me',{...options,limit:64*1024}),
    onSaved:({mediaEnabled})=>{if(mediaEnabled===false){for(const request of mediaRequests.values())request.controller.abort();mediaThumbnails?.invalidate();}videoPrefetch?.wake({changed:false,busy:mediaEnabled===false});},
  });}catch(error){db.close();throw error;}
  const {settings,preferredVisitDomain,contentRatings,checkContentRatings,routingSettings,readSetting,downloadFallbackPath,tokenProvider:token,setSettingsEffects}=settingsService;
  const client=createCivitaiClient({fetchImpl,baseUrl,tokenProvider:token});
  function mediaURL(url,{type='image',fallback=null}={}){const safe=allowedMedia(url);if(!safe)return null;const expected=type==='video'?'video':'image',id=client.mediaId(expected==='video'?'video:'+safe:safe),alternate=allowedMedia(fallback);if(!registeredMedia.has(id)||(alternate&&registeredMedia.get(id)!==alternate)){db.prepare('INSERT INTO media(id,url,expected_type,fallback_url) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET fallback_url=COALESCE(excluded.fallback_url,media.fallback_url)').run(id,safe,expected,alternate);registeredMedia.set(id,alternate);}return '/api/civitai/media/'+id;}
  function adaptImage(image){const type=image.type==='video'?'video':'image',variants=previewVariants(image.url,type),posterUrl=mediaURL(variants.poster,{fallback:variants.fallback});return {...image,type,previewUrl:posterUrl,posterUrl,...(type==='video'?{videoUrl:mediaURL(variants.video,{type:'video'})}:{})};}
  function adaptVersion(version){return version?{...version,images:(version.images||[]).map(adaptImage)}:version;}
  function adaptMatch(match){return match?.version?{...match,version:adaptVersion(match.version)}:match;}
  function versionCover(version){const first=version?.images?.[0];return first?{type:first.type,posterUrl:first.posterUrl||first.previewUrl||null,...(first.type==='video'?{videoUrl:first.videoUrl||null}:{}),width:first.width||0,height:first.height||0}:null;}
  function withOwnedFiles(version,index=createCivitaiOwnedFilesIndex(allModels())){return decorateCivitaiOwnedFiles(version,index);}
  function storeVersion(v,{ownedIndex,decorateOwned=true}={}){const value=adaptVersion({...v,checkedAt:now()});db.prepare('INSERT INTO versions VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at').run(v.id,JSON.stringify(value),value.checkedAt);resourceVersionCache.delete(v.id);filenameLookup?.invalidateCatalog();notifyRelations();return decorateOwned?withOwnedFiles(value,ownedIndex):value;}
  function getCachedVersion(id){return parse(db.prepare('SELECT data FROM versions WHERE id=?').get(id)?.data);}
  function cacheResult(result){
    const hasVersions=result.versions?.length||result.items?.some(item=>item.versions?.length);
    if(!hasVersions)return result;
    const ownedIndex=createCivitaiOwnedFilesIndex(allModels()),store=value=>storeVersion(value,{ownedIndex});
    return {...result,...(result.versions?{versions:result.versions.map(store)}:{}),...(result.items?{items:result.items.map(item=>({...item,versions:item.versions.map(store)}))}:{})};
  }
  function getMatch(id){return adaptMatch(parse(db.prepare('SELECT data FROM matches WHERE asset_id=?').get(id)?.data));}
  function writeMatch(id,rev,data){const item=currentModel(id);if(!item)throw fail(404,'The model no longer exists.');if(item.availability!=='available'||revision(item)!==rev)throw fail(409,'The local file changed during synchronization.');db.prepare('INSERT INTO matches VALUES(?,?,?) ON CONFLICT(asset_id) DO UPDATE SET revision=excluded.revision,data=excluded.data').run(id,rev,JSON.stringify(data));notifyRelations();videoPrefetch?.wake();return data;}
  function decorate(item){if(!item)return item;const row=db.prepare('SELECT * FROM matches WHERE asset_id=?').get(item.id);if(!row)return {...item,civitai:{status:'not-checked'},roleSignals:[]};const match=adaptMatch(parse(row.data,{}));if(!matchFits(row.revision,item,match.provisional)||item.availability!=='available')return {...item,civitai:{...match,status:'stale'},roleSignals:[]};const v=match.version,remoteMedia=settings().mediaEnabled?versionCover(v):null,signal=civitaiModelRoleSignal(item,match);return {...item,civitai:match,roleSignals:signal?[signal]:[],...(v&&['matched','unavailable'].includes(match.status)?{displayName:v.modelName||item.name,metadataSummary:{...item.metadataSummary,title:v.modelName,version:v.name,creator:v.creator,description:v.description,baseModel:v.baseModel,triggerWords:v.triggerWords,tags:v.tags,source:'civitai'},triggerWords:v.triggerWords}:{}),remoteMedia,remotePreview:remoteMedia?.posterUrl||null};}
  // Role filtering reads cached identity and a bounded tag projection before
  // pagination. It neither fetches providers nor constructs image previews.
  function decorateRoleSummaries(items) {
    if (!items.length) return [];
    const paths = ['$.status','$.algorithm','$.digest','$.version.id','$.version.modelId','$.version.type','$.version.tags','$.provisional'];
    const rows = db.prepare(`WITH requested(asset_id,sha256) AS (VALUES ${items.map(()=>'(?,?)').join(',')}) SELECT matches.asset_id,revision,
      json_extract(CASE WHEN json_valid(data) THEN data ELSE '{}' END,${paths.map(value=>"'"+value+"'").join(',')}) AS evidence,
      (SELECT json_extract(file.value,'$.hashes.SHA256') FROM json_each(CASE WHEN json_valid(data) THEN data ELSE '{}' END,'$.version.files') AS file
        WHERE lower(json_extract(file.value,'$.hashes.SHA256'))=requested.sha256 LIMIT 1) AS exact_file_hash
      FROM matches JOIN requested ON matches.asset_id=requested.asset_id`).all(...items.flatMap(item=>[item.id,String(item.hash||'').toLowerCase()]));
    const matches = new Map(rows.map(row=>[row.asset_id,row]));
    return items.map(item=>{
      const row=matches.get(item.id);
      if (!row || row.revision!==revision(item) || item.availability!=='available') return { ...item, roleSignals:[] };
      const [status,algorithm,digest,id,modelId,type,tags,provisional]=parse(row.evidence,[]);
      const signal=civitaiModelRoleSignal(item,{status,algorithm,digest,provisional,version:{id,modelId,type,tags,files:row.exact_file_hash?[{hashes:{SHA256:row.exact_file_hash}}]:[]}});
      return { ...item, roleSignals:signal?[signal]:[] };
    });
  }
  const matchSummaryFields = ['status','checkedAt','refreshStatus','error','refreshError','reasonCode','unavailableAt','modelId','versionId','fileId','algorithm','digest','provisional'];
  const versionSummaryFields = ['id','modelId','modelName','name','baseModel','type','creator','triggerWords','tags'];
  const coverSummaryFields = ['type','url','posterUrl','previewUrl','videoUrl','width','height'];
  const summaryPaths = [
    ...matchSummaryFields.map(key => '$.' + key),
    ...versionSummaryFields.map(key => '$.version.' + key),
    ...coverSummaryFields.map(key => '$.version.images[0].' + key),
  ];
  function decorateSummaries(items) {
    if (!items.length) return [];
    const roleById = new Map(decorateRoleSummaries(items).map(item=>[item.id,item.roleSignals]));
    // Project cached matches in one page query. Neither raw provider payloads,
    // example metadata nor every image/file in a version enter the Node heap.
    const rows = db.prepare(`SELECT asset_id,revision,
      json_type(CASE WHEN json_valid(data) THEN data ELSE '{}' END,'$.version') AS version_type,
      json_type(CASE WHEN json_valid(data) THEN data ELSE '{}' END,'$.version.images[0]') AS cover_type,
      json_extract(CASE WHEN json_valid(data) THEN data ELSE '{}' END,${summaryPaths.map(value => "'" + value + "'").join(',')}) AS summary
      FROM matches WHERE asset_id IN (${items.map(() => '?').join(',')})`).all(...items.map(item => item.id));
    const matches = new Map(rows.map(row => [row.asset_id, row]));
    const mediaEnabled = readSetting('mediaEnabled', true);
    return items.map(item => {
      const row = matches.get(item.id);
      if (!row) return { ...item, civitai: { status: 'not-checked' }, roleSignals:[] };
      const values = parse(row.summary, []);
      let position = 0;
      const take = fields => Object.fromEntries(fields.map(key => [key, values[position++]]).filter(([, value]) => value !== null && value !== undefined));
      const match = take(matchSummaryFields), version = take(versionSummaryFields), cover = take(coverSummaryFields);
      if (row.version_type === 'object') match.version = version;
      if (!matchFits(row.revision, item, match.provisional) || item.availability !== 'available') return { ...item, civitai: { ...match, status: 'stale' }, roleSignals:[] };
      // Normalize just the displayed cover through the same URL validation as
      // full details, including older video caches with only a preview URL.
      const image = mediaEnabled && row.cover_type === 'object' ? adaptImage(cover) : null;
      const remoteMedia = image ? versionCover({ images: [image] }) : null;
      const known = match.version && ['matched','unavailable'].includes(match.status);
      return { ...item, civitai: match, roleSignals:roleById.get(item.id)||[], ...(known ? {
        displayName: version.modelName || item.name,
        metadataSummary: { ...item.metadataSummary, title: version.modelName, version: version.name, creator: version.creator, baseModel: version.baseModel, tags:version.tags, source: 'civitai' },
        triggerWords: version.triggerWords,
      } : {}), remoteMedia, remotePreview: remoteMedia?.posterUrl || null };
    });
  }
  function saveJob(job){db.prepare('INSERT INTO jobs VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(job.id,JSON.stringify(job));onActivity({kind:'civitai',data:job});return structuredClone(job);}
  for(const row of db.prepare('SELECT * FROM jobs').all()){const job=parse(row.data,{});if(['queued','running'].includes(job.status)){await recoverAria2Resume(job);const recovery=job.kind==='download'?await recoverDownloadStage(job):null;if(recovery?.recovered){job.committed=true;job.status='complete';job.result={path:job.destination,versionId:job.payload.versionId,fileId:job.payload.fileId,sha256:job.verifiedDigest};job.warning='The verified file was recovered after restart. Scan its destination folder to refresh the library.';job.error='';}else{job.status='interrupted';job.resumeAvailable=!!recovery?.retained;if(!recovery?.retained)job.staging=null;job.error=job.resumeAvailable?'The local server stopped. Retry to resume saved aria2 ranges.':'The local server stopped. Retry this job to continue.';}saveJob(job);}}
  function jobs(){return db.prepare('SELECT data FROM jobs ORDER BY rowid DESC LIMIT 100').all().map(row=>parse(row.data));}
  function startJob(kind,title,payload,run,receipt={}){if(closing)throw fail(503,'The service is stopping.');const id='job_'+randomUUID(),controller=new AbortController(),job={id,kind,title,payload,status:'queued',completed:0,total:0,createdAt:now(),updatedAt:now(),error:'',results:[],...receipt};saveJob(job);
    videoPrefetch?.wake({changed:false,busy:true});
    const promise=Promise.resolve().then(async()=>{
      try{job.status='running';saveJob(job);controller.signal.throwIfAborted();await run(job,controller.signal);job.status=job.committed?'complete':controller.signal.aborted?'cancelled':'complete';}
      catch(error){job.status=job.committed?'complete':controller.signal.aborted?'cancelled':'failed';if(job.committed)job.warning=error.message;else job.error=error.message;}
      finally{job.updatedAt=now();try{saveJob(job);}finally{running.delete(id);sourceSync?.wake();}}
    });
    // Persistence may fail even in the finalizer. Observe the rejection while
    // retaining the promise for shutdown; never leave a target locked forever.
    void promise.catch(()=>{});running.set(id,{controller,promise});return structuredClone(job);
  }
  async function syncOne(id,signal,options={}){
    videoPrefetch?.wake({changed:false,busy:true});
    const controller=new AbortController(),controllers=modelSyncs.get(id)||new Set();controllers.add(controller);modelSyncs.set(id,controllers);
    const combined=AbortSignal.any([signal,controller.signal]);
    const previous=syncTail;let release;syncTail=new Promise(resolve=>release=resolve);
    try{await previous;combined.throwIfAborted();return await syncOneExclusive(id,combined,options);}finally{controllers.delete(controller);if(!controllers.size)modelSyncs.delete(id);release();}
  }
  async function syncOneExclusive(id,signal,{force=true,prefetch=false,onPhase}={}){let item=library.getModel(id);if(!item)throw fail(404,'The model no longer exists.');if(item.availability!=='available')throw fail(409,'Scan the model folder before syncing this file.');
    const identity=sourceAssetRevision(item);onPhase?.('hashing',{completed:0,total:item.sizeBytes||null});
    await library.hashModel(id,{profile:'sha256',signal,onProgress:bytes=>onPhase?.('hashing',bytes)});while((item=library.getModel(id))?.hashStatus==='hashing'){signal.throwIfAborted();await delay(25,undefined,{signal});}signal.throwIfAborted();if(!item?.hash||item.hashStatus!=='ready')throw fail(409,item?.hashError||'A verified local hash is required.');
    if(sourceAssetRevision(item)!==identity)throw fail(409,'The local file changed during synchronization.');
    const rev=revision(item),previousRow=db.prepare('SELECT revision,data FROM matches WHERE asset_id=?').get(id),previous=previousRow?.revision===rev?adaptMatch(parse(previousRow.data)):null;
    let match,cached=false;
    if(!force&&previous&&!previous.provisional&&['matched','unavailable','no-match'].includes(previous.status)&&!['running','error'].includes(previous.refreshStatus)){match=previous;cached=true;}
    else{
      writeMatch(id,rev,{...(previous||{}),status:previous?.version?'matched':'checking',refreshStatus:'running',attemptedAt:now()});onPhase?.('metadata');
      try{const resolved=await resolveCivitaiHash(client,hashIdentity('SHA256',item.hash),{signal,knownVersionIds:()=>db.prepare(`SELECT DISTINCT versions.id FROM versions,json_each(CASE WHEN json_valid(versions.data) THEN versions.data ELSE '{}' END,'$.files') AS file WHERE upper(json_extract(file.value,'$.hashes.SHA256'))=? LIMIT 9`).all(item.hash.toUpperCase()).map(row=>row.id)});signal.throwIfAborted();const result=cacheResult(resolved),v=result.versions[0],file=v.files.find(f=>f.id===result.fileId);if(!file||file.hashes.SHA256!==item.hash.toUpperCase())throw fail(409,'The remote file could not be verified.');if(revision(currentModel(id)||{})!==rev||sourceAssetRevision(currentModel(id)||{})!==identity)throw fail(409,'The local file changed during synchronization.');match=writeMatch(id,rev,{status:'matched',refreshStatus:'complete',version:v,fileId:file.id,algorithm:'SHA256',digest:item.hash.toUpperCase(),fileRevision:identity,checkedAt:now(),error:''});}
      catch(error){
        const current=currentModel(id),noMatch=error.statusCode===404;
        if(current?.availability==='available'&&revision(current)===rev)match=writeMatch(id,rev,{...(previous||{}),status:noMatch?(previous?.version?'unavailable':'no-match'):previous?.version?'matched':'error',refreshStatus:noMatch?'complete':'error',fileRevision:identity,attemptedAt:now(),reasonCode:error.reasonCode||(noMatch?'not-found':''),reason:noMatch?error.message:'',error:noMatch?'':error.message});
        if(signal.aborted||current?.availability!=='available'||revision(current||{})!==rev||!noMatch)throw error;
      }
    }
    let previewError='',previewErrorCode=0,previewRetryAfterMs=0;if(prefetch&&settings().mediaEnabled){const preview=versionCover(match.version)?.posterUrl;if(preview){onPhase?.('thumbnail');try{const file=await media(preview.split('/').at(-1),{signal});await file.handle.close();}catch(error){if(signal.aborted)throw error;previewError=error.message;previewErrorCode=error.statusCode||0;previewRetryAfterMs=error.retryAfterMs||0;}}}
    return{...match,status:match.status==='unavailable'?'matched':match.status,cached,...(previewError?{previewError,previewErrorCode,previewRetryAfterMs}:{})};
  }
  // Provisional pass: 64 KiB per file, one lookup. Only a returned file whose
  // AutoV1 equals this file's is kept, and only as unverified; the SHA-256 pass
  // replaces it either way. A 404 or ambiguous answer writes nothing.
  // Base checkpoints and diffusion models are skipped: merges share their first
  // tensors, and 5 of 61 such files here matched a different model by AutoV1.
  const QUICK_SKIP_GROUPS=new Set(['checkpoints','diffusion']);
  async function quickMatchOne(id,signal){
    const item=currentModel(id);if(!item||item.availability!=='available'||item.componentKind||QUICK_SKIP_GROUPS.has(item.group))return {status:'skipped'};
    if(item.hashStatus==='ready'&&item.hash)return {status:'skipped'};
    const rev=revision(item);if(db.prepare('SELECT 1 FROM matches WHERE asset_id=? AND revision=?').get(id,rev))return {status:'skipped'};
    const fingerprint=await library.quickFingerprint?.(id,{signal});signal.throwIfAborted();if(!fingerprint)return {status:'skipped'};
    let resolved;
    try{resolved=await client.resolve(hashIdentity(fingerprint.algorithm,fingerprint.digest),{signal,hydrate:false});}
    catch(error){if([404,409].includes(error.statusCode))return {status:'no-match'};throw error;}
    signal.throwIfAborted();
    // A version cached by an earlier full lookup is richer (creator, tags);
    // never overwrite it with this lighter by-hash answer.
    const remote=resolved.versions?.[0],cached=remote?getCachedVersion(remote.id):null;
    const v=cached?.id===remote?.id&&cached?.files?.some(f=>f.id===resolved.fileId)?adaptVersion(cached):cacheResult(resolved).versions?.[0],file=v?.files?.find(f=>f.id===resolved.fileId);
    if(!file||String(file.hashes?.AutoV1||'').toUpperCase()!==fingerprint.digest)return {status:'no-match'};
    const current=currentModel(id);if(!current||revision(current)!==rev||sourceAssetRevision(current)!==sourceAssetRevision(item))return {status:'skipped'};
    writeMatch(id,rev,{status:'matched',provisional:true,refreshStatus:'complete',version:v,fileId:file.id,algorithm:fingerprint.algorithm,digest:fingerprint.digest,fileRevision:sourceAssetRevision(item),checkedAt:now(),error:''});
    return {status:'matched'};
  }
  function syncModels(ids){if(!Array.isArray(ids)||!ids.length||ids.length>10000||ids.some(id=>typeof id!=='string'||!library.getModel(id)))throw fail(400,'Select registered models to synchronize.');const unique=[...new Set(ids)];const active=jobs().find(j=>j.kind==='sync'&&['queued','running'].includes(j.status));if(active)throw fail(409,'A Civitai synchronization is already running.');return startJob('sync','Civitai metadata',{ids:unique},async(job,signal)=>{job.total=unique.length;saveJob(job);for(const id of unique){if(signal.aborted)break;job.current=id;saveJob(job);try{const result=await syncOne(id,signal);job.results.push({id,status:result.status,...(result.reasonCode?{reasonCode:result.reasonCode,reason:result.reason}:{} )});}catch(error){job.results.push({id,status:'error',error:error.message,...(error.reasonCode?{reasonCode:error.reasonCode}:{})});if(error.statusCode===429){job.error=error.message;throw error;}}job.completed++;job.updatedAt=now();saveJob(job);}if(job.results.some(r=>r.status==='error'))throw fail(502,'Some models could not be synchronized. See the per-model results.');});}
  function allModels(){if(library.listResourceModels)return library.listResourceModels();const result=[];let offset=0,total=1;while(offset<total){const page=library.listModels({limit:500,offset});result.push(...page.items);total=page.total;offset+=500;}return result;}
  function resourceVersions(){
    // Keep only the evidence used by relation resolution. Do not decode every
    // cached description or register thousands of preview URLs on every click.
    // Other connections can replace data without changing its timestamp.
    const dataVersion=db.prepare('PRAGMA data_version').get().data_version;
    if(resourceDataVersion!==dataVersion){resourceVersionCache.clear();resourceDataVersion=dataVersion;filenameLookup?.invalidateCatalog();}
    const rows=db.prepare('SELECT id,updated_at FROM versions').all(),present=new Set(),versions=[];
    for(const row of rows){
      present.add(row.id);let cached=resourceVersionCache.get(row.id);
      if(!cached||cached.updatedAt!==row.updated_at){
        const version=parse(db.prepare('SELECT data FROM versions WHERE id=?').get(row.id)?.data);
        if(!version)continue;
        const {id,modelId,modelName,name,air,type,baseModel,creator,triggerWords,files,images,metadataOnly,metadataSource,description}=version;
        cached={updatedAt:row.updated_at,value:{id,modelId,modelName,name,air,type,baseModel,creator,triggerWords,
          ...(metadataOnly===true?{metadataOnly:true,metadataSource,description}:{}),
          files:(files||[]).map(({id,name,type,format,hashes})=>({id,name,type,format,hashes})),
          images:(images||[]).filter(image=>image.type==='image').slice(0,metadataOnly===true?50:1).map(image=>({type:image.type,url:image.url,contentRating:normalizeMediaRating(image)})),checkedAt:row.updated_at}};
        resourceVersionCache.set(row.id,cached);
      }
      versions.push(cached.value);
    }
    for(const id of resourceVersionCache.keys())if(!present.has(id))resourceVersionCache.delete(id);
    return versions;
  }
  // A background relation batch shares one immutable evidence snapshot instead
  // of reloading all models and provider versions for every image.
  function createResourceResolver(){
    const context={models:allModels().filter(m=>m.availability==='available').map(m=>({...m,values:modelHashes(m)})),versions:resourceVersions(),providers:new Map()};
    return references=>resolveResources(references,{remote:false,context});
  }
  function relationCatalog(){
    const matches=new Map(db.prepare(`SELECT asset_id,revision,json_extract(data,'$.status') AS status,json_extract(data,'$.algorithm') AS algorithm,json_extract(data,'$.digest') AS digest,json_extract(data,'$.fileId') AS fileId,json_extract(data,'$.version.id') AS versionId,json_extract(data,'$.version.modelId') AS modelId,json_extract(data,'$.version.files') AS files FROM matches`).all().map(row=>[row.asset_id,row]));
    const models=allModels().map(model=>{
      const match=matches.get(model.id),valid=match&&match.revision===revision(model)&&['matched','unavailable'].includes(match.status)&&modelHashes(model)[match.algorithm]===match.digest;
      return {...model,provider:valid?{modelId:match.modelId,versionId:match.versionId,fileId:match.fileId,algorithm:match.algorithm,digest:match.digest,files:parse(match.files,[]).map(({id,format,hashes})=>({id,format,hashes}))}:null};
    });
    return {models,versions:resourceVersions().map(({id,modelId,type,baseModel,files})=>({id,modelId,type,baseModel,files}))};
  }
  async function resolveResources(references,{remote=false,context=null,signal,knownVersionIds}={}){
    if(signal?.aborted)throw fail(499,'The operation was cancelled.');
    if(knownVersionIds!==undefined&&(!Array.isArray(knownVersionIds)||knownVersionIds.length>100||Array.from(knownVersionIds).some(id=>!Number.isSafeInteger(id)||id<1)))throw fail(400,'Use a bounded list of verified image version IDs.');
    const pinnedVersions=knownVersionIds===undefined?null:new Set(knownVersionIds);
    if(!Array.isArray(references)||references.length>200||references.some(r=>!r||typeof r!=='object'))throw fail(400,'Invalid model references.');
    if(!references.length)return [];
    const models=context?.models||allModels().filter(m=>m.availability==='available').map(m=>({...m,values:modelHashes(m)}));
    const versions=context?.versions||resourceVersions(),output=[],providers=context?.providers||new Map(),mediaEnabled=readSetting('mediaEnabled',true);
    const selectedPreviewVersions=new Map();
    function resourcePreview(version){
      if(context){
        // Background gallery indexing reuses the compact evidence snapshot;
        // do not decode or persist full preview galleries for every asset.
        const image=mediaEnabled?version.images?.find(image=>image.type==='image'):null;
        return {previewUrl:image?adaptImage(image).previewUrl||null:null,contentRating:normalizeMediaRating(image)};
      }
      if(!mediaEnabled)return {images:[],previewUrl:null,contentRating:normalizeMediaRating(null)};
      // The relation index stays compact. Decode examples only for this exact
      // selected version, so a later permitted sample or static video poster
      // can be chosen without registering the whole cached model catalogue.
      if(!selectedPreviewVersions.has(version.id))selectedPreviewVersions.set(version.id,getCachedVersion(version.id));
      const cached=selectedPreviewVersions.get(version.id);
      const examples=cached?.id===version.id&&cached.modelId===version.modelId&&Array.isArray(cached.images)?cached.images:[];
      const images=examples.filter(image=>image&&typeof image.url==='string'&&(!image.type||['image','video'].includes(image.type))).slice(0,50).map(image=>{
        const variants=previewVariants(image.url,image.type==='video'?'video':'image');
        return {id:image.id,type:image.type,url:image.url,width:image.width,height:image.height,contentRating:normalizeMediaRating(image),
          posterSourceUrl:variants.poster,posterFallbackSourceUrl:variants.fallback,previewUrl:null,posterUrl:null};
      });
      const cover=images.find(image=>image.posterSourceUrl);
      if(cover){const variants=previewVariants(cover.url,cover.type==='video'?'video':'image');cover.previewUrl=cover.posterUrl=mediaURL(variants.poster,{fallback:variants.fallback});}
      return {images,previewUrl:cover?.previewUrl||null,contentRating:normalizeMediaRating(cover)};
    }
    function providerMatch(model){
      if(!providers.has(model.id)){
        const row=db.prepare('SELECT revision,data FROM matches WHERE asset_id=?').get(model.id);
        providers.set(model.id,row?.revision===revision(model)?parse(row.data,{}):{});
      }
      return providers.get(model.id);
    }
    for(const ref of references){
      if(signal?.aborted)throw fail(499,'The operation was cancelled.');
      const localModels=models.filter(m=>kindMatch(ref,m)),referenceName=modelName(ref.name);let hashes=referenceHashes(ref,localModels);
      const hash=hashes.find(strongHash)||hashes[0],hasHash=!!ref.hash||(Array.isArray(ref.hashes)?!!ref.hashes.length:ref.hashes!=null);
      const uniqueNamedModel=uniqueFilenameMatch(ref,localModels)?.id;
      const supportedHash=hash&&hash.algorithm&&!['AutoV3Full','SHA256_12'].includes(hash.algorithm);
      let found=null,error='',invalidIdentity=false,identity=ref.air||ref.url||(ref.versionId?'version:'+ref.versionId:ref.modelId?'model:'+ref.modelId:supportedHash?'hash:'+hash.algorithm+':'+hash.digest:null),explicit=null;
      try{
        if(identity)explicit=parseIdentity(identity);
        for(const field of ['modelId','versionId','fileId'])if(ref[field]!=null&&ref[field]!==''&&(!Number.isSafeInteger(Number(ref[field]))||Number(ref[field])<=0))throw fail(400,'The resource identifier is invalid.');
        if(['modelId','versionId','fileId'].some(field=>ref[field]&&explicit?.[field]&&Number(ref[field])!==explicit[field]))throw fail(400,'The resource identifiers disagree.');
      }catch(e){error=e.message;invalidIdentity=true;}
      const versionFits=v=>(!explicit?.versionId||explicit.versionId===v.id)&&(!explicit?.modelId||explicit.modelId===v.modelId)&&(!ref.modelId||Number(ref.modelId)===v.modelId)&&(!ref.versionId||Number(ref.versionId)===v.id);
      const wanted=Number(explicit?.fileId||ref.fileId)||null;
      let scopedHashMatch=null;
      const originalHashes=referenceHashes(ref,[]),unknownHashes=originalHashes.filter(hash=>!hash.algorithm),scopedUnknown=!!pinnedVersions&&unknownHashes.length>0;
      let boundUnknown=scopedUnknown;
      if(unknownHashes.length){
        // Short unknown hashes require verified image-version pins. Outside
        // that scope only an exact stored cryptographic hash can identify its
        // algorithm; digest length and a similarly named model are not proof.
        const matches=[];
        if(!invalidIdentity)for(const version of versions){
          if(pinnedVersions&&!pinnedVersions.has(version.id)||!versionFits(version))continue;
          for(const file of version.files){
            if(wanted&&wanted!==file.id||explicit?.format&&!sameFormat(file.format,explicit.format))continue;
            const stored=[...new Map(Object.entries(file.hashes||{}).map(([algorithm,digest])=>referenceHash(algorithm,digest)).filter(Boolean).map(hash=>[hash.algorithm+':'+hash.digest,hash])).values()];
            if(originalHashes.some(hash=>hash.algorithm&&!stored.some(value=>value.algorithm===hash.algorithm&&value.digest===hash.digest)))continue;
            const eligible=pinnedVersions?stored:stored.filter(strongHash),algorithms=unknownHashes.map(hash=>eligible.filter(value=>value.digest===hash.digest));
            if(algorithms.some(values=>!values.length))continue;
            if(algorithms.some(values=>values.length!==1)){matches.push(null,null);break;}
            let index=0;matches.push({versionId:version.id,modelId:version.modelId,fileId:file.id,hashes:originalHashes.map(hash=>hash.algorithm?hash:algorithms[index++][0])});
            if(matches.length>1)break;
          }
          if(matches.length>1)break;
        }
        if(scopedUnknown||matches.length){
          boundUnknown=true;hashes=originalHashes;
          if(matches.length===1&&matches[0]){scopedHashMatch=matches[0];hashes=scopedHashMatch.hashes;}
        }
      }
      const fileFits=file=>(!wanted||wanted===file.id)&&(!scopedHashMatch||scopedHashMatch.fileId===file.id)&&(!explicit?.format||sameFormat(file.format,explicit.format))&&(!hasHash||hashMatch(hashes,file.hashes));
      let scopedVersion=scopedHashMatch?(context?versions.find(version=>version.id===scopedHashMatch.versionId):getCachedVersion(scopedHashMatch.versionId)):null;
      if(scopedVersion&&(scopedVersion.id!==scopedHashMatch.versionId||scopedVersion.modelId!==scopedHashMatch.modelId||!versionFits(scopedVersion)
        ||!scopedVersion.files?.some(file=>file.id===scopedHashMatch.fileId&&fileFits(file)&&hashes.every(hash=>hash.algorithm&&file.hashes?.[hash.algorithm]===hash.digest))))scopedVersion=null;
      if(scopedVersion)scopedVersion={...scopedVersion,images:(scopedVersion.images||[]).filter(image=>image.type==='image').slice(0,50)};
      let possible=boundUnknown?(scopedVersion?[scopedVersion]:[]):versions.filter(v=>versionFits(v)&&(explicit?.versionId||hash&&v.files.some(f=>hashMatch(hashes,f.hashes))));
      if(identity&&remote&&!error&&!boundUnknown){try{const resolved=await client.resolve(identity,{signal});if(signal?.aborted)throw fail(499,'The operation was cancelled.');const result=cacheResult(resolved);possible=(result.versions||[]).filter(versionFits);}catch(e){if(signal?.aborted)throw fail(499,'The operation was cancelled.');error=e.message;}}
      if(!invalidIdentity&&possible.length===1){const v=possible[0],files=v.files.filter(fileFits);
        if((!hasHash&&!wanted&&!explicit?.format)||files.length===1){const file=files.length===1?files[0]:null;found={modelId:v.modelId,versionId:v.id,fileId:file?.id||null,name:v.modelName,version:v.name,air:v.air,type:v.type,baseModel:v.baseModel,creator:v.creator,triggerWords:[...(v.triggerWords||[])],...resourcePreview(v),checkedAt:v.checkedAt||null,confidence:file&&strongHash(matchedHash(hashes,file.hashes))?'exact':'resource',...(v.metadataOnly===true?{metadataOnly:true,metadataSource:v.metadataSource,description:v.description}:{} )};}
      }
      const candidates=invalidIdentity?[]:localModels.flatMap(model=>{
        // Cheap evidence checks exclude unrelated models before reading their
        // provider documents. AIR-only references still validate provider IDs.
        if(hasHash&&!hashMatch(hashes,model.values))return [];
        if(!hasHash&&!explicit?.versionId&&!nameMatch(ref.name,model,referenceName))return [];
        const match=providerMatch(model);
        const provider=match.version&&['matched','unavailable'].includes(match.status)&&model.values[match.algorithm]===match.digest?match:null;
        const file=provider?.version.files.find(file=>file.id===provider.fileId);
        // An AIR can link a known local resource without claiming identical bytes.
        // Stale provider records and contradictory IDs/formats cannot make a link.
        if(provider&&(!versionFits(provider.version)||(wanted&&wanted!==provider.fileId)||(explicit?.format&&!sameFormat(file?.format,explicit.format))))return [];
        const resource=!!provider&&!!explicit?.versionId&&!!file&&fileFits(file);
        const evidence=matchedHash(hashes,model.values);
        if(hasHash?!hashMatch(hashes,model.values):!resource&&!nameMatch(ref.name,model,referenceName))return [];
        // A short image hash is not byte-exact evidence. It can still identify an
        // owned Civitai resource when the one resolved file has independently
        // been verified against this current local file's complete SHA256.
        const resolvedFile=found?.fileId&&possible.length===1?possible[0].files.find(value=>value.id===found.fileId):null;
        const providerOwned=!!evidence&&!strongHash(evidence)&&!!provider&&provider.algorithm==='SHA256'
          &&provider.version.id===found?.versionId&&provider.version.modelId===found?.modelId&&provider.fileId===found?.fileId
          &&!!model.values.SHA256&&file?.hashes?.SHA256===model.values.SHA256&&resolvedFile?.hashes?.SHA256===model.values.SHA256;
        // A file of the same name in the library is offered, and is the model only once the user has said so.
        const named=uniqueNamedModel===model.id&&!evidence&&!resource,said=named?filenameLookup?.localAnswer(ref,model.id):null,answered=said?.choice||'';
        if(named&&answered==='refused')return [];
        const filenameOwned=named&&answered==='confirmed';
        const confidence=evidence&&strongHash(evidence)?'exact':resource&&!hasHash||providerOwned||filenameOwned?'resource':'candidate';
        const basis=providerOwned?evidence.algorithm+' + Civitai SHA256':evidence?.algorithm||(resource?'Civitai version/file':'filename');
        return [{id:model.id,name:model.name,confidence,basis:filenameOwned?'filename · confirmed by user':basis,...(named&&!filenameOwned?{offer:true}:{}),provider:provider?{modelId:provider.version.modelId,versionId:provider.version.id,fileId:provider.fileId}:undefined}];
      });
      if(!error&&!found&&!boundUnknown){
        const confirmed=candidates.filter(candidate=>['exact','resource'].includes(candidate.confidence));
        if(confirmed.length===1&&confirmed[0].provider){
          const candidate=confirmed[0],provider=candidate.provider,local=localModels.find(model=>model.id===candidate.id),current=currentModel(candidate.id);
          const v=context?versions.find(version=>version.id===provider.versionId):getCachedVersion(provider.versionId),sha=current?.id===candidate.id&&current.availability==='available'?modelHashes(current).SHA256:null;
          const file=v?.id===provider.versionId&&v.modelId===provider.modelId&&versionFits(v)?v.files?.find(file=>file.id===provider.fileId&&fileFits(file)):null;
          // A filename-only image reference can identify one already verified
          // owned model. Reuse only that exact cached version/file's examples;
          // neither a display name nor a different version supplies this cover.
          if(local&&sha&&file?.hashes?.SHA256===sha){
            found={modelId:v.modelId,versionId:v.id,fileId:file.id,name:v.modelName,version:v.name,air:v.air,type:v.type,baseModel:v.baseModel,creator:v.creator,
              triggerWords:[...(v.triggerWords||[])],description:v.description||'',...resourcePreview(v),checkedAt:v.checkedAt||null,confidence:'resource'};
          }
        }
      }
      // Name-based provider discovery is opt-in through the Gallery's visible
      // detail request. Opening cached metadata or preparing 40k relations only
      // inspects shared cache; neither path silently starts remote searches.
      let filenameState=null;
      const filenameReference=ref.kind||!ref.type?ref:{...ref,kind:ref.type};
      if(!error&&!found&&canLinkGalleryReference(filenameReference)&&!candidates.some(candidate=>['exact','resource'].includes(candidate.confidence)||candidate.offer)){
        filenameState=filenameLookup?.inspect(filenameReference)||null;
        if(filenameState?.status==='matched'){
          const v=versions.find(version=>version.id===filenameState.versionId)||(context?null:getCachedVersion(filenameState.versionId)),file=v?.files.find(file=>file.id===filenameState.fileId);
          if(v&&file&&!filenameState.confirmed){
            // Offered to the user; nothing is linked until they say it is the one.
            filenameState={...filenameState,proposal:{modelId:v.modelId,versionId:v.id,fileId:file.id,name:v.modelName,version:v.name,type:v.type,baseModel:v.baseModel,creator:v.creator,fileName:file.name,...resourcePreview(v)}};
          }else if(v&&file){
            found={modelId:v.modelId,versionId:v.id,fileId:file.id,name:v.modelName,version:v.name,air:v.air,type:v.type,baseModel:v.baseModel,creator:v.creator,triggerWords:[...(v.triggerWords||[])],...resourcePreview(v),checkedAt:v.checkedAt||null,confidence:'resource',basis:'filename'};
            // The remote filename identified a resource, not the image's bytes.
            // Its full hash can nevertheless identify an owned renamed copy.
            for(const model of localModels){
              if(!file.hashes?.SHA256||file.hashes.SHA256!==model.values.SHA256)continue;
              const candidate={id:model.id,name:model.name,confidence:'resource',basis:'filename + Civitai SHA256',provider:{modelId:v.modelId,versionId:v.id,fileId:file.id}};
              const index=candidates.findIndex(value=>value.id===model.id);if(index<0)candidates.push(candidate);else candidates[index]=candidate;
            }
          }
        }
      }
      for(const candidate of candidates){
        if(!['exact','resource'].includes(candidate.confidence))continue;
        // Only the selected confirmed assets need their preview flags. Keep
        // the complete library's relation index compact and paths server-side.
        const local=currentModel(candidate.id);
        if(local?.id===candidate.id&&local.availability==='available'&&local.hasPreview===true){
          candidate.previewUrl='/api/models/'+encodeURIComponent(candidate.id)+'/preview'+(local.previewRevision?'?v='+encodeURIComponent(local.previewRevision):'');
          candidate.previewSource='local';
        }
      }
      const classification=!found&&!error&&!invalidIdentity?commonCachedGenerationBase(ref,possible,hashes,fileFits):null;
      output.push({reference:ref,candidates,remote:found,status:error?'error':found||candidates.some(c=>['exact','resource'].includes(c.confidence))?'matched':candidates.length?'candidate':'unresolved',...(classification?{classification}:{}),...(filenameState?{filenameLookup:filenameState}:{}),...(error?{error}:{})});
    }return output;
  }
  async function ensureMedia(id,{signal,background=false}={}){
    signal?.throwIfAborted();if(closing)throw fail(503,'The service is stopping.');if(!settings().mediaEnabled)throw fail(403,'Online previews are disabled.');
    let request=mediaRequests.get(id);
    // A new hover arriving just after preemption must not inherit an aborted
    // request, nor race its temporary-file cleanup with a replacement download.
    if(request?.controller.signal.aborted){await request.promise.catch(()=>{});return ensureMedia(id,{signal,background});}
    if(!request){
      request={controller:new AbortController(),waiters:new Set(),promise:null};const current=request;
      current.promise=cacheMedia(id,{signal:current.controller.signal}).finally(()=>{if(mediaRequests.get(id)===current)mediaRequests.delete(id);});
      mediaRequests.set(id,current);
    }
    const waiter={background};request.waiters.add(waiter);
    // Each caller owns its wait, not the shared transfer. A foreground caller
    // keeps a promoted download alive when the idle worker yields to a scan.
    return new Promise((resolve,reject)=>{
      let settled=false;
      const finish=(error,value)=>{if(settled)return;settled=true;signal?.removeEventListener('abort',abort);request.waiters.delete(waiter);if(!request.waiters.size)request.controller.abort();error?reject(error):resolve(value);};
      const abort=()=>finish(signal.reason||new DOMException('Aborted','AbortError'));
      signal?.addEventListener('abort',abort,{once:true});
      request.promise.then(value=>finish(null,value),error=>finish(error));if(signal?.aborted)abort();
    });
  }
  async function media(id,{signal}={}){const mime=await ensureMedia(id,{signal});signal?.throwIfAborted();if(!settings().mediaEnabled)throw fail(403,'Online previews are disabled.');const handle=await openCached(id);noteMediaUse(id);return {handle,mime,cacheKey:id};}
  async function cachedMime(id,row){const file=await openCached(id);try{const stat=await file.stat(),limit=row.expected_type==='video'?VIDEO_RESPONSE_BYTES:IMAGE_RESPONSE_BYTES;if(!stat.size||stat.size>limit)throw fail(502,'The cached preview exceeds the byte limit.');const bytes=Buffer.alloc(Math.min(stat.size,4096));await file.read(bytes,0,bytes.length,0);return verifyMedia(bytes,row.expected_type,row.mime||'');}finally{await file.close();}}
  async function fetchPreview(initial,expected,{signal}={}){
    let url=initial,response;
    try{for(let n=0;n<5;n++){signal?.throwIfAborted();if(!allowedMedia(url))throw fail(502,'The preview redirected outside the supported image hosts.');response=await fetchImpl(url,{redirect:'manual',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000),headers:{Accept:expected==='video'?'video/mp4, video/webm':'image/*'}});if([301,302,303,307,308].includes(response.status)){url=new URL(response.headers.get('location'),url).href;await response.body?.cancel();continue;}break;}}catch(error){if(signal?.aborted)throw error;if(error.statusCode)throw error;throw fail(503,'The Civitai preview could not be reached.');}
    if(response?.status!==200){const header=response?.headers.get('retry-after'),retry=header?(Number.isFinite(Number(header))?Number(header)*1000:Date.parse(header)-Date.now()):0;await response?.body?.cancel();throw Object.assign(fail(response?.status===429?429:502,response?.status===429?'Civitai is rate limiting previews. Retry later.':'The preview could not be downloaded.'),{retryAfterMs:Number.isFinite(retry)?Math.max(0,Math.min(retry,24*60*60*1000)):0});}
    const declared=response.headers.get('content-type')||'',contentType=declared.split(';')[0].trim().toLowerCase();
    if((expected==='video'&&!['video/mp4','video/webm'].includes(contentType))||(expected==='image'&&contentType&&!['image/jpeg','image/png','image/webp','image/gif','image/avif'].includes(contentType))){await response.body?.cancel();throw fail(502,`The provider did not return a supported ${expected} with a matching media type.`);}
    let bytes;try{bytes=await readBounded(response,expected==='video'?VIDEO_RESPONSE_BYTES:IMAGE_RESPONSE_BYTES,{signal});}catch(error){if(signal?.aborted||error.statusCode)throw error;throw fail(503,'The Civitai preview download was interrupted.');}
    const mime=verifyMedia(bytes,expected,declared);return {bytes,mime};
  }
  async function cacheMedia(id,{signal}={}){
    signal?.throwIfAborted();await checkCache();const row=db.prepare('SELECT * FROM media WHERE id=?').get(id);if(!row)throw fail(404,'The preview is not registered.');if(!settings().mediaEnabled)throw fail(403,'Online previews are disabled.');
    if(row.path){try{return await cachedMime(id,row);}catch(error){if(error.code!=='ENOENT')throw error;}}
    const request=mediaRequests.get(id);if(request)request.network=true;
    let result;try{result=await fetchPreview(row.url,row.expected_type,{signal});}catch(error){if(signal?.aborted||!row.fallback_url||row.expected_type!=='image'||error.statusCode!==502)throw error;result=await fetchPreview(row.fallback_url,'image',{signal});}
    const {bytes,mime}=result,temporary=path.join(cacheDir,id+'.'+randomUUID()+'.tmp');
    try{signal?.throwIfAborted();if(!settings().mediaEnabled)throw fail(403,'Online previews are disabled.');await checkCache();await fs.writeFile(temporary,bytes,{flag:'wx'});signal?.throwIfAborted();await checkCache();await replaceAtomicFile(temporary,path.join(cacheDir,id));db.prepare('UPDATE media SET path=?,mime=? WHERE id=?').run(id,mime,id);return mime;}finally{await fs.rm(temporary,{force:true});}
  }
  mediaThumbnails=createCivitaiMediaThumbnails({source:id=>{const row=db.prepare('SELECT url,expected_type FROM media WHERE id=?').get(id);return row?{url:row.url,type:row.expected_type}:null;},readCached:media,isEnabled:()=>!closing&&settings().mediaEnabled});
  const record=(id,kind)=>{const row=db.prepare('SELECT * FROM records WHERE id=? AND kind=?').get(id,kind);if(!row)throw fail(404,'The saved item was not found.');return parse(row.data);};
  function saveRecord(kind,value){if(!['curate','draft'].includes(kind)||!value||typeof value!=='object'||Array.isArray(value))throw fail(400,'Invalid saved item.');if(JSON.stringify(value).length>4*1024*1024)throw fail(413,'This saved item is too large.');const id=value.id||kind+'_'+randomUUID();if(!new RegExp('^'+kind+'_[a-f0-9-]{36}$').test(id))throw fail(400,'The saved item ID is invalid.');const item={...value,id,updatedAt:now()};if(kind==='draft'){item.kind=value.kind==='article'?'article':'images';item.title=String(value.title||'').slice(0,4096);item.content=String(value.content||'').slice(0,1000000);item.images=Array.isArray(value.images)?value.images.slice(0,20):[];const previous=db.prepare('SELECT data FROM records WHERE id=?').get(id);const old=parse(previous?.data);item.remote=old?.remote||null;item.submission=old?.submission||null;}
    db.prepare('INSERT INTO records VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at').run(id,kind,JSON.stringify(item),item.updatedAt);return item;}
  async function handleRequest({method,path:p,query=new URLSearchParams(),body={},signal}){
    const catalogResult=await catalogHttp({method,path:p,query,body,signal});if(catalogResult)return catalogResult;
    const sourceResult=await sourceSyncHttp({method,path:p,query,body,signal});if(sourceResult)return sourceResult;
    const get=method==='GET'||method==='HEAD';
    if(p==='/api/civitai/video-prefetch'&&get)return{data:videoPrefetch.getStatus()};
    if(p==='/api/civitai/resources'&&method==='POST')return {data:{items:await resolveResources(body.references,{remote:body.remote===true})}};
    if(p==='/api/civitai/sync'&&method==='POST')return {status:202,data:syncModels(body.ids)};
    const thumbnailPath=p.match(/^\/api\/civitai\/media\/([a-f\d]{64})\/thumbnail$/);if(thumbnailPath&&get)return mediaThumbnails.get(thumbnailPath[1],{signal,...(query.has('size')?{side:Number(query.get('size'))}:{})});
    const mediaPath=p.match(/^\/api\/civitai\/media\/([a-f\d]{64})$/);if(mediaPath&&get)return {file:await media(mediaPath[1],{signal})};
    if(p==='/api/civitai/images'&&get){const prefs=query.get('scope')==='civitai'?requireContentRatings(contentRatings()):null,filters=Object.fromEntries(query);if(prefs){delete filters.nsfw;filters.browsingLevel=prefs.mask;}const data=await client.images(filters);if(prefs)checkContentRatings(prefs);return {data:{items:(data.items||[]).filter(i=>!prefs||mediaAllowed(i,prefs.mask)).map(i=>({...adaptImage(i),contentRating:normalizeMediaRating(i),url:undefined})),nextCursor:data.metadata?.nextCursor||null,...(prefs?{contentRatingsRevision:prefs.revision}:{})}};}
    if(p==='/api/civitai/updates'&&get){const data=await client.articles(Object.fromEntries(query));return {data:{items:(data.items||[]).map(i=>({id:i.id,title:plainText(i.title,1000),content:plainText(i.content||i.body||i.description),author:plainText(i.user?.username||i.username,200),createdAt:i.createdAt,tags:i.tags||[],url:'https://civitai.com/articles/'+i.id})),nextCursor:data.metadata?.nextCursor||null}};}
    const article=p.match(/^\/api\/civitai\/articles\/([1-9]\d*)$/);if(article&&get){const d=await client.request('/api/v1/articles/'+article[1]);return {data:{id:d.id,title:plainText(d.title,1000),content:plainText(d.content||d.body||d.description),createdAt:d.createdAt,tags:d.tags||[]}};}
    const rec=p.match(/^\/api\/civitai\/(curates|drafts)(?:\/([^/]+))?$/);if(rec){const kind=rec[1]==='curates'?'curate':'draft';if(get)return {data:rec[2]?record(rec[2],kind):{items:db.prepare('SELECT data FROM records WHERE kind=? ORDER BY updated_at DESC').all(kind).map(r=>parse(r.data))}};if(method==='POST')return {data:saveRecord(kind,{...body,...(rec[2]?{id:rec[2]}:{})})};if(method==='DELETE'&&rec[2]){db.prepare('DELETE FROM records WHERE id=? AND kind=?').run(rec[2],kind);return {data:{removed:true}};}}
    throw fail(405,'This Civitai action is not supported.');
  }
  const downloadTargets=new Map(),downloadPlans=new Map();
  function downloadRequest(payload){
    const versionId=Number(payload.versionId),fileId=Number(payload.fileId),sourceId=payload.sourceId||'';
    if(!Number.isSafeInteger(versionId)||versionId<1||!Number.isSafeInteger(fileId)||fileId<1)throw fail(400,'Choose an exact model version and file.');
    if(typeof sourceId!=='string'||sourceId.length>200||sourceId&&!library.listSources().some(source=>source.id===sourceId))throw fail(400,'Select a registered destination model folder.');
    const destinationPath=payload.destinationPath===undefined?'':validateDownloadPath(payload.destinationPath);
    if(sourceId&&destinationPath)throw fail(400,'Choose either a registered destination or a one-time download folder.');
    const expectedDestination=payload.expectedDestination===undefined?'':validateDownloadPath(payload.expectedDestination);
    return {versionId,fileId,...(sourceId?{sourceId}:{}),...(destinationPath?{destinationPath}:{}),...(expectedDestination?{expectedDestination}:{})};
  }
  const planKey=(request,plan)=>[request.versionId,request.fileId,request.sourceId||'',pathKey(plan.path)].join('|');
  function resolveDownload(request,version){
    const file=version.files.find(file=>file.id===request.fileId);
    if(!file)throw fail(404,'This file no longer belongs to the selected model version.');
    if(!file.hashes?.SHA256)throw fail(409,'The file needs a provider SHA256 for verification.');
    return {file,plan:routeDownload({version,file,routing:routingSettings(),fallbackPath:downloadFallbackPath,modelDefaults:settingsService.downloadModelDefaults(),sources:library.listSources(),sourceId:request.sourceId,destinationPath:request.destinationPath})};
  }
  async function downloadPlan(payload,{signal}){
    const request=downloadRequest(payload);let version=getCachedVersion(request.versionId);
    if(!version){const result=await client.version(request.versionId,{signal});signal.throwIfAborted();version=storeVersion(result,{decorateOwned:false});}
    const {plan}=resolveDownload(request,version),snapshot=await inspectDownloadDirectory(plan.directory);
    signal.throwIfAborted();
    downloadRegistrationRoot(plan,library.listSources());
    if(downloadPlans.size>=1000)downloadPlans.delete(downloadPlans.keys().next().value);
    downloadPlans.set(planKey(request,plan),snapshot);
    const {registrationRoot,...result}=plan;return result;
  }
  async function registerDownloadSource(plan,snapshot){
    await assertDownloadDirectory(snapshot);
    let registration=downloadRegistrationRoot(plan,library.listSources());
    if(registration.source)return registration.source;
    try{return await library.addSource(registration.path,{autoSync:true});}
    catch(error){registration=downloadRegistrationRoot(plan,library.listSources());if(registration.source)return registration.source;throw error;}
  }
  async function linkDownloadedModel({sourceId,target,published,version,file,snapshot,signal}){
    // This exact download was requested explicitly. Reuse its verified bytes and
    // provider identity without changing the folder's automatic-sync preference.
    if(!library.acceptVerifiedHash||!library.findModelIdentityCandidates)return;
    await library.waitForScan(sourceId);signal.throwIfAborted();
    await assertDownloadDirectory(snapshot);
    const current=await fs.lstat(target,{bigint:true}),signature=statSignature(published);
    if(!current.isFile()||current.isSymbolicLink()||statSignature(current)!==signature)throw fail(409,'The downloaded file changed before its Civitai information could be linked.');
    const candidates=library.findModelIdentityCandidates({sizeBytes:[Number(current.size)]}).filter(item=>pathKey(item.path)===pathKey(target));
    if(candidates.length!==1||candidates[0].signature!==signature)throw fail(409,'The downloaded model is not ready in the library. Scan its folder again.');
    const id=candidates[0].id;
    if(!await library.acceptVerifiedHash({path:target,signature,sha256:file.hashes.SHA256}))throw fail(409,'The downloaded model changed or its folder is busy. Retry its Civitai sync.');
    signal.throwIfAborted();const item=currentModel(id);
    if(!item||item.hashStatus!=='ready'||item.hash.toUpperCase()!==file.hashes.SHA256)throw fail(409,'The downloaded model hash could not be confirmed.');
    writeMatch(id,revision(item),{status:'matched',refreshStatus:'complete',version,fileId:file.id,algorithm:'SHA256',digest:file.hashes.SHA256,fileRevision:sourceAssetRevision(item),checkedAt:now(),error:''});
  }
  function download(payload,{review,resumeFrom}={}){
    const request=downloadRequest(payload),{versionId,fileId}=request;
    if(jobs().some(job=>job.kind==='download'&&running.has(job.id)&&job.payload.versionId===versionId&&job.payload.fileId===fileId&&(job.payload.sourceId||'')===(request.sourceId||'')&&(job.payload.destinationPath?pathKey(job.payload.destinationPath):'')===(request.destinationPath?pathKey(request.destinationPath):'')))throw fail(409,'This file is already being downloaded to that folder.');
    const accepted=startJob('download','Download model',request,async(job,signal)=>{
      signal.throwIfAborted();const remote=await client.version(versionId,{signal});signal.throwIfAborted();const version=storeVersion(remote,{decorateOwned:false}),file=version.files.find(f=>f.id===fileId);
      const {plan}=resolveDownload(request,version);
      if(review){assertCivitaiReviewedFile(review,version,file);if(review.fingerprint!==downloadRoutingFingerprint())throw civitaiReviewError('The download routing changed. Review again.','review-stale');}
      if(request.expectedDestination&&pathKey(request.expectedDestination)!==pathKey(plan.path))throw fail(409,'The download destination changed. Review the new destination before downloading.');
      const planned=review?.directory||(request.expectedDestination&&downloadPlans.get(planKey(request,plan)));if(planned)await assertDownloadDirectory(planned);
      const inspected=await inspectDownloadDirectory(plan.directory);
      const targetKey=pathKey(plan.path);
      if(downloadTargets.has(targetKey))throw fail(409,'Another download is writing this filename.');downloadTargets.set(targetKey,job.id);
      let root=plan.directory,target=plan.path,temporary=path.join(root,'.awiw-'+job.id+'.part'),handle,reader,response,idleTimer;
      const timeout=new AbortController(),downloadSignal=AbortSignal.any([signal,timeout.signal]);
      const transfer=async run=>{
        try{return await run();}
        catch(error){
          if(signal.aborted)throw fail(499,'The operation was cancelled.');
          if(timeout.signal.aborted)throw fail(504,'The model download stopped responding. Retry the download.');
          if(error.statusCode)throw error;
          throw networkFailure(error);
        }
      };
      const resetTimeout=milliseconds=>{clearTimeout(idleTimer);idleTimer=setTimeout(()=>timeout.abort(new Error('The model download stopped responding.')),milliseconds);};
      const abortReader=()=>{void reader?.cancel().catch(()=>{});};downloadSignal.addEventListener('abort',abortReader,{once:true});
      try{
        downloadSignal.throwIfAborted();const snapshot=await createDownloadDirectory(inspected);if(planned)await assertDownloadDirectory(planned);
        // Recovery receipts use canonical casing as well as the same directory
        // identity, including when a Windows path was entered in lower case.
        root=await fs.realpath(root);target=path.join(root,file.name);temporary=path.join(root,'.awiw-'+job.id+'.part');
        const source=request.sourceId?library.listSources().find(source=>source.id===request.sourceId):await registerDownloadSource(plan,snapshot);
        if(!source)throw fail(409,'The destination folder changed during the download.');
        const sourceId=source.id,rootInfo=await fs.stat(root,{bigint:true});
        await assertDownloadDirectory(snapshot);
        job.routing={...plan,sourceId};job.destination=target;saveJob(job);
        const present=await fs.lstat(target).catch(error=>{if(error.code==='ENOENT')return null;throw error;});if(present)throw fail(409,'A file with this name already exists.');
        const selected=await selectDownloadTransfer(settings().downloadTransfer,review?.sizeBytes||Math.round(file.sizeKB*1024),aria2Options);
        job.title=file.name;job.transfer={engine:selected.engine};if(selected.warning)job.warning=selected.warning;saveJob(job);
        const openResponse=({range,signal:rangeSignal=downloadSignal}={})=>transfer(()=>openCivitaiDownload({versionId,file,baseUrl,tokenProvider:token,fetchImpl,signal:rangeSignal,range,onRequest:async()=>{await assertDownloadDirectory(snapshot);resetTimeout(120000);}}));
        let verifiedStat;
        if(selected.engine==='aria2'){
          job.total=review?.sizeBytes||Math.round(file.sizeKB*1024);saveJob(job);
          if(!Number.isSafeInteger(job.total)||job.total<=0||job.total>100*1024**3)throw fail(409,'aria2 needs a verified provider file size. Refresh this file before downloading.');
          const result=await downloadVerifiedAria2({job,root,target,sizeBytes:job.total,sha256:file.hashes.SHA256,transfer:selected,openResponse,signal:downloadSignal,aria2Options,save:saveJob,onTransferComplete:()=>clearTimeout(idleTimer),
            assertDirectory:()=>assertDownloadDirectory(snapshot),onProgress:progress=>{if(progress.receivedBytes>job.completed)resetTimeout(120000);job.completed=progress.receivedBytes;saveJob(job);}});
          temporary=result.temporary;verifiedStat=result.verifiedStat;clearTimeout(idleTimer);
        }else{
        if(job.staging){await recoverDownloadStage(job,{discard:true});job.staging=null;job.resumeAvailable=false;}
        response=await openResponse();
        const declared=Number(response.headers.get('content-length')),checkLength=response.headers.has('content-length')&&!response.headers.get('content-encoding');
        if(checkLength&&(!Number.isSafeInteger(declared)||declared<0||declared>100*1024**3))throw fail(413,'The model download size is invalid or exceeds the limit.');
        if(review&&checkLength&&declared!==review.sizeBytes)throw civitaiReviewError('The download size differs from the reviewed file.','review-stale');
        job.total=review?.sizeBytes||declared||Math.round(file.sizeKB*1024);job.title=file.name;job.destination=target;job.staging={root,path:temporary,rootIdentity:fileIdentity(rootInfo)};saveJob(job);
        downloadSignal.throwIfAborted();await assertDownloadDirectory(snapshot);handle=await fs.open(temporary,'wx',0o600);job.staging.fileIdentity=fileIdentity(await handle.stat({bigint:true}));saveJob(job);await assertDownloadDirectory(snapshot);
        const hash=createHash('sha256');let last=0;reader=response.body.getReader();resetTimeout(120000);
        while(true){downloadSignal.throwIfAborted();const {done,value:chunk}=await transfer(()=>reader.read());downloadSignal.throwIfAborted();if(done)break;resetTimeout(120000);if(job.completed+chunk.byteLength>(review?.sizeBytes||100*1024**3))throw fail(413,'The model exceeds the download limit.');await writeAll(handle,chunk,downloadSignal);hash.update(chunk);job.completed+=chunk.byteLength;if(Date.now()-last>250){saveJob(job);last=Date.now();}}
        clearTimeout(idleTimer);if(checkLength&&job.completed!==declared)throw fail(409,'The model download ended before its declared length was received.');
        if(review&&job.completed!==review.sizeBytes)throw fail(409,'The model download does not match its reviewed size.');
        if(hash.digest('hex').toUpperCase()!==file.hashes.SHA256)throw fail(409,'The downloaded file did not match its SHA256.');
        await handle.sync();verifiedStat=await handle.stat({bigint:true});job.staging.verifiedIdentity=fileIdentity(await handle.stat({bigint:true}));await handle.close();handle=null;
        }
        const currentSource=library.listSources().find(s=>s.id===sourceId);await assertDownloadDirectory(snapshot);
        if(!currentSource||pathKey(currentSource.path)!==pathKey(source.path))throw fail(409,'The destination folder changed during the download.');
        downloadSignal.throwIfAborted();job.stage='publishing';job.verifiedDigest=file.hashes.SHA256;saveJob(job);
        await publishDownload(temporary,target,{identity:verifiedStat,rootIdentity:job.staging.rootIdentity,signal:downloadSignal,assertDirectory:()=>assertDownloadDirectory(snapshot)});job.committed=true;job.result={path:target,versionId,fileId,sha256:file.hashes.SHA256,sourceId};saveJob(job);
        await syncDirectory(root);await recoverDownloadStage(job);job.stage='indexing';saveJob(job);
        try{
          const published=await fs.lstat(target,{bigint:true});
          if(!published.isFile()||published.isSymbolicLink()||['dev','ino','size','mtimeNs'].some(key=>published[key]!==verifiedStat[key]))throw fail(409,'The published model changed after download verification.');
          await library.scanSource(sourceId,{paths:[target]});
          await linkDownloadedModel({sourceId,target,published,version,file,snapshot,signal});
        }catch(error){job.warning=[job.warning,'The model was downloaded and verified, but its library information needs another scan or Civitai sync: '+error.message].filter(Boolean).join('\n');}
        job.stage='complete';
      }finally{
        clearTimeout(idleTimer);downloadSignal.removeEventListener('abort',abortReader);await reader?.cancel().catch(()=>{});if(!reader)await response?.body?.cancel().catch(()=>{});await handle?.close().catch(()=>{});const recovery=await recoverDownloadStage(job);job.resumeAvailable=!!recovery.retained;if(!recovery.retained)job.staging=null;downloadTargets.delete(targetKey);
      }
    },{...(review?{reviewId:review.reviewId,review:{...Object.fromEntries(['modelId','versionId','fileId','filename','sha256','sizeBytes','type','format','precision','size','destinationId'].map(key=>[key,review[key]]))},title:review.filename,total:review.sizeBytes}:{}),...(resumeFrom?.resumeAvailable&&resumeFrom.staging?{staging:structuredClone(resumeFrom.staging),resumeAvailable:true}:{})});
    if(accepted.staging&&resumeFrom){resumeFrom.staging=null;resumeFrom.resumeAvailable=false;saveJob(resumeFrom);}
    return accepted;
  }
  const downloadRoutingFingerprint=()=>createHash('sha256').update(JSON.stringify({routing:routingSettings(),fallbackPath:downloadFallbackPath,modelDefaults:settingsService.downloadModelDefaults(),sources:library.listSources().map(source=>({id:source.id,path:pathKey(source.path)})).sort((a,b)=>a.id.localeCompare(b.id))})).digest('hex');
  const requestForDownloadDestination=input=>{
    civitaiSummaryBody(input,['versionId','fileId','destinationId']);
    if(!civitaiSummaryId(input.versionId)||!civitaiSummaryId(input.fileId)||input.destinationId!==undefined&&!civitaiSummaryString(input.destinationId,200))throw fail(400,'Choose an exact version, file and configured destination.');
    return downloadRequest({versionId:input.versionId,fileId:input.fileId,...(input.destinationId&&input.destinationId!=='automatic'?{sourceId:input.destinationId}:{})});
  };
  const downloadReviews=createCivitaiDownloadReviews({clock:downloadReviewClock,requestForDestination:requestForDownloadDestination,resolveDownload,routingFingerprint:downloadRoutingFingerprint,listSources:()=>library.listSources(),
    loadVersion:async(versionId,{signal})=>{const remote=await client.version(versionId,{signal});signal.throwIfAborted();return storeVersion(remote,{decorateOwned:false});},
    findAccepted:reviewId=>parse(db.prepare(`SELECT data FROM jobs WHERE ${jobJson('kind')}='download' AND ${jobJson('reviewId')}=? ORDER BY rowid DESC LIMIT 1`).get(reviewId)?.data),
    accept:(request,review)=>{
      if([...running.keys()].some(id=>{const previous=parse(db.prepare('SELECT data FROM jobs WHERE id=?').get(id)?.data);return previous?.kind==='download'&&previous.payload?.expectedDestination&&pathKey(previous.payload.expectedDestination)===pathKey(request.expectedDestination);}))throw civitaiReviewError('Another download already targets the reviewed filename.','destination-conflict');
      downloadPlans.set(planKey(request,review.plan),review.directory);return download(request,{review});
    }});
  sourceSync=createCivitaiSourceSync({db,library,syncOne,quickMatch:quickMatchOne,onActivity,manualBusy:()=>jobs().some(j=>j.kind==='sync'&&['queued','running'].includes(j.status)),...sourceSyncOptions});
  function videoCandidates(){
    const registered=new Set((library.listSources?.()||[]).map(source=>source.id)),items=[];
    // Catalog browsing also registers media. Only current model matches grant
    // idle prefetch scope; never download an entire provider catalog/gallery.
    for(const row of db.prepare('SELECT * FROM matches').all()){
      let model;try{model=library.getModel(row.asset_id);}catch(error){if(error.statusCode===404)continue;throw error;}
      if(!model||!registered.has(model.sourceId)||model.availability!=='available'||model.hasPreview||row.revision!==revision(model))continue;
      const match=parse(row.data,{});if(!['matched','unavailable'].includes(match.status)||match.version?.images?.[0]?.type!=='video')continue;
      const cover=adaptImage(match.version.images[0]);if(cover.videoUrl)items.push({id:cover.videoUrl.split('/').at(-1),sourceId:model.sourceId});
    }return items;
  }
  function videoBusy(){return closing||!settings().mediaEnabled||isForegroundBusy()||Boolean(library.isForegroundBusy?.())||
    (library.listSources?.()||[]).some(source=>source.status==='scanning'||source.progress?.status==='running')||
    (galleryProvider()?.listSources?.({},{count:false})||[]).some(source=>source.status==='scanning'||source.progress?.status==='running')||
    running.size>0||sourceSync.list().some(source=>source.civitaiSync.enabled&&source.civitaiSync.status!=='paused'&&(source.civitaiSync.pending>0||['waiting','queued','running'].includes(source.civitaiSync.status)))||
    [...mediaRequests.values()].some(request=>request.network&&[...request.waiters].some(waiter=>!waiter.background));}
  videoPrefetch=createVideoPrefetch({...videoPrefetchOptions,db,listCandidates:videoCandidates,prepare:(id,options)=>ensureMedia(id,{...options,background:true}),isBusy:videoBusy,
    canRun:item=>sourceSync.list().some(source=>source.id===item.sourceId&&source.status==='ready'&&!source.userPaused&&!source.paused&&source.civitaiSync.status!=='paused'),
  });
  const unsubscribeVideo=library.subscribe?.(event=>{
    if(event?.type==='model-record-removed'&&event.modelId){
      // Retire only this local association. Provider catalog records and media
      // caches may still be shared by other models, images, and saved prompts.
      for(const controller of modelSyncs.get(event.modelId)||[])controller.abort(fail(404,'The model record was removed.'));
      db.prepare('DELETE FROM matches WHERE asset_id=?').run(event.modelId);
    }
    if(event?.priority==='background'&&['hash-started','hash-finished'].includes(event.type))return;
    if(['foreground-requested','scan-started','hash-started'].includes(event?.type))videoPrefetch.wake({changed:false,busy:true});
    if(['source-added','source-removed','model-record-removed','scan-finished','hash-finished','file-action','auto-sync-changed'].includes(event?.type))videoPrefetch.wake({busy:true});
  });
  filenameLookup=createCivitaiFilenameLookup({...filenameLookupOptions,db,client,getVersions:resourceVersions,storeVersion,onChange:(reference,result)=>notifyRelations({type:'filename-lookup',reference,result}),isBusy:()=>closing||isForegroundBusy()||Boolean(library.isForegroundBusy?.())||running.size>0});
  const catalog=createCivitaiCatalog({client,contentRatings,checkContentRatings,cacheResult,storeVersion,getCachedVersion,adaptVersion,withOwnedFiles,settings});
  function getJob({jobId}){
    if(typeof jobId!=='string'||!jobId||jobId.length>200)throw fail(400,'Choose a Civitai task.');
    const job=parse(db.prepare('SELECT data FROM jobs WHERE id=?').get(jobId)?.data);
    if(!job)throw fail(404,'The task was not found.');return job;
  }
  function getDownloadJob(input){const job=getJob(input);if(job.kind!=='download')throw fail(404,'The download task was not found.');return job;}
  function downloadJobPage({offset=0,limit=30,status,reviewId}){
    const clauses=[`${jobJson('kind')}='download'`],args=[];
    if(status){clauses.push(`${jobJson('status')}=?`);args.push(status);}if(reviewId){clauses.push(`${jobJson('reviewId')}=?`);args.push(reviewId);}
    const where=clauses.join(' AND '),total=db.prepare('SELECT count(*) AS total FROM jobs WHERE '+where).get(...args).total;
    return {items:db.prepare('SELECT data FROM jobs WHERE '+where+' ORDER BY rowid DESC LIMIT ? OFFSET ?').all(...args,limit,offset).map(row=>parse(row.data)),total,offset,limit,hasMore:offset+limit<total};
  }
  const operations=Object.freeze({
    ...settingsService.operations,
    search:operation(catalog.search),resolve:operation(catalog.resolve),getVersion:operation(catalog.getVersion),
    planDownload:operation(downloadPlan),startDownload:operation(download),
    getDownloadDestinations:operation(({offset=0,limit=30})=>{
      const items=[{id:'automatic',kind:'routing',label:'Configured download routing'},...library.listSources().map((source,index)=>({id:source.id.slice(0,200),kind:'source',label:'Registered model folder '+(index+1),status:typeof source.status==='string'?source.status.slice(0,40):''}))];
      return {items:items.slice(offset,offset+limit),total:items.length,offset,limit,hasMore:offset+limit<items.length};
    }),
    reviewDownload:operation(downloadReviews.review),
    readDownloadReview:operation(downloadReviews.read),
    startReviewedDownload:operation((input,options)=>{civitaiSummaryBody(input,['reviewId']);if(!civitaiSummaryUuid(input.reviewId))throw fail(400,'Use a valid Civitai review ID.');return downloadReviews.start(input,options);}),
    listDownloadJobs:operation(downloadJobPage),getDownloadJob:operation(getDownloadJob),
    cancelDownloadJob:operation(input=>{const job=getDownloadJob(input);running.get(job.id)?.controller.abort();return job;}),
    listJobs:operation(()=>({items:jobs()})),getJob:operation(getJob),
    cancelJob:operation(input=>{const job=getJob(input);running.get(job.id)?.controller.abort();return job;}),
    retryJob:operation(input=>{
      const job=getJob(input);if(running.has(job.id))throw fail(409,'This task is still running.');
      if(job.kind==='sync')return syncModels(job.payload.ids);
      if(job.kind==='download')return download(job.payload,{resumeFrom:job});
      throw fail(409,'This task cannot be retried.');
    }),
    ...Object.fromEntries(Object.entries(sourceSync.operations).map(([name,run])=>[name,(input,options)=>{
      if(closing)return Promise.reject(fail(503,'The Civitai service is stopping.'));
      // Source actions own admission/cancellation so an accepted local setting
      // change finishes even if its HTTP caller disconnects.
      const call=run(input,options);activeCalls.add(call);void call.finally(()=>activeCalls.delete(call)).catch(()=>{});return call;
    }])),
  });
  const catalogHttp=createCivitaiCatalogHttpHandler(operations);
  const sourceSyncHttp=createSourceSyncHttpHandler(operations);
  const settingsHttp=createCivitaiSettingsHttpHandler(operations);
  function handle(request){
    if(!/^\/api\/civitai(?:\/|$)/.test(request.path))return Promise.resolve(null);
    let body,query;
    try{body=structuredClone(request.body??{});query=new URLSearchParams(request.query);}
    catch{return Promise.reject(fail(400,'Provide a Civitai request.'));}
    // Settings owns local-write admission, so the outer request cancellation
    // cannot turn a successfully committed save into a cancelled operation.
    if(isCivitaiSettingsPath(request.path))return settingsHttp({...request,body,query});
    return admittedCall(signal=>handleRequest({...request,body,query,signal}),request.signal);
  }
  function close(){
    if(closePromise)return closePromise;
    closing=true;lifecycleController.abort();settingsService.stop();relationListeners.clear();unsubscribeVideo?.();
    for(const run of running.values())run.controller.abort();
    for(const request of mediaRequests.values())request.controller.abort();
    closePromise=(async()=>{
      // Stop background producers and drain admitted callers before releasing
      // their shared database, including requests cancelled during fetch/body.
      await Promise.allSettled([...activeCalls,filenameLookup.close(),videoPrefetch.close(),sourceSync.close(),settingsService.close(),mediaThumbnails.close()]);
      await Promise.allSettled([...running.values()].map(run=>run.promise));
      await Promise.allSettled([...mediaRequests.values()].map(request=>request.promise));
      db.close();
    })();return closePromise;
  }
  return {operations,savedMedia:()=>savedCivitaiMedia({db,dataDir}),mediaUse:async()=>new Map(db.prepare('SELECT path,used_at FROM media WHERE path IS NOT NULL AND used_at IS NOT NULL').all().map(row=>[row.path,Number(row.used_at)])),activityJobs:()=>db.prepare('SELECT data FROM jobs').all().map(r=>parse(r.data,{})),handle,decorate,decorateSummaries,decorateRoleSummaries,decorateSource:sourceSync.decorateSource,sourceSync,videoPrefetch,filenameLookup,requestFilenameLookup:(reference,options)=>filenameLookup.request(reference,options),answerFilenameMatch:(reference,choice,modelId)=>modelId?filenameLookup.chooseLocal(reference,modelId,choice):filenameLookup.choose(reference,choice),localFilenameAnswer:(reference,modelId)=>filenameLookup.localAnswer(reference,modelId),localFilenameAnswersFor:reference=>filenameLookup.localAnswersFor(reference),waitForSourceSync:sourceSync.waitForIdle,relationCatalog,createResourceResolver,subscribeRelations,resolveResources,syncModels,jobs,settings,preferredVisitDomain,contentRatings,setSettingsEffects,closeSettings:settingsService.close,client,mediaURL,storeVersion,getCachedVersion,cachedExamples:createCachedExampleReader({db,settings,contentRatings}),record,saveRecord,tokenProvider:token,close};
}
