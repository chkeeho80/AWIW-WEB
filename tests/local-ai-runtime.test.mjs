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
const gpuCatalog=()=>{const spec=catalog();spec.runtimes['win32-x64']=packageSpec('engine-gpu',runtimeZip,{executable:'llama-server.exe',version:'test',acceleration:'vulkan',fallback:packageSpec('engine-cpu',runtimeZip,{executable:'llama-server.exe',version:'test',acceleration:'cpu'})});return spec;};
const outputSchema={type:'object',required:['text'],additionalProperties:false,properties:{text:{type:'string',minLength:1,maxLength:200}}};
const input={modelId:'model-a',messages:[{role:'system',content:'Return a scene.'},{role:'user',content:'비 오는 밤'}],schema:outputSchema};

test('capacity-only admission measures the exact generation request and returns no completion or semantic approval',async t=>{
  const spec=catalog();spec.models[0].extraSystemInstruction='Catalog instruction stays exact.';
  const f=await fixture(t,{catalog:spec});await f.prepared();
  const args={...input,maxTokens:700,reasoningTokens:128,samplingProfile:'grounded',unloadAfter:true};
  const before=structuredClone(args),receipt=await f.runtime.admit(args);
  assert.deepEqual(args,before);assert.equal(receipt.admitted,true);assert.equal(receipt.semanticApproval,false);assert.equal(receipt.pixelApproval,false);
  assert.equal(Object.isFrozen(f.runtime.contextAdmission),true);assert.deepEqual(f.runtime.contextAdmission,{kind:'native-template-tokenize',rejectBeforeGeneration:true,capacityOnly:true});
  assert.equal(Object.isFrozen(receipt),true);assert.equal(Object.isFrozen(receipt.measurement),true);
  assert.deepEqual(receipt.model,{id:'model-a',sha256:spec.models[0].sha256,context:8192});
  assert.deepEqual(receipt.measurement,{contextTokens:8192,textTokens:3,visionReservedTokens:0,outputTokens:860,totalTokens:895});
  assert.equal(f.requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,0);
  const template=f.requests.findLast(row=>row.url.endsWith('/apply-template')).init.body;
  assert.equal(receipt.requestDigest,sha(template));
  assert.equal(receipt.inputDigest,sha(JSON.stringify({modelId:args.modelId,messages:args.messages,schema:args.schema,maxTokens:700,reasoningTokens:128,samplingProfile:'grounded',cpuOnly:false,reserveImageTokens:0})));
  assert.equal((await f.runtime.status()).activeModelId,null);assert.deepEqual(f.children[0].child.kills,['SIGTERM']);
  await f.runtime.generate({...args,get reserveImageTokens(){throw new Error('An unknown existing generate option must not be read.');}});
  const completion=f.requests.findLast(row=>row.url.endsWith('/v1/chat/completions')).init.body;
  assert.equal(completion,template,'The existing generate request body/defaults remain byte-exact after capacity-only admission.');
  assert.equal(f.children.length,2);assert.deepEqual(f.children[1].child.kills,['SIGTERM']);
});

test('capacity-only admission reserves the complete known image budget without transmitting dummy images',async t=>{
  const projector=Buffer.from('capacity vision projector'),spec=catalog();spec.models[0].projector=packageSpec('projector-a',projector);
  const f=await fixture(t,{catalog:spec,fetchHook:url=>url.endsWith('/projector-a')?new Response(projector,{headers:{'Content-Length':String(projector.length)}}):undefined});
  await f.prepared();await assert.rejects(f.runtime.admit({...input,reserveImageTokens:1024,unloadAfter:true}),{code:'vision-not-installed'});
  await f.runtime.prepare({visionModelId:'model-a'});
  while((await f.runtime.status()).preparation.status==='running')await sleep(10);
  const args={...input,messages:[{role:'system',content:'Full source, correction and frozen facts remain exact.'},{role:'user',content:'한글 Ω\nActual source fields and all six future observations.'}],maxTokens:2100,reserveImageTokens:2048,unloadAfter:true};
  const receipt=await f.runtime.admit(args);
  assert.equal(receipt.measurement.visionReservedTokens,2048);assert.equal(receipt.measurement.outputTokens,2100);assert.equal(receipt.measurement.totalTokens,4183);
  const template=JSON.parse(f.requests.findLast(row=>row.url.endsWith('/apply-template')).init.body);
  assert.deepEqual(template.messages,args.messages);assert.deepEqual(template.response_format.json_schema.schema,args.schema);
  assert.equal(JSON.stringify(template).includes('data:image'),false);assert.ok(f.children.at(-1).args.includes('--mmproj'));
  assert.equal(f.requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,0);
});

test('capacity-only admission cannot lower actual image counts and rejects measured overflow without completion',async t=>{
  const projector=Buffer.from('capacity image floor projector'),spec=catalog();spec.models[0].projector=packageSpec('projector-a',projector);
  let tokenCount=3;
  const f=await fixture(t,{catalog:spec,fetchHook:url=>url.endsWith('/projector-a')?new Response(projector,{headers:{'Content-Length':String(projector.length)}}):url.endsWith('/tokenize')?Response.json({tokens:Array(tokenCount).fill(1)}):undefined});
  await f.prepared();await f.runtime.prepare({visionModelId:'model-a'});while((await f.runtime.status()).preparation.status==='running')await sleep(10);
  const args={...input,messages:[{role:'user',content:[{type:'text',text:'Complete unchanged image context.'},...Array.from({length:2},()=>({type:'image_url',image_url:{url:'data:image/png;base64,aW1hZ2U='}}))]}],maxTokens:2100,reserveImageTokens:1024,unloadAfter:true};
  const receipt=await f.runtime.admit(args);assert.equal(receipt.measurement.visionReservedTokens,2048);
  assert.ok(!f.requests.findLast(row=>row.url.endsWith('/apply-template')).init.body.includes('aW1hZ2U='));
  tokenCount=4100;await assert.rejects(f.runtime.admit(args),{code:'ai-context-too-large'});
  assert.equal(f.requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,0);
  assert.ok(f.children.every(row=>row.child.kills.length===1));assert.equal((await f.runtime.status()).activeModelId,null);
});

test('capacity-only admission preserves the existing reasoning fallback and full output clamp',async t=>{
  const f=await fixture(t,{fetchHook:url=>url.endsWith('/tokenize')?Response.json({tokens:Array(6000).fill(1)}):undefined});await f.prepared();
  const receipt=await f.runtime.admit({...input,maxTokens:2100,reasoningTokens:128,unloadAfter:true});
  assert.deepEqual(receipt.measurement,{contextTokens:8192,textTokens:6000,visionReservedTokens:0,outputTokens:2100,totalTokens:8132});
  const templates=f.requests.filter(row=>row.url.endsWith('/apply-template')).map(row=>JSON.parse(row.init.body));
  assert.deepEqual(templates.map(row=>row.max_tokens),[2260,2100]);assert.equal(templates[1].reasoning_budget_tokens,0);
  assert.deepEqual(templates[0].messages,templates[1].messages);assert.deepEqual(templates[0].response_format,templates[1].response_format);
  await assert.rejects(f.runtime.admit({...input,maxTokens:6208,unloadAfter:true}),{code:'ai-context-too-large'});
  assert.equal(JSON.parse(f.requests.findLast(row=>row.url.endsWith('/apply-template')).init.body).max_tokens,4096,
    'Capacity-only admission keeps the existing native JSON output clamp; it never raises it to the caller allowance.');
  assert.equal(f.requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,0);
});

test('capacity-only admission rejects unknown models, invalid image reserves and missing vision capability before launch',async t=>{
  const f=await fixture(t);
  await assert.rejects(f.runtime.admit(),{code:'invalid-model-selection'});
  await assert.rejects(f.runtime.generate(),{code:'invalid-model-selection'});
  await assert.rejects(f.runtime.admit({...input,modelId:'comfy-only-model'}),{code:'invalid-model-selection'});
  for(const reserveImageTokens of[-1,1,1025,6145,7168,NaN,Infinity,'1024',null])
    await assert.rejects(f.runtime.admit({...input,reserveImageTokens}),{code:'invalid-ai-execution'});
  await assert.rejects(f.runtime.admit({...input,reserveImageTokens:1024}),{code:'vision-model-required'});
  await assert.rejects(f.runtime.admit({...input,messages:[{role:'user',content:'x'.repeat(65537)}]}),{code:'invalid-ai-messages'});
  const unknownRef={type:'object',properties:{text:{$ref:'#/$defs/missing'}},required:['text']};
  await assert.rejects(f.runtime.admit({...input,schema:unknownRef}),{code:'invalid-schema'});
  assert.equal(f.requests.length,0);assert.equal(f.children.length,0);
});

test('capacity-only admission shares cancellation, queued ownership and confirmed unload with generation',async t=>{
  const entered=Promise.withResolvers();
  const f=await admittedFixture(t,{fetchHook:(url,init)=>url.endsWith('/tokenize')?(entered.resolve(),new Promise((resolve,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}))):undefined});await f.prepared();
  const controller=new AbortController(),pending=f.runtime.admit({...input,signal:controller.signal,unloadAfter:true}),rejected=assert.rejects(pending,{code:'generation-cancelled'});
  await entered.promise;const worker=(await f.manager.listOperations({reconcile:false})).items.find(row=>row.adapterId==='local-ai'&&row.phase!=='released');
  await assert.rejects(acquireComfy(f.manager),{code:'execution_environment_busy'});
  const queuedController=new AbortController(),queued=f.runtime.admit({...input,modelId:'model-b',signal:queuedController.signal,unloadAfter:true}),queuedRejected=assert.rejects(queued,{code:'generation-cancelled'});
  queuedController.abort();await queuedRejected;assert.equal(f.children.length,1);
  controller.abort();await rejected;const generation=await acquireComfy(f.manager);
  assert.equal(f.manager.getOperation(worker.id).phase,'released');assert.deepEqual(f.children[0].child.kills,['SIGTERM']);
  assert.equal(f.requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,0);await generation.release();
});

test('capacity-only admission retries one preflight reset with the same exact request and no completion',async t=>{
  let tokenizations=0;
  const f=await fixture(t,{fetchHook:url=>{if(url.endsWith('/tokenize')&&++tokenizations===1)throw new TypeError('fetch failed',{cause:Object.assign(new Error('fixture preflight reset'),{code:'ECONNRESET'})});}});await f.prepared();
  const args={...input,maxTokens:700,reasoningTokens:128,samplingProfile:'grounded',unloadAfter:true},receipt=await f.runtime.admit(args);
  const templates=f.requests.filter(row=>row.url.endsWith('/apply-template'));
  assert.equal(templates.length,2);assert.equal(templates[0].init.body,templates[1].init.body);
  assert.equal(receipt.requestDigest,sha(templates[1].init.body));assert.equal(receipt.measurement.outputTokens,860);
  assert.equal(f.children.length,2);assert.ok(f.children.every(row=>row.child.kills.length===1));
  assert.equal(f.requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,0);
});

test('text evidence rejects placeholders through pattern and retains length and branch limits',()=>{
  const evidence={type:'string',minLength:1,maxLength:240,pattern:'^.*[A-Za-z]{3}.*$'};
  const schema={type:'object',required:['evidence'],additionalProperties:false,properties:{evidence}};
  assert.deepEqual(validateLocalAiOutput({evidence:'char-0 imagePrompt depicts the navy suit and one actor.'},schema),{evidence:'char-0 imagePrompt depicts the navy suit and one actor.'});
  for(const value of ['N/A',' ','\t','123','x'.repeat(241)])assert.throws(()=>validateLocalAiOutput({evidence:value},schema),cause=>cause.code==='invalid-ai-output'&&cause.message.includes('$.evidence'));
  const branched={type:'string',pattern:'^passed$',oneOf:[{type:'string',maxLength:6},{type:'number'}]};
  assert.equal(validateLocalAiOutput('passed',branched),'passed');
  assert.throws(()=>validateLocalAiOutput('broken',branched),{code:'invalid-ai-output'});
  assert.throws(()=>validateLocalAiOutput('word',{type:'string',pattern:'['}),{code:'invalid-schema'});
  assert.throws(()=>validateLocalAiOutput('word',{type:'string',pattern:4}),{code:'invalid-schema'});
});

