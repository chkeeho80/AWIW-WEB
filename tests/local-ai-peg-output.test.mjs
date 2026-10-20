import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {setTimeout as sleep} from 'node:timers/promises';
import {createLocalAiRuntime} from '../backend/local-ai-runtime.mjs';
import {createDirectorService} from '../backend/director.mjs';
import {ensureDevelopmentDirectory,workspaceRoot} from '../tools/development-paths.mjs';

const pegMessage='The model produced output that does not match the expected peg-native format';
const schema={type:'object',required:['text'],additionalProperties:false,properties:{text:{type:'string',minLength:1,maxLength:200}}};
const input={modelId:'writer',schema,messages:[{role:'system',content:'Return complete requested JSON.'},{role:'user',content:'Keep this exact source: 비 오는 밤 🌧️.'}],maxTokens:700};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const stream=events=>new Response(events.map(event=>'data: '+JSON.stringify(event)).join('\n\n'),{headers:{'Content-Type':'text/event-stream'}});
const success=value=>stream([{choices:[{delta:{content:JSON.stringify(value)},finish_reason:'stop'}]}]);
const malformed=(content='',message=pegMessage)=>stream([{choices:[{delta:{content},finish_reason:null}]},{error:{message}}]);

async function fixture(t,respond,{generationTimeoutMs=2000}={}){
  const parent=await ensureDevelopmentDirectory(workspaceRoot,'runs'),root=await fs.mkdtemp(path.join(parent,'awiw-peg-output-'));
  const packages=new Map([['engine',Buffer.from('inert engine package')],['writer',Buffer.from('inert writer model')],['other',Buffer.from('inert second model')]]);
  const spec=id=>({id,name:id,url:'https://fixtures.example.test/'+id,sha256:sha(packages.get(id)),bytes:packages.get(id).length});
  const catalog={defaultModelIds:['writer','other'],runtimes:{'win32-x64':{...spec('engine'),executable:'llama-server.exe',acceleration:'cpu'}},
    models:['writer','other'].map(id=>({...spec(id),family:id,context:16384}))};
  const requests=[],children=[],services=[];
  const runtime=await createLocalAiRuntime({dataDir:path.join(root,'data'),runtimeRoot:path.join(root,'runtime'),catalog,platform:'win32',arch:'x64',
    generationTimeoutMs,startupTimeoutMs:200,idleMs:60000,allocatePort:async()=>42346,
    extractArchive:async(_archive,destination)=>fs.writeFile(path.join(destination,'llama-server.exe'),'inert fixture executable'),
    spawnProcess:()=>{const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kills=[];
      child.kill=signal=>{child.kills.push(signal);queueMicrotask(()=>child.emit('close',0));return true;};children.push(child);return child;},
    fetchImpl:async(url,options={})=>{
      if(url.endsWith('/health'))return Response.json({status:'ok'});
      if(url.endsWith('/apply-template'))return Response.json({prompt:JSON.stringify(JSON.parse(options.body).messages)});
      if(url.endsWith('/tokenize'))return Response.json({tokens:[1,2,3]});
      if(url.endsWith('/v1/chat/completions')){const request=JSON.parse(options.body);requests.push(request);return respond(request,requests.length,options);}
      const bytes=packages.get(url.split('/').at(-1));assert.ok(bytes,'Only fixture package URLs are accepted.');return new Response(bytes,{headers:{'Content-Length':String(bytes.length)}});
    }
  });
  t.after(async()=>{for(const service of services)await service.close();await runtime.close();const relative=path.relative(parent,root);
    assert.ok(relative.startsWith('awiw-peg-output-')&&!relative.includes(path.sep)&&!path.isAbsolute(relative));await fs.rm(root,{recursive:true,force:true});});
  await runtime.prepare();
  for(let i=0;i<200;i++){const state=await runtime.status();if(state.preparation.status!=='running'){assert.equal(state.preparation.status,'complete',state.preparation.error);break;}await sleep(2);}
  assert.equal((await runtime.status()).ready,true);
  return {root,runtime,requests,children,async director(){const service=await createDirectorService({dataDir:path.join(root,'director-data'),runtime,pollMs:2});services.push(service);return service;}};
}
function checkPrivateFailure(cause,partial){
  assert.equal(cause.code,'invalid-ai-output');assert.equal(cause.statusCode,422);assert.equal(cause.message,pegMessage);
  assert.equal(cause.engineMessage,pegMessage);assert.equal(cause.rejectedOutput,partial);
  for(const field of ['engineMessage','rejectedOutput'])assert.equal(Object.getOwnPropertyDescriptor(cause,field).enumerable,false);
  assert.equal(JSON.stringify(cause).includes('rejectedOutput'),false);assert.equal(JSON.stringify(cause).includes(partial||'engineMessage'),false);
  return true;
}

