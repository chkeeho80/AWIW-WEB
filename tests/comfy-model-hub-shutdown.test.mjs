import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile,readdir} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {createHubFixture} from './fixtures/model-hub.mjs';
import {inventoryHubFiles,resolveHubModelPaths} from '../backend/comfy-model-hub-paths.mjs';
import {createHubInventory} from '../backend/comfy-model-hub-inventory.mjs';

const request=(service,suffix='',{signal,body}={})=>service.handle({method:body?'POST':'GET',path:'/api/comfy/model-hub'+suffix,query:{environmentId:'fixture'},body,signal});
const aborted=signal=>new Promise(resolve=>{if(signal.aborted)resolve();else signal.addEventListener('abort',resolve,{once:true});});

test('folder inventory propagates cancellation at recursive checkpoints instead of reporting it as a missing-file warning',async t=>{
  const f=await createHubFixture(t),folder=path.join(f.root,'models/diffusion_models');
  for(let n=0;n<12;n++){const child=path.join(folder,'nested-'+n);await mkdir(child,{recursive:true});await writeFile(path.join(child,'fixture.safetensors'),'weights');}
  const controller=new AbortController(),reason=new Error('Inventory caller disconnected');let checks=0;
  Object.defineProperty(controller.signal,'throwIfAborted',{value(){if(++checks===15)controller.abort(reason);AbortSignal.prototype.throwIfAborted.call(this);}});
  await assert.rejects(inventoryHubFiles([{id:'fixture',path:folder}],['fixture.safetensors'],{signal:controller.signal}),error=>error===reason);
  assert.equal(controller.signal.aborted,true);assert.ok(checks<30,'The canceled walk must stop before inspecting all twelve nested files.');
  const next=await inventoryHubFiles([{id:'fixture',path:folder}],['fixture.safetensors']);assert.equal(next.files.length,12);assert.deepEqual(next.issues,[]);
});

test('candidate inspection propagates cancellation without changing cached identity or accumulating warnings',async t=>{
  const f=await createHubFixture(t),folder=path.join(f.root,'models/diffusion_models'),file=path.join(folder,'fixture.safetensors');await mkdir(folder);await writeFile(file,'weights');
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());const inventory=createHubInventory({db}),ctx={environment:{id:'fixture'},folders:{diffusion_models:[{path:folder}]}},spec={filename:'fixture.safetensors',sizeBytes:7,sha256:'a'.repeat(64)},index={roles:new Map([['diffusion_models',{files:[{path:file,sizeBytes:7}],issues:[]}]]),extra:{files:[],issues:[]},library:[],issues:[]};
  const controller=new AbortController(),reason=new Error('Candidate check stopped');let checks=0;
  Object.defineProperty(controller.signal,'throwIfAborted',{value(){if(++checks===4)controller.abort(reason);AbortSignal.prototype.throwIfAborted.call(this);}});
  await assert.rejects(inventory.candidates(ctx,{role:'diffusion_models'},spec,index,controller.signal),error=>error===reason);assert.deepEqual(index.issues,[]);assert.equal(db.prepare('SELECT COUNT(*) AS count FROM local_files').get().count,0);
});

test('catalog request cancellation reaches local inventory and leaves the service available to other callers',async t=>{
  const entered=Promise.withResolvers();let observed;
  const f=await createHubFixture(t,{serviceOptions:{getLocalModels:async({signal})=>{if(observed)return[];observed=signal;entered.resolve();await aborted(signal);signal.throwIfAborted();}}}),controller=new AbortController(),reason=new Error('Client closed its response');
  const task=request(f.service(),'/catalog',{signal:controller.signal}),rejected=assert.rejects(task,error=>error===reason);await entered.promise;controller.abort(reason);await rejected;assert.equal(observed.aborted,true);
  const {data}=await request(f.service(),'/catalog');assert.equal(data.bundles[0].id,'fixture');assert.deepEqual(data.inventory.warnings,[]);assert.equal(f.calls.length,0);
});

test('single-bundle catalog inspection passes the caller signal through path resolution',async t=>{
  const entered=Promise.withResolvers();let observed;
  const f=await createHubFixture(t,{serviceOptions:{resolvePaths:async(data,{signal})=>{observed=signal;entered.resolve();await aborted(signal);signal.throwIfAborted();return resolveHubModelPaths(data,{signal});}}}),controller=new AbortController(),reason=new Error('Single bundle caller disconnected');
  const task=request(f.service(),'/bundles/fixture',{signal:controller.signal}),rejected=assert.rejects(task,error=>error===reason);await entered.promise;controller.abort(reason);await rejected;assert.equal(observed.aborted,true);
});

