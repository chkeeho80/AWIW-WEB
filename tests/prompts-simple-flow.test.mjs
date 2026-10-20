import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {createPrompts} from '../src/prompts.js';
import {createPromptsService} from '../backend/prompts.mjs';
import {createDraft,addDraftMaterial,finalizeDraft,draftOutput} from '../src/prompts-core.js';
import {MATERIAL_CATALOG,MATERIAL_CATEGORIES,materialIdentity} from '../src/prompts-materials.js';
import {setLocale} from '../src/i18n.js';

const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function until(read,accept){for(let i=0;i<250;i++){const value=await read();if(accept(value))return value;await pause(5);}assert.fail('Prompt fixture did not settle');}
const settle=()=>pause(5);
async function fixture(t,{wide=true,locale='en',materialsCollapsed,seed=()=>{}}={}){
  const dataDir=await mkdtemp(path.join(os.tmpdir(),'awiw-simple-prompt-'));
  const service=await createPromptsService({dataDir});
  const call=async(method,route,body)=>(await service.handle({method,path:'/api/prompts/'+route,body})).data;
  const initial=await call('GET','state'),catalog=await call('GET','catalog');initial.state.draft=createDraft({title:'Working scene',positive:'A red boat on a quiet lake.',negative:'Keep this legacy negative.'});seed(initial.state,catalog);await call('PUT','state',initial);
  const dom=new JSDOM('<main></main>',{url:'http://localhost/#composer/prompt',pretendToBeVisual:true});
  const keys=['window','document','navigator','localStorage','AbortController','CustomEvent','fetch'],descriptors=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of keys.filter(key=>key!=='fetch'))Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
  dom.window.matchMedia=()=>({matches:wide,addEventListener(){}});
  if(!wide)Object.defineProperty(dom.window,'innerWidth',{configurable:true,value:900});
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const calls=[],notices=[];
  globalThis.fetch=async(url,options={})=>{
    const route=String(url).slice('/api/prompts/'.length),method=options.method||'GET',body=options.body?JSON.parse(options.body):undefined;calls.push({route,method,body});
    if(route==='ai/status')return Response.json({runtime:{ready:false,models:[]},activeRun:null});
    if(route==='ai/runs'&&method==='GET')return Response.json({runs:[]});
    assert.ok(!route.startsWith('ai/'),'Folding and manual writing must not start AI');return Response.json(await call(method,route,body));
  };
  if(materialsCollapsed!==undefined)localStorage.setItem('awiw.prompts.materials.collapsed',JSON.stringify(materialsCollapsed));
  setLocale(locale);const host=document.querySelector('main'),client=createPrompts({icon:()=>'',escapeHtml:escape,toast:value=>notices.push(value),navigate(){}});client.mount(host,'prompt');
  const current=()=>JSON.parse(localStorage.getItem('awiw.prompts.recovery.v1')).state;
  await until(()=>host.querySelector('[data-p-source="positive"]'),Boolean);await settle();
  t.after(async()=>{client.unmount();await until(()=>JSON.parse(localStorage.getItem('awiw.prompts.recovery.v1')||'{}'),value=>!value.dirty);setLocale('en');dom.window.close();for(const[key,descriptor]of descriptors)descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key];service.close();assert.equal(path.dirname(path.resolve(dataDir)),path.resolve(os.tmpdir()));await rm(dataDir,{recursive:true,force:true});});
  return {host,dom,client,current,call,calls,notices,
    async click(action,value){const control=[...host.querySelectorAll('[data-p-action]')].find(node=>node.dataset.pAction===action&&(value===undefined||node.dataset.pValue===value)&&(action!=='toggle-materials'||node.classList.contains('composer-region-collapse')));assert.ok(control,action);assert.equal(control.disabled,false,action);control.click();await settle();},
    async input(selector,value){const field=host.querySelector(selector);field.focus();field.value=value;field.dispatchEvent(new dom.window.Event('input',{bubbles:true}));await settle();},
    async disclose(key,open){const detail=host.querySelector(`[data-p-disclosure="${key}"]`);assert.ok(detail,key);detail.open=open;await settle();},
  };
}

