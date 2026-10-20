import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createComposerWorkSession } from '../src/composer-work-session.js';
import { renderComposerWorkbar, paintComposerWorkbar, renderWorkMode } from '../src/composer-workbar.js';

const flush=async()=>{for(let i=0;i<8;i++)await tick();};
const storage=()=>{const map=new Map();return {getItem:key=>map.get(key)||null,setItem:(key,value)=>map.set(key,value)};};
async function fixture(t,{cache=storage(),store,busy=()=>false}={}) {
  const dom=new JSDOM('<main></main>',{url:'http://localhost/'}),root=dom.window.document.querySelector('main');
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  let data={draft:{text:'legacy authoring',seed:42}},applied=0;
  const notices=[],feedback=[];
  const session=createComposerWorkSession({kind:'music',storage:cache,store,getSnapshot:()=>data,applySnapshot:value=>{data=value;applied++;},createSnapshot:()=>({draft:{text:'',seed:42}}),duplicateSnapshot:value=>({...value,jobIds:[]}),isBusy:busy,toast:(message,options)=>{notices.push(message);feedback.push({message,...options});}});
  root.innerHTML=session.render()+'<footer>'+session.renderSaveButton()+'</footer>';
  await session.mount(root);t.after(()=>{session.unmount();dom.window.close();});
  const click=async(action,id)=>{root.querySelector(`[data-work-action="${action}"]${id?`[data-work-id="${id}"]`:''}`).click();await flush();};
  return {session,root,cache,notices,feedback,click,get data(){return data;},set data(value){data=value;},get applied(){return applied;}};
}
test('legacy work is retained, multiple authoring drafts restore independently after remount',async t=>{
  const first=await fixture(t),legacyId=first.session.getState().activeId;
  assert.equal(first.applied,0);await first.click('new');
  const secondId=first.session.getState().activeId;assert.notEqual(secondId,legacyId);
  first.data={draft:{text:'second work',seed:42}};first.session.capture();await first.session.save();
  await first.click('activate',legacyId);assert.equal(first.data.draft.text,'legacy authoring');
  await first.click('activate',secondId);assert.equal(first.data.draft.text,'second work');
  first.session.unmount();const recovered=await fixture(t,{cache:first.cache});
  assert.equal(recovered.data.draft.text,'second work');assert.equal(recovered.session.getState().items.length,2);
});
test('closing and reopening a tab preserves data, duplicate is independent and busy switching is blocked',async t=>{
  let busy=false;const ui=await fixture(t,{busy:()=>busy}),firstId=ui.session.getState().activeId;
  for(const [action,glyph] of [['new','plus'],['open','folder-open'],['rename','pencil'],['duplicate','copy']]){const control=ui.root.querySelector(`[data-work-action="${action}"]`);assert.ok(control.classList.contains('composer-control-bare'));assert.equal(control.style.getPropertyValue('--composer-control-icon'),`url('/public/icons/${glyph}.svg')`);assert.equal(control.querySelector('img').getAttribute('src'),`/public/icons/${glyph}.svg`);}
  await ui.click('duplicate');assert.equal(ui.session.getState().items.length,2);
  const copyId=ui.session.getState().activeId;ui.data={draft:{text:'copy changed',seed:99}};ui.session.capture();
  await ui.click('close',copyId);assert.equal(ui.session.getState().activeId,firstId);assert.equal(ui.session.getState().items.length,2);
  await ui.click('open');assert.equal(ui.root.querySelectorAll('[data-work-action=choose]').length,2);
  await ui.click('choose',copyId);assert.equal(ui.data.draft.text,'copy changed');
  busy=true;ui.session.paint();assert.equal(ui.root.querySelector(`[data-work-id="${firstId}"]`).disabled,true);
  await ui.click('activate',firstId);assert.equal(ui.session.getState().activeId,copyId);
});
test('CAS conflict keeps local changes and shows a save error rather than claiming success',async t=>{
  const store={load:async()=>({revision:0,state:{items:[],openIds:[],activeId:''}}),save:async(kind,{revision,state})=>{if(revision)throw Object.assign(new Error('Changed elsewhere'),{status:409});return {revision:1,state};}};
  const ui=await fixture(t,{store});ui.data={draft:{text:'never lose this'}};ui.session.capture();
  await assert.rejects(ui.session.save(),/Changed elsewhere/);
  assert.equal(ui.session.getState().items[0].snapshot.draft.text,'never lose this');
  assert.equal(ui.root.querySelector('[data-work-save-status]').hidden,false);
  assert.equal(ui.notices.includes('Work saved'),false);
  const envelope=JSON.parse(ui.cache.getItem('awiw.composer.works.music.v1'));assert.equal(envelope.pending,true);
});
test('document tabs and modes have separate accessible roles and escaped names',()=>{
  const markup=renderComposerWorkbar({kind:'image',tabs:[{id:'one',title:'<unsafe>'}],activeId:'one',modesHtml:renderWorkMode({id:'create',label:'Create',active:true}),toolsHtml:'<button type="button" data-tool="rename">Rename</button>'});
  const dom=new JSDOM(markup),doc=dom.window.document;
  assert.equal(doc.querySelector('[role=tab]').textContent,'<unsafe>');assert.equal(doc.querySelectorAll('unsafe').length,0);
  assert.equal(doc.querySelector('[data-work-mode=create]').getAttribute('aria-pressed'),'true');assert.equal(doc.querySelector('.composer-work-tab').contains(doc.querySelector('[data-work-mode]')),false);
  assert.equal(doc.querySelector('[data-work-action=open] img').getAttribute('src'),'/public/icons/folder-open.svg');
  const bar=doc.querySelector('[data-composer-workbar]');assert.deepEqual([...bar.children].map(node=>node.className),['composer-workbar-actions','composer-work-tabs','composer-work-modes','composer-workbar-tools']);
  dom.window.close();
});

