import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {createApp} from '../server.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
async function until(read,predicate){for(let i=0;i<1500;i++){const value=await read();if(predicate(value))return value;await delay(20);}assert.fail('Automatic source sync did not reach the expected state.');}
async function fixture(t,{hashEnrichmentOptions}={}){
  const root=await mkdtemp(join(tmpdir(),'awiw-source-http-')),dataDir=join(root,'database');
  const calls=[],bytes=Buffer.from('AWIW synthetic exact-match model'),sha=createHash('sha256').update(bytes).digest('hex').toUpperCase();
  let app,url,release;const gate=new Promise(done=>{release=done;});
  const version={id:11,modelId:10,name:'Verified version',baseModel:'SDXL 1.0',files:[{id:12,name:'Exact.ckpt',hashes:{SHA256:sha}}],images:[{url:'https://image.civitai.com/fixture/preview.png',type:'image'}]};
  const fetchImpl=async remote=>{
    calls.push(String(remote));
    if(String(remote).includes('/by-hash/')){await gate;return String(remote).toUpperCase().endsWith(sha)?Response.json(version):new Response('{}',{status:404});}
    if(String(remote).endsWith('/models/10'))return Response.json({id:10,name:'Verified catalog model',creator:{username:'Fixture creator'},modelVersions:[version]});
    if(String(remote).startsWith('https://image.civitai.com/'))return new Response(png,{headers:{'content-type':'image/png'}});
    return new Response('{}',{status:404});
  };
  async function start(){app=await createApp({dataDir,civitaiOptions:{fetchImpl},hashEnrichmentOptions});await listenForFetch(app.server);url='http://127.0.0.1:'+app.server.address().port;}
  await start();
  t.after(async()=>{release();await app.close();const target=resolve(root);assert.ok(target.startsWith(resolve(tmpdir())+sep)&&target.includes('awiw-source-http-'));await rm(target,{recursive:true,force:true});});
  return {root,bytes,calls,release,get app(){return app;},async restart(){await app.close();await start();},async request(route,body){const response=await fetch(url+route,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json()};}};
}

test('HTTP registration keeps local browsing responsive while automatic Civitai sync covers every registered folder and page',async t=>{
  const f=await fixture(t),first=join(f.root,'Models'),second=join(f.root,'More models');
  await mkdir(first);await mkdir(second);await writeFile(join(first,'Exact.ckpt'),f.bytes);
  for(let i=0;i<64;i++)await writeFile(join(i<62?first:second,`Fixture-${i}.ckpt`),'synthetic model '+i);
  const registered=await f.request('/api/model-sources/batch',{paths:[first,second],autoSync:true});
  assert.equal(registered.status,200);assert.equal(registered.data.registered,2);
  const sources=await until(async()=>(await f.request('/api/model-sources')).data.items,items=>items.length===2&&items.every(source=>source.status==='ready'));
  assert.ok(sources.every(source=>source.civitaiAutoSync));
  await until(()=>f.calls,calls=>calls.some(url=>url.includes('/by-hash/')));
  const local=(await f.request('/api/models')).data;assert.equal(local.total,65);assert.equal(local.items.length,60);
  assert.equal((await f.request('/api/health')).status,200);
  const progress=(await f.request('/api/assets/progress')).data.items;
  assert.ok(progress.some(job=>job.status==='complete'&&['running','queued','waiting'].includes(job.civitaiSync?.status)));
  f.release();
  const complete=await until(async()=>(await f.request('/api/model-sources')).data.items,items=>items.every(source=>source.civitaiSync?.status==='complete'));
  assert.equal(complete.reduce((n,source)=>n+source.civitaiSync.completed,0),65);
  assert.equal(f.calls.filter(url=>url.includes('/by-hash/')).length,65);
  const exact=(await f.request('/api/models?q=Exact')).data.items[0];
  assert.equal(exact.civitai.status,'matched');assert.equal(exact.displayName,'Verified catalog model');assert.ok(exact.remotePreview);
  assert.ok(f.calls.some(url=>url.startsWith('https://image.civitai.com/')));
  assert.deepEqual(await readFile(join(first,'Exact.ckpt')),f.bytes);
  const before=f.calls.length;
  for(const source of sources)assert.equal((await f.request('/api/model-sources/'+source.id+'/scan',{})).status,202);
  await until(async()=>(await f.request('/api/model-sources')).data.items,items=>items.every(source=>source.status==='ready'&&source.civitaiSync?.status==='complete'));
  await f.restart();await delay(1200);
  assert.equal(f.calls.length,before,'Unchanged rescans and restarts must reuse provider results and media');
  assert.equal((await f.request('/api/models?q=Exact')).data.items[0].civitai.status,'matched');
});

