import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {DatabaseSync} from 'node:sqlite';
import {createCivitaiService} from '../backend/civitai.mjs';

async function until(read,predicate){for(let i=0;i<1000;i++){const value=read();if(predicate(value))return value;await pause(3);}assert.fail('The automatic synchronization did not reach the expected state.');}
async function fixture(t,{enabled=false,count=0,status='ready'}={}){
  const dataDir=await mkdtemp(join(tmpdir(),'awiw-auto-sync-')),listeners=new Set(),sources=[{id:'source',name:'Arbitrary folder',path:join(dataDir,'virtual originals'),status,civitaiAutoSync:enabled,userPaused:false}],models=new Map(),hashCalls=[],calls=[],modes=new Map();let imageError=false,hold=null,hashHook=null,service;
  const emit=(type,sourceId='source',modelId)=>{for(const listener of listeners)listener({type,sourceId,modelId});};
  function add(id,sourceId='source'){const hash=createHash('sha256').update(id).digest('hex');models.set(id,{id,sourceId,name:id,file:id+'.safetensors',path:join(dataDir,'virtual originals',id+'.safetensors'),sizeBytes:100,modifiedAt:'2026-01-01',fileRevision:'original-'+id,availability:'available',hash:'',hashStatus:'idle',fixtureHash:hash});return models.get(id);}
  for(let i=0;i<count;i++)add('model_'+String(i).padStart(3,'0'));
  const library={listSources:()=>structuredClone(sources),getModel:id=>models.has(id)?structuredClone(models.get(id)):null,listModels:({sourceId,offset=0,limit=60}={})=>{const all=[...models.values()].filter(m=>!sourceId||m.sourceId===sourceId);return{items:structuredClone(all.slice(offset,offset+limit)),total:all.length};},subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},setSourceAutoSync(id,enabled){const s=sources.find(s=>s.id===id);s.civitaiAutoSync=enabled;emit('auto-sync-changed',id);return structuredClone(s);},isSourceBusy:id=>sources.find(s=>s.id===id)?.status==='scanning',async scanSource(id){const s=sources.find(s=>s.id===id);s.status='ready';emit('scan-finished',id);},async hashModel(id,{profile,signal,onProgress}={}){assert.equal(profile,'sha256','Civitai lookup must not request supplementary digests.');hashCalls.push(id);const m=models.get(id);signal?.throwIfAborted();onProgress?.({completed:0,total:100});if(hashHook)await hashHook(id,signal);signal?.throwIfAborted();m.hash=m.fixtureHash;m.hashes=[{algorithm:'SHA256',digest:m.hash,status:'ready'}];m.hashStatus='ready';onProgress?.({completed:100,total:100});return structuredClone(m);}};
  const fetchImpl=async(url,options={})=>{
    calls.push({url,authorization:options.headers?.Authorization});if(url.includes('/by-hash/')){
      if(hold)await hold(url,options.signal);options.signal?.throwIfAborted();const digest=url.split('/').at(-1),mode=modes.get(digest)||404;
      if(typeof mode==='number')return new Response('{}',{status:mode,headers:mode===429?{'retry-after':'30'}:{}});
      return Response.json({id:11,modelId:10,name:'Version',baseModel:'Pony',files:mode.emptyFiles?[]:(mode.duplicateHash?[12,13]:[12]).map(id=>({id,name:'remote.safetensors',hashes:{SHA256:mode.wrongHash?'F'.repeat(64):digest},metadata:{format:'SafeTensor'}})),images:mode.preview===false?[]:[{type:'image',url:'https://image.civitai.com/test/preview.jpg'}]});
    }
    // These fixtures represent uploads that are absent from the public version
    // endpoint; a saved match is not authority to revive a withdrawn file.
    if(url.endsWith('/model-versions/11'))return new Response('{}',{status:404});
    if(url.endsWith('/models/10'))return Response.json({id:10,name:'Real remote title',creator:{username:'Test'},tags:[]});
    if(url.startsWith('https://image.civitai.com/'))return imageError?new Response('{}',{status:imageError===true?503:imageError,headers:imageError===429?{'retry-after':'30'}:{}}):new Response(Buffer.from([255,216,255,224,0,2,255,217]));
    throw new Error('Unexpected fake request: '+url);
  };
  const open=()=>createCivitaiService({dataDir,library,fetchImpl,sourceSyncOptions:{retryBaseMs:10000}});service=await open();
  t.after(async()=>{await service.close();await rm(dataDir,{recursive:true,force:true});});
  return{dataDir,library,sources,models,calls,hashCalls,modes,emit,add,get service(){return service;},set imageError(v){imageError=v;},set hold(v){hold=v;},set hashHook(v){hashHook=v;},lookups:()=>calls.filter(c=>c.url.includes('/by-hash/')),match(id,options={}){modes.set(models.get(id).fixtureHash.toUpperCase(),options);},async action(action,ids=['source']){return service.handle({method:'POST',path:'/api/civitai/source-sync',body:{sourceIds:ids,action}});},async done(){await service.waitForSourceSync();},async reopen(){await service.close();service=await open();},progress:()=>service.decorateSource(sources[0]).civitaiSync};
}