for(const wide of [true,false])test(`Prompt starts with a direct draft and open material controls on ${wide?'desktop':'compact'} screens`,async t=>{
  const f=await fixture(t,{wide}),before=structuredClone(f.current().draft),materials=f.host.querySelector('.p-materials-slot');
  assert.equal(f.host.querySelector('.p-compose-grid').dataset.materials,'open');assert.equal(materials.hidden,false);assert.equal(materials.hasAttribute('inert'),false);assert.equal(materials.hasAttribute('aria-hidden'),false);
  assert.equal(f.host.querySelector('[data-p-action="toggle-materials"]').getAttribute('aria-expanded'),'true');
  for(const key of ['editing','subject'])assert.equal(f.host.querySelector(`[data-p-disclosure="${key}"]`).open,false);
  assert.ok(f.host.querySelector('[data-p-source="positive"]'));assert.ok(f.host.querySelector('[data-p-ai-idea]>summary'));assert.ok(f.host.querySelector('[data-p-action="analyze-reference"]'));
  assert.ok(f.host.querySelector('.p-compose-editor .p-composition-empty'));assert.equal(f.host.querySelector('#p-materials .p-selected-materials'),null,'the catalogue does not duplicate composition controls');
  await f.click('toggle-materials');assert.equal(materials.hidden,false);assert.equal(materials.hasAttribute('inert'),false);assert.equal(materials.hasAttribute('aria-hidden'),false);assert.equal(localStorage.getItem('awiw.prompts.materials.collapsed'),'true');
  await f.input('[data-p-draft="title"]','A title change');assert.equal(f.host.querySelector('.p-compose-grid').dataset.materials,'closed');assert.equal(f.host.querySelector('[data-p-action="toggle-materials"]').getAttribute('aria-expanded'),'false');
  await f.click('toggle-materials');assert.equal(f.host.querySelector('.p-materials-slot').hidden,false);assert.equal(localStorage.getItem('awiw.prompts.materials.collapsed'),'false');assert.deepEqual(f.current().draft.variants,before.variants);assert.equal(f.calls.some(call=>call.route==='ai/runs'&&call.method==='POST'),false);
});

test('remembered material collapse reopens without changing the draft',async t=>{
  const f=await fixture(t,{materialsCollapsed:true}),before=structuredClone(f.current().draft);
  assert.equal(f.host.querySelector('.p-materials-slot').hidden,false,'the named collapsed region stays in the grid');
  assert.equal(f.host.querySelector('.p-compose-grid').dataset.materials,'closed');
  const rail=f.host.querySelector('.p-materials-slot > .composer-region-rail');assert.match(rail.getAttribute('aria-label'),/Show materials/);assert.equal(rail.querySelector('span').textContent,'Materials');assert.equal(rail.querySelector('img').getAttribute('src'),'/public/icons/chevron-right.svg');
  rail.focus();rail.click();await settle();assert.equal(localStorage.getItem('awiw.prompts.materials.collapsed'),'false');assert.deepEqual(f.current().draft,before);assert.equal(document.activeElement,f.host.querySelector('.p-material-heading .panel-header-toggle'),'opening the named rail moves focus to the visible header control');
});

test('mobile Materials header and named rail close and reopen the panel with visible focus',async t=>{
  const f=await fixture(t,{wide:false,materialsCollapsed:true}),before=structuredClone(f.current().draft),grid=f.host.querySelector('.p-compose-grid'),panel=f.host.querySelector('#p-materials'),rail=grid.querySelector('.composer-region-rail'),boundary=grid.querySelector('.p-material-divider'),editor=f.host.querySelector('[data-p-source="positive"]');
  boundary.style.display='none';
  rail.focus();rail.click();await settle();
  const focused=document.activeElement;
  assert.equal(grid.dataset.materials,'open');assert.equal(focused,panel.querySelector('.p-material-heading .panel-header-toggle'),'compact expansion focuses the visible header control');
  assert.equal(focused.closest('.p-material-divider'),null);for(let node=focused;node&&node!==f.host;node=node.parentElement){assert.equal(node.hasAttribute('hidden'),false);assert.equal(node.hasAttribute('inert'),false);assert.notEqual(f.dom.window.getComputedStyle(node).display,'none');}
  const close=panel.querySelector('.panel-header-toggle');assert.ok(close.classList.contains('composer-icon-button'));assert.equal(close.querySelector('img').getAttribute('src'),'/public/icons/chevron-left.svg');assert.equal(close.getAttribute('aria-expanded'),'true');
  close.focus();close.click();await settle();assert.equal(grid.dataset.materials,'closed');assert.equal(document.activeElement,rail,'closing through the mobile header focuses the horizontal named rail');assert.equal(rail.getAttribute('aria-expanded'),'false');
  rail.click();await settle();assert.equal(grid.dataset.materials,'open');assert.equal(document.activeElement,focused);assert.equal(close.getAttribute('aria-expanded'),'true');assert.equal(close.dataset.composerTooltip,close.getAttribute('aria-label'));
  assert.equal(f.host.querySelector('#p-materials'),panel);assert.equal(f.host.querySelector('[data-p-source="positive"]'),editor);assert.deepEqual(f.current().draft,before);assert.equal(f.calls.some(call=>call.route==='ai/runs'&&call.method==='POST'),false);
});