test('structured oneOf accepts exactly one root or nested branch and also enforces sibling constraints',()=>{
  const passed={type:'object',additionalProperties:false,required:['verdict','correction'],properties:{verdict:{type:'string',enum:['passed']},correction:{type:'string',enum:['']}}};
  const repair={type:'object',additionalProperties:false,required:['verdict','correction'],properties:{verdict:{type:'string',enum:['needs-repair']},correction:{type:'string',minLength:1,maxLength:80}}};
  const union={oneOf:[passed,repair]},yes={verdict:'passed',correction:''},no={verdict:'needs-repair',correction:'Restore the actual final position.'};
  for(const value of [yes,no])assert.deepEqual(validateLocalAiOutput(value,union),value);
  for(const value of [{verdict:'passed',correction:'N/A'},{verdict:'needs-repair',correction:''},{verdict:'unknown',correction:''},null]){
    assert.throws(()=>validateLocalAiOutput(value,union),{code:'invalid-ai-output'});
  }
  const nested={type:'object',required:['checks'],additionalProperties:false,properties:{checks:{type:'array',minItems:2,maxItems:2,items:union}}};
  assert.deepEqual(validateLocalAiOutput({checks:[yes,no]},nested),{checks:[yes,no]});
  assert.throws(()=>validateLocalAiOutput({checks:[yes,{verdict:'passed',correction:'N/A'}]},nested),error=>error.code==='invalid-ai-output'&&error.message.includes('$.checks[1]'));
  assert.throws(()=>validateLocalAiOutput({checks:[yes]},nested),{code:'invalid-ai-output'});
  const overlapping={type:'number',oneOf:[{type:'number',minimum:0},{type:'integer',maximum:10}]};
  assert.equal(validateLocalAiOutput(1.5,overlapping),1.5);
  assert.throws(()=>validateLocalAiOutput(1,overlapping),{code:'invalid-ai-output'});
  assert.throws(()=>validateLocalAiOutput(-.5,overlapping),{code:'invalid-ai-output'});
  // Matching one branch is necessary but does not bypass sibling type, enum,
  // object properties or array bounds on the same schema node.
  assert.equal(validateLocalAiOutput('abc',{type:'string',maxLength:3,oneOf:[{type:'string',minLength:1},{type:'number'}]}),'abc');
  assert.throws(()=>validateLocalAiOutput('abcd',{type:'string',maxLength:3,oneOf:[{type:'string',minLength:1},{type:'number'}]}),{code:'invalid-ai-output'});
  assert.throws(()=>validateLocalAiOutput(3,{type:'string',oneOf:[{type:'number'},{type:'boolean'}]}),{code:'invalid-ai-output'});
  assert.throws(()=>validateLocalAiOutput('bad',{enum:['allowed'],oneOf:[{type:'string'},{type:'number'}]}),{code:'invalid-ai-output'});
  const siblingObject={type:'object',required:['text'],additionalProperties:false,properties:{text:{type:'string',maxLength:2}},oneOf:[{type:'object'},{type:'array'}]};
  assert.throws(()=>validateLocalAiOutput({text:'long'},siblingObject),{code:'invalid-ai-output'});
  assert.throws(()=>validateLocalAiOutput({text:'ok',extra:true},siblingObject),{code:'invalid-ai-output'});
});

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
  await assert.rejects(runtime.generate({...input,unloadAfter:1}),{code:'invalid-ai-execution'});
  for(const reasoningTokens of [-1,1025,1.5,NaN,Infinity,'128',null])await assert.rejects(runtime.generate({...input,reasoningTokens}),{code:'invalid-ai-execution'});
  assert.equal(children.length,0);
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
  const runtimeOptions={dataDir,runtimeRoot,catalog:spec,platform:'win32',arch:'x64',fetchImpl,spawnProcess,allocatePort:async()=>42345,startupTimeoutMs:250,generationTimeoutMs:2000,idleMs:60000,...options.runtimeOptions,...(manager?{executionManager:manager}:{})};
  const runtime=await createLocalAiRuntime(runtimeOptions);
  if(manager){manager.registerAdapter('local-ai',createLocalAiExecutionAdapter({runtime}));await manager.refresh();}
  t.after(async()=>{await runtime.close();await manager?.close();const offset=path.relative(fixtureParent,fixtureRoot);assert.ok(offset.startsWith('awiw-local-ai-')&&!path.isAbsolute(offset)&&!offset.includes(path.sep));await fs.rm(fixtureRoot,{recursive:true,force:true});});
  async function prepared(){await runtime.prepare();for(let index=0;index<150;index++){const state=await runtime.status();if(state.preparation.status!=='running'){assert.equal(state.preparation.status,'complete',state.preparation.error);return state;}await sleep(10);}assert.fail('Preparation fixture timed out');}
  async function reopen(){const reopened=await createLocalAiRuntime(runtimeOptions);t.after(()=>reopened.close());return reopened;}
  return{runtime,dataDir,runtimeRoot,fixtureRoot,requests,children,prepared,spec,manager,reopen};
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

test('consecutive retained text scopes reuse one real child and immediate Comfy admission waits for confirmed exit and lease release',async t=>{
  const events=[],f=await admittedFixture(t,{realChild:true});await f.prepared();
  const binding=await f.manager.bindNewWork({adapterId:'comfy',environmentId:'one'});
  const request={...input,unloadAfter:false,reasoningTokens:128};
  assert.deepEqual(await f.runtime.generate(request),{text:'비 오는 작은 카페'});
  const worker=(await f.manager.listOperations({reconcile:false})).items.find(row=>row.adapterId==='local-ai'&&row.phase!=='released');
  const child=f.children[0].child;assert.ok(child.pid);assert.equal(child.exitCode,null);assert.deepEqual(child.kills,[]);
  child.once('close',()=>events.push('child-close'));
  assert.deepEqual(await f.runtime.generate({...request,messages:[{role:'system',content:'Return the next independent scene.'},{role:'user',content:'A new complete request.'}]}),{text:'비 오는 작은 카페'});
  // Deliberately no sleep, status/refresh call or other await between the last
  // answer and native admission: exercise the caller/finalizer handoff boundary.
  const generation=await f.manager.acquire({adapterId:'comfy',environmentId:'one',consumer:'image-fixture',kind:'generation',binding});
  events.push('native-admitted');
  assert.equal(f.children.length,1,'Same model, text mode and residency policy must reuse the existing process.');
  assert.equal(f.requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,2);
  assert.deepEqual(events,['child-close','native-admitted']);
  assert.deepEqual(child.kills,['SIGTERM']);assert.ok(child.exitCode!==null||child.signalCode!==null);
  assert.equal(f.manager.getOperation(worker.id).phase,'released');assert.deepEqual(generation.binding,binding);
  assert.equal(f.manager.selection().registryId,'comfy:one');assert.equal((await f.runtime.status()).activeModelId,null);
  const active=(await f.manager.listOperations({reconcile:false})).items.filter(row=>row.phase!=='released');
  assert.deepEqual(active.map(row=>row.id),[generation.id]);await generation.release();
});