test('folder opt-in handles every model, prefetches preview, and reuses unchanged results across scans and restart',async t=>{
  const f=await fixture(t,{count:65});f.match('model_000');await pause(20);assert.equal(f.calls.length,0);assert.equal(f.progress().status,'disabled');
  await f.action('enable');assert.equal(f.progress().status,'queued','An enable action cannot report complete before discovering its queued models.');await f.done();assert.equal(f.lookups().length,65);assert.equal(f.hashCalls.length,65);assert.equal(f.progress().completed,65);assert.equal(f.progress().matched,1);assert.equal(f.progress().noMatch,64);assert.equal(f.progress().status,'complete');
  const decorated=f.service.decorate(f.library.getModel('model_000'));assert.equal(decorated.civitai.status,'matched');const mediaId=decorated.remotePreview.split('/').at(-1);assert.equal((await readFile(join(f.dataDir,'civitai-media',mediaId))).length,8);
  f.emit('scan-finished');assert.equal(f.progress().status,'queued','A pending scan reconciliation cannot temporarily report an old complete state.');await f.done();await f.reopen();await f.done();assert.equal(f.lookups().length,65);assert.equal(f.hashCalls.length,65);assert.equal(f.progress().cached,65);
});

test('automatic synchronization skips components in an opted-in shared parent source',async t=>{
  const f=await fixture(t,{count:1});f.add('component').componentKind='vae';
  await f.action('enable');await f.done();assert.deepEqual(f.hashCalls,['model_000']);assert.equal(f.lookups().length,1);assert.equal(f.sources[0].civitaiAutoSync,true);
});

test('a busy local scan gates remote work; only watched additions and changed file revisions enqueue later',async t=>{
  const f=await fixture(t,{enabled:true,count:2,status:'scanning'});await pause(25);assert.equal(f.calls.length,0);assert.equal(f.progress().status,'waiting');f.sources[0].status='ready';f.emit('scan-finished');await f.done();assert.equal(f.lookups().length,2);
  f.add('new_file');f.emit('scan-finished');await f.done();assert.equal(f.lookups().length,3);f.models.get('model_000').fileRevision='changed-revision';f.models.get('model_000').fixtureHash=createHash('sha256').update('changed bytes').digest('hex');f.emit('scan-finished');await f.done();assert.equal(f.lookups().length,4);assert.equal(f.progress().total,3);
  f.models.delete('model_001');f.emit('file-action');await f.done();assert.equal(f.progress().total,2);
});