test('shared toolbar separates work actions, named tabs and tools while keeping all working drafts',async t=>{
  const f=await fixture(t,{seed(state){state.retainedDrafts=Array.from({length:7},(_,index)=>({id:'retained-'+index,draft:createDraft({title:'Retained draft '+index,positive:'Exact retained source '+index})}));}});
  const toolbar=f.host.querySelector('[data-composer-workbar="prompt"]'),tabs=toolbar.querySelector('.composer-work-tabs'),before=structuredClone(f.current());
  assert.equal(toolbar.classList.contains('composer-workbench-toolbar'),true);assert.equal(tabs.getAttribute('role'),'tablist');
  assert.deepEqual([...toolbar.querySelector('.composer-workbar-actions').children].map(node=>node.dataset.pAction),['new','open-work']);
  assert.equal(toolbar.querySelector('[data-p-action="export"]').closest('.composer-workbar-tools').parentElement,toolbar);
  const entries=[...tabs.querySelectorAll('.composer-work-tab')];assert.equal(entries.length,8);assert.equal(tabs.querySelectorAll('[role=tab][aria-selected=true]').length,1);
  for(const entry of entries){assert.equal(entry.children[0].getAttribute('role'),'tab');assert.equal(entry.children[1].dataset.pAction,'close-draft');}
  assert.equal(toolbar.querySelector('[data-p-action="toggle-materials"]'),null);
  const close=f.host.querySelector('.p-material-heading .panel-header-toggle');assert.ok(close);assert.equal(f.host.querySelector('.p-material-divider button'),null);assert.equal(f.host.querySelector('.p-material-divider > [role=separator]').getAttribute('aria-controls'),'p-materials');
  tabs.scrollLeft=180;await f.click('toggle-materials');assert.equal(f.host.querySelector('.composer-work-tabs'),tabs);assert.equal(tabs.scrollLeft,180);assert.deepEqual(f.current(),before);
});

test('folded summaries expose active materials, subject intent and disabled units without changing original drafts',async t=>{
  const intent='Small robot </summary><img data-injected="bad" src=x>';
  const f=await fixture(t,{seed(state){
    const draft=state.draft;draft.subjectReplacement=intent;draft.sourceSnapshot={source:'reference.png',positive:'Exact imported reference.',negative:'Legacy exclusion',reference:{type:'gallery',id:'image-1'}};
    draft.variants.natural.positive.units.push({...draft.variants.natural.positive.units[0],id:'disabled-one',text:'Parked light.',enabled:false});draft.variants.natural.positive.boundaries.push('\n');
    addDraftMaterial(draft,{sourceType:'lighting',sourceId:'lighting_soft',name:'Soft light',text:'Soft diffuse light.',enabled:true,authoring_format:'natural'});
    addDraftMaterial(draft,{sourceType:'mood',sourceId:'mood_calm',name:'Calm',text:'A calm feeling.',enabled:false,authoring_format:'natural'});
    finalizeDraft(draft,{text:'An existing edited Final.'});
  }}),before=structuredClone(f.current().draft);
  assert.match(f.host.querySelector('.p-composition-count').textContent,/1 active \/ 2 selected/);assert.match(f.host.querySelector('.p-composition-materials').textContent,/Soft light/);assert.equal(f.host.querySelector('.p-recipe-summary'),null,'composition controls replace the duplicate read-only summary');
  assert.equal(f.host.querySelector('[data-p-subject-summary]').textContent,intent);assert.equal(f.host.querySelector('[data-injected]'),null);assert.match(f.host.querySelector('[data-p-disclosure="editing"]>summary').textContent,/1 disabled blocks kept/);
  assert.match(f.host.querySelector('[data-p-disclosure="source"]>summary').textContent,/reference.png/);
  const tools=f.host.querySelector('.p-draft-tools');assert.equal(tools.getAttribute('aria-label'),'Draft tools');assert.equal(tools.previousElementSibling.querySelector('[data-p-source="positive"]').value,draftOutput(before).positive);assert.deepEqual([...tools.children].map(node=>node.dataset.pDisclosure),['editing','subject','combination'],'editing and review disclosures stay together directly below the written draft');
  for(const key of ['editing','subject','source'])await f.disclose(key,true);
  await f.click('material','lighting');for(const key of ['editing','subject','source'])assert.equal(f.host.querySelector(`[data-p-disclosure="${key}"]`).open,true);
  await f.disclose('subject',false);await f.click('material','mood');assert.equal(f.host.querySelector('[data-p-disclosure="subject"]').open,false);
  assert.deepEqual(f.current().draft,before);await f.click('compose-view','output');assert.equal(f.host.querySelector('[data-p-final]').value,before.final.text);await f.click('compose-view','edit');assert.equal(draftOutput(f.current().draft).negative,draftOutput(before).negative);
  assert.equal(f.host.querySelector('[data-p-disclosure="editing"]').open,true);assert.equal(f.host.querySelector('[data-p-disclosure="subject"]').open,false);
});

