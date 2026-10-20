import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,readFile,readdir,writeFile,rename,symlink} from 'node:fs/promises';
import path from 'node:path';
import {createHubFixture,tinyHubCatalog} from './fixtures/model-hub.mjs';

test('catalog inspection is local, reports filename presence separately from verified files and never contacts providers',async t=>{
  const f=await createHubFixture(t);let result=await f.call();assert.equal(result.bundles[0].components[0].variants[0].status,'missing');assert.equal(f.calls.length,0);
  await mkdir(path.join(f.root,'models/diffusion_models'));await writeFile(path.join(f.root,'models/diffusion_models/fixture.safetensors'),f.payloads.get('diffusion_models/fixture.safetensors'));
  result=await f.call();assert.equal(result.bundles[0].components[0].variants[0].status,'present');assert.equal(result.bundles[0].components[0].variants[0].remoteStatus,'unchecked');assert.equal(f.calls.length,0);
});
test('review pins official SHA and commit, does not create model folders, and download publishes exact bytes then indexes and records activity',async t=>{
  const f=await createHubFixture(t),review=await f.call('/review',f.request);assert.equal(review.files.length,2);assert.equal(review.files[0].status,'download');assert.ok(review.files.every(file=>/^[a-f0-9]{40}$/.test(file.revision)&&/^[a-f0-9]{64}$/.test(file.sha256)));
  assert.deepEqual(await readdir(path.join(f.root,'models')),[]);assert.ok(f.calls.every(call=>call.url.includes('/api/models/')));
  const {job}=await f.call('/downloads',{reviewId:review.reviewId});const completed=(await f.until(jobs=>jobs[0]?.status==='complete'))[0];assert.equal(completed.id,job.id);assert.equal(completed.completedBytes,completed.totalBytes);assert.equal(f.published.length,2);assert.ok(f.events.some(e=>e.kind==='comfy-model-download'&&e.data.status==='complete'));
  for(const file of completed.files){assert.deepEqual(await readFile(file.destination),f.payloads.get(file.path));assert.ok(!(await readdir(path.dirname(file.destination))).some(name=>name.endsWith('.part')));}
  assert.ok(f.calls.filter(c=>!c.url.includes('/api/models/')).every(c=>c.url.includes('/resolve/'+'1'.repeat(40)+'/')));
});
test('exact existing models in nested configured folders are hash-verified and skipped without duplicate transfers',async t=>{
  const f=await createHubFixture(t),folder=path.join(f.root,'models/diffusion_models/Family');await mkdir(folder,{recursive:true});await writeFile(path.join(folder,'fixture.safetensors'),f.payloads.get('diffusion_models/fixture.safetensors'));
  const review=await f.call('/review',f.request);assert.equal(review.files[0].status,'existing');assert.equal(review.files[0].destination,path.join(folder,'fixture.safetensors'));
  await f.call('/downloads',{reviewId:review.reviewId});await f.until(jobs=>jobs[0]?.status==='complete');assert.equal(f.calls.filter(c=>!c.url.includes('/api/models/')).length,1);
});
test('a different existing file, even with the same length, is preserved and blocks review',async t=>{
  const f=await createHubFixture(t),folder=path.join(f.root,'models/diffusion_models');await mkdir(folder);const original=Buffer.alloc(f.payloads.get('diffusion_models/fixture.safetensors').length,77);await writeFile(path.join(folder,'fixture.safetensors'),original);
  await assert.rejects(f.call('/review',f.request),{code:'destination-conflict'});assert.deepEqual(await readFile(path.join(folder,'fixture.safetensors')),original);
});

