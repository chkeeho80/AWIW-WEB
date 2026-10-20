import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {createComposerWorkSession} from '../src/composer-work-session.js';
import {mergeComposerWorks} from '../src/composer-work-merge.js';
import {setLocale} from '../src/i18n.js';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {createComposerWorksService} from '../backend/composer-works.mjs';
import {ensureDevelopmentDirectory} from '../tools/development-paths.mjs';

const clone=value=>structuredClone(value),date='2026-10-05T01:00:00.000Z';
const work=(id='one',text='Saved authoring',extra={})=>({id,title:id,snapshot:{draft:{text},jobIds:['immutable-output'],editor:{sourceId:'immutable-source'}},updatedAt:date,...extra});
const collection=(items=[work()],activeId=items.find(item=>!item.deletedAt)?.id||'')=>({items,openIds:activeId?[activeId]:[],activeId});
async function settle(){for(let i=0;i<15;i++)await tick();}
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
async function fixture(t,{initial=collection(),gate,kind='music'}={}){
  const base=await ensureDevelopmentDirectory(process.cwd(),'runs','external-review-stabilization-2026-10-20','stale-work-fixtures');
  const dataDir=await mkdtemp(join(base,'metadata-')),service=await createComposerWorksService({dataDir});
  const load=async()=>(await service.handle({method:'GET',path:'/api/composer/works/'+kind})).data;
  const save=async(revision,state)=>(await service.handle({method:'PUT',path:'/api/composer/works/'+kind,body:{revision,state}})).data;
  const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main'),records=new Map();
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  let server=await save(0,initial),author=clone(initial.items.find(item=>item.id===initial.activeId)?.snapshot||{draft:{text:''}}),writes=0,fail=false,busy=false;
  const cache={...clone(server),committed:clone(server),pending:false};records.set('awiw.composer.works.'+kind+'.v1',JSON.stringify(cache));
  const session=createComposerWorkSession({kind,hasLegacyWork:false,storage:{getItem:key=>records.get(key)||null,setItem:(key,value)=>records.set(key,value)},store:{load:async()=>{server=await load();return clone(server);},save:async(kind,{revision,state})=>{writes++;if(gate&&writes===1)await gate.promise;if(fail)throw new Error('Disk save failed');try{server=await save(revision,state);return clone(server);}catch(cause){throw Object.assign(cause,{status:cause.statusCode});}}},getSnapshot:()=>author,applySnapshot:async value=>{author=clone(value);},createSnapshot:()=>({draft:{text:''},jobIds:[]}),isBusy:()=>busy});
  root.innerHTML=session.render()+'<footer>'+session.renderSaveButton()+'</footer>';await session.mount(root);
  t.after(async()=>{gate?.resolve();await settle();session.unmount();dom.window.close();await service.close();assert.ok(resolve(dataDir).startsWith(resolve(base)+sep));await rm(dataDir,{recursive:true,force:true});});
  const action=async(name,id)=>{const el=root.querySelector(`[data-work-action="${name}"]${id?`[data-work-id="${id}"]`:''}`);assert.ok(el,name);el.click();await settle();await session.flush();await settle();};
  return {session,root,dom,action,records,archived:async id=>JSON.parse(await readFile(join(dataDir,'composer-work-archive',kind,createHash('sha256').update(id).digest('hex')+'.json'),'utf8')).work,edit:text=>{author.draft.text=text;session.capture();},external:async change=>{const state=clone(server.state);change(state);server=await save(server.revision,state);},get server(){return clone(server);},get writes(){return writes;},set fail(value){fail=value;},set busy(value){busy=value;session.paint();}};
}

test('legacy auto badges change only after confirmed manual save and return to auto after authoring edits',async t=>{
  const ui=await fixture(t);await ui.action('open');const list=ui.root.querySelector('[data-work-list]');assert.match(list.textContent,/Autosaved/);
  await ui.session.save();assert.equal(ui.server.state.items[0].saveKind,'manual');assert.match(list.textContent,/Saved manually/);assert.ok(ui.server.state.items[0].savedAt);
  const saved=clone(ui.server.state.items[0]);await ui.action('close','one');await ui.session.flush();assert.equal(ui.server.state.items[0].saveKind,'manual');
  await ui.action('choose','one');await ui.action('rename');const dialog=ui.root.querySelector('[data-work-rename]');dialog.querySelector('input').value='Renamed work';dialog.querySelector('form').dispatchEvent(new ui.dom.window.Event('submit',{bubbles:true,cancelable:true}));await settle();
  assert.equal(ui.server.state.items[0].saveKind,'manual');assert.equal(ui.server.state.items[0].savedAt,saved.savedAt);
  ui.edit('New authoring after manual save');assert.equal(ui.session.getState().items[0].saveKind,'auto');await ui.session.flush();assert.equal(ui.server.state.items[0].saveKind,'auto');assert.equal(ui.server.state.items[0].savedAt,undefined);
  assert.deepEqual(ui.server.state.items[0].snapshot.jobIds,saved.snapshot.jobIds);assert.deepEqual(ui.server.state.items[0].snapshot.editor,saved.snapshot.editor);
});