test('composition controls beside long writing preserve source, caret, scroll, Final and material undo',async t=>{
  const source=Array.from({length:90},(_,index)=>`Line ${index}: exact spacing and a quiet boat.`).join('\n');
  const f=await fixture(t,{seed(state,resources){
    state.draft=createDraft({title:'A representative composition with a long draft',positive:source,negative:'Exact exclusions kept.'});state.draft.sourceSnapshot={source:'original.png',positive:source,negative:'Original exclusion',reference:{type:'gallery',id:'original'}};
    const catalog={...MATERIAL_CATALOG,...resources};for(const kind of MATERIAL_CATEGORIES){const item=catalog[kind][0],text=(kind==='colors'?item.strengths.blend.natural:kind==='styles'?item.natural:[item.text]).join('\n');addDraftMaterial(state.draft,{sourceType:kind,sourceId:item.id,name:item.name,text,strength:kind==='colors'?'blend':undefined,enabled:kind!=='mood',authoring_format:'natural'});}
    finalizeDraft(state.draft,{text:'An independently edited Final remains exact.'});state.randomizer={locks:['styles','lighting'],excludePrevious:false,history:[{id:'existing-combination',createdAt:new Date().toISOString(),materials:structuredClone(state.draft.materials),key:materialIdentity(state.draft.materials),favorite:true}]};
  }});
  const editorRegion=f.host.querySelector('.p-compose-editor'),workarea=editorRegion.querySelector('.p-editor-workarea'),writing=workarea.querySelector('.p-editor-writing'),composition=workarea.querySelector('.p-composition-materials'),original=structuredClone(f.current().draft);
  assert.equal(writing.parentElement,workarea);assert.equal(composition.parentElement,workarea);assert.equal(f.host.querySelectorAll('.p-selected-materials').length,1);assert.equal(composition.querySelectorAll('[data-p-material-enabled]').length,8);assert.equal(f.host.querySelector('#p-materials .p-selected-materials'),null);assert.equal(f.host.querySelector('.p-recipe-summary'),null);
  for(const row of composition.querySelectorAll('.p-selected-material')){const tools=row.querySelector('.p-composition-material-tools');assert.equal(tools.parentElement,row,'Keep and Delete occupy the same row as the checkbox label');assert.equal(tools.closest('.p-check'),null,'tool clicks stay independent of the checkbox');assert.equal(row.querySelector('.p-composition-material-name').getAttribute('title'),row.querySelector('.p-composition-material-name').textContent);const influence=row.querySelector('.p-composition-influence');if(influence){assert.equal(influence.parentElement,row);assert.equal(influence.closest('.p-check'),null);assert.ok(row.classList.contains('has-influence'));}}
  for(const [action,asset] of [['randomize','shuffle'],['random-history','history']]){const control=f.host.querySelector(`.p-material-heading [data-p-action="${action}"]`);assert.ok(control.classList.contains('composer-icon-button'));assert.equal(control.querySelector('img').getAttribute('src'),`/public/icons/${asset}.svg`);}
  assert.equal(f.host.querySelector('.p-material-rule'),null);assert.equal(f.host.querySelector('.p-material-category-tools > span'),null);const help=f.host.querySelector('.p-material-help');assert.match(help.getAttribute('aria-label'),/Choose one style/);assert.equal(help.tabIndex,0);assert.equal(help.previousElementSibling.tagName,'H2');assert.equal(help.closest('.p-material-heading-label').parentElement,f.host.querySelector('.p-material-heading'));assert.equal(f.host.querySelector('.p-material-browser-head .p-material-help'),null);assert.ok(f.host.querySelector('#'+help.getAttribute('aria-describedby')),'the heading help still describes the material-selection rules');
  const topic=f.host.querySelector('[data-p-ai-field="topic"]');topic.value='An unsent writing idea';topic.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  let editor=f.host.querySelector('[data-p-source="positive"]');editor.focus();editor.setSelectionRange(19,48);editor.scrollTop=160;editor.style.height='288px';writing.scrollTop=80;composition.scrollTop=64;
  const paused=f.current().draft.materials.find(item=>item.sourceType==='mood');let field=f.host.querySelector(`[data-p-material-enabled="${paused.id}"]`);field.checked=true;field.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await settle();
  editor=f.host.querySelector('[data-p-source="positive"]');assert.equal(document.activeElement,editor);assert.equal(editor.selectionStart,19);assert.equal(editor.selectionEnd,48);assert.equal(editor.scrollTop,160);assert.equal(editor.style.height,'288px','the manually resized writing area survives interaction updates');assert.equal(f.host.querySelector('.p-editor-writing').scrollTop,80);assert.equal(f.host.querySelector('.p-composition-materials').scrollTop,64);assert.equal(f.host.querySelector('[data-p-ai-field="topic"]').value,'An unsent writing idea');assert.equal(f.current().draft.materials.find(item=>item.id===paused.id).enabled,true);
  const color=f.current().draft.materials.find(item=>item.sourceType==='colors');field=f.host.querySelector(`[data-p-material-strength="${color.id}"]`);field.value='hint';field.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await settle();const catalog=await f.call('GET','catalog');assert.equal(f.current().draft.materials.find(item=>item.id===color.id).strength,'hint');assert.equal(f.current().draft.materials.find(item=>item.id===color.id).text,catalog.colors.find(item=>item.id===color.sourceId).strengths.hint.natural.join('\n'));
  await f.click('material-lock','lighting');assert.equal(f.current().randomizer.locks.includes('lighting'),false);assert.equal(f.host.querySelector('.p-composition-materials [data-p-action="material-lock"][data-p-value="lighting"]').getAttribute('aria-pressed'),'false');
  const beforeRemove=structuredClone(f.current().draft),removed=beforeRemove.materials.find(item=>item.sourceType==='environment');await f.click('material-remove',removed.id);assert.equal(f.current().draft.materials.length,7);await f.click('undo');assert.deepEqual(f.current().draft,beforeRemove);await f.click('redo');assert.equal(f.current().draft.materials.some(item=>item.id===removed.id),false);
  assert.deepEqual(f.current().draft.variants,original.variants);assert.deepEqual(f.current().draft.final,original.final);assert.deepEqual(f.current().draft.sourceSnapshot,original.sourceSnapshot);assert.equal(draftOutput(f.current().draft).positive,source);assert.equal(draftOutput(f.current().draft).negative,'Exact exclusions kept.');
  editor=f.host.querySelector('[data-p-source="positive"]');const currentComposition=f.host.querySelector('.p-composition-materials');await f.click('toggle-materials');assert.equal(f.host.querySelector('[data-p-source="positive"]'),editor);assert.equal(f.host.querySelector('.p-composition-materials'),currentComposition,'folding the catalogue keeps the composition controls alive');assert.equal(f.calls.some(call=>call.route==='ai/runs'&&call.method==='POST'),false);
});

