import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {spawn} from 'node:child_process';
import {createLocalAiRuntime,extractLocalAiZip,validateLocalAiOutput} from '../backend/local-ai-runtime.mjs';
import {createExecutionEnvironmentManager} from '../backend/execution-environments.mjs';
import {createLocalAiExecutionAdapter} from '../backend/local-ai-execution-adapter.mjs';
import {ensureDevelopmentDirectory,workspaceRoot} from '../tools/development-paths.mjs';

const sha=buffer=>createHash('sha256').update(buffer).digest('hex');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function zip(entries){
  const files=[],directory=[];let offset=0;
  for(const {name,data=Buffer.from('test engine'),mode=0} of entries){
    const text=Buffer.from(name),header=Buffer.alloc(30);header.writeUInt32LE(0x04034b50,0);header.writeUInt16LE(20,4);header.writeUInt32LE(data.length,18);header.writeUInt32LE(data.length,22);header.writeUInt16LE(text.length,26);
    const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,6);central.writeUInt32LE(data.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(text.length,28);central.writeUInt32LE((mode<<16)>>>0,38);central.writeUInt32LE(offset,42);
    files.push(header,text,data);directory.push(central,text);offset+=header.length+text.length+data.length;
  }
  const central=Buffer.concat(directory),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(central.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...files,central,end]);
}
const runtimeZip=zip([{name:'llama-server.exe'},{name:'LICENSE',data:Buffer.from('MIT license fixture')},{name:'ggml.dll'}]);
const packageSpec=(id,bytes,extra={})=>({id,name:id,url:'https://packages.example.test/'+id,sha256:sha(bytes),bytes:bytes.length,...extra});
const modelA=Buffer.from('verified fixture model A'),modelB=Buffer.from('verified fixture model B');
const catalog=()=>({version:1,defaultModelIds:['model-a','model-b'],runtimes:{'win32-x64':packageSpec('engine',runtimeZip,{version:'test-1',executable:'llama-server.exe',acceleration:'cpu'})},models:[packageSpec('model-a',modelA,{context:8192,family:'family-a'}),packageSpec('model-b',modelB,{context:8192,family:'family-b'})]});
const outputSchema={type:'object',required:['text'],additionalProperties:false,properties:{text:{type:'string',minLength:1,maxLength:200}}};
const input={modelId:'model-a',messages:[{role:'system',content:'Return a scene.'},{role:'user',content:'비 오는 밤'}],schema:outputSchema};

test('CPU-only scoped requests prefer the installed CPU engine and unload before the next queued GPU task',async t=>{
  const spec=catalog();spec.runtimes['win32-x64']=packageSpec('engine-gpu',runtimeZip,{executable:'llama-server.exe',version:'test',acceleration:'vulkan',fallback:packageSpec('engine-cpu',runtimeZip,{executable:'llama-server.exe',version:'test',acceleration:'cpu'})});
  const {runtime,prepared,children}=await fixture(t,{catalog:spec});await prepared();
  const [translated]=await Promise.all([runtime.generate({...input,cpuOnly:true,unloadAfter:true}),runtime.generate(input)]);
  assert.deepEqual(translated,{text:'비 오는 작은 카페'});assert.equal(children.length,2);
  assert.ok(children[0].file.includes('engine-cpu'));assert.equal(children[0].args[children[0].args.indexOf('--n-gpu-layers')+1],'0');
  assert.equal(children[0].child.kills.length,1);assert.equal(children[1].child.kills.length,0);
  assert.equal(children[1].args[children[1].args.indexOf('--n-gpu-layers')+1],'99');
});

test('unloadAfter also releases the scoped CPU model when structured output validation fails',async t=>{
  const {runtime,prepared,children}=await fixture(t,{fetchHook:url=>url.endsWith('/v1/chat/completions')?streamResult({unexpected:'invalid'}):undefined});await prepared();
  await assert.rejects(runtime.generate({...input,cpuOnly:true,unloadAfter:true}),{code:'invalid-ai-output'});
  assert.equal(children[0].child.kills.length,1);assert.equal((await runtime.status()).activeModelId,null);
});

test('invalid scoped execution flags are rejected before process launch',async t=>{
  const {runtime,children}=await fixture(t);
  await assert.rejects(runtime.generate({...input,cpuOnly:'yes'}),{code:'invalid-ai-execution'});
  await assert.rejects(runtime.generate({...input,unloadAfter:1}),{code:'invalid-ai-execution'});assert.equal(children.length,0);
});