test('canceling a retained model request releases its worker only after shutdown and keeps competing GPU work blocked while active',async t=>{
  const entered=Promise.withResolvers();let completions=0;
  const f=await admittedFixture(t,{fetchHook:(url,init)=>{
    if(url.endsWith('/v1/chat/completions')&&++completions===2){entered.resolve();return new Promise((resolve,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}));}
  }});await f.prepared();await f.runtime.generate({...input,unloadAfter:false});
  const worker=(await f.manager.listOperations({reconcile:false})).items.find(row=>row.adapterId==='local-ai'&&row.phase!=='released');
  const controller=new AbortController(),pending=f.runtime.generate({...input,unloadAfter:false,signal:controller.signal});
  const rejected=assert.rejects(pending,{code:'generation-cancelled'});await entered.promise;
  assert.equal(f.children.length,1);assert.deepEqual(f.children[0].child.kills,[]);
  await assert.rejects(acquireComfy(f.manager),{code:'execution_environment_busy'});
  assert.notEqual(f.manager.getOperation(worker.id).phase,'released');
  controller.abort();await rejected;
  const generation=await acquireComfy(f.manager);
  assert.equal(f.manager.getOperation(worker.id).phase,'released');assert.equal((await f.runtime.status()).activeModelId,null);
  assert.deepEqual(f.children[0].child.kills,['SIGTERM']);await generation.release();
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

async function preparationOutcome(runtime){
  await runtime.prepare();
  for(let index=0;index<150;index++){
    const state=await runtime.status();if(state.preparation.status!=='running')return state;await sleep(10);
  }
  assert.fail('Preparation outcome fixture timed out');
}

test('runtime directory publication retries a temporary lock without re-extracting or registering before success',async t=>{
  const calls=[];let extractions=0,f;
  f=await fixture(t,{runtimeOptions:{
    extractArchive:async(...args)=>{extractions++;await extractLocalAiZip(...args);},
    renameRuntimeDirectory:async(from,to)=>{
      calls.push([from,to]);
      assert.equal(await fs.readFile(path.join(from,'llama-server.exe'),'utf8'),'test engine');
      assert.equal(await fs.lstat(path.join(f.dataDir,'local-ai/installed.json')).catch(()=>null),null);
      if(calls.length===1)throw Object.assign(new Error('Temporary package publication lock'),{code:'EPERM'});
      await fs.rename(from,to);
    },
  }});
  const state=await f.prepared();
  assert.equal(state.runtime.installed,true);assert.equal(calls.length,2);assert.deepEqual(calls[1],calls[0]);
  assert.equal(extractions,1);assert.equal(f.requests.filter(row=>row.url.endsWith('/engine')).length,1);
  const receipts=JSON.parse(await fs.readFile(path.join(f.dataDir,'local-ai/installed.json'),'utf8'));
  assert.equal(receipts.runtimes.engine.sha256,f.spec.runtimes['win32-x64'].sha256);
  assert.equal(f.children.length,0);
});

test('exhausted runtime directory locks preserve the original error and never register an uninstalled runtime',async t=>{
  const calls=[],failure=Object.assign(new Error('Persistent package publication lock'),{code:'EPERM'});
  const f=await fixture(t,{runtimeOptions:{renameRuntimeDirectory:async(...paths)=>{calls.push(paths);throw failure;}}});
  const state=await preparationOutcome(f.runtime);
  assert.equal(state.preparation.status,'error');assert.equal(state.preparation.error,failure.message);
  assert.equal(calls.length,6);assert.ok(calls.every(paths=>paths[0]===calls[0][0]&&paths[1]===calls[0][1]));
  assert.equal(state.ready,false);assert.equal(state.runtime.installed,false);
  assert.equal(await fs.lstat(path.join(f.runtimeRoot,'engine')).catch(()=>null),null);
  assert.equal(await fs.lstat(path.join(f.dataDir,'local-ai/installed.json')).catch(()=>null),null);
  assert.equal((await fs.readdir(f.runtimeRoot)).some(name=>name.endsWith('.staging')),false);
  assert.equal(f.children.length,0);
});

test('a non-lock runtime directory error is not retried or registered',async t=>{
  let attempts=0;const failure=Object.assign(new Error('Package publication has no disk space'),{code:'ENOSPC'});
  const f=await fixture(t,{runtimeOptions:{renameRuntimeDirectory:async()=>{attempts++;throw failure;}}});
  const state=await preparationOutcome(f.runtime);
  assert.equal(state.preparation.status,'error');assert.equal(state.preparation.error,failure.message);assert.equal(attempts,1);
  assert.equal(state.runtime.installed,false);assert.equal(await fs.lstat(path.join(f.dataDir,'local-ai/installed.json')).catch(()=>null),null);
  assert.equal(await fs.lstat(path.join(f.runtimeRoot,'engine')).catch(()=>null),null);assert.equal(f.children.length,0);
});

test('cancellation during a runtime directory lock prevents the next publication attempt and receipt',async t=>{
  let attempts=0,cancellation,f;
  f=await fixture(t,{runtimeOptions:{renameRuntimeDirectory:async()=>{
    attempts++;cancellation=f.runtime.cancelPreparation();
    throw Object.assign(new Error('Locked while canceled'),{code:'EPERM'});
  }}});
  const state=await preparationOutcome(f.runtime);await cancellation;
  assert.equal(state.preparation.status,'cancelled');assert.equal(state.preparation.error,'');assert.equal(attempts,1);
  assert.equal(state.runtime.installed,false);assert.equal(await fs.lstat(path.join(f.dataDir,'local-ai/installed.json')).catch(()=>null),null);
  assert.equal(await fs.lstat(path.join(f.runtimeRoot,'engine')).catch(()=>null),null);
  assert.equal((await fs.readdir(f.runtimeRoot)).some(name=>name.endsWith('.staging')),false);assert.equal(f.children.length,0);
});

test('a target ownership change during a runtime directory lock prevents another rename or registration',async t=>{
  let attempts=0,f;const linkedTarget=()=>path.join(f.runtimeRoot,'engine');
  f=await fixture(t,{runtimeOptions:{renameRuntimeDirectory:async(from,to)=>{
    attempts++;const outside=path.join(f.fixtureRoot,'outside');await fs.mkdir(outside);
    await fs.symlink(outside,to,process.platform==='win32'?'junction':'dir');
    throw Object.assign(new Error('Target changed while locked'),{code:'EPERM'});
  }}});
  try{
    const state=await preparationOutcome(f.runtime);
    assert.equal(state.preparation.status,'error');assert.match(state.preparation.error,/symbolic link/);assert.equal(attempts,1);
    assert.equal((await fs.lstat(linkedTarget())).isSymbolicLink(),true);
    assert.deepEqual(await fs.readdir(path.join(f.fixtureRoot,'outside')),[]);
    assert.equal(state.runtime.installed,false);assert.equal(await fs.lstat(path.join(f.dataDir,'local-ai/installed.json')).catch(()=>null),null);
    assert.equal(f.children.length,0);
  }finally{await fs.unlink(linkedTarget());}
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

test('owned native HTTP closes connections while exact bodies, authenticated streams and retained model reuse survive',async t=>{
  const f=await fixture(t,{fetchHook:(url,init)=>{
    const headers=new Headers(init.headers);
    if(new URL(url).hostname==='127.0.0.1'){
      assert.equal(headers.get('connection'),'close');
      assert.match(headers.get('authorization'),/^Bearer [a-f0-9]{64}$/);
      assert.ok(init.signal instanceof AbortSignal);
    }else{
      assert.equal(headers.has('connection'),false,'Package downloads keep their own HTTP policy.');
      assert.equal(headers.has('authorization'),false);
    }
  }});
  await fs.writeFile(path.join(f.runtimeRoot,'downloads/model-a.download.part'),modelA.subarray(0,8));
  await f.prepared();
  const download=f.requests.find(row=>row.url.endsWith('/model-a'));
  assert.equal(download.init.headers.Range,'bytes=8-');assert.equal(download.init.redirect,'follow');
  const authored=structuredClone({...input,maxTokens:1059,samplingProfile:'grounded'}),before=structuredClone(authored);
  for(let attempt=0;attempt<2;attempt++)assert.deepEqual(await f.runtime.generate(authored),{text:'비 오는 작은 카페'});
  assert.deepEqual(authored,before);assert.equal(f.children.length,1,'Closing HTTP responses does not reload the retained model.');
  const native=f.requests.filter(row=>new URL(row.url).hostname==='127.0.0.1');
  assert.deepEqual([...new Set(native.map(row=>new URL(row.url).pathname))].sort(),['/apply-template','/health','/tokenize','/v1/chat/completions']);
  const key=f.children[0].args[f.children[0].args.indexOf('--api-key')+1];
  assert.ok(native.every(row=>row.init.headers.Authorization==='Bearer '+key));
  for(const endpoint of ['/apply-template','/tokenize','/v1/chat/completions']){
    const posts=native.filter(row=>row.url.endsWith(endpoint));assert.equal(posts.length,2);
    assert.equal(posts[0].init.body,posts[1].init.body,'The transport policy never changes serialized '+endpoint+' input.');
    assert.equal(posts[0].init.headers['Content-Type'],'application/json');
  }
  const completion=JSON.parse(native.find(row=>row.url.endsWith('/v1/chat/completions')).init.body);
  assert.deepEqual(completion.messages,before.messages);assert.deepEqual(completion.response_format.json_schema.schema,before.schema);
  assert.equal(completion.max_tokens,1059);assert.equal(completion.stream,true);
  const template=JSON.parse(native.find(row=>row.url.endsWith('/apply-template')).init.body);
  assert.deepEqual(template.messages,before.messages);
  assert.equal(JSON.parse(native.find(row=>row.url.endsWith('/tokenize')).init.body).content,before.messages.map(message=>message.content).join('\n'));
});

test('owned native close policy preserves the original completion deadline and its abort signal',async t=>{
  const packets=[],f=await fixture(t,{runtimeOptions:{generationTimeoutMs:120,onNativeRequestFailure:packet=>packets.push(packet)},fetchHook:(url,init)=>{
    if(!url.endsWith('/v1/chat/completions'))return;
    assert.equal(new Headers(init.headers).get('connection'),'close');assert.ok(init.signal instanceof AbortSignal);
    return new Promise((resolve,reject)=>init.signal.aborted?reject(init.signal.reason):init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}));
  }});await f.prepared();
  await assert.rejects(f.runtime.generate({...input,unloadAfter:true}),{code:'ai-generation-timeout'});
  assert.equal(f.children.length,1);assert.equal(f.requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,1);
  assert.equal(packets.length,1);const selection=packets[0].request.selection;
  assert.equal(selection.generationTimeoutMs,120);assert.equal(Date.parse(selection.deadlineAt)-Date.parse(selection.generationStartedAt),120);
  assert.equal((await f.runtime.status()).activeModelId,null);assert.ok(f.children[0].child.kills.length);
});

test('strict JSON tasks keep template thinking disabled and a zero sampler budget after Gemma/Qwen model defaults',async t=>{
  const spec=catalog();
  for(const [index,family] of ['Gemma4','Qwen3'].entries()){
    spec.models[index].family=family;
    spec.models[index].generation={temperature:.42,top_p:.93,reasoning_effort:'high',reasoning_budget_tokens:-1,chat_template_kwargs:{enable_thinking:true,style:'concise'}};
    spec.models[index].extraArgs=['--reasoning','on','--reasoning-budget','-1'];
  }
  const {runtime,prepared,children,requests}=await fixture(t,{catalog:spec,fetchHook:(url,init)=>{
    if(!url.endsWith('/v1/chat/completions'))return;
    const body=JSON.parse(init.body);
    // A provider which honors the native budget emits JSON. This isolates the
    // actual HTTP/launch contract, not model semantics or film-quality evidence.
    if(body.reasoning_budget_tokens!==0||body.chat_template_kwargs.enable_thinking!==false)return new Response('data: '+JSON.stringify({choices:[{delta:{reasoning_content:'All tokens consumed before JSON'},finish_reason:'length'}]})+'\n',{headers:{'Content-Type':'text/event-stream'}});
    return streamResult({text:'Strict structured answer'});
  }});await prepared();
  const before=structuredClone(input.messages),beforeSchema=structuredClone(input.schema);
  for(const modelId of ['model-a','model-b'])assert.deepEqual(await runtime.generate({...input,modelId,maxTokens:700,unloadAfter:true}),{text:'Strict structured answer'});
  assert.equal(children.length,2);
  for(const child of children){
    assert.equal(child.args[child.args.lastIndexOf('--reasoning')+1],'off');assert.equal(child.args[child.args.lastIndexOf('--reasoning-budget')+1],'0');assert.equal(child.child.kills.length,1);
    assert.equal(child.args[child.args.indexOf('--ctx-size')+1],'8192');assert.ok(child.args.includes('--jinja'));
  }
  const completions=requests.filter(request=>request.url.endsWith('/v1/chat/completions')).map(request=>JSON.parse(request.init.body));
  const preflights=requests.filter(request=>request.url.endsWith('/apply-template')).map(request=>JSON.parse(request.init.body));
  assert.equal(completions.length,2);assert.equal(preflights.length,2);
  for(const body of [...completions,...preflights]){
    assert.equal(body.reasoning_effort,'none');assert.equal(body.reasoning_budget_tokens,0);assert.deepEqual(body.chat_template_kwargs,{enable_thinking:false,style:'concise'});
    assert.equal(body.max_tokens,700);assert.equal(body.temperature,.42);assert.equal(body.top_p,.93);assert.deepEqual(body.messages,before);assert.deepEqual(body.response_format.json_schema.schema,beforeSchema);
  }
  assert.deepEqual(input.messages,before);assert.deepEqual(input.schema,beforeSchema);assert.equal(spec.models[0].generation.chat_template_kwargs.enable_thinking,true,'catalog objects are not mutated');
});

test('opt-in reasoning reserves thoughts and closing tags in addition to unchanged JSON output and unloads both model families',async t=>{
  const spec=catalog();
  for(const [index,family] of ['Gemma4','Qwen3'].entries()){
    spec.models[index].family=family;
    spec.models[index].generation={temperature:.42,top_p:.93,reasoning_effort:'none',reasoning_budget_tokens:0,chat_template_kwargs:{enable_thinking:false,style:'concise'}};
  }
  const {runtime,prepared,children,requests}=await fixture(t,{catalog:spec,fetchHook:url=>{
    if(!url.endsWith('/v1/chat/completions'))return;
    return new Response('data: '+JSON.stringify({choices:[{delta:{reasoning_content:'Private bounded planning'},finish_reason:null}]})+'\n\n'+
      'data: '+JSON.stringify({choices:[{delta:{content:'{"text":"Structured final answer"}'},finish_reason:'stop'}]})+'\n\n',{headers:{'Content-Type':'text/event-stream'}});
  }});await prepared();
  const before=structuredClone(input);
  for(const [modelId,maxTokens,reasoningTokens] of [['model-a',700,128],['model-b',1800,256]]){
    assert.deepEqual(await runtime.generate({...input,modelId,maxTokens,reasoningTokens,unloadAfter:true}),{text:'Structured final answer'});
    const body=JSON.parse(requests.filter(row=>row.url.endsWith('/v1/chat/completions')).at(-1).init.body);
    const rendered=JSON.parse(requests.filter(row=>row.url.endsWith('/apply-template')).at(-1).init.body);
    for(const request of [body,rendered]){
      assert.equal(request.max_tokens,maxTokens+reasoningTokens+32);assert.equal(request.reasoning_budget_tokens,reasoningTokens);
      assert.equal(request.reasoning_effort,'low');assert.deepEqual(request.chat_template_kwargs,{enable_thinking:true,style:'concise'});
      assert.equal(request.temperature,.42);assert.equal(request.top_p,.93);assert.deepEqual(request.messages,before.messages);assert.deepEqual(request.response_format.json_schema.schema,before.schema);
    }
  }
  assert.equal(children.length,2);assert.ok(children.every(row=>row.child.kills.length===1));assert.equal((await runtime.status()).activeModelId,null);
  assert.deepEqual(input,before);assert.equal(spec.models[0].generation.chat_template_kwargs.enable_thinking,false);
  await runtime.generate({...input,maxTokens:700});
  const defaultRequest=JSON.parse(requests.filter(row=>row.url.endsWith('/v1/chat/completions')).at(-1).init.body);
  assert.equal(defaultRequest.max_tokens,700);assert.equal(defaultRequest.reasoning_budget_tokens,0);assert.equal(defaultRequest.reasoning_effort,'none');assert.equal(defaultRequest.chat_template_kwargs.enable_thinking,false,'an opt-in call cannot affect the next default caller');
});

test('native admission accepts complete conservatively oversized input and rejects actual overflow before completion',async t=>{
  let tokenCount=6900;
  const {runtime,prepared,requests}=await fixture(t,{fetchHook:(url,init)=>{
    if(url.endsWith('/apply-template')) {
      const request=JSON.parse(init.body);
      return Response.json({prompt:JSON.stringify({messages:request.messages,schema:request.response_format.json_schema.schema})});
    }
    if(url.endsWith('/tokenize'))return Response.json({tokens:Array(tokenCount).fill(42)});
  }});await prepared();
  assert.deepEqual(runtime.contextAdmission,{kind:'native-template-tokenize',rejectBeforeGeneration:true,capacityOnly:true});
  assert.equal(Object.isFrozen(runtime.contextAdmission),true);
  const complete={...input,maxTokens:700,messages:[...input.messages,{role:'user',content:'An original source and its entire repair history. '.repeat(650)}]};
  const before=structuredClone(complete);
  assert.deepEqual(await runtime.generate(complete),{text:'비 오는 작은 카페'});
  const template=JSON.parse(requests.find(row=>row.url.endsWith('/apply-template')).init.body);
  const measured=JSON.parse(JSON.parse(requests.find(row=>row.url.endsWith('/tokenize')).init.body).content);
  assert.deepEqual(template.messages,before.messages);assert.deepEqual(measured.messages,before.messages);
  assert.deepEqual(measured.schema,before.schema);
  const completions=requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length;
  tokenCount=7461;
  await assert.rejects(runtime.generate(complete),{code:'ai-context-too-large'});
  assert.equal(requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,completions);
  assert.deepEqual(complete,before);
});

test('reasoning admission measures the enabled template and falls back only when complete original JSON still fits',async t=>{
  let counts={enabled:7300,disabled:7300};
  const {runtime,prepared,requests,children}=await fixture(t,{fetchHook:(url,init)=>{
    if(url.endsWith('/apply-template'))return Response.json({prompt:JSON.parse(init.body).chat_template_kwargs.enable_thinking?'enabled-template':'disabled-template'});
    if(url.endsWith('/tokenize'))return Response.json({tokens:Array(JSON.parse(init.body).content==='enabled-template'?counts.enabled:counts.disabled).fill(42)});
  }});await prepared();
  const fullInput={...input,messages:[...input.messages,{role:'user',content:'Keep every physical subject, its complete state and the final outcome. '.repeat(70)}]},before=structuredClone(fullInput);
  const cases=[
    {counts:{enabled:7300,disabled:7300},enabled:true,description:'the added 128+32 budget fits exactly'},
    {counts:{enabled:7301,disabled:7460},enabled:false,description:'only the full 700 JSON+32 context margin fits exactly'},
    {counts:{enabled:7400,disabled:7200},enabled:false,description:'different actual template sizes are measured separately'},
  ];
  for(const item of cases){
    counts=item.counts;const start=requests.length;
    assert.deepEqual(await runtime.generate({...fullInput,maxTokens:700,reasoningTokens:128,unloadAfter:true}),{text:'비 오는 작은 카페'},item.description);
    const current=requests.slice(start),body=JSON.parse(current.find(row=>row.url.endsWith('/v1/chat/completions')).init.body);
    assert.equal(body.max_tokens,item.enabled?860:700);assert.equal(body.reasoning_budget_tokens,item.enabled?128:0);assert.equal(body.reasoning_effort,item.enabled?'low':'none');assert.equal(body.chat_template_kwargs.enable_thinking,item.enabled);
    const templates=current.filter(row=>row.url.endsWith('/apply-template')).map(row=>JSON.parse(row.init.body));
    assert.deepEqual(templates.map(row=>row.chat_template_kwargs.enable_thinking),item.enabled?[true]:[true,false]);
    for(const request of [body,...templates]){assert.deepEqual(request.messages,before.messages);assert.deepEqual(request.response_format.json_schema.schema,before.schema);}
  }
  counts={enabled:7461,disabled:7461};const completionCount=requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length;
  await assert.rejects(runtime.generate({...fullInput,maxTokens:700,reasoningTokens:128,unloadAfter:true}),{code:'ai-context-too-large'});
  assert.equal(requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,completionCount,'an oversized original JSON request is never sent with less output or clipped facts');
  assert.deepEqual(fullInput,before);assert.ok(children.every(row=>row.child.kills.length===1));
});

test('reasoning keeps the existing maximum JSON reservation instead of clamping the combined output back to 4096',async t=>{
  const {runtime,prepared,requests}=await fixture(t);await prepared();
  await runtime.generate({...input,maxTokens:9000,reasoningTokens:256});
  const body=JSON.parse(requests.find(row=>row.url.endsWith('/v1/chat/completions')).init.body);
  assert.equal(body.max_tokens,4096+256+32);assert.equal(body.reasoning_budget_tokens,256);assert.deepEqual(body.response_format.json_schema.schema,input.schema);
});

test('reasoning admission does not hide tokenizer failures or bypass structured result validation',async t=>{
  let malformedTokenizer=true;
  const {runtime,prepared,requests,children}=await fixture(t,{fetchHook:url=>{
    if(url.endsWith('/tokenize')&&malformedTokenizer)return Response.json({tokens:'not measured'});
    if(url.endsWith('/v1/chat/completions'))return streamResult({unexpected:'invalid result'});
  }});await prepared();
  await assert.rejects(runtime.generate({...input,reasoningTokens:128,unloadAfter:true}),{code:'invalid-engine-response'});
  assert.equal(requests.filter(row=>row.url.endsWith('/apply-template')).length,1);assert.equal(requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,0);
  malformedTokenizer=false;await assert.rejects(runtime.generate({...input,reasoningTokens:128,unloadAfter:true}),{code:'invalid-ai-output'});
  assert.ok(children.every(row=>row.child.kills.length===1));assert.equal((await runtime.status()).activeModelId,null);
});

test('canceling an opt-in reasoning preflight terminates the owned process without submitting or falling back',async t=>{
  const entered=Promise.withResolvers();
  const {runtime,prepared,requests,children}=await fixture(t,{fetchHook:(url,init)=>{
    if(!url.endsWith('/tokenize'))return;
    entered.resolve();return new Promise((resolve,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}));
  }});await prepared();const controller=new AbortController(),pending=runtime.generate({...input,reasoningTokens:128,signal:controller.signal,unloadAfter:true});
  const rejected=assert.rejects(pending,{code:'generation-cancelled'});await entered.promise;controller.abort();await rejected;
  assert.equal(requests.filter(row=>row.url.endsWith('/apply-template')).length,1);assert.equal(requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,0);assert.ok(children[0].child.kills.length);assert.equal((await runtime.status()).activeModelId,null);
});

