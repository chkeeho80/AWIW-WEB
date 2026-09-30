import { DatabaseSync } from 'node:sqlite';
import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { randomUUID, randomBytes, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createCivitaiClient, parseIdentity, hashIdentity, allowedMedia, readBounded, fail, plainText } from './civitai-client.mjs';
import { writeAll, fileIdentity, recoverDownloadStage, syncDirectory } from './civitai-download.mjs';
import { modelHashes, referenceHashes, hashMatch, matchedHash, strongHash, nameMatch, uniqueFilenameMatch, kindMatch, sameFormat } from './resource-evidence.mjs';
import { createCivitaiSourceSync,sourceAssetRevision } from './civitai-source-sync.mjs';
import { previewVariants, verifyMedia, IMAGE_RESPONSE_BYTES, VIDEO_RESPONSE_BYTES } from './civitai-media.mjs';
import { createVideoPrefetch } from './video-prefetch.mjs';
import { createCivitaiFilenameLookup } from './civitai-filename-lookup.mjs';
import { canLinkGalleryReference } from './gallery-model-links.mjs';
import { requiresExpandedCatalog, normalizeContentRatingLevels, normalizeMediaRating, requireContentRatings, filterVersionForBrowsing, mediaAllowed } from './civitai-content-ratings.mjs';
import { validateDownloadRouting, validateDownloadPath, routeDownload, pathKey, inspectDownloadDirectory, assertDownloadDirectory, createDownloadDirectory, downloadRegistrationRoot } from './download-routing.mjs';