test('queued model preflight runs after earlier inference and can reject before another process is spawned',async t=>{
  const entered=Promise.withResolvers(),finish=Promise.withResolvers();let callbackCalls=0;
  const {runtime,prepared,children}=await fixture(t,{fetchHook:url=>{if(url.endsWith('/v1/chat/completions')){entered.resolve();return finish.promise;}}});await prepared();
  const running=runtime.generate(input);await entered.promise;
  const queued=runtime.generate({...input,cpuOnly:true,unloadAfter:true,beforeLoad:async({modelBytes,signal})=>{
    callbackCalls++;assert.equal(modelBytes,modelA.length);assert.equal(signal.aborted,false);throw Object.assign(new Error('Memory changed'),{code:'memory-low'});
  }});const rejected=assert.rejects(queued,{code:'memory-low'});
  assert.equal(callbackCalls,0);finish.resolve(streamResult({text:'done'}));await running;await rejected;
  assert.equal(callbackCalls,1);assert.equal(children.length,1);
});

test('vision preparation pins a separate projector and switches the owned engine when image capability changes',async t=>{
  const projector=Buffer.from('verified vision projector'),spec=catalog();spec.models[0].projector=packageSpec('projector-a',projector);
  const {runtime,prepared,children,requests}=await fixture(t,{catalog:spec,fetchHook:url=>url.endsWith('/projector-a')?new Response(projector,{headers:{'Content-Length':String(projector.length)}}):undefined});
  await prepared();assert.equal((await runtime.status()).models[0].vision.installed,false);
  await runtime.generate(input);assert.equal(children[0].args.includes('--mmproj'),false);
  const imageInput={...input,messages:[{role:'user',content:[{type:'text',text:'Describe this image.'},{type:'image_url',image_url:{url:'data:image/png;base64,aW1hZ2U='}}]}]};
  await assert.rejects(runtime.generate(imageInput),{code:'vision-not-installed'});
  await runtime.prepare({visionModelId:'model-a'});
  for(let i=0;i<100&&(await runtime.status()).preparation.status==='running';i++)await sleep(10);
  assert.equal((await runtime.status()).models[0].vision.installed,true);
  await runtime.generate(imageInput);const launched=children.at(-1);assert.ok(launched.args.includes('--mmproj'));assert.ok(launched.args.includes('--no-mmproj-offload'));
  const request=JSON.parse(requests.filter(r=>r.url.endsWith('/v1/chat/completions')).at(-1).init.body);assert.equal(request.messages[0].content[1].type,'image_url');
  assert.ok(requests.filter(r=>r.url.endsWith('/apply-template')).every(r=>!r.init.body.includes('aW1hZ2U=')));
  await runtime.generate(input);assert.equal(children.at(-1).args.includes('--mmproj'),false);
});
test('vision rejects text-only models and external image URLs before inference',async t=>{
  const {runtime,requests}=await fixture(t);
  await assert.rejects(runtime.generate({...input,messages:[{role:'user',content:[{type:'image_url',image_url:{url:'https://example.test/private'}}]}]}),{code:'invalid-ai-messages'});
  await assert.rejects(runtime.generate({...input,messages:[{role:'user',content:[{type:'image_url',image_url:{url:'data:image/png;base64,aW1hZ2U='}}]}]}),{code:'vision-model-required'});
  assert.equal(requests.length,0);
});
const streamResult=value=>new Response('data: '+JSON.stringify({choices:[{delta:{content:JSON.stringify(value)},finish_reason:null}]})+'\n\ndata: '+JSON.stringify({choices:[{delta:{},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});

async function fixture(t,options={}){
  const fixtureParent=await ensureDevelopmentDirectory(workspaceRoot,'runs');
  const fixtureRoot=await fs.mkdtemp(path.join(fixtureParent,'awiw-local-ai-')),dataDir=path.join(fixtureRoot,'.awiw-data'),runtimeRoot=path.join(fixtureRoot,'runtimes','local-ai'),requests=[],children=[],spec=options.catalog||catalog();
  const bodies=new Map([['engine',runtimeZip],['model-a',modelA],['model-b',modelB],['engine-gpu',runtimeZip],['engine-cpu',runtimeZip]]);
  const fetchImpl=async(url,init={})=>{
    requests.push({url,init});const custom=await options.fetchHook?.(url,init);if(custom)return custom;
    if(url.endsWith('/health'))return new Response('{"status":"ok"}',{headers:{'Content-Type':'application/json'}});
    if(url.endsWith('/apply-template'))return Response.json({prompt:JSON.parse(init.body).messages.map(message=>message.content).join('\n')});
    if(url.endsWith('/tokenize'))return Response.json({tokens:[1,2,3]});
    if(url.endsWith('/v1/chat/completions'))return streamResult({text:'비 오는 작은 카페'});
    const bytes=bodies.get(url.split('/').at(-1));assert.ok(bytes,'Only fixture URLs may be requested');const offset=Number(init.headers?.Range?.match(/bytes=(\d+)-/)?.[1]||0);
    return new Response(bytes.subarray(offset),{status:offset?206:200,headers:{'Content-Length':String(bytes.length-offset),...(offset?{'Content-Range':`bytes ${offset}-${bytes.length-1}/${bytes.length}`}:{})}});
  };
  const spawnProcess=(file,args,spawnOptions)=>{
    // The real-child fixture starts Node with an inert timer; it never executes
    // the package fixture, loads a model, opens a socket or uses a GPU.
    const child=options.realChild?spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:['ignore','pipe','pipe'],windowsHide:true,shell:false}):new EventEmitter();
    if(!options.realChild){child.stdout=new PassThrough();child.stderr=new PassThrough();}
    const kill=options.realChild?child.kill.bind(child):signal=>{queueMicrotask(()=>child.emit('close',0));return true;};
    child.kills=[];child.kill=signal=>{child.kills.push(signal);return kill(signal);};
    children.push({file,args,options:spawnOptions,child});options.spawnHook?.(children.at(-1));return child;
  };
  const manager=await options.createManager?.(dataDir);
  const runtime=await createLocalAiRuntime({dataDir,runtimeRoot,catalog:spec,platform:'win32',arch:'x64',fetchImpl,spawnProcess,allocatePort:async()=>42345,startupTimeoutMs:250,generationTimeoutMs:2000,idleMs:60000,...options.runtimeOptions,...(manager?{executionManager:manager}:{})});
  if(manager){manager.registerAdapter('local-ai',createLocalAiExecutionAdapter({runtime}));await manager.refresh();}
  t.after(async()=>{await runtime.close();await manager?.close();const offset=path.relative(fixtureParent,fixtureRoot);assert.ok(offset.startsWith('awiw-local-ai-')&&!path.isAbsolute(offset)&&!offset.includes(path.sep));await fs.rm(fixtureRoot,{recursive:true,force:true});});
  async function prepared(){await runtime.prepare();for(let index=0;index<150;index++){const state=await runtime.status();if(state.preparation.status!=='running'){assert.equal(state.preparation.status,'complete',state.preparation.error);return state;}await sleep(10);}assert.fail('Preparation fixture timed out');}
  return{runtime,dataDir,runtimeRoot,fixtureRoot,requests,children,prepared,spec,manager};
}

const comfyFixtureAdapter={listEnvironments:()=>[{id:'one',name:'Comfy fixture',root:'C:/fixture-comfy',ownership:'internal',resourceKeys:['gpu:local']}],listOperations:()=>[],readOperation:()=>({exists:false,confirmed:false})};
async function admittedFixture(t,options={}){
  const spec=catalog();spec.runtimes['win32-x64']=packageSpec('engine-gpu',runtimeZip,{executable:'llama-server.exe',version:'test',acceleration:'vulkan',fallback:packageSpec('engine-cpu',runtimeZip,{executable:'llama-server.exe',version:'test',acceleration:'cpu'})});
  return fixture(t,{catalog:spec,createManager:dataDir=>createExecutionEnvironmentManager({dataDir,adapters:{comfy:comfyFixtureAdapter}}),...options});
}
const acquireComfy=manager=>manager.acquire({adapterId:'comfy',environmentId:'one',consumer:'image-fixture',kind:'generation'});

test('a real owned idle child retains its GPU lease until confirmed exit before Comfy admission',async t=>{
  const f=await admittedFixture(t,{realChild:true});await f.prepared();await f.runtime.generate(input);await sleep(0);
  const listed=await f.manager.refresh();assert.equal(listed.default.registryId,'comfy:one');
  assert.ok(listed.items.filter(row=>row.adapterId==='local-ai').every(row=>row.defaultEligible===false));
  const worker=(await f.manager.listOperations()).items.find(row=>row.adapterId==='local-ai'&&row.phase!=='released');
  assert.equal(worker.kind,'worker');assert.equal(worker.owner.kind,'local-ai-process');assert.ok(worker.resourceKeys.includes('gpu:local'));
  const child=f.children[0].child;assert.ok(child.pid);assert.equal(child.exitCode,null);
  const generation=await acquireComfy(f.manager);
  assert.equal(f.manager.getOperation(worker.id).phase,'released');assert.ok(child.exitCode!==null||child.signalCode!==null);assert.deepEqual(child.kills,['SIGTERM']);
  assert.equal((await f.runtime.status()).activeModelId,null);
  // Observations are refreshed after shutdown; a cached worker must not block.
  assert.equal((await f.manager.listOperations()).items.filter(row=>row.phase!=='released').length,1);
  await generation.release();
});

test('active and queued AI requests retain their child and prevent other GPU admission',async t=>{
  const entered=Promise.withResolvers(),finish=Promise.withResolvers();let completions=0;
  const f=await admittedFixture(t,{fetchHook:url=>{if(url.endsWith('/v1/chat/completions')&&++completions===1){entered.resolve();return finish.promise;}}});await f.prepared();
  const active=f.runtime.generate(input);await entered.promise;
  const queued=f.runtime.generate({...input,modelId:'model-b'});
  try{await assert.rejects(acquireComfy(f.manager),{code:'execution_environment_busy'});assert.deepEqual(f.children[0].child.kills,[]);}
  finally{finish.resolve(streamResult({text:'done'}));await active;await queued;}
  assert.equal(f.children.length,2);await sleep(0);const native=await acquireComfy(f.manager);await native.release();
});

test('CPU AI work can overlap a Comfy GPU lease while GPU AI is rejected without spawning',async t=>{
  const f=await admittedFixture(t);await f.prepared();const native=await acquireComfy(f.manager);
  await assert.rejects(f.runtime.generate(input),{code:'execution_environment_busy'});assert.equal(f.children.length,0);
  await f.runtime.generate({...input,cpuOnly:true});await sleep(0);
  const worker=(await f.manager.listOperations()).items.find(row=>row.adapterId==='local-ai'&&row.phase!=='released');
  assert.equal(worker.environmentId,'cpu');assert.equal(worker.resourceKeys.includes('gpu:local'),false);
  assert.ok(f.children[0].file.includes('engine-cpu'));await native.release();
});

test('unconfirmed child shutdown keeps the lease and cannot silently start another consumer',async t=>{
  const f=await admittedFixture(t,{runtimeOptions:{stopTimeoutMs:5,killTimeoutMs:5},spawnHook:({child})=>{child.kill=signal=>{child.kills.push(signal);return true;};}});await f.prepared();await f.runtime.generate(input);await sleep(0);
  const worker=(await f.manager.listOperations()).items.find(row=>row.adapterId==='local-ai'&&row.phase!=='released');
  try{
    await assert.rejects(acquireComfy(f.manager),{code:'local-ai-stop-unconfirmed'});
    assert.deepEqual(f.children[0].child.kills,['SIGTERM','SIGKILL']);assert.notEqual(f.manager.getOperation(worker.id).phase,'released');
    assert.equal(f.children.length,1);
  }finally{f.children[0].child.emit('close',0);}
  await sleep(0);const native=await acquireComfy(f.manager);await native.release();
});

test('restarted management keeps an unknown prior AI owner reserved without adopting or killing its PID',async t=>{
  const f=await admittedFixture(t,{realChild:true});await f.prepared();await f.runtime.generate(input);await sleep(0);
  const worker=(await f.manager.listOperations()).items.find(row=>row.adapterId==='local-ai'&&row.phase!=='released');await f.manager.close();
  const reopenedRuntime=await createLocalAiRuntime({dataDir:f.dataDir,runtimeRoot:f.runtimeRoot,catalog:f.spec,platform:'win32',arch:'x64',fetchImpl:()=>{throw new Error('No network on restart');},spawnProcess:()=>{throw new Error('No PID adoption on restart');}});
  const restarted=await createExecutionEnvironmentManager({dataDir:f.dataDir,adapters:{comfy:comfyFixtureAdapter,'local-ai':createLocalAiExecutionAdapter({runtime:reopenedRuntime})}});
  try{
    await restarted.refresh();assert.equal((await restarted.listOperations()).items.find(row=>row.id===worker.id).phase,'reconciliation-required');
    await assert.rejects(acquireComfy(restarted),{code:'execution_environment_busy'});assert.deepEqual(f.children[0].child.kills,[]);
  }finally{await reopenedRuntime.close();await restarted.close();}
});

test('local AI preparation verifies packages, keeps licenses, installs atomically and survives restart without downloading again',async t=>{
  const {runtime,prepared,dataDir,runtimeRoot,requests,spec}=await fixture(t);assert.equal((await runtime.status()).ready,false);
  const state=await prepared();assert.equal(state.ready,true);assert.equal(state.preparation.downloadedBytes,runtimeZip.length+modelA.length+modelB.length);
  assert.equal(await fs.readFile(path.join(runtimeRoot,'engine/LICENSE'),'utf8'),'MIT license fixture');
  assert.deepEqual(await fs.readFile(path.join(dataDir,'local-ai/models/model-a.gguf')),modelA);assert.deepEqual(await fs.readdir(path.join(runtimeRoot,'downloads')),[]);
  assert.equal(await fs.lstat(path.join(dataDir,'local-ai/runtimes')).catch(()=>null),null);
  assert.equal(await fs.lstat(path.join(dataDir,'local-ai/downloads')).catch(()=>null),null);
  assert.ok(JSON.parse(await fs.readFile(path.join(dataDir,'local-ai/installed.json'),'utf8')).runtimes.engine);
  await runtime.close();const restarted=await createLocalAiRuntime({dataDir,runtimeRoot,catalog:spec,platform:'win32',arch:'x64',fetchImpl:()=>{throw Error('No downloads expected');}});t.after(()=>restarted.close());
  assert.equal((await restarted.status()).ready,true);await restarted.prepare();await sleep(20);assert.equal((await restarted.status()).preparation.status,'complete');assert.equal(requests.length,3);
});

test('a missing or overlapping runtime location cannot silently use the user data directory',async t=>{
  const {dataDir,runtimeRoot}=await fixture(t);
  for(const location of [undefined,'relative-runtime'])await assert.rejects(createLocalAiRuntime({dataDir,runtimeRoot:location}),{code:'local-ai-runtime-required'});
  for(const location of [path.join(dataDir,'local-ai'),path.join(dataDir,'local-ai/runtimes'),dataDir])await assert.rejects(createLocalAiRuntime({dataDir,runtimeRoot:location}),{code:'unsafe-ai-storage'});
  assert.equal(await fs.lstat(path.join(dataDir,'local-ai/runtimes')).catch(()=>null),null);
  assert.deepEqual(await fs.readdir(runtimeRoot),['downloads']);
});

test('verified executables in the previous data location are not discovered, moved or launched',async t=>{
  const {runtime,prepared,dataDir,runtimeRoot,spec,requests,children}=await fixture(t);await prepared();await runtime.close();
  const previous=path.join(dataDir,'local-ai/runtimes');await fs.mkdir(previous);
  await fs.rename(path.join(runtimeRoot,'engine'),path.join(previous,'engine'));
  const before=requests.length,restarted=await createLocalAiRuntime({dataDir,runtimeRoot,catalog:spec,platform:'win32',arch:'x64',fetchImpl:()=>{throw Error('No automatic downloads');},spawnProcess:()=>{throw Error('No old executable launch');}});t.after(()=>restarted.close());
  const state=await restarted.status();assert.equal(state.runtime.installed,false);assert.equal(state.ready,false);assert.ok(state.models.every(model=>model.installed));
  await assert.rejects(restarted.generate(input),{code:'local-ai-not-installed'});
  assert.equal(requests.length,before);assert.equal(children.length,0);assert.ok((await fs.stat(path.join(previous,'engine/llama-server.exe'))).isFile());
  assert.equal(await fs.lstat(path.join(runtimeRoot,'engine')).catch(()=>null),null);
});

test('a linked runtime ancestor is rejected before creating files beyond the application boundary',async t=>{
  const {dataDir,fixtureRoot}=await fixture(t),outside=path.join(fixtureRoot,'outside'),linked=path.join(fixtureRoot,'linked-runtimes');
  await fs.mkdir(outside);await fs.symlink(outside,linked,process.platform==='win32'?'junction':'dir');
  try{await assert.rejects(createLocalAiRuntime({dataDir,runtimeRoot:path.join(linked,'local-ai')}),{code:'unsafe-ai-storage'});assert.deepEqual(await fs.readdir(outside),[]);}
  finally{await fs.unlink(linked);}
});

test('a replaced executable directory is rejected without spawning a process',async t=>{
  const {runtime,prepared,runtimeRoot,fixtureRoot,children}=await fixture(t);await prepared();
  const original=path.join(fixtureRoot,'verified-engine');await fs.rename(path.join(runtimeRoot,'engine'),original);
  const linked=path.join(runtimeRoot,'engine');await fs.symlink(original,linked,process.platform==='win32'?'junction':'dir');
  try{await assert.rejects(runtime.status(),{code:'unsafe-ai-storage'});await assert.rejects(runtime.generate(input),{code:'unsafe-ai-storage'});assert.equal(children.length,0);}
  finally{await fs.unlink(linked);await fs.rename(original,linked);}
});

test('selected model pair persists, downloads only missing selected models, and retains previously installed weights',async t=>{
  const modelC=Buffer.from('verified fixture alternate family A model'),spec=catalog();spec.models.push(packageSpec('model-c',modelC,{context:8192,family:'family-a'}));
  const {runtime,prepared,dataDir,runtimeRoot,requests}=await fixture(t,{catalog:spec,fetchHook:url=>url.endsWith('/model-c')?new Response(modelC,{headers:{'Content-Length':String(modelC.length)}}):undefined});
  await prepared();const changed=await runtime.setPreferences({modelIds:['model-c','model-b']});
  assert.deepEqual(changed.selectedModelIds,['model-c','model-b']);assert.deepEqual(changed.defaultModelIds,changed.selectedModelIds);assert.equal(changed.ready,false);
  const before=requests.length;const ready=await prepared();assert.equal(ready.ready,true);
  assert.deepEqual(requests.slice(before).map(request=>request.url),['https://packages.example.test/model-c']);
  assert.deepEqual(await fs.readFile(path.join(dataDir,'local-ai/models/model-a.gguf')),modelA);
  assert.equal(ready.models.find(model=>model.id==='model-a').installed,true);assert.equal(ready.models.find(model=>model.id==='model-a').selected,false);
  await runtime.close();const restarted=await createLocalAiRuntime({dataDir,runtimeRoot,catalog:spec,platform:'win32',arch:'x64',fetchImpl:()=>{throw Error('No download expected');}});t.after(()=>restarted.close());
  const status=await restarted.status();assert.deepEqual(status.selectedModelIds,['model-c','model-b']);assert.equal(status.ready,true);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dataDir,'local-ai/preferences.json'),'utf8')).modelIds,['model-c','model-b']);
});

