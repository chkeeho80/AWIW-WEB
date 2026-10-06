import {promises as fs, createReadStream, createWriteStream} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {createInflateRaw} from 'node:zlib';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {LOCAL_AI_CATALOG} from './local-ai-catalog.mjs';

const error = (code,message,statusCode=503) => Object.assign(new Error(message),{code,statusCode});
const stopped = () => error('generation-cancelled','Local AI work was cancelled.',499);
const inside = (root,target) => target===root || (!path.relative(root,target).startsWith('..')&&!path.isAbsolute(path.relative(root,target)));
const plain = value => value!==null&&typeof value==='object'&&!Array.isArray(value);
const identity = stat => ({size:stat.size,mtimeMs:stat.mtimeMs,ino:stat.ino});
const same = (a,b) => a&&b&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ino===b.ino;
const delay = (ms,signal) => new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(signal.reason||stopped());return;}
  const timer=setTimeout(done,ms);
  function done(){signal?.removeEventListener('abort',abort);resolve();}
  function abort(){clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(signal.reason||stopped());}
  signal?.addEventListener('abort',abort,{once:true});
});

export function validateLocalAiOutput(value,schema,location='$'){
  if(!plain(schema))throw error('invalid-schema','A JSON output schema is required.',400);
  if(schema.enum&&!schema.enum.some(item=>JSON.stringify(item)===JSON.stringify(value)))throw error('invalid-ai-output',`AI output ${location} is outside its allowed choices.`,422);
  const types=Array.isArray(schema.type)?schema.type:[schema.type];
  const matches=type=>type==='null'?value===null:type==='object'?plain(value):type==='array'?Array.isArray(value):type==='integer'?Number.isInteger(value):type==='number'?typeof value==='number'&&Number.isFinite(value):typeof value===type;
  if(schema.type&&!types.some(matches))throw error('invalid-ai-output',`AI output ${location} has an invalid type.`,422);
  if(plain(value)){
    for(const key of schema.required||[])if(!Object.hasOwn(value,key))throw error('invalid-ai-output',`AI output ${location}.${key} is missing.`,422);
    for(const [key,item] of Object.entries(value)){
      if(schema.properties?.[key])validateLocalAiOutput(item,schema.properties[key],`${location}.${key}`);
      else if(schema.additionalProperties===false)throw error('invalid-ai-output',`AI output ${location}.${key} is not expected.`,422);
    }
  }
  if(Array.isArray(value)){
    if(value.length<(schema.minItems??0)||value.length>(schema.maxItems??1000))throw error('invalid-ai-output',`AI output ${location} has an invalid item count.`,422);
    if(schema.items)value.forEach((item,index)=>validateLocalAiOutput(item,schema.items,`${location}[${index}]`));
  }
  if(typeof value==='string'&&(value.length<(schema.minLength??0)||value.length>(schema.maxLength??65536)))throw error('invalid-ai-output',`AI output ${location} has an invalid text length.`,422);
  if(typeof value==='number'&&(value<(schema.minimum??-Infinity)||value>(schema.maximum??Infinity)))throw error('invalid-ai-output',`AI output ${location} is out of range.`,422);
  return value;
}

async function availablePort(){
  const server=net.createServer();
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;
}

