import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createComfyService } from '../backend/comfy.mjs';
import { videoPromptFixtureSchemas, videoPromptFixtureSettings } from './helpers/comfy-video-prompt-fixture.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const completed = outputs => ({status:{completed:true,status_str:'success',messages:[
  ['execution_start',{timestamp:Date.parse('2026-10-02T00:00:00Z')}],
  ['execution_success',{timestamp:Date.parse('2026-10-02T00:00:03Z')}],
]},outputs});

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(),'awiw-video-prompt-runner-'));
  const schemas = videoPromptFixtureSchemas(), requests = [], posted = [], records = {}, sockets = [], sourceCalls = [];
  const queued = new Set(['foreign-pending']), running = new Set(['foreign-running']);
  const previousWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = class extends EventTarget {
    readyState = 1;
    constructor() { super();sockets.push(this); }
    close() { this.readyState=3; }
    emit(type,data) { this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({type,data})})); }
  };
  const remote = createServer(async (req,res) => {
    const url = new URL(req.url,'http://localhost'), chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : undefined;
    requests.push({path:url.pathname,method:req.method,body});
    res.setHeader('Content-Type','application/json');
    const reply = value => res.end(JSON.stringify(value));
    if (url.pathname === '/system_stats') return reply({system:{comfyui_version:'fixture'},devices:[]});
    if (url.pathname === '/object_info') return reply(schemas);
    if (url.pathname === '/prompt') { posted.push(body);const id=`suggestion-${posted.length}`;queued.add(id);return reply({prompt_id:id,number:posted.length}); }
    if (url.pathname === '/queue') return reply({queue_running:[...running].map(id=>[1,id]),queue_pending:[...queued].map(id=>[2,id])});
    if (url.pathname.startsWith('/history')) { const id=url.pathname.split('/')[2];return reply(id ? records[id] ? {[id]:records[id]} : {} : records); }
    if (/^\/api\/jobs\/[^/]+\/cancel$/.test(url.pathname)) { const id=decodeURIComponent(url.pathname.split('/')[3]);queued.delete(id);running.delete(id);return reply({cancelled:true}); }
    res.statusCode=404;reply({});
  });
  await listenForFetch(remote);
  let environment, service;
  const factories = {videoSources: () => ({
    async get(environmentId,sourceId) {
      sourceCalls.push(['get',environmentId,sourceId]);
      if (environmentId!==environment.id || sourceId!=='source-1') throw Object.assign(new Error('Image is not owned by this environment.'),{statusCode:404});
      return {id:sourceId};
    },
    async upload(environmentId,sourceId) { sourceCalls.push(['upload',environmentId,sourceId]);return 'awiw_video_inputs/uploaded.png'; },
    async handle() { return null; },
    async close() {},
  })};
  const open = () => createComfyService({dataDir:directory,serviceFactories:factories});
  service = await open();
  t.after(async () => {
    await service.close();globalThis.WebSocket=previousWebSocket;
    remote.closeAllConnections();await new Promise(done=>remote.close(done));
    assert.ok(resolve(directory).startsWith(resolve(tmpdir())+sep));await rm(directory,{recursive:true,force:true});
  });
  environment = (await service.handle({method:'POST',path:'/api/comfy/environments',body:{name:'Prompt fixture',url:`http://127.0.0.1:${remote.address().port}`}})).data;
  const base = `/api/comfy/environments/${environment.id}`;
  const call = (suffix,body,method=body===undefined?'GET':'POST') => service.handle({method,path:base+suffix,body});
  const generate = (settings=videoPromptFixtureSettings()) => call('/video/prompt-assist/generate',{settings});
  const job = id => call('/video/prompt-assist/jobs/'+id);
  const finish = (id,outputs) => {
    queued.delete(id);running.delete(id);records[id]=completed(outputs);
    sockets.at(-1)?.emit('execution_success',{prompt_id:id,timestamp:Date.parse('2026-10-02T00:00:03Z')});
  };
  return {call,generate,job,finish,records,requests,posted,queued,running,sourceCalls,schemas,sockets,directory,environment,
    get service() { return service; },
    async restart(changeStoredState) {
      await service.close();
      if (changeStoredState) {
        const path=join(directory,'comfy/state.json'),state=JSON.parse(await readFile(path,'utf8'));
        changeStoredState(state);await writeFile(path,JSON.stringify(state));
      }
      service=await open();
    },
    registerOther() { return service.handle({method:'POST',path:'/api/comfy/environments',body:{name:'Other fixture',url:`http://127.0.0.1:${remote.address().port}`}}); },
  };
}