test('same-family pairs and preparation outside the saved selection are rejected before downloads',async t=>{
  const spec=catalog();spec.models.push(packageSpec('model-c',modelA,{family:'FAMILY-A'}));
  const {runtime,requests}=await fixture(t,{catalog:spec});
  await assert.rejects(runtime.setPreferences({modelIds:['model-a','model-c']}),{code:'same-model-family'});
  await assert.rejects(runtime.setPreferences({modelIds:['model-a','model-a']}),{code:'invalid-model-selection'});
  await assert.rejects(runtime.setPreferences({modelIds:['model-a','unknown']}),{code:'invalid-model-selection'});
  await assert.rejects(runtime.prepare({modelIds:['model-c','model-b']}),{code:'model-selection-changed'});
  assert.equal(requests.length,0);assert.deepEqual((await runtime.status()).selectedModelIds,['model-a','model-b']);
});

test('model selection is blocked during preparation and inference and remains unchanged',async t=>{
  let blockDownload=true,downloadStarted=false,inferenceStarted=false,release;
  const {runtime,prepared}=await fixture(t,{fetchHook:(url,init)=>{
    if(blockDownload&&url.endsWith('/model-a'))return new Response(new ReadableStream({start(controller){controller.enqueue(modelA.subarray(0,5));downloadStarted=true;init.signal.addEventListener('abort',()=>controller.error(init.signal.reason),{once:true});}}),{headers:{'Content-Length':String(modelA.length)}});
    if(url.endsWith('/v1/chat/completions')){inferenceStarted=true;return new Promise(resolve=>{release=()=>resolve(streamResult({text:'done'}));});}
  }});
  await runtime.prepare();while(!downloadStarted)await sleep(5);
  await assert.rejects(runtime.setPreferences({modelIds:['model-b','model-a']}),{code:'local-ai-busy'});
  await runtime.cancelPreparation();blockDownload=false;await prepared();
  const generation=runtime.generate(input);while(!inferenceStarted)await sleep(5);
  await assert.rejects(runtime.setPreferences({modelIds:['model-b','model-a']}),{code:'local-ai-busy'});
  assert.deepEqual((await runtime.status()).selectedModelIds,['model-a','model-b']);release();await generation;
});