test('GPU process failure falls back to a separately verified CPU runtime',async t=>{
  const spec=catalog();spec.runtimes['win32-x64']=packageSpec('engine-gpu',runtimeZip,{executable:'llama-server.exe',version:'test',acceleration:'vulkan',fallback:packageSpec('engine-cpu',runtimeZip,{executable:'llama-server.exe',version:'test',acceleration:'cpu'})});
  const {runtime,prepared,children}=await fixture(t,{catalog:spec,spawnHook:({file,child})=>{if(file.includes('engine-gpu'))queueMicrotask(()=>child.emit('close',1));}});await prepared();assert.deepEqual(await runtime.generate(input),{text:'비 오는 작은 카페'});
  assert.equal(children.length,2);assert.equal(children[0].args[children[0].args.indexOf('--n-gpu-layers')+1],'99');assert.equal((await runtime.status()).runtime.backend,'cpu');assert.match((await runtime.status()).runtime.fallbackReason,/GPU engine unavailable/);
});

test('confirmed GPU startup failure and healthy CPU fallback skip repeated GPU loads only for five minutes',async t=>{
  let now=1000,failGpu=true;
  const f=await fixture(t,{catalog:gpuCatalog(),runtimeOptions:{nowMs:()=>now},spawnHook:({file,child})=>{if(file.includes('engine-gpu')&&failGpu)queueMicrotask(()=>child.emit('close',1));}});await f.prepared();
  const request={...input,unloadAfter:true};
  await f.runtime.generate(request);const failure=(await f.runtime.status()).runtime.startupFailure;
  assert.equal(failure.code,'local-ai-start-failed');assert.equal(failure.runtimeId,'engine-gpu');assert.equal(failure.modelId,'model-a');assert.equal(failure.retryAfter,new Date(now+300000).toISOString());
  failGpu=false;await f.runtime.generate(request);
  assert.deepEqual(f.children.map(row=>path.basename(path.dirname(row.file))),['engine-gpu','engine-cpu','engine-cpu']);
  assert.equal((await f.runtime.status()).runtime.startupFailure.retryAfter,failure.retryAfter,'using the healthy CPU does not extend the cooldown');
  now+=300001;await f.runtime.generate(request);
  assert.equal(path.basename(path.dirname(f.children.at(-1).file)),'engine-gpu');assert.equal(f.children.length,4);
  assert.equal((await f.runtime.status()).runtime.startupFailure,null);assert.equal((await f.runtime.status()).runtime.fallbackReason,'');
});

test('GPU startup cooldown is scoped to the model and runtime package fingerprint',async t=>{
  let failGpu=true;const spec=gpuCatalog();
  const f=await fixture(t,{catalog:spec,spawnHook:({file,args,child})=>{if(file.includes('engine-gpu')&&args[args.indexOf('--alias')+1]==='model-a'&&failGpu)queueMicrotask(()=>child.emit('close',1));}});await f.prepared();
  await f.runtime.generate({...input,unloadAfter:true});
  await f.runtime.generate({...input,modelId:'model-b',unloadAfter:true});assert.equal(path.basename(path.dirname(f.children.at(-1).file)),'engine-gpu','another model still probes the GPU');
  await f.runtime.generate({...input,unloadAfter:true});assert.equal(path.basename(path.dirname(f.children.at(-1).file)),'engine-cpu','another model recovering does not erase this model failure');
  failGpu=false;spec.runtimes['win32-x64'].version='new-package-version';
  await f.runtime.generate({...input,unloadAfter:true});assert.equal(path.basename(path.dirname(f.children.at(-1).file)),'engine-gpu','a changed runtime package gets a new probe');
});

test('GPU startup cooldown separates text from vision with the same model',async t=>{
  const spec=gpuCatalog(),projector=Buffer.from('verified vision projector');spec.models[0].projector=packageSpec('vision-projector',projector);
  const f=await fixture(t,{catalog:spec,fetchHook:url=>url.endsWith('/vision-projector')?new Response(projector,{headers:{'Content-Length':String(projector.length)}}):undefined,spawnHook:({file,args,child})=>{if(file.includes('engine-gpu')&&!args.includes('--mmproj'))queueMicrotask(()=>child.emit('close',1));}});
  await f.runtime.prepare({visionModelId:'model-a'});for(let i=0;i<150&&(await f.runtime.status()).preparation.status==='running';i++)await sleep(10);assert.equal((await f.runtime.status()).preparation.status,'complete');
  await f.runtime.generate({...input,unloadAfter:true});
  const imageRequest={...input,unloadAfter:true,messages:[{role:'user',content:[{type:'text',text:'Describe this image.'},{type:'image_url',image_url:{url:'data:image/png;base64,aW1hZ2U='}}]}]};
  await f.runtime.generate(imageRequest);assert.equal(path.basename(path.dirname(f.children.at(-1).file)),'engine-gpu');assert.ok(f.children.at(-1).args.includes('--mmproj'));
  await f.runtime.generate({...input,unloadAfter:true});assert.equal(path.basename(path.dirname(f.children.at(-1).file)),'engine-cpu');
});

test('explicit preparation retries a retained CPU fallback without reinstalling verified packages',async t=>{
  let failGpu=true;const f=await fixture(t,{catalog:gpuCatalog(),spawnHook:({file,child})=>{if(file.includes('engine-gpu')&&failGpu)queueMicrotask(()=>child.emit('close',1));}});await f.prepared();
  await f.runtime.generate(input);await sleep(0);const retained=f.children.at(-1),downloads=f.requests.filter(row=>row.url.startsWith('https://packages.example.test/')).length;
  await f.prepared();assert.equal((await f.runtime.status()).runtime.startupFailure,null);
  assert.equal(f.requests.filter(row=>row.url.startsWith('https://packages.example.test/')).length,downloads);
  failGpu=false;await f.runtime.generate(input);assert.deepEqual(retained.child.kills,['SIGTERM']);assert.equal(path.basename(path.dirname(f.children.at(-1).file)),'engine-gpu');
});

test('expired cooldown probes the GPU even when the healthy CPU child is still retained',async t=>{
  let now=1000,failGpu=true;const f=await fixture(t,{catalog:gpuCatalog(),runtimeOptions:{nowMs:()=>now},spawnHook:({file,child})=>{if(file.includes('engine-gpu')&&failGpu)queueMicrotask(()=>child.emit('close',1));}});await f.prepared();
  await f.runtime.generate(input);const retained=f.children.at(-1);
  failGpu=false;await f.runtime.generate(input);assert.equal(f.children.length,2);assert.deepEqual(retained.child.kills,[]);
  now+=300001;await f.runtime.generate(input);assert.deepEqual(retained.child.kills,['SIGTERM']);assert.equal(f.children.length,3);assert.equal(path.basename(path.dirname(f.children.at(-1).file)),'engine-gpu');
});

