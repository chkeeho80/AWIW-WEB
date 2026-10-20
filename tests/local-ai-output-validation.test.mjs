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

const schema={type:'object',required:['firstPicture'],additionalProperties:false,
  properties:{firstPicture:{type:'string',minLength:1,maxLength:900}}};
const input={modelId:'writer',schema,maxTokens:768,messages:[
  {role:'system',content:'Return the complete requested JSON within the existing field limits.'},
  {role:'user',content:'Keep this exact human source: 밤의 호수 🌙.\nNo source is shortened.'},
]};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const completed=content=>new Response('data: '+JSON.stringify({choices:[{delta:{content},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n',
  {headers:{'Content-Type':'text/event-stream'}});

// Inert filesystem/process/HTTP fixtures never start a native executable,
// download a model, perform inference, or alter live application data.
async function fixture(t,respond){
  const parent=await ensureDevelopmentDirectory(workspaceRoot,'runs'),root=await fs.mkdtemp(path.join(parent,'awiw-output-validation-'));
  const packages=new Map([['engine',Buffer.from('inert engine package')],['writer',Buffer.from('inert writer model')],['other',Buffer.from('inert second model')]]);
  const spec=id=>({id,name:id,url:'https://fixtures.example.test/'+id,sha256:sha(packages.get(id)),bytes:packages.get(id).length});
  const catalog={defaultModelIds:['writer','other'],runtimes:{'win32-x64':{...spec('engine'),executable:'llama-server.exe',acceleration:'cpu'}},
    models:['writer','other'].map(id=>({...spec(id),family:id,context:16384}))};
  const requests=[],services=[];
  const runtime=await createLocalAiRuntime({dataDir:path.join(root,'data'),runtimeRoot:path.join(root,'runtime'),catalog,platform:'win32',arch:'x64',
    startupTimeoutMs:200,generationTimeoutMs:2000,idleMs:60000,allocatePort:async()=>42348,
    extractArchive:async(_archive,destination)=>fs.writeFile(path.join(destination,'llama-server.exe'),'inert fixture executable'),
    spawnProcess:()=>{const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();
      child.kill=()=>{queueMicrotask(()=>child.emit('close',0));return true;};return child;},
    fetchImpl:async(url,options={})=>{
      if(url.endsWith('/health'))return Response.json({status:'ok'});
      if(url.endsWith('/apply-template'))return Response.json({prompt:JSON.stringify(JSON.parse(options.body).messages)});
      if(url.endsWith('/tokenize'))return Response.json({tokens:[1,2,3]});
      if(url.endsWith('/v1/chat/completions')){const request=JSON.parse(options.body);requests.push(request);return respond(request,requests.length);}
      const bytes=packages.get(url.split('/').at(-1));assert.ok(bytes,'Only inert fixture packages can be requested.');
      return new Response(bytes,{headers:{'Content-Length':String(bytes.length)}});
    },
  });
  t.after(async()=>{for(const service of services)await service.close();await runtime.close();const relative=path.relative(parent,root);
    assert.ok(relative.startsWith('awiw-output-validation-')&&!relative.includes(path.sep)&&!path.isAbsolute(relative));await fs.rm(root,{recursive:true,force:true});});
  await runtime.prepare();
  for(let count=0;count<200;count++){const state=await runtime.status();if(state.preparation.status!=='running'){assert.equal(state.preparation.status,'complete',state.preparation.error);break;}await sleep(2);}
  assert.equal((await runtime.status()).ready,true);
  return {runtime,requests,async director(){const service=await createDirectorService({dataDir:path.join(root,'director-data'),runtime,pollMs:2});services.push(service);return service;}};
}
function rejected(cause,raw,value,message){
  assert.equal(cause.code,'invalid-ai-output');assert.equal(cause.statusCode,422);assert.equal(cause.message,message);
  assert.equal(cause.rejectedOutput,raw);assert.deepEqual(cause.rejectedValue,value);
  for(const field of ['rejectedOutput',...(value===undefined?[]:['rejectedValue'])])assert.equal(Object.getOwnPropertyDescriptor(cause,field).enumerable,false);
  assert.equal(JSON.stringify(cause).includes('rejectedOutput'),false);assert.equal(JSON.stringify(cause).includes('rejectedValue'),false);
  assert.equal(cause.syntaxDetail,undefined,'Schema failures do not become engine syntax failures or change native sampling.');
  return true;
}

test('a length-invalid completed response preserves exact JSON and typed rejected value without changing the existing 900-character limit',async t=>{
  const value={firstPicture:'밤의 호수 🌙 '+ 'x'.repeat(900)},raw='\n '+JSON.stringify(value,null,2)+' \n';
  const f=await fixture(t,()=>completed(raw)),before=structuredClone(input);
  await assert.rejects(f.runtime.generate(input),cause=>rejected(cause,raw,value,'AI output $.firstPicture has an invalid text length.'));
  assert.equal(f.requests.length,1,'The runtime does not add retries; the caller retains its existing retry policy.');
  assert.deepEqual(f.requests[0].response_format.json_schema.schema,schema);assert.equal(f.requests[0].max_tokens,768);
  assert.deepEqual(input,before);assert.equal(JSON.stringify(await f.runtime.status()).includes(value.firstPicture),false);
});

test('all valid-JSON schema rejection kinds retain their complete original response with unchanged classifications',async t=>{
  let raw;const f=await fixture(t,()=>completed(raw));
  const cases=[
    [schema,{firstPicture:''},'AI output $.firstPicture has an invalid text length.'],
    [schema,{},'AI output $.firstPicture is missing.'],
    [schema,{firstPicture:7},'AI output $.firstPicture has an invalid type.'],
    [schema,{firstPicture:'A complete scene.',extra:'unrequested'},'AI output $.extra is not expected.'],
    [{type:'string',enum:['allowed']},'other','AI output $ is outside its allowed choices.'],
    [{type:'array',items:{type:'integer'},minItems:1,maxItems:1},[1,2],'AI output $ has an invalid item count.'],
    [{type:'number',maximum:3},4,'AI output $ is out of range.'],
    [{oneOf:[{type:'string'},{type:'number'}]},false,'AI output $ must match exactly one allowed response branch.'],
  ];
  for(const [currentSchema,value,message] of cases){raw='  '+JSON.stringify(value)+'\n';
    await assert.rejects(f.runtime.generate({...input,schema:currentSchema}),cause=>rejected(cause,raw,value,message));}
  assert.equal(f.requests.length,cases.length);
});

test('syntax-invalid JSON is rejected with exact private text and never becomes a typed or partial result',async t=>{
  const raw=' {"firstPicture":"잘린 문장 🌙';const f=await fixture(t,()=>completed(raw));
  await assert.rejects(f.runtime.generate(input),cause=>rejected(cause,raw,undefined,'The local AI model returned invalid structured output.'));
});

test('invalid schema configuration stays non-output failure and valid completed output stays unchanged',async t=>{
  let raw=JSON.stringify('word');const f=await fixture(t,()=>completed(raw));
  await assert.rejects(f.runtime.generate({...input,schema:{type:'string',pattern:'['}}),cause=>{
    assert.equal(cause.code,'invalid-schema');assert.equal(cause.rejectedOutput,undefined);assert.equal(cause.rejectedValue,undefined);return true;
  });
  const value={firstPicture:'The empty lake remains beneath a starry night sky. 밤 🌙.'};raw=JSON.stringify(value);
  assert.deepEqual(await f.runtime.generate(input),value);
});

const story={title:'Night at the lake',synopsis:'A quiet lake remains beneath the stars.',bible:'The same lake and forest remain consistent.',
  script:'A quiet lake rests beneath the night sky. Stars shimmer above the forest.',endingPrompt:'The lake remains beneath the night sky.',characters:[],
  locations:[{id:'lake',name:'Lake',description:'A quiet lake surrounded by forest.',referenceIds:[]}]};
async function finished(service,id){for(let count=0;count<400;count++){const project=await service.read(id);if(!['queued','running'].includes(project.ai?.status))return project;await sleep(2);}throw new Error('Mock Director did not finish.');}

test('Director existing fresh-response retry records schema-invalid raw JSON and keeps complete human authority and grammar',async t=>{
  let rejectedRaw;const f=await fixture(t,(request,count)=>{
    const value=count===1?{...story,title:'x'.repeat(request.response_format.json_schema.schema.properties.title.maxLength+1)}:story;
    const raw='\n'+JSON.stringify(value,null,2)+'\n';if(count===1)rejectedRaw=raw;return completed(raw);
  }),service=await f.director(),idea='Keep the exact night setting. 사람 지시 🌙.';
  const created=await service.create({idea,targetSeconds:10,modelId:'writer'});
  await service.story(created.id,{revision:created.revision});const project=await finished(service,created.id);
  assert.equal(project.ai.status,'complete',project.ai.error);assert.equal(f.requests.length,2);assert.equal(project.story.script,story.script);
  assert.equal(project.ai.outputRepairs.length,1);assert.equal(project.ai.outputRepairs[0].attempt,1);
  assert.equal(project.ai.outputRepairs[0].rejectedOutput,rejectedRaw);
  assert.equal(project.ai.outputRepairs[0].reason,'AI output $.title has an invalid text length.');
  assert.deepEqual(f.requests[1].response_format,f.requests[0].response_format);assert.equal(f.requests[1].max_tokens,f.requests[0].max_tokens);
  const [first,second]=f.requests.map(request=>JSON.parse(request.messages.find(message=>message.role==='user').content));
  assert.deepEqual(second.authority,first.authority);assert.equal(second.authority.idea,idea);
  assert.equal(second.correction,'AI output $.title has an invalid text length.');
});

test('two schema-invalid complete replies remain failed, record both exact attempts and preserve the earlier story',async t=>{
  let failResponses=false;const rawRejected=[];
  const f=await fixture(t,request=>{
    const value=failResponses?{...story,title:'x'.repeat(request.response_format.json_schema.schema.properties.title.maxLength+1)}:story;
    const raw=JSON.stringify(value,null,2);if(failResponses)rawRejected.push(raw);return completed(raw);
  }),service=await f.director();
  const created=await service.create({idea:'Preserve the empty night lake.',targetSeconds:10,modelId:'writer'});
  await service.story(created.id,{revision:created.revision});let project=await finished(service,created.id);
  assert.equal(project.ai.status,'complete',project.ai.error);const before=structuredClone(project.story);failResponses=true;
  await service.story(created.id,{revision:project.revision});project=await finished(service,created.id);
  assert.equal(project.ai.status,'failed');assert.equal(project.ai.errorCode,'invalid-ai-output');assert.equal(f.requests.length,3);
  assert.deepEqual(project.story,before);assert.equal(project.ai.outputRepairs.length,2);
  assert.deepEqual(project.ai.outputRepairs.map(row=>row.attempt),[1,2]);
  assert.deepEqual(project.ai.outputRepairs.map(row=>row.rejectedOutput),rawRejected);
});