test('failed manual saves keep an auto badge and retry records manual only when storage succeeds',async t=>{
  const ui=await fixture(t);await ui.action('open');ui.fail=true;await assert.rejects(ui.session.save(),/Disk save failed/);
  assert.equal(ui.session.getState().items[0].saveKind,undefined);assert.match(ui.root.querySelector('[data-work-list]').textContent,/Autosaved/);assert.equal(ui.server.state.items[0].saveKind,undefined);
  ui.fail=false;await ui.session.recover();assert.equal(ui.server.state.items[0].saveKind,'manual');assert.equal(ui.session.getState().items[0].saveKind,'manual');
});

test('authoring changed during a manual write is subsequently autosaved without claiming a manual save for newer text',async t=>{
  const gate=deferred(),ui=await fixture(t,{gate});ui.edit('Text explicitly saved');const saving=ui.session.save();await settle();ui.edit('Newer text typed while disk writes');gate.resolve();await saving;
  assert.equal(ui.server.state.items.length,1);assert.equal(ui.server.state.items[0].snapshot.draft.text,'Newer text typed while disk writes');assert.equal(ui.server.state.items[0].saveKind,'auto');assert.equal(ui.server.state.items[0].savedAt,undefined);assert.equal(ui.writes,2);
});

test('deleting an active work closes its tab and archives exact source/output references before publishing a compact marker',async t=>{
  const ui=await fixture(t);await ui.session.save();const before=ui.session.getState().items[0].snapshot;await ui.action('open');await ui.action('delete','one');
  const deleted=await ui.archived('one');assert.equal(ui.session.hasCurrent(),false);assert.deepEqual(ui.server.state.openIds,[]);assert.ok(deleted.deletedAt);assert.deepEqual(deleted.snapshot,before);assert.equal(deleted.saveKind,'manual');
  assert.deepEqual(ui.server.state.items,[]);assert.deepEqual(ui.server.state.tombstones,[{id:'one',deletedAt:deleted.deletedAt}]);
  assert.equal(ui.root.querySelector('[data-work-action=choose][data-work-id=one]'),null);
  assert.equal(ui.root.querySelector('[data-work-action=toggle-deleted]'),null);
  assert.equal(ui.root.querySelector('[data-work-action=restore]'),null);
  await ui.action('open');assert.deepEqual(await ui.archived('one'),deleted);assert.equal(ui.session.getState().items.length,0);
});

test('saved-work search retains its input focus through writes and row deletion gives focus to the next usable control',async t=>{
  const ui=await fixture(t,{initial:collection([work('one'),work('two')])});await ui.action('open');const query=ui.root.querySelector('[data-work-query]');query.focus();query.value='one';query.dispatchEvent(new ui.dom.window.Event('input',{bubbles:true}));await ui.session.save();
  assert.equal(ui.root.querySelector('[data-work-query]'),query);assert.equal(ui.dom.window.document.activeElement,query);assert.equal(query.value,'one');assert.equal(ui.root.querySelectorAll('[data-saved-work]').length,1);
  const remove=ui.root.querySelector('[data-work-action=delete][data-work-id=one]');remove.focus();await ui.action('delete','one');assert.equal(ui.dom.window.document.activeElement,query);assert.equal(query.value,'one');
});

test('busy authoring blocks deletion, and deleting a selected work chooses another already-open work',async t=>{
  const initial=collection([work('one'),work('two'),work('deleted','Old',{deletedAt:'2026-10-05T02:00:00.000Z'})]);initial.openIds.push('two');
  const ui=await fixture(t,{initial});await ui.action('open');ui.busy=true;assert.equal(ui.root.querySelector('[data-work-action=delete]').disabled,true);await ui.action('delete','one');assert.equal(ui.server.revision,1);
  assert.equal(ui.root.querySelector('[data-work-action=restore]'),null);assert.equal(ui.session.getState().items.some(item=>item.id==='deleted'),false);assert.ok(ui.session.getState().tombstones.some(item=>item.id==='deleted'));
  ui.busy=false;await ui.action('delete','one');assert.equal(ui.session.getState().activeId,'two');assert.deepEqual(ui.session.getState().openIds,['two']);assert.equal(ui.session.hasCurrent(),true);
});

