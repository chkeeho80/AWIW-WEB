import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createComposerWorksService } from '../backend/composer-works.mjs';
import { createComposerWorkSession } from '../src/composer-work-session.js';
import { mergeComposerWorks } from '../src/composer-work-merge.js';

const clone=value=>structuredClone(value),date='2026-10-18T00:00:00.000Z';
const work=(id,text=id)=>({id,title:id,snapshot:{text,mask:'retained mask',jobIds:['original-output']},updatedAt:date});
const state=(items,activeId=items.find(row=>!row.deletedAt)?.id||'',tombstones)=>({items,openIds:activeId?[activeId]:[],activeId,...(tombstones?.length?{tombstones}:{})});
const marker=(id,deletedAt=date)=>({id,deletedAt});
const archived=async(directory,kind,id)=>JSON.parse(await readFile(join(directory,'composer-work-archive',kind,createHash('sha256').update(id).digest('hex')+'.json'),'utf8')).work;
const get=async(service,kind)=>(await service.handle({method:'GET',path:'/api/composer/works/'+kind})).data;
const put=async(service,kind,revision,value)=>(await service.handle({method:'PUT',path:'/api/composer/works/'+kind,body:{revision,state:value}})).data;
const settle=async()=>{for(let i=0;i<10;i++)await tick();};
async function fixture(t,prepare){
  const dataDir=await mkdtemp(join(tmpdir(),'awiw-work-retention-'));if(prepare)await prepare(dataDir);
  const service=await createComposerWorksService({dataDir});
  t.after(async()=>{await service.close().catch(()=>{});await rm(dataDir,{recursive:true,force:true});});
  return {dataDir,service};
}

test('legacy 512-deletion catalogs read without mutation, archive exact snapshots on save, and accept new work',async t=>{
  const deleted=Array.from({length:512},(_,index)=>({...work('deleted'+index,'Original '+index),deletedAt:date}));
  const original=JSON.stringify({schemaVersion:1,collections:{image:{revision:7,state:state(deleted,'')}}});
  const {dataDir,service}=await fixture(t,directory=>writeFile(join(directory,'composer-works.json'),original));
  const loaded=await get(service,'image');assert.deepEqual(loaded.state.items,[]);assert.equal(loaded.state.tombstones.length,512);
  assert.equal(await readFile(join(dataDir,'composer-works.json'),'utf8'),original,'Opening legacy storage is read-only');
  await assert.rejects(readdir(join(dataDir,'composer-work-archive')),{code:'ENOENT'});
  const saved=await put(service,'image',7,state([work('new','A new authoring draft')],'new',loaded.state.tombstones));
  assert.equal(saved.state.items.length,1);assert.equal(saved.state.tombstones.length,512);
  for(const index of [0,255,511])assert.deepEqual(await archived(dataDir,'image','deleted'+index),deleted[index]);
  const disk=JSON.parse(await readFile(join(dataDir,'composer-works.json'),'utf8'));
  assert.equal(disk.schemaVersion,2);assert.equal(disk.collections.image.state.items.length,1);
  assert.equal(JSON.stringify(disk).includes('Original 255'),false,'Archived authoring is absent from the live catalog');
  await service.close();const reopened=await createComposerWorksService({dataDir});t.after(()=>reopened.close());
  assert.deepEqual(await get(reopened,'image'),saved);assert.deepEqual(await archived(dataDir,'image','deleted511'),deleted[511]);
});

for(const kind of ['image','music','radio'])test(`${kind}: deletion archives the latest authoring and stale saves cannot resurrect it or lose another work`,async t=>{
  const {service,dataDir}=await fixture(t),a=work('first','Generation-time source'),b=work('second','An independent draft');
  await put(service,kind,0,state([a,b],'first'));
  const deleted={...clone(a),snapshot:{...a.snapshot,text:'The last edit immediately before deletion'},deletedAt:date};
  const result=await put(service,kind,1,state([deleted,b],'second'));
  assert.deepEqual(result.state.items,[b]);assert.deepEqual(result.state.tombstones,[marker('first')]);
  assert.deepEqual(await archived(dataDir,kind,'first'),deleted);
  const envelope=JSON.parse(await readFile(join(dataDir,'composer-work-archive',kind,createHash('sha256').update('first').digest('hex')+'.json'),'utf8'));
  assert.deepEqual(envelope.previousWork,a,'Both the submitted final edit and the preceding server snapshot remain recoverable');
  await assert.rejects(put(service,kind,1,state([a,b],'first')),{statusCode:409});
  const edited={...clone(b),snapshot:{text:'Another browser edited the independent draft'}};
  const stale=await put(service,kind,2,state([a,edited],'first'));
  assert.deepEqual(stale.state.items,[edited]);assert.deepEqual(stale.state.tombstones,[marker('first')]);assert.equal(stale.state.activeId,'');
  const omitted=await put(service,kind,3,state([],''));assert.deepEqual(omitted.state.items,[edited]);assert.deepEqual(omitted.state.tombstones,[marker('first')]);
  assert.deepEqual(await archived(dataDir,kind,'first'),deleted,'Old authoring never overwrites the deletion archive');
});