test('exact SSE peg-native error rejects even complete-looking output and preserves terminal Unicode diagnostics privately',async t=>{
  const partial='{"text":"비 오는 밤 🌧️"}',terminal=' malformed tail';let failing=true;
  const bytes=Buffer.from('data: '+JSON.stringify({choices:[{delta:{content:partial},finish_reason:null}]})+'\n\n'+
    'data: '+JSON.stringify({error:{message:pegMessage},choices:[{delta:{content:terminal}}]}));
  const f=await fixture(t,()=>failing?new Response(new ReadableStream({start(controller){for(let offset=0;offset<bytes.length;offset+=3)controller.enqueue(bytes.subarray(offset,offset+3));controller.close();}}),{headers:{'Content-Type':'text/event-stream'}}):success({text:'Fresh complete answer'}));
  const before=structuredClone(input);
  await assert.rejects(f.runtime.generate(input),cause=>checkPrivateFailure(cause,partial+terminal));
  assert.equal((await f.runtime.status()).error,pegMessage);assert.equal(JSON.stringify(await f.runtime.status()).includes(partial),false);
  failing=false;assert.deepEqual(await f.runtime.generate(input),{text:'Fresh complete answer'});
  assert.equal(f.requests.length,2);assert.deepEqual(f.requests[0].response_format,f.requests[1].response_format);
  for(const request of f.requests){assert.deepEqual(request.response_format.json_schema.schema,schema);assert.equal(request.response_format.type,'json_schema');assert.equal(request.response_format.json_schema.strict,true);assert.deepEqual(request.messages,input.messages);assert.equal(request.max_tokens,700);}
  assert.deepEqual(input,before);
});

test('only exact non-2xx JSON error.message is a malformed output; HTTP diagnostics retain any supplied content privately',async t=>{
  const partial='{"text":"Incomplete HTTP answer';const f=await fixture(t,()=>Response.json({error:{message:pegMessage},choices:[{message:{content:partial}}]},{status:500}));
  await assert.rejects(f.runtime.generate(input),cause=>checkPrivateFailure(cause,partial));
  assert.equal(f.requests.length,1);
});

test('other SSE engine errors and near matches keep their existing generation-failed classification',async t=>{
  let message;const f=await fixture(t,()=>malformed('',message));
  for(message of ['Engine unavailable',pegMessage+' ',pegMessage.toLowerCase(),[pegMessage],null,17]){
    await assert.rejects(f.runtime.generate(input),cause=>{assert.equal(cause.code,'ai-generation-failed');assert.equal(cause.statusCode,503);assert.equal(cause.rejectedOutput,undefined);assert.equal(cause.engineMessage,undefined);return true;});
  }
});

test('other non-2xx JSON errors, plain text and context errors keep their existing semantics',async t=>{
  let response;const f=await fixture(t,()=>response());
  for(response of [()=>Response.json({error:{message:'GPU failed'}},{status:500}),()=>new Response(pegMessage,{status:500}),
    ()=>Response.json({error:{message:[pegMessage]}},{status:500}),()=>Response.json({message:pegMessage},{status:500})]){
    await assert.rejects(f.runtime.generate(input),cause=>cause.code==='ai-generation-failed'&&cause.statusCode===503&&cause.rejectedOutput===undefined);
  }
  response=()=>Response.json({error:{message:'The request exceeds the context token limit.'}},{status:400});
  await assert.rejects(f.runtime.generate(input),{code:'ai-context-too-large',statusCode:400});
});