test('pause aborts hashing without a lookup, persisted queue resumes after restart, and disable does not change local folder status',async t=>{
  const f=await fixture(t,{enabled:true,count:2});let entered=false;f.hashHook=async(_id,signal)=>{entered=true;await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('Cancelled','AbortError')),{once:true}));};await until(()=>entered,Boolean);
  await f.action('pause');await f.done();assert.equal(f.calls.length,0);assert.equal(f.progress().status,'paused');assert.equal(f.progress().pending,2);f.hashHook=null;await f.reopen();await pause(20);assert.equal(f.calls.length,0);await f.action('resume');await f.done();assert.equal(f.lookups().length,2);
  await f.action('disable');assert.equal(f.progress().status,'disabled');assert.equal(f.sources[0].status,'ready');f.add('disabled_file');f.emit('scan-finished');await pause(20);assert.equal(f.lookups().length,2);
});

test('429 backoff survives restart and authentication failures stop remote work until an explicit retry',async t=>{
  const f=await fixture(t,{count:2});const hash=f.models.get('model_000').fixtureHash.toUpperCase();f.modes.set(hash,429);await f.action('enable');await f.done();assert.equal(f.lookups().length,1);assert.equal(f.progress().status,'waiting');assert.ok(Date.parse(f.progress().retryAt)>Date.now()+20000);await f.reopen();await f.done();assert.equal(f.lookups().length,1);
  f.modes.set(hash,401);await f.action('retry');await f.done();assert.equal(f.lookups().length,2);assert.equal(f.progress().status,'error');assert.equal(f.progress().pending,2);await pause(25);assert.equal(f.lookups().length,2);
  f.modes.set(hash,404);await f.action('retry');await f.done();assert.equal(f.progress().status,'complete');assert.equal(f.lookups().length,4);assert.equal(f.sources[0].status,'ready');
});

test('thumbnail failure preserves verified metadata and retry downloads only the cached version preview',async t=>{
  const f=await fixture(t,{count:1});f.match('model_000');f.imageError=true;await f.action('enable');await f.done();assert.equal(f.progress().status,'error');assert.equal(f.progress().previewFailed,1);assert.equal(f.progress().matched,1);assert.equal(f.service.decorate(f.library.getModel('model_000')).civitai.status,'matched');assert.equal(f.lookups().length,1);
  f.imageError=false;await f.action('retry');await f.done();assert.equal(f.lookups().length,1);assert.equal(f.progress().previewFailed,0);assert.equal(f.progress().status,'complete');assert.equal(f.progress().cached,1);
});