test('materials are an independent column and folding preserves live editor, AI input and history',async t=>{
  const f=await fixture(t);
  await f.input('[data-p-source="positive"]','An unsaved scene with exact spacing.\nSecond line.');
  const editor=f.host.querySelector('[data-p-source="positive"]'),column=f.host.querySelector('.p-compose-editor'),grid=f.host.querySelector('.p-compose-grid'),materials=f.host.querySelector('.p-materials-slot'),idea=f.host.querySelector('[data-p-ai-idea]'),topic=f.host.querySelector('[data-p-ai-field="topic"]');
  assert.equal(materials.parentElement,grid,'the catalogue starts as a sibling of the editor');
  assert.equal(column.parentElement,grid);
  assert.equal(idea.closest('.p-compose-editor'),column,'AI expansion belongs to the editor and cannot push the catalogue down');
  assert.equal(f.host.querySelector('.p-compose-support'),null,'a hidden catalogue reserves no support column');
  topic.value='Keep this unsent idea';topic.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  editor.focus();editor.setSelectionRange(4,11);const before=structuredClone(f.current().draft),toggle=f.host.querySelector('.p-material-heading .panel-header-toggle'),svg=toggle.querySelector('img,svg');
  assert.ok(svg,'the compact material toggle has an icon');
  for(const shown of [false,true,false]){
    await f.click('toggle-materials');
    assert.equal(f.host.querySelector('[data-p-source="positive"]'),editor,'folding keeps the writing node');
    assert.equal(f.host.querySelector('[data-p-ai-field="topic"]'),topic,'folding keeps unsent AI text');
    assert.equal(topic.value,'Keep this unsent idea');
    assert.equal(document.activeElement,editor);assert.equal(editor.selectionStart,4);assert.equal(editor.selectionEnd,11);
    assert.equal(materials.hidden,false);assert.equal(grid.dataset.materials,shown?'open':'closed');
    assert.equal(toggle.getAttribute('aria-expanded'),String(shown));assert.equal(toggle.getAttribute('aria-pressed'),String(shown));
    assert.match(toggle.getAttribute('aria-label'),shown?/Hide materials/:/Show materials/);
    assert.equal(toggle.dataset.composerTooltip,toggle.getAttribute('aria-label'),'the hover label follows the panel state');
    assert.equal(toggle.querySelector('img,svg'),svg,'updating the tooltip keeps its icon');
    assert.deepEqual(f.current().draft,before,'folding does not create draft mutations');
  }
  await f.click('toggle-materials');const localClose=grid.querySelector('.p-material-heading .panel-header-toggle'),localRail=grid.querySelector('.p-materials-slot > .composer-region-rail');localClose.focus();localClose.click();await settle();assert.equal(materials.hidden,false);assert.equal(grid.dataset.materials,'closed');assert.equal(document.activeElement,localRail,'closing the header moves focus to the visible named rail');assert.equal(localRail.querySelector('img').getAttribute('src'),'/public/icons/chevron-right.svg');
  await f.click('undo');assert.equal(f.host.querySelector('[data-p-source="positive"]').value,'A red boat on a quiet lake.');
  await f.click('redo');assert.deepEqual(f.current().draft,before);
  assert.equal(f.calls.some(call=>call.route==='ai/runs'&&call.method==='POST'),false);
});

