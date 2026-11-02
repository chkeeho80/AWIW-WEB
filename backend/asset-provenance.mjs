import {promises as fs} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createModelRoleSourceSignal} from './model-role-source-signals.mjs';
import {hashIdentity,parseIdentity,plainText} from './civitai-client.mjs';
import {fetchCivArchiveHashPage} from './civarchive-public.mjs';
import {createProvenanceMedia} from './asset-provenance-media.mjs';

const fail=(statusCode,message,sourceStatus)=>Object.assign(new Error(message),{statusCode,sourceStatus});
const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/i.test(value)?value.toLowerCase():null;
const sourceId=(hash,provider,url)=>createHash('sha256').update(hash+'|'+provider+'|'+url).digest('hex').slice(0,32);
const parse=value=>{try{return JSON.parse(value);}catch{return null;}};
// A related page can explain a different file, but never becomes an asset source.
function relatedFile(provider,url,file,extra={}){
 const hash=sha(file.sha256||file.hashes?.SHA256);if(!hash)return null;
 return{provider,url,sha256:hash,file:plainText(file.name,1000),fileId:file.id||file.fileId||null,...extra,matchBasis:'different-sha256',verified:false,primaryEligible:false,metadataSynced:false};
}
function relatedReferences(sources,hash){
 const references=new Map();
 for(const source of sources){
  const items=[...(source.relatedReferences||[])];
  if(source.provider==='civarchive')for(const file of source.currentFileEvidence?.files||[])items.push(relatedFile('civitai',source.originalUrl,file,{name:source.metadata?.name,version:source.metadata?.version,checkedAt:source.currentFileEvidence.checkedAt,relationship:'current-version-file'}));
  for(const item of items){if(!item||!sha(item.sha256)||item.sha256===hash)continue;references.set(item.provider+'|'+item.url+'|'+item.sha256,{...item,localSha256:hash,verified:false,primaryEligible:false,metadataSynced:false});}
 }
 return[...references.values()].slice(0,100);
}
const capabilities={huggingface:{sync:true,note:'Public repository metadata is matched by the full file LFS SHA256. Public archive mirrors can supply a repository URL; no global reverse-hash search or automatic official designation is assumed.'},civarchive:{sync:true,mode:'public-hash-page',stableApi:false,note:'Explicit checks read the public SHA256 page and verify its exact version-file SHA256. Archived metadata is distinct from current Civitai metadata. Private API endpoints are never called.'}};
function parseSource(value){
  let u;try{u=new URL(value);}catch{throw fail(400,'Enter a Civitai, Hugging Face or CivArchive URL.');}
  if(u.protocol!=='https:'||u.username||u.password||u.port)throw fail(400,'Use a public HTTPS source page without credentials.');
  if(['civitai.com','www.civitai.com','civitai.red','www.civitai.red'].includes(u.hostname)){const identity=parseIdentity(value);if(identity.kind!=='url')throw fail(400,'Use a Civitai model page.');return{provider:'civitai',url:`https://civitai.com/models/${identity.modelId}`+(identity.versionId?'?modelVersionId='+identity.versionId:''),identity};}
  if(u.hostname==='civarchive.com'||u.hostname==='www.civarchive.com'){
    const hash=u.pathname.match(/^\/sha256\/([a-f0-9]{64})\/?$/i),model=u.pathname.match(/^\/models\/([1-9]\d*)(?:\/[^/]*)?\/?$/);if(!hash&&!model)throw fail(400,'Use a CivArchive SHA256 or model page.');const version=u.searchParams.get('modelVersionId');if(version&&!/^[1-9]\d*$/.test(version))throw fail(400,'Invalid archive version.');
    return{provider:'civarchive',url:hash?'https://civarchive.com/sha256/'+hash[1].toLowerCase():'https://civarchive.com/models/'+model[1]+(version?'?modelVersionId='+version:''),hash:hash?.[1].toLowerCase()};
  }
  if(u.hostname==='huggingface.co'){
    let parts;try{parts=u.pathname.split('/').filter(Boolean).map(decodeURIComponent);}catch{throw fail(400,'Invalid repository URL.');}
    if(parts.length<2||!parts.slice(0,2).every(p=>/^[A-Za-z0-9_.-]+$/.test(p)&&!['.','..'].includes(p))||['datasets','spaces','api'].includes(parts[0]))throw fail(400,'Use a Hugging Face model repository URL.');
    const repo=parts.slice(0,2).join('/');let revision=null,file=null;
    if(parts.length>2){if(!['tree','blob','resolve'].includes(parts[2])||!parts[3]||/[\u0000-\u001f]/.test(parts[3]))throw fail(400,'Use a repository, tree or model file page.');revision=parts[3];if(parts[2]!=='tree'){file=parts.slice(4).join('/');if(!file||parts.slice(4).some(p=>!p||p==='.'||p==='..'||/[\u0000-\u001f]/.test(p)))throw fail(400,'Invalid model file URL.');}}
    return{provider:'huggingface',repo,revision,file,url:'https://huggingface.co/'+repo+(revision?'/'+(file?'blob':'tree')+'/'+encodeURIComponent(revision)+(file?'/'+file.split('/').map(encodeURIComponent).join('/'):''):'')};
  }
  throw fail(400,'Supported sources are Civitai, Hugging Face and CivArchive.');
}
async function readLimited(response,limit){const chunks=[];let total=0;try{for await(const chunk of response.body){total+=chunk.length;if(total>limit)throw fail(502,'The provider response exceeds the metadata size limit.','error');chunks.push(chunk);}}catch(error){await response.body?.cancel?.().catch(()=>{});throw error;}return Buffer.concat(chunks).toString('utf8');}