test('an ambiguous exact hash fails one item while other items complete, and source removal aborts safely',async t=>{
  const f=await fixture(t,{count:2});f.match('model_000',{duplicateHash:true});await f.action('enable');await f.done();assert.equal(f.progress().failed,1);assert.equal(f.progress().completed,2);assert.equal(f.progress().noMatch,1);assert.equal(f.progress().status,'error');assert.notEqual(f.service.decorate(f.library.getModel('model_000')).civitai.status,'matched');
  f.add('new_file');let started=false;f.hold=async(_url,signal)=>{started=true;await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('Cancelled','AbortError')),{once:true}));};f.emit('scan-finished');await until(()=>started,Boolean);f.sources.splice(0);f.emit('source-removed');await f.done();assert.deepEqual(f.service.sourceSync.list(),[]);const db=new DatabaseSync(join(f.dataDir,'civitai.sqlite3'));assert.equal(db.prepare('SELECT COUNT(*) AS n FROM source_sync_items').get().n,0);db.close();
});
test('empty or nonmatching returned files complete without remote hydration or repeated lookups after reopening',async t=>{
  const f=await fixture(t,{count:2});f.match('model_000',{emptyFiles:true});f.match('model_001',{wrongHash:true});
  await f.action('enable');await f.done();
  assert.equal(f.progress().status,'complete');assert.equal(f.progress().noMatch,2);assert.equal(f.progress().failed,0);assert.equal(f.progress().error,'');assert.equal(f.service.sourceSync.failures().total,0);
  for(const id of f.models.keys()){
    const item=f.service.decorate(f.library.getModel(id));assert.equal(item.civitai.status,'no-match');assert.equal(item.civitai.reasonCode,'hash-not-found');assert.equal(item.remotePreview,null);assert.equal(item.civitai.version,undefined);
  }
  assert.equal(f.calls.length,2,'No metadata or preview requests may follow a nonmatching hash result.');
  const db=new DatabaseSync(join(f.dataDir,'civitai.sqlite3'));try{
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM versions').get().n,0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM source_sync_items WHERE state='complete' AND outcome='no-match' AND reason_code='hash-not-found'").get().n,2);
  }finally{db.close();}
  await f.reopen();await f.done();f.emit('scan-finished');await f.done();assert.equal(f.calls.length,2);assert.equal(f.progress().cached,2);
});
for(const ambiguous of [false,true])test(`legacy hash failure recheck respects pause and bypasses a previous matched cache (${ambiguous?'ambiguous':'no match'})`,async t=>{
  const f=await fixture(t,{count:1});f.match('model_000',{preview:false});await f.action('enable');await f.done();await f.action('pause');await f.done();
  const verified=structuredClone(f.service.decorate(f.library.getModel('model_000')).civitai.version),legacy='The returned files do not identify one exact match for this hash.';
  const db=new DatabaseSync(join(f.dataDir,'civitai.sqlite3'));try{
    const saved=JSON.parse(db.prepare("SELECT data FROM matches WHERE asset_id='model_000'").get().data);
    saved.refreshStatus='error';saved.error=legacy;
    db.prepare("UPDATE matches SET data=? WHERE asset_id='model_000'").run(JSON.stringify(saved));
    db.prepare("UPDATE source_sync_items SET state='error',error=?,failure_phase='metadata',reason_code='' WHERE asset_id='model_000'").run(legacy);
    db.prepare("UPDATE source_sync_state SET error=? WHERE source_id='source'").run(legacy);
  }finally{db.close();}
  f.match('model_000',ambiguous?{duplicateHash:true,preview:false}:{emptyFiles:true,preview:false});const before=f.lookups().length;
  await f.reopen();await f.done();assert.equal(f.progress().status,'paused');assert.equal(f.lookups().length,before);assert.equal(f.progress().failed,0);assert.equal(f.progress().pending,1);
  await f.action('resume');await f.done();assert.equal(f.lookups().length,before+1,'The migrated failed refresh must not reuse its last-good cache.');
  const item=f.service.decorate(f.library.getModel('model_000'));assert.deepEqual(item.civitai.version,verified);assert.equal(item.displayName,'Real remote title');
  assert.equal(item.civitai.reasonCode,ambiguous?'hash-ambiguous':'hash-not-found');
  assert.equal(item.civitai.status,ambiguous?'matched':'unavailable');assert.equal(item.civitai.refreshStatus,ambiguous?'error':'complete');
  assert.equal(f.progress().failed,ambiguous?1:0);assert.equal(f.progress().status,ambiguous?'error':'complete');
  await f.reopen();await f.done();assert.equal(f.lookups().length,before+1,'Migration must not requeue the classified result at every restart.');
  if(ambiguous){f.match('model_000',{preview:false});await f.action('retry');await f.done();assert.equal(f.lookups().length,before+2);assert.equal(f.progress().failed,0);assert.equal(f.service.decorate(f.library.getModel('model_000')).civitai.refreshStatus,'complete');}
});