test('material region resizing preserves editor state, width after collapse and cleans up on unmount',async t=>{
  const f=await fixture(t),grid=f.host.querySelector('.p-compose-grid'),materials=f.host.querySelector('.p-materials-slot'),resize=f.host.querySelector('[data-p-materials-resize]'),editor=f.host.querySelector('[data-p-source="positive"]'),before=structuredClone(f.current().draft);
  grid.getBoundingClientRect=()=>({width:1200,left:0,right:1200,top:0,bottom:700,height:700});
  materials.getBoundingClientRect=()=>({width:grid.dataset.materials==='closed'?40:parseFloat(grid.style.getPropertyValue('--p-materials-width'))||420});
  f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
  editor.focus();editor.setSelectionRange(3,10);
  const pointer=(type,x)=>{const event=new f.dom.window.MouseEvent(type,{bubbles:true,button:0,clientX:x});Object.defineProperty(event,'pointerId',{value:7});resize.dispatchEvent(event);};
  pointer('pointerdown',420);pointer('pointermove',510);pointer('pointerup',510);await settle();
  assert.equal(grid.style.getPropertyValue('--p-materials-width'),'510px');
  assert.equal(f.host.querySelector('[data-p-source="positive"]'),editor);assert.equal(editor.selectionStart,3);assert.equal(editor.selectionEnd,10);assert.deepEqual(f.current().draft,before);
  assert.equal(localStorage.getItem('prompt.--p-materials-width'),'510');
  const key=key=>resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key,bubbles:true}));
  key('Home');assert.equal(grid.style.getPropertyValue('--p-materials-width'),'300px');
  key('End');assert.equal(grid.style.getPropertyValue('--p-materials-width'),'840px');
  await f.click('toggle-materials');assert.equal(resize.getAttribute('aria-disabled'),'true');assert.equal(resize.tabIndex,-1);assert.equal(f.host.querySelector('.p-material-divider').isConnected,true);
  key('ArrowLeft');assert.equal(grid.style.getPropertyValue('--p-materials-width'),'840px','a collapsed region keeps its previous width');
  await f.click('toggle-materials');assert.equal(resize.getAttribute('aria-disabled'),'false');assert.equal(grid.style.getPropertyValue('--p-materials-width'),'840px');assert.deepEqual(f.current().draft,before);
  Object.defineProperty(f.dom.window,'innerWidth',{configurable:true,value:900});f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));assert.equal(resize.getAttribute('aria-disabled'),'true');key('Home');assert.equal(grid.style.getPropertyValue('--p-materials-width'),'840px','compact stacked views do not resize');
  Object.defineProperty(f.dom.window,'innerWidth',{configurable:true,value:1200});f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
  f.client.unmount();key('Home');assert.equal(grid.style.getPropertyValue('--p-materials-width'),'840px','unmount removes the old separator handlers');
});