test('review accepts one explicitly selected required encoder without adding the other required weights',async t=>{
 const f=await createHubFixture(t),review=await f.call('/review',{...f.request,files:f.request.files.filter(file=>file.componentId==='encoder')});
 assert.deepEqual(review.files.map(file=>file.componentId),['encoder']);assert.equal(review.downloadSize,f.payloads.get('text_encoders/fixture-encoder.safetensors').length);
 assert.deepEqual(await readdir(path.join(f.root,'models')),[]);assert.deepEqual((await f.call('/jobs')).jobs,[]);
});
test('a changed launch configuration invalidates review without creating a job or destination',async t=>{
  const f=await createHubFixture(t),review=await f.call('/review',f.request);f.context.launchConfig.modelsDirectory=path.join(f.root,'alternative-models');await assert.rejects(f.call('/downloads',{reviewId:review.reviewId}),{code:'review-stale'});assert.deepEqual((await f.call('/jobs')).jobs,[]);
});
test('double submission consumes a reviewed download once; independent reviews cannot concurrently target its files',async t=>{
  const f=await createHubFixture(t),a=await f.call('/review',f.request),b=await f.call('/review',f.request);const same=await Promise.allSettled([f.call('/downloads',{reviewId:a.reviewId}),f.call('/downloads',{reviewId:a.reviewId})]);assert.equal(same.filter(r=>r.status==='fulfilled').length,1);
  await assert.rejects(f.call('/downloads',{reviewId:b.reviewId}),error=>error.code==='download-busy'||error.code==='destination-conflict');await f.until(jobs=>jobs[0]?.status==='complete');assert.equal((await f.call('/jobs')).jobs.length,1);
});
test('gated source metadata provides official page action and never starts a transfer',async t=>{
  const f=await createHubFixture(t,{fetchOptions:{gated:'auto'}});await assert.rejects(f.call('/review',f.request),error=>error.code==='hf-gated'&&error.sourceUrl.startsWith('https://huggingface.co/'));
  const shown=(await f.call()).bundles[0].components[0].variants[0];assert.equal(shown.remoteStatus,'gated');assert.ok(f.calls.every(c=>c.url.includes('/api/models/')));assert.deepEqual((await f.call('/jobs')).jobs,[]);
});
test('a gated source already owned locally can be verified and skipped without an unauthorized transfer',async t=>{
  const f=await createHubFixture(t,{fetchOptions:{gated:'auto'}});const folder=path.join(f.root,'models/diffusion_models');await mkdir(folder);await writeFile(path.join(folder,'fixture.safetensors'),f.payloads.get('diffusion_models/fixture.safetensors'));
  const review=await f.call('/review',{...f.request,files:f.request.files.slice(0,1)});assert.equal(review.files[0].status,'existing');await f.call('/downloads',{reviewId:review.reviewId});await f.until(jobs=>jobs[0]?.status==='complete');assert.ok(f.calls.every(c=>c.url.includes('/api/models/')));
});
test('wrong bytes with correct size fail integrity, leave no public model or partial, and retry can cleanly succeed',async t=>{
  const f=await createHubFixture(t,{fetchOptions:{download:(url,options,payloads)=>{const source=[...payloads.values()][0];return new Response(Buffer.alloc(source.length,1),{headers:{'Content-Length':String(source.length)}});}}});
  const review=await f.call('/review',f.request),{job}=await f.call('/downloads',{reviewId:review.reviewId});const failed=(await f.until(jobs=>jobs[0]?.status==='failed'))[0];assert.match(failed.error,/SHA256/);assert.deepEqual(await readdir(path.join(f.root,'models/diffusion_models')),[]);
  f.fetchOptions.download=null;await f.call('/jobs/'+job.id+'/retry',{});await f.until(jobs=>jobs[0]?.status==='complete');assert.equal((await f.call('/jobs')).jobs.length,2);
});
test('cancel closes a stalled response, cleans the exact partial, and requires fresh review when paths changed before retry',async t=>{
  let streamController;const f=await createHubFixture(t,{fetchOptions:{download:()=>new Response(new ReadableStream({start(c){streamController=c;c.enqueue(new Uint8Array([1,2]));},cancel(){streamController=null;}}))}});
  const review=await f.call('/review',f.request),{job}=await f.call('/downloads',{reviewId:review.reviewId});await f.until(jobs=>jobs[0]?.completedBytes===2);await f.call('/jobs/'+job.id+'/cancel',{});await f.until(jobs=>jobs[0]?.status==='canceled');assert.equal(streamController,null);assert.deepEqual(await readdir(path.join(f.root,'models/diffusion_models')),[]);
  f.context.launchConfig.modelsDirectory=path.join(f.root,'changed');await assert.rejects(f.call('/jobs/'+job.id+'/retry',{}),{code:'review-stale'});
});
test('a new destination file appearing after review is not overwritten',async t=>{
  const f=await createHubFixture(t),review=await f.call('/review',f.request),folder=path.join(f.root,'models/diffusion_models');await mkdir(folder);await writeFile(path.join(folder,'fixture.safetensors'),'another owner');await f.call('/downloads',{reviewId:review.reviewId});await f.until(jobs=>jobs[0]?.status==='failed');assert.equal(await readFile(path.join(folder,'fixture.safetensors'),'utf8'),'another owner');
});
test('destination ancestor replacement and junction paths never redirect a reviewed write',async t=>{
  const f=await createHubFixture(t),review=await f.call('/review',f.request),models=path.join(f.root,'models'),other=path.join(f.base,'unrelated');await mkdir(other);await rename(models,models+'-original');await symlink(other,models,process.platform==='win32'?'junction':'dir');await assert.rejects(f.call('/downloads',{reviewId:review.reviewId}),/real directories|changed|symbolic/);assert.deepEqual(await readdir(other),[]);
});
test('server shutdown interrupts a running job and restart never resumes unverified bytes automatically',async t=>{
  const f=await createHubFixture(t,{fetchOptions:{download:()=>new Response(new ReadableStream({start(c){c.enqueue(new Uint8Array([1,2,3]));}}))}});const review=await f.call('/review',f.request);await f.call('/downloads',{reviewId:review.reviewId});await f.until(jobs=>jobs[0]?.completedBytes===3);await f.reopen();const jobs=(await f.call('/jobs')).jobs;assert.equal(jobs[0].status,'interrupted');assert.equal(jobs[0].retryMode,'restart-incomplete-files');assert.deepEqual(await readdir(path.join(f.root,'models/diffusion_models')),[]);
});

