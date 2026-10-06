import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createComposerWorkSession } from '../src/composer-work-session.js';

const key='awiw.composer.works.music.v1';
const clone=value=>structuredClone(value);
const work=(id,text,extra={})=>({id,title:id,snapshot:{text,...extra},updatedAt:'2026-10-04T00:00:00Z'});
const state=(items,activeId=items[0]?.id||'')=>({items,openIds:activeId?[activeId]:[],activeId});
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
async function settle(){for(let i=0;i<8;i++)await tick();}

function fixture(t,{remote={revision:1,state:state([work('first','Saved lyrics')])},cacheRecord,cache=new Map(),saveGate,loadGate,applyGate,hasLegacyWork=true}={}){
  const dom=new JSDOM('<main></main>',{url:'http://localhost/'}),root=dom.window.document.querySelector('main');
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  if(cacheRecord)cache.set(key,JSON.stringify(cacheRecord));
  let server=clone(remote),author={text:'Legacy singleton lyrics'},saveCalls=0,loadCalls=0,rejectWrites=false,offline=false,applyingCount=0,maxApplying=0;
  const notices=[],storage={getItem:name=>cache.get(name)||null,setItem:(name,value)=>cache.set(name,value)};
  const store={
    load:async()=>{loadCalls++;if(loadGate&&loadCalls===loadGate.call)await loadGate.promise;if(offline)throw new Error('Server is offline');return clone(server);},
    save:async(kind,{revision,state:next})=>{
      saveCalls++;if(saveGate&&saveCalls===saveGate.call)await saveGate.promise;
      if(offline)throw new Error('Server is offline');
      if(rejectWrites||revision!==server.revision)throw Object.assign(new Error('Changed in another window'),{status:409});
      server={revision:server.revision+1,state:clone(next)};return clone(server);
    },
  };
  const session=createComposerWorkSession({kind:'music',storage,store,hasLegacyWork,getSnapshot:()=>author,applySnapshot:async value=>{
    applyingCount++;maxApplying=Math.max(maxApplying,applyingCount);
    try{author=value;root.querySelector('textarea').value=value.text;if(applyGate&&value.text===applyGate.text)await applyGate.promise;session.capture();}
    finally{applyingCount--;}
  },createSnapshot:()=>({text:''}),toast:message=>notices.push(message)});
  root.innerHTML=session.render()+'<textarea></textarea><footer>'+session.renderSaveButton()+'</footer>';
  root.querySelector('textarea').value=author.text;
  root.addEventListener('input',event=>{if(event.target.matches('textarea')){author={...author,text:event.target.value};session.capture();}});
  t.after(async()=>{saveGate?.resolve();loadGate?.resolve();applyGate?.resolve();await settle();session.unmount();dom.window.close();});
  return {session,root,cache,notices,mount:()=>session.mount(root),
    edit:text=>{root.querySelector('textarea').value=text;root.querySelector('textarea').dispatchEvent(new dom.window.Event('input',{bubbles:true}));},
    uncapturedEdit:text=>{author={...author,text};},
    external:change=>{const next=clone(server.state);change(next);server={revision:server.revision+1,state:next};},
    set rejectWrites(value){rejectWrites=value;},set offline(value){offline=value;},
    get server(){return clone(server);},get cached(){return JSON.parse(cache.get(key));},get author(){return clone(author);},get saveCalls(){return saveCalls;},get maxApplying(){return maxApplying;}};
}

test('an old pending cache recovers both same-ID versions and does not duplicate them on the next startup',async t=>{
  const local=state([work('first','Browser lyrics',{jobIds:['local-output']})]),remote={revision:5,state:state([work('first','Server lyrics',{jobIds:['remote-output']})])};
  const ui=fixture(t,{remote,cacheRecord:{revision:3,state:local,pending:true}});await ui.mount();
  const saved=ui.server.state.items;
  assert.equal(saved.length,2);assert.deepEqual(saved.find(item=>item.id==='first').snapshot,{text:'Server lyrics',jobIds:['remote-output']});
  const recovered=saved.find(item=>item.id!=='first');assert.deepEqual(recovered.snapshot,{text:'Browser lyrics',jobIds:['local-output']});assert.match(recovered.title,/recovered/);
  assert.equal(ui.author.text,'Browser lyrics');assert.equal(ui.session.getState().activeId,recovered.id);assert.equal(ui.cached.pending,false);assert.deepEqual(ui.cached.committed,ui.server);
  assert.equal(ui.session.getSaveStatus().phase,'recovered');
  assert.equal(ui.root.querySelector('[data-work-action=save]').getAttribute('aria-label'),'Save work');
  assert.match(ui.root.querySelector('[data-work-save-status] img').getAttribute('src'),/circle-info\.svg$/);
  ui.session.unmount();const next=fixture(t,{remote:ui.server,cache:ui.cache});await next.mount();assert.equal(next.server.state.items.length,2);assert.equal(next.author.text,'Browser lyrics');
});