test('work status paints retain each tab, icon, focus and horizontal scroll while updating its actual busy state',async t=>{
  let busy=false;const ui=await fixture(t,{busy:()=>busy});await ui.click('duplicate');
  const tabs=ui.root.querySelector('.composer-work-tabs'),before=[...tabs.children],active=tabs.querySelector('[aria-selected=true]'),close=active.parentElement.querySelector('[data-work-action=close]'),icon=close.querySelector('img');
  tabs.scrollLeft=95;close.focus();
  for(const next of [true,false,true,false]){
    busy=next;ui.session.paint();
    assert.equal(tabs.children.length,before.length);before.forEach((node,index)=>assert.equal(tabs.children[index],node,'Changing readiness does not detach document tabs'));
    assert.equal(ui.root.querySelector(`[data-work-action=close][data-work-id="${close.dataset.workId}"]`),close);
    assert.equal(close.querySelector('img'),icon);assert.equal(close.disabled,next);
    assert.equal(ui.root.ownerDocument.activeElement,close);assert.equal(tabs.scrollLeft,95);
    assert.equal(active.getAttribute('aria-selected'),'true');
  }
  await ui.click('activate',ui.session.getState().openIds[0]);
  before.forEach((node,index)=>assert.equal(tabs.children[index],node,'Selection updates attributes on the existing keyed tabs'));
  assert.equal(active.getAttribute('aria-selected'),'false');
  for(let i=0;i<3;i++)ui.session.paint();
  before.forEach((node,index)=>assert.equal(tabs.children[index],node));
});

test('closing an earlier work and reordering retained tabs preserve focused controls and restore focus when their tab closes',()=>{
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main');
  try{
    const tabs=[{id:'a',title:'First'},{id:'b',title:'Second'},{id:'c',title:'Third'}],paint=items=>paintComposerWorkbar(root,renderComposerWorkbar({kind:'image',tabs:items,activeId:'b'}));
    paint(tabs);const strip=root.querySelector('.composer-work-tabs'),retained=strip.querySelector('[data-work-tab=b]'),focused=retained.querySelector('[data-work-action=close]'),icon=focused.querySelector('img');
    strip.scrollLeft=83;focused.focus();paint(tabs.slice(1));
    assert.equal(dom.window.document.activeElement,focused,'Closing an earlier tab retains focus even when the surviving tab moves');assert.equal(strip.children[0],retained);assert.equal(strip.scrollLeft,83);assert.equal(focused.querySelector('img'),icon);
    paint([tabs[2],{...tabs[1],title:'Second renamed'}]);
    assert.equal(dom.window.document.activeElement,focused,'Reordering a connected tab does not leave keyboard focus on the page');assert.equal(strip.children[1],retained);assert.equal(strip.scrollLeft,83);assert.equal(retained.querySelector('[role=tab]').textContent,'Second renamed');
    paintComposerWorkbar(root,renderComposerWorkbar({kind:'image',tabs:[tabs[2]],activeId:'c'}));
    assert.equal(dom.window.document.activeElement,strip.querySelector('[role=tab][aria-selected=true]'),'Closing the focused tab falls back to the selected surviving tab');assert.equal(strip.scrollLeft,83);
  }finally{dom.window.close();}
});

test('manual work save announces confirmed success while automatic flushes stay quiet',async t=>{
  let wait=false,release,entered=false;
  const gate=new Promise(resolve=>{release=resolve;});
  const store={load:async()=>({revision:0,state:{items:[],openIds:[],activeId:''}}),save:async(kind,{revision,state})=>{if(wait){entered=true;await gate;}return {revision:revision+1,state};}};
  const ui=await fixture(t,{store});assert.deepEqual(ui.feedback,[]);
  wait=true;ui.data={draft:{text:'Manual save awaiting disk'}};ui.session.capture();
  const saving=ui.session.save();await flush();assert.equal(entered,true);assert.deepEqual(ui.feedback,[]);
  release();await saving;assert.deepEqual(ui.feedback,[{message:'Work saved',kind:'success'}]);
  ui.data={draft:{text:'Automatic change'}};ui.session.capture();await ui.session.flush();
  assert.equal(ui.feedback.length,1);assert.equal(ui.session.getSaveStatus().phase,'saved');
});

test('manual work save failures use error feedback and completion after navigation stays silent',async t=>{
  let fail=false,wait=false,release;
  const gate=new Promise(resolve=>{release=resolve;});
  const store={load:async()=>({revision:0,state:{items:[],openIds:[],activeId:''}}),save:async(kind,{revision,state})=>{if(wait)await gate;if(fail)throw new Error('Disk unavailable');return {revision:revision+1,state};}};
  const ui=await fixture(t,{store});fail=true;ui.data={draft:{text:'Retain this failed save'}};ui.session.capture();await ui.click('save');
  assert.deepEqual(ui.feedback,[{message:'Disk unavailable',kind:'error'}]);
  fail=false;wait=true;const saving=ui.session.save();await flush();ui.session.unmount();release();await saving;
  assert.equal(ui.feedback.length,1);assert.equal(ui.session.getState().items[0].snapshot.draft.text,'Retain this failed save');
});