test('partial model downloads resume at the exact byte offset and full SHA-256 is checked',async t=>{
  const {runtime,dataDir,runtimeRoot,prepared,requests}=await fixture(t);await fs.writeFile(path.join(runtimeRoot,'downloads/model-a.download.part'),modelA.subarray(0,8));
  await prepared();assert.equal(requests.find(request=>request.url.endsWith('/model-a')).init.headers.Range,'bytes=8-');assert.equal((await runtime.status()).models[0].installed,true);
});

test('corrupt package bytes are never installed and unsafe model IDs are rejected before any request',async t=>{
  const bad=catalog();bad.models[0].sha256='0'.repeat(64);const {runtime,requests,dataDir}=await fixture(t,{catalog:bad});
  await assert.rejects(runtime.prepare({modelIds:['../../foreign']}),{code:'invalid-model-selection'});assert.equal(requests.length,0);
  await runtime.prepare();for(let index=0;index<150&&(await runtime.status()).preparation.status==='running';index++)await sleep(10);
  const state=await runtime.status();assert.equal(state.preparation.status,'error');assert.match(state.preparation.error,/checksum/);assert.equal(state.models[0].installed,false);
  assert.equal(await fs.lstat(path.join(dataDir,'local-ai/models/model-a.gguf')).catch(()=>null),null);
});