test('deleting a retained work frees an active-work slot without erasing any tombstone',async t=>{
  const items=Array.from({length:128},(_,index)=>work('work'+index)),ui=await fixture(t,{initial:collection(items,'work0')});await ui.action('open');await ui.action('delete','work0');assert.equal(await ui.session.createWork(),true);await ui.session.flush();
  assert.equal(ui.server.state.items.length,128);assert.ok(ui.server.state.tombstones.some(item=>item.id==='work0'));assert.deepEqual((await ui.archived('work0')).snapshot,items[0].snapshot);assert.equal(ui.server.state.items.filter(item=>!item.deletedAt).length,128);
});

test('delete-vs-stale-edit conflicts recover uncommitted authoring as an independent active work without reopening the deleted identity',()=>{
  const baseline=collection(),local=clone(baseline),remote=clone(baseline);local.items[0].snapshot.draft.text='Unsaved local edit';remote.items[0].deletedAt='2026-10-05T02:00:00.000Z';remote.openIds=[];remote.activeId='';
  const merged=mergeComposerWorks({baseline,local,remote,createId:()=> 'recovered'});assert.deepEqual(merged.state.openIds,['recovered']);assert.equal(merged.state.activeId,'recovered');assert.equal(merged.state.items.length,1);
  assert.deepEqual(merged.state.tombstones,[{id:'one',deletedAt:remote.items[0].deletedAt}]);assert.equal(merged.state.items[0].id,'recovered');assert.equal(merged.state.items[0].deletedAt,undefined);assert.equal(merged.state.items[0].snapshot.draft.text,'Unsaved local edit');assert.equal(merged.state.items[0].saveKind,'auto');
  const restored=clone(remote);delete restored.items[0].deletedAt;restored.items[0].restoredAt='2026-10-05T02:00:00.001Z';
  const mergedRestore=mergeComposerWorks({baseline:remote,local:restored,remote});assert.equal(mergedRestore.state.items[0].deletedAt,undefined);assert.equal(mergedRestore.state.items[0].restoredAt,restored.items[0].restoredAt);
  const deletedAgain=clone(remote);deletedAgain.items[0].deletedAt='2026-10-05T03:00:00.000Z';const reDeleted=mergeComposerWorks({baseline:remote,local:restored,remote:deletedAgain}).state;assert.deepEqual(reDeleted.items,[]);assert.deepEqual(reDeleted.tombstones,[{id:'one',deletedAt:deletedAgain.items[0].deletedAt}]);
});

test('a real session CAS conflict archives the deleted snapshot and keeps the late edit usable as a separate active recovery',async t=>{
  const ui=await fixture(t);ui.edit('Late local authoring');await ui.external(state=>{state.items[0].deletedAt='2026-10-05T02:00:00.000Z';state.openIds=[];state.activeId='';});await ui.session.flush();
  assert.equal(ui.session.hasCurrent(),true);assert.equal(ui.server.state.items.length,1);const recovered=ui.server.state.items[0];assert.notEqual(recovered.id,'one');assert.equal(recovered.deletedAt,undefined);assert.deepEqual(ui.server.state.openIds,[recovered.id]);assert.equal(ui.server.state.activeId,recovered.id);
  assert.deepEqual(ui.server.state.tombstones,[{id:'one',deletedAt:'2026-10-05T02:00:00.000Z'}]);assert.equal((await ui.archived('one')).snapshot.draft.text,'Saved authoring');assert.equal(recovered.snapshot.draft.text,'Late local authoring');
  await ui.action('open');assert.equal(ui.root.querySelectorAll('[data-work-action=choose]').length,1);assert.equal(ui.root.querySelector('[data-work-action=choose][data-work-id=one]'),null);assert.equal(ui.root.querySelector('[data-work-action=toggle-deleted]'),null);assert.equal(ui.root.querySelector('[data-work-action=restore]'),null);
});