test('eager controller merges edits to different works with the latest backend when first visited',async t=>{
  const baseline={revision:2,state:state([work('first','Original first'),work('second','Original second')])};
  const ui=fixture(t,{remote:baseline,cacheRecord:{...baseline,pending:false,committed:baseline}});await ui.session.restoreLocal();
  ui.external(value=>{value.items[1].snapshot.text='Other window second';value.items.push(work('third','Other window new work'));});
  ui.edit('My first work before visiting');await ui.mount();
  assert.equal(ui.server.state.items.length,3);assert.equal(ui.server.state.items.find(item=>item.id==='first').snapshot.text,'My first work before visiting');
  assert.equal(ui.server.state.items.find(item=>item.id==='second').snapshot.text,'Other window second');assert.equal(ui.server.state.items.find(item=>item.id==='third').snapshot.text,'Other window new work');
  assert.equal(ui.session.getSaveStatus().recoveredCount,0);assert.equal(ui.cached.pending,false);
});

test('a clean constructor-time cache adopts a newer remote version without manufacturing a recovered copy',async t=>{
  const baseline={revision:2,state:state([work('first','Old saved version')])},ui=fixture(t,{remote:baseline,cacheRecord:{...baseline,pending:false}});await ui.session.restoreLocal();
  ui.external(value=>{value.items[0].snapshot.text='Latest saved version';});await ui.mount();
  assert.equal(ui.author.text,'Latest saved version');assert.equal(ui.server.state.items.length,1);assert.equal(ui.cached.pending,false);assert.equal(ui.session.getSaveStatus().recoveredCount,0);
});

test('a timestamp-only pending cache uses the remote authoring version without a duplicate',async t=>{
  const baseline={revision:2,state:state([work('first','Committed lyrics')])},local=clone(baseline.state);local.items[0].updatedAt='2026-10-04T01:00:00Z';
  const remote={revision:3,state:state([work('first','Remote edit')])},ui=fixture(t,{remote,cacheRecord:{revision:2,state:local,pending:true,committed:baseline}});await ui.mount();
  assert.equal(ui.author.text,'Remote edit');assert.equal(ui.server.state.items.length,1);assert.equal(ui.cached.pending,false);
});

test('first named-work recovery retains an existing singleton draft even without new input',async t=>{
  const ui=fixture(t,{hasLegacyWork:true});await ui.mount();
  assert.equal(ui.author.text,'Saved lyrics');assert.ok(ui.server.state.items.some(item=>item.snapshot.text==='Legacy singleton lyrics'));
  assert.ok(ui.server.state.items.some(item=>item.snapshot.text==='Saved lyrics'));assert.equal(ui.cached.pending,false);
});

test('a fresh browser with no saved singleton adopts backend works without creating a blank import',async t=>{
  const ui=fixture(t,{hasLegacyWork:false});await ui.mount();
  assert.equal(ui.author.text,'Saved lyrics');assert.equal(ui.server.state.items.length,1);assert.equal(ui.cached.state.items.length,1);assert.equal(ui.cached.pending,false);
});

test('a stale hidden form cannot manufacture a work while an empty adapter loads, and explicit imports retain their snapshot',async t=>{
  const loadGate={...deferred(),call:1},ui=fixture(t,{loadGate,hasLegacyWork:false});const mounting=ui.mount();await settle();
  ui.edit('Brand new draft while backend loads');loadGate.resolve();await mounting;
  assert.equal(ui.author.text,'Saved lyrics');assert.equal(ui.server.state.items.length,1);assert.equal(ui.server.state.items[0].snapshot.text,'Saved lyrics');
  assert.equal(await ui.session.createWork({snapshot:{text:'Explicitly imported authoring'}}),true);await ui.session.save();
  assert.equal(ui.author.text,'Explicitly imported authoring');assert.equal(ui.server.state.items.length,2);assert.ok(ui.server.state.items.some(item=>item.snapshot.text==='Saved lyrics'));
});