test('cancelled preparation keeps verified packages and resumes a partial model without pretending to finish',async t=>{
  let block=true,started=false;
  const {runtime,prepared,dataDir,runtimeRoot,requests}=await fixture(t,{fetchHook:(url,init)=>{
    if(!block||!url.endsWith('/model-a'))return;
    return new Response(new ReadableStream({start(controller){controller.enqueue(modelA.subarray(0,5));started=true;init.signal.addEventListener('abort',()=>controller.error(init.signal.reason),{once:true});}}),{headers:{'Content-Length':String(modelA.length)}});
  }});
  await runtime.prepare();while(!started)await sleep(5);
  const partial=path.join(runtimeRoot,'downloads/model-a.download.part'),deadline=Date.now()+10000;
  while((await fs.stat(partial).catch(()=>null))?.size!==5&&Date.now()<deadline)await sleep(5);
  assert.equal((await fs.stat(partial)).size,5,'Cancel only after the first chunk is persisted so resumption has a real byte offset.');
  await runtime.cancelPreparation();const cancelled=await runtime.status();assert.equal(cancelled.preparation.status,'cancelled');assert.equal(cancelled.runtime.installed,true);assert.equal(cancelled.models[0].installed,false);
  assert.equal((await fs.stat(path.join(runtimeRoot,'downloads/model-a.download.part'))).size,5);block=false;await prepared();assert.equal(requests.filter(item=>item.url.endsWith('/model-a')).at(-1).init.headers.Range,'bytes=5-');
});