test('archive failure does not publish deletion or replace live authoring, and the same deletion can retry',async t=>{
  const {service,dataDir}=await fixture(t),a=work('source','Do not lose this content');await put(service,'image',0,state([a]));
  const archiveRoot=join(dataDir,'composer-work-archive');await writeFile(archiveRoot,'This fixture blocks the archive directory');
  const deleted={...a,deletedAt:date};await assert.rejects(put(service,'image',1,state([deleted],'')));
  assert.deepEqual((await get(service,'image')).state,state([a]));
  assert.deepEqual(JSON.parse(await readFile(join(dataDir,'composer-works.json'),'utf8')).collections.image.state,state([a]));
  await rm(archiveRoot);const retried=await put(service,'image',1,state([deleted],''));assert.deepEqual(retried.state.tombstones,[marker('source')]);
  assert.deepEqual(await archived(dataDir,'image','source'),deleted);
});

test('compact deletion merges preserve unsaved concurrent edits as an independent active recovery without reviving the deleted ID',()=>{
  const baseline=state([work('first','Committed authoring')]),local=clone(baseline);local.items[0].snapshot.text='Uncommitted work in the old browser';
  const remote=state([],'',[marker('first')]);
  const merged=mergeComposerWorks({baseline,local,remote,createId:()=> 'recovered'});
  assert.deepEqual(merged.state.tombstones,[marker('first')]);assert.equal(merged.state.items.length,1);
  assert.equal(merged.state.items[0].id,'recovered');assert.equal(merged.state.items[0].snapshot.text,'Uncommitted work in the old browser');
  assert.equal(merged.state.items[0].deletedAt,undefined);assert.equal(merged.state.activeId,'recovered');
  const repeated=mergeComposerWorks({baseline:remote,local:merged.state,remote,createId:()=>{throw new Error('No additional recovery should be manufactured');}});
  assert.deepEqual(repeated.state,merged.state);
  const unchanged=mergeComposerWorks({baseline,local:clone(baseline),remote});assert.deepEqual(unchanged.state,remote);
});

test('catalog publication failure leaves the previous collection live even after its deletion snapshot was archived',async t=>{
  const {service,dataDir}=await fixture(t),a=work('source','The committed source');await put(service,'radio',0,state([a]));
  const temporary=join(dataDir,'composer-works.json.tmp');await mkdir(temporary);
  const deleted={...a,deletedAt:date};await assert.rejects(put(service,'radio',1,state([deleted],'')));
  assert.deepEqual((await get(service,'radio')).state,state([a]));
  assert.deepEqual(JSON.parse(await readFile(join(dataDir,'composer-works.json'),'utf8')).collections.radio.state,state([a]));
  assert.deepEqual(await archived(dataDir,'radio','source'),deleted,'The recoverable snapshot was published before the catalog mutation');
  await rm(temporary,{recursive:true});const retried=await put(service,'radio',1,state([deleted],''));assert.equal(retried.revision,2);assert.deepEqual(retried.state.tombstones,[marker('source')]);
});

test('pending deletion keeps its exact snapshot through a competing update until the server can archive it',()=>{
  const baseline=state([work('first','Before the last edit'),work('second','Another draft')]),local=clone(baseline);
  local.items[0].snapshot.text='Unflushed edit before deletion';local.items[0].deletedAt=date;local.openIds=['second'];local.activeId='second';
  const remote=clone(baseline);remote.items[1].snapshot.text='A concurrent change to another work';
  const merged=mergeComposerWorks({baseline,local,remote});
  assert.equal(merged.state.items.find(row=>row.id==='first').snapshot.text,'Unflushed edit before deletion');
  assert.equal(merged.state.items.find(row=>row.id==='second').snapshot.text,'A concurrent change to another work');
});