test('GPU startup cooldown is not persisted into a reopened runtime instance',async t=>{
  let failGpu=true;const f=await fixture(t,{catalog:gpuCatalog(),spawnHook:({file,child})=>{if(file.includes('engine-gpu')&&failGpu)queueMicrotask(()=>child.emit('close',1));}});await f.prepared();
  await f.runtime.generate({...input,unloadAfter:true});assert.ok((await f.runtime.status()).runtime.startupFailure.retryAfter);
  await f.runtime.close();failGpu=false;const reopened=await f.reopen();assert.equal((await reopened.status()).runtime.startupFailure,null);
  await reopened.generate({...input,unloadAfter:true});assert.equal(path.basename(path.dirname(f.children.at(-1).file)),'engine-gpu');
});

test('failed CPU startup cannot establish a GPU cooldown',async t=>{
  let failAll=true;const f=await fixture(t,{catalog:gpuCatalog(),spawnHook:({child})=>{if(failAll)queueMicrotask(()=>child.emit('close',1));}});await f.prepared();
  await assert.rejects(f.runtime.generate({...input,unloadAfter:true}),{code:'local-ai-start-failed'});assert.equal(f.children.length,2);assert.equal((await f.runtime.status()).runtime.startupFailure.retryAfter,null);
  failAll=false;await f.runtime.generate({...input,unloadAfter:true});assert.equal(path.basename(path.dirname(f.children.at(-1).file)),'engine-gpu');assert.equal(f.children.length,3);
});

test('startup timeout retains bounded diagnostics while redacting owned keys, headers and query secrets',async t=>{
  let f;const secrets=[];f=await fixture(t,{catalog:gpuCatalog(),runtimeOptions:{startupTimeoutMs:20},fetchHook:url=>{
    if(!url.endsWith('/health')||!f.children.at(-1).file.includes('engine-gpu'))return;
    const current=f.children.at(-1);if(!current.logged){current.logged=true;const key=current.args[current.args.indexOf('--api-key')+1];secrets.push(key,'header-secret','query-secret','json-secret');
      current.child.stderr.write('x'.repeat(5000)+'\nAuthorization: Bearer '+key.slice(0,32));
      current.child.stderr.write(key.slice(32)+'\n--api-key '+key+'\nAuthorization: Bearer header-secret\nhttps://localhost.invalid/health?api_key=query-secret&token='+key+'\n{"api_key":"json-secret"}\nGPU initialization stalled.');}
    return new Response('not ready',{status:503});
  }});await f.prepared();await f.runtime.generate({...input,unloadAfter:true});
  const state=await f.runtime.status(),diagnostic=state.runtime.startupFailure;
  assert.equal(diagnostic.code,'local-ai-start-timeout');assert.equal(diagnostic.runtimeId,'engine-gpu');assert.ok(diagnostic.elapsedMs>=20);assert.ok(diagnostic.log.length<=1800);assert.match(diagnostic.log,/GPU initialization stalled/);assert.match(diagnostic.log,/\[redacted\]/);
  for(const secret of secrets)assert.equal(JSON.stringify(state).includes(secret),false,secret+' must not reach public status');
});

test('aborted startup and total generation deadlines do not create a CPU fallback cooldown',async t=>{
  const entered=Promise.withResolvers();let block=true;
  const f=await fixture(t,{catalog:gpuCatalog(),fetchHook:(url,init)=>{if(url.endsWith('/health')&&block){entered.resolve();return new Promise((resolve,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}));}}});await f.prepared();
  const controller=new AbortController(),pending=f.runtime.generate({...input,signal:controller.signal,unloadAfter:true}),rejected=assert.rejects(pending,{code:'generation-cancelled'});await entered.promise;controller.abort();await rejected;
  assert.equal(f.children.length,1);assert.equal((await f.runtime.status()).runtime.startupFailure,null);assert.equal((await f.runtime.status()).runtime.fallbackReason,'');
  block=false;await f.runtime.generate({...input,unloadAfter:true});assert.equal(path.basename(path.dirname(f.children.at(-1).file)),'engine-gpu');
  const deadline=await fixture(t,{catalog:gpuCatalog(),runtimeOptions:{startupTimeoutMs:250,generationTimeoutMs:40},fetchHook:url=>url.endsWith('/health')?new Response('not ready',{status:503}):undefined});await deadline.prepared();
  await assert.rejects(deadline.runtime.generate({...input,unloadAfter:true}),{code:'ai-generation-timeout'});assert.equal(deadline.children.length,1);assert.equal((await deadline.runtime.status()).runtime.startupFailure,null);
});

test('unconfirmed startup shutdown does not fall back or record a cooldown',async t=>{
  let block=true;const f=await fixture(t,{catalog:gpuCatalog(),runtimeOptions:{startupTimeoutMs:10,stopTimeoutMs:5,killTimeoutMs:5},fetchHook:url=>url.endsWith('/health')&&block?new Response('not ready',{status:503}):undefined,spawnHook:({child})=>{if(block)child.kill=signal=>{child.kills.push(signal);return true;};}});await f.prepared();
  try{await assert.rejects(f.runtime.generate(input),{code:'local-ai-stop-unconfirmed'});assert.equal(f.children.length,1);assert.equal((await f.runtime.status()).runtime.startupFailure,null);assert.equal((await f.runtime.status()).runtime.fallbackReason,'');}
  finally{f.children[0].child.emit('close',0);}
  block=false;await f.runtime.generate({...input,unloadAfter:true});assert.equal(path.basename(path.dirname(f.children.at(-1).file)),'engine-gpu');
});

