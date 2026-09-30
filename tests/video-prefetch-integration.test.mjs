import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {DatabaseSync} from 'node:sqlite';
import {createCivitaiService} from '../backend/civitai.mjs';
import {normalizeVersion} from '../backend/civitai-client.mjs';

const sha='A'.repeat(64);
const mp4=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(4),Buffer.from('isomiso2'),Buffer.from([0,0,0,8]),Buffer.from('mdat')]);
const jpeg=Buffer.from([255,216,255,224,0,2,255,217]);
const media=(name,type='video')=>({type,url:`https://image.civitai.com/account/${name}/width=450/${name}.${type==='video'?'mp4':'jpeg'}`,width:450,height:675});
const revision=model=>[model.id,model.path,model.sizeBytes,model.modifiedAt,model.hash].join('|');
const version=(id,images)=>normalizeVersion({id,modelId:id+1000,name:`Version ${id}`,files:[{id:id+2000,name:'model.safetensors',hashes:{SHA256:sha}}],images});

async function until(read,predicate,message='The preview queue did not reach the expected state.'){
  for(let n=0;n<1000;n++){const value=read();if(predicate(value))return value;await pause(3);}
  assert.fail(message);
}

async function fixture(t,{specs=[{id:'model',images:[media('cover')]}],respond,idleMs=20,allowApi=false}={}){
  const dataDir=await mkdtemp(join(tmpdir(),'awiw-video-prefetch-integration-')),models=new Map(),calls=[],listeners=new Set();
  const sources=[{id:'source',name:'Registered test folder',status:'ready',civitaiAutoSync:false}];
  const seed=new DatabaseSync(join(dataDir,'civitai.sqlite3'));
  seed.exec('CREATE TABLE versions(id INTEGER PRIMARY KEY,data TEXT NOT NULL,updated_at TEXT NOT NULL); CREATE TABLE matches(asset_id TEXT PRIMARY KEY,revision TEXT NOT NULL,data TEXT NOT NULL);');
  for(const [index,spec] of specs.entries()){
    const model={id:spec.id,sourceId:'source',name:spec.id,file:spec.id+'.safetensors',path:join(dataDir,spec.id+'.safetensors'),sizeBytes:10,modifiedAt:'original',fileRevision:'original',availability:'available',hash:sha,hashStatus:'ready',...spec.model};
    if(!spec.catalogOnly)models.set(model.id,model);
    const remote=version(index+1,spec.images),checkedAt='2026-01-01T00:00:00.000Z';
    seed.prepare('INSERT INTO versions VALUES(?,?,?)').run(remote.id,JSON.stringify({...remote,checkedAt}),checkedAt);
    if(!spec.catalogOnly&&!spec.unsynced)seed.prepare('INSERT INTO matches VALUES(?,?,?)').run(model.id,spec.stale?'old-revision':revision(model),JSON.stringify({status:spec.status||'matched',version:remote,checkedAt}));
  }
  seed.close();
  let externalBusy=false,service;
  const library={
    getModel:id=>models.has(id)?structuredClone(models.get(id)):null,
    listModels:({sourceId,offset=0,limit=500}={})=>{const items=[...models.values()].filter(model=>!sourceId||sourceId==='all'||model.sourceId===sourceId);return{items:structuredClone(items.slice(offset,offset+limit)),total:items.length};},
    listSources:()=>structuredClone(sources),isSourceBusy:()=>false,isForegroundBusy:()=>false,
    hashModel:async id=>structuredClone(models.get(id)),
    subscribe:listener=>{listeners.add(listener);return()=>listeners.delete(listener);},
  };
  const fetchImpl=async(url,options)=>{
    calls.push({url,options});
    assert.equal(options.headers.Authorization,undefined,'Preview preparation must never send API credentials.');
    assert.match(url,allowApi?/^https:\/\/(?:image\.)?civitai\.com\//:/^https:\/\/image\.civitai\.com\//,'Existing metadata must suffice unless this fixture explicitly synchronizes a model.');
    if(respond)return respond(url,options);
    return new Response(url.includes('anim=false')?jpeg:mp4,{headers:{'content-type':url.includes('anim=false')?'image/jpeg':'video/mp4'}});
  };
  const open=()=>createCivitaiService({dataDir,library,fetchImpl,isForegroundBusy:()=>externalBusy,videoPrefetchOptions:{idleMs,pollMs:5,retryBaseMs:20}});
  service=await open();
  t.after(async()=>{await service?.close();await rm(dataDir,{recursive:true,force:true});});
  return{
    dataDir,models,sources,calls,get service(){return service;},set externalBusy(value){externalBusy=value;},
    removeRecord(id){models.delete(id);for(const listener of listeners)listener({type:'model-record-removed',sourceId:'source',modelId:id});},
    async reopen(){await service.close();service=await open();},
    async read(route){const result=await service.handle({method:'GET',path:route});try{return{bytes:await result.file.handle.readFile(),mime:result.file.mime};}finally{await result.file.handle.close();}},
  };
}

function heldVideo(){
  let controller,signal,settled=false,abortCount=0;
  return{
    get started(){return!!controller;},get signal(){return signal;},get abortCount(){return abortCount;},
    respond(_url,options){signal=options.signal;return new Response(new ReadableStream({
      start(value){controller=value;signal.addEventListener('abort',()=>{abortCount++;if(!settled){settled=true;controller.error(signal.reason);}}, {once:true});},
      cancel(){settled=true;},
    }),{headers:{'content-type':'video/mp4'}});},
    finish(){if(!settled){settled=true;controller.enqueue(mp4);controller.close();}},
  };
}

test('startup prepares only valid registered model video covers without browsing or resynchronizing',async t=>{
  const f=await fixture(t,{specs:[
    {id:'eligible',images:[media('first-cover'),media('second-example')]},
    {id:'shared-cover',images:[media('first-cover')]},
    {id:'image-first',images:[media('still-cover','image'),media('later-video')]},
    {id:'local-cover',images:[media('unused-local-cover')],model:{hasPreview:true}},
    {id:'stale',images:[media('stale')],stale:true},
    {id:'missing',images:[media('missing')],model:{availability:'missing'}},
    {id:'unregistered',images:[media('unregistered')],model:{sourceId:'removed-source'}},
    {id:'catalog-only',images:[media('catalog-only')],catalogOnly:true},
  ]});
  await f.service.videoPrefetch.waitForIdle({ignoreIdle:true});
  assert.equal(f.calls.length,1,'Only one shared first-cover video is needed.');
  assert.match(f.calls[0].url,/\/first-cover\/transcode=true,width=450\/first-cover\.mp4$/);
  assert.equal(f.service.videoPrefetch.getStatus().completed,1);
  assert.equal(f.service.decorate(f.models.get('eligible')).civitai.checkedAt,'2026-01-01T00:00:00.000Z');
});

test('idle video preparation yields to work and warmed videos survive restart without another download',async t=>{
  const f=await fixture(t,{idleMs:40});f.externalBusy=true;
  await pause(70);assert.equal(f.calls.length,0,'Foreground work must finish before optional videos download.');
  f.externalBusy=false;await pause(10);assert.equal(f.calls.length,0,'An idle grace period follows foreground work.');
  await f.service.videoPrefetch.waitForIdle();
  const cover=f.service.decorate(f.models.get('model')).remoteMedia;
  assert.equal(f.calls.length,1);assert.deepEqual((await f.read(cover.videoUrl)).bytes,mp4);assert.equal(f.calls.length,1,'Hover and detail read the prepared cache.');
  await f.reopen();await f.service.videoPrefetch.waitForIdle({ignoreIdle:true});
  assert.equal(f.calls.length,1,'Startup validates and reuses the existing video.');
  assert.equal((await f.read(cover.videoUrl)).mime,'video/mp4');assert.equal(f.calls.length,1);
});

test('record cleanup retains a shared video cache and drops preparation only after its final model association is removed',async t=>{
  const f=await fixture(t,{specs:[{id:'first',images:[media('shared')]},{id:'second',images:[media('shared')]}]});
  await f.service.videoPrefetch.waitForIdle({ignoreIdle:true});const route=f.service.decorate(f.models.get('first')).remoteMedia.videoUrl;assert.equal(f.calls.length,1);
  f.removeRecord('first');await f.service.videoPrefetch.waitForIdle({ignoreIdle:true});assert.equal(f.service.videoPrefetch.getStatus().total,1);assert.equal(f.service.decorate(f.models.get('second')).civitai.status,'matched');
  f.removeRecord('second');await f.service.videoPrefetch.waitForIdle({ignoreIdle:true});assert.equal(f.service.videoPrefetch.getStatus().total,0);
  assert.deepEqual((await f.read(route)).bytes,mp4);assert.equal(f.calls.length,1,'Removing local records cannot evict media still usable in catalog or image details.');
});

test('a foreground video waiter retains a shared download after background preemption',async t=>{
  const held=heldVideo(),f=await fixture(t,{respond:(...args)=>held.respond(...args)});
  await until(()=>held.started,Boolean);
  const route=f.service.decorate(f.models.get('model')).remoteMedia.videoUrl;
  const foreground=f.read(route);await pause(10);
  f.externalBusy=true;f.service.videoPrefetch.wake({changed:false,busy:true});
  await until(()=>f.service.videoPrefetch.getStatus().status,status=>status!=='running');
  assert.equal(held.signal.aborted,false,'Cancel only the optional waiter while a foreground consumer still needs the transport.');
  held.finish();assert.deepEqual((await foreground).bytes,mp4);assert.equal(f.calls.length,1);
  f.externalBusy=false;await f.service.videoPrefetch.waitForIdle({ignoreIdle:true});
  assert.equal(f.service.videoPrefetch.getStatus().completed,1);assert.equal(f.calls.length,1,'The resumed optional task uses the foreground-completed cache.');
});

test('disabling online previews cancels background preparation without publishing partial video',async t=>{
  const held=heldVideo(),f=await fixture(t,{respond:(...args)=>held.respond(...args)});
  await until(()=>held.started,Boolean);
  const route=f.service.decorate(f.models.get('model')).remoteMedia.videoUrl;
  await f.service.handle({method:'POST',path:'/api/civitai/settings',body:{mediaEnabled:false}});
  await until(()=>held.abortCount,count=>count===1);
  await until(()=>f.service.videoPrefetch.getStatus().status,status=>status!=='running');
  await pause(30);assert.equal(f.calls.length,1,'Disabled media cannot restart optional downloads.');
  const db=new DatabaseSync(join(f.dataDir,'civitai.sqlite3'));
  try{assert.equal(db.prepare('SELECT path FROM media WHERE id=?').get(route.split('/').at(-1)).path,null);}finally{db.close();}
  await assert.rejects(f.read(route),/disabled/);
  assert.equal(f.service.decorate(f.models.get('model')).civitai.status,'matched','Optional video cancellation must preserve valid model metadata.');
});

test('a prepared video removed from the fixture cache is recovered after restart',async t=>{
  const f=await fixture(t);
  await f.service.videoPrefetch.waitForIdle({ignoreIdle:true});
  const route=f.service.decorate(f.models.get('model')).remoteMedia.videoUrl,id=route.split('/').at(-1);
  assert.match(id,/^[a-f\d]{64}$/);assert.equal(f.calls.length,1);
  await rm(join(f.dataDir,'civitai-media',id));
  await f.reopen();await f.service.videoPrefetch.waitForIdle({ignoreIdle:true});
  assert.equal(f.calls.length,2,'A completed queue entry must revalidate a cache that may have been cleared while offline.');
  assert.deepEqual((await f.read(route)).bytes,mp4);assert.equal(f.calls.length,2);
  assert.equal(f.service.videoPrefetch.getStatus().completed,1);
});

test('interrupted response bodies retry successfully while synced model metadata remains valid',async t=>{
  let requests=0;
  const f=await fixture(t,{respond:async()=>{
    if(++requests===1)return new Response(new ReadableStream({start(controller){controller.error(new TypeError('The fixture connection closed during the response body.'));}}),{headers:{'content-type':'video/mp4'}});
    return new Response(mp4,{headers:{'content-type':'video/mp4'}});
  }});
  await until(()=>f.service.videoPrefetch.getStatus().completed,count=>count===1);
  assert.equal(requests,2,'A body transport error is transient and receives a bounded retry.');
  const item=f.service.decorate(f.models.get('model'));
  assert.equal(item.civitai.status,'matched');assert.equal(item.civitai.checkedAt,'2026-01-01T00:00:00.000Z');
  assert.equal(f.service.videoPrefetch.getStatus().failed,0);
  assert.deepEqual((await f.read(item.remoteMedia.videoUrl)).bytes,mp4);assert.equal(requests,2);
});

test('a new successful model sync discovers its video cover without browsing or restarting',async t=>{
  const raw={id:71,modelId:72,name:'Newly synced',files:[{id:73,name:'model.safetensors',hashes:{SHA256:sha}}],images:[media('newly-synced-cover')]};
  const f=await fixture(t,{specs:[{id:'model',images:[],unsynced:true}],allowApi:true,respond:async url=>{
    if(url.includes('/model-versions/by-hash/'))return Response.json(raw);
    if(url.endsWith('/api/v1/models/72'))return Response.json({id:72,name:'Fresh remote metadata'});
    if(url.startsWith('https://image.civitai.com/'))return new Response(mp4,{headers:{'content-type':'video/mp4'}});
    assert.fail('Unexpected fixture request: '+url);
  }});
  await f.service.videoPrefetch.waitForIdle({ignoreIdle:true});assert.equal(f.calls.length,0);assert.equal(f.service.videoPrefetch.getStatus().total,0);
  const job=f.service.syncModels(['model']);
  await until(()=>f.service.jobs().find(item=>item.id===job.id)?.status,status=>!['queued','running'].includes(status));
  assert.equal(f.service.jobs().find(item=>item.id===job.id).status,'complete');
  await f.service.videoPrefetch.waitForIdle({ignoreIdle:true});
  const videos=f.calls.filter(call=>call.url.startsWith('https://image.civitai.com/'));
  assert.equal(videos.length,1);assert.match(videos[0].url,/newly-synced-cover\.mp4$/);
  assert.equal(f.service.videoPrefetch.getStatus().completed,1);
});