const now=()=>new Date().toISOString();
const parse=(s,f=null)=>{try{return JSON.parse(s);}catch{return f;}};
const revision=m=>[m.id,m.path,m.sizeBytes,m.modifiedAt,m.hash].join('|');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export async function createCivitaiService({dataDir,library,fetchImpl=fetch,baseUrl='https://civitai.com',galleryProvider=()=>null,sourceSyncOptions={},videoPrefetchOptions={},filenameLookupOptions={},isForegroundBusy=()=>false,onActivity=()=>{}}={}) {
  const activityObserver=onActivity;onActivity=event=>{try{activityObserver(event);}catch{ /* Logging cannot block the operation. */ }};
  await fs.mkdir(dataDir,{recursive:true});
  const cacheDir=path.join(dataDir,'civitai-media');await fs.mkdir(cacheDir,{recursive:true});
  const cacheAnchor=await fs.lstat(cacheDir,{bigint:true}),cacheRoot=await fs.realpath(cacheDir);
  if(cacheAnchor.isSymbolicLink()||!cacheAnchor.isDirectory())throw fail(409,'The preview cache must be a real directory.');
  async function checkCache(){const current=await fs.lstat(cacheDir,{bigint:true});if(current.isSymbolicLink()||!current.isDirectory()||current.dev!==cacheAnchor.dev||current.ino!==cacheAnchor.ino||await fs.realpath(cacheDir)!==cacheRoot)throw fail(409,'The preview cache directory changed. Restart after restoring it.');}
  async function openCached(id){await checkCache();const file=path.join(cacheDir,id),before=await fs.lstat(file,{bigint:true});if(before.isSymbolicLink()||!before.isFile())throw fail(409,'The cached preview is not a regular file.');const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));try{const opened=await handle.stat({bigint:true});await checkCache();if(opened.dev!==before.dev||opened.ino!==before.ino||opened.size!==before.size||opened.mtimeNs!==before.mtimeNs)throw fail(409,'The cached preview changed.');return handle;}catch(e){await handle.close();throw e;}}
  const db=new DatabaseSync(path.join(dataDir,'civitai.sqlite3'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS versions(id INTEGER PRIMARY KEY,data TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS matches(asset_id TEXT PRIMARY KEY,revision TEXT NOT NULL,data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY,url TEXT NOT NULL,mime TEXT,path TEXT);
    CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,kind TEXT NOT NULL,data TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,data TEXT NOT NULL);
  `);
  const mediaColumns=new Set(db.prepare('PRAGMA table_info(media)').all().map(column=>column.name));
  if(!mediaColumns.has('expected_type'))db.exec("ALTER TABLE media ADD COLUMN expected_type TEXT NOT NULL DEFAULT 'image'");
  if(!mediaColumns.has('fallback_url'))db.exec('ALTER TABLE media ADD COLUMN fallback_url TEXT');
  library.attachCivitaiMetadata?.();
  const running=new Map(),mediaRequests=new Map(),registeredMedia=new Map(),modelSyncs=new Map(),resourceVersionCache=new Map();let closing=false,secret='',sourceSync=null,videoPrefetch=null,filenameLookup=null,syncTail=Promise.resolve(),resourceDataVersion=null;
  const currentModel=id=>{try{return library.getModel(id);}catch(error){if(error.statusCode===404)return null;throw error;}};
  const relationListeners=new Set();
  const notifyRelations=event=>{for(const listener of relationListeners){try{listener(event);}catch{}}};
  const subscribeRelations=listener=>{relationListeners.add(listener);return()=>relationListeners.delete(listener);};
  const keyFile=path.join(dataDir,'.credentials-key');
  let encryptionKey;
  try{encryptionKey=await fs.readFile(keyFile);}catch(error){if(error.code!=='ENOENT')throw error;encryptionKey=randomBytes(32);await fs.writeFile(keyFile,encryptionKey,{flag:'wx',mode:0o600});}
  if(encryptionKey.length!==32)throw fail(500,'The local credential store key is invalid.');
  const storedKey=db.prepare("SELECT value FROM settings WHERE key='apiKey'").get();
  if(storedKey){try{const value=parse(storedKey.value);const decipher=createDecipheriv('aes-256-gcm',encryptionKey,Buffer.from(value.iv,'base64'));decipher.setAuthTag(Buffer.from(value.tag,'base64'));secret=Buffer.concat([decipher.update(Buffer.from(value.data,'base64')),decipher.final()]).toString();}catch{throw fail(500,'The saved Civitai credential could not be read.');}}
  const token=()=>process.env.CIVITAI_API_KEY||secret;
  const client=createCivitaiClient({fetchImpl,baseUrl,tokenProvider:token});
  const setSetting=(key,value)=>db.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,JSON.stringify(value));
  const readSetting=(key,fallback)=>parse(db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value,fallback);
  let browsingPreferences={configured:false,levels:[],mask:0,revision:0};
  const savedContentRatings=readSetting('contentRatings',null);
  if(savedContentRatings?.configured===true){
    try{const selected=normalizeContentRatingLevels(savedContentRatings.levels);if(Number.isSafeInteger(savedContentRatings.revision)&&savedContentRatings.revision>0)browsingPreferences={configured:true,...selected,revision:savedContentRatings.revision};}catch{/* Invalid saved choices require an explicit selection again. */}
  }
  function contentRatings(){return structuredClone(browsingPreferences);}
  function saveContentRatings(body){
    if(!body||typeof body!=='object'||Array.isArray(body))throw fail(400,'Content ratings must be an object.');
    const selected=normalizeContentRatingLevels(body.levels);
    if(browsingPreferences.configured&&browsingPreferences.mask===selected.mask)return contentRatings();
    const next={configured:true,...selected,revision:browsingPreferences.revision+1};setSetting('contentRatings',next);browsingPreferences=next;return contentRatings();
  }
  function checkContentRatings(prefs){if(prefs.revision!==browsingPreferences.revision||prefs.mask!==browsingPreferences.mask)throw fail(409,'Civitai content ratings changed. Refresh this view.');}
  function browsingResult(result,prefs){
    checkContentRatings(prefs);
    const project=version=>filterVersionForBrowsing(version,prefs);
    return {...result,...(result.versions?{versions:result.versions.map(project)}:{}),...(result.items?{items:result.items.map(item=>{const versions=item.versions.map(project);return {...item,versions,previewStatus:versions.some(v=>v.previewStatus==='available')?'available':versions.some(v=>v.previewStatus==='unrated')?'unrated':versions.some(v=>v.previewStatus==='filtered')?'filtered':'unavailable'};})}:{}),contentRatingsRevision:prefs.revision};
  }
  const downloadFallbackPath=path.resolve(dataDir,'downloads');
  const persistedRouting=db.prepare("SELECT value FROM settings WHERE key='downloadRouting'").get();
  let savedRouting=null;
  try{if(persistedRouting)savedRouting=validateDownloadRouting(parse(persistedRouting.value));}catch(error){db.close();throw error;}
  function routingSettings(){
    if(savedRouting)return structuredClone(savedRouting);
    const legacy=(library.listSources?.()||[]).find(source=>source.id===readSetting('downloadSourceId',''));
    return validateDownloadRouting({defaultPath:legacy?.path||'',kinds:{},categories:{}});
  }
  function settings(){const downloadRouting=routingSettings();return {configured:!!token(),source:process.env.CIVITAI_API_KEY?'environment':secret?'local':'none',lastCheck:readSetting('lastCheck',null),downloadSourceId:readSetting('downloadSourceId',''),mediaEnabled:readSetting('mediaEnabled',true),showDownloadLocationNotice:readSetting('showDownloadLocationNotice',true)!==false,downloadRouting,downloadDefaultPath:downloadRouting.defaultPath||downloadFallbackPath,downloadFallbackPath};}
  async function saveSettings(body){
    if(!body||typeof body!=='object'||Array.isArray(body))throw fail(400,'Settings must be an object.');
    if(body.apiKey!==undefined&&(typeof body.apiKey!=='string'||body.apiKey.length>4096||/[\r\n]/.test(body.apiKey)))throw fail(400,'The API key is invalid.');
    if(body.downloadSourceId!==undefined&&(typeof body.downloadSourceId!=='string'||body.downloadSourceId.length>200))throw fail(400,'The destination folder identifier is invalid.');
    if(body.mediaEnabled!==undefined&&typeof body.mediaEnabled!=='boolean')throw fail(400,'Online previews must be enabled or disabled.');
    if(body.showDownloadLocationNotice!==undefined&&typeof body.showDownloadLocationNotice!=='boolean')throw fail(400,'The download location notice must be enabled or disabled.');
    const routing=body.downloadRouting===undefined?null:validateDownloadRouting(body.downloadRouting);
    if(routing)for(const folder of new Set([routing.defaultPath||downloadFallbackPath,...Object.values(routing.kinds),...Object.values(routing.categories)]))await inspectDownloadDirectory(folder);
    const nextSecret=body.apiKey===undefined?secret:body.apiKey.trim();
    db.exec('BEGIN');
    try{
      if(body.apiKey!==undefined){if(nextSecret){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',encryptionKey,iv),data=Buffer.concat([cipher.update(nextSecret),cipher.final()]);setSetting('apiKey',{iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')});}else db.prepare("DELETE FROM settings WHERE key='apiKey'").run();setSetting('lastCheck',null);}
      if(body.downloadSourceId!==undefined)setSetting('downloadSourceId',body.downloadSourceId);
      if(body.mediaEnabled!==undefined)setSetting('mediaEnabled',body.mediaEnabled);
      if(body.showDownloadLocationNotice!==undefined)setSetting('showDownloadLocationNotice',body.showDownloadLocationNotice);
      if(routing)setSetting('downloadRouting',routing);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    secret=nextSecret;if(routing)savedRouting=routing;return settings();
  }
  function mediaURL(url,{type='image',fallback=null}={}){const safe=allowedMedia(url);if(!safe)return null;const expected=type==='video'?'video':'image',id=client.mediaId(expected==='video'?'video:'+safe:safe),alternate=allowedMedia(fallback);if(!registeredMedia.has(id)||(alternate&&registeredMedia.get(id)!==alternate)){db.prepare('INSERT INTO media(id,url,expected_type,fallback_url) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET fallback_url=COALESCE(excluded.fallback_url,media.fallback_url)').run(id,safe,expected,alternate);registeredMedia.set(id,alternate);}return '/api/civitai/media/'+id;}
  function adaptImage(image){const type=image.type==='video'?'video':'image',variants=previewVariants(image.url,type),posterUrl=mediaURL(variants.poster,{fallback:variants.fallback});return {...image,type,previewUrl:posterUrl,posterUrl,...(type==='video'?{videoUrl:mediaURL(variants.video,{type:'video'})}:{})};}
  function adaptVersion(version){return version?{...version,images:(version.images||[]).map(adaptImage)}:version;}
  function adaptMatch(match){return match?.version?{...match,version:adaptVersion(match.version)}:match;}
  function versionCover(version){const first=version?.images?.[0];return first?{type:first.type,posterUrl:first.posterUrl||first.previewUrl||null,...(first.type==='video'?{videoUrl:first.videoUrl||null}:{}),width:first.width||0,height:first.height||0}:null;}
  function withOwnedFiles(version,models=allModels()){
    return {...version,files:version.files.map(file=>{
      const hash=file.hashes?.SHA256?.toUpperCase();
      const owned=hash?models.filter(model=>model.availability==='available'&&modelHashes(model).SHA256===hash):[];
      return {...file,ownedIds:owned.map(model=>model.id),ownedCopies:owned.map(model=>({id:model.id,path:model.path}))};
    })};
  }
  function storeVersion(v){const value=adaptVersion({...v,checkedAt:now()});db.prepare('INSERT INTO versions VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at').run(v.id,JSON.stringify(value),value.checkedAt);resourceVersionCache.delete(v.id);filenameLookup?.invalidateCatalog();notifyRelations();return withOwnedFiles(value);}
  function getCachedVersion(id){return parse(db.prepare('SELECT data FROM versions WHERE id=?').get(id)?.data);}
  function cacheResult(result){if(result.versions)result.versions=result.versions.map(storeVersion);if(result.items)result.items=result.items.map(item=>({...item,versions:item.versions.map(storeVersion)}));return result;}
  function getMatch(id){return adaptMatch(parse(db.prepare('SELECT data FROM matches WHERE asset_id=?').get(id)?.data));}
  function writeMatch(id,rev,data){const item=currentModel(id);if(!item)throw fail(404,'The model no longer exists.');if(item.availability!=='available'||revision(item)!==rev)throw fail(409,'The local file changed during synchronization.');db.prepare('INSERT INTO matches VALUES(?,?,?) ON CONFLICT(asset_id) DO UPDATE SET revision=excluded.revision,data=excluded.data').run(id,rev,JSON.stringify(data));notifyRelations();videoPrefetch?.wake();return data;}
  function decorate(item){if(!item)return item;const row=db.prepare('SELECT * FROM matches WHERE asset_id=?').get(item.id);if(!row)return {...item,civitai:{status:'not-checked'}};const match=adaptMatch(parse(row.data,{}));if(row.revision!==revision(item)||item.availability!=='available')return {...item,civitai:{...match,status:'stale'}};const v=match.version,remoteMedia=settings().mediaEnabled?versionCover(v):null;return {...item,civitai:match,...(v&&['matched','unavailable'].includes(match.status)?{displayName:v.modelName||item.name,metadataSummary:{...item.metadataSummary,title:v.modelName,version:v.name,creator:v.creator,description:v.description,baseModel:v.baseModel,triggerWords:v.triggerWords,tags:v.tags,source:'civitai'},triggerWords:v.triggerWords}:{}),remoteMedia,remotePreview:remoteMedia?.posterUrl||null};}
  function saveJob(job){db.prepare('INSERT INTO jobs VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(job.id,JSON.stringify(job));onActivity({kind:'civitai',data:job});return job;}
  for(const row of db.prepare('SELECT * FROM jobs').all()){const job=parse(row.data,{});if(['queued','running'].includes(job.status)){const recovery=job.kind==='download'?await recoverDownloadStage(job):null;if(recovery?.recovered){job.committed=true;job.status='complete';job.result={path:job.destination,versionId:job.payload.versionId,fileId:job.payload.fileId,sha256:job.verifiedDigest};job.warning='The verified file was recovered after restart. Scan its destination folder to refresh the library.';job.error='';}else{job.status='interrupted';job.error='The local server stopped. Retry this job to continue.';}saveJob(job);}}
  function jobs(){return db.prepare('SELECT data FROM jobs ORDER BY rowid DESC LIMIT 100').all().map(row=>parse(row.data));}
  function startJob(kind,title,payload,run){if(closing)throw fail(503,'The service is stopping.');const id='job_'+randomUUID(),controller=new AbortController(),job={id,kind,title,payload,status:'queued',completed:0,total:0,createdAt:now(),updatedAt:now(),error:'',results:[]};saveJob(job);
    videoPrefetch?.wake({changed:false,busy:true});
    const promise=Promise.resolve().then(async()=>{job.status='running';saveJob(job);try{await run(job,controller.signal);job.status=job.committed?'complete':controller.signal.aborted?'cancelled':'complete';}catch(error){job.status=job.committed?'complete':controller.signal.aborted?'cancelled':'failed';if(job.committed)job.warning=error.message;else job.error=error.message;}finally{job.updatedAt=now();saveJob(job);running.delete(id);sourceSync?.wake();}});running.set(id,{controller,promise});return job;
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
    if(!force&&previous&&['matched','unavailable','no-match'].includes(previous.status)&&!['running','error'].includes(previous.refreshStatus)){match=previous;cached=true;}
    else{
      writeMatch(id,rev,{...(previous||{}),status:previous?.version?'matched':'checking',refreshStatus:'running',attemptedAt:now()});onPhase?.('metadata');
      try{const resolved=await client.resolve(hashIdentity('SHA256',item.hash),{signal});signal.throwIfAborted();const result=cacheResult(resolved),v=result.versions[0],file=v.files.find(f=>f.id===result.fileId);if(!file||file.hashes.SHA256!==item.hash.toUpperCase())throw fail(409,'The remote file could not be verified.');if(revision(currentModel(id)||{})!==rev||sourceAssetRevision(currentModel(id)||{})!==identity)throw fail(409,'The local file changed during synchronization.');match=writeMatch(id,rev,{status:'matched',refreshStatus:'complete',version:v,fileId:file.id,algorithm:'SHA256',digest:item.hash.toUpperCase(),fileRevision:identity,checkedAt:now(),error:''});}
      catch(error){
        const current=currentModel(id),noMatch=error.statusCode===404;
        if(current?.availability==='available'&&revision(current)===rev)match=writeMatch(id,rev,{...(previous||{}),status:noMatch?(previous?.version?'unavailable':'no-match'):previous?.version?'matched':'error',refreshStatus:noMatch?'complete':'error',fileRevision:identity,attemptedAt:now(),reasonCode:error.reasonCode||(noMatch?'not-found':''),reason:noMatch?error.message:'',error:noMatch?'':error.message});
        if(signal.aborted||current?.availability!=='available'||revision(current||{})!==rev||!noMatch)throw error;
      }
    }
    let previewError='',previewErrorCode=0,previewRetryAfterMs=0;if(prefetch&&settings().mediaEnabled){const preview=versionCover(match.version)?.posterUrl;if(preview){onPhase?.('thumbnail');try{const file=await media(preview.split('/').at(-1),{signal});await file.handle.close();}catch(error){if(signal.aborted)throw error;previewError=error.message;previewErrorCode=error.statusCode||0;previewRetryAfterMs=error.retryAfterMs||0;}}}
    return{...match,status:match.status==='unavailable'?'matched':match.status,cached,...(previewError?{previewError,previewErrorCode,previewRetryAfterMs}:{})};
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
        const {id,modelId,modelName,name,air,type,baseModel,creator,triggerWords,files,images}=version;
        cached={updatedAt:row.updated_at,value:{id,modelId,modelName,name,air,type,baseModel,creator,triggerWords,
          files:(files||[]).map(({id,name,type,format,hashes})=>({id,name,type,format,hashes})),
          images:(images||[]).filter(image=>image.type==='image').slice(0,1).map(image=>({type:image.type,url:image.url,contentRating:normalizeMediaRating(image)})),checkedAt:row.updated_at}};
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
    return {models,versions:resourceVersions().map(({id,modelId,type,files})=>({id,modelId,type,files}))};
  }
  async function resolveResources(references,{remote=false,context=null}={}){
    if(!Array.isArray(references)||references.length>200||references.some(r=>!r||typeof r!=='object'))throw fail(400,'Invalid model references.');
    if(!references.length)return [];
    const models=context?.models||allModels().filter(m=>m.availability==='available').map(m=>({...m,values:modelHashes(m)}));
    const versions=context?.versions||resourceVersions(),output=[],providers=context?.providers||new Map(),mediaEnabled=readSetting('mediaEnabled',true);
    function providerMatch(model){
      if(!providers.has(model.id)){
        const row=db.prepare('SELECT revision,data FROM matches WHERE asset_id=?').get(model.id);
        providers.set(model.id,row?.revision===revision(model)?parse(row.data,{}):{});
      }
      return providers.get(model.id);
    }
    for(const ref of references){
      const localModels=models.filter(m=>kindMatch(ref,m)),hashes=referenceHashes(ref,localModels);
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
      const fileFits=file=>(!wanted||wanted===file.id)&&(!explicit?.format||sameFormat(file.format,explicit.format))&&(!hasHash||hashMatch(hashes,file.hashes));
      let possible=versions.filter(v=>versionFits(v)&&(explicit?.versionId||hash&&v.files.some(f=>hashMatch(hashes,f.hashes))));
      if(identity&&remote&&!error){try{const result=cacheResult(await client.resolve(identity));possible=(result.versions||[]).filter(versionFits);}catch(e){error=e.message;}}
      if(!invalidIdentity&&possible.length===1){const v=possible[0],files=v.files.filter(fileFits);
        if((!hasHash&&!wanted&&!explicit?.format)||files.length===1){const file=files.length===1?files[0]:null,image=mediaEnabled?v.images.find(image=>image.type==='image'):null;found={modelId:v.modelId,versionId:v.id,fileId:file?.id||null,name:v.modelName,version:v.name,air:v.air,type:v.type,baseModel:v.baseModel,creator:v.creator,triggerWords:[...(v.triggerWords||[])],previewUrl:image?adaptImage(image).previewUrl||null:null,contentRating:normalizeMediaRating(image),checkedAt:v.checkedAt||null,confidence:file&&strongHash(matchedHash(hashes,file.hashes))?'exact':'resource'};}
      }
      const candidates=invalidIdentity?[]:localModels.flatMap(model=>{
        // Cheap evidence checks exclude unrelated models before reading their
        // provider documents. AIR-only references still validate provider IDs.
        if(hasHash&&!hashMatch(hashes,model.values))return [];
        if(!hasHash&&!explicit?.versionId&&!nameMatch(ref.name,model))return [];
        const match=providerMatch(model);
        const provider=match.version&&['matched','unavailable'].includes(match.status)&&model.values[match.algorithm]===match.digest?match:null;
        const file=provider?.version.files.find(file=>file.id===provider.fileId);
        // An AIR can link a known local resource without claiming identical bytes.
        // Stale provider records and contradictory IDs/formats cannot make a link.
        if(provider&&(!versionFits(provider.version)||(wanted&&wanted!==provider.fileId)||(explicit?.format&&!sameFormat(file?.format,explicit.format))))return [];
        const resource=!!provider&&!!explicit?.versionId&&!!file&&fileFits(file);
        const evidence=matchedHash(hashes,model.values);
        if(hasHash?!hashMatch(hashes,model.values):!resource&&!nameMatch(ref.name,model))return [];
        // A short image hash is not byte-exact evidence. It can still identify an
        // owned Civitai resource when the one resolved file has independently
        // been verified against this current local file's complete SHA256.
        const resolvedFile=found?.fileId&&possible.length===1?possible[0].files.find(value=>value.id===found.fileId):null;
        const providerOwned=!!evidence&&!strongHash(evidence)&&!!provider&&provider.algorithm==='SHA256'
          &&provider.version.id===found?.versionId&&provider.version.modelId===found?.modelId&&provider.fileId===found?.fileId
          &&!!model.values.SHA256&&file?.hashes?.SHA256===model.values.SHA256&&resolvedFile?.hashes?.SHA256===model.values.SHA256;
        const filenameOwned=uniqueNamedModel===model.id;
        const confidence=evidence&&strongHash(evidence)?'exact':resource&&!hasHash||providerOwned||filenameOwned?'resource':'candidate';
        const basis=providerOwned?evidence.algorithm+' + Civitai SHA256':evidence?.algorithm||(resource?'Civitai version/file':'filename');
        return [{id:model.id,name:model.name,confidence,basis,provider:provider?{modelId:provider.version.modelId,versionId:provider.version.id,fileId:provider.fileId}:undefined}];
      });
      // Name-based provider discovery is opt-in through the Gallery's visible
      // detail request. Opening cached metadata or preparing 40k relations only
      // inspects shared cache; neither path silently starts remote searches.
      let filenameState=null;
      if(!error&&!found&&canLinkGalleryReference(ref)&&!candidates.some(candidate=>['exact','resource'].includes(candidate.confidence))){
        filenameState=filenameLookup?.inspect(ref)||null;
        if(filenameState?.status==='matched'){
          const v=versions.find(version=>version.id===filenameState.versionId)||getCachedVersion(filenameState.versionId),file=v?.files.find(file=>file.id===filenameState.fileId);
          if(v&&file){
            const image=mediaEnabled?v.images.find(image=>image.type==='image'):null;
            found={modelId:v.modelId,versionId:v.id,fileId:file.id,name:v.modelName,version:v.name,air:v.air,type:v.type,baseModel:v.baseModel,creator:v.creator,triggerWords:[...(v.triggerWords||[])],previewUrl:image?adaptImage(image).previewUrl||null:null,contentRating:normalizeMediaRating(image),checkedAt:v.checkedAt||null,confidence:'resource',basis:'filename'};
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
      output.push({reference:ref,candidates,remote:found,status:error?'error':found||candidates.some(c=>['exact','resource'].includes(c.confidence))?'matched':candidates.length?'candidate':'unresolved',...(filenameState?{filenameLookup:filenameState}:{}),...(error?{error}:{})});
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
  async function media(id,{signal}={}){const mime=await ensureMedia(id,{signal});signal?.throwIfAborted();if(!settings().mediaEnabled)throw fail(403,'Online previews are disabled.');return {handle:await openCached(id),mime,cacheKey:id};}
  async function cachedMime(id,row){const file=await openCached(id);try{const stat=await file.stat(),limit=row.expected_type==='video'?VIDEO_RESPONSE_BYTES:IMAGE_RESPONSE_BYTES;if(!stat.size||stat.size>limit)throw fail(502,'The cached preview exceeds the byte limit.');const bytes=Buffer.alloc(Math.min(stat.size,4096));await file.read(bytes,0,bytes.length,0);return verifyMedia(bytes,row.expected_type,row.mime||'');}finally{await file.close();}}
  async function fetchPreview(initial,expected,{signal}={}){
    let url=initial,response;
    try{for(let n=0;n<5;n++){signal?.throwIfAborted();if(!allowedMedia(url))throw fail(502,'The preview redirected outside the supported image hosts.');response=await fetchImpl(url,{redirect:'manual',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000),headers:{Accept:expected==='video'?'video/mp4, video/webm':'image/*'}});if([301,302,303,307,308].includes(response.status)){url=new URL(response.headers.get('location'),url).href;await response.body?.cancel();continue;}break;}}catch(error){if(signal?.aborted)throw error;if(error.statusCode)throw error;throw fail(503,'The Civitai preview could not be reached.');}
    if(response?.status!==200){const header=response?.headers.get('retry-after'),retry=header?(Number.isFinite(Number(header))?Number(header)*1000:Date.parse(header)-Date.now()):0;await response?.body?.cancel();throw Object.assign(fail(response?.status===429?429:502,response?.status===429?'Civitai is rate limiting previews. Retry later.':'The preview could not be downloaded.'),{retryAfterMs:Number.isFinite(retry)?Math.max(0,Math.min(retry,24*60*60*1000)):0});}
    const declared=response.headers.get('content-type')||'',contentType=declared.split(';')[0].trim().toLowerCase();
    if((expected==='video'&&!['video/mp4','video/webm'].includes(contentType))||(expected==='image'&&contentType&&!['image/jpeg','image/png','image/webp','image/gif','image/avif'].includes(contentType))){await response.body?.cancel();throw fail(502,`The provider did not return a supported ${expected} with a matching media type.`);}
    let bytes;try{bytes=await readBounded(response,expected==='video'?VIDEO_RESPONSE_BYTES:IMAGE_RESPONSE_BYTES);}catch(error){if(signal?.aborted||error.statusCode)throw error;throw fail(503,'The Civitai preview download was interrupted.');}
    const mime=verifyMedia(bytes,expected,declared);return {bytes,mime};
  }
  async function cacheMedia(id,{signal}={}){
    signal?.throwIfAborted();await checkCache();const row=db.prepare('SELECT * FROM media WHERE id=?').get(id);if(!row)throw fail(404,'The preview is not registered.');if(!settings().mediaEnabled)throw fail(403,'Online previews are disabled.');
    if(row.path){try{return await cachedMime(id,row);}catch(error){if(error.code!=='ENOENT')throw error;}}
    const request=mediaRequests.get(id);if(request)request.network=true;
    let result;try{result=await fetchPreview(row.url,row.expected_type,{signal});}catch(error){if(signal?.aborted||!row.fallback_url||row.expected_type!=='image'||error.statusCode!==502)throw error;result=await fetchPreview(row.fallback_url,'image',{signal});}
    const {bytes,mime}=result,temporary=path.join(cacheDir,id+'.'+randomUUID()+'.tmp');
    try{signal?.throwIfAborted();if(!settings().mediaEnabled)throw fail(403,'Online previews are disabled.');await checkCache();await fs.writeFile(temporary,bytes,{flag:'wx'});signal?.throwIfAborted();await checkCache();await fs.rename(temporary,path.join(cacheDir,id));db.prepare('UPDATE media SET path=?,mime=? WHERE id=?').run(id,mime,id);return mime;}finally{await fs.rm(temporary,{force:true});}
  }
  const record=(id,kind)=>{const row=db.prepare('SELECT * FROM records WHERE id=? AND kind=?').get(id,kind);if(!row)throw fail(404,'The saved item was not found.');return parse(row.data);};
  function saveRecord(kind,value){if(!['curate','draft'].includes(kind)||!value||typeof value!=='object'||Array.isArray(value))throw fail(400,'Invalid saved item.');if(JSON.stringify(value).length>4*1024*1024)throw fail(413,'This saved item is too large.');const id=value.id||kind+'_'+randomUUID();if(!new RegExp('^'+kind+'_[a-f0-9-]{36}$').test(id))throw fail(400,'The saved item ID is invalid.');const item={...value,id,updatedAt:now()};if(kind==='draft'){item.kind=value.kind==='article'?'article':'images';item.title=String(value.title||'').slice(0,4096);item.content=String(value.content||'').slice(0,1000000);item.images=Array.isArray(value.images)?value.images.slice(0,20):[];const previous=db.prepare('SELECT data FROM records WHERE id=?').get(id);const old=parse(previous?.data);item.remote=old?.remote||null;item.submission=old?.submission||null;}
    db.prepare('INSERT INTO records VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at').run(id,kind,JSON.stringify(item),item.updatedAt);return item;}
  async function handle({method,path:p,query=new URLSearchParams(),body={}}){if(!p.startsWith('/api/civitai'))return null;const get=method==='GET'||method==='HEAD';
    if(p==='/api/civitai/content-ratings'){if(get)return{data:contentRatings()};if(method==='POST')return{data:saveContentRatings(body)};}
    if(p==='/api/civitai/video-prefetch'&&get)return{data:videoPrefetch.getStatus()};
    if(p==='/api/civitai/source-sync/failures'&&get)return{data:sourceSync.failures({sourceId:query.get('sourceId')||'',offset:query.get('offset')??0,limit:query.get('limit')??50})};
    if(p==='/api/civitai/source-sync'){if(get)return{data:{items:sourceSync.list()}};if(method==='POST')return{status:202,data:{items:await sourceSync.action(body.sourceIds,body.action)}};}
    const syncSource=p.match(/^\/api\/civitai\/source-sync\/([^/]+)$/);if(syncSource&&method==='POST')return{status:202,data:(await sourceSync.action([syncSource[1]],body.action))[0]};
    if(p==='/api/civitai/settings'){if(get)return {data:settings()};if(method==='POST'){const data=await saveSettings(body);if(body.mediaEnabled===false)for(const request of mediaRequests.values())request.controller.abort();videoPrefetch.wake({changed:false,busy:body.mediaEnabled===false});return {data};}}
    if(p==='/api/civitai/check'&&method==='POST'){try{await client.request('/api/v1/models?limit=1');const result={at:now(),status:'reachable',keyPresent:!!token(),note:'The catalog responded. Access to individual resources may differ.'};setSetting('lastCheck',result);return {data:result};}catch(e){setSetting('lastCheck',{at:now(),status:'error',error:e.message});throw e;}}
    if(p==='/api/civitai/search'&&get){const prefs=requireContentRatings(contentRatings()),q=query.get('q')||'',result=cacheResult(q&&parseIdentity(q).kind!=='text'?await client.resolve(q):await client.search({...Object.fromEntries(query),nsfw:requiresExpandedCatalog(prefs.mask)}));return {data:browsingResult(result,prefs)};}
    if(p==='/api/civitai/resolve'&&method==='POST'){const prefs=body.scope==='civitai'||query.get('scope')==='civitai'?requireContentRatings(contentRatings()):null;const identity=parseIdentity(body.identity),result=cacheResult(prefs&&identity.kind==='text'?await client.search({q:identity.query,nsfw:requiresExpandedCatalog(prefs.mask)}):await client.resolve(identity));return {data:prefs?browsingResult(result,prefs):result};}
    if(p==='/api/civitai/resources'&&method==='POST')return {data:{items:await resolveResources(body.references,{remote:body.remote===true})}};
    if(p==='/api/civitai/sync'&&method==='POST')return {status:202,data:syncModels(body.ids)};
    if(p==='/api/civitai/jobs'&&get)return {data:{items:jobs()}};
    const jobPath=p.match(/^\/api\/civitai\/jobs\/([^/]+)(\/cancel|\/retry)?$/);if(jobPath){const job=parse(db.prepare('SELECT data FROM jobs WHERE id=?').get(jobPath[1])?.data,null);if(!job)throw fail(404,'The task was not found.');if(get)return {data:job};if(method==='POST'&&jobPath[2]==='/cancel'){running.get(job.id)?.controller.abort();return {data:job};}if(method==='POST'&&jobPath[2]==='/retry'){if(running.has(job.id))throw fail(409,'This task is still running.');if(job.kind==='sync')return {status:202,data:syncModels(job.payload.ids)};if(job.kind==='download')return {status:202,data:download(job.payload)};}}
    const mediaPath=p.match(/^\/api\/civitai\/media\/([a-f\d]{64})$/);if(mediaPath&&get)return {file:await media(mediaPath[1])};
    const versionPath=p.match(/^\/api\/civitai\/versions\/([1-9]\d*)$/);
    if(versionPath&&get){
      const prefs=query.get('scope')==='civitai'?requireContentRatings(contentRatings()):null;
      if(query.get('cached')==='1'){
        const version=adaptVersion(parse(db.prepare('SELECT data FROM versions WHERE id=?').get(Number(versionPath[1]))?.data));
        if(!version)throw fail(404,'This model version has not been cached.');
        const result=withOwnedFiles({...version,images:settings().mediaEnabled?version.images:[]});return {data:prefs?filterVersionForBrowsing(result,prefs):result};
      }
      const version=storeVersion(await client.version(Number(versionPath[1])));if(prefs)checkContentRatings(prefs);return {data:prefs?filterVersionForBrowsing(version,prefs):version};
    }
    if(p==='/api/civitai/images'&&get){const prefs=query.get('scope')==='civitai'?requireContentRatings(contentRatings()):null,filters=Object.fromEntries(query);if(prefs){delete filters.nsfw;filters.browsingLevel=prefs.mask;}const data=await client.images(filters);if(prefs)checkContentRatings(prefs);return {data:{items:(data.items||[]).filter(i=>!prefs||mediaAllowed(i,prefs.mask)).map(i=>({...adaptImage(i),contentRating:normalizeMediaRating(i),url:undefined})),nextCursor:data.metadata?.nextCursor||null,...(prefs?{contentRatingsRevision:prefs.revision}:{})}};}
    if(p==='/api/civitai/updates'&&get){const data=await client.articles(Object.fromEntries(query));return {data:{items:(data.items||[]).map(i=>({id:i.id,title:plainText(i.title,1000),content:plainText(i.content||i.body||i.description),author:plainText(i.user?.username||i.username,200),createdAt:i.createdAt,tags:i.tags||[],url:'https://civitai.com/articles/'+i.id})),nextCursor:data.metadata?.nextCursor||null}};}
    const article=p.match(/^\/api\/civitai\/articles\/([1-9]\d*)$/);if(article&&get){const d=await client.request('/api/v1/articles/'+article[1]);return {data:{id:d.id,title:plainText(d.title,1000),content:plainText(d.content||d.body||d.description),createdAt:d.createdAt,tags:d.tags||[]}};}
    const rec=p.match(/^\/api\/civitai\/(curates|drafts)(?:\/([^/]+))?$/);if(rec){const kind=rec[1]==='curates'?'curate':'draft';if(get)return {data:rec[2]?record(rec[2],kind):{items:db.prepare('SELECT data FROM records WHERE kind=? ORDER BY updated_at DESC').all(kind).map(r=>parse(r.data))}};if(method==='POST')return {data:saveRecord(kind,{...body,...(rec[2]?{id:rec[2]}:{})})};if(method==='DELETE'&&rec[2]){db.prepare('DELETE FROM records WHERE id=? AND kind=?').run(rec[2],kind);return {data:{removed:true}};}}
    if(p==='/api/civitai/download/plan'&&method==='POST')return {data:await downloadPlan(body)};
    if(p==='/api/civitai/download'&&method==='POST')return {status:202,data:download(body)};
    throw fail(405,'This Civitai action is not supported.');
  }
  const downloadTargets=new Map(),downloadPlans=new Map();
  function downloadRequest(payload){
    const versionId=Number(payload.versionId),fileId=Number(payload.fileId),sourceId=payload.sourceId||'';
    if(!Number.isSafeInteger(versionId)||versionId<1||!Number.isSafeInteger(fileId)||fileId<1)throw fail(400,'Choose an exact model version and file.');
    if(typeof sourceId!=='string'||sourceId.length>200||sourceId&&!library.listSources().some(source=>source.id===sourceId))throw fail(400,'Select a registered destination model folder.');
    const expectedDestination=payload.expectedDestination===undefined?'':validateDownloadPath(payload.expectedDestination);
    return {versionId,fileId,...(sourceId?{sourceId}:{}),...(expectedDestination?{expectedDestination}:{})};
  }
  const planKey=(request,plan)=>[request.versionId,request.fileId,request.sourceId||'',pathKey(plan.path)].join('|');
  function resolveDownload(request,version){
    const file=version.files.find(file=>file.id===request.fileId);
    if(!file)throw fail(404,'This file no longer belongs to the selected model version.');
    if(!file.hashes?.SHA256)throw fail(409,'The file needs a provider SHA256 for verification.');
    return {file,plan:routeDownload({version,file,routing:routingSettings(),fallbackPath:downloadFallbackPath,sources:library.listSources(),sourceId:request.sourceId})};
  }
  async function downloadPlan(payload){
    const request=downloadRequest(payload),version=parse(db.prepare('SELECT data FROM versions WHERE id=?').get(request.versionId)?.data)||storeVersion(await client.version(request.versionId));
    const {plan}=resolveDownload(request,version),snapshot=await inspectDownloadDirectory(plan.directory);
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
  function download(payload){
    const request=downloadRequest(payload),{versionId,fileId}=request;
    if(jobs().some(job=>job.kind==='download'&&running.has(job.id)&&job.payload.versionId===versionId&&job.payload.fileId===fileId&&(job.payload.sourceId||'')===(request.sourceId||'')))throw fail(409,'This file is already being downloaded to that folder.');
    return startJob('download','Download model',request,async(job,signal)=>{
      signal.throwIfAborted();const version=storeVersion(await client.version(versionId,{signal})),file=version.files.find(f=>f.id===fileId);
      const {plan}=resolveDownload(request,version);
      if(request.expectedDestination&&pathKey(request.expectedDestination)!==pathKey(plan.path))throw fail(409,'The download destination changed. Review the new destination before downloading.');
      const planned=request.expectedDestination&&downloadPlans.get(planKey(request,plan));if(planned)await assertDownloadDirectory(planned);
      const inspected=await inspectDownloadDirectory(plan.directory);
      const targetKey=pathKey(plan.path);
      if(downloadTargets.has(targetKey))throw fail(409,'Another download is writing this filename.');downloadTargets.set(targetKey,job.id);
      let root=plan.directory,target=plan.path,temporary=path.join(root,'.awiw-'+job.id+'.part'),handle,reader,response,idleTimer;
      const timeout=new AbortController(),downloadSignal=AbortSignal.any([signal,timeout.signal]);
      const resetTimeout=milliseconds=>{clearTimeout(idleTimer);idleTimer=setTimeout(()=>timeout.abort(new Error('The model download stopped responding.')),milliseconds);};
      const abortReader=()=>{void reader?.cancel().catch(()=>{});};downloadSignal.addEventListener('abort',abortReader,{once:true});
      try{
        downloadSignal.throwIfAborted();const snapshot=await createDownloadDirectory(inspected);if(planned)await assertDownloadDirectory(planned);
        // Recovery receipts use canonical casing as well as the same directory
        // identity, including when a Windows path was entered in lower case.
        root=await fs.realpath(root);target=path.join(root,file.name);temporary=path.join(root,'.awiw-'+job.id+'.part');
        const source=request.sourceId?library.listSources().find(source=>source.id===request.sourceId):await registerDownloadSource(plan,snapshot);
        if(!source)throw fail(409,'The destination folder changed during the download.');
        const sourceId=source.id,rootInfo=await fs.stat(root);
        await assertDownloadDirectory(snapshot);
        job.routing={...plan,sourceId};job.destination=target;saveJob(job);
        const present=await fs.lstat(target).catch(error=>{if(error.code==='ENOENT')return null;throw error;});if(present)throw fail(409,'A file with this name already exists.');
        const params=new URLSearchParams({type:file.type});if(file.format)params.set('format',file.format);if(file.precision)params.set('fp',file.precision);if(file.size)params.set('size',file.size);
        let url=baseUrl+'/api/download/models/'+versionId+'?'+params;
        for(let attempt=0;attempt<5;attempt++){
          downloadSignal.throwIfAborted();const u=new URL(url),first=u.origin===new URL(baseUrl).origin;
          const allowed=first||u.protocol==='https:'&&!u.port&&(/(^|\.)civitai\.com$|(^|\.)civitai\.red$|\.r2\.cloudflarestorage\.com$|\.amazonaws\.com$/.test(u.hostname));
          if(!allowed||u.username||u.password)throw fail(502,'The download redirected to an unsupported host.');
          await assertDownloadDirectory(snapshot);resetTimeout(45000);response=await fetchImpl(url,{headers:first&&token()?{Authorization:'Bearer '+token()}:{},redirect:'manual',signal:downloadSignal});
          if([301,302,303,307,308].includes(response.status)){const location=response.headers.get('location');await response.body?.cancel();if(!location)throw fail(502,'The download redirect did not identify a destination.');url=new URL(location,url).href;continue;}break;
        }
        if(!response?.ok||!response.body)throw fail(502,'The model download could not start.');
        const declared=Number(response.headers.get('content-length')),checkLength=response.headers.has('content-length')&&!response.headers.get('content-encoding');
        if(checkLength&&(!Number.isSafeInteger(declared)||declared<0||declared>100*1024**3))throw fail(413,'The model download size is invalid or exceeds the limit.');
        job.total=declared||Math.round(file.sizeKB*1024);job.title=file.name;job.destination=target;job.staging={root,path:temporary,rootIdentity:fileIdentity(rootInfo)};saveJob(job);
        downloadSignal.throwIfAborted();await assertDownloadDirectory(snapshot);handle=await fs.open(temporary,'wx',0o600);job.staging.fileIdentity=fileIdentity(await handle.stat());saveJob(job);await assertDownloadDirectory(snapshot);
        const hash=createHash('sha256');let last=0;reader=response.body.getReader();resetTimeout(120000);
        while(true){downloadSignal.throwIfAborted();const {done,value:chunk}=await reader.read();downloadSignal.throwIfAborted();if(done)break;resetTimeout(120000);if(job.completed+chunk.byteLength>100*1024**3)throw fail(413,'The model exceeds the download limit.');await writeAll(handle,chunk,downloadSignal);hash.update(chunk);job.completed+=chunk.byteLength;if(Date.now()-last>250){saveJob(job);last=Date.now();}}
        clearTimeout(idleTimer);if(checkLength&&job.completed!==declared)throw fail(409,'The model download ended before its declared length was received.');
        if(hash.digest('hex').toUpperCase()!==file.hashes.SHA256)throw fail(409,'The downloaded file did not match its SHA256.');
        await handle.sync();job.staging.verifiedIdentity=fileIdentity(await handle.stat());await handle.close();handle=null;
        const currentSource=library.listSources().find(s=>s.id===sourceId);await assertDownloadDirectory(snapshot);
        if(!currentSource||pathKey(currentSource.path)!==pathKey(source.path))throw fail(409,'The destination folder changed during the download.');
        downloadSignal.throwIfAborted();job.stage='publishing';job.verifiedDigest=file.hashes.SHA256;saveJob(job);
        // Same-directory hardlink publication is atomic and fails if the target
        // exists. Never expose an incomplete public model through copyFile.
        await fs.link(temporary,target);job.committed=true;job.result={path:target,versionId,fileId,sha256:file.hashes.SHA256,sourceId};saveJob(job);
        await syncDirectory(root);await recoverDownloadStage(job);job.stage='indexing';saveJob(job);
        try{await library.scanSource(sourceId,{paths:[target]});}catch(error){job.warning='The model was downloaded and verified, but its folder needs another scan: '+error.message;}
        job.stage='complete';
      }finally{
        clearTimeout(idleTimer);downloadSignal.removeEventListener('abort',abortReader);await reader?.cancel().catch(()=>{});if(!reader)await response?.body?.cancel().catch(()=>{});await handle?.close().catch(()=>{});await recoverDownloadStage(job);downloadTargets.delete(targetKey);
      }
    });
  }
  sourceSync=createCivitaiSourceSync({db,library,syncOne,onActivity,manualBusy:()=>jobs().some(j=>j.kind==='sync'&&['queued','running'].includes(j.status)),...sourceSyncOptions});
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
    (galleryProvider()?.listSources?.()||[]).some(source=>source.status==='scanning'||source.progress?.status==='running')||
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
  return {activityJobs:()=>db.prepare('SELECT data FROM jobs').all().map(r=>parse(r.data,{})),handle,decorate,decorateSource:sourceSync.decorateSource,sourceSync,videoPrefetch,filenameLookup,requestFilenameLookup:(reference,options)=>filenameLookup.request(reference,options),waitForSourceSync:sourceSync.waitForIdle,relationCatalog,createResourceResolver,subscribeRelations,resolveResources,syncModels,jobs,settings,contentRatings,client,mediaURL,storeVersion,getCachedVersion,record,saveRecord,tokenProvider:token,async close(){closing=true;relationListeners.clear();unsubscribeVideo?.();for(const run of running.values())run.controller.abort();for(const request of mediaRequests.values())request.controller.abort();await filenameLookup.close();await videoPrefetch.close();await sourceSync.close();await Promise.allSettled([...running.values()].map(r=>r.promise));await Promise.allSettled([...mediaRequests.values()].map(r=>r.promise));db.close();}};
}