test('a clean stale tab cache honors remote tab closures while retaining all saved work snapshots',async t=>{
  const baseline={revision:2,state:state([work('first','First lyrics'),work('second','Second lyrics')])};baseline.state.openIds.push('second');
  const ui=fixture(t,{remote:baseline,cacheRecord:{...baseline,pending:false,committed:baseline}});await ui.session.restoreLocal();ui.external(value=>{value.openIds=['second'];value.activeId='second';});await ui.mount();
  assert.equal(ui.author.text,'Second lyrics');assert.deepEqual(ui.cached.state.openIds,['second']);assert.equal(ui.cached.state.items.length,2);assert.equal(ui.cached.pending,false);
});

test('uncaptured input during the initial GET remains active and survives recovery',async t=>{
  const loadGate={...deferred(),call:1},ui=fixture(t,{loadGate});const mounting=ui.mount();await settle();
  ui.uncapturedEdit('Typed without adapter capture');loadGate.resolve();await mounting;
  assert.equal(ui.author.text,'Typed without adapter capture');assert.equal(ui.server.state.items.find(item=>item.id===ui.server.state.activeId).snapshot.text,'Typed without adapter capture');
  assert.ok(ui.server.state.items.some(item=>item.snapshot.text==='Saved lyrics'));
});

test('CAS retry preserves edits captured while both the write and conflict GET are pending',async t=>{
  const baseline={revision:2,state:state([work('first','Committed lyrics')])},saveGate={...deferred(),call:1},loadGate={...deferred(),call:2};
  const ui=fixture(t,{remote:baseline,cacheRecord:{...baseline,pending:false,committed:baseline},saveGate,loadGate});await ui.mount();
  ui.edit('First pending edit');const saving=ui.session.save();await settle();ui.external(value=>{value.items[0].snapshot.text='Other window edit';});
  ui.edit('Latest while PUT waits');saveGate.resolve();await settle();ui.edit('Latest while conflict GET waits');loadGate.resolve();await saving;
  assert.ok(ui.server.state.items.some(item=>item.snapshot.text==='Other window edit'));assert.ok(ui.server.state.items.some(item=>item.snapshot.text==='Latest while conflict GET waits'));
  assert.equal(ui.author.text,'Latest while conflict GET waits');assert.equal(ui.cached.pending,false);assert.equal(ui.saveCalls,2);
});

test('repeated contention is bounded, keeps pending data, and exposes details only in an actionable dialog',async t=>{
  const baseline={revision:2,state:state([work('first','Committed lyrics')])},ui=fixture(t,{remote:baseline,cacheRecord:{...baseline,pending:false,committed:baseline}});await ui.mount();
  ui.rejectWrites=true;ui.edit('Must remain recoverable');await assert.rejects(ui.session.save(),/Changed in another window/);
  assert.equal(ui.saveCalls,4);assert.equal(ui.cached.pending,true);assert.equal(ui.author.text,'Must remain recoverable');
  const status=ui.root.querySelector('[data-work-save-status]');assert.equal(status.hidden,false);assert.equal(status.dataset.phase,'error');assert.equal(status.textContent.trim(),'');assert.equal(ui.root.querySelector('footer').textContent.trim(),'');
  assert.equal(ui.root.querySelector('[data-work-action=save]').getAttribute('aria-label'),'Save work');
  assert.match(status.querySelector('img').getAttribute('src'),/circle-alert\.svg$/);
  status.click();await settle();const dialog=ui.root.querySelector('[data-work-recovery]');assert.equal(dialog.open,true);assert.match(dialog.querySelector('[data-work-save-message]').textContent,/Changed in another window/);assert.equal(dialog.querySelector('[data-work-action=retry]').disabled,false);
  ui.rejectWrites=false;dialog.querySelector('[data-work-action=retry]').click();await settle();assert.equal(ui.cached.pending,false);assert.equal(ui.server.state.items[0].snapshot.text,'Must remain recoverable');assert.equal(ui.session.getSaveStatus().phase,'saved');
});

test('an oversized merge preserves both collections without writing over either source',async t=>{
  const remote={revision:3,state:state(Array.from({length:128},(_,index)=>work('saved'+index,'Remote '+index)))},local=state([work('local','Local retained draft')]);
  const ui=fixture(t,{remote,cacheRecord:{revision:2,state:local,pending:true}});await ui.mount();
  assert.equal(ui.saveCalls,0);assert.equal(ui.server.state.items.length,128);assert.equal(ui.cached.state.items[0].snapshot.text,'Local retained draft');assert.equal(ui.cached.pending,true);
  assert.match(ui.session.getSaveStatus().message,/too many saved works/);assert.equal(ui.root.querySelector('[data-work-save-status]').textContent.trim(),'');
});