test('HTTP registration validates opt-in; existing local folders can enable all without registration again',async t=>{
  const f=await fixture(t),folder=join(f.root,'Existing local folder');await mkdir(folder);await writeFile(join(folder,'Exact.ckpt'),f.bytes);
  assert.equal((await f.request('/api/model-sources/batch',{paths:[folder],autoSync:'true'})).status,400);
  assert.equal((await f.request('/api/model-sources')).data.items.length,0);
  const registered=await f.request('/api/model-sources/batch',{paths:[folder]});const id=registered.data.items[0].source.id;
  await until(async()=>(await f.request('/api/model-sources')).data.items,items=>items[0]?.status==='ready');
  await delay(100);assert.equal(f.calls.length,0);assert.equal((await f.request('/api/model-sources')).data.items[0].civitaiAutoSync,false);
  f.release();assert.ok([200,202].includes((await f.request('/api/civitai/source-sync',{sourceIds:[id],action:'enable'})).status));
  await until(async()=>(await f.request('/api/model-sources')).data.items,items=>items[0]?.civitaiSync?.status==='complete');
  assert.equal((await f.request('/api/model-sources')).data.items[0].id,id);
  assert.equal((await f.request('/api/models')).data.items[0].civitai.status,'matched');
});

test('targeted source refresh is confined to its registered folder and preserves unrelated records',async t=>{
  const f=await fixture(t),folder=join(f.root,'Targeted refresh');await mkdir(folder);
  const first=join(folder,'First.ckpt'),second=join(folder,'Second.ckpt');
  await writeFile(first,'first model');await writeFile(second,'second model');
  const registered=await f.request('/api/model-sources/batch',{paths:[folder]});
  const id=registered.data.items[0].source.id,route='/api/model-sources/'+id+'/scan';
  await until(()=>f.app.library.listSources(),items=>items[0]?.status==='ready'&&!f.app.library.isSourceBusy(id));
  const before=f.app.library.listModels().items;
  for(const body of [{paths:[]},{paths:'invalid'},{paths:[null]},{paths:['x'],extra:true},{paths:Array(2049).fill('')},{paths:[join(f.root,'Outside.ckpt')]}])assert.equal((await f.request(route,body)).status,400);
  assert.equal((await f.request(route,{paths:[first]})).status,202);
  await until(()=>f.app.library.listSources(),items=>items[0]?.status==='ready'&&!f.app.library.isSourceBusy(id));
  const after=f.app.library.listModels().items;
  assert.deepEqual(after.map(item=>[item.id,item.path,item.availability]),before.map(item=>[item.id,item.path,item.availability]));
  assert.equal(f.calls.length,0,'A local evidence refresh must not enable provider synchronization');
});