test('native text helper owns one designated PreviewAny output and persists the suggestion and exact recipe across restart',async t=>{
  const f=await fixture(t),settings=videoPromptFixtureSettings(),snapshot=structuredClone(settings);
  assert.equal((await f.call('/video/prompt-assist/catalog')).data.ready,true);
  assert.ok(f.service.videoPrompts,'The shared service exposes the prompt-assist port');
  const submitted=await f.generate(settings),id=submitted.data.prompt_id;
  assert.equal(submitted.status,202);assert.equal(submitted.data.job.origin,'composer-video-prompt');assert.equal(submitted.data.job.outputNodeId,'4');
  assert.deepEqual(submitted.data.job.settings,snapshot);
  assert.deepEqual(f.posted[0].prompt['4'].inputs.source,['3',0]);
  assert.equal(f.posted[0].prompt['3'].inputs.thinking,false);
  assert.deepEqual(f.posted[0].prompt['3'].inputs.system_prompt,['0',0]); assert.equal(f.posted[0].prompt['0'].class_type,'PrimitiveStringMultiline');
  assert.match(f.posted[0].prompt['3'].inputs.prompt,/Clip duration: 6 seconds/); assert.match(f.posted[0].prompt['3'].inputs.prompt,/Audio generation: disabled/);
  assert.equal(f.posted[0].prompt['2'].inputs.image,'awiw_video_inputs/uploaded.png');
  assert.deepEqual(f.sourceCalls,[['get',f.environment.id,'source-1'],['upload',f.environment.id,'source-1']]);
  settings.prompt='A later user edit';settings.intent='A later motion instruction';settings.durationSeconds=20;settings.includeAudio=true;
  f.sockets.at(-1).emit('execution_start',{prompt_id:id,timestamp:Date.parse('2026-10-02T00:00:00Z')});
  f.sockets.at(-1).emit('executed',{prompt_id:id,node:'3',output:{text:['Do not display raw generation or thinking.']}});
  const expected='The camera gently moves closer while her hair sways in a soft breeze.';
  f.finish(id,{'3':{text:['Thinking must never become the suggestion.']},'4':{text:['  '+expected+'  ']},'99':{text:['Unrelated output must never be used.']}});
  const detail=(await f.job(id)).data;
  assert.equal(detail.status,'complete');assert.equal(detail.suggestion,expected);assert.equal(detail.suggestionError,undefined);assert.equal(detail.error,undefined);
  assert.deepEqual(detail.settings,snapshot);assert.deepEqual(detail.graph,f.posted[0].extra_data.extra_pnginfo.workflow);assert.equal(detail.files.length,0);
  const writableCopy=(await f.job(id)).data;
  writableCopy.settings.intent='Editing a response is not editing the recorded recipe';writableCopy.prompt['4'].inputs.source=['3',1];
  assert.deepEqual((await f.job(id)).data.settings,snapshot);assert.deepEqual((await f.job(id)).data.prompt['4'].inputs.source,['3',0]);
  assert.equal((await f.call('/video/jobs')).data.items.length,0,'Text helpers do not enter the Video clip bin');
  assert.equal((await f.call('/music/jobs')).data.items.length,0);assert.equal((await f.call('/image/jobs')).data.items.length,0);
  const reads=f.requests.length;
  for (const route of ['/image/jobs/'+id,'/music/jobs/'+id,'/video/jobs/'+id,'/video/prompt-assist/jobs/not-owned']) await assert.rejects(f.call(route),error=>error.statusCode===404);
  assert.equal(f.requests.length,reads,'Cross-origin and foreign IDs are rejected before native history access');
  const other=(await f.registerOther()).data;
  const beforeOther=f.requests.length;
  await assert.rejects(f.service.handle({method:'GET',path:`/api/comfy/environments/${other.id}/video/prompt-assist/jobs/${id}`}),error=>error.statusCode===404);
  assert.equal(f.requests.length,beforeOther);
  for (const key of Object.keys(f.records)) delete f.records[key];
  await f.restart();
  const beforeRestartRead=f.requests.length,restored=(await f.job(id)).data;
  assert.equal(restored.suggestion,expected);assert.deepEqual(restored.settings,snapshot);assert.deepEqual(restored.graph,detail.graph);
  assert.equal(f.requests.slice(beforeRestartRead).some(request=>request.path.startsWith('/history')),false,'Evicted native history does not erase or refetch a finalized suggestion');
  const saved=JSON.parse(await readFile(join(f.directory,'comfy/state.json'),'utf8'));
  assert.equal(saved.jobs.find(item=>item.promptId===id).suggestion,expected);
});

test('stored helper ownership checks reject alternate node identity, output IDs and the model thinking socket',async t=>{
  const f=await fixture(t),mutations=[
    job=>{job.recipeId='other-recipe';},
    job=>{job.outputNodeId='99';},
    job=>{job.prompt['4'].class_type='OtherPreview';},
    job=>{job.prompt['4'].inputs.source=['3',1];},
    job=>{job.prompt['3'].class_type='OtherGenerator';},
  ],ids=[];
  for (const mutation of mutations) ids.push((await f.generate()).data.prompt_id);
  await f.restart(state=>{for (const [index,id] of ids.entries()) mutations[index](state.jobs.find(job=>job.promptId===id));});
  for (const id of ids) {
    f.finish(id,{'4':{text:['This text does not belong to the saved helper output contract.']},'99':{text:['An alternate output is not authorized.']}});
    const job=(await f.job(id)).data;
    assert.equal(job.status,'complete');assert.equal(job.suggestion,null);assert.match(job.error,/did not return one usable video description/);
  }
});