test('resource rejection, unrelated AbortError and invalid model content never disable GPU startup',async t=>{
  const rejected=await fixture(t,{catalog:gpuCatalog(),runtimeOptions:{executionManager:{acquire:async()=>{throw Object.assign(new Error('Reserved GPU'),{code:'execution_environment_busy'});}}}});await rejected.prepared();
  await assert.rejects(rejected.runtime.generate(input),{code:'execution_environment_busy'});assert.equal(rejected.children.length,0);assert.equal((await rejected.runtime.status()).runtime.startupFailure,null);
  const aborted=await fixture(t,{catalog:gpuCatalog(),runtimeOptions:{allocatePort:async()=>{throw new DOMException('Unrelated abort','AbortError');}}});await aborted.prepared();
  await assert.rejects(aborted.runtime.generate(input),{name:'AbortError'});assert.equal(aborted.children.length,0);assert.equal((await aborted.runtime.status()).runtime.startupFailure,null);
  let invalid=true;const content=await fixture(t,{catalog:gpuCatalog(),fetchHook:url=>url.endsWith('/v1/chat/completions')&&invalid?streamResult({unexpected:'invalid output'}):undefined});await content.prepared();
  await assert.rejects(content.runtime.generate({...input,unloadAfter:true}),{code:'invalid-ai-output'});assert.equal((await content.runtime.status()).runtime.startupFailure,null);
  invalid=false;await content.runtime.generate({...input,unloadAfter:true});assert.deepEqual(content.children.map(row=>path.basename(path.dirname(row.file))),['engine-gpu','engine-gpu']);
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

test('streamed token-limit failures retain exact collected visible content including the terminal delta, with private reasoning counts only',async t=>{
  const reasoning='private deliberation that must never be exposed',secondReasoning='still private';
  const partial='{"text":"비 오는 ',terminal='밤';
  const events=[{delta:{reasoning_content:reasoning},finish_reason:null},{delta:{content:partial},finish_reason:null},{delta:{reasoning:secondReasoning,content:terminal},finish_reason:'length'}];
  const bytes=Buffer.from(events.map(choice=>'data: '+JSON.stringify({choices:[choice]})+'\n\n').join(''));
  let truncated=true;
  const {runtime,prepared,children,requests}=await fixture(t,{fetchHook:url=>{
    if(!url.endsWith('/v1/chat/completions'))return;
    if(!truncated)return streamResult({text:'Recovered request'});
    return new Response(new ReadableStream({start(controller){for(let index=0;index<bytes.length;index+=3)controller.enqueue(bytes.subarray(index,index+3));controller.close();}}),{headers:{'Content-Type':'text/event-stream'}});
  }});await prepared();
  await assert.rejects(runtime.generate({...input,maxTokens:700,reasoningTokens:128,unloadAfter:true}),cause=>{
    assert.equal(cause.code,'ai-output-truncated');assert.equal(cause.statusCode,422);assert.equal(cause.message,'The AI answer reached its token limit. Try a shorter request.');
    assert.equal(cause.partialOutput,partial+terminal);assert.equal(cause.reasoningCharacters,reasoning.length+secondReasoning.length);
    assert.equal(Object.getOwnPropertyDescriptor(cause,'partialOutput').enumerable,false);assert.equal(Object.getOwnPropertyDescriptor(cause,'reasoningCharacters').enumerable,false);
    assert.equal(cause.reasoning,undefined);assert.equal(cause.reasoning_content,undefined);assert.equal(JSON.stringify(cause).includes('partialOutput'),false);assert.equal(JSON.stringify(cause).includes(reasoning),false);return true;
  });
  const truncatedRequest=JSON.parse(requests.find(row=>row.url.endsWith('/v1/chat/completions')).init.body);assert.equal(truncatedRequest.max_tokens,860);assert.equal(truncatedRequest.reasoning_budget_tokens,128);
  const state=await runtime.status();assert.equal(state.error,'The AI answer reached its token limit. Try a shorter request.');assert.equal(JSON.stringify(state).includes(reasoning),false);assert.equal(JSON.stringify(state).includes(partial),false);assert.equal(children[0].child.kills.length,1);
  truncated=false;assert.deepEqual(await runtime.generate(input),{text:'Recovered request'},'a truncated diagnostic is never admitted or reused as structured output');
});

test('nonstream token-limit responses remain failures even with valid JSON and keep bounded nonpublic diagnostic text',async t=>{
  let reply={content:'{"text":"Complete-looking answer"}',reasoning_content:'private nonstream reasoning'};
  const {runtime,prepared}=await fixture(t,{fetchHook:url=>url.endsWith('/v1/chat/completions')?Response.json({choices:[{message:reply,finish_reason:'length'}]}):undefined});await prepared();
  for(const message of [reply,{content:'x'.repeat(131072)+'overflow diagnostic only',reasoning:'another private thought'},{reasoning_content:'reasoning consumed the complete budget'}]){
    reply=message;
    await assert.rejects(runtime.generate(input),cause=>{
      assert.equal(cause.code,'ai-output-truncated');assert.equal(cause.statusCode,422);assert.equal(cause.partialOutput,(message.content||'').slice(0,131072));
      assert.equal(cause.reasoningCharacters,(message.reasoning_content||'').length+(message.reasoning||'').length);assert.ok(cause.partialOutput.length<=131072);
      assert.equal(Object.keys(cause).includes('partialOutput'),false);assert.equal(Object.keys(cause).includes('reasoningCharacters'),false);assert.equal(cause.message.includes('private'),false);return true;
    });
  }
});

test('a streamed reasoning-only terminal length event records no hidden text and oversized wire data keeps its existing failure',async t=>{
  let oversized=false;
  const {runtime,prepared}=await fixture(t,{fetchHook:url=>{
    if(!url.endsWith('/v1/chat/completions'))return;
    if(oversized)return new Response('x'.repeat(2*1024*1024+1),{headers:{'Content-Type':'text/event-stream'}});
    // The terminal event also exercises an SSE body without a final newline.
    return new Response('data: '+JSON.stringify({choices:[{delta:{reasoning_content:'private-only'},finish_reason:'length'}]}),{headers:{'Content-Type':'text/event-stream'}});
  }});await prepared();
  await assert.rejects(runtime.generate(input),cause=>{assert.equal(cause.code,'ai-output-truncated');assert.equal(cause.partialOutput,'');assert.equal(cause.reasoningCharacters,12);assert.equal(JSON.stringify(cause).includes('private-only'),false);return true;});
  oversized=true;await assert.rejects(runtime.generate(input),cause=>{assert.equal(cause.code,'ai-output-too-large');assert.equal(cause.partialOutput,undefined);return true;});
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

test('transport diagnostics distinguish template, tokenizer and completion failures after owned-process cleanup',async t=>{
  for(const [endpoint,exitCode,exitSignal] of [['/apply-template',42,null],['/tokenize',null,'SIGABRT'],['/v1/chat/completions',0,null]]){
    let f;const secrets=[],failure=new TypeError('fetch failed',{cause:Object.assign(new Error('fixture socket closed'),{code:'ECONNRESET'})});
    f=await fixture(t,{catalog:gpuCatalog(),fetchHook:url=>{
      if(!url.endsWith(endpoint))return;
      const current=f.children.at(-1),key=current.args[current.args.indexOf('--api-key')+1];secrets.push(key,'fixture-header-secret','fixture-query-secret');
      current.child.stderr.write('x'.repeat(5000)+'\nAuthorization: Bearer fixture-header-secret\n--api-key '+key+'\nhttp://fixture.test/?token=fixture-query-secret\nFixture engine lost its socket.');
      if(endpoint==='/v1/chat/completions')current.child.kill=signal=>{current.child.kills.push(signal);queueMicrotask(()=>{current.child.stderr.write('\nFinal cleanup log.');current.child.emit('close',exitCode,exitSignal);});return true;};
      else current.child.emit('close',exitCode,exitSignal);
      throw failure;
    }});await f.prepared();
    await assert.rejects(f.runtime.generate({...input,unloadAfter:true}),cause=>{
      assert.equal(cause,failure,'retain the original TypeError and transport cause');assert.equal(cause.cause.code,'ECONNRESET');
      assert.equal(Object.keys(cause).includes('runtimeDiagnostic'),false,'diagnostics require explicit archival');
      const diagnostic=cause.runtimeDiagnostic;assert.equal(diagnostic.endpoint,endpoint);assert.equal(diagnostic.operation,'fetch');
      assert.equal(diagnostic.runtimeId,'engine-gpu');assert.equal(diagnostic.modelId,input.modelId);assert.equal(diagnostic.transportCause.code,'ECONNRESET');
      assert.equal(diagnostic.process.exited,true);assert.equal(diagnostic.process.exitCode,exitCode);assert.equal(diagnostic.process.exitSignal,exitSignal);
      assert.equal(diagnostic.process.cleanupRequested,endpoint==='/v1/chat/completions');assert.equal(diagnostic.process.outcome,endpoint==='/v1/chat/completions'?'complete':'failed');
      assert.ok(diagnostic.log.length<=1800);assert.match(diagnostic.log,/Fixture engine lost its socket/);
      if(endpoint==='/v1/chat/completions'){
        assert.match(diagnostic.log,/Final cleanup log/);assert.deepEqual(diagnostic.contextMeasurement,{contextTokens:8192,textTokens:3,visionReservedTokens:0,outputTokens:2048,totalTokens:2083});
      }else assert.equal(diagnostic.contextMeasurement,null);
      for(const secret of secrets)assert.equal(JSON.stringify(diagnostic).includes(secret),false);
      return true;
    });await sleep(0);
    const status=await f.runtime.status();assert.equal(status.ready,true);assert.equal(status.status,'error');assert.equal(status.error,'fetch failed');
    assert.equal(status.activeModelId,null);assert.equal(status.runtime.startupFailure,null);assert.equal(status.runtime.fallbackReason,'');
    assert.deepEqual(status.runtime.failure,failure.runtimeDiagnostic);assert.equal(f.children.length,endpoint==='/v1/chat/completions'?2:1,'only a live pre-response completion reset gets one fresh same-engine attempt');
    assert.ok(f.children.every(row=>path.basename(path.dirname(row.file))==='engine-gpu'),'transport recovery never substitutes a CPU engine');
    if(endpoint==='/v1/chat/completions'){
      assert.equal(status.runtime.failure.recovery.status,'failed');assert.equal(status.runtime.failure.recovery.attempts,1);
      assert.notEqual(status.runtime.failure.recovery.initialFailure.processId,status.runtime.failure.processId);
    }
    const request=f.requests.find(row=>row.url.endsWith('/apply-template'));assert.deepEqual(JSON.parse(request.init.body).messages,input.messages);
    status.runtime.failure.log='mutated client snapshot';assert.notEqual((await f.runtime.status()).runtime.failure.log,status.runtime.failure.log);
    for(const secret of secrets)assert.equal(JSON.stringify(await f.runtime.status()).includes(secret),false);
  }
});

test('live template and tokenizer resets restart one same owned engine with frozen full vision input and admission deadline',async t=>{
  for(const endpoint of ['/apply-template','/tokenize']){
    const spec=gpuCatalog();spec.models[0].projector=packageSpec('model-b',modelB);
    const mutable={...input,messages:[{role:'user',content:[{type:'text',text:'Keep the complete original scene.\n한글도 그대로.'},{type:'image_url',image_url:{url:'data:image/png;base64,aW1hZ2U='}}]}]};
    const original=structuredClone(mutable),reset=new TypeError('fetch failed',{cause:Object.assign(new Error('preflight stale socket'),{code:'ECONNRESET'})});
    let failed=false,beforeLoads=0;const signals=[];
    const f=await admittedFixture(t,{catalog:spec,fetchHook:url=>{
      if(!failed&&url.endsWith(endpoint)){failed=true;mutable.messages[0].content[0].text='Caller changed input after preflight.';throw reset;}
    }});await f.prepared();await f.runtime.prepare({visionModelId:'model-a'});
    for(let index=0;index<150&&(await f.runtime.status()).preparation.status==='running';index++)await sleep(10);
    assert.deepEqual(await f.runtime.generate({...mutable,reasoningTokens:128,maxTokens:700,samplingProfile:'grounded',unloadAfter:true,beforeLoad:async({signal})=>{
      signals.push(signal);if(++beforeLoads===2){
        assert.deepEqual(f.children[0].child.kills,['SIGTERM']);assert.equal(f.children.length,1);
        assert.equal((await f.manager.listOperations({reconcile:false})).items.filter(row=>row.phase!=='released').length,0);
      }
    }}),{text:'비 오는 작은 카페'});
    assert.equal(f.children.length,2);assert.equal(beforeLoads,2);assert.equal(signals[0],signals[1],'one overall deadline covers fresh engine admission');
    assert.ok(f.children.every(row=>path.basename(path.dirname(row.file))==='engine-gpu'&&row.args.includes('--mmproj')));
    const templates=f.requests.filter(row=>row.url.endsWith('/apply-template')).map(row=>JSON.parse(row.init.body));
    assert.equal(templates.length,2);assert.deepEqual(templates[0],templates[1]);
    const completed=f.requests.filter(row=>row.url.endsWith('/v1/chat/completions'));assert.equal(completed.length,1);
    const sent=JSON.parse(completed[0].init.body);assert.deepEqual(sent.messages,original.messages);assert.deepEqual(sent.response_format.json_schema.schema,original.schema);
    assert.equal(sent.model,original.modelId);assert.equal(sent.max_tokens,860);assert.equal(sent.reasoning_budget_tokens,128);assert.equal(sent.temperature,0.1);
    assert.equal(f.requests.filter(row=>row.url.endsWith('/tokenize')).length,endpoint==='/tokenize'?2:1);
    const diagnostic=(await f.runtime.status()).runtime.failure;
    assert.equal(diagnostic.endpoint,endpoint);assert.equal(diagnostic.operation,'fetch');assert.equal(diagnostic.transportCause.code,'ECONNRESET');
    assert.equal(diagnostic.recovery.attempts,1);assert.equal(diagnostic.recovery.status,'complete');assert.equal(diagnostic.process.exited,true);
    assert.equal((await f.runtime.status()).runtime.startupFailure,null);
  }
});

test('preflight and completion share one transport recovery allowance and preserve the second endpoint failure',async t=>{
  for(const [first,second] of [['/apply-template','/tokenize'],['/tokenize','/v1/chat/completions'],['/v1/chat/completions','/tokenize']]){
    let f;const failures=[];
    f=await fixture(t,{catalog:gpuCatalog(),fetchHook:url=>{
      const endpoint=f.children.length===1?first:second;if(!url.endsWith(endpoint))return;
      const cause=new TypeError('fetch failed',{cause:Object.assign(new Error('Reset at '+endpoint),{code:'ECONNRESET'})});failures.push(cause);throw cause;
    }});await f.prepared();
    await assert.rejects(f.runtime.generate({...input,unloadAfter:true}),cause=>{
      assert.equal(cause,failures[1]);assert.equal(cause.runtimeDiagnostic.endpoint,second);assert.equal(cause.runtimeDiagnostic.recovery.initialFailure.endpoint,first);
      assert.equal(cause.runtimeDiagnostic.recovery.status,'failed');assert.equal(cause.runtimeDiagnostic.recovery.attempts,1);return true;
    });assert.equal(f.children.length,2);assert.equal(failures.length,2);
  }
});

test('preflight response-body resets never replay template or tokenizer requests',async t=>{
  for(const endpoint of ['/apply-template','/tokenize']){
    const reset=new TypeError('terminated',{cause:Object.assign(new Error('preflight response reset'),{code:'ECONNRESET'})});
    const f=await fixture(t,{fetchHook:url=>url.endsWith(endpoint)?new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('{"private":"partial'));},pull(controller){controller.error(reset);}}),{headers:{'Content-Type':'application/json'}}):undefined});await f.prepared();
    await assert.rejects(f.runtime.generate({...input,unloadAfter:true}),cause=>{
      assert.equal(cause,reset);assert.equal(cause.runtimeDiagnostic.endpoint,endpoint);assert.equal(cause.runtimeDiagnostic.operation,'read-response');assert.equal(cause.runtimeDiagnostic.recovery,undefined);return true;
    });assert.equal(f.children.length,1);assert.equal(f.requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,0);
    assert.equal(JSON.stringify(await f.runtime.status()).includes('partial'),false);
  }
});

test('preflight recovery excludes aborted requests, confirmed crashes and other transport failures',async t=>{
  for(const endpoint of ['/apply-template','/tokenize'])for(const fault of ['abort','crash','ECONNREFUSED','ETIMEDOUT','UND_ERR_SOCKET']){
    let f;const controller=new AbortController(),reset=new TypeError('fetch failed',{cause:Object.assign(new Error('preflight fixture fault'),{code:['abort','crash'].includes(fault)?'ECONNRESET':fault})});
    f=await fixture(t,{fetchHook:url=>{
      if(!url.endsWith(endpoint))return;if(fault==='abort')controller.abort();if(fault==='crash')f.children.at(-1).child.emit('close',null,'SIGABRT');throw reset;
    }});await f.prepared();await assert.rejects(f.runtime.generate({...input,signal:controller.signal,unloadAfter:true}),cause=>{
      if(fault==='abort')assert.equal(cause.code,'generation-cancelled');else{assert.equal(cause,reset);assert.equal(cause.runtimeDiagnostic.recovery,undefined);}return true;
    });assert.equal(f.children.length,1);assert.equal(f.requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,0);
  }
});