test('typed text is already recoverable if the browser reloads before a tab catalog finishes restoring',async t=>{
  const baseline={revision:2,state:state([work('first','First lyrics'),work('second','Second lyrics')])};baseline.state.openIds.push('second');
  const applyGate={...deferred(),text:'Second lyrics'},ui=fixture(t,{remote:baseline,cacheRecord:{...baseline,pending:false,committed:baseline},applyGate});await ui.mount();
  ui.root.querySelector('[data-work-action=activate][data-work-id=second]').click();await settle();ui.edit('Typed before catalog completes');
  assert.equal(ui.cached.state.activeId,'second');assert.equal(ui.cached.state.items.find(item=>item.id==='second').snapshot.text,'Typed before catalog completes');
  const reloaded=fixture(t,{remote:ui.server,cache:new Map(ui.cache)});await reloaded.mount();assert.equal(reloaded.author.text,'Typed before catalog completes');assert.ok(reloaded.server.state.items.some(item=>item.snapshot.text==='Typed before catalog completes'));
  applyGate.resolve();await settle();
});

test('conflict recovery waits for an already-started asynchronous tab restore before applying authoring',async t=>{
  const baseline={revision:2,state:state([work('first','First lyrics'),work('second','Second lyrics')])};baseline.state.openIds.push('second');
  const saveGate={...deferred(),call:1},applyGate={...deferred(),text:'Second lyrics'},ui=fixture(t,{remote:baseline,cacheRecord:{...baseline,pending:false,committed:baseline},saveGate,applyGate});await ui.mount();
  ui.edit('Local first');const saving=ui.session.save();await settle();ui.root.querySelector('[data-work-action=activate][data-work-id=second]').click();await settle();
  ui.external(value=>{value.items[0].snapshot.text='Remote first';value.items[1].snapshot.text='Remote second';});saveGate.resolve();await settle();
  ui.edit('Typed into restoring second');assert.equal(ui.maxApplying,1);applyGate.resolve();await saving;
  assert.equal(ui.maxApplying,1);assert.equal(ui.author.text,'Typed into restoring second');assert.ok(ui.server.state.items.some(item=>item.snapshot.text==='Remote second'));assert.ok(ui.server.state.items.some(item=>item.snapshot.text==='Typed into restoring second'));assert.equal(ui.cached.pending,false);
});

test('fresh empty sessions remain empty through save and remount until an explicit new work',async t=>{
  const remote={revision:0,state:state([])},ui=fixture(t,{remote,hasLegacyWork:false});await ui.mount();
  assert.equal(ui.session.hasCurrent(),false);assert.deepEqual(ui.session.getState(),remote.state);assert.equal(ui.saveCalls,0);
  assert.equal(ui.root.querySelector('[data-work-action=rename]'),null);assert.equal(ui.root.querySelector('[data-work-action=duplicate]'),null);
  ui.edit('An inactive domain value');await ui.session.save();assert.equal(ui.saveCalls,0);assert.deepEqual(ui.server,remote);
  ui.session.unmount();const reloaded=fixture(t,{remote:ui.server,cache:ui.cache,hasLegacyWork:false});await reloaded.mount();
  assert.equal(reloaded.session.hasCurrent(),false);assert.equal(reloaded.saveCalls,0);
  assert.equal(await reloaded.session.createWork(),true);await reloaded.session.save();
  assert.equal(reloaded.session.getState().items.length,1);assert.equal(reloaded.author.text,'');assert.equal(reloaded.server.state.openIds.length,1);
  assert.ok(reloaded.root.querySelector('[data-work-action=rename]'));assert.ok(reloaded.root.querySelector('[data-work-action=duplicate]'));
});

test('an existing legacy draft stays active against an empty server rather than losing its authoring entry',async t=>{
  const ui=fixture(t,{remote:{revision:0,state:state([])},hasLegacyWork:true});await ui.mount();
  assert.equal(ui.session.hasCurrent(),true);assert.equal(ui.server.state.items.length,1);assert.equal(ui.server.state.items[0].snapshot.text,'Legacy singleton lyrics');
  ui.edit('Edited retained legacy');await ui.session.save();assert.equal(ui.server.state.items[0].snapshot.text,'Edited retained legacy');
});

