import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createHubFixture} from './fixtures/model-hub.mjs';
import {createComfyModelHubHttpHandler} from '../backend/comfy-model-hub-http.mjs';

test('native catalog and bundle operations return the same local status as HTTP without provider calls',async t=>{
  const f=await createHubFixture(t),operations=f.service().operations;
  assert.ok(Object.isFrozen(operations));
  const catalog=await operations.getCatalog({environmentId:'fixture'});
  assert.deepEqual(catalog,await f.call('/catalog'));
  assert.equal(catalog.bundles[0].availabilityStatus,'missing');
  assert.deepEqual(await operations.getBundle({environmentId:'fixture',bundleId:'fixture'}),catalog.bundles[0]);
  assert.deepEqual((await f.call('/bundles/fixture')).bundle,catalog.bundles[0]);
  assert.deepEqual(operations.listJobs(),[]);
  assert.equal(f.calls.length,0);
});

test('native inventory, review and download share verified files and jobs with HTTP callers',async t=>{
  const f=await createHubFixture(t),operations=f.service().operations;
  const folder=path.join(f.root,'models/diffusion_models');
  await mkdir(folder);await writeFile(path.join(folder,'fixture.safetensors'),f.payloads.get('diffusion_models/fixture.safetensors'));
  const checked=await operations.checkInventory(f.request);
  assert.equal(checked.bundle.components[0].availabilityStatus,'verified');
  const review=await operations.reviewDownload(f.request);
  assert.equal(review.files[0].status,'existing');
  assert.equal(review.files[1].status,'download');
  const job=await operations.startDownload({reviewId:review.reviewId});
  const completed=(await f.until(jobs=>jobs[0]?.status==='complete'))[0];
  assert.equal(completed.id,job.id);
  assert.deepEqual(operations.listJobs({environmentId:'fixture'}),(await f.call('/jobs')).jobs);
  assert.deepEqual(operations.listJobs({environmentId:'other'}),[]);
  for(const file of completed.files)assert.deepEqual(await readFile(file.destination),f.payloads.get(file.path));
  assert.equal((await operations.getBundle({environmentId:'fixture',bundleId:'fixture'})).availabilityStatus,'verified');
  await assert.rejects(operations.startDownload({reviewId:review.reviewId}),{code:'review-required'});
});

test('native retry requires unchanged reviewed paths, and cancel validates job identity',async t=>{
  const f=await createHubFixture(t,{fetchOptions:{download:()=>new Response(Buffer.from('wrong'))}}),operations=f.service().operations;
  const review=await operations.reviewDownload(f.request),job=await operations.startDownload({reviewId:review.reviewId});
  await f.until(jobs=>jobs[0]?.status==='failed');
  assert.equal((await operations.cancelDownload(job.id)).status,'failed');
  await assert.rejects(operations.cancelDownload({id:job.id}),{statusCode:400});
  f.context.launchConfig.modelsDirectory=path.join(f.root,'changed');
  await assert.rejects(operations.retryDownload(job.id),{code:'review-stale'});
  assert.equal(operations.listJobs().length,1);
  f.context.launchConfig={};f.fetchOptions.download=null;
  const retried=await operations.retryDownload(job.id);
  await f.until(jobs=>jobs[0]?.status==='complete');
  assert.notEqual(retried.id,job.id);
  assert.equal(operations.listJobs().length,2);
});

test('native calls honor cancellation and stop closes admission through both native and HTTP boundaries',async t=>{
  const f=await createHubFixture(t),operations=f.service().operations,controller=new AbortController();
  controller.abort();
  await assert.rejects(operations.getCatalog({environmentId:'fixture',signal:controller.signal}),{name:'AbortError'});
  await assert.rejects(operations.reviewDownload(f.request,{signal:controller.signal}),{name:'AbortError'});
  assert.equal(f.calls.length,0);
  f.service().stop();
  await assert.rejects(operations.getBundle({environmentId:'fixture',bundleId:'fixture'}),{statusCode:503});
  assert.throws(()=>operations.listJobs(),{statusCode:503});
  await assert.rejects(f.call('/catalog'),{statusCode:503});
  assert.equal(await f.service().handle({method:'GET',path:'/api/other'}),null);
});

test('HTTP adapter keeps body validation, URL query handling, cancellation and accepted-job envelopes',async()=>{
  const controller=new AbortController(),jobId='job_'+'1'.repeat(36),calls=[];
  const operation=(name,result)=>(...args)=>{calls.push({name,args});return result;};
  const operations={getCatalog:operation('catalog',{bundles:[]}),getBundle:operation('bundle',{id:'bundle with spaces'}),listJobs:operation('jobs',[]),checkInventory:operation('check',{checkedAt:'now'}),reviewDownload:operation('review',{reviewId:'r'}),startDownload:operation('start',{id:jobId}),cancelDownload:operation('cancel',{id:jobId,status:'canceled'}),retryDownload:operation('retry',{id:jobId})};
  const handle=createComfyModelHubHttpHandler({operations});
  const request=(method,suffix,body)=>handle({method,path:'/api/comfy/model-hub'+suffix,query:new URLSearchParams({environmentId:'e'}),body,signal:controller.signal});
  assert.deepEqual(await request('GET','/catalog'),{data:{bundles:[]}});
  assert.deepEqual(await request('GET','/bundles/bundle%20with%20spaces'),{data:{bundle:{id:'bundle with spaces'}}});
  assert.equal(calls.at(-1).args[0].bundleId,'bundle with spaces');
  assert.deepEqual(await request('POST','/downloads',{reviewId:'r'}),{status:202,data:{job:{id:jobId}}});
  assert.equal(calls.at(-1).args[1].signal,controller.signal);
  assert.deepEqual(await request('POST','/jobs/'+jobId+'/cancel',{}),{data:{job:{id:jobId,status:'canceled'}}});
  assert.deepEqual(await request('POST','/jobs/'+jobId+'/retry',{}),{status:202,data:{job:{id:jobId}}});
  const count=calls.length;
  for(const body of [null,[],{extra:true}])await assert.rejects(request('POST','/jobs/'+jobId+'/cancel',body),{statusCode:400});
  assert.equal(calls.length,count);
  await assert.rejects(request('PATCH','/catalog'),{statusCode:405});
});
