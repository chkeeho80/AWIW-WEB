import { isObject as plain } from './plain-values.mjs';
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
import {replaceAtomicFile} from './atomic-file-replace.mjs';
import { containsPath as inside } from './file-paths.mjs';
import { listenLocal } from './local-port.mjs';

const error = (code,message,statusCode=503) => Object.assign(new Error(message),{code,statusCode});
const stopped = () => error('generation-cancelled','Local AI work was cancelled.',499);
const identity = stat => ({size:stat.size,mtimeMs:stat.mtimeMs,ino:stat.ino});
const same = (a,b) => a&&b&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ino===b.ino;
const pegNativeMalformedMessage='The model produced output that does not match the expected peg-native format';
const pegNativeMalformedOutput=(message,content='')=>Object.defineProperties(error('invalid-ai-output',message,422),{
  engineMessage:{value:message,enumerable:false},
  rejectedOutput:{value:typeof content==='string'?content.slice(0,131072):'',enumerable:false},
});
const rejectedLocalAiOutput=(cause,content,value)=>Object.defineProperties(cause,{
  // readCompletion has already enforced the response bounds. Preserve its
  // exact rejected JSON privately so the caller's bounded fresh-answer retry
  // can record schema failures that happen before generate returns a value.
  rejectedOutput:{value:content,enumerable:false},
  ...(value!==undefined?{rejectedValue:{value:structuredClone(value),enumerable:false}}:{}),
});
const delay = (ms,signal) => new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(signal.reason||stopped());return;}
  const timer=setTimeout(done,ms);
  function done(){signal?.removeEventListener('abort',abort);resolve();}
  function abort(){clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(signal.reason||stopped());}
  signal?.addEventListener('abort',abort,{once:true});
});

function localAiSchemaReference(schema,root){
  const match=typeof schema.$ref==='string'&&/^#\/\$defs\/([^/~]+)$/u.exec(schema.$ref);
  if(!match||!Object.hasOwn(root,'$defs')||!plain(root.$defs)||!Object.hasOwn(root.$defs,match[1])||!plain(root.$defs[match[1]]))throw error('invalid-schema','Output schema references must name an own root-local $defs schema.',400);
  return root.$defs[match[1]];
}

function validateLocalAiSchemaReferences(schema,root,referenced=false,active=new Set()){
  if(!plain(schema))throw error('invalid-schema','A JSON output schema is required.',400);
  if(active.has(schema))throw error('invalid-schema','Cyclic output schemas are not supported.',400);
  active.add(schema);
  try{
    if(Object.hasOwn(schema,'$ref')){
      if(referenced)throw error('invalid-schema','Output schema references must be one hop without nested reference chains.',400);
      validateLocalAiSchemaReferences(localAiSchemaReference(schema,root),root,true,active);
    }
    if(schema.oneOf!==undefined){
      if(!Array.isArray(schema.oneOf)||!schema.oneOf.length)throw error('invalid-schema','A oneOf output schema needs at least one branch.',400);
      for(const branch of schema.oneOf)validateLocalAiSchemaReferences(branch,root,referenced,active);
    }
    for(const keyword of ['properties','$defs'])if(schema[keyword]!==undefined){
      if(!plain(schema[keyword]))throw error('invalid-schema',`Output schema ${keyword} must be a schema record.`,400);
      for(const child of Object.values(schema[keyword]))validateLocalAiSchemaReferences(child,root,referenced||keyword==='$defs',active);
    }
    if(schema.items!==undefined)validateLocalAiSchemaReferences(schema.items,root,referenced,active);
  }finally{active.delete(schema);}
}

export function validateLocalAiOutput(value,schema,location='$'){
  // Resolve only own root-local definitions. Inspect the whole schema before
  // looking at values so an absent field or unmatched branch cannot hide a bad
  // reference; referenced definitions deliberately cannot contain more refs.
  validateLocalAiSchemaReferences(schema,schema);
  return validateLocalAiOutputAt(value,schema,location,schema);
}

function validateLocalAiOutputAt(value,schema,location,root){
  if(!plain(schema))throw error('invalid-schema','A JSON output schema is required.',400);
  if(Object.hasOwn(schema,'$ref'))validateLocalAiOutputAt(value,localAiSchemaReference(schema,root),location,root);
  if(schema.oneOf!==undefined){
    if(!Array.isArray(schema.oneOf)||!schema.oneOf.length)throw error('invalid-schema','A oneOf output schema needs at least one branch.',400);
    let accepted=0;
    for(const branch of schema.oneOf){
      try{validateLocalAiOutputAt(value,branch,location,root);accepted++;}
      catch(cause){if(cause.code!=='invalid-ai-output')throw cause;}
    }
    if(accepted!==1)throw error('invalid-ai-output',`AI output ${location} must match exactly one allowed response branch.`,422);
  }
  if(schema.enum&&!schema.enum.some(item=>JSON.stringify(item)===JSON.stringify(value)))throw error('invalid-ai-output',`AI output ${location} is outside its allowed choices.`,422);
  const types=Array.isArray(schema.type)?schema.type:[schema.type];
  const matches=type=>type==='null'?value===null:type==='object'?plain(value):type==='array'?Array.isArray(value):type==='integer'?Number.isInteger(value):type==='number'?typeof value==='number'&&Number.isFinite(value):typeof value===type;
  if(schema.type&&!types.some(matches))throw error('invalid-ai-output',`AI output ${location} has an invalid type.`,422);
  if(plain(value)){
    for(const key of schema.required||[])if(!Object.hasOwn(value,key))throw error('invalid-ai-output',`AI output ${location}.${key} is missing.`,422);
    for(const [key,item] of Object.entries(value)){
      if(schema.properties?.[key])validateLocalAiOutputAt(item,schema.properties[key],`${location}.${key}`,root);
      else if(schema.additionalProperties===false)throw error('invalid-ai-output',`AI output ${location}.${key} is not expected.`,422);
    }
  }
  if(Array.isArray(value)){
    if(value.length<(schema.minItems??0)||value.length>(schema.maxItems??1000))throw error('invalid-ai-output',`AI output ${location} has an invalid item count.`,422);
    if(schema.items)value.forEach((item,index)=>validateLocalAiOutputAt(item,schema.items,`${location}[${index}]`,root));
  }
  if(typeof value==='string'&&(value.length<(schema.minLength??0)||value.length>(schema.maxLength??65536)))throw error('invalid-ai-output',`AI output ${location} has an invalid text length.`,422);
  if(typeof value==='string'&&schema.pattern!==undefined){
    if(typeof schema.pattern!=='string')throw error('invalid-schema','A string output pattern must be a regular expression string.',400);
    let pattern;
    try{pattern=new RegExp(schema.pattern,'u');}catch{throw error('invalid-schema','The string output pattern is invalid.',400);}
    // Native grammar support varies by engine/schema feature. Validate the
    // actual result too; a grammar-accepted placeholder is never evidence.
    if(!pattern.test(value))throw error('invalid-ai-output',`AI output ${location} does not match its required text pattern.`,422);
  }
  if(typeof value==='number'&&(value<(schema.minimum??-Infinity)||value>(schema.maximum??Infinity)))throw error('invalid-ai-output',`AI output ${location} is out of range.`,422);
  return value;
}