test('generation uses a private authenticated loopback process, structured streaming and validates the result',async t=>{
  const {runtime,prepared,children,requests}=await fixture(t);await prepared();assert.deepEqual(await runtime.generate(input),{text:'비 오는 작은 카페'});
  const launched=children[0];assert.equal(launched.options.windowsHide,true);assert.equal(launched.options.shell,false);assert.equal(launched.args[launched.args.indexOf('--host')+1],'127.0.0.1');assert.equal(launched.args[launched.args.indexOf('--n-gpu-layers')+1],'0');assert.ok(launched.args.includes('--no-webui'));
  assert.equal(launched.args[launched.args.indexOf('--sleep-idle-seconds')+1],'60');
  const request=requests.find(item=>item.url.endsWith('/v1/chat/completions')),body=JSON.parse(request.init.body);assert.match(request.init.headers.Authorization,/^Bearer [a-f0-9]{64}$/);assert.equal(body.stream,true);assert.deepEqual(body.response_format.json_schema.schema,outputSchema);
  await runtime.generate(input);assert.equal(children.length,1);await runtime.generate({...input,modelId:'model-b'});assert.equal(children.length,2);assert.equal(children[0].child.kills.length,1);
});

test('GPU process failure falls back to a separately verified CPU runtime',async t=>{
  const spec=catalog();spec.runtimes['win32-x64']=packageSpec('engine-gpu',runtimeZip,{executable:'llama-server.exe',version:'test',acceleration:'vulkan',fallback:packageSpec('engine-cpu',runtimeZip,{executable:'llama-server.exe',version:'test',acceleration:'cpu'})});
  const {runtime,prepared,children}=await fixture(t,{catalog:spec,spawnHook:({file,child})=>{if(file.includes('engine-gpu'))queueMicrotask(()=>child.emit('close',1));}});await prepared();assert.deepEqual(await runtime.generate(input),{text:'비 오는 작은 카페'});
  assert.equal(children.length,2);assert.equal(children[0].args[children[0].args.indexOf('--n-gpu-layers')+1],'99');assert.equal((await runtime.status()).runtime.backend,'cpu');assert.match((await runtime.status()).runtime.fallbackReason,/GPU engine unavailable/);
});