test('complete snapshots publish into exact nested directories and never mistake misplaced or renamed parts for installed files',async t=>{
 const catalog=tinyHubCatalog().catalog;
 for(const [index,component]of catalog.bundles[0].components.entries()){component.role='tts';component.directory=index?'Snapshot/speech_tokenizer':'Snapshot';component.variants[0].filename='model.safetensors';}
 const f=await createHubFixture(t,{serviceOptions:{catalog}}),tts=path.join(f.root,'models/tts');
 await mkdir(tts,{recursive:true});await writeFile(path.join(tts,'model.safetensors'),f.payloads.values().next().value);
 const before=await f.call();assert.notEqual(before.bundles[0].components[0].variants[0].status,'verified');
 const review=await f.call('/review',f.request);
 assert.deepEqual(review.files.map(file=>file.destination),[path.join(tts,'Snapshot/model.safetensors'),path.join(tts,'Snapshot/speech_tokenizer/model.safetensors')]);
 await f.call('/downloads',{reviewId:review.reviewId});await f.until(jobs=>jobs[0]?.status==='complete');
 for(const [index,payload]of [...f.payloads.values()].entries())assert.deepEqual(await readFile(review.files[index].destination),payload);
 const repeated=await f.call('/review',f.request);assert.ok(repeated.files.every(file=>file.status==='existing'));assert.equal(repeated.downloadSize,0);
 assert.deepEqual(await readFile(path.join(tts,'model.safetensors')),f.payloads.values().next().value,'The unrelated file is not moved or overwritten.');
});

test('snapshot layout rejects traversal before creating a reviewed target directory',async t=>{
 const catalog=tinyHubCatalog().catalog;catalog.bundles[0].components[0].directory='../outside';
 const f=await createHubFixture(t,{serviceOptions:{catalog}});
 await assert.rejects(f.call('/review',f.request),/catalog model directory/);
 assert.deepEqual(await readdir(path.join(f.root,'models')),[]);
});