test('WebSocket completion keeps suggestion retrieval pending until native history publishes the designated text',async t=>{
  const f=await fixture(t),id=(await f.generate()).data.prompt_id;
  f.queued.delete(id);
  f.sockets.at(-1).emit('execution_success',{prompt_id:id,timestamp:Date.parse('2026-10-02T00:00:03Z')});
  const pending=(await f.job(id)).data;
  assert.equal(pending.status,'complete');assert.equal(pending.suggestionPending,true);
  assert.equal(Boolean(pending.outputsFinalized),false);assert.equal(pending.suggestion??null,null);
  assert.equal(pending.error,undefined,'History publication delay is not a failed suggestion');
  const repeat=(await f.job(id)).data;
  assert.equal(repeat.suggestionPending,true);assert.equal(Boolean(repeat.outputsFinalized),false);
  const expected='She slowly turns her head toward the light while the camera stays still.';
  f.records[id]=completed({'4':{text:[expected]}});
  const published=(await f.job(id)).data;
  assert.equal(published.status,'complete');assert.equal(published.outputsFinalized,true);
  assert.equal(published.suggestionPending,false);assert.equal(published.suggestion,expected);assert.equal(published.error,undefined);
  const finalized=(await f.job(id)).data;
  assert.equal(finalized.suggestionPending,false);assert.equal(finalized.suggestion,expected);
});

test('missing, malformed or oversized designated text remains a completed native run with an actionable suggestion error',async t=>{
  const f=await fixture(t);
  for (const output of [undefined,{text:'Not an array'},{text:[]},{text:['first','second']},{text:[37]},{text:[' \n ']},{text:['bad\0text']},{text:['x'.repeat(16001)]}]) {
    const result=await f.generate(),id=result.data.prompt_id;
    f.finish(id,{'3':{text:['Do not use the model thinking instead.']},'8':{text:['Do not fall back to another preview.']},...(output===undefined?{}:{'4':output})});
    const job=(await f.job(id)).data;
    assert.equal(job.status,'complete','A missing suggestion does not rewrite the native execution outcome');
    assert.equal(job.suggestion,null);assert.match(job.error,/did not return one usable video description/);assert.equal(job.files.length,0);
  }
  const before=f.requests.length;
  await assert.rejects(f.call('/video/prompt-assist/jobs/%2E%2E'),error=>error.statusCode===400);
  assert.equal(f.requests.length,before);
});

test('helper cancellation leaves terminal jobs alone and cancels only the exact owned active prompt ID',async t=>{
  const f=await fixture(t),done=(await f.generate()).data.prompt_id;
  f.finish(done,{'4':{text:['An already finished description.']}});await f.job(done);
  let before=f.requests.length;
  const terminal=(await f.call(`/video/prompt-assist/jobs/${done}/cancel`,{})).data;
  assert.equal(terminal.requested,false);assert.equal(terminal.status,'complete');assert.equal(f.requests.length,before,'Canceling a finalized helper does not contact native ComfyUI');
  const failed=(await f.generate()).data.prompt_id;
  f.queued.delete(failed);f.records[failed]={status:{completed:false,status_str:'error',messages:[['execution_error',{exception_message:'Fixture inference failed.'}]]},outputs:{}};
  assert.equal((await f.job(failed)).data.status,'failed');before=f.requests.length;
  const failedCancel=(await f.call(`/video/prompt-assist/jobs/${failed}/cancel`,{})).data;
  assert.equal(failedCancel.requested,false);assert.equal(failedCancel.status,'failed');assert.equal(f.requests.length,before);
  for (const mode of ['queued','running']) {
    const id=(await f.generate()).data.prompt_id;
    if (mode==='running') { f.queued.delete(id);f.running.add(id); }
    before=f.requests.length;
    const result=(await f.call(`/video/prompt-assist/jobs/${id}/cancel`,{})).data;
    assert.equal(result.requested,true);assert.equal(result.job.status,'canceled');
    const mutations=f.requests.slice(before).filter(request=>request.method==='POST');
    assert.deepEqual(mutations,[{path:`/api/jobs/${id}/cancel`,method:'POST',body:{}}]);
    assert.equal(f.queued.has('foreign-pending'),true);assert.equal(f.running.has('foreign-running'),true);
    before=f.requests.length;
    assert.equal((await f.call(`/video/prompt-assist/jobs/${id}/cancel`,{})).data.requested,false);assert.equal(f.requests.length,before);
  }
  before=f.requests.length;
  await assert.rejects(f.call('/video/prompt-assist/jobs/foreign-running/cancel',{}),error=>error.statusCode===404);
  assert.equal(f.requests.length,before);
  assert.equal(f.requests.some(request=>request.path==='/interrupt'),false);
  assert.equal(f.requests.some(request=>request.path==='/queue'&&request.method==='POST'),false);
});