test('stop only cancels work; close waits for request cleanup before closing SQLite and is idempotent',async t=>{
  const entered=Promise.withResolvers(),cleanup=Promise.withResolvers();let observed;
  const f=await createHubFixture(t,{serviceOptions:{getLocalModels:async({signal})=>{observed=signal;entered.resolve();await aborted(signal);await cleanup.promise;signal.throwIfAborted();}}}),service=f.service(),task=request(service,'/catalog'),rejected=assert.rejects(task,{name:'AbortError'});await entered.promise;
  service.stop();service.stop();assert.equal(observed.aborted,true);assert.deepEqual(service.activityJobs(),[]);
  let finished=false;const closed=service.close().then(()=>{finished=true;});await nextTurn();assert.equal(finished,false);assert.deepEqual(service.activityJobs(),[]);
  cleanup.resolve();await rejected;await closed;await service.close();await assert.rejects(request(service,'/catalog'),error=>error.statusCode===503);
});

test('canceling a hash check preserves completed identity proof and never marks unfinished files verified after reopen',async t=>{
  const controller=new AbortController(),reason=new Error('Stop after one completed hash');let shared=0;
  const f=await createHubFixture(t,{serviceOptions:{onVerified:async()=>{if(++shared===1)controller.abort(reason);}}});
  for(const [file,data]of f.payloads){await mkdir(path.dirname(path.join(f.root,'models',file)),{recursive:true});await writeFile(path.join(f.root,'models',file),data);}
  await assert.rejects(request(f.service(),'/inventory/check',{body:f.request,signal:controller.signal}),error=>error===reason);await f.reopen();
  const {data}=await request(f.service(),'/catalog'),variants=data.bundles[0].components.map(component=>component.variants[0]);assert.equal(variants[0].status,'verified');assert.equal(variants[1].status,'present');assert.equal(f.calls.length,0);assert.deepEqual(data.inventory.warnings,[]);
});

test('caller disconnection after job enqueue does not cancel its independent download',async t=>{
  let release,started;const ready=Promise.withResolvers();
  const f=await createHubFixture(t,{fetchOptions:{download:(_url,_options,payloads)=>new Response(new ReadableStream({start(stream){started=true;release=()=>{stream.enqueue(new Uint8Array([...payloads.values()][0]));stream.close();};ready.resolve();}}))}}),controller=new AbortController();
  const reviewed=await f.call('/review',{...f.request,files:f.request.files.slice(0,1)}),{data}=await request(f.service(),'/downloads',{body:{reviewId:reviewed.reviewId},signal:controller.signal});await ready.promise;assert.equal(started,true);controller.abort(new Error('Request ended after enqueue'));release();
  const [job]=await f.until(jobs=>jobs[0]?.status==='complete');assert.equal(job.id,data.job.id);assert.deepEqual(await readFile(job.files[0].destination),[...f.payloads.values()][0]);
});

test('stop interrupts only an incomplete download while preserving an already published file and recovery state',async t=>{
  let canceled=0;
  const f=await createHubFixture(t,{fetchOptions:{download:(url,_options,payloads)=>String(url).includes('fixture-encoder')?new Response(new ReadableStream({start(stream){stream.enqueue(new Uint8Array([1,2]));},cancel(){canceled++;}})):new Response([...payloads.values()][0])}});
  const reviewed=await f.call('/review',f.request);await f.call('/downloads',{reviewId:reviewed.reviewId});await f.until(jobs=>jobs[0]?.files[0]?.status==='complete'&&jobs[0]?.files[1]?.completedBytes===2);
  f.service().stop();await f.reopen();const [job]=(await f.call('/jobs')).jobs;assert.equal(job.status,'interrupted');assert.equal(job.files[0].status,'complete');assert.equal(job.files[1].status,'interrupted');assert.equal(canceled,1);assert.deepEqual(await readFile(job.files[0].destination),[...f.payloads.values()][0]);assert.deepEqual(await readdir(path.join(f.root,'models/text_encoders')),[]);
});
