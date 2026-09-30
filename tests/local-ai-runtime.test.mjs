import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {createLocalAiRuntime,extractLocalAiZip,validateLocalAiOutput} from '../backend/local-ai-runtime.mjs';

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
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-local-ai-')),requests=[],children=[],spec=options.catalog||catalog();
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
    const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kills=[];child.kill=signal=>{child.kills.push(signal);queueMicrotask(()=>child.emit('close',0));return true;};
    children.push({file,args,options:spawnOptions,child});options.spawnHook?.(children.at(-1));return child;
  };
  const runtime=await createLocalAiRuntime({dataDir,catalog:spec,platform:'win32',arch:'x64',fetchImpl,spawnProcess,allocatePort:async()=>42345,startupTimeoutMs:250,generationTimeoutMs:2000,idleMs:60000,...options.runtimeOptions});
  t.after(async()=>{await runtime.close();await fs.rm(dataDir,{recursive:true,force:true});});
  async function prepared(){await runtime.prepare();for(let index=0;index<150;index++){const state=await runtime.status();if(state.preparation.status!=='running'){assert.equal(state.preparation.status,'complete',state.preparation.error);return state;}await sleep(10);}assert.fail('Preparation fixture timed out');}
  return{runtime,dataDir,requests,children,prepared,spec};
}

test('local AI preparation verifies packages, keeps licenses, installs atomically and survives restart without downloading again',async t=>{
  const {runtime,prepared,dataDir,requests,spec}=await fixture(t);assert.equal((await runtime.status()).ready,false);
  const state=await prepared();assert.equal(state.ready,true);assert.equal(state.preparation.downloadedBytes,runtimeZip.length+modelA.length+modelB.length);
  assert.equal(await fs.readFile(path.join(dataDir,'local-ai/runtimes/engine/LICENSE'),'utf8'),'MIT license fixture');
  assert.deepEqual(await fs.readFile(path.join(dataDir,'local-ai/models/model-a.gguf')),modelA);assert.deepEqual(await fs.readdir(path.join(dataDir,'local-ai/downloads')),[]);
  await runtime.close();const restarted=await createLocalAiRuntime({dataDir,catalog:spec,platform:'win32',arch:'x64',fetchImpl:()=>{throw Error('No downloads expected');}});t.after(()=>restarted.close());
  assert.equal((await restarted.status()).ready,true);await restarted.prepare();await sleep(20);assert.equal((await restarted.status()).preparation.status,'complete');assert.equal(requests.length,3);
});

test('selected model pair persists, downloads only missing selected models, and retains previously installed weights',async t=>{
  const modelC=Buffer.from('verified fixture alternate family A model'),spec=catalog();spec.models.push(packageSpec('model-c',modelC,{context:8192,family:'family-a'}));
  const {runtime,prepared,dataDir,requests}=await fixture(t,{catalog:spec,fetchHook:url=>url.endsWith('/model-c')?new Response(modelC,{headers:{'Content-Length':String(modelC.length)}}):undefined});
  await prepared();const changed=await runtime.setPreferences({modelIds:['model-c','model-b']});
  assert.deepEqual(changed.selectedModelIds,['model-c','model-b']);assert.deepEqual(changed.defaultModelIds,changed.selectedModelIds);assert.equal(changed.ready,false);
  const before=requests.length;const ready=await prepared();assert.equal(ready.ready,true);
  assert.deepEqual(requests.slice(before).map(request=>request.url),['https://packages.example.test/model-c']);
  assert.deepEqual(await fs.readFile(path.join(dataDir,'local-ai/models/model-a.gguf')),modelA);
  assert.equal(ready.models.find(model=>model.id==='model-a').installed,true);assert.equal(ready.models.find(model=>model.id==='model-a').selected,false);
  await runtime.close();const restarted=await createLocalAiRuntime({dataDir,catalog:spec,platform:'win32',arch:'x64',fetchImpl:()=>{throw Error('No download expected');}});t.after(()=>restarted.close());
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
  const {runtime,dataDir,prepared,requests}=await fixture(t);await fs.writeFile(path.join(dataDir,'local-ai/downloads/model-a.download.part'),modelA.subarray(0,8));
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
  const {runtime,prepared,dataDir,requests}=await fixture(t,{fetchHook:(url,init)=>{
    if(!block||!url.endsWith('/model-a'))return;
    return new Response(new ReadableStream({start(controller){controller.enqueue(modelA.subarray(0,5));started=true;init.signal.addEventListener('abort',()=>controller.error(init.signal.reason),{once:true});}}),{headers:{'Content-Length':String(modelA.length)}});
  }});
  await runtime.prepare();while(!started)await sleep(5);await sleep(20);await runtime.cancelPreparation();const cancelled=await runtime.status();assert.equal(cancelled.preparation.status,'cancelled');assert.equal(cancelled.runtime.installed,true);assert.equal(cancelled.models[0].installed,false);
  assert.equal((await fs.stat(path.join(dataDir,'local-ai/downloads/model-a.download.part'))).size,5);block=false;await prepared();assert.equal(requests.filter(item=>item.url.endsWith('/model-a')).at(-1).init.headers.Range,'bytes=5-');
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