test('preview rate limits retain metadata and persist a cooldown without repeated lookups',async t=>{
  const f=await fixture(t,{count:1});f.match('model_000');f.imageError=429;await f.action('enable');await f.done();assert.equal(f.progress().status,'waiting');assert.equal(f.progress().matched,1);assert.equal(f.progress().pending,1);assert.equal(f.lookups().length,1);assert.ok(Date.parse(f.progress().retryAt)>Date.now()+20000);
  await f.reopen();await f.done();assert.equal(f.lookups().length,1);assert.equal(f.calls.filter(c=>c.url.startsWith('https://image.civitai.com/')).length,1);
  f.imageError=false;await f.action('retry');await f.done();assert.equal(f.lookups().length,1);assert.equal(f.progress().status,'complete');
});

test('manual and folder synchronization share a serial gate and keep explicit manual refresh behavior',async t=>{
  const f=await fixture(t,{count:2});let active=0,max=0;f.hashHook=async()=>{active++;max=Math.max(max,active);await pause(15);active--;};await f.action('enable');await until(()=>f.hashCalls.length,n=>n>0);f.service.syncModels(['model_000']);await f.done();await until(()=>f.service.jobs()[0],job=>['complete','failed'].includes(job?.status));await f.done();assert.equal(max,1);assert.equal(f.progress().completed,2);assert.equal(f.lookups().length,3,'Explicit manual sync refreshes a cached no-match.');
});

test('supplementary hash events do not put an already complete Civitai folder back in its remote queue',async t=>{
  const f=await fixture(t,{enabled:true,count:1});await f.done();assert.equal(f.progress().status,'complete');const count=f.lookups().length;
  for(const type of ['foreground-requested','hash-started','hash-finished']){f.emit(type);assert.equal(f.progress().status,'complete');}
  await pause(10);assert.equal(f.lookups().length,count);
});

test('failure API identifies the file and stage, remains read-only, and survives restart',async t=>{
  const f=await fixture(t,{count:2});f.match('model_000',{duplicateHash:true});await f.action('enable');await f.done();
  const read=()=>f.service.handle({method:'GET',path:'/api/civitai/source-sync/failures'});
  const calls=f.calls.length,hashes=f.hashCalls.length,{data}=await read();
  assert.equal(data.total,1);assert.equal(data.offset,0);assert.equal(data.limit,50);
  assert.deepEqual(data.items.map(({assetId,sourceId,file,sourceName,phase,reasonCode})=>({assetId,sourceId,file,sourceName,phase,reasonCode})),[{assetId:'model_000',sourceId:'source',file:'model_000.safetensors',sourceName:'Arbitrary folder',phase:'metadata',reasonCode:'hash-ambiguous'}]);
  assert.equal(data.items[0].error,'Multiple returned Civitai files have this hash; an exact file could not be selected.');assert.ok(Number.isFinite(Date.parse(data.items[0].updatedAt)));assert.equal(f.progress().failureRevision,data.items[0].updatedAt);
  assert.equal(f.calls.length,calls);assert.equal(f.hashCalls.length,hashes);assert.equal(f.progress().failed,1);
  await f.reopen();await f.done();assert.deepEqual((await read()).data,data);assert.equal(f.calls.length,calls);assert.equal(f.hashCalls.length,hashes);
  f.match('model_000',{preview:false});await f.action('retry');assert.equal((await read()).data.total,0,'Retrying queues the item and removes its previous failure from the list.');await f.done();assert.equal(f.progress().failed,0);assert.equal(f.progress().failureRevision,null);assert.equal((await read()).data.total,0);
});

