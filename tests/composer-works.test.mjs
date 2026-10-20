import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createComposerWorksService, normalizeComposerWorks } from '../backend/composer-works.mjs';
import { createApp } from '../server.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { createComposerWorkStore } from '../src/composer-work-store.js';

const state=()=>({items:[{id:'one',title:'첫 번째 작업',snapshot:{draft:{prompt:'original',loras:[{name:'style.safetensors'}]},editor:{sourceId:'source-one',mask:'data:image/png;base64,aGVsbG8='}},updatedAt:new Date().toISOString()}],openIds:['one'],activeId:'one'});
async function fixture(t){const dataDir=await mkdtemp(join(tmpdir(),'awiw-composer-works-'));t.after(()=>rm(dataDir,{recursive:true,force:true}));const service=await createComposerWorksService({dataDir});t.after(()=>service.close());return {dataDir,service};}
const put=(service,kind,revision,value)=>service.handle({method:'PUT',path:'/api/composer/works/'+kind,body:{revision,state:value}});
const get=(service,kind)=>service.handle({method:'GET',path:'/api/composer/works/'+kind});
const compact=value=>({items:value.items.filter(item=>!item.deletedAt),openIds:value.openIds,activeId:value.activeId,...(value.items.some(item=>item.deletedAt)?{tombstones:value.items.filter(item=>item.deletedAt).map(({id,deletedAt})=>({id,deletedAt}))}:{})});
const archived=async(dataDir,kind,id)=>JSON.parse(await readFile(join(dataDir,'composer-work-archive',kind,createHash('sha256').update(id).digest('hex')+'.json'),'utf8')).work;

test('named works survive service restart with independent domains and edit mask references',async t=>{
  const {dataDir,service}=await fixture(t),works=state();
  await put(service,'image',0,works);await put(service,'music',0,{...state(),items:[{...works.items[0],snapshot:{draft:{lyrics:'a different song'},background:{assetId:'audio-one'}}}]});
  await service.close();const restarted=await createComposerWorksService({dataDir});t.after(()=>restarted.close());
  assert.deepEqual((await get(restarted,'image')).data.state,works);
  assert.equal((await get(restarted,'music')).data.state.items[0].snapshot.draft.lyrics,'a different song');
  assert.equal((await get(restarted,'radio')).data.revision,0);
});
test('stale and concurrent saves never overwrite a newer work collection',async t=>{
  const {service}=await fixture(t);const a=state(),b=state();b.items[0].title='other';
  const result=await Promise.allSettled([put(service,'radio',0,a),put(service,'radio',0,b)]);
  assert.equal(result.filter(row=>row.status==='fulfilled').length,1);
  assert.equal(result.find(row=>row.status==='rejected').reason.statusCode,409);
  const saved=await get(service,'radio');assert.equal(saved.data.revision,1);
  await assert.rejects(put(service,'radio',0,b),{statusCode:409});
  assert.equal((await get(service,'radio')).data.state.items[0].title,'첫 번째 작업');
});
test('closing tabs retains saved work data and normalization rejects orphaned or duplicate IDs',()=>{
  const works=state();works.openIds=[];works.activeId='';assert.equal(normalizeComposerWorks(works).items.length,1);
  assert.throws(()=>normalizeComposerWorks({...state(),openIds:['missing']}),{statusCode:400});
  assert.throws(()=>normalizeComposerWorks({...state(),items:[...state().items,...state().items]}),{statusCode:400});
  assert.throws(()=>normalizeComposerWorks({...state(),items:[{...state().items[0],title:'  '}]}),{statusCode:400});
});

test('the frontend work store saves through the protected HTTP route and survives application restart',async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),'awiw-composer-http-'));
  let app;
  t.after(async()=>{await app?.close();await rm(dataDir,{recursive:true,force:true});});
  async function start(){app=await createApp({dataDir,civitaiOptions:{fetchImpl:()=>{throw new Error('This test stays offline.');}}});await listenForFetch(app.server);return 'http://127.0.0.1:'+app.server.address().port;}
  let base=await start();
  const store=createComposerWorkStore({fetcher:(path,options)=>fetch(base+path,options)});
  assert.equal((await store.load('image')).revision,0);
  const value=state();
  const denied=await fetch(base+'/api/composer/works/image',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:0,state:value})});
  assert.equal(denied.status,403);
  assert.equal((await store.save('image',{revision:0,state:value})).revision,1);
  await app.close();base=await start();
  assert.deepEqual((await store.load('image')).state,value);
  await assert.rejects(store.save('image',{revision:0,state:value}),{status:409});
  assert.equal((await store.load('music')).revision,0);
});

test('save metadata and soft deletion persist across restart while legacy records retain the auto fallback',async t=>{
  const {dataDir,service}=await fixture(t),works=state();works.items[0].saveKind='manual';works.items[0].savedAt='2026-10-05T03:00:00.000Z';
  await put(service,'image',0,works);
  const deleted=structuredClone(works);deleted.items[0].deletedAt='2026-10-05T04:00:00.000Z';deleted.openIds=[];deleted.activeId='';await put(service,'image',1,deleted);
  await service.close();const restarted=await createComposerWorksService({dataDir});t.after(()=>restarted.close());
  assert.deepEqual((await get(restarted,'image')).data.state,compact(deleted));
  assert.deepEqual(await archived(dataDir,'image','one'),deleted.items[0]);
  assert.equal(normalizeComposerWorks(state()).items[0].saveKind,undefined,'Old unmarked works use the UI auto fallback without a read-time migration');
});