test('Civitai uses SHA256 first; auxiliary hashes wait for all foreground sync and complete offline without invalidating the match',async t=>{
  const f=await fixture(t,{hashEnrichmentOptions:{idleMs:50,pollMs:20}}),folder=join(f.root,'SHA first');
  await mkdir(folder);await writeFile(join(folder,'Exact.ckpt'),f.bytes);
  assert.equal((await f.request('/api/model-sources/batch',{paths:[folder],autoSync:true})).status,200);
  const initial=await until(()=>f.app.library.listModels().items.find(item=>item.hashStatus==='ready'),Boolean);
  assert.equal(initial.hashProfileVersion,1);assert.equal(initial.hash,createHash('sha256').update(f.bytes).digest('hex'));
  assert.ok(initial.hashes.some(item=>item.algorithm==='SHA256'));
  assert.ok(!initial.hashes.some(item=>item.algorithm==='BLAKE3'&&item.digest));
  await delay(1200);
  assert.equal(f.app.library.getModel(initial.id).hashProfileVersion,1,'An outstanding provider request must keep auxiliary work idle');
  assert.equal((await f.request('/api/models/hash-enrichment')).status,200);
  f.release();
  const matched=await until(async()=>(await f.request('/api/models/'+initial.id)).data,item=>item.civitai?.status==='matched');
  const full=await until(async()=>(await f.request('/api/models/'+initial.id)).data,item=>item.hashProfileVersion===2);
  assert.equal(full.hashStatus,'ready');assert.equal(full.hashEnrichment.status,'complete');
  assert.equal(full.hash,initial.hash);assert.equal(full.civitai.status,'matched');assert.equal(full.civitai.checkedAt,matched.civitai.checkedAt);
  assert.equal(full.hashes.length,8);assert.ok(full.hashes.find(item=>item.algorithm==='BLAKE3').digest);
  const requests=f.calls.length;await f.restart();await delay(1300);
  const restored=(await f.request('/api/models/'+initial.id)).data;
  assert.equal(restored.hashProfileVersion,2);assert.equal(restored.civitai.status,'matched');assert.equal(f.calls.length,requests);
  assert.deepEqual(await readFile(join(folder,'Exact.ckpt')),f.bytes);
});

test('Gallery registration and reviewed file actions preempt supplementary hashing while keeping verified SHA256 usable',async t=>{
  const f=await fixture(t,{hashEnrichmentOptions:{idleMs:60000}}),folder=join(f.root,'Large local model'),pictures=join(f.root,'Pictures');
  await mkdir(folder);await mkdir(pictures);await writeFile(join(pictures,'One.png'),png);
  const original=Buffer.alloc(16*1024*1024,71);await writeFile(join(folder,'Local.ckpt'),original);
  await f.request('/api/model-sources/batch',{paths:[folder],autoSync:false});
  await until(()=>f.app.library.listSources(),items=>items[0]?.status==='ready'&&!f.app.library.isSourceBusy(items[0].id));
  const id=f.app.library.listModels().items[0].id;
  await f.app.library.hashModel(id,{profile:'sha256'});const shaOnly=await f.app.library.waitForHash(id);
  async function begin(){
    await until(()=>f.app.library.canStartBackgroundHash(),Boolean);
    let started;const firstChunk=new Promise(done=>{started=done;});
    await f.app.library.hashModel(id,{priority:'background',onProgress:progress=>{if(progress.completed>0)started();}});
    await firstChunk;
    assert.equal(f.app.library.getModel(id).hashStatus,'ready');assert.equal(f.app.library.getModel(id).hashEnrichment.status,'running');
  }
  await begin();
  assert.equal((await f.request('/api/gallery/sources',{path:pictures})).status,201);
  const afterGallery=await f.app.library.waitForHash(id);
  assert.equal(afterGallery.hashProfileVersion,1);assert.equal(afterGallery.hash,shaOnly.hash);assert.equal(afterGallery.availability,'available');
  await begin();
  const reviewed=await f.request('/api/model-actions/review',{action:'rename',modelId:id,newName:'Reviewed name'});
  assert.equal(reviewed.status,200);
  const afterReview=await f.app.library.waitForHash(id);
  assert.equal(afterReview.hashProfileVersion,1);assert.equal(afterReview.hash,shaOnly.hash);assert.equal(afterReview.hashStatus,'ready');
  assert.deepEqual(await readFile(join(folder,'Local.ckpt')),original);
  assert.equal(f.calls.length,0);
});
