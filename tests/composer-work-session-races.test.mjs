import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createComposerWorkSession } from '../src/composer-work-session.js';

const key='awiw.composer.works.music.v1';
const clone=value=>structuredClone(value);
const empty=()=>({items:[],openIds:[],activeId:''});
const collection=(text,count=1)=>({
  items:Array.from({length:count},(_,index)=>({id:'work'+index,title:'Work '+index,snapshot:{text:index?text+' '+index:text},updatedAt:'2026-10-04T00:00:00Z'})),
  openIds:['work0'],activeId:'work0',
});
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
async function settle(){for(let i=0;i<8;i++)await tick();}

function fixture(t,{remote={revision:0,state:empty()},loadGate,applyGate,cacheRecord}={}){
  const dom=new JSDOM('<main></main>',{url:'http://localhost/'}),root=dom.window.document.querySelector('main'),cache=new Map(),notices=[];
  if(cacheRecord)cache.set(key,JSON.stringify(cacheRecord));
  let author={text:'legacy authoring'},server=clone(remote);
  const store={
    load:async()=>loadGate?loadGate.promise:clone(server),
    save:async(kind,{revision,state})=>{
      if(revision!==server.revision)throw Object.assign(new Error('Changed in another window'),{status:409});
      assert.ok(!state.activeId||state.openIds.includes(state.activeId),'A saved active work must remain open');
      server={revision:revision+1,state:clone(state)};return clone(server);
    },
  };
  const session=createComposerWorkSession({kind:'music',store,storage:{getItem:name=>cache.get(name)||null,setItem:(name,value)=>cache.set(name,value)},
    getSnapshot:()=>author,applySnapshot:async value=>{
      author=value;root.querySelector('[data-author-text]').value=value.text;
      if(applyGate&&value.text===applyGate.text)await applyGate.promise;
      // Domain catalog/AI refresh completes before its applySnapshot promise.
      session.capture();
    },createSnapshot:()=>({text:''}),toast:value=>notices.push(value)});
  root.innerHTML=session.render()+'<textarea data-author-text></textarea><footer>'+session.renderSaveButton()+'</footer>';
  root.querySelector('[data-author-text]').value=author.text;
  root.addEventListener('input',event=>{if(event.target.matches('[data-author-text]')){author={text:event.target.value};session.capture();}});
  t.after(async()=>{loadGate?.resolve(clone(server));applyGate?.resolve();await settle();session.unmount();dom.window.close();});
  return {session,root,notices,mount:()=>session.mount(root),edit:text=>{const input=root.querySelector('[data-author-text]');input.value=text;input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));},get author(){return author;},get server(){return clone(server);},get cached(){return JSON.parse(cache.get(key));}};
}

test('Saving an unchanged work does not prevent a later edit from reaching durable storage',async t=>{
  const ui=fixture(t);await ui.mount();await ui.session.save();
  ui.edit('A later manual edit');await ui.session.save();
  assert.equal(ui.server.state.items[0].snapshot.text,'A later manual edit');
  assert.equal(ui.cached.state.items[0].snapshot.text,'A later manual edit');assert.equal(ui.cached.pending,false);
  assert.equal(ui.root.querySelector('[data-work-save-status]').hidden,true);
});

test('Typing during first remote recovery preserves the new draft and the existing server work',async t=>{
  const remote={revision:7,state:collection('Existing named draft')},loadGate=deferred(),ui=fixture(t,{remote,loadGate});
  const mounting=ui.mount();await settle();ui.edit('Words typed while recovery is pending');loadGate.resolve(clone(remote));await mounting;
  assert.equal(ui.author.text,'Words typed while recovery is pending');
  assert.ok(ui.cached.state.items.some(item=>item.snapshot.text==='Words typed while recovery is pending'));
  assert.ok(ui.server.state.items.some(item=>item.snapshot.text==='Existing named draft'));
});