test('a preflight restart respects the original deadline and never bypasses fresh full-request context admission',async t=>{
  const reset=new TypeError('fetch failed',{cause:Object.assign(new Error('tokenizer reset'),{code:'ECONNRESET'})});
  let beforeLoads=0;const deadline=await fixture(t,{runtimeOptions:{generationTimeoutMs:100},fetchHook:url=>{if(url.endsWith('/tokenize'))throw reset;}});await deadline.prepared();
  await assert.rejects(deadline.runtime.generate({...input,unloadAfter:true,beforeLoad:async({signal})=>{
    if(++beforeLoads===2)await new Promise((resolve,reject)=>signal.aborted?reject(signal.reason):signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  }}),{code:'ai-generation-timeout'});assert.equal(deadline.children.length,1);assert.equal((await deadline.runtime.status()).runtime.failure.recovery.status,'cancelled');
  let f;f=await fixture(t,{fetchHook:url=>{
    if(!url.endsWith('/tokenize'))return;if(f.children.length===1)throw reset;return Response.json({tokens:Array(8000).fill(42)});
  }});await f.prepared();await assert.rejects(f.runtime.generate({...input,unloadAfter:true}),{code:'ai-context-too-large'});
  assert.equal(f.children.length,2);assert.equal(f.requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,0);
  const templates=f.requests.filter(row=>row.url.endsWith('/apply-template')).map(row=>JSON.parse(row.init.body));assert.equal(templates.length,2);assert.deepEqual(templates[0],templates[1]);
  assert.equal((await f.runtime.status()).runtime.failure.recovery.status,'failed');
});

test('a live pre-response completion reset gets one exact full-request retry after confirmed exit and lease release',async t=>{
  let f,completions=0,beforeLoads=0;const events=[];
  const reset=new TypeError('fetch failed',{cause:Object.assign(new Error('fixture stale socket'),{code:'ECONNRESET'})});
  f=await admittedFixture(t,{fetchHook:url=>{
    if(!url.endsWith('/v1/chat/completions'))return;
    events.push('completion-'+(++completions));
    if(completions===1){f.children[0].child.stderr.write('Fixture transport reset; Authorization: Bearer fixture-secret');throw reset;}
    return streamResult({text:'Recovered complete answer'});
  }});await f.prepared();
  const original={...input,reasoningTokens:128,maxTokens:700,unloadAfter:true,beforeLoad:async({signal})=>{
    signal.throwIfAborted();events.push('before-load-'+(++beforeLoads));
    if(beforeLoads===2){
      assert.deepEqual(f.children[0].child.kills,['SIGTERM']);assert.equal(f.children.length,1,'replacement is not spawned before admission callback');
      assert.equal((await f.manager.listOperations({reconcile:false})).items.filter(row=>row.phase!=='released').length,0,'previous reservation is released before replacement admission');
    }
  }};
  assert.deepEqual(await f.runtime.generate(original),{text:'Recovered complete answer'});
  const completed=f.requests.filter(row=>row.url.endsWith('/v1/chat/completions'));
  assert.equal(completed.length,2);assert.equal(completed[0].init.body,completed[1].init.body,'selected full JSON request is identical');
  assert.equal(completed[0].init.signal,completed[1].init.signal,'one overall deadline governs both attempts');
  assert.deepEqual(JSON.parse(completed[1].init.body).messages,input.messages);assert.equal(JSON.parse(completed[1].init.body).max_tokens,860);
  assert.equal(f.requests.filter(row=>row.url.endsWith('/apply-template')).length,2);assert.equal(f.requests.filter(row=>row.url.endsWith('/tokenize')).length,2,'fresh engine admits full request again');
  assert.equal(f.children.length,2);assert.ok(f.children.every(row=>path.basename(path.dirname(row.file))==='engine-gpu'));
  assert.notEqual(f.children[0].args[f.children[0].args.indexOf('--api-key')+1],f.children[1].args[f.children[1].args.indexOf('--api-key')+1]);
  assert.deepEqual(events,['before-load-1','completion-1','before-load-2','completion-2']);
  const status=await f.runtime.status();assert.equal(status.status,'ready');assert.equal(status.error,'');assert.equal(status.activeModelId,null);
  assert.equal(status.runtime.failure.transportCause.code,'ECONNRESET');assert.equal(status.runtime.failure.process.exited,true);
  assert.deepEqual(status.runtime.failure.recovery,{kind:'fresh-owned-process',attempts:1,status:'complete',startedAt:status.runtime.failure.recovery.startedAt,completedAt:status.runtime.failure.recovery.completedAt,replacementProcessId:status.runtime.failure.recovery.replacementProcessId});
  assert.equal(status.runtime.failure.recovery.replacementProcessId,(await f.manager.listOperations({reconcile:false})).items.at(-1).owner.id);
  assert.equal(JSON.stringify(status).includes('fixture-secret'),false);assert.equal(status.runtime.startupFailure,null);
});

test('a second pre-response reset is final and retains both owned-process failures',async t=>{
  let completions=0;const failures=[];
  const f=await fixture(t,{catalog:gpuCatalog(),fetchHook:url=>{
    if(!url.endsWith('/v1/chat/completions'))return;
    const failure=new TypeError('fetch failed',{cause:Object.assign(new Error(++completions===1?'Transport first reset fault.':'Transport second reset fault.'),{code:'ECONNRESET'})});failures.push(failure);throw failure;
  }});await f.prepared();
  await assert.rejects(f.runtime.generate({...input,unloadAfter:true}),cause=>{
    assert.equal(cause,failures[1]);assert.equal(cause.runtimeDiagnostic.recovery.status,'failed');assert.equal(cause.runtimeDiagnostic.recovery.attempts,1);
    assert.equal(cause.runtimeDiagnostic.recovery.initialFailure.transportCause.message,'Transport first reset fault.');assert.equal(cause.runtimeDiagnostic.transportCause.message,'Transport second reset fault.');
    assert.equal(cause.runtimeDiagnostic.recovery.initialFailure.process.exited,true);assert.equal(cause.runtimeDiagnostic.process.exited,true);return true;
  });assert.equal(f.children.length,2);assert.equal(completions,2);assert.ok(f.children.every(row=>path.basename(path.dirname(row.file))==='engine-gpu'));
});

test('pre-response recovery does not replay a completion response body even for ECONNRESET',async t=>{
  const reset=new TypeError('terminated',{cause:Object.assign(new Error('response socket reset'),{code:'ECONNRESET'})});
  const f=await fixture(t,{fetchHook:url=>{
    if(!url.endsWith('/v1/chat/completions'))return;
    return new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify({choices:[{delta:{content:'incomplete private answer'}}]})+'\n\n'));},pull(controller){controller.error(reset);}}),{headers:{'Content-Type':'text/event-stream'}});
  }});await f.prepared();await assert.rejects(f.runtime.generate({...input,unloadAfter:true}),cause=>{
    assert.equal(cause,reset);assert.equal(cause.runtimeDiagnostic.operation,'read-response');assert.equal(cause.runtimeDiagnostic.recovery,undefined);return true;
  });assert.equal(f.children.length,1);assert.equal(JSON.stringify(await f.runtime.status()).includes('incomplete private answer'),false);
});

test('pre-response recovery excludes other transport failures and already exited native children',async t=>{
  for(const code of ['UND_ERR_SOCKET','ECONNREFUSED','ETIMEDOUT']){
    const failure=new TypeError('fetch failed',{cause:Object.assign(new Error('fixture transport'),{code})});
    const f=await fixture(t,{fetchHook:url=>{if(url.endsWith('/v1/chat/completions'))throw failure;}});await f.prepared();
    await assert.rejects(f.runtime.generate({...input,unloadAfter:true}),cause=>cause===failure&&cause.runtimeDiagnostic.recovery===undefined);assert.equal(f.children.length,1,code);
  }
  let f;const reset=new TypeError('fetch failed',{cause:Object.assign(new Error('crashed socket'),{code:'ECONNRESET'})});
  f=await fixture(t,{fetchHook:url=>{if(url.endsWith('/v1/chat/completions')){f.children[0].child.emit('close',null,'SIGABRT');throw reset;}}});await f.prepared();
  await assert.rejects(f.runtime.generate({...input,unloadAfter:true}),cause=>cause===reset&&cause.runtimeDiagnostic.process.exitSignal==='SIGABRT'&&cause.runtimeDiagnostic.recovery===undefined);assert.equal(f.children.length,1);
});

test('an aborted pre-response reset is never replayed',async t=>{
  const controller=new AbortController(),reset=new TypeError('fetch failed',{cause:Object.assign(new Error('reset'),{code:'ECONNRESET'})});
  const f=await fixture(t,{fetchHook:url=>{if(url.endsWith('/v1/chat/completions')){controller.abort();throw reset;}}});await f.prepared();
  await assert.rejects(f.runtime.generate({...input,signal:controller.signal,unloadAfter:true}),{code:'generation-cancelled'});assert.equal(f.children.length,1);assert.equal(f.requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,1);
});

test('a native crash observed during reset cleanup prevents replacement startup',async t=>{
  const reset=new TypeError('fetch failed',{cause:Object.assign(new Error('reset before close event'),{code:'ECONNRESET'})});
  const f=await fixture(t,{spawnHook:({child})=>{child.kill=signal=>{child.kills.push(signal);queueMicrotask(()=>child.emit('close',null,'SIGABRT'));return true;};},fetchHook:url=>{if(url.endsWith('/v1/chat/completions'))throw reset;}});await f.prepared();
  await assert.rejects(f.runtime.generate({...input,unloadAfter:true}),cause=>cause===reset&&cause.runtimeDiagnostic.process.exitSignal==='SIGABRT'&&cause.runtimeDiagnostic.recovery.status==='failed');
  assert.equal(f.children.length,1);assert.equal(f.requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,1);
});

test('pre-response recovery keeps the original deadline through replacement admission',async t=>{
  let beforeLoads=0;const reset=new TypeError('fetch failed',{cause:Object.assign(new Error('reset'),{code:'ECONNRESET'})});
  const f=await fixture(t,{runtimeOptions:{generationTimeoutMs:100},fetchHook:url=>{if(url.endsWith('/v1/chat/completions'))throw reset;}});await f.prepared();
  await assert.rejects(f.runtime.generate({...input,unloadAfter:true,beforeLoad:async({signal})=>{
    if(++beforeLoads===2)await new Promise((resolve,reject)=>{if(signal.aborted)reject(signal.reason);else signal.addEventListener('abort',()=>reject(signal.reason),{once:true});});
  }}),{code:'ai-generation-timeout'});
  assert.equal(beforeLoads,2);assert.equal(f.children.length,1,'deadline prevents replacement startup');assert.equal(f.requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,1);
  assert.equal((await f.runtime.status()).runtime.failure.recovery.status,'cancelled');
});

test('a replacement context overflow is final without lowering output or sending another completion',async t=>{
  let f;const reset=new TypeError('fetch failed',{cause:Object.assign(new Error('reset'),{code:'ECONNRESET'})});
  f=await fixture(t,{fetchHook:url=>{
    if(url.endsWith('/v1/chat/completions'))throw reset;
    if(url.endsWith('/tokenize')&&f.children.length===2)return Response.json({tokens:Array(8000).fill(42)});
  }});await f.prepared();
  await assert.rejects(f.runtime.generate({...input,reasoningTokens:128,maxTokens:700,unloadAfter:true}),{code:'ai-context-too-large'});
  assert.equal(f.children.length,2);assert.equal(f.requests.filter(row=>row.url.endsWith('/v1/chat/completions')).length,1);
  const templates=f.requests.filter(row=>row.url.endsWith('/apply-template')).map(row=>JSON.parse(row.init.body));
  assert.equal(templates.length,2);assert.deepEqual(templates[0],templates[1]);assert.equal((await f.runtime.status()).runtime.failure.recovery.status,'failed');
});

test('replacement admission measures the frozen sent request even if a caller changes its nested image input',async t=>{
  const spec=catalog(),projector=Buffer.from('verified fixture model B');spec.models[0].projector=packageSpec('model-b',projector);
  const imageInput={...input,messages:[{role:'user',content:[{type:'text',text:'Describe the complete original scene.'},{type:'image_url',image_url:{url:'data:image/png;base64,aW1hZ2U='}}]}]};
  let completions=0;const reset=new TypeError('fetch failed',{cause:Object.assign(new Error('reset'),{code:'ECONNRESET'})});
  const f=await fixture(t,{catalog:spec,fetchHook:url=>{
    if(url.endsWith('/v1/chat/completions')&&++completions===1){imageInput.messages[0].content[0].text='Changed after submission.';throw reset;}
  }});await f.prepared();await f.runtime.prepare({visionModelId:'model-a'});for(let index=0;index<150&&(await f.runtime.status()).preparation.status==='running';index++)await sleep(10);
  assert.deepEqual(await f.runtime.generate({...imageInput,unloadAfter:true}),{text:'비 오는 작은 카페'});
  const sent=f.requests.filter(row=>row.url.endsWith('/v1/chat/completions'));assert.equal(sent.length,2);assert.equal(sent[0].init.body,sent[1].init.body);
  const templates=f.requests.filter(row=>row.url.endsWith('/apply-template')).map(row=>JSON.parse(row.init.body));assert.equal(templates.length,2);
  assert.deepEqual(templates[0].messages,templates[1].messages);assert.equal(templates[1].messages[0].content,'Describe the complete original scene.');
  assert.ok(f.children.every(row=>row.args.includes('--mmproj')),'replacement preserves vision mode and projector');
});