test('subject editing keeps focus and literal summaries, and invalid folded inputs reveal their section',async t=>{
  const f=await fixture(t);await f.disclose('subject',true);await f.input('[data-p-subject-replacement]','A silver robot & a blue bird');
  const field=f.host.querySelector('[data-p-subject-replacement]');assert.equal(document.activeElement,field);assert.equal(f.host.querySelector('[data-p-subject-summary]').textContent,'A silver robot & a blue bird');
  await f.disclose('editing',false);const format=f.host.querySelector('[data-p-draft-format]');format.required=true;format.value='';assert.equal(format.checkValidity(),false);
  assert.equal(f.host.querySelector('[data-p-disclosure="editing"]').open,true);assert.equal(document.activeElement,format);
  await f.input('[data-p-source="positive"]','The red boat under the moon.');assert.equal(f.host.querySelector('[data-p-disclosure="editing"]').open,true);assert.equal(f.current().draft.subjectReplacement,'A silver robot & a blue bird');
});

test('keyboard Draft/Final tabs and Korean folded labels retain independently edited text',async t=>{
  const f=await fixture(t,{locale:'ko'});assert.match(f.host.querySelector('[data-p-disclosure="editing"]>summary').textContent,/세부 편집/);assert.equal(f.host.querySelector('[data-p-subject-summary]').textContent,'선택 사항');
  await f.click('finalize');await f.input('[data-p-final]','직접 편집한 최종 문장.');const before=structuredClone(f.current().draft);
  const finalTab=f.host.querySelector('[data-p-action="compose-view"][data-p-value="output"]');finalTab.focus();finalTab.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Home',bubbles:true}));await settle();
  assert.equal(f.host.querySelector('[data-p-source="positive"]').value,'A red boat on a quiet lake.');assert.equal(document.activeElement.dataset.pValue,'edit');assert.equal(document.activeElement.getAttribute('tabindex'),'0');
  document.activeElement.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'End',bubbles:true}));await settle();assert.equal(f.host.querySelector('[data-p-final]').value,'직접 편집한 최종 문장.');assert.equal(document.activeElement.dataset.pValue,'output');assert.deepEqual(f.current().draft,before);
});

test('New opens an independent source draft and keeps the complete Final-view draft',async t=>{
  const f=await fixture(t);await f.click('finalize');const previous=structuredClone(f.current().draft),id=f.host.querySelector('.composer-work-tab-button[aria-selected=true]').dataset.pValue;
  await f.click('new');assert.equal(f.host.querySelector('.p-compose-grid').dataset.composeView,'edit');assert.equal(f.host.querySelector('[data-p-source="positive"]').value,'');assert.equal(f.current().draft.final,null);
  assert.deepEqual(f.current().retainedDrafts.find(item=>item.id===id).draft,previous);assert.equal(f.host.querySelectorAll('.composer-work-tab-button').length,2);
  await f.click('activate-draft',id);assert.deepEqual(f.current().draft,previous);
});

