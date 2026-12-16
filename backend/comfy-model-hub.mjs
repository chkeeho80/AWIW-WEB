import {createHash,randomUUID} from 'node:crypto';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {MODEL_HUB_CATALOG} from './comfy-model-hub-catalog.mjs';
import {resolveHubModelPaths,hubComponentDirectory} from './comfy-model-hub-paths.mjs';
import {createHubInventory} from './comfy-model-hub-inventory.mjs';
import {createComfyModelHubHttpHandler} from './comfy-model-hub-http.mjs';
import {hubBundleSummary,hubCatalogContextSummary} from './comfy-model-hub-projections.mjs';
import {describeHubVariant,describeHubBundle} from './comfy-model-hub-status.mjs';
import {inspectHubSource,openHubDownload} from './comfy-model-hub-hf.mjs';
import {containsPath,inspectDownloadDirectory,assertDownloadDirectory,createDownloadDirectory,pathKey,safeDownloadFilename,validateDownloadPath} from './download-routing.mjs';
import {writeAll,fileIdentity,recoverDownloadStage,syncDirectory} from './civitai-download.mjs';
import {selectDownloadTransfer,downloadVerifiedAria2,recoverAria2Resume} from './download-transfer.mjs';
import {publishDownload} from './download-publication.mjs';
import {classifyVoiceModelFile} from './voice-model-catalog.mjs';
import {createModelPurposeCatalog} from './model-purpose-catalog.mjs';
import {createVerifiedDownloadRoleEvidence,createVerifiedDownloadRolesForHash} from './model-role-evidence.mjs';
import {attachVoiceHubAvailability,isVoiceHubBundle} from './comfy-model-hub-voice.mjs';
import {bindHubRouting,hubDestinations,hubOneTimeDestination,hubFamilyCode} from './comfy-model-hub-routing.mjs';
import { fileSignature as statSignature } from './file-paths.mjs';
import { fail as appFail } from './app-error.mjs';

const fail = (statusCode,message,code='model-hub-error') => appFail(statusCode, message, code);
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const exact=(value,keys)=>{if(!object(value)||Object.keys(value).some(key=>!keys.includes(key)))throw fail(400,'Invalid Model Hub request.');};
const json=value=>JSON.stringify(value,(_,v)=>typeof v==='bigint'?{_hubBigInt:String(v)}:v);
const parse=value=>JSON.parse(value,(_,v)=>object(v)&&Object.keys(v).length===1&&typeof v._hubBigInt==='string'?BigInt(v._hubBigInt):v);
const digest=value=>createHash('sha256').update(value).digest('hex');
const terminal=new Set(['complete','failed','canceled','interrupted']);
const metadataKey=spec=>[spec.repo,spec.revision||'main',spec.path].join('\0');
const original=info=>({dev:info.dev,ino:info.ino,size:info.size,modified:info.mtimeMs});
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.modified===b.modified;
// A canceled branch must finish before its tracked request releases the DB.
async function settleValues(tasks){const results=await Promise.allSettled(tasks),failed=results.find(result=>result.status==='rejected');if(failed)throw failed.reason;return results.map(result=>result.value);}

export async function hashHubFile(file,expected,signal){
  signal?.throwIfAborted();
  const directory=await inspectDownloadDirectory(path.dirname(file));const before=await fs.lstat(file);
  if(!before.isFile()||before.isSymbolicLink())throw fail(409,'An existing model path is not a regular file.','destination-conflict');
  if(before.size!==expected.sizeBytes)return null;
  const handle=await fs.open(file,'r'),hash=createHash('sha256'),buffer=Buffer.alloc(1024*1024);let total=0;
  try{await assertDownloadDirectory(directory);if(!same(original(before),original(await handle.stat())))throw fail(409,'The existing file changed during verification.');while(true){signal?.throwIfAborted();const{bytesRead}=await handle.read(buffer,0,buffer.length,null);if(!bytesRead)break;total+=bytesRead;if(total>expected.sizeBytes)return null;hash.update(buffer.subarray(0,bytesRead));}const after=await fs.lstat(file);await assertDownloadDirectory(directory);if(!same(original(before),original(after))||!same(original(before),original(await handle.stat())))throw fail(409,'The existing file changed during verification.');return total===expected.sizeBytes&&hash.digest('hex')===expected.sha256?original(after):null;}finally{await handle.close();}
}