// ZIP extraction stays inside an exclusively created directory. A verified archive
// can never write links, absolute paths, parent traversals or an unlimited payload.
export async function extractLocalAiZip(archive,destination,{signal,maxBytes=3*1024**3,maxEntries=4096}={}){
  const handle=await fs.open(archive,'r');
  try{
    const stat=await handle.stat(),tailSize=Math.min(stat.size,65557),tail=Buffer.alloc(tailSize);
    await handle.read(tail,0,tailSize,stat.size-tailSize);
    let end=-1;for(let i=tail.length-22;i>=0;i--)if(tail.readUInt32LE(i)===0x06054b50&&i+22+tail.readUInt16LE(i+20)===tail.length){end=i;break;}
    if(end<0)throw error('invalid-runtime-archive','The AI runtime archive has no valid ZIP directory.');
    const count=tail.readUInt16LE(end+10),centralSize=tail.readUInt32LE(end+12),centralOffset=tail.readUInt32LE(end+16);
    if(tail.readUInt16LE(end+4)||tail.readUInt16LE(end+6)||count>maxEntries||count===65535||centralSize>16*1024**2||centralOffset+centralSize>stat.size)throw error('invalid-runtime-archive','The AI runtime archive exceeds its supported ZIP limits.');
    const central=Buffer.alloc(centralSize);await handle.read(central,0,centralSize,centralOffset);
    let cursor=0,total=0;const seen=new Set(),entries=[];
    for(let index=0;index<count;index++){
      if(cursor+46>central.length||central.readUInt32LE(cursor)!==0x02014b50)throw error('invalid-runtime-archive','The AI runtime ZIP directory is damaged.');
      const flags=central.readUInt16LE(cursor+8),method=central.readUInt16LE(cursor+10),compressed=central.readUInt32LE(cursor+20),size=central.readUInt32LE(cursor+24),nameLength=central.readUInt16LE(cursor+28),extra=central.readUInt16LE(cursor+30),comment=central.readUInt16LE(cursor+32),attributes=central.readUInt32LE(cursor+38),offset=central.readUInt32LE(cursor+42);
      const name=central.toString('utf8',cursor+46,cursor+46+nameLength).replaceAll('\\','/');cursor+=46+nameLength+extra+comment;
      const pieces=name.replace(/\/$/,'').split('/');
      if(cursor>central.length||!name||name.startsWith('/')||pieces.some(piece=>!piece||piece==='.'||piece==='..'||/[\x00-\x1f:]/.test(piece)||/[. ]$/.test(piece)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(piece))||((attributes>>>16)&0xf000)===0xa000||(flags&1)||![0,8].includes(method)||compressed===0xffffffff||size===0xffffffff)throw error('invalid-runtime-archive','The AI runtime archive contains an unsafe entry.');
      const target=path.resolve(destination,...pieces),key=target.toLowerCase();
      if(!inside(destination,target)||seen.has(key))throw error('invalid-runtime-archive','The AI runtime archive contains overlapping entries.');
      seen.add(key);total+=size;if(total>maxBytes)throw error('invalid-runtime-archive','The unpacked AI runtime is too large.');
      entries.push({name,target,method,compressed,size,offset});
    }
    for(const entry of entries){
      signal?.throwIfAborted();
      if(entry.name.endsWith('/')){await fs.mkdir(entry.target,{recursive:true});continue;}
      const local=Buffer.alloc(30);await handle.read(local,0,30,entry.offset);
      if(local.readUInt32LE(0)!==0x04034b50)throw error('invalid-runtime-archive','The AI runtime ZIP entry is damaged.');
      const start=entry.offset+30+local.readUInt16LE(26)+local.readUInt16LE(28);
      if(start+entry.compressed>centralOffset)throw error('invalid-runtime-archive','The AI runtime ZIP entry is truncated.');
      await fs.mkdir(path.dirname(entry.target),{recursive:true});
      if(entry.compressed===0){if(entry.size!==0)throw error('invalid-runtime-archive','The AI runtime ZIP entry is empty.');await fs.writeFile(entry.target,'',{flag:'wx'});continue;}
      let bytes=0;
      const limiter=new Transform({transform(chunk,encoding,callback){bytes+=chunk.length;callback(bytes>entry.size?error('invalid-runtime-archive','A ZIP entry exceeds its declared size.'):null,chunk);}});
      const input=createReadStream(archive,{fd:handle.fd,autoClose:false,start,end:start+entry.compressed-1});
      const streams=[input];if(entry.method===8)streams.push(createInflateRaw());streams.push(limiter,createWriteStream(entry.target,{flags:'wx',mode:0o700}));
      await pipeline(...streams,{signal});
      if(bytes!==entry.size)throw error('invalid-runtime-archive','A ZIP entry does not match its declared size.');
    }
  }finally{await handle.close();}
}