async function availablePort(){
  const server=net.createServer();
  const port=await listenLocal(server);await new Promise(resolve=>server.close(resolve));return port;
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

export async function createLocalAiRuntime({dataDir,runtimeRoot,catalog=LOCAL_AI_CATALOG,platform=process.platform,arch=process.arch,fetchImpl=fetch,spawnProcess=spawn,allocatePort=availablePort,extractArchive=extractLocalAiZip,renameRuntimeDirectory=(from,to)=>fs.rename(from,to),startupTimeoutMs=180000,generationTimeoutMs=240000,downloadTimeoutMs=120000,idleMs=120000,stopTimeoutMs=3000,killTimeoutMs=1000,executionManager=null,onNativeRequestFailure,nowMs=Date.now,threads=Math.max(1,Math.min(8,os.availableParallelism()-1))}={}){
  if(onNativeRequestFailure!==undefined&&typeof onNativeRequestFailure!=='function')throw error('invalid-ai-execution','Use a valid local AI diagnostic callback.',400);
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
  // A missing receipt means nothing is installed yet. A receipt that cannot be read is not taken as "nothing installed":
  // preparing would download gigabytes again and overwrite it, so preparation is refused and the file is kept as it is.
  let receipts={models:{},runtimes:{}},receiptsUnreadable=null;
  try{const value=JSON.parse(await fs.readFile(receiptPath,'utf8'));if(!plain(value)||!plain(value.models))throw new Error('Unexpected receipt contents.');receipts=value;receipts.runtimes||={};if(value.runtime)receipts.runtimes[value.runtime.id]=value.runtime;}
  catch(cause){if(cause.code!=='ENOENT'){receiptsUnreadable=cause;console.error('AWIW local AI receipt installed.json could not be read:',cause.message);}}
  let closed=false,closing=null,preparationTask=null,preparationController=null,preferencesTask=null,phase='idle',lastError='',active=null,idleTimer=null,running=null,queued=0,stoppingTask=null,fallbackReason='';
  let preparation={status:'idle',current:'',downloadedBytes:0,totalBytes:0,error:'',startedAt:null,completedAt:null};
  const queue=[],activeControllers=new Set();
  const processOwners=new Map();
  // Transient startup evidence only. Model/content errors never disable a GPU,
  // and restarting or explicitly preparing the runtime permits a fresh probe.
  const startupCooldowns=new Map(),startupCooldownMs=5*60*1000;
  let startupFailure=null,runtimeFailure=null;
  const startupKey=(model,vision)=>JSON.stringify([platform,arch,vision,model.id,model.sha256,model.context,model.extraArgs,vision?model.projector:null,...[runtimeSpec,runtimeSpec?.fallback].map(spec=>spec?[spec.id,spec.version,spec.sha256,spec.executable,spec.acceleration]:null)]);
  function startupCooldown(key){
    const cached=startupCooldowns.get(key);
    if(cached&&cached.until>nowMs())return cached;
    if(cached)startupCooldowns.delete(key);
    return null;
  }
  function sanitizeStartupText(value,owned){
    let text=String(value||'').replaceAll(owned.key,'[redacted]');
    // The private rolling buffer can cut through a key at either boundary.
    text=text.replace(/^[a-f0-9]{1,63}/i,part=>owned.key.endsWith(part)?'[redacted]':part)
      .replace(/[a-f0-9]{1,63}$/i,part=>owned.key.startsWith(part)?'[redacted]':part);
    return text
      .replace(/([?&](?:api[-_]?key|key|access[-_]?token|token|authorization)=)[^&#\s"']*/gi,'$1[redacted]')
      .replace(/((?:["']?(?:proxy-)?authorization["']?)\s*[:=]\s*["']?)(?:Bearer|Basic)\s+[^"'\s,}]+/gi,'$1[redacted]')
      .replace(/((?:--api-key\s+|["']?(?:api[-_]?key|access[-_]?token)["']?\s*[:=]\s*)["']?)[^"'\s&,;}]+/gi,'$1[redacted]');
  }
  function retainRuntimeFailure(owned,cause){
    const safe=value=>sanitizeStartupText(value,owned).slice(0,400);
    const diagnostic={version:1,processId:owned.id,runtimeId:owned.runtimeId,modelId:owned.modelId,
      environmentId:owned.environmentId,acceleration:owned.acceleration,endpoint:owned.requestEndpoint,
      operation:owned.requestOperation,requestStartedAt:owned.requestStartedAt,failedAt:owned.failureAt,
      error:{name:safe(cause.name),code:safe(cause.code||''),message:safe(cause.message||cause)},
      transportCause:cause.cause?{name:safe(cause.cause.name||''),code:safe(cause.cause.code||''),message:safe(cause.cause.message||'')}:null,
      process:{exited:owned.exited,outcome:owned.outcome||null,exitCode:owned.exitCode??null,exitSignal:owned.exitSignal||null,
        startedAt:owned.startedAt,exitedAt:owned.exitedAt||null,cleanupRequested:owned.stopping},
      contextMeasurement:owned.contextMeasurement?{...owned.contextMeasurement}:null,
      log:sanitizeStartupText(owned.log,owned).slice(-1800)};
    if(runtimeFailure?.processId===owned.id&&runtimeFailure.recovery)diagnostic.recovery=structuredClone(runtimeFailure.recovery);
    runtimeFailure=diagnostic;
    // Preserve the original exception/API contract; callers explicitly archive
    // this bounded diagnostic instead of exposing engine logs in error text.
    Object.defineProperty(cause,'runtimeDiagnostic',{value:structuredClone(diagnostic),enumerable:false,configurable:true});
  }
  function beginNativeRequest(owned,endpoint,body){
    owned.requestEndpoint=endpoint;owned.requestOperation='fetch';owned.requestStartedAt=new Date(nowMs()).toISOString();
    // Full authored text/images stay private and are captured only when an
    // explicitly injected development observer requests failure evidence.
    // Never copy Authorization, the owned key, launch arguments or responses.
    if(onNativeRequestFailure){
      const spec=[runtimeSpec,runtimeSpec?.fallback].find(item=>item?.id===owned.runtimeId);
      owned.diagnosticRequest={id:randomUUID(),method:'POST',endpoint,headers:{'Content-Type':'application/json'},
        body,bodyBytes:Buffer.byteLength(body),bodySha256:createHash('sha256').update(body).digest('hex'),
        requestStartedAt:owned.requestStartedAt,selection:{...structuredClone(owned.diagnosticSelection),
          runtime:{id:owned.runtimeId,version:spec?.version||null,sha256:spec?.sha256||null},processId:owned.id,
          environmentId:owned.environmentId,acceleration:owned.acceleration}};
    }
  }
  function captureNativeRequestFailure(failures,owned,cause){
    if(!onNativeRequestFailure||!owned?.diagnosticRequest||!(cause.name==='TypeError'||cause.name==='TimeoutError'||cause.cause?.code))return;
    if(failures.some(item=>item.request.id===owned.diagnosticRequest.id))return;
    failures.push({owned,cause,request:structuredClone(owned.diagnosticRequest),operation:owned.requestOperation,failedAt:new Date(nowMs()).toISOString()});
  }
  async function reportNativeRequestFailures(failures){
    for(const item of failures){
      const safe=value=>sanitizeStartupText(value,item.owned).slice(0,400);
      const failure=item.cause.runtimeDiagnostic||{processId:item.owned.id,endpoint:item.request.endpoint,operation:item.operation,
        requestStartedAt:item.request.requestStartedAt,failedAt:item.failedAt,
        error:{name:safe(item.cause.name),code:safe(item.cause.code||''),message:safe(item.cause.message||item.cause)},
        transportCause:item.cause.cause?{name:safe(item.cause.cause.name||''),code:safe(item.cause.cause.code||''),message:safe(item.cause.cause.message||'')}:null};
      try{await onNativeRequestFailure(structuredClone({version:1,request:item.request,failure,currentFailure:runtimeFailure}));}
      catch{ /* Failure evidence must not replace the request's real outcome. */ }
      finally{delete item.owned.diagnosticRequest;delete item.owned.diagnosticSelection;}
    }
  }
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
      try{await fs.writeFile(temporary,JSON.stringify({version:1,modelIds:selected}),{flag:'wx',mode:0o600});await replaceAtomicFile(temporary,preferencesPath);selectedModelIds=selected;lastError='';}
      finally{await fs.unlink(temporary).catch(cause=>{if(cause.code!=='ENOENT')throw cause;});}
    })();
    try{await preferencesTask;}finally{preferencesTask=null;}
    return status();
  }
  async function persist(){await assertPrivate(receiptPath);const temporary=receiptPath+'.'+randomUUID()+'.tmp';await fs.writeFile(temporary,JSON.stringify(receipts),{flag:'wx',mode:0o600});await replaceAtomicFile(temporary,receiptPath);}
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
    const visionRow=models.find(model=>model.vision),vision=visionRow?{modelId:visionRow.id,ready:Boolean(visionRow.installed&&visionRow.vision.installed),bytes:(visionRow.vision.installed?0:visionRow.vision.bytes)+(visionRow.installed||visionRow.selected?0:visionRow.bytes)}:null;
    return {vision,status:closed?'stopped':!runtimeSpec?'unsupported':preparation.status==='running'?'preparing':running?'running':lastError?'error':ready?'ready':'not-prepared',phase,ready,supported:Boolean(runtimeSpec),defaultModelIds:[...selectedModelIds],selectedModelIds:[...selectedModelIds],models,runtime:{id:runtimeSpec?.id||null,version:runtimeSpec?.version||null,installed:runtimeInstalled,bytes:(runtimeSpec?.bytes||0)+(runtimeSpec?.fallback?.bytes||0),backend:active?.acceleration||runtimeSpec?.acceleration||'cpu',fallbackInstalled,fallbackReason,startupFailure:startupFailure?{...startupFailure}:null,failure:runtimeFailure?structuredClone(runtimeFailure):null,platform:`${platform}-${arch}`},preparation:{...preparation},activeModelId:active?.modelId||null,queued,error:lastError};
  }
  async function assetInventory(){
    assertOpen();
    const sourceId='local-ai-runtime',manageRoute='#composer/image';
    const runtimeReady=Boolean(await installedRuntime()||(runtimeSpec?.fallback&&await installedRuntime(runtimeSpec.fallback)));
    async function fileFor(spec,role){
      const absolutePath=modelPath(spec);await assertPrivate(absolutePath);
      const stat=await fs.lstat(absolutePath).catch(cause=>{if(cause.code==='ENOENT')return null;throw cause;}),record=receipts.models[spec.id];
      const present=Boolean(stat?.isFile()&&record?.sha256===spec.sha256&&same(identity(stat),record.identity));
      const relativePath=path.basename(absolutePath);
      return{path:relativePath,relativePath,absolutePath,role,present,sizeBytes:present?stat.size:0,...(present?{sha256:spec.sha256}:{})};
    }
    // Only this owner knows its verified model paths. Never discover model
    // assets by scanning downloads, engine binaries or experimental folders.
    const items=[];
    for(const model of catalog.models){
      const primary=await fileFor(model,'model');if(!primary.present)continue;
      const files=[primary,...(model.projector?[await fileFor(model.projector,'projector')]:[])];
      const modelReady=files.every(file=>file.present);
      items.push({id:model.id,modelId:model.id,label:model.name||model.id,name:model.name||model.id,family:model.family||model.id,
        purposes:['local-ai'],sourceId,path:modelPath(model),folder:'',sizeBytes:files.reduce((total,file)=>total+file.sizeBytes,0),
        modelReady,runtimeReady,ready:modelReady&&runtimeReady,files,manageRoute});
    }
    return{items,sources:[{id:sourceId,name:'Local AI',path:modelsDir,modelCount:items.length,managed:true,readOnly:true,manageRoute,status:'ready'}]};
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
      // Given up when nothing arrives for that long, not when it takes long.
      const quiet=new AbortController();let timer;const heard=()=>{clearTimeout(timer);timer=setTimeout(()=>quiet.abort(error('ai-download-failed','The AI download stopped responding. Retry to resume it.')),downloadTimeoutMs);};heard();
      try{
      const response=await fetchImpl(spec.url,{headers:offset?{Range:`bytes=${offset}-`}:{},signal:AbortSignal.any([signal,quiet.signal]),redirect:'follow'});
      if(!response.ok){await response.body?.cancel();throw error('ai-download-failed',`Downloading ${spec.name||spec.id} failed (HTTP ${response.status}).`);}
      if(offset&&response.status===206){const range=response.headers.get('content-range');if(range!==`bytes ${offset}-${spec.bytes-1}/${spec.bytes}`){await response.body?.cancel();throw error('ai-download-range-invalid','The AI download returned an unexpected byte range.');}}
      else if(response.status===200)offset=0;
      else {await response.body?.cancel();throw error('ai-download-range-invalid','The AI download returned an unexpected response.');}
      const length=response.headers.get('content-length');if(length&&Number(length)!==spec.bytes-offset){await response.body?.cancel();throw error('ai-download-size-invalid','The AI download has an unexpected file size.');}
      await assertPrivate(partial);const handle=await fs.open(partial,offset?'a':'w',0o600);let received=offset;const before=preparation.downloadedBytes;preparation.downloadedBytes=before+offset;
      try{
        if(!response.body)throw error('ai-download-failed','The AI download has no response body.');
        for await(const chunk of response.body){signal.throwIfAborted();heard();received+=chunk.length;if(received>spec.bytes)throw error('ai-download-size-invalid','The AI download exceeds its expected size.');let position=0;while(position<chunk.length){const {bytesWritten}=await handle.write(chunk,position,chunk.length-position,null);if(!bytesWritten)throw error('ai-download-write-failed','The AI download could not be saved.');position+=bytesWritten;}preparation.downloadedBytes=before+received;}
        await handle.sync();
      }finally{await handle.close();}
      if(received!==spec.bytes)throw error('ai-download-size-invalid','The AI download was incomplete. Retry to resume it.');
      }finally{clearTimeout(timer);}
    }else preparation.downloadedBytes+=offset;
    phase='verifying';if(await digestFile(partial,signal)!==spec.sha256){await fs.unlink(partial);throw error('ai-download-hash-invalid','The AI package checksum did not match. Retry to download a fresh copy.');}
    await assertPrivate(target);await replaceAtomicFile(partial,target);return target;
  }
  async function prepare({modelIds=selectedModelIds,visionModelId=null}={}){
    assertOpen();if(!runtimeSpec)throw error('unsupported-platform','Managed local AI is not yet packaged for this operating system.',422);
    if(receiptsUnreadable)throw error('install-receipt-unreadable','The local AI install record (installed.json) could not be read. It was kept unchanged and nothing was downloaded again.',409);
    const pair=validatePair(modelIds);
    if(pair.some((id,index)=>id!==selectedModelIds[index]))throw error('model-selection-changed','Save the selected model pair before preparing it.',409);
    // Preparing the AI on this PC always includes the part that reads pictures (image remix needs it).
    const visionModel=visionModelId?modelSpec(visionModelId):catalog.models.find(model=>model.projector)||null;
    if(visionModelId&&!visionModel?.projector)throw error('vision-model-required','Choose a supported image analysis model.',400);
    if(preferencesTask||running||queue.length)throw error('local-ai-busy','Wait for local AI work to finish before preparing models.',409);
    if(preparationTask)return status();
    startupCooldowns.clear();startupFailure=null;fallbackReason='';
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
          const target=runtimeDir(spec);await assertPrivate(target);if(await fs.lstat(target).catch(()=>null))await fs.rm(target,{recursive:true});
          // The shared helper also publishes an already-verified staged directory:
          // only rename is retried; extraction and the existing removal policy stay outside it.
          // renameRuntimeDirectory is an internal dependency port, never an API setting.
          await replaceAtomicFile(temporary,target,{rename:renameRuntimeDirectory,beforeAttempt:async()=>{
            signal.throwIfAborted();await assertPrivate(runtimesDir);await assertPrivate(temporary);await assertPrivate(target);signal.throwIfAborted();
          }});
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
    if(owned.failureCause){if(!runtimeFailure||runtimeFailure.processId===owned.id)retainRuntimeFailure(owned,owned.failureCause);owned.failureCause=null;}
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
    clearTimeout(idleTimer);idleTimer=null;const key=startupKey(model,vision),cached=cpuOnly?null:startupCooldown(key);
    if(active?.modelId===model.id&&active.vision===vision&&active.cpuOnly===cpuOnly&&active.startupKey===key&&!active.exited&&!active.stopping&&(!active.fallbackKey||cached))return active;
    await stopProcess();signal.throwIfAborted();if(!await installedRuntime()&&!(runtimeSpec?.fallback&&await installedRuntime(runtimeSpec.fallback)))throw error('local-ai-not-installed','Prepare the local AI engine before creating candidates.',409);
    if(!await installedModel(model))throw error('model-not-installed','Prepare this local AI model before creating candidates.',409);
    if(vision&&(!model.projector||!await installedModel(model.projector)))throw error('vision-not-installed','Prepare image analysis before using reference images.',409);
    let specs=[];for(const spec of [runtimeSpec,runtimeSpec?.fallback].filter(Boolean))if(await installedRuntime(spec))specs.push(spec);
    if(cpuOnly)specs.sort((a,b)=>Number(b.acceleration==='cpu')-Number(a.acceleration==='cpu'));
    else if(cached&&specs.some(spec=>!spec.acceleration||spec.acceleration==='cpu'))specs=specs.filter(spec=>!spec.acceleration||spec.acceleration==='cpu');
    let gpuFailure=null;
    for(let index=0;index<specs.length;index++){
      const spec=specs[index],usesGpu=!cpuOnly&&spec.acceleration&&spec.acceleration!=='cpu';
      try{
        const owned=await launch(model,spec,signal,vision,cpuOnly);signal.throwIfAborted();owned.startupKey=key;
        if(usesGpu){startupCooldowns.delete(key);startupFailure=null;fallbackReason='';}
        else if(!cpuOnly&&(gpuFailure||cached)){
          const evidence=gpuFailure?{until:nowMs()+startupCooldownMs,reason:gpuFailure.reason,diagnostic:gpuFailure.diagnostic}:cached;
          // A CPU health response is required before remembering a failed GPU.
          if(gpuFailure){for(const [oldKey,value] of startupCooldowns)if(value.until<=nowMs())startupCooldowns.delete(oldKey);if(startupCooldowns.size>=64)startupCooldowns.delete(startupCooldowns.keys().next().value);startupCooldowns.set(key,evidence);}
          owned.fallbackKey=key;fallbackReason=evidence.reason;startupFailure={...evidence.diagnostic,retryAfter:new Date(evidence.until).toISOString()};
        }
        return owned;
      }catch(cause){
        if(signal.aborted||cause.name==='AbortError'||!usesGpu||!['local-ai-start-failed','local-ai-start-timeout'].includes(cause.code)||!specs.slice(index+1).some(next=>!next.acceleration||next.acceleration==='cpu'))throw cause;
        gpuFailure={reason:'GPU engine unavailable; using the CPU engine. '+String(cause.message||cause).slice(0,400),diagnostic:cause.startupDiagnostic};
      }
    }
  }
  async function launch(model,spec,signal,vision=false,cpuOnly=false){
    const port=await allocatePort(),key=randomBytes(32).toString('hex'),executable=path.join(runtimeDir(spec),spec.executable);
    await assertPrivate(executable);await assertPrivate(modelPath(model));signal.throwIfAborted();phase='loading-model';
    // Engine-side sleep releases the loaded model even if the parent is killed
    // before its normal idle shutdown. It does not terminate an orphan process.
    // This port always produces strict JSON. b11135 documents reasoning off and
    // budget 0 (immediate end); the sampler bound also covers spontaneous thought
    // tokens when a model ignores the template's non-thinking preference.
    const args=['--model',modelPath(model),'--alias',model.id,'--host','127.0.0.1','--port',String(port),'--api-key',key,'--ctx-size',String(Math.min(16384,model.context||8192)),'--threads',String(threads),'--parallel','1','--cache-ram','256','--sleep-idle-seconds',String(Math.max(1,Math.ceil(idleMs/1000))),'--no-context-shift','--cors-origins','http://127.0.0.1','--n-gpu-layers',!cpuOnly&&spec.acceleration&&spec.acceleration!=='cpu'?'99':'0','--jinja','--no-webui',...(model.extraArgs||[]),'--reasoning','off','--reasoning-budget','0'];
    if(vision){await assertPrivate(modelPath(model.projector));const cpu=cpuOnly||spec.acceleration==='cpu';
      // The graphics card sees with the whole budget of a picture: below it the model names a thing right and points beside it.
      args.push('--mmproj',modelPath(model.projector),...(cpu?['--image-max-tokens','768','--no-mmproj-offload']:['--image-min-tokens','1024','--image-max-tokens','1024']));}
    // User-wide llama.cpp environment settings must not enable tools, remote
    // model downloads, wider listeners or other unrelated server capabilities.
    const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.toUpperCase().startsWith('LLAMA_ARG_')));
    const usesGpu=!cpuOnly&&spec.acceleration&&spec.acceleration!=='cpu',environmentId=usesGpu?'gpu':'cpu';
    const lease=executionManager?await executionManager.acquire({adapterId:'local-ai',environmentId,consumer:'local-ai-runtime',kind:'worker'}):null;
    const owned={id:randomUUID(),runtimeId:spec.id,startedAt:new Date(nowMs()).toISOString(),child:null,lease,environmentId,resourceKeys:lease?.environment.resourceKeys||[...(usesGpu?['gpu:local']:[]),'local-ai:process'],modelId:model.id,vision,cpuOnly,acceleration:cpuOnly?'cpu':spec.acceleration||'cpu',url:`http://127.0.0.1:${port}`,key,exited:false,stopping:false,log:'',spawnError:null};
    owned.done=new Promise(resolve=>{owned.resolveExit=resolve;});processOwners.set(owned.id,owned);
    try{
      // Durable reservation/owner precede spawn. A crash leaves unknown work
      // reserved; a later runtime never adopts or kills an old PID.
      await lease?.attachOwner({kind:'local-ai-process',id:owned.id});signal.throwIfAborted();assertOpen();
      const child=spawnProcess(executable,args,{cwd:runtimeDir(spec),env,stdio:['ignore','pipe','pipe'],shell:false,windowsHide:true});owned.child=child;
      child.once('error',cause=>{owned.spawnError=cause;if(!child.pid)finishProcess(owned,'failed');});
      child.once('close',(code,signal)=>{owned.exitCode=Number.isInteger(code)?code:null;owned.exitSignal=signal||null;owned.exitedAt=new Date(nowMs()).toISOString();finishProcess(owned,!owned.stopping&&(code!==0||signal)?'failed':'complete');});
      const log=chunk=>{owned.log=(owned.log+chunk.toString('utf8')).slice(-4096);};child.stdout?.on('data',log);child.stderr?.on('data',log);active=owned;
    }catch(cause){if(!owned.child){finishProcess(owned,'failed');await owned.releaseTask;}throw cause;}
    const start=Date.now();
    try{
      while(Date.now()-start<startupTimeoutMs){
        signal.throwIfAborted();if(owned.exited||owned.spawnError)throw error('local-ai-start-failed','The local AI engine could not start. '+sanitizeStartupText(owned.spawnError?.message||owned.log,owned).slice(-1800));
        try{const response=await ownedFetch(owned,'/health',{headers:{Authorization:`Bearer ${key}`},signal:AbortSignal.any([signal,AbortSignal.timeout(1500)])});const healthy=response.ok;await response.body?.cancel();if(healthy&&!owned.exited)return owned;}catch(cause){if(signal.aborted)throw cause;}
        await delay(150,signal);
      }
      throw error('local-ai-start-timeout','Loading the local AI model exceeded its time limit.');
    }catch(cause){
      await stopProcess();await owned.releaseTask;
      if(!signal.aborted&&cause.name!=='AbortError'&&['local-ai-start-failed','local-ai-start-timeout'].includes(cause.code)){
        const diagnostic={code:cause.code,runtimeId:spec.id,modelId:model.id,vision,elapsedMs:Date.now()-start,log:sanitizeStartupText(owned.spawnError?.message||owned.log,owned).slice(-1800),retryAfter:null};
        Object.defineProperty(cause,'startupDiagnostic',{value:diagnostic,enumerable:false});startupFailure=diagnostic;
      }
      throw cause;
    }
  }
  async function readCompletion(response,signal){
    let content='',wireBytes=0,reasoningCharacters=0;
    // Diagnostic only: never serialize partial model text into public errors or
    // admit it as structured output. Keep the existing streaming text bound.
    const countReasoning=message=>{reasoningCharacters+=['reasoning_content','reasoning'].reduce((sum,key)=>sum+(typeof message?.[key]==='string'?message[key].length:0),0);};
    const truncated=answer=>Object.defineProperties(error('ai-output-truncated','The AI answer reached its token limit. Try a shorter request.',422),{
      partialOutput:{value:typeof answer==='string'?answer.slice(0,131072):'',enumerable:false},reasoningCharacters:{value:reasoningCharacters,enumerable:false},
    });
    if(!response.headers.get('content-type')?.includes('text/event-stream')){
      const reader=response.body,decoder=new TextDecoder();let body='';for await(const chunk of reader){signal.throwIfAborted();wireBytes+=chunk.length;if(wireBytes>1024*1024)throw error('ai-output-too-large','The AI response exceeded its output limit.',422);body+=decoder.decode(chunk,{stream:true});}
      const payload=JSON.parse(body+decoder.decode());countReasoning(payload.choices?.[0]?.message);if(payload.choices?.[0]?.finish_reason==='length')throw truncated(payload.choices[0].message?.content);return payload.choices?.[0]?.message?.content||'';
    }
    let buffer='';const decoder=new TextDecoder();
    const consume=line=>{
      if(!line.startsWith('data:'))return;const data=line.slice(5).trim();if(!data||data==='[DONE]')return;
      const event=JSON.parse(data);
      const choice=event.choices?.[0];
      if(event.error){
        const message=String(event.error.message||'Local AI generation failed.');
        if(event.error.message===pegNativeMalformedMessage)throw pegNativeMalformedOutput(message,content+(typeof choice?.delta?.content==='string'?choice.delta.content:''));
        throw error('ai-generation-failed',message);
      }
      countReasoning(choice?.delta);
      content+=choice?.delta?.content||'';
      if(choice?.finish_reason==='length')throw truncated(content);
    };
    for await(const chunk of response.body){signal.throwIfAborted();wireBytes+=chunk.length;if(wireBytes>2*1024*1024)throw error('ai-output-too-large','The AI response exceeded its output limit.',422);buffer+=decoder.decode(chunk,{stream:true});let line;while((line=buffer.indexOf('\n'))>=0){consume(buffer.slice(0,line).trimEnd());buffer=buffer.slice(line+1);}if(content.length>131072)throw error('ai-output-too-large','The AI response exceeded its text limit.',422);}
    buffer+=decoder.decode();if(buffer.trim())consume(buffer.trim());return content;
  }
  function ownedFetch(owned,endpoint,options){
    // The native server can close idle HTTP sockets while synchronous receipt
    // work blocks this event loop. A fresh connection does not unload the model
    // or change its request, streaming response, cancellation or deadline.
    return fetchImpl(owned.url+endpoint,{...options,headers:{...options.headers,Connection:'close'}});
  }
  async function engineJson(owned,endpoint,body,signal){
    const serializedBody=JSON.stringify(body);beginNativeRequest(owned,endpoint,serializedBody);
    const response=await ownedFetch(owned,endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${owned.key}`},body:serializedBody,signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
    owned.requestOperation='read-response';
    let text='',bytes=0;const decoder=new TextDecoder();
    for await(const chunk of response.body){signal.throwIfAborted();bytes+=chunk.length;if(bytes>1024*1024)throw error('invalid-engine-response','The local AI engine response is too large.');text+=decoder.decode(chunk,{stream:true});}
    text+=decoder.decode();let result;try{result=JSON.parse(text);}catch{throw error('invalid-engine-response','The local AI engine returned an unreadable response.');}
    if(!response.ok)throw error('ai-request-invalid','The local AI engine could not prepare this request. '+String(result.error?.message||result.message||`HTTP ${response.status}`).slice(0,800),400);
    return result;
  }
  async function checkContext(owned,model,request,signal,reserveImageTokens=0){
    // Tokenize text separately and reserve the capped vision-token budget. Image
    // bytes must not be treated as text by the template/tokenizer preflight.
    const imageCount=request.messages.reduce((n,m)=>n+(Array.isArray(m.content)?m.content.filter(p=>p.type==='image_url'||p.type==='input_audio').length:0),0);
    const textRequest={...request,messages:request.messages.map(m=>({...m,content:Array.isArray(m.content)?m.content.filter(p=>p.type==='text').map(p=>p.text).join('\n'):m.content}))};
    const rendered=await engineJson(owned,'/apply-template',textRequest,signal);
    if(typeof rendered.prompt!=='string')throw error('invalid-engine-response','The local AI engine could not render the conversation.');
    const tokenized=await engineJson(owned,'/tokenize',{content:rendered.prompt,add_special:true,parse_special:true},signal);
    if(!Array.isArray(tokenized.tokens))throw error('invalid-engine-response','The local AI engine could not measure the conversation.');
    const context=Math.min(16384,model.context||8192);
    const imageTokens=Math.max(imageCount*1024,reserveImageTokens);
    owned.contextMeasurement={contextTokens:context,textTokens:tokenized.tokens.length,visionReservedTokens:imageTokens,
      outputTokens:request.max_tokens,totalTokens:tokenized.tokens.length+imageTokens+request.max_tokens+32};
    if(tokenized.tokens.length+imageTokens+request.max_tokens+32>context)throw error('ai-context-too-large',`This request exceeds the ${context}-token context budget. Shorten the topic or materials. Nothing was truncated.`,400);
  }
  function pump(){
    if(running||closed)return;const job=queue.shift();queued=queue.length;if(!job)return;
    job.removeAbort?.();
    running=Promise.resolve().then(job.work).then(job.resolve,job.reject).finally(()=>{running=null;phase='idle';pump();if(!running&&!closed&&active){idleTimer=setTimeout(()=>{stopProcess().catch(()=>{});},idleMs);idleTimer.unref?.();}});
  }
  function submit({modelId,messages,schema,maxTokens=2048,reasoningTokens=0,samplingProfile='default',signal,cpuOnly=false,unloadAfter=false,beforeLoad}={},admissionOnly=false,reserveImageTokens=0,sound=null){
    let vision=false;
    try{assertOpen();if(!modelSpec(modelId))throw error('invalid-model-selection','Select a supported local AI model.',400);
      if(preferencesTask||preparationTask)throw error('local-ai-busy','Wait for local AI preparation or model selection to finish.',409);
      if(typeof cpuOnly!=='boolean'||typeof unloadAfter!=='boolean')throw error('invalid-ai-execution','Use valid local AI execution options.',400);
      if(admissionOnly&&(!Number.isSafeInteger(reserveImageTokens)||reserveImageTokens<0||reserveImageTokens>6144||reserveImageTokens%1024))throw error('invalid-ai-execution','Reserve zero to six complete 1024-token image budgets.',400);
      if(!Number.isSafeInteger(reasoningTokens)||reasoningTokens<0||reasoningTokens>1024)throw error('invalid-ai-execution','Use a reasoning token budget from 0 to 1024.',400);
      if(!['default','grounded'].includes(samplingProfile))throw error('invalid-ai-execution','Use a supported local AI sampling profile.',400);
      if(beforeLoad!==undefined&&typeof beforeLoad!=='function')throw error('invalid-ai-execution','Use a valid local AI preflight callback.',400);
      if(!Array.isArray(messages)||!messages.length||messages.length>24)throw error('invalid-ai-messages','The AI input is invalid.',400);
      let textBytes=0,imageCount=0;
      for(const message of messages){
        if(!['system','user','assistant'].includes(message.role))throw error('invalid-ai-messages','Invalid message role.',400);
        if(typeof message.content==='string'){textBytes+=Buffer.byteLength(message.content);continue;}
        if(message.role!=='user'||!Array.isArray(message.content)||!message.content.length||message.content.length>8)throw error('invalid-ai-messages','Invalid image message.',400);
        for(const part of message.content){
          if(sound && part===sound){imageCount++;continue;}
          if(part?.type==='text'&&typeof part.text==='string'){textBytes+=Buffer.byteLength(part.text);continue;}
          if(part?.type!=='image_url'||typeof part.image_url?.url!=='string'||part.image_url.url.length>3*1024*1024||!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(part.image_url.url))throw error('invalid-ai-messages','Only bounded local image data is accepted.',400);
          imageCount++;
        }
      }
      vision=imageCount>0||admissionOnly&&reserveImageTokens>0;
      if(textBytes>65536||imageCount>6)throw error('invalid-ai-messages','The AI input is too large.',400);
      if(vision&&!modelSpec(modelId).projector)throw error('vision-model-required','This text model cannot analyze images.',400);
      validateLocalAiSchemaReferences(schema,schema);
      if(JSON.stringify(schema).length>16384)throw error('invalid-schema','The AI output schema is invalid.',400);
      if(signal?.aborted)throw stopped();if(queue.length>=12)throw error('local-ai-busy','Too many local AI tasks are waiting.',429);
    }catch(cause){return Promise.reject(cause);}
    return new Promise((resolve,reject)=>{
      const job={resolve,reject,work:async()=>{
        signal?.throwIfAborted();const controller=new AbortController();activeControllers.add(controller);
        const generationStartedAt=nowMs(),timeout=AbortSignal.timeout(generationTimeoutMs),combined=AbortSignal.any([controller.signal,timeout,...(signal?[signal]:[])]);lastError='';runtimeFailure=null;
        const abort=()=>{stopProcess().catch(()=>{});};combined.addEventListener('abort',abort,{once:true});
        let owned,transportRecovery,recoveryOutcome='failed',recoveryError;const nativeRequestFailures=[];
        try{
          const model=modelSpec(modelId);await beforeLoad?.({modelId:model.id,modelBytes:model.bytes,signal:combined});combined.throwIfAborted();
          owned=await ensureProcess(model,combined,vision,cpuOnly);owned.failureCause=null;owned.contextMeasurement=null;combined.throwIfAborted();phase='generating';
          const admissionInput=admissionOnly?JSON.parse(JSON.stringify({modelId,messages,schema,maxTokens,reasoningTokens,samplingProfile,cpuOnly,reserveImageTokens})):null;
          const diagnosticSelection=onNativeRequestFailure?{callerInput:JSON.parse(JSON.stringify({modelId,messages,schema,maxTokens,reasoningTokens,samplingProfile,cpuOnly,unloadAfter,...(admissionOnly?{admissionOnly:true,reserveImageTokens}:{})})),
            model:{id:model.id,sha256:model.sha256,context:model.context||8192},
            projector:vision?{id:model.projector.id,sha256:model.projector.sha256}:null,vision,samplingProfile,
            generationStartedAt:new Date(generationStartedAt).toISOString(),generationTimeoutMs,deadlineAt:new Date(generationStartedAt+generationTimeoutMs).toISOString()}:null;
          const preparedMessages=messages.map(message=>({...message}));
          if(model.extraSystemInstruction){const system=preparedMessages.find(message=>message.role==='system');if(system)system.content+='\n'+model.extraSystemInstruction;else preparedMessages.unshift({role:'system',content:model.extraSystemInstruction});}
          // Pinned server-common.cpp forwards reasoning_budget_tokens to the
          // reasoning sampler. Keep this hard limit after model defaults, as
          // reasoning_effort/enable_thinking alone only control the template.
          const jsonRequest={model:model.id,messages:preparedMessages,stream:true,max_tokens:Math.max(128,Math.min(4096,Number(maxTokens)||2048)),temperature:model.generation?.temperature??0.7,...(model.generation||{}),
            ...(samplingProfile==='grounded'?{temperature:0.1,top_p:1,top_k:0,min_p:0,presence_penalty:0}:{}),
            reasoning_effort:'none',reasoning_budget_tokens:0,chat_template_kwargs:{...(model.generation?.chat_template_kwargs||{}),enable_thinking:false},response_format:{type:'json_schema',json_schema:{name:'awiw_result',strict:true,schema}}};
          // Freeze the full selected input before its first native preflight.
          // A transport retry must not observe later changes to caller arrays,
          // image text or the schema while restarting the owned engine.
          const originalRequest=JSON.parse(JSON.stringify(jsonRequest));
          let request=originalRequest,mayDropReasoning=Boolean(reasoningTokens),requestBody,response;
          if(reasoningTokens){
            // Native max_tokens includes thoughts and their closing tags. Reserve
            // both in addition to the caller's complete JSON output allowance.
            request={...originalRequest,max_tokens:originalRequest.max_tokens+reasoningTokens+32,reasoning_effort:'low',reasoning_budget_tokens:reasoningTokens,chat_template_kwargs:{...originalRequest.chat_template_kwargs,enable_thinking:true}};
          }
          for(let attempt=0;attempt<2;attempt++){
            try{
              combined.throwIfAborted();
              if(onNativeRequestFailure)owned.diagnosticSelection=diagnosticSelection;
              if(requestBody){
                // An admitted completion request is immutable. A replacement
                // context failure is final, not a lower-budget fallback.
                await checkContext(owned,model,JSON.parse(requestBody),combined,admissionOnly?reserveImageTokens:0);
              }else{
                try{await checkContext(owned,model,request,combined,admissionOnly?reserveImageTokens:0);}
                catch(cause){
                  // Each mode has its own rendered template. Only a measured
                  // overflow before admission permits the existing fallback;
                  // transport errors and cancellation never lower the budget.
                  if(!mayDropReasoning||cause.code!=='ai-context-too-large')throw cause;
                  request=originalRequest;mayDropReasoning=false;
                  await checkContext(owned,model,request,combined,admissionOnly?reserveImageTokens:0);
                }
                requestBody=JSON.stringify(request);
              }
              if(admissionOnly){
                combined.throwIfAborted();recoveryOutcome='complete';
                return Object.freeze({kind:'native-template-tokenize',admitted:true,semanticApproval:false,pixelApproval:false,
                  model:Object.freeze({id:model.id,sha256:model.sha256,context:Math.min(16384,model.context||8192)}),
                  inputDigest:createHash('sha256').update(JSON.stringify(admissionInput)).digest('hex'),
                  requestDigest:createHash('sha256').update(requestBody).digest('hex'),measurement:Object.freeze({...owned.contextMeasurement})});
              }
              phase='generating';beginNativeRequest(owned,'/v1/chat/completions',requestBody);
              response=await ownedFetch(owned,'/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${owned.key}`},body:requestBody,signal:combined});break;
            }
            catch(cause){
              captureNativeRequestFailure(nativeRequestFailures,owned,cause);
              // A reset before Response headers may be a stale connection, not
              // a model/content failure. Preflight and completion share ONE
              // fresh-process retry on the same engine and original deadline,
              // only while the owned child is still healthy enough to stop.
              // Never replay a response body, known crash or aborted request.
              if(attempt||combined.aborted||cause.name!=='TypeError'||cause.cause?.code!=='ECONNRESET'
                ||owned.requestOperation!=='fetch'||!['/apply-template','/tokenize','/v1/chat/completions'].includes(owned.requestEndpoint)
                ||active!==owned||owned.exited||owned.stopping||owned.spawnError)throw cause;
              const previous=owned,spec=[runtimeSpec,runtimeSpec?.fallback].find(item=>item?.id===previous.runtimeId);
              if(!spec)throw cause;
              previous.failureCause=cause;previous.failureAt=new Date(nowMs()).toISOString();retainRuntimeFailure(previous,cause);
              transportRecovery={cause,previous,startedAt:new Date(nowMs()).toISOString()};
              // Shutdown must confirm child exit and release its reservation
              // before acquiring resources for the replacement owned process.
              try{await stopProcess();}finally{transportRecovery.initialFailure=structuredClone(cause.runtimeDiagnostic);}
              combined.throwIfAborted();assertOpen();
              // A close event can arrive only during cleanup. Preserve a late
              // native crash as a failure rather than treating it as a reset.
              if(previous.spawnError||(previous.exitSignal?!['SIGTERM','SIGKILL'].includes(previous.exitSignal):previous.exitCode!==0))throw cause;
              await beforeLoad?.({modelId:model.id,modelBytes:model.bytes,signal:combined});combined.throwIfAborted();
              owned=await launch(model,spec,combined,vision,cpuOnly);owned.startupKey=previous.startupKey;owned.fallbackKey=previous.fallbackKey;
              transportRecovery.replacementProcessId=owned.id;
              // The next iteration re-renders and tokenizes the exact frozen
              // request, including when the failed endpoint was preflight.
            }
          }
          owned.requestOperation='read-response';
          if(!response.ok){let detail='';try{const reader=response.body.getReader(),decoder=new TextDecoder();let size=0;while(size<8192){const {done,value}=await reader.read();if(done)break;size+=value.length;detail+=decoder.decode(value,{stream:true});}await reader.cancel();}catch{}
            // Only the engine's exact structured-output parser failure can use
            // the caller's bounded fresh-response retry. Keep all other engine,
            // transport and context failures in their existing classifications.
            let rejected;try{rejected=JSON.parse(detail);}catch{}
            if(rejected?.error?.message===pegNativeMalformedMessage)throw pegNativeMalformedOutput(rejected.error.message,rejected.choices?.[0]?.message?.content);
            const context=/context|too many tokens|exceed.*token/i.test(detail);throw error(context?'ai-context-too-large':'ai-generation-failed',context?'This request exceeds the local model context window. Shorten the input; nothing was truncated.':`The local AI engine rejected the request (HTTP ${response.status}). ${detail.slice(0,600)}`,context?400:503);
          }
          const content=await readCompletion(response,combined);combined.throwIfAborted();let value;
          try{value=JSON.parse(content);}catch{throw rejectedLocalAiOutput(error('invalid-ai-output','The local AI model returned invalid structured output.',422),content);}
          try{const result=validateLocalAiOutput(value,schema);recoveryOutcome='complete';return result;}catch(cause){
            if(cause.code==='invalid-ai-output')throw rejectedLocalAiOutput(cause,content,value);
            throw cause;
          }
        }catch(cause){
          recoveryError=cause;
          captureNativeRequestFailure(nativeRequestFailures,owned,cause);
          if(combined.aborted){await stopProcess();if(timeout.aborted&&!signal?.aborted&&!controller.signal.aborted)throw error('ai-generation-timeout','The local AI request exceeded its time limit.',408);throw stopped();}
          if(owned?.requestEndpoint&&(cause.name==='TypeError'||cause.name==='TimeoutError'||cause.cause?.code)){
            owned.failureCause=cause;owned.failureAt=new Date(nowMs()).toISOString();retainRuntimeFailure(owned,cause);
            // The record above keeps the raw words; the person reads what happened.
            if(cause.name==='TypeError')cause.message='The local AI engine stopped while it was answering. Try it once more.';
          }
          lastError=String(cause.message||cause);throw cause;
        }finally{combined.removeEventListener('abort',abort);activeControllers.delete(controller);
          try{if(unloadAfter)await stopProcess();}
          finally{
            if(owned?.failureCause){retainRuntimeFailure(owned,owned.failureCause);if(owned.exited)owned.failureCause=null;}
            if(transportRecovery){
              const initial=transportRecovery.initialFailure||structuredClone(transportRecovery.cause.runtimeDiagnostic),current=runtimeFailure&&runtimeFailure.processId!==initial.processId?runtimeFailure:initial;
              const recovery={kind:'fresh-owned-process',attempts:1,status:combined.aborted?'cancelled':recoveryOutcome,startedAt:transportRecovery.startedAt,
                completedAt:new Date(nowMs()).toISOString(),replacementProcessId:transportRecovery.replacementProcessId||null,
                ...(recoveryError?{error:{name:sanitizeStartupText(recoveryError.name,transportRecovery.previous).slice(0,400),code:sanitizeStartupText(recoveryError.code||'',transportRecovery.previous).slice(0,400)}}:{}),
                ...(current!==initial?{initialFailure:initial}:{})};
              runtimeFailure={...current,recovery};
              if(recoveryError?.runtimeDiagnostic)Object.defineProperty(recoveryError,'runtimeDiagnostic',{value:structuredClone(runtimeFailure),enumerable:false,configurable:true});
            }
            await reportNativeRequestFailures(nativeRequestFailures);
            if(owned){delete owned.diagnosticRequest;delete owned.diagnosticSelection;}
          }
        }
      }};
      const abortQueued=()=>{const index=queue.indexOf(job);if(index<0)return;queue.splice(index,1);queued=queue.length;signal?.removeEventListener('abort',abortQueued);reject(stopped());};
      job.removeAbort=()=>signal?.removeEventListener('abort',abortQueued);signal?.addEventListener('abort',abortQueued,{once:true});queue.push(job);queued=queue.length;pump();
    });
  }
  const generate=(options={})=>submit(options,false);
  // A short, decoded mono PCM excerpt. Do not admit URLs, files, arbitrary
  // containers or user-supplied audio messages through the regular text API.
  async function listen({pcm,...options}){
    if(options.modelId!=='gemma4-e4b'||!Buffer.isBuffer(pcm)||pcm.length<3200||pcm.length>12*32000||pcm.length%2)
      throw error('invalid-ai-audio','Use a short 16 kHz mono PCM excerpt.',400);
    const last=options.messages?.at(-1);
    if(last?.role!=='user'||!Array.isArray(last.content))throw error('invalid-ai-audio','Expected local media input.',400);
    const wav=Buffer.alloc(44+pcm.length);
    wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);
    wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);
    wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(pcm.length,40);pcm.copy(wav,44);
    const sound={type:'input_audio',input_audio:{data:wav.toString('base64'),format:'wav'}};
    const messages=[...options.messages.slice(0,-1),{role:'user',content:[...last.content,sound]}];
    return submit({...options,messages,cpuOnly:true,unloadAfter:true},false,0,sound);
  }
  const admit=(options={})=>{const reserve=options?.reserveImageTokens;return submit(options,true,reserve===undefined?0:reserve);};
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
      // An engine of an earlier AWIW: Windows ends a program together with the one that started it.
      if(!owned&&platform==='win32')return{exists:false,confirmed:true};
      if(!owned||owned.environmentId!==receipt.environmentId)return{exists:false,confirmed:false};
      return owned.exited?{status:owned.outcome||'complete'}:{exists:true,status:owned.stopping?'stopping':owned.child?'running':'starting'};
    },
    async beforeResourceAdmission(candidate){
      const owned=active;
      if(!owned||owned.exited||running||queue.length||activeControllers.size||!owned.resourceKeys.some(key=>candidate.resourceKeys?.includes(key)))return{released:false};
      await stopProcess();return{released:true};
    },
  };
  // Consumers may defer a character-count estimate only because generate()
  // renders and tokenizes the complete request before any completion call.
  const contextAdmission=Object.freeze({kind:'native-template-tokenize',rejectBeforeGeneration:true,capacityOnly:true});
  return{status,assetInventory,setPreferences,prepare,cancelPreparation,generate,listen,admit,close,execution,contextAdmission};
}