test('failure API pages and filters current failures and validates bounded input',async t=>{
  const f=await fixture(t,{count:2});f.sources.push({id:'other',name:'Second folder',status:'ready',civitaiAutoSync:false});f.add('model_002','other');
  for(const id of f.models.keys())f.match(id,{duplicateHash:true});await f.action('enable',['source','other']);await f.done();
  const read=params=>f.service.handle({method:'GET',path:'/api/civitai/source-sync/failures',query:new URLSearchParams(params)});
  const all=(await read({})).data,first=(await read({offset:'0',limit:'1'})).data,second=(await read({offset:'1',limit:'1'})).data;
  assert.equal(all.total,3);assert.equal(first.total,3);assert.equal(first.limit,1);assert.equal(second.offset,1);assert.deepEqual([first.items[0],second.items[0]],all.items.slice(0,2));
  const filtered=(await read({sourceId:'other'})).data;assert.equal(filtered.total,1);assert.equal(filtered.items[0].sourceName,'Second folder');assert.equal(filtered.items[0].assetId,'model_002');
  assert.deepEqual((await read({offset:'50'})).data.items,[]);
  await assert.rejects(read({sourceId:'unregistered'}),{statusCode:404});
  for(const query of [{limit:'0'},{limit:'101'},{limit:'1.5'},{limit:''},{offset:'-1'},{offset:'1.1'},{offset:'9007199254740992'}])await assert.rejects(read(query),{statusCode:400});
});

test('failure details distinguish hashing from preview download and clear successful retries',async t=>{
  const f=await fixture(t,{count:1});f.hashHook=()=>{throw Object.assign(new Error('The local file changed during hashing.'),{statusCode:409});};await f.action('enable');await f.done();
  const read=()=>f.service.sourceSync.failures();assert.equal(read().items[0].phase,'hashing');assert.equal(read().items[0].error,'The local file changed during hashing.');
  f.hashHook=null;f.match('model_000');f.imageError=true;await f.action('retry');await f.done();assert.equal(read().items[0].phase,'thumbnail');assert.equal(read().items[0].error,'The preview could not be downloaded.');assert.equal(f.service.decorate(f.library.getModel('model_000')).civitai.status,'matched');
  const calls=f.lookups().length;f.imageError=false;await f.action('retry');await f.done();assert.equal(read().total,0);assert.equal(f.lookups().length,calls,'Preview retries reuse verified metadata.');
});

test('a confirmed local deletion clears its Civitai failure and stale folder error without another lookup',async t=>{
  const f=await fixture(t,{count:2});f.match('model_001',{duplicateHash:true});await f.action('enable');await f.done();
  assert.equal(f.progress().failed,1);assert.notEqual(f.progress().error,'');const calls=f.calls.length,hashes=f.hashCalls.length;
  // The library retains missing assets in its index rather than deleting rows.
  f.models.get('model_001').availability='missing';f.emit('scan-finished');await f.done();
  assert.equal(f.progress().total,1);assert.equal(f.progress().completed,1);assert.equal(f.progress().failed,0);assert.equal(f.progress().failureRevision,null);assert.equal(f.progress().status,'complete');assert.equal(f.progress().error,'');assert.equal(f.service.sourceSync.failures().total,0);
  assert.equal(f.calls.length,calls);assert.equal(f.hashCalls.length,hashes);
  await f.reopen();await f.done();assert.equal(f.progress().error,'');assert.equal(f.service.sourceSync.failures().total,0);assert.equal(f.calls.length,calls);
});

test('deletion cleanup works with remote sync disabled, while offline assets retain their failure history',async t=>{
  const f=await fixture(t,{count:2});for(const id of f.models.keys())f.match(id,{duplicateHash:true});await f.action('enable');await f.done();await f.action('disable');await f.done();const calls=f.calls.length;
  f.models.get('model_000').availability='missing';f.models.get('model_001').availability='unverified';f.sources[0].status='error';f.emit('scan-finished');await f.done();
  assert.equal(f.progress().status,'disabled');assert.equal(f.progress().failed,1);assert.deepEqual(f.service.sourceSync.failures().items.map(item=>item.assetId),['model_001']);assert.equal(f.calls.length,calls);
  f.models.get('model_001').availability='missing';await f.reopen();await f.done();assert.equal(f.progress().failed,0);assert.equal(f.service.sourceSync.failures().total,0);assert.equal(f.calls.length,calls);
});