test('a saved deletion ledger larger than the old catalog limit permits new and duplicate in a real composer session',async t=>{
  const {service}=await fixture(t),markers=Array.from({length:1500},(_,index)=>marker('old'+index));
  await put(service,'music',0,state([work('first','The working song')],'first',markers));
  const dom=new JSDOM('<main></main>',{url:'http://localhost/'}),root=dom.window.document.querySelector('main'),cache=new Map();
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  let author={text:''};const errors=[];
  const session=createComposerWorkSession({kind:'music',hasLegacyWork:false,storage:{getItem:key=>cache.get(key)||null,setItem:(key,value)=>cache.set(key,value)},
    store:{load:kind=>get(service,kind),save:(kind,{revision,state:value})=>put(service,kind,revision,value).catch(cause=>{throw Object.assign(cause,{status:cause.statusCode});})},
    getSnapshot:()=>author,applySnapshot:value=>{author=clone(value);},createSnapshot:()=>({text:'A new song'}),toast:(message,options)=>{if(options?.kind==='error')errors.push(message);}});
  root.innerHTML=session.render();t.after(()=>{session.unmount();dom.window.close();});await session.mount(root);
  assert.equal(await session.createWork(),true);await session.save();
  root.querySelector('[data-work-action=duplicate]').click();await settle();await session.save();
  assert.equal(session.getState().items.length,3);assert.equal(session.getState().tombstones.length,1500);assert.deepEqual(errors,[]);
  const saved=await get(service,'music');assert.equal(saved.state.items.length,3);assert.equal(saved.state.tombstones.length,1500);
});

test('compact markers retain explicit restore semantics and reject older deletion writes after a restore',async t=>{
  const {service}=await fixture(t),a=work('one','Restore this exact authoring'),deleted={...a,deletedAt:date};
  await put(service,'radio',0,state([deleted],''));
  const restored={...a,restoredAt:'2026-10-18T00:00:01.000Z'};
  const result=await put(service,'radio',1,state([restored]));assert.deepEqual(result.state,state([restored]));
  const stale=await put(service,'radio',2,state([deleted],''));assert.deepEqual(stale.state.items,[restored]);assert.equal(stale.state.tombstones,undefined);
});

test('two composer windows resolve a deletion/save race without reviving the ID or losing unsaved editing and other work',async t=>{
  const {service,dataDir}=await fixture(t),original=work('first','Original song');await put(service,'music',0,state([original]));
  function browser(){
    const dom=new JSDOM('<main></main>',{url:'http://localhost/'}),root=dom.window.document.querySelector('main'),cache=new Map();
    dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
    let author={text:''};
    const session=createComposerWorkSession({kind:'music',hasLegacyWork:false,storage:{getItem:key=>cache.get(key)||null,setItem:(key,value)=>cache.set(key,value)},
      store:{load:kind=>get(service,kind),save:(kind,{revision,state:value})=>put(service,kind,revision,value).catch(cause=>{throw Object.assign(cause,{status:cause.statusCode});})},
      getSnapshot:()=>author,applySnapshot:value=>{author=clone(value);},createSnapshot:()=>({text:'A different song from window A'})});
    root.innerHTML=session.render();t.after(()=>{session.unmount();dom.window.close();});
    return {root,session,edit:text=>{author={...author,text};session.capture();},get author(){return author;}};
  }
  const a=browser(),b=browser();await a.session.mount(a.root);await b.session.mount(b.root);
  b.edit('New lyrics typed in B before noticing A deleted the old song');
  a.root.querySelector('[data-work-action=open]').click();await settle();
  a.root.querySelector('[data-work-action=delete][data-work-id=first]').click();await settle();await a.session.flush();
  await a.session.createWork();await a.session.save();
  await b.session.save();
  const saved=await get(service,'music');assert.equal(saved.state.items.length,2);assert.deepEqual(saved.state.tombstones,[marker('first',saved.state.tombstones[0].deletedAt)]);
  assert.equal(saved.state.items.some(row=>row.id==='first'),false);assert.equal(saved.state.items.some(row=>row.snapshot.text==='A different song from window A'),true);
  const recovered=saved.state.items.find(row=>row.snapshot.text.startsWith('New lyrics typed in B'));
  assert.ok(recovered);assert.equal(recovered.id,b.session.getActiveId());assert.equal(recovered.deletedAt,undefined);assert.equal(b.author.text,recovered.snapshot.text);
  await b.session.save();assert.equal((await get(service,'music')).state.items.length,2,'Repeated saves do not manufacture additional recoveries');
  assert.equal((await archived(dataDir,'music','first')).snapshot.text,'Original song');
});