test('generation cancellation aborts actual inference and terminates only its owned process',async t=>{
  let inferenceStarted=false;
  const {runtime,prepared,children}=await fixture(t,{fetchHook:(url,init)=>{
    if(!url.endsWith('/v1/chat/completions'))return;
    inferenceStarted=true;return new Promise((resolve,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}));
  }});await prepared();const controller=new AbortController(),result=runtime.generate({...input,signal:controller.signal});const rejected=assert.rejects(result,{code:'generation-cancelled'});
  while(!inferenceStarted)await sleep(5);controller.abort();await rejected;assert.ok(children[0].child.kills.length);assert.equal((await runtime.status()).activeModelId,null);
});

test('queued cancellation does not interrupt the active request and generation stays serial',async t=>{
  let release,started=false;
  const {runtime,prepared,children}=await fixture(t,{fetchHook:url=>{if(url.endsWith('/v1/chat/completions')){started=true;return new Promise(resolve=>{release=()=>resolve(streamResult({text:'done'}));});}}});await prepared();
  const active=runtime.generate(input);while(!started)await sleep(5);const controller=new AbortController(),queued=runtime.generate({...input,modelId:'model-b',signal:controller.signal});const rejected=assert.rejects(queued,{code:'generation-cancelled'});controller.abort();await rejected;assert.equal(children[0].child.kills.length,0);release();await active;assert.equal(children.length,1);
});

