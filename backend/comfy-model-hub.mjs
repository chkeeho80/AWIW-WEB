import {createHash,randomUUID} from 'node:crypto';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {MODEL_HUB_CATALOG} from './comfy-model-hub-catalog.mjs';
import {resolveHubModelPaths} from './comfy-model-hub-paths.mjs';
import {createHubInventory} from './comfy-model-hub-inventory.mjs';
import {inspectHubSource,openHubDownload} from './comfy-model-hub-hf.mjs';
import {inspectDownloadDirectory,assertDownloadDirectory,createDownloadDirectory,pathKey,safeDownloadFilename} from './download-routing.mjs';
import {writeAll,fileIdentity,recoverDownloadStage,syncDirectory} from './civitai-download.mjs';

const fail=(statusCode,message,code='model-hub-error')=>Object.assign(new Error(message),{statusCode,code});
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const exact=(value,keys)=>{if(!object(value)||Object.keys(value).some(key=>!keys.includes(key)))throw fail(400,'Invalid Model Hub request.');};
const json=value=>JSON.stringify(value,(_,v)=>typeof v==='bigint'?{_hubBigInt:String(v)}:v);
const parse=value=>JSON.parse(value,(_,v)=>object(v)&&Object.keys(v).length===1&&typeof v._hubBigInt==='string'?BigInt(v._hubBigInt):v);
const digest=value=>createHash('sha256').update(value).digest('hex');
const terminal=new Set(['complete','failed','canceled','interrupted']);
const metadataKey=spec=>[spec.repo,spec.revision||'main',spec.path].join('\0');
const original=info=>({dev:info.dev,ino:info.ino,size:info.size,modified:info.mtimeMs});
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.modified===b.modified;
const statSignature=info=>[info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs].map(String).join(':');

export async function hashHubFile(file,expected,signal){
  const directory=await inspectDownloadDirectory(path.dirname(file));const before=await fs.lstat(file);
  if(!before.isFile()||before.isSymbolicLink())throw fail(409,'An existing model path is not a regular file.','destination-conflict');
  if(before.size!==expected.sizeBytes)return null;
  const handle=await fs.open(file,'r'),hash=createHash('sha256'),buffer=Buffer.alloc(1024*1024);let total=0;
  try{await assertDownloadDirectory(directory);if(!same(original(before),original(await handle.stat())))throw fail(409,'The existing file changed during verification.');while(true){signal?.throwIfAborted();const{bytesRead}=await handle.read(buffer,0,buffer.length,null);if(!bytesRead)break;total+=bytesRead;if(total>expected.sizeBytes)return null;hash.update(buffer.subarray(0,bytesRead));}const after=await fs.lstat(file);await assertDownloadDirectory(directory);if(!same(original(before),original(after))||!same(original(before),original(await handle.stat())))throw fail(409,'The existing file changed during verification.');return total===expected.sizeBytes&&hash.digest('hex')===expected.sha256?original(after):null;}finally{await handle.close();}
}