test('a deleted local work remains deleted after remount and automatic retry never labels an auto draft as manual',async t=>{
  const ui=await fixture(t);ui.edit('Automatic draft');ui.fail=true;await assert.rejects(ui.session.flush(),/Disk save failed/);ui.fail=false;await ui.session.recover();assert.equal(ui.server.state.items[0].saveKind,'auto');
  await ui.action('open');await ui.action('delete','one');const before=clone(ui.server.state);ui.session.unmount();await ui.session.mount(ui.root);assert.equal(ui.session.hasCurrent(),false);assert.deepEqual(ui.session.getState(),before);
  await ui.action('open');assert.equal(ui.root.querySelectorAll('[data-work-action=choose]').length,0);assert.equal(ui.root.querySelector('[data-work-action=restore]'),null);assert.deepEqual(ui.server.state,before);
});

for(const kind of ['image','music','radio'])test(`${kind}: Open lists only active works and search cannot expose retained deleted work`,async t=>{
  const retained=work('deleted','Retained snapshot',{deletedAt:'2026-10-05T02:00:00.000Z'}),initial=collection([work('active'),retained],'active'),ui=await fixture(t,{kind,initial});
  const before=ui.server.state;await ui.action('open');
  assert.deepEqual([...ui.root.querySelectorAll('[data-saved-work]')].map(row=>row.dataset.savedWork),['active']);
  assert.equal(ui.root.querySelector('[data-work-action=toggle-deleted],[data-work-action=restore]'),null);
  const query=ui.root.querySelector('[data-work-query]');query.value='deleted';query.dispatchEvent(new ui.dom.window.Event('input',{bubbles:true}));
  assert.equal(ui.root.querySelectorAll('[data-saved-work]').length,0);
  assert.deepEqual(ui.server.state,before);assert.deepEqual(ui.server.state.items,[initial.items[0]]);assert.deepEqual((await ui.archived('deleted')).snapshot,retained.snapshot);assert.deepEqual(ui.server.state.tombstones,[{id:'deleted',deletedAt:retained.deletedAt}]);assert.equal(ui.writes,0);
});

test('a singleton matching a deleted saved work never imports a new live copy when its named-work cache is missing',async t=>{
  const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main'),deleted=work('one','Old singleton',{deletedAt:'2026-10-05T02:00:00.000Z'}),remote={revision:4,state:collection([deleted],'')};let writes=0;
  const compact={items:[],openIds:[],activeId:'',tombstones:[{id:deleted.id,deletedAt:deleted.deletedAt}]};
  const records=new Map(),session=createComposerWorkSession({kind:'music',hasLegacyWork:true,storage:{getItem:key=>records.get(key)||null,setItem:(key,value)=>records.set(key,value)},store:{load:async()=>clone(remote),save:async(kind,payload)=>{writes++;assert.equal(payload.revision,remote.revision);assert.deepEqual(payload.state,compact);return {revision:remote.revision+1,state:clone(compact)};}},getSnapshot:()=>clone(deleted.snapshot),applySnapshot:async()=>{assert.fail('Deleted work must not be applied');},createSnapshot:()=>({draft:{text:''}})});
  t.after(()=>{session.unmount();dom.window.close();});root.innerHTML=session.render();await session.mount(root);
  assert.equal(session.hasCurrent(),false);assert.deepEqual(session.getState(),compact);assert.equal(writes,1,'A legacy full deletion row is normalized to its acknowledged compact identity, without importing authoring');assert.equal(session.getSaveStatus().phase,'saved');
});

test('512 prior deletions do not consume active-work slots and new work keeps every deletion archive',async t=>{
  const items=Array.from({length:512},(_,index)=>work('deleted'+index,'Retained '+index,{deletedAt:'2026-10-05T02:00:00.000Z'})),ui=await fixture(t,{initial:collection(items,'')});
  assert.equal(await ui.session.createWork(),true);await ui.session.flush();assert.equal(ui.session.getState().items.length,1);assert.equal(ui.session.hasCurrent(),true);assert.equal(ui.server.state.tombstones.length,512);assert.deepEqual(new Set(ui.server.state.tombstones.map(item=>item.id)),new Set(items.map(item=>item.id)));
  for(const index of [0,255,511])assert.deepEqual((await ui.archived('deleted'+index)).snapshot,items[index].snapshot);
});

test('saved-work dates use the selected application language',async t=>{
  setLocale('ko');t.after(()=>setLocale('en'));const ui=await fixture(t);await ui.action('open');
  assert.equal(ui.root.querySelector('[data-work-list] time').textContent,new Date(date).toLocaleString('ko'));
});