test('deleting the only rate-limited asset stops showing its cooldown error on an empty completed source',async t=>{
  const f=await fixture(t,{count:1});f.modes.set(f.models.get('model_000').fixtureHash.toUpperCase(),429);await f.action('enable');await f.done();assert.equal(f.progress().status,'waiting');assert.notEqual(f.progress().error,'');const calls=f.calls.length;
  f.models.get('model_000').availability='missing';f.emit('scan-finished');await f.done();assert.equal(f.progress().total,0);assert.equal(f.progress().pending,0);assert.equal(f.progress().status,'complete');assert.equal(f.progress().error,'');assert.equal(f.progress().retryAt,undefined);assert.equal(f.calls.length,calls);
});

test('removing a local model record clears only its match and queue, preserving shared catalog, media and remaining links',async t=>{
  const f=await fixture(t,{count:3});f.models.get('model_001').fixtureHash=f.models.get('model_000').fixtureHash;f.match('model_000');f.match('model_002',{duplicateHash:true});await f.action('enable');await f.done();await f.action('disable');await f.done();
  const first=f.library.getModel('model_000'),cover=f.service.decorate(first).remotePreview.split('/').at(-1),bytes=await readFile(join(f.dataDir,'civitai-media',cover));
  const db=new DatabaseSync(join(f.dataDir,'civitai.sqlite3'));const versions=db.prepare('SELECT COUNT(*) AS n FROM versions').get().n,media=db.prepare('SELECT COUNT(*) AS n FROM media').get().n,calls=f.calls.length;
  try{
  // Production getModel throws 404 after deletion; event consumers must handle it.
  const getModel=f.library.getModel;f.library.getModel=id=>{const item=getModel(id);if(!item)throw Object.assign(Error('Model record not found.'),{statusCode:404});return item;};
  for(const id of ['model_000','model_002']){f.models.delete(id);f.emit('model-record-removed','source',id);}
  assert.deepEqual(db.prepare('SELECT asset_id FROM matches ORDER BY asset_id').all().map(row=>row.asset_id),['model_001']);
  assert.deepEqual(db.prepare('SELECT asset_id FROM source_sync_items ORDER BY asset_id').all().map(row=>row.asset_id),['model_001']);
  assert.equal(f.progress().failed,0);assert.equal(f.progress().error,'');assert.equal(f.service.sourceSync.failures().total,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM versions').get().n,versions);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM media').get().n,media);assert.deepEqual(await readFile(join(f.dataDir,'civitai-media',cover)),bytes);
  const [relation]=await f.service.resolveResources([{kind:'lora',name:first.name,hash:first.hash,hashAlgorithm:'SHA256',versionId:11}]);
  assert.deepEqual(relation.candidates.map(item=>item.id),['model_001']);assert.equal(relation.remote.versionId,11);assert.equal(f.calls.length,calls);
  }finally{db.close();}
  await f.reopen();await f.done();assert.equal(f.service.sourceSync.failures().total,0);assert.equal(f.calls.length,calls);
});

for(const manual of [false,true])test(`record removal aborts ${manual?'manual':'automatic'} metadata lookup without restoring the removed match`,async t=>{
  const f=await fixture(t,{count:1});let signal,release;
  f.hold=async(_url,value)=>{signal=value;await new Promise(resolve=>release=resolve);};
  if(manual)f.service.syncModels(['model_000']);else await f.action('enable');
  await until(()=>signal,Boolean);f.models.delete('model_000');f.emit('model-record-removed','source','model_000');assert.equal(signal.aborted,true);release();
  if(manual)await until(()=>f.service.jobs()[0],job=>!['queued','running'].includes(job?.status));
  await f.done();const db=new DatabaseSync(join(f.dataDir,'civitai.sqlite3'));try{assert.equal(db.prepare('SELECT COUNT(*) AS n FROM matches').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM source_sync_items').get().n,0);}finally{db.close();}
  assert.equal(f.progress().failed,0);assert.equal(f.progress().error,'');assert.equal(f.service.sourceSync.failures().total,0);
});