test('a singleton already present in saved works does not create a duplicate migration when its tab cache is absent',async t=>{
  for(const activeId of ['saved','']){
    const remote={revision:3,state:state([work('saved','Legacy singleton lyrics')],activeId)},ui=fixture(t,{remote,hasLegacyWork:true});await ui.mount();
    assert.equal(ui.server.state.items.length,1);assert.equal(ui.saveCalls,0);assert.deepEqual(ui.session.getState(),remote.state);assert.equal(ui.cached.pending,false);
    assert.equal(ui.session.hasCurrent(),Boolean(activeId));
  }
});

test('a unique legacy singleton stays active while unrelated saved works remain closed',async t=>{
  const ui=fixture(t,{remote:{revision:3,state:state([work('saved','Unrelated saved authoring')],'')},hasLegacyWork:true});await ui.mount();
  assert.equal(ui.session.hasCurrent(),true);assert.equal(ui.author.text,'Legacy singleton lyrics');assert.equal(ui.server.state.items.length,2);assert.equal(ui.server.state.openIds.length,1);
  assert.equal(ui.server.state.items.find(item=>item.id==='saved').snapshot.text,'Unrelated saved authoring');assert.notEqual(ui.server.state.activeId,'saved');
});

test('a clean open cache adopts a remote all-closed collection without manufacturing or applying a blank work',async t=>{
  const baseline={revision:2,state:state([work('first','Original authoring')])},remote={revision:3,state:state([work('first','Remote retained authoring')],'')};
  const ui=fixture(t,{remote,cacheRecord:{...baseline,pending:false,committed:baseline}});await ui.mount();
  assert.equal(ui.session.hasCurrent(),false);assert.deepEqual(ui.session.getState().openIds,[]);assert.equal(ui.session.getState().activeId,'');assert.equal(ui.saveCalls,0);
  assert.equal(ui.cached.state.items.length,1);assert.equal(ui.cached.state.items[0].snapshot.text,'Remote retained authoring');assert.equal(ui.cached.pending,false);
  const fresh=fixture(t,{remote,hasLegacyWork:false});await fresh.mount();assert.equal(fresh.session.hasCurrent(),false);assert.equal(fresh.saveCalls,0);assert.equal(fresh.cached.state.items.length,1);
});

test('a locally closed final tab stays closed through CAS recovery while both conflicting authoring versions survive',async t=>{
  const baseline={revision:2,state:state([work('first','Committed authoring')])},saveGate={...deferred(),call:1};
  const ui=fixture(t,{remote:baseline,cacheRecord:{...baseline,pending:false,committed:baseline},saveGate});await ui.mount();
  ui.edit('Local edits before closing');ui.root.querySelector('[data-work-action=close]').click();await settle();assert.equal(ui.session.hasCurrent(),false);
  const saving=ui.session.save();await settle();ui.external(value=>{value.items[0].snapshot.text='Remote authoring edits';});saveGate.resolve();await saving;
  assert.equal(ui.session.hasCurrent(),false);assert.deepEqual(ui.server.state.openIds,[]);assert.equal(ui.server.state.activeId,'');
  assert.deepEqual(ui.server.state.items.map(item=>item.snapshot.text).sort(),['Local edits before closing','Remote authoring edits']);assert.equal(ui.cached.pending,false);
  ui.session.unmount();const reloaded=fixture(t,{remote:ui.server,cache:ui.cache});await reloaded.mount();assert.equal(reloaded.session.hasCurrent(),false);assert.equal(reloaded.server.state.items.length,2);
});

test('a failed explicit creation from an empty workspace rolls back its temporary tab and preserves saved works',async t=>{
  const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main'),records=new Map(),retained=state([work('saved','Saved authoring')],'');
  records.set(key,JSON.stringify({revision:1,state:retained,pending:false}));
  const session=createComposerWorkSession({kind:'music',storage:{getItem:name=>records.get(name)||null,setItem:(name,value)=>records.set(name,value)},hasLegacyWork:false,getSnapshot:()=>({text:'Inactive data'}),applySnapshot:async()=>{throw new Error('Catalog restore failed');},createSnapshot:()=>({text:''})});
  root.innerHTML=session.render();await session.mount(root);t.after(()=>{session.unmount();dom.window.close();});
  await assert.rejects(session.createWork(),/Catalog restore failed/);assert.equal(session.hasCurrent(),false);assert.deepEqual(session.getState(),retained);assert.deepEqual(JSON.parse(records.get(key)).state,retained);
});