test('old full-collection clients cannot erase or restore tombstones even with the latest revision',async t=>{
  const {service}=await fixture(t),original=state();await put(service,'image',0,original);
  const deleted=structuredClone(original);deleted.items[0].deletedAt='2026-10-05T04:00:00.000Z';deleted.openIds=[];deleted.activeId='';await put(service,'image',1,deleted);
  const stale=structuredClone(original);stale.items[0].snapshot.draft.prompt='An old client edits the deleted work';
  assert.deepEqual((await put(service,'image',2,stale)).data.state,compact(deleted));
  assert.deepEqual((await put(service,'image',3,{items:[],openIds:[],activeId:''})).data.state,compact(deleted));
  const restored=structuredClone(deleted);delete restored.items[0].deletedAt;restored.items[0].restoredAt='2026-10-05T04:00:00.001Z';
  assert.deepEqual((await put(service,'image',4,restored)).data.state,restored);
  assert.deepEqual((await put(service,'image',5,deleted)).data.state,restored,'An old deletion cannot undo an explicit later restore');
  await assert.rejects(put(service,'image',4,original),{statusCode:409});
});

test('older clients retain successful manual-save metadata for UI changes but new authoring returns to auto',async t=>{
  const {service}=await fixture(t),manual=state();manual.items[0].saveKind='manual';manual.items[0].savedAt='2026-10-05T04:00:00.000Z';await put(service,'music',0,manual);
  const legacy=state();legacy.items[0].title='Renamed by an older client';legacy.openIds=[];legacy.activeId='';
  const renamed=(await put(service,'music',1,legacy)).data.state.items[0];assert.equal(renamed.saveKind,'manual');assert.equal(renamed.savedAt,manual.items[0].savedAt);
  legacy.items[0].snapshot.draft.prompt='New authoring';const edited=(await put(service,'music',2,legacy)).data.state.items[0];assert.equal(edited.saveKind,undefined);assert.equal(edited.savedAt,undefined);
});

test('repeat deletion writes preserve the original recoverable snapshot until explicit restoration succeeds',async t=>{
  const {service,dataDir}=await fixture(t),original=state();await put(service,'image',0,original);
  const deleted=structuredClone(original);deleted.items[0].deletedAt='2026-10-05T04:00:00.000Z';deleted.openIds=[];deleted.activeId='';await put(service,'image',1,deleted);
  const sameDelete=structuredClone(deleted);sameDelete.items[0].snapshot.draft.prompt='A stale client changes the tombstone';sameDelete.items[0].title='Stale deleted title';
  assert.deepEqual((await put(service,'image',2,sameDelete)).data.state,compact(deleted));
  const laterDelete=structuredClone(sameDelete);laterDelete.items[0].deletedAt='2026-10-05T05:00:00.000Z';
  const later=(await put(service,'image',3,laterDelete)).data.state,retained=await archived(dataDir,'image','one');
  assert.deepEqual(retained.snapshot,original.items[0].snapshot);assert.equal(retained.title,original.items[0].title);assert.equal(later.tombstones[0].deletedAt,laterDelete.items[0].deletedAt);
  const restored={items:[{...retained,restoredAt:'2026-10-05T05:00:00.001Z'}],openIds:[],activeId:''};delete restored.items[0].deletedAt;
  await put(service,'image',4,restored);restored.items[0].snapshot.draft.prompt='Authoring after the explicit restore';
  assert.deepEqual((await put(service,'image',5,restored)).data.state.items[0].snapshot,restored.items[0].snapshot);
});

test('a latest-revision collection omitting a restored work keeps its exact new authoring as a closed saved work',async t=>{
  const {service}=await fixture(t),deleted=state();deleted.items[0].deletedAt='2026-10-05T04:00:00.000Z';deleted.openIds=[];deleted.activeId='';await put(service,'image',0,deleted);
  const restored=structuredClone(deleted);delete restored.items[0].deletedAt;restored.items[0].restoredAt='2026-10-05T05:00:00.000Z';restored.openIds=['one'];restored.activeId='one';await put(service,'image',1,restored);
  restored.items[0].snapshot.draft.prompt='New authoring after restoration';const changed=(await put(service,'image',2,restored)).data;
  const kept=(await put(service,'image',changed.revision,{items:[],openIds:[],activeId:''})).data.state;
  assert.deepEqual(kept.items,changed.state.items);assert.deepEqual(kept.openIds,[]);assert.equal(kept.activeId,'');
});

test('legacy deleted works do not consume the active-work limit and cannot remain in open tabs',()=>{
  const original=state().items[0],items=Array.from({length:512},(_,index)=>({...original,id:'work'+index,deletedAt:'2026-10-05T04:00:00.000Z'}));
  assert.equal(normalizeComposerWorks({items,openIds:[],activeId:''}).items.length,512);
  assert.equal(normalizeComposerWorks({items:[...items,{...items[0],id:'overflow'}],openIds:[],activeId:''}).items.length,513);
  assert.throws(()=>normalizeComposerWorks({items:items.map((item,index)=>index<129?{...item,deletedAt:undefined}:item),openIds:[],activeId:''}),{statusCode:400});
  assert.throws(()=>normalizeComposerWorks({items:[items[0]],openIds:['work0'],activeId:'work0'}),{statusCode:400});
  for(const key of ['deletedAt','restoredAt','savedAt'])assert.throws(()=>normalizeComposerWorks({...state(),items:[{...original,[key]:'not-a-date'}]}),{statusCode:400});
  assert.throws(()=>normalizeComposerWorks({...state(),items:[{...original,saveKind:'claimed'}]}),{statusCode:400});
});