test('wire bounds and cancellation still take precedence over malformed-output handling',async t=>{
  let response;const f=await fixture(t,(_request,_number,options)=>response(options));
  response=()=>new Response(Buffer.alloc(2*1024*1024+1,32),{headers:{'Content-Type':'text/event-stream'}});
  await assert.rejects(f.runtime.generate(input),{code:'ai-output-too-large',statusCode:422});
  const entered=Promise.withResolvers();response=options=>{entered.resolve();return new Promise((_resolve,reject)=>options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true}));};
  const controller=new AbortController(),pending=f.runtime.generate({...input,signal:controller.signal}),rejected=assert.rejects(pending,{code:'generation-cancelled',statusCode:499});
  await entered.promise;controller.abort();await rejected;assert.equal((await f.runtime.status()).activeModelId,null);
});

const story={title:'Sunrise over the lake',synopsis:'The dark lake gradually brightens as dawn arrives.',bible:'The empty lake and surrounding forest remain consistent.',
  script:'The lake is dark beneath the last stars. Dawn turns the water gold. Sunlight settles across the quiet lake.',endingPrompt:'Sunlight settles across the quiet lake.',characters:[],
  locations:[{id:'lake',name:'Lake',description:'A quiet lake surrounded by forest.',referenceIds:[]}]};
async function finished(service,id){for(let i=0;i<400;i++){const project=await service.read(id);if(!['queued','running'].includes(project.ai?.status))return project;await sleep(2);}throw new Error('Mock Director did not finish.');}

test('Director existing two-attempt path requests fresh complete schema output and records the rejected engine response',async t=>{
  const partial='{"title":"discarded incomplete';const f=await fixture(t,(_request,number)=>number===1?malformed(partial):success(story));
  const service=await f.director(),idea='A quiet lake brightens at dawn. Preserve this exact human instruction.';
  const created=await service.create({idea,targetSeconds:10,language:'English',modelId:'writer'});
  await service.story(created.id,{revision:created.revision});const project=await finished(service,created.id);
  assert.equal(project.ai.status,'complete',project.ai.error);assert.equal(project.story.script,story.script);assert.equal(f.requests.length,2);
  assert.equal(project.ai.outputRepairs.length,1);assert.equal(project.ai.outputRepairs[0].reason,pegMessage);assert.equal(project.ai.outputRepairs[0].rejectedOutput,partial);
  assert.deepEqual(f.requests[0].response_format,f.requests[1].response_format);assert.equal(f.requests[0].max_tokens,f.requests[1].max_tokens);
  const first=JSON.parse(f.requests[0].messages.find(message=>message.role==='user').content),second=JSON.parse(f.requests[1].messages.find(message=>message.role==='user').content);
  assert.deepEqual(first.authority,second.authority);assert.equal(second.authority.idea,idea);assert.equal(second.correction,pegMessage);
});

test('Director rejects a second exact peg-native failure instead of admitting partial output or making a third request',async t=>{
  const partial=JSON.stringify(story),f=await fixture(t,()=>malformed(partial)),service=await f.director();
  const created=await service.create({idea:'Dawn arrives over an empty lake.',targetSeconds:10,modelId:'writer'});
  await service.story(created.id,{revision:created.revision});const project=await finished(service,created.id);
  assert.equal(project.ai.status,'failed');assert.equal(project.ai.errorCode,'invalid-ai-output');assert.equal(project.ai.error,pegMessage);assert.equal(project.story,null);
  assert.equal(f.requests.length,2);assert.equal(project.ai.outputRepairs.length,2);assert.deepEqual(project.ai.outputRepairs.map(row=>row.attempt),[1,2]);
  assert.ok(project.ai.outputRepairs.every(row=>row.rejectedOutput===partial));
});