test('unconfirmed shutdown prevents pre-response recovery and keeps the original reservation',async t=>{
  const reset=new TypeError('fetch failed',{cause:Object.assign(new Error('reset'),{code:'ECONNRESET'})});
  const f=await admittedFixture(t,{runtimeOptions:{stopTimeoutMs:5,killTimeoutMs:5},spawnHook:({child})=>{child.kill=signal=>{child.kills.push(signal);return true;};},fetchHook:url=>{if(url.endsWith('/v1/chat/completions'))throw reset;}});await f.prepared();
  try{
    await assert.rejects(f.runtime.generate({...input,unloadAfter:false}),{code:'local-ai-stop-unconfirmed'});assert.equal(f.children.length,1);
    const worker=(await f.manager.listOperations({reconcile:false})).items.find(row=>row.phase!=='released');assert.ok(worker);
    assert.equal((await f.runtime.status()).runtime.failure.recovery.status,'failed');await assert.rejects(acquireComfy(f.manager),{code:'local-ai-stop-unconfirmed'});
  }finally{f.children[0].child.emit('close',0);}
  await sleep(0);assert.equal((await f.runtime.status()).runtime.failure.recovery.status,'failed','later exit evidence does not erase recovery diagnostic');
});

test('a terminated completion body preserves the read stage and signal exit without publishing partial output',async t=>{
  let f,fail=true;const transport=new TypeError('terminated',{cause:Object.assign(new Error('fixture peer reset'),{code:'UND_ERR_SOCKET'})});
  f=await fixture(t,{fetchHook:url=>{
    if(!url.endsWith('/v1/chat/completions')||!fail)return;
    const current=f.children.at(-1);current.child.stderr.write('Fixture stream ended before completion.');
    return new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify({choices:[{delta:{content:'private incomplete answer'}}]})+'\n\n'));},pull(controller){current.child.emit('close',null,'SIGABRT');controller.error(transport);}}),{headers:{'Content-Type':'text/event-stream'}});
  }});await f.prepared();
  await assert.rejects(f.runtime.generate({...input,unloadAfter:true}),cause=>{
    assert.equal(cause,transport);assert.equal(cause.runtimeDiagnostic.operation,'read-response');assert.equal(cause.runtimeDiagnostic.endpoint,'/v1/chat/completions');
    assert.equal(cause.runtimeDiagnostic.transportCause.code,'UND_ERR_SOCKET');assert.equal(cause.runtimeDiagnostic.process.exitSignal,'SIGABRT');
    assert.equal(cause.runtimeDiagnostic.process.outcome,'failed');assert.equal(cause.partialOutput,undefined);assert.equal(cause.rejectedOutput,undefined);return true;
  });assert.equal(JSON.stringify(await f.runtime.status()).includes('private incomplete answer'),false);
  fail=false;assert.deepEqual(await f.runtime.generate({...input,unloadAfter:true}),{text:'비 오는 작은 카페'});assert.equal((await f.runtime.status()).runtime.failure,null);
});

test('an opt-in native failure observer preserves exact POST packets and both failed attempts without exposing keys or changing the error',async t=>{
  for(const endpoint of ['/apply-template','/tokenize','/v1/chat/completions']){
    let f;const failures=[],packets=[],secrets=[];
    f=await fixture(t,{catalog:gpuCatalog(),runtimeOptions:{onNativeRequestFailure:async packet=>{
      packets.push(structuredClone(packet));packet.request.body='observer mutation';packet.failure.error.message='observer mutation';
      await Promise.resolve();throw new Error('Observer storage failed');
    }},fetchHook:url=>{
      if(!url.endsWith(endpoint))return;
      const row=f.children.at(-1),key=row.args[row.args.indexOf('--api-key')+1];secrets.push(key);
      row.child.stderr.write('Authorization: Bearer '+key+'\n--api-key '+key+'\nFixture request reset.');
      const failure=new TypeError('fetch failed',{cause:Object.assign(new Error('read ECONNRESET'),{code:'ECONNRESET'})});failures.push(failure);throw failure;
    }});await f.prepared();
    await assert.rejects(f.runtime.generate({...input,maxTokens:1059,samplingProfile:'grounded',unloadAfter:true}),cause=>{
      assert.equal(cause,failures[1]);assert.equal(cause.runtimeDiagnostic.recovery.attempts,1);assert.equal(cause.runtimeDiagnostic.recovery.status,'failed');return true;
    });assert.equal(f.children.length,2);assert.equal(packets.length,2,'each real failed native POST is captured once');
    const posts=f.requests.filter(row=>row.url.endsWith(endpoint));assert.equal(posts.length,2);
    for(const [index,packet] of packets.entries()){
      assert.equal(packet.request.endpoint,endpoint);assert.equal(packet.request.method,'POST');assert.equal(packet.request.body,posts[index].init.body);
      assert.equal(packet.request.bodyBytes,Buffer.byteLength(posts[index].init.body));assert.equal(packet.request.bodySha256,sha(Buffer.from(posts[index].init.body)));
      assert.deepEqual(packet.request.headers,{'Content-Type':'application/json'});assert.equal(packet.failure.operation,'fetch');
      assert.equal(packet.failure.transportCause.code,'ECONNRESET');assert.equal(packet.failure.process.exited,true);
      assert.equal(packet.request.selection.model.id,'model-a');assert.equal(packet.request.selection.model.sha256,f.spec.models[0].sha256);
      assert.equal(packet.request.selection.runtime.id,'engine-gpu');assert.equal(packet.request.selection.runtime.sha256,f.spec.runtimes['win32-x64'].sha256);
      assert.equal(packet.request.selection.samplingProfile,'grounded');assert.equal(packet.request.selection.generationTimeoutMs,2000);
      assert.equal(Date.parse(packet.request.selection.deadlineAt)-Date.parse(packet.request.selection.generationStartedAt),2000);
      assert.deepEqual(packet.request.selection.callerInput,{...input,maxTokens:1059,reasoningTokens:0,samplingProfile:'grounded',cpuOnly:false,unloadAfter:true});
      assert.equal(packet.currentFailure.recovery.initialFailure.processId,packets[0].failure.processId);
      for(const secret of secrets)assert.equal(JSON.stringify(packet).includes(secret),false);
    }
    assert.notEqual(packets[0].request.id,packets[1].request.id);assert.equal(packets[0].request.bodySha256,packets[1].request.bodySha256);
    if(endpoint==='/v1/chat/completions')assert.deepEqual(packets[1].failure.contextMeasurement,{contextTokens:8192,textTokens:3,visionReservedTokens:0,outputTokens:1059,totalTokens:1094});
    const publicStatus=JSON.stringify(await f.runtime.status());assert.equal(publicStatus.includes('observer mutation'),false);
    assert.equal(publicStatus.includes('비 오는 밤'),false);assert.equal(publicStatus.includes(packets[0].request.bodySha256),false);
    assert.equal(Object.keys(failures[1]).includes('request'),false);
  }
});

test('the captured caller input replays the exact grounded full-image HTTP request including catalog instructions and reasoning budget',async t=>{
  const spec=gpuCatalog();spec.models[0].projector=packageSpec('model-b',modelB);spec.models[0].extraSystemInstruction='Catalog instruction must be applied once.';
  const packets=[];let completions=0;
  const f=await fixture(t,{catalog:spec,runtimeOptions:{onNativeRequestFailure:packet=>{packets.push(structuredClone(packet));}},fetchHook:url=>{
    if(!url.endsWith('/v1/chat/completions'))return;
    if(++completions===1)throw new TypeError('fetch failed',{cause:Object.assign(new Error('fixture reset'),{code:'ECONNRESET'})});
  }});await f.prepared();await f.runtime.prepare({visionModelId:'model-a'});
  for(let index=0;index<100&&(await f.runtime.status()).preparation.status==='running';index++)await sleep(10);
  const fullInput={...input,messages:[{role:'system',content:'Original system.'},{role:'user',content:[{type:'text',text:'Exact multiline image context.\n한글도 그대로.'},{type:'image_url',image_url:{url:'data:image/png;base64,aW1hZ2U='}}]}],maxTokens:700,reasoningTokens:128,samplingProfile:'grounded',cpuOnly:false,unloadAfter:true};
  assert.deepEqual(await f.runtime.generate(fullInput),{text:'비 오는 작은 카페'});assert.equal(packets.length,1);assert.deepEqual(packets[0].request.selection.callerInput,fullInput);
  assert.equal(packets[0].request.selection.vision,true);assert.equal(packets[0].request.selection.projector.sha256,spec.models[0].projector.sha256);
  assert.equal(packets[0].currentFailure.recovery.status,'complete');assert.equal(packets[0].failure.process.exited,true);
  assert.deepEqual(await f.runtime.generate(packets[0].request.selection.callerInput),{text:'비 오는 작은 카페'});
  const posts=f.requests.filter(row=>row.url.endsWith('/v1/chat/completions'));assert.equal(posts.length,3);
  for(const post of posts)assert.equal(sha(Buffer.from(post.init.body)),packets[0].request.bodySha256);
  const actual=JSON.parse(posts[0].init.body);assert.equal(actual.messages[0].content,'Original system.\nCatalog instruction must be applied once.');
  assert.equal(actual.messages[1].content[1].image_url.url,fullInput.messages[1].content[1].image_url.url);
  assert.equal(actual.max_tokens,860);assert.equal(actual.reasoning_budget_tokens,128);assert.equal(actual.temperature,.1);
  assert.deepEqual(actual.response_format.json_schema.schema,fullInput.schema);
});

test('native failure capture retains a response-body reset once without replaying or archiving private response text',async t=>{
  for(const endpoint of ['/tokenize','/v1/chat/completions']){
    const packets=[],failure=new TypeError('terminated',{cause:Object.assign(new Error('read body reset'),{code:'ECONNRESET'})});
    const f=await fixture(t,{runtimeOptions:{onNativeRequestFailure:packet=>{packets.push(packet);}},fetchHook:url=>{
      if(!url.endsWith(endpoint))return;
      const body=new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('private response fragment'));},pull(controller){controller.error(failure);}});
      return new Response(body,{headers:{'Content-Type':endpoint==='/tokenize'?'application/json':'text/event-stream'}});
    }});await f.prepared();
    await assert.rejects(f.runtime.generate({...input,unloadAfter:true}),cause=>cause===failure);
    assert.equal(packets.length,1);assert.equal(f.children.length,1);assert.equal(packets[0].failure.operation,'read-response');
    assert.equal(packets[0].failure.recovery,undefined);assert.equal(packets[0].request.body,f.requests.find(row=>row.url.endsWith(endpoint)).init.body);
    assert.equal(JSON.stringify(packets[0]).includes('private response fragment'),false);assert.equal(JSON.stringify(await f.runtime.status()).includes('비 오는 밤'),false);
  }
});

test('native failure capture remains disabled by default and does not report successful requests or a measured context rejection',async t=>{
  const packets=[],f=await fixture(t,{runtimeOptions:{onNativeRequestFailure:packet=>{packets.push(packet);}}});await f.prepared();
  assert.deepEqual(await f.runtime.generate({...input,unloadAfter:true}),{text:'비 오는 작은 카페'});assert.equal(packets.length,0);
  const oversized=await fixture(t,{runtimeOptions:{onNativeRequestFailure:packet=>{packets.push(packet);}},fetchHook:url=>url.endsWith('/tokenize')?Response.json({tokens:Array(8000).fill(42)}):undefined});await oversized.prepared();
  await assert.rejects(oversized.runtime.generate({...input,unloadAfter:true}),{code:'ai-context-too-large'});assert.equal(packets.length,0);
  const failure=new TypeError('fetch failed',{cause:Object.assign(new Error('fixture socket'),{code:'ECONNREFUSED'})});
  const disabled=await fixture(t,{fetchHook:url=>{if(url.endsWith('/v1/chat/completions'))throw failure;}});await disabled.prepared();
  await assert.rejects(disabled.runtime.generate({...input,unloadAfter:true}),cause=>cause===failure);
  assert.equal(JSON.stringify(await disabled.runtime.status()).includes('비 오는 밤'),false);assert.equal(failure.request,undefined);
});