test('closed kept work does not exhaust the previous eight-draft capacity and keeps every native record',async t=>{
  const f=await fixture(t,{seed(state){state.retainedDrafts=Array.from({length:7},(_,index)=>({id:'held-'+index,draft:createDraft({title:'Kept '+index,positive:'Complete text '+index})}));}}),before=structuredClone(f.current());
  await f.click('close-draft','held-0');await f.click('new');assert.equal(f.current().retainedDrafts.length,8);assert.deepEqual(f.current().retainedDrafts.find(item=>item.id==='held-0'),before.retainedDrafts[0]);
  await f.input('[data-p-source="positive"]','Ninth working draft');await f.click('new');assert.equal(f.current().retainedDrafts.length,9);assert.equal(f.current().saved.length,0);
  await until(()=>f.call('GET','state'),record=>record.state.retainedDrafts.length===9);await f.click('open-work');assert.doesNotMatch(f.host.querySelector('.composer-work-dialog-list').textContent,/Active/);await f.click('activate-draft','held-0');assert.equal(draftOutput(f.current().draft).positive,'Complete text 0');assert.equal(f.notices.length,0);
});

test('Duplicate, rename and close preserve working drafts and reopen from the shared picker',async t=>{
  const f=await fixture(t);await f.click('finalize');await f.click('save-current');const original=structuredClone(f.current().draft),originalId=f.host.querySelector('.composer-work-tab-button[aria-selected=true]').dataset.pValue;
  await f.click('duplicate-work');assert.equal(f.current().draft.savedId,null);assert.deepEqual(f.current().draft.variants,original.variants);assert.deepEqual(f.current().draft.final,original.final);assert.equal(f.current().saved.length,1);
  await f.click('rename-work');await f.input('[data-p-work-name]','A separate version');await f.click('confirm-work-name');const copyId=f.host.querySelector('.composer-work-tab-button[aria-selected=true]').dataset.pValue;
  await f.click('close-draft',copyId);assert.equal(f.host.querySelector(`.composer-work-tab-button[data-p-value="${copyId}"]`),null);assert.equal(f.current().draft.title,original.title);assert.equal(f.current().retainedDrafts.find(item=>item.id===copyId).draft.title,'A separate version');
  await f.click('open-work');assert.ok(f.host.querySelector('[data-p-dialog]').open);await f.click('activate-draft',copyId);assert.equal(f.current().draft.title,'A separate version');assert.equal(f.host.querySelectorAll('.composer-work-tab-button').length,2);
  await f.click('activate-draft',originalId);assert.equal(f.current().draft.savedId,original.savedId);await f.click('close-draft',copyId);assert.equal(f.current().retainedDrafts.length,1);await f.click('open-work');await f.click('activate-draft',copyId);assert.equal(f.current().draft.title,'A separate version');
  await f.click('save-current');assert.equal(f.current().saved.length,2);assert.equal(f.current().saved.find(item=>item.id===original.savedId).title,original.title);
});


test('Prompt panel header collapse keeps a resize-only gap, named rail focus and exact authoring',async t=>{
  const f=await fixture(t),panel=f.host.querySelector('#p-materials'),grid=f.host.querySelector('.p-compose-grid'),header=panel.querySelector('.panel-header-toggle'),gap=f.host.querySelector('.p-material-divider'),rail=grid.querySelector('.composer-region-rail'),writing=f.host.querySelector('[data-p-source=positive]'),before=structuredClone(f.current().draft);
  assert.ok(gap.classList.contains('panel-resize-gap'));assert.equal(gap.querySelectorAll('button').length,0);assert.equal(gap.querySelector('[role=separator]').getAttribute('aria-controls'),'p-materials');assert.ok(header.closest('.composer-panel-header'));
  writing.setSelectionRange(3,8);writing.scrollTop=31;header.focus();header.click();await settle();assert.equal(grid.dataset.materials,'closed');assert.equal(document.activeElement,rail);
  rail.click();await settle();assert.equal(grid.dataset.materials,'open');assert.equal(document.activeElement,header);assert.equal(f.host.querySelector('#p-materials'),panel);assert.equal(f.host.querySelector('[data-p-source=positive]'),writing);assert.equal(writing.selectionStart,3);assert.equal(writing.selectionEnd,8);assert.equal(writing.scrollTop,31);assert.deepEqual(f.current().draft,before);
});