export async function createComfyModelHub({dataDir,getEnvironment,getLocalModels=async()=>[],getVoiceInventory,onVerified=async()=>{},onActivity=()=>{},onFilesPublished=async()=>{},onDownloadPublished=async()=>{},getDownloadRouting=()=>({}),catalog=MODEL_HUB_CATALOG,fetchImpl=fetch,resolvePaths=resolveHubModelPaths,clock=()=>Date.now(),idleTimeoutMs=120000,getDownloadTransfer=()=>({}),aria2Options={}}={}){
  if(!dataDir||typeof getEnvironment!=='function')throw new Error('Model Hub needs storage and a selected Comfy environment.');
  const directory=path.resolve(dataDir,'comfy-model-hub');await fs.mkdir(directory,{recursive:true});await inspectDownloadDirectory(directory);
  const db=new DatabaseSync(path.join(directory,'hub.sqlite3'));db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS metadata(id TEXT PRIMARY KEY,data TEXT NOT NULL);');
  const owned=createHubInventory({db,getLocalModels,onVerified,clock,roleEvidenceForHash:sha256=>createVerifiedDownloadRolesForHash({catalog,sha256})});
  const bundles=catalog.bundles||catalog,catalogId=digest(JSON.stringify(bundles)),purposeCatalog=createModelPurposeCatalog({catalog}),reviews=new Map(),controllers=new Map(),pending=new Set(),targets=new Map();let closed=false,working=false,closing;
  const now=()=>new Date(clock()).toISOString();
  const bundle=id=>{const value=bundles.find(b=>b.id===id);if(!value)throw fail(404,'Choose an available model bundle.');return value;};
  const list=()=>db.prepare('SELECT data FROM jobs ORDER BY rowid DESC').all().map(row=>parse(row.data));
  const publicJob=job=>{const{request,contextFingerprint,catalogId,fileSnapshots,staging,...visible}=job;return structuredClone({...visible,retryable:['failed','canceled','interrupted'].includes(job.status),retryMode:job.resumeAvailable?'resume-incomplete-files':'restart-incomplete-files',bytes:job.completedBytes,title:job.bundleTitle});};
  const jobs=()=>list().map(publicJob);
  const getJob=id=>{if(typeof id!=='string'||!/^job_[a-f0-9-]{36}$/.test(id))throw fail(400,'Choose a valid Model Hub job.');const row=db.prepare('SELECT data FROM jobs WHERE id=?').get(id);if(!row)throw fail(404,'This Model Hub job was not found.');return parse(row.data);};
  function save(job){job.updatedAt=now();db.prepare('INSERT INTO jobs VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(job.id,json(job));try{onActivity({kind:'comfy-model-download',data:publicJob(job)});}catch{}}
  const metadata=spec=>{const row=db.prepare('SELECT data FROM metadata WHERE id=?').get(metadataKey(spec));return row?parse(row.data):null;};
  const saveMetadata=(spec,value)=>db.prepare('INSERT INTO metadata VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(metadataKey(spec),json(value));
  async function context(id,signal){signal?.throwIfAborted();if(typeof id!=='string'||!id||id.length>160)throw fail(400,'Select a ComfyUI environment first.');const data=await getEnvironment(id,{signal});signal?.throwIfAborted();const resolved=await resolvePaths(data,{signal});signal?.throwIfAborted();if(resolved.environment.id!==id)throw fail(409,'The selected ComfyUI environment changed.');return bindHubRouting(resolved,await getDownloadRouting());}
  async function assertJobEnvironment(id,signal){signal?.throwIfAborted();if(typeof id!=='string'||!id||id.length>160)throw fail(400,'Select a ComfyUI environment first.');const data=await getEnvironment(id,{signal});signal?.throwIfAborted();if(data?.environment?.id!==id)throw fail(404,'This ComfyUI environment was not found.');}
  function scopedJob(id,environmentId){const job=getJob(id);if(job.environmentId!==environmentId)throw fail(404,'This Model Hub job was not found in the selected environment.');return job;}
  function selection(body){exact(body,['environmentId','bundleId','files']);const chosen=bundle(body.bundleId);if(!Array.isArray(body.files)||!body.files.length||body.files.length>16)throw fail(400,'Choose between one and sixteen model files.');const seen=new Set();return{environmentId:body.environmentId,bundleId:chosen.id,files:body.files.map(item=>{exact(item,['componentId','variantId','destinationId','destinationPath']);const component=chosen.components.find(c=>c.id===item.componentId),variant=component?.variants.find(v=>v.id===item.variantId);if(!variant||seen.has(component.id)||item.destinationId!=null&&(typeof item.destinationId!=='string'||item.destinationId.length>100))throw fail(400,'Choose one catalog variant per component.');if(item.destinationPath!==undefined&&item.destinationId!==undefined)throw fail(400,'Choose either a configured destination or a one-time download folder.');const destinationPath=item.destinationPath===undefined?undefined:validateDownloadPath(item.destinationPath);seen.add(component.id);safeDownloadFilename(variant.filename);return{component,variant,destinationId:item.destinationId,...(destinationPath?{destinationPath}:{})};})};}
  const inventories=(ctx,chosen,signal)=>owned.collect(ctx,chosen,signal);
  async function describe(ctx,chosen,index,signal){
    signal?.throwIfAborted();index??=await inventories(ctx,chosen,signal);
    const components=await settleValues(chosen.components.map(async component=>({
      ...structuredClone(component),
      variants:await settleValues(component.variants.map(async spec=>{
        signal?.throwIfAborted();
        const found=await owned.candidates(ctx,component,spec,index,signal);
        const destinations=hubDestinations(ctx,chosen,component);
        const issues=[...index.issues,...index.extra.issues,...(index.roles.get(component.role)?.issues||[])];
        const connectionAvailable=found.some(file=>file.match==='sha256'&&!file.configured&&destinations.some(destination=>
          destination.configured===false&&pathKey(file.path)===pathKey(path.join(hubComponentDirectory(destination.path,component),spec.filename))));
        return {...describeHubVariant({spec,found,destinations,issues,remote:metadata(spec)}),connectionAvailable};
      })),
    })));
    // The Hub and Assets use the same purpose registry. Loader roles describe
    // where files go; they are not a separate user-facing purpose taxonomy.
    const described=describeHubBundle({...structuredClone(chosen),purposes:purposeCatalog.bundle(chosen.id)?.purposes||[],components});
    if(typeof getVoiceInventory!=='function'||!isVoiceHubBundle(chosen.id))return described;
    // One application-wide inspection per request/inventory; never cache a
    // previous ready result across later file moves or runtime removal.
    index.voiceInventory??=Promise.resolve().then(()=>getVoiceInventory({signal})).catch(error=>{signal?.throwIfAborted();return null;});
    const voiceInventory=await index.voiceInventory;signal?.throwIfAborted();
    return attachVoiceHubAvailability(described,voiceInventory,ctx,now());
  }
  async function checkInventory(body,signal){
    exact(body,['environmentId','bundleId','files','folderPath']);
    if(body.folderPath!==undefined&&typeof body.folderPath!=='string')throw fail(400,'Choose an existing folder.');
    const chosen=selection({environmentId:body.environmentId,bundleId:body.bundleId,files:body.files}),ctx=await context(chosen.environmentId,signal),catalogBundle=bundle(chosen.bundleId);
    if(body.folderPath)await owned.addFolder(ctx.environment.id,body.folderPath,signal);
    const index=await inventories(ctx,catalogBundle,signal);let checked=0;
    for(const {component,variant} of chosen.files){
      const found=await owned.candidates(ctx,component,variant,index,signal);
      for(const file of found){
        signal?.throwIfAborted();if(file.sha256||file.sizeBytes!==variant.sizeBytes)continue;
        if(++checked>64){index.issues.push('This check reached 64 candidate files. Choose a more specific folder to narrow the search.');break;}
        try{await owned.verify(file,signal);}catch(error){signal?.throwIfAborted();index.issues.push(error.message);}
      }
    }
    if((await context(chosen.environmentId,signal)).fingerprint!==ctx.fingerprint)throw fail(409,'ComfyUI model paths changed during the check. Check again.','review-stale');
    // Checking existing files is an explicit user action, including the case
    // where every required file was downloaded manually. Publish only current,
    // exact files from configured loader paths, never filename-only matches or
    // verified files outside those paths. Catalog reads and reviews stay free
    // of asset registration side effects.
    const registered=new Set();
    for(const {component,variant} of chosen.files){
      const found=await owned.candidates(ctx,component,variant,index,signal);
      for(const file of found.filter(file=>file.configured&&file.match==='sha256')){
        const key=pathKey(file.path);if(registered.has(key))continue;registered.add(key);
        try{
          const loaderRoot=(ctx.folders[component.role]||[]).find(folder=>containsPath(folder.path,file.path))?.path;
          const warning=await publishVerifiedAsset({environmentId:chosen.environmentId,bundleId:chosen.bundleId,file:{...variant,role:component.role,componentId:component.id,variantId:variant.id,family:hubFamilyCode(catalogBundle,component.role),loaderRoot,configured:true},target:file.path,root:path.dirname(file.path),signal,assertIdentity:info=>statSignature(info)===file.signature});
          if(warning)index.issues.push(warning);
        }catch(error){signal?.throwIfAborted();if(error.name==='AbortError'||error.code==='ABORT_ERR')throw error;index.issues.push('The file was verified, but asset indexing needs another scan: '+error.message);}
      }
    }
    return {bundle:await describe(ctx,catalogBundle,index,signal),inventory:owned.summary(ctx,index),checkedAt:now()};
  }
  async function review(body,signal){
    if(closed)throw fail(503,'AWIW is shutting down.');const chosen=selection(body),ctx=await context(chosen.environmentId,signal),catalogBundle=bundle(chosen.bundleId),index=await inventories(ctx,catalogBundle,signal),files=[],fileSnapshots=[];
    for(const{component,variant,destinationId,destinationPath}of chosen.files){
      signal?.throwIfAborted();let source;
      try{source=await inspectHubSource(variant,{fetchImpl,signal,allowGatedMetadata:true});signal?.throwIfAborted();saveMetadata(variant,source);}catch(error){signal?.throwIfAborted();if(error.name==='AbortError'||error.code==='ABORT_ERR')throw error;saveMetadata(variant,{remoteStatus:error.code==='hf-gated'?'gated':'unavailable',checkedAt:now(),error:error.message});throw error;}
      const destinations=hubDestinations(ctx,catalogBundle,component),destination=destinationPath?hubOneTimeDestination(ctx,catalogBundle,component,destinationPath):destinationId?destinations.find(d=>d.id===destinationId):destinations[0];if(!destination)throw fail(409,'The selected model destination is no longer configured.','destination-changed');
      const targetDirectory=hubComponentDirectory(destination.path,component),snapshot=await inspectDownloadDirectory(targetDirectory),target=path.join(targetDirectory,variant.filename);let existing;
      const candidates=await owned.candidates(ctx,component,variant,index,signal);
      // A one-time folder is an explicit placement choice. Only a verified file
      // already at that exact target may satisfy it; another installed copy is
      // retained and does not silently replace the user's chosen destination.
      for(const found of candidates.filter(file=>file.configured&&(!destinationPath||pathKey(file.path)===pathKey(target))).sort((a,b)=>Number(b.match==='sha256')-Number(a.match==='sha256'))){
        if(found.sizeBytes!==source.sizeBytes||found.sha256&&found.sha256!==source.sha256)continue;
        const identity=await owned.verifyPath(found.path,source,signal,found);if(identity){existing={path:found.path,identity};break;}
      }
      const atTarget=await fs.lstat(target).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
      // A completed file at an explicitly routed destination can be recovered
      // without another transfer even before its loader path is connected.
      if(!existing&&atTarget){const identity=await owned.verifyPath(target,source,signal);if(identity)existing={path:target,identity};}
      if(!destinationPath&&!existing&&candidates.some(file=>!file.configured&&file.match==='sha256'))throw fail(409,'An identical model already exists outside the configured ComfyUI model paths: '+candidates.filter(file=>!file.configured&&file.match==='sha256').map(file=>file.path).join(', ')+'. Add its folder in Launcher before reviewing this download.','existing-outside-model-paths');
      if(!existing&&source.remoteStatus==='gated')throw Object.assign(fail(403,'This file requires Hugging Face access or a license agreement. Open its official page to obtain it.','hf-gated'),{sourceUrl:source.sourceUrl});
      if(!existing&&atTarget)throw fail(409,'A different file already uses this destination name: '+target+'. It will not be overwritten.','destination-conflict');
      const actual=existing?.path||target,configuredRoot=(ctx.folders[component.role]||[]).find(folder=>{const rel=path.relative(folder.path,actual);return rel!==''&&!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep);});
      files.push({componentId:component.id,variantId:variant.id,filename:variant.filename,role:component.role,...source,destination:actual,root:existing?path.dirname(existing.path):targetDirectory,loaderRoot:configuredRoot?.path||destination.loaderRoot,configured:!!configuredRoot,routingRule:destination.routingRule,family:destination.family,destinationId:destination.id,status:existing?'existing':'download',completedBytes:existing?source.sizeBytes:0});
      fileSnapshots.push({directory:snapshot,existing:existing||null});
    }
    const current=await context(chosen.environmentId,signal);if(current.fingerprint!==ctx.fingerprint)throw fail(409,'ComfyUI model paths changed during review. Review again.','review-stale');
    for(const snapshot of fileSnapshots){signal?.throwIfAborted();await assertDownloadDirectory(snapshot.directory);}
    signal?.throwIfAborted();
    for(const[id,value]of reviews)if(value.expiresAt<=clock()||reviews.size>=32)reviews.delete(id);
    const reviewId=randomUUID(),expiresAt=clock()+10*60*1000,request={environmentId:chosen.environmentId,bundleId:chosen.bundleId,files:chosen.files.map(f=>({componentId:f.component.id,variantId:f.variant.id,...(f.destinationPath?{destinationPath:f.destinationPath}:{destinationId:f.destinationId})}))};
    const result={reviewId,expiresAt:new Date(expiresAt).toISOString(),environmentId:chosen.environmentId,environmentName:ctx.environment.name,bundleId:chosen.bundleId,files,downloadSize:files.filter(f=>f.status==='download').reduce((n,f)=>n+f.sizeBytes,0),warnings:[...owned.summary(ctx,index).warnings,...(files.some(file=>!file.configured)?['These download folders will need to be connected to the selected ComfyUI installation. A running ComfyUI may need a restart; downloading does not restart it.']:[])]};
    reviews.set(reviewId,{...result,expiresAt,request,fileSnapshots,contextFingerprint:ctx.fingerprint,catalogId});return result;
  }
  async function unchanged(job,signal){if((await context(job.environmentId,signal)).fingerprint!==job.contextFingerprint||job.catalogId!==catalogId)throw fail(409,'The ComfyUI model paths or model catalog changed. Review the download again.','review-stale');}
  async function publishVerifiedAsset({environmentId,bundleId,file,target,root,signal,assertIdentity}){
    signal?.throwIfAborted();const published=await fs.lstat(target,{bigint:true});
    if(published.isSymbolicLink()||!published.isFile()||!assertIdentity(published))throw fail(409,'The published model changed before its verified hash could be shared.');
    const voicePackage=classifyVoiceModelFile(target);
    const roleEvidence=createVerifiedDownloadRoleEvidence({catalog,bundleId,componentId:file.componentId,variantId:file.variantId,sha256:file.sha256});
    const proof={path:target,root,role:file.role,loaderRoot:file.loaderRoot||root,configured:file.configured!==false,family:file.family,sha256:file.sha256,signature:statSignature(published),sizeBytes:Number(published.size),bundleId,componentId:file.componentId,variantId:file.variantId,...purposeCatalog.classify({hashStatus:'ready',hash:file.sha256}),roleEvidence,...(voicePackage?{domain:'voice',modelId:voicePackage.modelId,packagePath:voicePackage.packagePath,relativePath:voicePackage.relativePath,fileRole:voicePackage.role}:{})};
    await owned.verify(proof,signal);
    const result=await onFilesPublished({environmentId,files:[proof]});return typeof result==='string'?result:Array.isArray(result?.warnings)?result.warnings.join('\n'):result?.warning;
  }
  async function indexVerifiedFile(job,file,target,root,signal,assertIdentity){
    try{
      const warning=await publishVerifiedAsset({environmentId:job.environmentId,bundleId:job.bundleId,file,target,root,signal,assertIdentity});if(warning)job.warning=[job.warning,warning].filter(Boolean).join('\n');
    }catch(error){signal.throwIfAborted();if(error.name==='AbortError'||error.code==='ABORT_ERR')throw error;job.warning=[job.warning,'The file was verified and saved, but asset indexing needs another scan: '+error.message].filter(Boolean).join('\n');}
    save(job);
  }
  async function transfer(job,file,index,signal){
    await unchanged(job,signal);const planned=job.fileSnapshots[index];await assertDownloadDirectory(planned.directory);signal?.throwIfAborted();
    if(file.status==='existing'){
      const identity=await owned.verifyPath(file.destination,file,signal);if(!identity||!same(identity,planned.existing.identity))throw fail(409,'A previously verified existing model changed. Review the download again.','review-stale');
      // Reusing an exact file avoids another transfer, but it still needs the
      // same Assets registration as a download. Reviews remain read-only.
      await indexVerifiedFile(job,file,file.destination,path.dirname(file.destination),signal,info=>statSignature(info)===identity.signature);return;
    }
    if(file.status==='complete')return;
    const snapshot=await createDownloadDirectory(planned.directory);await assertDownloadDirectory(planned.directory);const root=await fs.realpath(snapshot.directory),target=path.join(root,file.filename);let temporary=path.join(root,'.awiw-'+job.id+'.part');
    if(await fs.lstat(target).catch(error=>{if(error.code==='ENOENT')return null;throw error;}))throw fail(409,'A file appeared at the destination. It was not overwritten.','destination-conflict');
    let handle,reader,response,idle;const timeout=new AbortController(),combined=AbortSignal.any([signal,timeout.signal]);
    const reset=()=>{clearTimeout(idle);idle=setTimeout(()=>timeout.abort(new Error('The official model download stopped responding.')),idleTimeoutMs);};
    const aborted=()=>{void reader?.cancel().catch(()=>{});};combined.addEventListener('abort',aborted,{once:true});
    try{
      const selected=await selectDownloadTransfer(getDownloadTransfer(),file.sizeBytes,aria2Options);
      file.status='running';file.completedBytes=0;job.currentFile=file.filename;job.transfer={engine:selected.engine};if(selected.warning)job.warning=[job.warning,selected.warning].filter(Boolean).join('\n');save(job);
      let verifiedStat;
      if(selected.engine==='aria2'){
        reset();const result=await downloadVerifiedAria2({job,root,target,sizeBytes:file.sizeBytes,sha256:file.sha256,transfer:selected,signal:combined,aria2Options,save,onTransferComplete:()=>clearTimeout(idle),
          assertDirectory:async()=>{await assertDownloadDirectory(snapshot);await unchanged(job,combined);},
          openResponse:({range,signal:rangeSignal})=>openHubDownload(file,{fetchImpl,signal:rangeSignal,range}),
          onProgress:progress=>{if(progress.receivedBytes>file.completedBytes)reset();file.completedBytes=progress.receivedBytes;job.completedBytes=job.files.reduce((n,f)=>n+f.completedBytes,0);save(job);}});
        temporary=result.temporary;verifiedStat=result.verifiedStat;clearTimeout(idle);
      }else{
      if(job.staging){await recoverDownloadStage(job,{discard:true});job.staging=null;job.resumeAvailable=false;}
      job.staging={root,path:temporary,rootIdentity:fileIdentity(await fs.stat(root,{bigint:true}))};save(job);
      reset();response=await openHubDownload(file,{fetchImpl,signal:combined});await assertDownloadDirectory(snapshot);await unchanged(job,combined);combined.throwIfAborted();
      handle=await fs.open(temporary,'wx',0o600);job.staging.fileIdentity=fileIdentity(await handle.stat({bigint:true}));save(job);await assertDownloadDirectory(snapshot);
      const hash=createHash('sha256');reader=response.body.getReader();let last=0;
      while(true){combined.throwIfAborted();const{done,value}=await reader.read();combined.throwIfAborted();if(done)break;reset();if(file.completedBytes+value.byteLength>file.sizeBytes)throw fail(409,'The download exceeded its verified file size.','hf-size-mismatch');await writeAll(handle,value,combined);hash.update(value);file.completedBytes+=value.byteLength;job.completedBytes=job.files.reduce((n,f)=>n+f.completedBytes,0);if(clock()-last>250){save(job);last=clock();}}
      if(file.completedBytes!==file.sizeBytes||hash.digest('hex')!==file.sha256)throw fail(409,'The model download did not match its verified size and SHA256.','hf-integrity');
      clearTimeout(idle);await handle.sync();verifiedStat=await handle.stat({bigint:true});job.staging.verifiedIdentity=fileIdentity(await handle.stat({bigint:true}));await handle.close();handle=null;
      }
      await assertDownloadDirectory(snapshot);await unchanged(job,combined);combined.throwIfAborted();
      const staged=await fs.lstat(temporary,{bigint:true});if(staged.isSymbolicLink()||statSignature(staged)!==statSignature(verifiedStat))throw fail(409,'The verified download stage changed before publication.','stage-changed');
      job.destination=target;job.verifiedDigest=file.sha256;save(job);
      // Atomic publication: a concurrent downloader can never be overwritten.
      await publishDownload(temporary,target,{identity:verifiedStat,rootIdentity:job.staging.rootIdentity,signal:combined,assertDirectory:()=>assertDownloadDirectory(snapshot)});file.destination=target;file.root=root;file.status='complete';save(job);await syncDirectory(root);await recoverDownloadStage(job);job.staging=null;job.verifiedDigest=null;job.destination=null;
      // Atomic publication changes ctime. The inode, content size and exact
      // nanosecond mtime must still match the verified staging bytes.
      await indexVerifiedFile(job,file,target,root,combined,info=>['dev','ino','size','mtimeNs'].every(key=>info[key]===verifiedStat[key]));
    }finally{clearTimeout(idle);combined.removeEventListener('abort',aborted);await reader?.cancel().catch(()=>{});if(!reader)await response?.body?.cancel().catch(()=>{});await handle?.close().catch(()=>{});const recovery=job.staging?await recoverDownloadStage(job):null;if(!recovery?.retained)job.staging=null;job.resumeAvailable=!!recovery?.retained;job.destination=null;job.verifiedDigest=null;}
  }
  async function finishPublication(job,signal){
    // Attaching an external loader root changes the saved Launcher context.
    // Do it once after every transfer, never between files in the same review.
    await unchanged(job,signal);
    const files=[];
    for(const file of job.files){
      const current=await owned.verifiedHash(file.destination);
      if(!current||current.sha256!==file.sha256||current.sizeBytes!==file.sizeBytes)throw fail(409,'A saved model changed before its loader connection was prepared. Review the files again.','review-stale');
      files.push({...current,role:file.role,loaderRoot:file.loaderRoot||file.root,configured:file.configured!==false,
        bundleId:job.bundleId,componentId:file.componentId,variantId:file.variantId,family:file.family});
    }
    try{
      const result=await onDownloadPublished({environmentId:job.environmentId,bundleId:job.bundleId,files,assertCurrent:()=>unchanged(job,signal)});
      signal.throwIfAborted();
      if(result){
        const warnings=typeof result==='string'?[result]:Array.isArray(result.warnings)?result.warnings:result.warning?[result.warning]:[];
        if(warnings.length)job.warning=[job.warning,...warnings].filter(Boolean).join('\n');
        const status=result.restartRequired?'restart-required':['connected','needs-connection','unchanged'].includes(result.connectionStatus)?result.connectionStatus:'unchanged';
        job.loaderConnection={status,restartRequired:result.restartRequired===true};
      }else if(files.some(file=>!file.configured)){
        job.loaderConnection={status:'needs-connection',restartRequired:false};
        job.warning=[job.warning,'The files were saved and registered. Connect their download folders in Launcher before using them for generation.'].filter(Boolean).join('\n');
      }
    }catch(error){
      signal.throwIfAborted();
      job.loaderConnection={status:'needs-connection',restartRequired:false};
      job.warning=[job.warning,'The files were saved and registered, but their loader paths need attention: '+error.message].filter(Boolean).join('\n');
    }
    save(job);
  }
  async function execute(job){const controller=new AbortController();controllers.set(job.id,controller);job.status='running';save(job);try{for(let i=0;i<job.files.length;i++){controller.signal.throwIfAborted();await transfer(job,job.files[i],i,controller.signal);}await finishPublication(job,controller.signal);if(job.staging){await recoverDownloadStage(job,{discard:true});job.staging=null;}job.resumeAvailable=false;job.stage='complete';job.status='complete';job.currentFile=null;}catch(error){job.status=closed?'interrupted':controller.signal.aborted?'canceled':'failed';job.error=closed?(job.resumeAvailable?'AWIW stopped. Retry resumes saved aria2 ranges.':'AWIW stopped. Retry restarts incomplete files.'):job.status==='canceled'?(job.resumeAvailable?'Canceled. Retry resumes saved aria2 ranges.':'Canceled. Retry restarts incomplete files.'):error.message;const file=job.files.find(f=>f.status==='running');if(file){file.status=job.status;file.error=job.error;}}finally{job.finishedAt=now();save(job);controllers.delete(job.id);for(const f of job.files)if(targets.get(pathKey(f.destination))===job.id)targets.delete(pathKey(f.destination));}}
  async function pump(){if(working||closed)return;working=true;try{while(!closed){const job=list().reverse().find(job=>job.status==='queued');if(!job)break;await execute(job);}}finally{working=false;}}
  function wake(){const task=Promise.resolve().then(pump);pending.add(task);void task.finally(()=>pending.delete(task));}
  async function start(body,signal,{environmentId,replayAccepted=false,resumeFrom}={}){
    exact(body,['reviewId']);
    if(environmentId!==undefined){await assertJobEnvironment(environmentId,signal);if(replayAccepted){const accepted=list().find(job=>job.reviewId===body.reviewId);if(accepted){if(accepted.environmentId!==environmentId)throw fail(404,'This Model Hub review was not found in the selected environment.');signal?.throwIfAborted();return publicJob(accepted);}}}
    const reviewed=reviews.get(body.reviewId);if(reviewed&&environmentId!==undefined&&reviewed.environmentId!==environmentId)throw fail(404,'This Model Hub review was not found in the selected environment.');if(!reviewed||reviewed.claimed||reviewed.expiresAt<=clock())throw fail(409,'Review the model files again before downloading.','review-required');
    reviewed.claimed=true;
    try{
    await unchanged({...reviewed,environmentId:reviewed.environmentId},signal);for(const snapshot of reviewed.fileSnapshots){signal?.throwIfAborted();await assertDownloadDirectory(snapshot.directory);}
    for(const file of reviewed.files)if(file.status==='download'&&targets.has(pathKey(file.destination)))throw fail(409,'A download already targets this filename.','download-busy');
    // Revalidate files that were already present while the review was open.
    for(let i=0;i<reviewed.files.length;i++){const f=reviewed.files[i],saved=reviewed.fileSnapshots[i].existing;if(saved){const identity=await owned.verifyPath(saved.path,f,signal);if(!identity||!same(identity,saved.identity))throw fail(409,'An existing model changed after review.','review-stale');}}
    signal?.throwIfAborted();for(const file of reviewed.files)if(file.status==='download'&&targets.has(pathKey(file.destination)))throw fail(409,'A download already targets this filename.','download-busy');
    const job={id:'job_'+randomUUID(),reviewId:body.reviewId,status:'queued',environmentId:reviewed.environmentId,environmentName:reviewed.environmentName,bundleId:reviewed.bundleId,bundleTitle:bundle(reviewed.bundleId).name,createdAt:now(),updatedAt:now(),finishedAt:null,currentFile:null,completedBytes:reviewed.files.reduce((n,f)=>n+(f.status==='existing'?f.sizeBytes:0),0),totalBytes:reviewed.files.reduce((n,f)=>n+f.sizeBytes,0),files:structuredClone(reviewed.files),error:'',warning:'',request:reviewed.request,fileSnapshots:reviewed.fileSnapshots,contextFingerprint:reviewed.contextFingerprint,catalogId};
    if(resumeFrom?.staging&&resumeFrom.resumeAvailable){job.staging=structuredClone(resumeFrom.staging);job.resumeAvailable=true;}
    for(const file of job.files)if(file.status==='download')targets.set(pathKey(file.destination),job.id);reviews.delete(body.reviewId);save(job);
    if(job.staging){resumeFrom.staging=null;resumeFrom.resumeAvailable=false;save(resumeFrom);}
    wake();return publicJob(job);
    }catch(error){reviewed.claimed=false;throw error;}
  }
  async function cancel(id){const job=getJob(id);if(terminal.has(job.status))return publicJob(job);const controller=controllers.get(id);if(controller){controller.abort();return publicJob({...job,status:'canceling'});}job.status='canceled';job.finishedAt=now();job.error='Canceled before download started.';save(job);for(const f of job.files)if(targets.get(pathKey(f.destination))===job.id)targets.delete(pathKey(f.destination));return publicJob(job);}
  // Retained aria2 ranges still require a fresh provider review and full SHA256.
  for(const job of list())if(!terminal.has(job.status)){
    await recoverAria2Resume(job);
    const recovered=await recoverDownloadStage(job);if(recovered.recovered){const file=job.files.find(f=>f.destination===job.destination);if(file){file.status='complete';file.completedBytes=file.sizeBytes;}}
    if(!recovered.retained)job.staging=null;job.resumeAvailable=!!recovered.retained;job.status='interrupted';job.finishedAt=now();job.error=job.resumeAvailable?'AWIW restarted. Retry rechecks official files and resumes saved aria2 ranges.':'AWIW restarted. Retry rechecks official files and restarts incomplete downloads.';save(job);
  }
  async function tracked(fn,requestSignal){if(closed)throw fail(503,'AWIW is shutting down.');requestSignal?.throwIfAborted();const controller=new AbortController(),id=randomUUID(),signal=requestSignal?AbortSignal.any([controller.signal,requestSignal]):controller.signal;controllers.set(id,controller);const task=Promise.resolve().then(()=>{signal.throwIfAborted();return fn(signal);});pending.add(task);try{return await task;}finally{controllers.delete(id);pending.delete(task);}}
  function stop(){if(closed)return;closed=true;for(const controller of controllers.values())controller.abort();}
  function assertAvailable(signal){if(closed)throw fail(503,'AWIW is shutting down.');signal?.throwIfAborted();}
  const operations = Object.freeze({
    getSummaryCatalog({environmentId,q='',family='',offset=0,limit=30,signal:requestSignal}={}) {
      return tracked(async signal => {
        const ctx=await context(environmentId,signal),needle=q.toLowerCase();
        const selected=bundles.filter(item=>(!family||item.family?.toLowerCase()===family.toLowerCase())&&(!needle||[item.id,item.name,item.family,item.summary].some(value=>typeof value==='string'&&value.toLowerCase().includes(needle)))),page=selected.slice(offset,offset+limit);
        const index=await inventories(ctx,{components:page.flatMap(item=>item.components)},signal);
        return {...hubCatalogContextSummary(ctx.environment,owned.summary(ctx,index)),items:await settleValues(page.map(async item=>hubBundleSummary(await describe(ctx,item,index,signal)))),total:selected.length,offset,limit,hasMore:offset+limit<selected.length};
      },requestSignal);
    },
    getCatalog({environmentId,signal:requestSignal}={}) {
      return tracked(async signal => {
        const ctx = await context(environmentId,signal);
        const index = await inventories(ctx,{components:bundles.flatMap(b=>b.components)},signal);
        return {environment:ctx.environment,
          bundles:await settleValues(bundles.map(b=>describe(ctx,b,index,signal))),
          inventory:owned.summary(ctx,index),jobs:jobs().filter(j=>j.environmentId===environmentId)};
      },requestSignal);
    },
    getBundle({environmentId,bundleId,signal:requestSignal}={}) {
      return tracked(async signal => describe(await context(environmentId,signal),bundle(bundleId),undefined,signal),requestSignal);
    },
    listJobs({environmentId,signal}={}) {
      assertAvailable(signal);
      return jobs().filter(job=>!environmentId||job.environmentId===environmentId);
    },
    listSummaryJobs({environmentId,status,reviewId,signal:requestSignal}={}) {
      return tracked(async signal=>{await assertJobEnvironment(environmentId,signal);return jobs().filter(job=>job.environmentId===environmentId&&(!status||job.status===status)&&(!reviewId||job.reviewId===reviewId));},requestSignal);
    },
    getScopedJob({environmentId,jobId,signal:requestSignal}={}) {
      return tracked(async signal=>{await assertJobEnvironment(environmentId,signal);return publicJob(scopedJob(jobId,environmentId));},requestSignal);
    },
    checkInventory(input,{signal}={}) {return tracked(current=>checkInventory(input,current),signal);},
    reviewDownload(input,{signal}={}) {return tracked(current=>review(input,current),signal);},
    readDownloadReview({environmentId,reviewId}) {
      const value=reviews.get(reviewId);
      if(!value||value.expiresAt<=clock()||value.claimed)throw fail(409,'This Model Hub review expired.');
      if(value.environmentId!==environmentId)throw fail(404,'This review belongs to another environment.');
      const {request,fileSnapshots,contextFingerprint,catalogId,...visible}=value;
      return structuredClone({...visible,expiresAt:new Date(value.expiresAt).toISOString()});
    },
    startDownload(input,{signal,environmentId,replayAccepted}={}) {return tracked(current=>start(input,current,{environmentId,replayAccepted}),signal);},
    cancelDownload(jobId,{signal,environmentId}={}) {return tracked(async current=>{if(environmentId!==undefined){await assertJobEnvironment(environmentId,current);scopedJob(jobId,environmentId);}current.throwIfAborted();return cancel(jobId);},signal);},
    retryDownload(jobId,{signal:requestSignal}={}) {
      return tracked(async signal => {
        const previous = getJob(jobId);
        if(!['failed','canceled','interrupted'].includes(previous.status))throw fail(409,'Only an incomplete download can be retried.');
        await unchanged(previous,signal);
        const next = await review(previous.request,signal);
        return start({reviewId:next.reviewId},signal,{resumeFrom:previous});
      },requestSignal);
    },
  });
  const handle = createComfyModelHubHttpHandler({operations,assertAvailable});
  return {
    operations,handle,
    verifiedHash:owned.verifiedHash,
    activityJobs:jobs,busy:id=>list().some(job=>(!id||job.environmentId===id)&&['queued','running'].includes(job.status)),
    stop,
    close(){stop();return closing??=Promise.allSettled([...pending]).then(()=>db.close());},
  };
}