test('invalid structured answers and generation deadlines are honest errors',async t=>{
  let timeout=false;
  const {runtime,prepared}=await fixture(t,{runtimeOptions:{generationTimeoutMs:80},fetchHook:(url,init)=>{
    if(!url.endsWith('/v1/chat/completions'))return;
    return timeout?new Promise((resolve,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true})):streamResult({wrong:'not an answer'});
  }});await prepared();await assert.rejects(runtime.generate(input),{code:'invalid-ai-output'});timeout=true;await assert.rejects(runtime.generate(input),{code:'ai-generation-timeout'});
});

test('runtime ZIP extraction rejects traversal, link entries and output size bombs before writing them',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-ai-zip-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  for(const [index,entry] of [{name:'../outside.exe'},{name:'C:/outside.exe'},{name:'link',mode:0xa000}].entries()){
    const archive=path.join(root,index+'.zip'),destination=path.join(root,'out'+index);await fs.mkdir(destination);await fs.writeFile(archive,zip([entry]));await assert.rejects(extractLocalAiZip(archive,destination),{code:'invalid-runtime-archive'});assert.deepEqual(await fs.readdir(destination),[]);
  }
  const archive=path.join(root,'bomb.zip'),destination=path.join(root,'bomb');await fs.mkdir(destination);await fs.writeFile(archive,runtimeZip);await assert.rejects(extractLocalAiZip(archive,destination,{maxBytes:1}),{code:'invalid-runtime-archive'});
});

test('unsupported platforms do not download or pretend to be available; schema checks preserve hard limits',async t=>{
  const {runtime,requests}=await fixture(t,{runtimeOptions:{platform:'unsupported'}});assert.equal((await runtime.status()).status,'unsupported');await assert.rejects(runtime.prepare(),{code:'unsupported-platform'});assert.equal(requests.length,0);
  assert.throws(()=>validateLocalAiOutput({text:'',other:true},outputSchema),{code:'invalid-ai-output'});
  assert.throws(()=>validateLocalAiOutput({items:[1,2]}, {type:'object',properties:{items:{type:'array',maxItems:1,items:{type:'number'}}}}),{code:'invalid-ai-output'});
});

test('context capacity is checked with actual engine tokenization before inference, without truncating input',async t=>{
  const {runtime,prepared,requests}=await fixture(t,{fetchHook:url=>url.endsWith('/tokenize')?Response.json({tokens:Array(8000).fill(42)}):undefined});await prepared();
  await assert.rejects(runtime.generate(input),{code:'ai-context-too-large'});assert.equal(requests.filter(request=>request.url.endsWith('/v1/chat/completions')).length,0);
  const rendered=JSON.parse(requests.find(request=>request.url.endsWith('/apply-template')).init.body);assert.deepEqual(rendered.messages,input.messages);
});