test('A remote load completing after navigation cannot replace a newly imported authoring draft',async t=>{
  const remote={revision:7,state:collection('Existing named draft')},loadGate=deferred(),ui=fixture(t,{remote,loadGate});
  const mounting=ui.mount();await settle();ui.session.unmount();ui.edit('Asset imported after leaving the composer');loadGate.resolve(clone(remote));await mounting;
  assert.equal(ui.author.text,'Asset imported after leaving the composer');
  assert.ok(ui.cached.state.items.some(item=>item.snapshot.text==='Asset imported after leaving the composer'));
  assert.ok(ui.server.state.items.some(item=>item.snapshot.text==='Existing named draft'));
});

test('Closing the final tab at the retained-work limit retains its authoring and returns to no current work',async t=>{
  const remote={revision:10,state:collection('Retained authoring',128)},ui=fixture(t,{remote,cacheRecord:{...remote,pending:false}});await ui.mount();
  ui.edit('Latest authoring before closing');
  ui.root.querySelector('[data-work-action=close]').click();await settle();
  const state=ui.session.getState();assert.equal(state.items.length,128);assert.deepEqual(state.openIds,[]);assert.equal(state.activeId,'');assert.equal(ui.session.hasCurrent(),false);
  ui.edit('A hidden stale form cannot become a new work');await ui.session.save();
  assert.equal(ui.server.state.items.find(item=>item.id==='work0').snapshot.text,'Latest authoring before closing');assert.equal(ui.cached.pending,false);
  assert.equal(await ui.session.createWork(),false);assert.equal(ui.session.getState().items.length,128);assert.deepEqual(ui.session.getState().openIds,[]);
  ui.session.unmount();await ui.mount();assert.equal(ui.session.hasCurrent(),false);assert.deepEqual(ui.session.getState().openIds,[]);
  ui.root.querySelector('[data-work-action=open]').click();await settle();ui.root.querySelector('[data-work-action=choose][data-work-id=work0]').click();await settle();
  assert.equal(ui.session.hasCurrent(),true);assert.equal(ui.author.text,'Latest authoring before closing');assert.equal(ui.session.getState().items.length,128);
});

test('Typing while a tab restores its catalog is captured after the transition and reaches server storage',async t=>{
  const state=collection('First named draft',2);state.items[1].snapshot.text='Second named draft';state.openIds.push('work1');
  const remote={revision:4,state},applyGate={...deferred(),text:'Second named draft'},ui=fixture(t,{remote,applyGate,cacheRecord:{...remote,pending:false}});await ui.mount();
  ui.root.querySelector('[data-work-action=activate][data-work-id=work1]').click();await settle();assert.equal(ui.author.text,'Second named draft');
  ui.edit('New dialogue typed before catalog recovery ends');applyGate.resolve();await settle();
  assert.equal(ui.author.text,'New dialogue typed before catalog recovery ends');
  assert.equal(ui.cached.state.items.find(item=>item.id==='work1').snapshot.text,'New dialogue typed before catalog recovery ends');
  await ui.session.flush();assert.equal(ui.server.state.items.find(item=>item.id==='work1').snapshot.text,'New dialogue typed before catalog recovery ends');assert.equal(ui.cached.pending,false);
});

test('Typing while remote authoring restores survives its final refresh and is saved with that work',async t=>{
  const remote={revision:7,state:collection('Existing named draft')},applyGate={...deferred(),text:'Existing named draft'},ui=fixture(t,{remote,applyGate});
  const mounting=ui.mount();await settle();assert.equal(ui.author.text,'Existing named draft');
  ui.edit('The latest words typed while AI readiness is restored');applyGate.resolve();await mounting;
  assert.equal(ui.author.text,'The latest words typed while AI readiness is restored');
  assert.equal(ui.cached.state.items[0].snapshot.text,'The latest words typed while AI readiness is restored');
  assert.equal(ui.server.state.items[0].snapshot.text,'The latest words typed while AI readiness is restored');assert.equal(ui.cached.pending,false);
});