export async function createAssetProvenanceService({dataDir,library,civitai,fetchImpl=fetch,clock=()=>Date.now(),onActivity=()=>{}}){
 await fs.mkdir(dataDir,{recursive:true});const db=new DatabaseSync(path.join(dataDir,'asset-provenance.sqlite3'));
 db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS assets(sha256 TEXT PRIMARY KEY,primary_source_id TEXT); CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY,sha256 TEXT NOT NULL,provider TEXT NOT NULL,url TEXT NOT NULL,data TEXT NOT NULL,hidden INTEGER NOT NULL DEFAULT 0); CREATE INDEX IF NOT EXISTS provenance_sources_hash ON sources(sha256);');
 let closed=false;const active=new Map(),controllers=new Set(),now=()=>new Date(clock()).toISOString();
 const media=await createProvenanceMedia({dataDir,fetchImpl,isEnabled:()=>civitai?.settings?.().mediaEnabled!==false});
 const ensureOpen=()=>{if(closed)throw fail(503,'The source service is stopping.');};
 const model=id=>{ensureOpen();const m=library.getModel(id);if(!m)throw fail(404,'The model is no longer indexed.');return m;};
 const digest=m=>m.hashStatus==='ready'?sha(m.hash):null;
 const rows=hash=>db.prepare('SELECT data FROM sources WHERE sha256=? AND hidden=0 ORDER BY provider,url').all(hash).map(r=>parse(r.data));
 const get=(hash,id)=>{const row=db.prepare('SELECT data FROM sources WHERE sha256=? AND id=? AND hidden=0').get(hash,id);if(!row)throw fail(404,'This asset source was not found.');return parse(row.data);};
 const save=source=>{ensureOpen();db.prepare('INSERT INTO assets VALUES(?,NULL) ON CONFLICT DO NOTHING').run(source.sha256);db.prepare('INSERT INTO sources VALUES(?,?,?,?,?,0) ON CONFLICT(id) DO UPDATE SET url=excluded.url,data=excluded.data,hidden=0').run(source.id,source.sha256,source.provider,source.url||'',JSON.stringify(source));if(source.verified)media.register(source.id,source.metadata?.images);return source;};
 for(const row of db.prepare('SELECT data FROM sources WHERE hidden=0').all()){const source=parse(row.data);if(source?.verified)media.register(source.id,source.metadata?.images);}
 function sourceImageUrl(source,image){
   if(!source.verified||civitai?.settings?.().mediaEnabled===false)return null;
   // Current Civitai images already have a validated proxy and cache. Reusing
   // that transport keeps a saved cover available without a second download.
   if(source.provider==='civitai'&&typeof civitai?.mediaURL==='function')return civitai.mediaURL(image.url);
   return media.url(image.url);
 }
 const expose=s=>({...s,primaryEligible:!!s.verified&&!!s.metadata?.name,officialBasis:s.official?'user-declared':null,metadataScope:s.provider==='civarchive'?'shared-model-version-listing':s.metadataScope,metadata:{...s.metadata,images:(s.metadata?.images||[]).map(image=>({...image,previewUrl:sourceImageUrl(s,image)}))}});
 function fromVersion(hash,version,file,previous={}){const url=`https://civitai.com/models/${version.modelId}?modelVersionId=${version.id}`;return{...previous,id:sourceId(hash,'civitai',url),sha256:hash,provider:'civitai',url,label:version.modelName||version.name,status:'available',verified:true,matchBasis:'full-sha256',official:false,role:'current',metadata:{name:version.modelName,version:version.name,description:version.description,baseModel:version.baseModel,creator:version.creator,tags:version.tags||[],triggerWords:version.triggerWords||[],file:file.name,versionId:version.id,modelId:version.modelId,fileId:file.id,images:(version.images||[]).filter(image=>image.type!=='video').slice(0,30).map(({url,width,height,nsfwLevel})=>({url,width,height,nsfwLevel,type:'image'}))},lastChecked:version.checkedAt||now(),lastSuccess:version.checkedAt||now(),error:''};}
 function captureCached(m){const hash=digest(m);if(!hash||!civitai?.decorate)return;const match=civitai.decorate(m)?.civitai,v=match?.version,file=v?.files?.find(f=>sha(f.hashes?.SHA256)===hash);if(!file)return;
   const next=fromVersion(hash,v,file),existing=db.prepare('SELECT data,hidden FROM sources WHERE id=?').get(next.id);if(existing?.hidden)return;const old=parse(existing?.data);
   // A cached Civitai document does not reset the status of a newer network check.
   const stamp=match.attemptedAt||match.checkedAt||v.checkedAt;if(old&&(!stamp||Date.parse(old.lastChecked)>Date.parse(stamp)))return;
   if(match.status==='unavailable'){next.status='not-found';next.error='The Civitai source is not currently public. Its saved metadata is retained.';}else if(match.refreshStatus==='error'||match.status==='error'){next.status='error';next.error='The Civitai refresh failed. Its saved metadata is retained.';}else if(match.status==='stale'){next.status=old?.status||'available';next.error=old?.error||'';}
   next.lastChecked=stamp||old?.lastChecked||null;next.lastSuccess=old?.lastSuccess||match.checkedAt||v.checkedAt||null;const merged={...old,...next};
   // A cache-only GET can see the same timestamp with a changed refresh status.
   // Compare the full document so unchanged reads stay read-only without hiding that transition.
   if(old&&JSON.stringify(old)===JSON.stringify(merged))return;save(merged);
 }
 function read(id){const m=model(id),hash=digest(m);captureCached(m);const sources=hash?rows(hash).map(expose):[],preferred=hash?db.prepare('SELECT primary_source_id FROM assets WHERE sha256=?').get(hash)?.primary_source_id:null;
   const primary=selectPrimary(sources,preferred);
   return{asset:{id,sha256:hash,hashRequired:!hash,primarySourceId:primary?.id||null,primarySelection:preferred?'manual':'automatic',localInstances:hash?library.findModelsBySha256(hash):[{id:m.id,file:m.file,path:m.path,availability:m.availability}]},sources,relatedReferences:relatedReferences(sources,hash),capabilities,archiveLookupUrl:hash?'https://civarchive.com/sha256/'+hash:null};
 }
 function selectPrimary(sources,preferred){return sources.find(s=>s.id===preferred&&s.primaryEligible)||sources.find(s=>s.provider==='huggingface'&&s.official&&s.primaryEligible)||sources.find(s=>s.provider==='civitai'&&s.primaryEligible&&s.status==='available')||sources.find(s=>s.provider==='civarchive'&&s.primaryEligible)||sources.find(s=>s.provider==='civitai'&&s.primaryEligible)||sources.find(s=>s.primaryEligible)||null;}
 function decorateRoleSummaries(items){
   const cache=new Map();
   return items.map(item=>{
     const hash=digest(item);if(!hash)return item;
     let sources=cache.get(hash);
     if(!sources){
       // Exclude descriptions and media: role browsing consumes cached exact
       // identities and small explicit publisher tags only.
       sources=db.prepare("SELECT provider,url,json_extract(data,'$.verified','$.matchBasis','$.status','$.metadata.type','$.metadata.tags','$.metadata.modelId','$.metadata.versionId','$.metadata.repoId','$.metadata.commit') AS facts FROM sources WHERE sha256=? AND hidden=0").all(hash);cache.set(hash,sources);
     }
     const signals=[...(item.roleSignals||[])];
     for(const source of sources){
       const [verified,basis,status,type,tags,modelId,versionId,repoId,commit]=parse(source.facts)||[];
       if(!verified||basis!=='full-sha256'||!['available','not-found','error'].includes(status))continue;
       const signal=createModelRoleSourceSignal({item,provider:source.provider,sha256:hash,type,tags,modelId,versionId,repoId,commit,url:source.url});
       if(signal)signals.push(signal);
     }
     const distinct=new Map(signals.map(signal=>[JSON.stringify([signal.provider,signal.sha256,signal.modelId,signal.versionId,signal.repoId,signal.commit,signal.type,[...(signal.tags||[])].sort()]),signal]));
     return {...item,roleSignals:[...distinct.values()].slice(0,24)};
   });
 }
 function decorateWithRoles(item){return item?decorateRoleSummaries([decorate(item)])[0]:item;}
 function decorate(item){
   if(!item)return item;const hash=digest(item);if(!hash)return item;const sources=rows(hash).map(expose),preferred=db.prepare('SELECT primary_source_id FROM assets WHERE sha256=?').get(hash)?.primary_source_id;
   const primary=selectPrimary(sources,preferred);if(!primary)return item;
   const previewSource=[primary,...sources.filter(s=>s.id!==primary.id&&s.verified)].find(source=>source.metadata?.images?.some(image=>image.previewUrl)),image=previewSource?.metadata.images.find(image=>image.previewUrl),preview=image?{remotePreview:image.previewUrl,remotePreviewSource:previewSource.provider,remoteMedia:{...image,posterUrl:image.previewUrl,source:previewSource.provider}}:{};
   const m=primary.metadata;return{...item,...preview,displayName:m.name||item.displayName||item.name,metadataSummary:{...item.metadataSummary,title:m.name,version:m.version||m.commit?.slice(0,8)||'',creator:m.creator||'',description:m.description||'',baseModel:m.baseModel||'',triggerWords:m.triggerWords||[],tags:m.tags||[],source:primary.provider},provenancePrimary:{id:primary.id,provider:primary.provider,url:primary.url,status:primary.status,role:primary.role,archivedAt:primary.archivedAt,verified:primary.verified,official:primary.official,officialBasis:primary.officialBasis}};
 }
 async function ensureHash(id){let m=model(id);if(m.availability==='available'){await library.hashModel(id,{profile:'sha256'});await library.waitForHash(id);m=model(id);}else if(!digest(m))throw fail(409,'The original model must be available to compute its full SHA256.');if(!digest(m))throw fail(409,m.hashError||'A verified full SHA256 is required.');return m;}
 async function requestHF(url,{signal,raw=false,optional=false}={}){
   let response;try{response=await fetchImpl(url,{headers:{Accept:raw?'text/plain':'application/json'},redirect:'error',signal});}catch(error){if(signal?.aborted)throw fail(503,'The source request was canceled or timed out.','error');throw fail(503,'Hugging Face could not be reached. Check the connection and retry.','error');}
   if(!response.ok){await response.body?.cancel?.().catch(()=>{});if(optional&&response.status===404)return'';throw fail(response.status===401||response.status===403?403:response.status===404?404:502,response.status===401||response.status===403?'This repository requires Hugging Face access. Public metadata could not be checked.':response.status===404?'The repository or revision was not found or is no longer public. Saved metadata is retained.':response.status===410?'The provider reports this source is unavailable. Saved metadata is retained.':response.status===429?'Hugging Face rate limit reached. Retry later.':'The provider could not return metadata.',response.status===401||response.status===403?'auth-required':response.status===404?'not-found':response.status===410?'unavailable':'error');}
   const content=await readLimited(response,raw?256000:4*1024*1024);if(raw)return content;try{return JSON.parse(content);}catch{throw fail(502,'Hugging Face returned invalid metadata.','error');}
 }
 async function verifyHF(source,signal){
   const spec=parseSource(source.url),endpoint='https://huggingface.co/api/models/'+spec.repo+(spec.revision?'/revision/'+encodeURIComponent(spec.revision):'')+'?blobs=true',info=await requestHF(endpoint,{signal});
   const siblings=Array.isArray(info.siblings)?info.siblings:[],files=siblings.filter(f=>sha(f.lfs?.sha256)===source.sha256&&(!spec.file||f.rfilename===spec.file));if(!files.length){const references=spec.file?siblings.filter(f=>f.rfilename===spec.file).map(f=>relatedFile('huggingface',source.url,{name:f.rfilename,sha256:f.lfs?.sha256},{name:spec.repo,checkedAt:now(),relationship:'same-path-different-file'})).filter(Boolean):[];throw Object.assign(fail(409,'No file with this exact full SHA256 was found in that repository revision.','not-found'),{relatedReferences:references});}
   const commit=typeof info.sha==='string'&&/^[a-f0-9]{40,64}$/i.test(info.sha)?info.sha:null;if(!commit)throw fail(502,'The repository did not return a valid commit identity.','error');
   let description=source.metadata?.description||'';try{description=plainText(await requestHF('https://huggingface.co/'+spec.repo+'/raw/'+commit+'/README.md',{signal,raw:true,optional:true}),30000)||description;}catch{ /* A missing model card does not invalidate exact file evidence. */ }
   const encodeFile=p=>String(p).split('/').map(encodeURIComponent).join('/');
   return{...source,label:spec.repo,status:'available',verified:true,matchBasis:'full-sha256',metadata:{name:plainText(info.cardData?.model_name||spec.repo,512),description,creator:plainText(info.author||spec.repo.split('/')[0],200),baseModel:plainText(Array.isArray(info.cardData?.base_model)?info.cardData.base_model.join(', '):info.cardData?.base_model,400),license:plainText(info.cardData?.license,200),tags:(Array.isArray(info.tags)?info.tags:[]).filter(t=>typeof t==='string').slice(0,100),repoId:spec.repo,commit,files:files.slice(0,30).map(f=>({name:plainText(f.rfilename,1000),sha256:source.sha256,sizeBytes:f.lfs.size||f.size,downloadUrl:'https://huggingface.co/'+spec.repo+'/resolve/'+commit+'/'+encodeFile(f.rfilename)}))},lastChecked:now(),lastSuccess:now(),error:''};
 }
 async function verifyCivitai(source,signal){
   if(!civitai?.client)throw fail(503,'Civitai is unavailable.','error');const identity=source.lookup||!source.url?hashIdentity('SHA256',source.sha256):parseSource(source.url).identity,result=await civitai.client.resolve(identity,{signal});
   for(const v of result.versions||[]){const file=v.files?.find(f=>sha(f.hashes?.SHA256)===source.sha256);if(file){civitai.storeVersion?.(v);return fromVersion(source.sha256,v,file,source);}}
   const references=(result.versions||[]).slice(0,20).flatMap(v=>(v.files||[]).slice(0,20).map(file=>relatedFile('civitai',`https://civitai.com/models/${v.modelId}?modelVersionId=${v.id}`,file,{name:plainText(v.modelName,512),version:plainText(v.name,512),checkedAt:now(),relationship:'linked-page-different-file'}))).filter(Boolean);
   throw Object.assign(fail(409,'This Civitai source does not contain the same full SHA256 file.','not-found'),{relatedReferences:references});
 }
 async function verifyArchive(source,signal){
   const checkedAt=now(),result=await fetchCivArchiveHashPage(source.sha256,{fetchImpl,signal,checkedAt});
   if(source.url?.includes('/models/')){const spec=parseSource(source.url),url=new URL(spec.url);if(Number(url.pathname.split('/')[2])!==result.metadata.modelId||(url.searchParams.has('modelVersionId')&&Number(url.searchParams.get('modelVersionId'))!==result.metadata.versionId))throw fail(409,'The archive link and the exact hash page identify different models or versions.','not-found');}
   const originalUrl=`https://civitai.com/models/${result.metadata.modelId}?modelVersionId=${result.metadata.versionId}`;
   return{...source,...result,label:result.metadata.name,status:'available',verified:true,matchBasis:'full-sha256',role:'archive',metadataScope:'shared-model-version-listing',official:false,officialBasis:null,originalUrl,archivedAt:checkedAt,lastChecked:checkedAt,lastSuccess:checkedAt,deletionConfirmed:false,error:'',checkKind:'exact-file'};
 }
 async function checkArchiveCurrent(id,source,signal){
   if(!civitai?.client||!source.verified||source.status!=='available')return source;
   let next=source;
   try{
     const result=await civitai.client.resolve({kind:'version',versionId:source.metadata.versionId},{signal}),version=result.versions?.find(v=>v.id===source.metadata.versionId&&v.modelId===source.metadata.modelId);
     if(!version)throw fail(502,'The current version response did not identify the archived model and version.','error');
     const files=(version.files||[]).filter(file=>sha(file.hashes?.SHA256)).slice(0,100).map(file=>({fileId:file.id,name:plainText(file.name,1000),sha256:sha(file.hashes.SHA256)}));
     if(!files.length)throw fail(502,'The current version returned no verifiable file hashes.','error');
     const mismatch=!files.some(file=>file.sha256===source.sha256);
     next={...source,currentFileMismatch:mismatch,currentFileEvidence:{modelId:version.modelId,versionId:version.id,files,checkedAt:now()},currentFileCheck:{status:'available',checkedAt:now(),error:''},fileIdentityNote:mismatch?'The archive lists an exact file match. Current Civitai files have different hashes and are related references only; their metadata is not imported.':''};
   }catch(error){if(signal.aborted)throw error;next={...source,currentFileCheck:{status:error.sourceStatus||(error.statusCode===404?'not-found':'error'),checkedAt:now(),error:error.statusCode===404?'The current version is not publicly available. This does not establish deletion.':'The current version could not be checked. Archived exact-file metadata is retained.'}};}
   if(digest(model(id))!==source.sha256)throw fail(409,'The local asset changed during the source check.');return save(next);
 }
 async function updateSource(id,source,signal){
   let next;try{next=source.provider==='huggingface'?await verifyHF(source,signal):source.provider==='civarchive'?await verifyArchive(source,signal):await verifyCivitai(source,signal);next.relatedReferences=[];}catch(error){if(closed)throw error;next={...source,...(error.relatedReferences?{relatedReferences:error.relatedReferences}:{}),status:error.sourceStatus||(error.statusCode===401||error.statusCode===403?'auth-required':error.statusCode===404?'not-found':'error'),lastChecked:now(),deletionConfirmed:false,checkKind:error.checkKind||'provider-error',error:plainText(error.message,1000)};}
   if(digest(model(id))!==source.sha256)throw fail(409,'The local asset changed during the source check.');if(next.id!==source.id){db.prepare('UPDATE assets SET primary_source_id=? WHERE sha256=? AND primary_source_id=?').run(next.id,source.sha256,source.id);db.prepare('DELETE FROM sources WHERE id=? AND sha256=?').run(source.id,source.sha256);media.unregister(source.id);}return save(next);
 }
 function blank(hash,provider,url,extra={}){return{id:sourceId(hash,provider,url||'hash'),sha256:hash,provider,url,label:provider==='civitai'?'Civitai':provider==='civarchive'?'CivArchive':'Hugging Face',status:'linked',verified:false,metadata:{},official:false,...extra};}
 function automaticArchive(hash){if(db.prepare("SELECT 1 FROM sources WHERE sha256=? AND provider='civarchive' AND hidden=1").get(hash))return null;return blank(hash,'civarchive','https://civarchive.com/sha256/'+hash,{role:'archive'});}
 function mirrorSources(archive){
   if(!archive.verified||archive.status!=='available')return[];
   const known=db.prepare("SELECT data,hidden FROM sources WHERE sha256=? AND provider='huggingface'").all(archive.sha256).map(row=>({...parse(row.data),hidden:!!row.hidden}));const discovered=[];
   for(const url of (archive.mirrors||[]).slice(0,4)){
     const spec=parseSource(url),sameRepo=known.filter(source=>{try{return parseSource(source.url).repo===spec.repo;}catch{return false;}});
     if(sameRepo.some(source=>source.hidden))continue;
     const existing=sameRepo.find(source=>source.url===spec.url||source.metadata?.files?.some(file=>file.name===spec.file));
     if(existing){discovered.push(existing);continue;}
     const source=blank(archive.sha256,'huggingface',spec.url,{role:'mirror',discoveredFrom:archive.id,discovery:{provider:'civarchive',url:archive.url,checkedAt:now()},official:false,officialBasis:null});known.push(source);discovered.push(source);
   }
   return discovered;
 }
 function busy(id){const hash=digest(model(id));return active.has(id)||[...active.keys()].some(other=>hash&&digest(library.getModel(other)||{})===hash);}
 async function run(id,fn){ensureOpen();if(busy(id))throw fail(409,'A source check is already running for this model.');const controller=new AbortController();controllers.add(controller);const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(45000)]);const promise=Promise.resolve().then(()=>fn(signal));active.set(id,promise);try{return await promise;}finally{active.delete(id);controllers.delete(controller);}}
 function emit(action,data){try{onActivity({kind:'change',data:{domain:'assets',action:'source-metadata',titleEn:'Asset source '+action,titleKo:'자산 출처 변경',target:data.asset.id,route:'#assets/models',detail:{facts:[{labelEn:'SHA256',labelKo:'SHA256',value:data.asset.sha256}],errors:[]}}});}catch{}}
 async function add(id,body){const spec=parseSource(body?.url);if(body.official!==undefined&&typeof body.official!=='boolean')throw fail(400,'Choose whether this is a user-designated official distribution.');return run(id,async signal=>{const m=await ensureHash(id),hash=digest(m);if(spec.hash&&spec.hash!==hash)throw fail(409,'This archive URL is for a different SHA256 file.');const existing=rows(hash).find(s=>s.url===spec.url),source={...existing,id:sourceId(hash,spec.provider,spec.url),sha256:hash,provider:spec.provider,url:spec.url,label:spec.repo||spec.provider,status:'linked',verified:existing?.verified||false,metadata:existing?.metadata||{},official:spec.provider==='huggingface'&&body.official===true,officialBasis:spec.provider==='huggingface'&&body.official===true?'user-declared':null,lastChecked:existing?.lastChecked||null,error:''};let updated=await updateSource(id,source,signal);if(updated.provider==='civarchive'){updated=await checkArchiveCurrent(id,updated,signal);for(const mirror of mirrorSources(updated)){signal.throwIfAborted();await updateSource(id,mirror,signal);}}const result=read(id);emit('linked',result);return result;});}
 async function sync(id,{sourceId:requested}={}){return run(id,async signal=>{
   const m=await ensureHash(id),hash=digest(m);captureCached(m);const original=rows(hash);let archives=[],hf=[],current=[];
   if(requested){const source=get(hash,requested);if(source.provider==='civarchive')archives=[source];else if(source.provider==='huggingface')hf=[source];else current=[source];}
   else {current=original.filter(source=>source.provider==='civitai');archives=original.filter(source=>source.provider==='civarchive');hf=original.filter(source=>source.provider==='huggingface');if(!current.length&&!db.prepare("SELECT 1 FROM sources WHERE sha256=? AND provider='civitai'").get(hash))current.push(blank(hash,'civitai',null,{lookup:true}));}
   const currentChecks=[];for(const source of current){signal.throwIfAborted();currentChecks.push(await updateSource(id,source,signal));}
   if((!requested||current.length)&&!archives.length&&!currentChecks.some(source=>source.verified&&source.status==='available')){const archive=original.find(source=>source.provider==='civarchive')||automaticArchive(hash);if(archive)archives.push(archive);}
   for(const source of archives){signal.throwIfAborted();let archive=await updateSource(id,source,signal);archive=await checkArchiveCurrent(id,archive,signal);hf.push(...mirrorSources(archive));}
   const checked=new Set();for(const source of hf){if(checked.has(source.id))continue;checked.add(source.id);signal.throwIfAborted();await updateSource(id,source,signal);}
   const result=read(id);emit('checked',result);return result;
 });}
 function primary(id,{sourceId:chosen}){if(busy(id))throw fail(409,'Wait for the source check to finish.');const data=read(id),hash=data.asset.sha256;if(!hash)throw fail(409,'Compute the full SHA256 before choosing a representative source.');if(chosen!==null){const source=data.sources.find(s=>s.id===chosen);if(!source?.primaryEligible)throw fail(409,'Choose a source with verified file identity and saved metadata.');}db.prepare('INSERT INTO assets VALUES(?,?) ON CONFLICT(sha256) DO UPDATE SET primary_source_id=excluded.primary_source_id').run(hash,chosen);const result=read(id);emit('selected',result);return result;}
 function remove(id,sourceId){if(busy(id))throw fail(409,'Wait for the source check to finish.');const data=read(id),hash=data.asset.sha256;if(!hash)throw fail(404,'There are no linked sources.');get(hash,sourceId);db.prepare('UPDATE sources SET hidden=1 WHERE id=? AND sha256=?').run(sourceId,hash);db.prepare('UPDATE assets SET primary_source_id=NULL WHERE sha256=? AND primary_source_id=?').run(hash,sourceId);media.unregister(sourceId);const result=read(id);emit('unlinked',result);return result;}
 return{read,decorate:decorateWithRoles,decorateRoleSummaries,add,sync,primary,remove,async handle({method,path:route,body={}}){const thumbnail=route.match(/^\/api\/asset-provenance\/media\/([a-f0-9]{40})$/);if(thumbnail){if(!['GET','HEAD'].includes(method))throw fail(405,'Method not allowed.');return{file:await media.open(thumbnail[1])};}const match=route.match(/^\/api\/asset-provenance\/models\/([^/]+)(?:\/(sources|sync|primary)(?:\/([^/]+))?)?$/);if(!match)return null;const id=decodeURIComponent(match[1]);if(method==='GET'&&!match[2])return{data:read(id)};if(method==='POST'&&match[2]==='sources'&&!match[3])return{data:await add(id,body)};if(method==='POST'&&match[2]==='sync')return{data:await sync(id,body)};if(method==='POST'&&match[2]==='primary')return{data:primary(id,body)};if(method==='DELETE'&&match[2]==='sources'&&match[3])return{data:remove(id,decodeURIComponent(match[3]))};throw fail(405,'Method not allowed.');},async close(){closed=true;for(const c of controllers)c.abort();await Promise.allSettled([...active.values()]);await media.close();db.close();}};
}