export async function createLocalAiRuntime({dataDir,runtimeRoot,catalog=LOCAL_AI_CATALOG,platform=process.platform,arch=process.arch,fetchImpl=fetch,spawnProcess=spawn,allocatePort=availablePort,extractArchive=extractLocalAiZip,startupTimeoutMs=180000,generationTimeoutMs=240000,downloadTimeoutMs=1800000,idleMs=120000,stopTimeoutMs=3000,killTimeoutMs=1000,executionManager=null,threads=Math.max(1,Math.min(8,os.availableParallelism()-1))}={}){
  if(!dataDir)throw error('local-ai-storage-required','Local AI requires an application data directory.',500);
  if(typeof runtimeRoot!=='string'||!path.isAbsolute(runtimeRoot))throw error('local-ai-runtime-required','Local AI requires an absolute application runtime directory.',500);
  const root=path.resolve(dataDir,'local-ai'),runtimesDir=path.resolve(runtimeRoot);
  if(inside(root,runtimesDir)||inside(runtimesDir,root))throw error('unsafe-ai-storage','AI runtime and user data directories must be separate.',403);
  async function createPrivateDirectory(folder){
    let current=path.parse(folder).root;
    for(const piece of path.relative(current,folder).split(path.sep).filter(Boolean)){
      current=path.join(current,piece);let stat=await fs.lstat(current).catch(cause=>{if(cause.code==='ENOENT')return null;throw cause;});
      if(!stat){await fs.mkdir(current).catch(cause=>{if(cause.code!=='EEXIST')throw cause;});stat=await fs.lstat(current);}
      if(!stat.isDirectory()||stat.isSymbolicLink()||await fs.realpath(current)!==current)throw error('unsafe-ai-storage','AI storage directories must not use symbolic links.',403);
    }
  }
  await createPrivateDirectory(root);await createPrivateDirectory(runtimesDir);
  const runtimeSpec=catalog.runtimes[`${platform}-${arch}`]||null;
  // Engine binaries and transient downloads belong to the application runtime.
  // Model weights, verified installation receipts and preferences remain data.
  const downloads=path.join(runtimesDir,'downloads'),modelsDir=path.join(root,'models'),receiptPath=path.join(root,'installed.json'),preferencesPath=path.join(root,'preferences.json');
  for(const folder of [downloads,modelsDir])await createPrivateDirectory(folder);
  await assertPrivate(receiptPath);
  let receipts={models:{},runtimes:{}};try{const value=JSON.parse(await fs.readFile(receiptPath,'utf8'));if(plain(value)&&plain(value.models)){receipts=value;receipts.runtimes||={};if(value.runtime)receipts.runtimes[value.runtime.id]=value.runtime;}}catch{}
  let closed=false,closing=null,preparationTask=null,preparationController=null,preferencesTask=null,phase='idle',lastError='',active=null,idleTimer=null,running=null,queued=0,stoppingTask=null,fallbackReason='';
  let preparation={status:'idle',current:'',downloadedBytes:0,totalBytes:0,error:'',startedAt:null,completedAt:null};
  const queue=[],activeControllers=new Set();
  const processOwners=new Map();
  const modelSpec=id=>catalog.models.find(model=>model.id===id);
  function validatePair(modelIds){
    if(!Array.isArray(modelIds)||modelIds.length!==2||new Set(modelIds).size!==2||modelIds.some(id=>typeof id!=='string'||!modelSpec(id)))throw error('invalid-model-selection','Choose two different models from the supported local AI catalog.',400);
    const families=modelIds.map(id=>String(modelSpec(id).family||id).trim().toLowerCase());
    if(families[0]===families[1])throw error('same-model-family','Choose two models from different model families.',400);
    return [...modelIds];
  }
  let selectedModelIds=validatePair(catalog.defaultModelIds);
  const modelPath=model=>path.join(modelsDir,model.id+'.gguf');
  const runtimeDir=(spec=runtimeSpec)=>path.join(runtimesDir,spec.id);
  const assertOpen=()=>{if(closed)throw error('local-ai-closed','The local AI service is stopped.');};
  async function assertPrivate(target){
    const resolved=path.resolve(target),base=inside(root,resolved)?root:inside(runtimesDir,resolved)?runtimesDir:null;
    if(!base||await fs.realpath(base)!==base||(await fs.lstat(base)).isSymbolicLink())throw error('unsafe-ai-storage','The AI storage location changed.',403);
    let current=base;for(const piece of path.relative(base,resolved).split(path.sep).filter(Boolean)){current=path.join(current,piece);const stat=await fs.lstat(current).catch(e=>{if(e.code==='ENOENT')return null;throw e;});if(stat?.isSymbolicLink())throw error('unsafe-ai-storage','The AI storage path contains a symbolic link.',403);}
  }
  await assertPrivate(preferencesPath);
  try{const saved=JSON.parse(await fs.readFile(preferencesPath,'utf8'));if(plain(saved))selectedModelIds=validatePair(saved.modelIds);}catch{}
  async function setPreferences({modelIds}={}){
    assertOpen();const selected=validatePair(modelIds);
    if(preferencesTask||preparationTask||running||queue.length)throw error('local-ai-busy','Wait for local AI work to finish before changing models.',409);
    preferencesTask=(async()=>{
      await assertPrivate(preferencesPath);const temporary=preferencesPath+'.'+randomUUID()+'.tmp';
      try{await fs.writeFile(temporary,JSON.stringify({version:1,modelIds:selected}),{flag:'wx',mode:0o600});await fs.rename(temporary,preferencesPath);selectedModelIds=selected;lastError='';}
      finally{await fs.unlink(temporary).catch(cause=>{if(cause.code!=='ENOENT')throw cause;});}
    })();
    try{await preferencesTask;}finally{preferencesTask=null;}
    return status();
  }
  async function persist(){await assertPrivate(receiptPath);const temporary=receiptPath+'.'+randomUUID()+'.tmp';await fs.writeFile(temporary,JSON.stringify(receipts),{flag:'wx',mode:0o600});await fs.rename(temporary,receiptPath);}
  async function installedModel(model){await assertPrivate(modelPath(model));const stat=await fs.lstat(modelPath(model)).catch(()=>null),record=receipts.models[model.id];return Boolean(stat?.isFile()&&record?.sha256===model.sha256&&same(identity(stat),record.identity));}
  async function installedRuntime(spec=runtimeSpec){
    const receipt=receipts.runtimes[spec?.id];
    if(!spec||receipt?.sha256!==spec.sha256)return false;
    const executable=path.resolve(runtimeDir(spec),spec.executable);if(!inside(runtimeDir(spec),executable))return false;
    await assertPrivate(executable);const stat=await fs.lstat(executable).catch(()=>null);return Boolean(stat?.isFile()&&same(identity(stat),receipt.identity));
  }
  async function status(){
    const models=await Promise.all(catalog.models.map(async model=>({id:model.id,name:model.name,family:model.family||model.id,bytes:model.bytes,installed:await installedModel(model),default:selectedModelIds.includes(model.id),selected:selectedModelIds.includes(model.id),license:model.license,licenseUrl:model.licenseUrl,context:model.context||8192,vision:model.projector?{bytes:model.projector.bytes,installed:await installedModel(model.projector)}:null})));
    const runtimeInstalled=await installedRuntime(),fallbackInstalled=runtimeSpec?.fallback?await installedRuntime(runtimeSpec.fallback):false,ready=!preferencesTask&&!preparationTask&&(runtimeInstalled||fallbackInstalled)&&selectedModelIds.every(id=>models.some(model=>model.id===id&&model.installed));
    return {status:closed?'stopped':!runtimeSpec?'unsupported':preparation.status==='running'?'preparing':running?'running':lastError?'error':ready?'ready':'not-prepared',phase,ready,supported:Boolean(runtimeSpec),defaultModelIds:[...selectedModelIds],selectedModelIds:[...selectedModelIds],models,runtime:{id:runtimeSpec?.id||null,version:runtimeSpec?.version||null,installed:runtimeInstalled,bytes:(runtimeSpec?.bytes||0)+(runtimeSpec?.fallback?.bytes||0),backend:active?.acceleration||runtimeSpec?.acceleration||'cpu',fallbackInstalled,fallbackReason,platform:`${platform}-${arch}`},preparation:{...preparation},activeModelId:active?.modelId||null,queued,error:lastError};
  }
  async function digestFile(filename,signal){const hash=createHash('sha256');for await(const chunk of createReadStream(filename)){signal?.throwIfAborted();hash.update(chunk);}return hash.digest('hex');}
  function validateSpec(spec){if(!spec||!/^[a-z0-9][a-z0-9._-]{0,100}$/i.test(spec.id)||!/^https:\/\//.test(spec.url)||!/^[a-f0-9]{64}$/i.test(spec.sha256)||!Number.isSafeInteger(spec.bytes)||spec.bytes<1)throw error('invalid-ai-catalog','The local AI package manifest is incomplete.',500);}
  async function download(spec,signal){
    validateSpec(spec);const target=path.join(downloads,spec.id+'.download'),partial=target+'.part';await assertPrivate(target);await assertPrivate(partial);
    const valid=await fs.lstat(target).catch(()=>null);
    if(valid?.isFile()&&valid.size===spec.bytes&&await digestFile(target,signal)===spec.sha256){preparation.downloadedBytes+=spec.bytes;return target;}
    if(valid)await fs.unlink(target);
    let offset=(await fs.lstat(partial).catch(()=>null))?.size||0;
    if(offset>spec.bytes){await fs.unlink(partial);offset=0;}
    if(offset<spec.bytes){
      const response=await fetchImpl(spec.url,{headers:offset?{Range:`bytes=${offset}-`}:{},signal:AbortSignal.any([signal,AbortSignal.timeout(downloadTimeoutMs)]),redirect:'follow'});
      if(!response.ok){await response.body?.cancel();throw error('ai-download-failed',`Downloading ${spec.name||spec.id} failed (HTTP ${response.status}).`);}
      if(offset&&response.status===206){const range=response.headers.get('content-range');if(range!==`bytes ${offset}-${spec.bytes-1}/${spec.bytes}`){await response.body?.cancel();throw error('ai-download-range-invalid','The AI download returned an unexpected byte range.');}}
      else if(response.status===200)offset=0;
      else {await response.body?.cancel();throw error('ai-download-range-invalid','The AI download returned an unexpected response.');}
      const length=response.headers.get('content-length');if(length&&Number(length)!==spec.bytes-offset){await response.body?.cancel();throw error('ai-download-size-invalid','The AI download has an unexpected file size.');}
      await assertPrivate(partial);const handle=await fs.open(partial,offset?'a':'w',0o600);let received=offset;const before=preparation.downloadedBytes;preparation.downloadedBytes=before+offset;
      try{
        if(!response.body)throw error('ai-download-failed','The AI download has no response body.');
        for await(const chunk of response.body){signal.throwIfAborted();received+=chunk.length;if(received>spec.bytes)throw error('ai-download-size-invalid','The AI download exceeds its expected size.');let position=0;while(position<chunk.length){const {bytesWritten}=await handle.write(chunk,position,chunk.length-position,null);if(!bytesWritten)throw error('ai-download-write-failed','The AI download could not be saved.');position+=bytesWritten;}preparation.downloadedBytes=before+received;}
        await handle.sync();
      }finally{await handle.close();}
      if(received!==spec.bytes)throw error('ai-download-size-invalid','The AI download was incomplete. Retry to resume it.');
    }else preparation.downloadedBytes+=offset;
    phase='verifying';if(await digestFile(partial,signal)!==spec.sha256){await fs.unlink(partial);throw error('ai-download-hash-invalid','The AI package checksum did not match. Retry to download a fresh copy.');}
    await assertPrivate(target);await fs.rename(partial,target);return target;
  }
  async function prepare({modelIds=selectedModelIds,visionModelId=null}={}){
    assertOpen();if(!runtimeSpec)throw error('unsupported-platform','Managed local AI is not yet packaged for this operating system.',422);
    const pair=validatePair(modelIds);
    if(pair.some((id,index)=>id!==selectedModelIds[index]))throw error('model-selection-changed','Save the selected model pair before preparing it.',409);
    const visionModel=visionModelId?modelSpec(visionModelId):null;
    if(visionModelId&&!visionModel?.projector)throw error('vision-model-required','Choose a supported image analysis model.',400);
    if(preferencesTask||running||queue.length)throw error('local-ai-busy','Wait for local AI work to finish before preparing models.',409);
    if(preparationTask)return status();
    const controller=new AbortController();preparationController=controller;const signal=controller.signal;
    preparation={status:'running',current:'',downloadedBytes:0,totalBytes:0,error:'',startedAt:new Date().toISOString(),completedAt:null};phase='preparing';lastError='';
    preparationTask=(async()=>{
      const wanted=[...modelIds.map(modelSpec),...(visionModel?[visionModel,visionModel.projector]:[])].filter((model,index,all)=>all.findIndex(m=>m.id===model.id)===index),neededRuntimes=[],needed=[];
      for(const spec of [runtimeSpec,runtimeSpec.fallback].filter(Boolean))if(!await installedRuntime(spec))neededRuntimes.push(spec);
      for(const model of wanted)if(!await installedModel(model))needed.push(model);
      preparation.totalBytes=neededRuntimes.reduce((sum,spec)=>sum+spec.bytes,0)+needed.reduce((sum,model)=>sum+model.bytes,0);
      for(const spec of neededRuntimes){
        preparation.current=spec.id;phase='downloading';const archive=await download(spec,signal);signal.throwIfAborted();phase='installing';
        await assertPrivate(runtimesDir);const temporary=path.join(runtimesDir,spec.id+'.'+randomUUID()+'.staging');await fs.mkdir(temporary);
        try{
          await extractArchive(archive,temporary,{signal});signal.throwIfAborted();const executable=path.resolve(temporary,spec.executable);
          if(!inside(temporary,executable)||(await fs.lstat(executable)).isSymbolicLink()||!(await fs.stat(executable)).isFile())throw error('invalid-runtime-archive','The AI runtime archive does not contain its expected executable.');
          const target=runtimeDir(spec);await assertPrivate(target);if(await fs.lstat(target).catch(()=>null))await fs.rm(target,{recursive:true});await fs.rename(temporary,target);
          receipts.runtimes[spec.id]={id:spec.id,sha256:spec.sha256,identity:identity(await fs.stat(path.join(target,spec.executable)))};await persist();await fs.unlink(archive);
        }finally{await assertPrivate(temporary);await fs.rm(temporary,{recursive:true,force:true});}
      }
      for(const model of needed){
        preparation.current=model.id;phase='downloading';const file=await download(model,signal);signal.throwIfAborted();const target=modelPath(model);await assertPrivate(target);
        await fs.rename(file,target);receipts.models[model.id]={sha256:model.sha256,identity:identity(await fs.stat(target))};await persist();
      }
      preparation.status='complete';phase='idle';preparation.current='';
    })().catch(cause=>{preparation.status=signal.aborted?'cancelled':'error';preparation.error=signal.aborted?'':String(cause.message||cause);lastError=preparation.error;phase='idle';}).finally(()=>{preparation.completedAt=new Date().toISOString();preparationTask=null;preparationController=null;});
    return status();
  }
  async function cancelPreparation(){preparationController?.abort(stopped());await preparationTask;return status();}
  function finishProcess(owned,status='complete'){
    if(owned.exited)return;
    owned.exited=true;owned.outcome=status;owned.resolveExit?.();
    if(active===owned)active=null;
    if(owned.lease){owned.releaseTask=owned.lease.release({status});owned.releaseTask.catch(cause=>{lastError=String(cause.message||cause);});}
    for(const [id,item] of processOwners){if(processOwners.size<=500)break;if(item.exited&&item!==owned)processOwners.delete(id);}
  }
  async function stopProcess(){
    if(stoppingTask)return stoppingTask;
    clearTimeout(idleTimer);idleTimer=null;const owned=active;
    if(!owned){await Promise.all([...processOwners.values()].filter(item=>item.exited&&item.releaseTask).map(item=>item.releaseTask));return;}
    const waitExit=ms=>new Promise(resolve=>{const timer=setTimeout(resolve,ms);owned.done.then(()=>{clearTimeout(timer);resolve();});});
    stoppingTask=(async()=>{owned.stopping=true;owned.child.kill('SIGTERM');await waitExit(stopTimeoutMs);
      if(!owned.exited){owned.child.kill('SIGKILL');await waitExit(killTimeoutMs);}
      if(!owned.exited)throw error('local-ai-stop-unconfirmed','The owned local AI process has not confirmed shutdown. Its execution resources remain reserved.',409);
      await owned.releaseTask;
    })().finally(()=>{stoppingTask=null;});return stoppingTask;
  }
  async function ensureProcess(model,signal,vision=false,cpuOnly=false){
    clearTimeout(idleTimer);idleTimer=null;if(active?.modelId===model.id&&active.vision===vision&&active.cpuOnly===cpuOnly&&!active.exited&&!active.stopping)return active;
    await stopProcess();signal.throwIfAborted();if(!await installedRuntime()&&!(runtimeSpec?.fallback&&await installedRuntime(runtimeSpec.fallback)))throw error('local-ai-not-installed','Prepare the local AI engine before creating candidates.',409);
    if(!await installedModel(model))throw error('model-not-installed','Prepare this local AI model before creating candidates.',409);
    if(vision&&(!model.projector||!await installedModel(model.projector)))throw error('vision-not-installed','Prepare image analysis before using reference images.',409);
    const specs=[];for(const spec of [runtimeSpec,runtimeSpec?.fallback].filter(Boolean))if(await installedRuntime(spec))specs.push(spec);
    if(cpuOnly)specs.sort((a,b)=>Number(b.acceleration==='cpu')-Number(a.acceleration==='cpu'));
    for(let index=0;index<specs.length;index++){
      try{return await launch(model,specs[index],signal,vision,cpuOnly);}
      catch(cause){if(signal.aborted||cause.code==='local-ai-stop-unconfirmed'||cause.code?.startsWith('execution_')||index===specs.length-1)throw cause;fallbackReason='GPU engine unavailable; using the CPU engine. '+String(cause.message||cause).slice(0,400);}
    }
  }
  async function launch(model,spec,signal,vision=false,cpuOnly=false){
    const port=await allocatePort(),key=randomBytes(32).toString('hex'),executable=path.join(runtimeDir(spec),spec.executable);
    await assertPrivate(executable);await assertPrivate(modelPath(model));signal.throwIfAborted();phase='loading-model';
    // Engine-side sleep releases the loaded model even if the parent is killed
    // before its normal idle shutdown. It does not terminate an orphan process.
    const args=['--model',modelPath(model),'--alias',model.id,'--host','127.0.0.1','--port',String(port),'--api-key',key,'--ctx-size',String(Math.min(16384,model.context||8192)),'--threads',String(threads),'--parallel','1','--cache-ram','256','--sleep-idle-seconds',String(Math.max(1,Math.ceil(idleMs/1000))),'--no-context-shift','--cors-origins','http://127.0.0.1','--n-gpu-layers',!cpuOnly&&spec.acceleration&&spec.acceleration!=='cpu'?'99':'0','--jinja','--no-webui',...(model.extraArgs||[])];
    if(vision){await assertPrivate(modelPath(model.projector));args.push('--mmproj',modelPath(model.projector),'--image-max-tokens','768');if(cpuOnly||spec.acceleration==='cpu')args.push('--no-mmproj-offload');}
    // User-wide llama.cpp environment settings must not enable tools, remote
    // model downloads, wider listeners or other unrelated server capabilities.
    const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.toUpperCase().startsWith('LLAMA_ARG_')));
    const usesGpu=!cpuOnly&&spec.acceleration&&spec.acceleration!=='cpu',environmentId=usesGpu?'gpu':'cpu';
    const lease=executionManager?await executionManager.acquire({adapterId:'local-ai',environmentId,consumer:'local-ai-runtime',kind:'worker'}):null;
    const owned={id:randomUUID(),child:null,lease,environmentId,resourceKeys:lease?.environment.resourceKeys||[...(usesGpu?['gpu:local']:[]),'local-ai:process'],modelId:model.id,vision,cpuOnly,acceleration:cpuOnly?'cpu':spec.acceleration||'cpu',url:`http://127.0.0.1:${port}`,key,exited:false,stopping:false,log:'',spawnError:null};
    owned.done=new Promise(resolve=>{owned.resolveExit=resolve;});processOwners.set(owned.id,owned);
    try{
      // Durable reservation/owner precede spawn. A crash leaves unknown work
      // reserved; a later runtime never adopts or kills an old PID.
      await lease?.attachOwner({kind:'local-ai-process',id:owned.id});signal.throwIfAborted();assertOpen();
      const child=spawnProcess(executable,args,{cwd:runtimeDir(spec),env,stdio:['ignore','pipe','pipe'],shell:false,windowsHide:true});owned.child=child;
      child.once('error',cause=>{owned.spawnError=cause;if(!child.pid)finishProcess(owned,'failed');});
      child.once('close',code=>finishProcess(owned,code&& !owned.stopping?'failed':'complete'));
      const log=chunk=>{owned.log=(owned.log+chunk.toString('utf8')).slice(-4096);};child.stdout?.on('data',log);child.stderr?.on('data',log);active=owned;
    }catch(cause){if(!owned.child){finishProcess(owned,'failed');await owned.releaseTask;}throw cause;}
    const start=Date.now();
    try{
      while(Date.now()-start<startupTimeoutMs){
        signal.throwIfAborted();if(owned.exited||owned.spawnError)throw error('local-ai-start-failed','The local AI engine could not start. '+(owned.spawnError?.message||owned.log.slice(-1800)));
        try{const response=await fetchImpl(owned.url+'/health',{headers:{Authorization:`Bearer ${key}`},signal:AbortSignal.any([signal,AbortSignal.timeout(1500)])});const healthy=response.ok;await response.body?.cancel();if(healthy&&!owned.exited)return owned;}catch(cause){if(signal.aborted)throw cause;}
        await delay(150,signal);
      }
      throw error('local-ai-start-timeout','Loading the local AI model exceeded its time limit.');
    }catch(cause){await stopProcess();await owned.releaseTask;throw cause;}
  }
  async function readCompletion(response,signal){
    let content='',wireBytes=0;
    if(!response.headers.get('content-type')?.includes('text/event-stream')){
      const reader=response.body,decoder=new TextDecoder();let body='';for await(const chunk of reader){signal.throwIfAborted();wireBytes+=chunk.length;if(wireBytes>1024*1024)throw error('ai-output-too-large','The AI response exceeded its output limit.',422);body+=decoder.decode(chunk,{stream:true});}
      const payload=JSON.parse(body+decoder.decode());if(payload.choices?.[0]?.finish_reason==='length')throw error('ai-output-truncated','The AI answer reached its token limit. Try a shorter request.',422);return payload.choices?.[0]?.message?.content||'';
    }
    let buffer='';const decoder=new TextDecoder();
    const consume=line=>{
      if(!line.startsWith('data:'))return;const data=line.slice(5).trim();if(!data||data==='[DONE]')return;
      const event=JSON.parse(data);if(event.error)throw error('ai-generation-failed',String(event.error.message||'Local AI generation failed.'));
      const choice=event.choices?.[0];if(choice?.finish_reason==='length')throw error('ai-output-truncated','The AI answer reached its token limit. Try a shorter request.',422);
      content+=choice?.delta?.content||'';
    };
    for await(const chunk of response.body){signal.throwIfAborted();wireBytes+=chunk.length;if(wireBytes>2*1024*1024)throw error('ai-output-too-large','The AI response exceeded its output limit.',422);buffer+=decoder.decode(chunk,{stream:true});let line;while((line=buffer.indexOf('\n'))>=0){consume(buffer.slice(0,line).trimEnd());buffer=buffer.slice(line+1);}if(content.length>131072)throw error('ai-output-too-large','The AI response exceeded its text limit.',422);}
    buffer+=decoder.decode();if(buffer.trim())consume(buffer.trim());return content;
  }
  async function engineJson(owned,endpoint,body,signal){
    const response=await fetchImpl(owned.url+endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${owned.key}`},body:JSON.stringify(body),signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
    let text='',bytes=0;const decoder=new TextDecoder();
    for await(const chunk of response.body){signal.throwIfAborted();bytes+=chunk.length;if(bytes>1024*1024)throw error('invalid-engine-response','The local AI engine response is too large.');text+=decoder.decode(chunk,{stream:true});}
    text+=decoder.decode();let result;try{result=JSON.parse(text);}catch{throw error('invalid-engine-response','The local AI engine returned an unreadable response.');}
    if(!response.ok)throw error('ai-request-invalid','The local AI engine could not prepare this request. '+String(result.error?.message||result.message||`HTTP ${response.status}`).slice(0,800),400);
    return result;
  }
  async function checkContext(owned,model,request,signal){
    // Tokenize text separately and reserve the capped vision-token budget. Image
    // bytes must not be treated as text by the template/tokenizer preflight.
    const imageCount=request.messages.reduce((n,m)=>n+(Array.isArray(m.content)?m.content.filter(p=>p.type==='image_url').length:0),0);
    const textRequest={...request,messages:request.messages.map(m=>({...m,content:Array.isArray(m.content)?m.content.filter(p=>p.type==='text').map(p=>p.text).join('\n'):m.content}))};
    const rendered=await engineJson(owned,'/apply-template',textRequest,signal);
    if(typeof rendered.prompt!=='string')throw error('invalid-engine-response','The local AI engine could not render the conversation.');
    const tokenized=await engineJson(owned,'/tokenize',{content:rendered.prompt,add_special:true,parse_special:true},signal);
    if(!Array.isArray(tokenized.tokens))throw error('invalid-engine-response','The local AI engine could not measure the conversation.');
    const context=Math.min(16384,model.context||8192);
    if(tokenized.tokens.length+imageCount*1024+request.max_tokens+32>context)throw error('ai-context-too-large',`This request exceeds the ${context}-token context budget. Shorten the topic or materials. Nothing was truncated.`,400);
  }
  function pump(){
    if(running||closed)return;const job=queue.shift();queued=queue.length;if(!job)return;
    job.removeAbort?.();
    running=Promise.resolve().then(job.work).then(job.resolve,job.reject).finally(()=>{running=null;phase='idle';pump();if(!running&&!closed&&active){idleTimer=setTimeout(()=>{stopProcess().catch(()=>{});},idleMs);idleTimer.unref?.();}});
  }
  function generate({modelId,messages,schema,maxTokens=2048,signal,cpuOnly=false,unloadAfter=false,beforeLoad}={}){
    let vision=false;
    try{assertOpen();if(!modelSpec(modelId))throw error('invalid-model-selection','Select a supported local AI model.',400);
      if(preferencesTask||preparationTask)throw error('local-ai-busy','Wait for local AI preparation or model selection to finish.',409);
      if(typeof cpuOnly!=='boolean'||typeof unloadAfter!=='boolean')throw error('invalid-ai-execution','Use valid local AI execution options.',400);
      if(beforeLoad!==undefined&&typeof beforeLoad!=='function')throw error('invalid-ai-execution','Use a valid local AI preflight callback.',400);
      if(!Array.isArray(messages)||!messages.length||messages.length>24)throw error('invalid-ai-messages','The AI input is invalid.',400);
      let textBytes=0,imageCount=0;
      for(const message of messages){
        if(!['system','user','assistant'].includes(message.role))throw error('invalid-ai-messages','Invalid message role.',400);
        if(typeof message.content==='string'){textBytes+=Buffer.byteLength(message.content);continue;}
        if(message.role!=='user'||!Array.isArray(message.content)||!message.content.length||message.content.length>8)throw error('invalid-ai-messages','Invalid image message.',400);
        for(const part of message.content){
          if(part?.type==='text'&&typeof part.text==='string'){textBytes+=Buffer.byteLength(part.text);continue;}
          if(part?.type!=='image_url'||typeof part.image_url?.url!=='string'||part.image_url.url.length>3*1024*1024||!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(part.image_url.url))throw error('invalid-ai-messages','Only bounded local image data is accepted.',400);
          imageCount++;
        }
      }
      vision=imageCount>0;
      if(textBytes>65536||imageCount>6)throw error('invalid-ai-messages','The AI input is too large.',400);
      if(vision&&!modelSpec(modelId).projector)throw error('vision-model-required','This text model cannot analyze images.',400);
      if(!plain(schema)||JSON.stringify(schema).length>16384)throw error('invalid-schema','The AI output schema is invalid.',400);
      if(signal?.aborted)throw stopped();if(queue.length>=12)throw error('local-ai-busy','Too many local AI tasks are waiting.',429);
    }catch(cause){return Promise.reject(cause);}
    return new Promise((resolve,reject)=>{
      const job={resolve,reject,work:async()=>{
        signal?.throwIfAborted();const controller=new AbortController();activeControllers.add(controller);
        const timeout=AbortSignal.timeout(generationTimeoutMs),combined=AbortSignal.any([controller.signal,timeout,...(signal?[signal]:[])]);lastError='';
        const abort=()=>{stopProcess().catch(()=>{});};combined.addEventListener('abort',abort,{once:true});
        try{
          const model=modelSpec(modelId);await beforeLoad?.({modelId:model.id,modelBytes:model.bytes,signal:combined});combined.throwIfAborted();
          const owned=await ensureProcess(model,combined,vision,cpuOnly);combined.throwIfAborted();phase='generating';
          const preparedMessages=messages.map(message=>({...message}));
          if(model.extraSystemInstruction){const system=preparedMessages.find(message=>message.role==='system');if(system)system.content+='\n'+model.extraSystemInstruction;else preparedMessages.unshift({role:'system',content:model.extraSystemInstruction});}
          const request={model:model.id,messages:preparedMessages,stream:true,max_tokens:Math.max(128,Math.min(4096,Number(maxTokens)||2048)),temperature:model.generation?.temperature??0.7,...(model.generation||{}),response_format:{type:'json_schema',json_schema:{name:'awiw_result',strict:true,schema}}};
          await checkContext(owned,model,request,combined);
          const response=await fetchImpl(owned.url+'/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${owned.key}`},body:JSON.stringify(request),signal:combined});
          if(!response.ok){let detail='';try{const reader=response.body.getReader(),decoder=new TextDecoder();let size=0;while(size<8192){const {done,value}=await reader.read();if(done)break;size+=value.length;detail+=decoder.decode(value,{stream:true});}await reader.cancel();}catch{}
            const context=/context|too many tokens|exceed.*token/i.test(detail);throw error(context?'ai-context-too-large':'ai-generation-failed',context?'This request exceeds the local model context window. Shorten the input; nothing was truncated.':`The local AI engine rejected the request (HTTP ${response.status}). ${detail.slice(0,600)}`,context?400:503);
          }
          const content=await readCompletion(response,combined);combined.throwIfAborted();let value;try{value=JSON.parse(content);}catch{throw error('invalid-ai-output','The local AI model returned invalid structured output.',422);}return validateLocalAiOutput(value,schema);
        }catch(cause){
          if(combined.aborted){await stopProcess();if(timeout.aborted&&!signal?.aborted&&!controller.signal.aborted)throw error('ai-generation-timeout','The local AI request exceeded its time limit.',408);throw stopped();}
          lastError=String(cause.message||cause);throw cause;
        }finally{combined.removeEventListener('abort',abort);activeControllers.delete(controller);if(unloadAfter)await stopProcess();}
      }};
      const abortQueued=()=>{const index=queue.indexOf(job);if(index<0)return;queue.splice(index,1);queued=queue.length;signal?.removeEventListener('abort',abortQueued);reject(stopped());};
      job.removeAbort=()=>signal?.removeEventListener('abort',abortQueued);signal?.addEventListener('abort',abortQueued,{once:true});queue.push(job);queued=queue.length;pump();
    });
  }
  async function close(){
    if(closing)return closing;closed=true;clearTimeout(idleTimer);preparationController?.abort(stopped());for(const controller of activeControllers)controller.abort(stopped());for(const job of queue.splice(0)){job.removeAbort?.();job.reject(stopped());}queued=0;
    closing=(async()=>{await Promise.allSettled([preparationTask,preferencesTask,running,stopProcess()]);})();return closing;
  }
  const execution={
    async environments(){
      if(!runtimeSpec)return[];
      const cpuSpec=runtimeSpec.acceleration==='cpu'?runtimeSpec:runtimeSpec.fallback?.acceleration==='cpu'?runtimeSpec.fallback:runtimeSpec;
      const rows=[['cpu',cpuSpec,false],...(runtimeSpec.acceleration&&runtimeSpec.acceleration!=='cpu'?[['gpu',runtimeSpec,true]]:[])];
      return rows.map(([id,spec,gpu])=>({id,name:gpu?'Local AI · GPU':'Local AI · CPU',root:runtimeDir(spec),ownership:'internal',defaultEligible:false,
        identity:createHash('sha256').update(JSON.stringify([root,id,spec.id,spec.sha256,receipts.runtimes[spec.id]?.identity||null])).digest('hex'),
        profile:{engine:'llama.cpp',runtimeId:spec.id,version:spec.version||'',acceleration:gpu?spec.acceleration:'cpu'},
        resourceKeys:['local-ai:process',...(gpu?['gpu:local']:[])],runtimeState:active?.environmentId===id&&!active.exited?'ready':'offline'}));
    },
    operations(environment){return[...processOwners.values()].filter(owned=>!owned.exited&&owned.environmentId===environment.environmentId).map(owned=>({id:owned.id,kind:'worker',status:owned.stopping?'stopping':owned.child?'running':'starting',owner:{kind:'local-ai-process',id:owned.id}}));},
    readOperation(receipt){
      const owned=receipt.owner?.kind==='local-ai-process'&&processOwners.get(receipt.owner.id);
      if(!owned||owned.environmentId!==receipt.environmentId)return{exists:false,confirmed:false};
      return owned.exited?{status:owned.outcome||'complete'}:{exists:true,status:owned.stopping?'stopping':owned.child?'running':'starting'};
    },
    async beforeResourceAdmission(candidate){
      const owned=active;
      if(!owned||owned.exited||running||queue.length||activeControllers.size||!owned.resourceKeys.some(key=>candidate.resourceKeys?.includes(key)))return{released:false};
      await stopProcess();return{released:true};
    },
  };
  return{status,setPreferences,prepare,cancelPreparation,generate,close,execution};
}