export async function createComfyModelHub({dataDir,getEnvironment,getLocalModels=async()=>[],onVerified=async()=>{},onActivity=()=>{},onFilesPublished=async()=>{},catalog=MODEL_HUB_CATALOG,fetchImpl=fetch,resolvePaths=resolveHubModelPaths,clock=()=>Date.now(),idleTimeoutMs=120000}={}){
  if(!dataDir||typeof getEnvironment!=='function')throw new Error('Model Hub needs storage and a selected Comfy environment.');
  const directory=path.resolve(dataDir,'comfy-model-hub');await fs.mkdir(directory,{recursive:true});await inspectDownloadDirectory(directory);
  const db=new DatabaseSync(path.join(directory,'hub.sqlite3'));db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS metadata(id TEXT PRIMARY KEY,data TEXT NOT NULL);');
  const owned=createHubInventory({db,getLocalModels,onVerified,clock});
  const bundles=catalog.bundles||catalog,catalogId=digest(JSON.stringify(bundles)),reviews=new Map(),controllers=new Map(),pending=new Set(),targets=new Map();let closed=false,working=false;
  const now=()=>new Date(clock()).toISOString();
  const bundle=id=>{const value=bundles.find(b=>b.id===id);if(!value)throw fail(404,'Choose an available model bundle.');return value;};
  const list=()=>db.prepare('SELECT data FROM jobs ORDER BY rowid DESC').all().map(row=>parse(row.data));
  const publicJob=job=>{const{request,contextFingerprint,catalogId,fileSnapshots,staging,...visible}=job;return structuredClone({...visible,retryable:['failed','canceled','interrupted'].includes(job.status),retryMode:'restart-incomplete-files',bytes:job.completedBytes,title:job.bundleTitle});};
  const jobs=()=>list().map(publicJob);
  const getJob=id=>{const row=db.prepare('SELECT data FROM jobs WHERE id=?').get(id);if(!row)throw fail(404,'This Model Hub job was not found.');return parse(row.data);};
  function save(job){job.updatedAt=now();db.prepare('INSERT INTO jobs VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(job.id,json(job));try{onActivity({kind:'comfy-model-download',data:publicJob(job)});}catch{}}
  const metadata=spec=>{const row=db.prepare('SELECT data FROM metadata WHERE id=?').get(metadataKey(spec));return row?parse(row.data):null;};
  const saveMetadata=(spec,value)=>db.prepare('INSERT INTO metadata VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(metadataKey(spec),json(value));
  async function context(id){if(typeof id!=='string'||!id||id.length>160)throw fail(400,'Select a ComfyUI environment first.');const data=await getEnvironment(id);const resolved=await resolvePaths(data);if(resolved.environment.id!==id)throw fail(409,'The selected ComfyUI environment changed.');return resolved;}
  function selection(body){exact(body,['environmentId','bundleId','files']);const chosen=bundle(body.bundleId);if(!Array.isArray(body.files)||!body.files.length||body.files.length>16)throw fail(400,'Choose between one and sixteen model files.');const seen=new Set();return{environmentId:body.environmentId,bundleId:chosen.id,files:body.files.map(item=>{exact(item,['componentId','variantId','destinationId']);const component=chosen.components.find(c=>c.id===item.componentId),variant=component?.variants.find(v=>v.id===item.variantId);if(!variant||seen.has(component.id)||item.destinationId!=null&&(typeof item.destinationId!=='string'||item.destinationId.length>100))throw fail(400,'Choose one catalog variant per component.');seen.add(component.id);safeDownloadFilename(variant.filename);return{component,variant,destinationId:item.destinationId};})};}
  const inventories=(ctx,chosen)=>owned.collect(ctx,chosen);
  async function describe(ctx,chosen,index){
    index??=await inventories(ctx,chosen);
    return {...structuredClone(chosen),components:await Promise.all(chosen.components.map(async component=>({...structuredClone(component),variants:await Promise.all(component.variants.map(async spec=>{
      const cached=metadata(spec),found=await owned.candidates(ctx,component,spec,index),destinations=ctx.folders[component.role]||[],verified=found.filter(file=>file.match==='sha256'),configured=verified.filter(file=>file.configured),named=found.filter(file=>file.match==='filename'),mismatch=found.filter(file=>file.match==='mismatch'),issues=[...index.issues,...index.extra.issues,...(index.roles.get(component.role)?.issues||[])];
      const status=configured.length?'verified':verified.length?'outside-paths':named.length?'present':mismatch.length?'conflict':issues.length||!destinations.length?'unknown':'missing';
      return {...spec,provider:'huggingface',author:spec.repo.split('/')[0],remoteStatus:cached?.remoteStatus||'unchecked',status,installedPaths:found.filter(file=>file.named||file.match==='sha256').map(file=>file.path),verifiedPaths:verified.map(file=>file.path),matches:found.filter(file=>file.named||file.match==='sha256').map(({path,sizeBytes,sha256,match,configured,source})=>({path,sizeBytes,sha256,match,configured,source})),candidateCount:found.filter(file=>file.match==='candidate').length,destinations,destinationId:destinations[0]?.id||null,reason:[...issues,cached?.error,...(mismatch.length?['Files with this name differ from the official file. They will not be overwritten.']:[]),...(status==='outside-paths'?['An identical file exists outside this model category in ComfyUI. Add its folder to the Launcher model path configuration before using this preset.']:[]),...(!destinations.length?['This model category has no known path in the selected ComfyUI installation.']:[])].filter(Boolean).join('\n')};
    }))}))) };
  }
  async function checkInventory(body,signal){
    exact(body,['environmentId','bundleId','files','folderPath']);
    if(body.folderPath!==undefined&&typeof body.folderPath!=='string')throw fail(400,'Choose an existing folder.');
    const chosen=selection({environmentId:body.environmentId,bundleId:body.bundleId,files:body.files}),ctx=await context(chosen.environmentId),catalogBundle=bundle(chosen.bundleId);
    if(body.folderPath)await owned.addFolder(ctx.environment.id,body.folderPath);
    const index=await inventories(ctx,catalogBundle);let checked=0;
    for(const {component,variant} of chosen.files){
      const found=await owned.candidates(ctx,component,variant,index);
      for(const file of found){
        signal?.throwIfAborted();if(file.sha256||file.sizeBytes!==variant.sizeBytes)continue;
        if(++checked>64){index.issues.push('This check reached 64 candidate files. Choose a more specific folder to narrow the search.');break;}
        try{await owned.verify(file,signal);}catch(error){signal?.throwIfAborted();index.issues.push(error.message);}
      }
    }
    if((await context(chosen.environmentId)).fingerprint!==ctx.fingerprint)throw fail(409,'ComfyUI model paths changed during the check. Check again.','review-stale');
    return {bundle:await describe(ctx,catalogBundle,index),inventory:owned.summary(ctx,index),checkedAt:now()};
  }
  async function review(body,signal){
    if(closed)throw fail(503,'AWIW is shutting down.');const chosen=selection(body),ctx=await context(chosen.environmentId),catalogBundle=bundle(chosen.bundleId),index=await inventories(ctx,catalogBundle),files=[],fileSnapshots=[];
    for(const{component,variant,destinationId}of chosen.files){
      signal?.throwIfAborted();let source;
      try{source=await inspectHubSource(variant,{fetchImpl,signal,allowGatedMetadata:true});saveMetadata(variant,source);}catch(error){saveMetadata(variant,{remoteStatus:error.code==='hf-gated'?'gated':'unavailable',checkedAt:now(),error:error.message});throw error;}
      const destinations=ctx.folders[component.role]||[],destination=destinationId?destinations.find(d=>d.id===destinationId):destinations[0];if(!destination)throw fail(409,'The selected model destination is no longer configured.','destination-changed');
      const snapshot=await inspectDownloadDirectory(destination.path),target=path.join(destination.path,variant.filename);let existing;
      const candidates=await owned.candidates(ctx,component,variant,index);
      for(const found of candidates.filter(file=>file.configured).sort((a,b)=>Number(b.match==='sha256')-Number(a.match==='sha256'))){
        if(found.sizeBytes!==source.sizeBytes||found.sha256&&found.sha256!==source.sha256)continue;
        const identity=await owned.verifyPath(found.path,source,signal,found);if(identity){existing={path:found.path,identity};break;}
      }
      if(!existing&&candidates.some(file=>!file.configured&&file.match==='sha256'))throw fail(409,'An identical model already exists outside the configured ComfyUI model paths: '+candidates.filter(file=>!file.configured&&file.match==='sha256').map(file=>file.path).join(', ')+'. Add its folder in Launcher before reviewing this download.','existing-outside-model-paths');
      if(!existing&&source.remoteStatus==='gated')throw Object.assign(fail(403,'This file requires Hugging Face access or a license agreement. Open its official page to obtain it.','hf-gated'),{sourceUrl:source.sourceUrl});
      const atTarget=await fs.lstat(target).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
      if(!existing&&atTarget)throw fail(409,'A different file already uses this destination name: '+target+'. It will not be overwritten.','destination-conflict');
      files.push({componentId:component.id,variantId:variant.id,filename:variant.filename,role:component.role,...source,destination:existing?.path||target,root:existing?path.dirname(existing.path):destination.path,destinationId:destination.id,status:existing?'existing':'download',completedBytes:existing?source.sizeBytes:0});
      fileSnapshots.push({directory:snapshot,existing:existing||null});
    }
    const current=await context(chosen.environmentId);if(current.fingerprint!==ctx.fingerprint)throw fail(409,'ComfyUI model paths changed during review. Review again.','review-stale');
    for(const snapshot of fileSnapshots)await assertDownloadDirectory(snapshot.directory);
    for(const[id,value]of reviews)if(value.expiresAt<=clock()||reviews.size>=32)reviews.delete(id);
    const reviewId=randomUUID(),expiresAt=clock()+10*60*1000,request={environmentId:chosen.environmentId,bundleId:chosen.bundleId,files:chosen.files.map(f=>({componentId:f.component.id,variantId:f.variant.id,destinationId:f.destinationId}))};
    const result={reviewId,expiresAt:new Date(expiresAt).toISOString(),environmentId:chosen.environmentId,environmentName:ctx.environment.name,bundleId:chosen.bundleId,files,downloadSize:files.filter(f=>f.status==='download').reduce((n,f)=>n+f.sizeBytes,0),warnings:owned.summary(ctx,index).warnings};
    reviews.set(reviewId,{...result,expiresAt,request,fileSnapshots,contextFingerprint:ctx.fingerprint,catalogId});return result;
  }
  async function unchanged(job){if((await context(job.environmentId)).fingerprint!==job.contextFingerprint||job.catalogId!==catalogId)throw fail(409,'The ComfyUI model paths or model catalog changed. Review the download again.','review-stale');}
  async function transfer(job,file,index,signal){
    await unchanged(job);const planned=job.fileSnapshots[index];await assertDownloadDirectory(planned.directory);
    if(file.status==='existing'){
      const identity=await owned.verifyPath(file.destination,file,signal);if(!identity||!same(identity,planned.existing.identity))throw fail(409,'A previously verified existing model changed. Review the download again.','review-stale');return;
    }
    if(file.status==='complete')return;
    const snapshot=await createDownloadDirectory(planned.directory);await assertDownloadDirectory(planned.directory);const root=await fs.realpath(snapshot.directory),target=path.join(root,file.filename),temporary=path.join(root,'.awiw-'+job.id+'.part');
    if(await fs.lstat(target).catch(error=>{if(error.code==='ENOENT')return null;throw error;}))throw fail(409,'A file appeared at the destination. It was not overwritten.','destination-conflict');
    let handle,reader,response,idle;const timeout=new AbortController(),combined=AbortSignal.any([signal,timeout.signal]);
    const reset=()=>{clearTimeout(idle);idle=setTimeout(()=>timeout.abort(new Error('The official model download stopped responding.')),idleTimeoutMs);};
    const aborted=()=>{void reader?.cancel().catch(()=>{});};combined.addEventListener('abort',aborted,{once:true});
    try{
      file.status='running';file.completedBytes=0;job.currentFile=file.filename;job.staging={root,path:temporary,rootIdentity:fileIdentity(await fs.stat(root))};save(job);
      reset();response=await openHubDownload(file,{fetchImpl,signal:combined});await assertDownloadDirectory(snapshot);await unchanged(job);combined.throwIfAborted();
      handle=await fs.open(temporary,'wx',0o600);job.staging.fileIdentity=fileIdentity(await handle.stat());save(job);await assertDownloadDirectory(snapshot);
      const hash=createHash('sha256');reader=response.body.getReader();let last=0;
      while(true){combined.throwIfAborted();const{done,value}=await reader.read();combined.throwIfAborted();if(done)break;reset();if(file.completedBytes+value.byteLength>file.sizeBytes)throw fail(409,'The download exceeded its verified file size.','hf-size-mismatch');await writeAll(handle,value,combined);hash.update(value);file.completedBytes+=value.byteLength;job.completedBytes=job.files.reduce((n,f)=>n+f.completedBytes,0);if(clock()-last>250){save(job);last=clock();}}
      if(file.completedBytes!==file.sizeBytes||hash.digest('hex')!==file.sha256)throw fail(409,'The model download did not match its verified size and SHA256.','hf-integrity');
      await handle.sync();const verifiedStat=await handle.stat({bigint:true});job.staging.verifiedIdentity=fileIdentity(await handle.stat());await handle.close();handle=null;await assertDownloadDirectory(snapshot);await unchanged(job);combined.throwIfAborted();
      const staged=await fs.lstat(temporary,{bigint:true});if(staged.isSymbolicLink()||statSignature(staged)!==statSignature(verifiedStat))throw fail(409,'The verified download stage changed before publication.','stage-changed');
      job.destination=target;job.verifiedDigest=file.sha256;save(job);
      // Atomic publication: a concurrent downloader can never be overwritten.
      await fs.link(temporary,target);file.destination=target;file.root=root;file.status='complete';save(job);await syncDirectory(root);await recoverDownloadStage(job);job.staging=null;job.verifiedDigest=null;job.destination=null;
      try{
        // Linking and removing our staging name legitimately change ctime. Bind
        // the proof to the published inode after those operations, while checking
        // that its content identity and nanosecond mtime still match hashed bytes.
        const published=await fs.lstat(target,{bigint:true});
        if(published.isSymbolicLink()||!published.isFile()||['dev','ino','size','mtimeNs'].some(key=>published[key]!==verifiedStat[key]))throw fail(409,'The published model changed before its verified hash could be shared.');
        const proof={path:target,root,role:file.role,sha256:file.sha256,signature:statSignature(published),sizeBytes:Number(published.size)};
        await owned.verify(proof,combined);
        const result=await onFilesPublished({environmentId:job.environmentId,files:[proof]});const warning=typeof result==='string'?result:Array.isArray(result?.warnings)?result.warnings.join('\n'):result?.warning;if(warning)job.warning=[job.warning,warning].filter(Boolean).join('\n');
      }catch(error){job.warning=[job.warning,'The file was verified and saved, but asset indexing needs another scan: '+error.message].filter(Boolean).join('\n');}
      save(job);
    }finally{clearTimeout(idle);combined.removeEventListener('abort',aborted);await reader?.cancel().catch(()=>{});if(!reader)await response?.body?.cancel().catch(()=>{});await handle?.close().catch(()=>{});if(job.staging)await recoverDownloadStage(job);job.staging=null;job.destination=null;job.verifiedDigest=null;}
  }
  async function execute(job){const controller=new AbortController();controllers.set(job.id,controller);job.status='running';save(job);try{for(let i=0;i<job.files.length;i++){controller.signal.throwIfAborted();await transfer(job,job.files[i],i,controller.signal);}job.status='complete';job.currentFile=null;}catch(error){job.status=closed?'interrupted':controller.signal.aborted?'canceled':'failed';job.error=closed?'AWIW stopped. Retry restarts incomplete files.':job.status==='canceled'?'Canceled. Retry restarts incomplete files.':error.message;const file=job.files.find(f=>f.status==='running');if(file){file.status=job.status;file.error=job.error;}}finally{job.finishedAt=now();save(job);controllers.delete(job.id);for(const f of job.files)if(targets.get(pathKey(f.destination))===job.id)targets.delete(pathKey(f.destination));}}
  async function pump(){if(working||closed)return;working=true;try{while(!closed){const job=list().reverse().find(job=>job.status==='queued');if(!job)break;await execute(job);}}finally{working=false;}}
  function wake(){const task=Promise.resolve().then(pump);pending.add(task);void task.finally(()=>pending.delete(task));}
  async function start(body,signal){
    exact(body,['reviewId']);const reviewed=reviews.get(body.reviewId);if(!reviewed||reviewed.claimed||reviewed.expiresAt<=clock())throw fail(409,'Review the model files again before downloading.','review-required');
    reviewed.claimed=true;
    try{
    await unchanged({...reviewed,environmentId:reviewed.environmentId});for(const snapshot of reviewed.fileSnapshots)await assertDownloadDirectory(snapshot.directory);
    for(const file of reviewed.files)if(file.status==='download'&&targets.has(pathKey(file.destination)))throw fail(409,'A download already targets this filename.','download-busy');
    // Revalidate files that were already present while the review was open.
    for(let i=0;i<reviewed.files.length;i++){const f=reviewed.files[i],saved=reviewed.fileSnapshots[i].existing;if(saved){const identity=await owned.verifyPath(saved.path,f,signal);if(!identity||!same(identity,saved.identity))throw fail(409,'An existing model changed after review.','review-stale');}}
    signal?.throwIfAborted();for(const file of reviewed.files)if(file.status==='download'&&targets.has(pathKey(file.destination)))throw fail(409,'A download already targets this filename.','download-busy');
    const job={id:'job_'+randomUUID(),status:'queued',environmentId:reviewed.environmentId,environmentName:reviewed.environmentName,bundleId:reviewed.bundleId,bundleTitle:bundle(reviewed.bundleId).name,createdAt:now(),updatedAt:now(),finishedAt:null,currentFile:null,completedBytes:reviewed.files.reduce((n,f)=>n+(f.status==='existing'?f.sizeBytes:0),0),totalBytes:reviewed.files.reduce((n,f)=>n+f.sizeBytes,0),files:structuredClone(reviewed.files),error:'',warning:'',request:reviewed.request,fileSnapshots:reviewed.fileSnapshots,contextFingerprint:reviewed.contextFingerprint,catalogId};
    for(const file of job.files)if(file.status==='download')targets.set(pathKey(file.destination),job.id);reviews.delete(body.reviewId);save(job);wake();return publicJob(job);
    }catch(error){reviewed.claimed=false;throw error;}
  }
  async function cancel(id){const job=getJob(id);if(terminal.has(job.status))return publicJob(job);const controller=controllers.get(id);if(controller){controller.abort();return publicJob({...job,status:'canceling'});}job.status='canceled';job.finishedAt=now();job.error='Canceled before download started.';save(job);for(const f of job.files)if(targets.get(pathKey(f.destination))===job.id)targets.delete(pathKey(f.destination));return publicJob(job);}
  // An interrupted process never resumes unverified bytes. Recover only the
  // exact stage inode belonging to its recorded job, then require a fresh review.
  for(const job of list())if(!terminal.has(job.status)){
    const recovered=await recoverDownloadStage(job);if(recovered.recovered){const file=job.files.find(f=>f.destination===job.destination);if(file){file.status='complete';file.completedBytes=file.sizeBytes;}}
    job.staging=null;job.status='interrupted';job.finishedAt=now();job.error='AWIW restarted. Retry rechecks official files and restarts incomplete downloads.';save(job);
  }
  async function tracked(fn){if(closed)throw fail(503,'AWIW is shutting down.');const controller=new AbortController(),id=randomUUID();controllers.set(id,controller);const task=Promise.resolve().then(()=>fn(controller.signal));pending.add(task);try{return await task;}finally{controllers.delete(id);pending.delete(task);}}
  return {
    verifiedHash:owned.verifiedHash,
    activityJobs:jobs,busy:id=>list().some(job=>(!id||job.environmentId===id)&&['queued','running'].includes(job.status)),
    async handle({method,path:route,query,body={}}){
      if(!/^\/api\/comfy\/model-hub(?:\/|$)/.test(route))return null;
      const suffix=route.slice('/api/comfy/model-hub'.length),envId=query?.get?query.get('environmentId'):query?.environmentId;
      if(method==='GET'&&(suffix===''||suffix==='/catalog'))return tracked(async()=>{const ctx=await context(envId),index=await inventories(ctx,{components:bundles.flatMap(b=>b.components)});return{data:{environment:ctx.environment,bundles:await Promise.all(bundles.map(b=>describe(ctx,b,index))),inventory:owned.summary(ctx,index),jobs:jobs().filter(j=>j.environmentId===envId)}};});
      const one=suffix.match(/^\/bundles\/([^/]+)$/);if(method==='GET'&&one)return tracked(async()=>({data:{bundle:await describe(await context(envId),bundle(decodeURIComponent(one[1])))}}));
      if(method==='GET'&&suffix==='/jobs')return{data:{jobs:jobs().filter(j=>!envId||j.environmentId===envId)}};
      if(method==='POST'&&suffix==='/review')return tracked(async signal=>({data:await review(body,signal)}));
      if(method==='POST'&&suffix==='/inventory/check')return tracked(async signal=>({data:await checkInventory(body,signal)}));
      if(method==='POST'&&suffix==='/downloads')return tracked(async signal=>({status:202,data:{job:await start(body,signal)}}));
      const action=suffix.match(/^\/jobs\/(job_[a-f0-9-]{36})\/(cancel|retry)$/);if(method==='POST'&&action){exact(body,[]);if(action[2]==='cancel')return{data:{job:await cancel(action[1])}};return tracked(async signal=>{const previous=getJob(action[1]);if(!['failed','canceled','interrupted'].includes(previous.status))throw fail(409,'Only an incomplete download can be retried.');await unchanged(previous);const next=await review(previous.request,signal);return{status:202,data:{job:await start({reviewId:next.reviewId},signal)}};});}
      throw fail(405,'Use a supported Model Hub method and route.');
    },
    async close(){closed=true;for(const controller of controllers.values())controller.abort();await Promise.allSettled([...pending]);db.close();},
  };
}
