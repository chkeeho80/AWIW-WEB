import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createPromptsService } from '../backend/prompts.mjs';
import { createPrompts } from '../src/prompts.js';
import { createDraft, insertMaterial, switchFormat, draftOutput, finalizeDraft } from '../src/prompts-core.js';

const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function until(read,accept){for(let i=0;i<250;i++){const value=await read();if(accept(value))return value;await pause(10);}assert.fail('Prompt interaction did not settle.');}

test('actual Prompt actions keep off text, replace the chosen channel, edit Saved safely and retain source drafts',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'awiw-prompt-interaction-')),service=await createPromptsService({dataDir:dir});
  const call=async(method,route,body)=>(await service.handle({method,path:'/api/prompts/'+route,body})).data;
  const initial=await call('GET','state');initial.state.draft=createDraft({title:'Original work',positive:'Scene.',negative:'Noise.'});
  initial.state.draft.variants.natural.positive=insertMaterial(initial.state.draft.variants.natural.positive,'Off lighting.',{sourceType:'styles',sourceId:'light',name:'Lighting'});initial.state.draft.variants.natural.positive.units[1].enabled=false;
  switchFormat(initial.state.draft,'tags');switchFormat(initial.state.draft,'natural');const tagsVariant=structuredClone(initial.state.draft.variants.tags);
  initial.state.library=[{id:'negative',title:'Negative phrase',text:'No letters.',authoring_format:'natural'},{id:'tags-only',title:'Tags only',text:'a, b',authoring_format:'tags'}];
  initial.state.saved=[{id:'saved',...structuredClone(initial.state.draft)}];await call('PUT','state',initial);
  const descriptors=new Map(['fetch','localStorage','document','window'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)])),stored=new Map(),handlers=new Map(),notices=[],references=[];
  const modal={showModal(){},addEventListener(){}},root={isConnected:true,innerHTML:'',contains(){return true;},querySelectorAll(){return [];},querySelector(selector){return selector==='[data-p-dialog]'&&this.innerHTML.includes('data-p-dialog')?modal:null;},addEventListener(name,handler,options){
    let eventHandlers=handlers.get(name)?.listeners;
    if(!eventHandlers){eventHandlers=new Set();const dispatch=event=>Promise.all([...eventHandlers].map(fn=>fn(event)));dispatch.listeners=eventHandlers;handlers.set(name,dispatch);}
    eventHandlers.add(handler);options?.signal?.addEventListener('abort',()=>eventHandlers.delete(handler),{once:true});
  }};
  let client;
  try{
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>stored.get(key)||null,setItem:(key,value)=>stored.set(key,value)}});
    Object.defineProperty(globalThis,'document',{configurable:true,value:{activeElement:null}});
    Object.defineProperty(globalThis,'window',{configurable:true,value:{addEventListener(){}}});
    globalThis.fetch=async(url,options={})=>{assert.ok(String(url).startsWith('/api/prompts/'));const method=options.method||'GET';if(method!=='GET')assert.equal(options.headers['X-AWIW-Request'],'1');try{return new Response(JSON.stringify(await call(method,String(url).slice('/api/prompts/'.length),options.body?JSON.parse(options.body):undefined)),{status:200});}catch(error){return new Response(JSON.stringify({error:{message:error.message}}),{status:error.statusCode||500});}};
    client=createPrompts({icon:()=>'',escapeHtml:escape,toast:message=>notices.push(message),navigate(){},openSource:reference=>references.push(reference)});client.mount(root,'prompt');
    await until(()=>root.innerHTML,html=>html.includes('data-p-source="positive"'));
    const current=()=>JSON.parse(stored.get('awiw.prompts.recovery.v1')).state;
    const click=async(action,value='')=>{const control={dataset:{pAction:action,pValue:value}};handlers.get('click')({target:{closest:selector=>selector==='[data-p-action]'?control:null}});await pause(0);};
    const input=(dataset,value)=>handlers.get('input')({target:{dataset,value}});
    const change=async(dataset,value)=>{await handlers.get('change')({target:{dataset,value,type:'select-one',matches:()=>false}});};
    assert.match(root.innerHTML,/<textarea[^>]*data-p-source="positive"[^>]*>Scene\.<\/textarea>/);
    assert.doesNotMatch(root.innerHTML,/class="p-unit /,'blocks are an alternate view, not repeated below the text editor');
    await click('edit-view','blocks');assert.match(root.innerHTML,/Off lighting\./);assert.doesNotMatch(root.innerHTML,/data-p-source="positive"/);
    await click('edit-view','text');assert.match(root.innerHTML,/data-p-source="positive"/);
    await click('compose-view','output');assert.match(root.innerHTML,/data-compose-view="output"/);assert.equal(draftOutput(current().draft).positive,'Scene.');
    await click('compose-view','edit');assert.match(root.innerHTML,/data-materials="open"/);await click('toggle-materials');assert.match(root.innerHTML,/data-materials="closed"/);await click('toggle-materials');
    input({pSource:'positive'},'Edited scene.');let state=current();assert.equal(draftOutput(state.draft).positive,'Edited scene.');assert.equal(state.draft.variants.natural.positive.units.at(-1).enabled,false);assert.equal(state.draft.variants.natural.positive.units.at(-1).provenance.insertedText,'Off lighting.');
    await click('go','library');await click('preview','library:negative');await change({pField:'target'},'negative');await click('replace-item','library:negative');assert.match(root.innerHTML,/Replace Negative\?/);await click('confirm');
    state=current();assert.equal(draftOutput(state.draft).positive,'Edited scene.');assert.equal(draftOutput(state.draft).negative,'No letters.');assert.deepEqual(state.draft.variants.tags,tagsVariant);assert.equal(state.draft.title,'Original work');assert.equal(state.draft.variants.natural.negative.units[0].provenance.sourceId,'negative');
    await click('go','library');await click('preview','library:tags-only');assert.match(root.innerHTML,/data-p-action="replace-item"[^>]*disabled/);await click('cancel');
    await click('go','saved');await click('edit','saved:saved');input({pEdit:'content'},'Saved scene edited.');await click('editor-save');
    await until(()=>call('GET','state'),record=>draftOutput(record.state.saved[0]).positive==='Saved scene edited.');state=current();assert.equal(state.saved[0].variants.natural.positive.units.at(-1).text,'Off lighting.');assert.equal(state.saved[0].variants.natural.positive.units.at(-1).enabled,false);
    const imported={positive:'Exact image source',negative:'Exact image negative',source:'fixture.png',sourceReference:{type:'gallery',id:'fixture-id'}};client.openFromAsset(imported);state=current();assert.equal(state.retainedDrafts.length,1);assert.equal(state.saved.length,1,'handoff must not add implicit Saved records');assert.match(root.innerHTML,/Original source text/);const originalId=state.retainedDrafts[0].id;
    input({pSource:'positive'},'Edited image source');await click('open-source');assert.deepEqual(references,[imported.sourceReference]);await click('activate-draft',originalId);assert.equal(draftOutput(current().draft).positive,'Edited scene.');
    client.openFromAsset(imported);assert.equal(draftOutput(current().draft).positive,'Edited image source');assert.equal(current().draft.sourceSnapshot.positive,'Exact image source');assert.equal(current().retainedDrafts.length,1);
    await until(()=>call('GET','state'),record=>record.state.draft.sourceSnapshot?.positive==='Exact image source'&&draftOutput(record.state.draft).positive==='Edited image source');assert.equal(notices.length,1,'only Saved confirmation toast is expected');
  }finally{client?.unmount();for(const[key,descriptor]of descriptors)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];service.close();await rm(dir,{recursive:true,force:true});}
});

async function domFixture(t, seed = () => {}, options = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-prompt-handoff-'));
  const service = await createPromptsService({ dataDir });
  const call = async (method, route, body) => (await service.handle({ method, path: '/api/prompts/' + route, body })).data;
  const initial = await call('GET', 'state');
  initial.state.draft = createDraft({ title: 'Saved A', positive: 'Original A.', negative: 'Keep this negative.' });
  seed(initial.state); await call('PUT', 'state', initial);
  const dom = new JSDOM('<main id="root"></main>', { url: 'http://localhost/' });
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  const descriptors = new Map(['fetch','localStorage','document','window','AbortController','DOMException'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const key of ['document','window','AbortController','DOMException']) Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] });
  const stored = new Map(), sent = [], notices = [], cleanups = [];
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => stored.get(key) || null, setItem: (key, value) => stored.set(key, value) } });
  globalThis.fetch = async (url, request = {}) => {
    const route = String(url).slice('/api/prompts/'.length);
    if (route === 'ai/status') return Response.json({ runtime: { ready: false, models: [], defaultModelIds: [] }, activeRun: null });
    if (route.startsWith('ai/runs') && request.method !== 'POST') return Response.json({ runs: [] });
    try { return Response.json(await call(request.method || 'GET', route, request.body ? JSON.parse(request.body) : undefined)); }
    catch (error) { return Response.json({ error: { message: error.message } }, { status: error.statusCode || 500 }); }
  };
  const root = dom.window.document.querySelector('#root');
  const client = createPrompts({ icon: () => '', escapeHtml: escape, toast: value => notices.push(value), navigate() {}, openImagePrompt: value => sent.push(value), openComfyPrompt() {}, ...options });
  const current = () => JSON.parse(stored.get('awiw.prompts.recovery.v1')).state;
  t.after(async () => {
    try {
      for (const cleanup of cleanups) cleanup();
      client.unmount();
      await until(() => JSON.parse(stored.get('awiw.prompts.recovery.v1') || '{}'), value => !value.dirty);
    } finally {
      dom.window.close();
      for (const [key, descriptor] of descriptors) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
      service.close(); await rm(dataDir, { recursive: true, force: true });
    }
  });
  client.mount(root, 'prompt');
  await until(() => root.querySelector('[data-p-source="positive"]'), Boolean);
  return {
    client, root, dom, stored, sent, notices, call, current, cleanup: callback => cleanups.push(callback),
    control: (action, value = '') => [...root.querySelectorAll(`[data-p-action="${action}"]`)].find(node => (node.dataset.pValue??'') === value),
    async click(action, value = '') { const control = this.control(action, value); assert.ok(control, action); control.click(); await pause(0); },
    async input(selector, value) { const field = root.querySelector(selector); assert.ok(field, selector); field.value = value; field.dispatchEvent(new dom.window.Event('input', { bubbles: true })); await pause(0); },
    settled: () => until(() => JSON.parse(stored.get('awiw.prompts.recovery.v1')), value => !value.dirty),
  };
}

test('saved prompt navigation moves real actions into its footer and collapse preserves search and favorite scope', async t => {
  const f = await domFixture(t, state => {
    state.saved = [{ ...structuredClone(state.draft), id: 'favorite-a', favorite: true }, { ...createDraft({ title: 'Other prompt', positive: 'Another idea.' }), id: 'other-b' }];
  });
  await f.click('go', 'saved');
  const assertGap = () => {
    const navigation = f.root.querySelector('[data-asset-navigation-panel]'), gap = f.root.querySelector('[data-asset-navigation-gap]');
    assert.equal(f.root.querySelectorAll('[data-asset-navigation-gap]').length, 1);
    assert.equal(navigation.querySelector('[data-asset-navigation-resize]'), null, 'Saved prompts use the existing space between navigation and results for resizing');
    assert.equal(navigation.nextElementSibling, gap);
    assert.ok(gap.nextElementSibling.matches('.p-saved-results'));
    const handle = gap.querySelector('[data-asset-navigation-resize]');
    assert.equal(handle.getAttribute('aria-controls'), 'prompts-navigation');
    return handle;
  };
  assertGap();
  const footer = f.root.querySelector('.asset-navigation-actions');
  for (const action of ['go', 'import', 'export']) assert.ok(footer.querySelector(`[data-p-action="${action}"]`), action);
  assert.equal(f.root.querySelector('.p-saved-scroll .results-meta'), null, 'Saved prompt counts stay outside the scrolling cards');
  assert.ok(f.root.querySelector('.asset-list-footer .results-meta'));
  assert.equal(f.root.querySelector('.p-topbar,.p-saved-workspace .panel-title'), null);
  await f.click('saved-scope', 'favorites');
  assert.equal(f.root.querySelectorAll('[data-p-saved]').length, 1);
  await f.input('[data-p-field="query"]', 'Original');
  const search = f.root.querySelector('[data-p-field="query"]'), card = f.root.querySelector('[data-p-saved]');
  search.focus(); search.setSelectionRange(2, 5);
  f.root.querySelector('[data-asset-navigation-toggle]').click();
  assert.equal(f.root.querySelector('[data-p-field="query"]'), search);
  assert.equal(f.root.querySelector('[data-p-saved]'), card);
  assert.equal(f.dom.window.document.activeElement, search);
  assert.equal(search.selectionStart, 2); assert.equal(search.selectionEnd, 5);
  assert.equal(f.root.querySelector('[data-asset-navigation-body]').hidden, true);
  assert.equal(f.stored.get('awiw.asset-navigation.prompts.collapsed'), 'true');
  assert.equal(assertGap().hidden, true);
  const format = f.root.querySelector('[data-p-field="format"]');
  format.focus(); format.value = 'natural'; format.dispatchEvent(new f.dom.window.Event('change', { bubbles: true })); await pause(0);
  assert.equal(f.root.querySelector('[data-asset-navigation-layout]').dataset.assetNavigationCollapsed, 'true');
  assert.equal(assertGap().hidden, true, 'Format redraw retains one sibling gap and the collapsed named rail');
  assert.equal(f.root.querySelector('[data-p-field="query"]').value, 'Original');
  assert.equal(f.control('saved-scope', 'favorites').getAttribute('aria-pressed'), 'true');
  assert.equal(f.dom.window.document.activeElement.dataset.focus, 'saved-format');
  assert.equal(f.current().saved.length, 2, 'navigation changes do not alter saved prompts');
});

test('saved prompt reading exposes the exact channels without opening or changing the working draft', async t => {
  const positive='  Final <scene> & moonlight.\n다시 쓸 아이디어.  ',negative='No <letters> & noise.';
  const f=await domFixture(t,state=>{
    const saved=createDraft({title:'A saved idea',positive:'Earlier source.',negative});
    finalizeDraft(saved,{text:positive,authoring_format:'natural'});
    saved.id='reader-saved';saved.savedView='final';saved.tags=['quiet <night>'];state.saved=[saved];
  });
  const working=structuredClone(f.current().draft);
  await f.click('go','saved');
  const reader=f.root.querySelector('.p-saved-reader');
  assert.equal(reader.open,false);
  assert.deepEqual([...reader.querySelectorAll('pre')].map(node=>node.textContent),[positive,negative]);
  assert.equal(f.root.querySelector('.p-keywords span').textContent,'quiet <night>');
  reader.open=true;
  reader.dispatchEvent(new f.dom.window.Event('toggle'));
  reader.querySelector('.p-saved-reader-content').scrollTop=73;
  await f.click('favorite','saved:reader-saved');
  assert.equal(f.root.querySelector('.p-saved-reader').open,true);
  assert.equal(f.root.querySelector('.p-saved-reader-content').scrollTop,73);
  assert.deepEqual(f.current().draft,working,'reading a saved prompt never replaces or opens the working draft');
  assert.equal(f.current().retainedDrafts.length,0);
});

test('reopening a retained Saved prompt restores the complete unsaved working copy', async t => {
  const f = await domFixture(t, state => {
    state.draft.source = 'original.png';
    state.draft.sourceSnapshot = { source: 'original.png', positive: 'Original source.', negative: 'Original negative.', reference: { type: 'gallery', id: 'original-image' } };
    state.draft.materials = [{ id: 'parked-light', sourceType: 'lighting', sourceId: 'light', name: 'Parked lighting', text: 'Soft light.', authoring_format: 'natural', enabled: false }];
    state.draft.variants.natural.positive = insertMaterial(state.draft.variants.natural.positive, 'Off block.', { sourceType: 'library', sourceId: 'off', name: 'Parked block' });
    state.draft.variants.natural.positive.units[1].enabled = false;
    switchFormat(state.draft, 'tags'); switchFormat(state.draft, 'natural');
  });
  await f.click('finalize'); await f.click('save-current'); await f.settled();
  const id = f.current().draft.savedId, saved = structuredClone(f.current().saved[0]);
  await f.input('[data-p-final]', 'Unsaved Final A.');
  await f.click('compose-view', 'edit'); await f.input('[data-p-source="positive"]', 'Unsaved Draft A.');
  const working = structuredClone(f.current().draft);
  f.client.openFromAsset({ positive: 'Imported B.', source: 'B.png', sourceReference: { type: 'gallery', id: 'B' } });
  const imported = structuredClone(f.current().draft);
  assert.deepEqual(f.current().retainedDrafts[0].draft, working);
  await f.click('go', 'saved'); await f.click('saved-open', id); await f.settled();
  assert.deepEqual(f.current().draft, working, 'reopen must activate the retained edits rather than the older asset snapshot');
  assert.deepEqual(f.current().retainedDrafts.map(item => item.draft), [imported], 'the active imported draft is retained once, without a second copy of A');
  assert.deepEqual(f.current().saved[0], saved, 'reopen must not save over the asset');
  const persisted = await f.call('GET', 'state');
  assert.deepEqual(persisted.state.draft, working);
  assert.deepEqual(persisted.state.retainedDrafts.map(item => item.draft), [imported]);
});

test('Create image follows editable Final availability and waits for successful persistence', async t => {
  const persisted = [], sent = [], f = await domFixture(t, undefined, {
    async openImagePrompt(value) { persisted.push(await f.call('GET', 'state')); sent.push(value); },
  });
  await f.click('compose-view', 'output');
  assert.equal(f.control('image-final').disabled, true);
  await f.click('finalize');
  assert.equal(f.control('image-final').disabled, false);
  await f.input('[data-p-final]', ' \n ');
  assert.equal(f.control('image-final').disabled, true, 'clearing Final must update Create image immediately');
  await f.input('[data-p-final]', '  달빛 고양이 🐈\nExact edited Final.  ');
  assert.equal(f.control('image-final').disabled, false, 'typing a new Final must re-enable Create image immediately');
  const text = f.current().draft.final.text, realFetch = globalThis.fetch;
  let release, saving = false;
  const gate = new Promise(resolve => { release = resolve; });
  f.cleanup(() => { release(); globalThis.fetch = realFetch; });
  globalThis.fetch = async (url, request = {}) => {
    if (request.method === 'PUT') { saving = true; await gate; }
    return realFetch(url, request);
  };
  await f.click('image-final'); await until(() => saving, Boolean);
  assert.equal(f.control('image-final').disabled, true, 'Create image must show that its draft is still being saved');
  assert.equal(f.control('send-final').disabled, true);
  await f.click('image-final'); assert.equal(sent.length, 0);
  release(); await until(() => sent.length, value => value === 1);
  await until(() => f.control('image-final').disabled, value => !value);
  assert.deepEqual(sent, [{ text, negativePrompt: 'Keep this negative.', name: 'Saved A' }]);
  assert.equal(persisted[0].state.draft.final.text, text, 'persistence must finish before the Image handoff');
  assert.equal(f.current().saved.length, 0, 'Image handoff must not create a saved prompt asset');
  globalThis.fetch = async (url, request = {}) => request.method === 'PUT' ? Response.json({ error: { message: 'Fixture disk unavailable' } }, { status: 500 }) : realFetch(url, request);
  await f.input('[data-p-final]', 'Preserve this failed-save Final.'); await f.click('image-final');
  await until(() => f.root.textContent, text => text.includes('Fixture disk unavailable'));
  assert.equal(sent.length, 1, 'a failed save must not navigate to Image');
  assert.equal(f.current().draft.final.text, 'Preserve this failed-save Final.');
  globalThis.fetch = realFetch; await f.click('retry'); await f.settled();
});

test('Create image from saved assets uses their snapshot and restores per-asset button availability', async t => {
  const f = await domFixture(t, state => {
    const valid = finalizeDraft(createDraft({ title: 'Saved Final', positive: 'Exact saved Final.', negative: 'Saved negative.' }));
    const empty = finalizeDraft(createDraft({ title: 'Empty Final', positive: 'Draft only.' }), { text: '' });
    state.saved = [{ ...valid, id: 'valid-final', savedId: 'valid-final', savedView: 'final' }, { ...empty, id: 'empty-final', savedId: 'empty-final', savedView: 'final' }];
  });
  await f.click('finalize'); await f.input('[data-p-final]', ''); await f.click('go', 'saved');
  assert.equal(f.control('saved-image', 'valid-final').disabled, false);
  assert.equal(f.control('saved-image', 'empty-final').disabled, true);
  const realFetch = globalThis.fetch;
  let release, saving = false;
  const gate = new Promise(resolve => { release = resolve; });
  f.cleanup(() => { release(); globalThis.fetch = realFetch; });
  globalThis.fetch = async (url, request = {}) => {
    if (request.method === 'PUT') { saving = true; await gate; }
    return realFetch(url, request);
  };
  await f.click('saved-image', 'valid-final'); await until(() => saving, Boolean);
  assert.equal(f.control('saved-image', 'valid-final').disabled, true);
  assert.equal(f.control('saved-image', 'empty-final').disabled, true);
  release(); await until(() => f.sent.length, value => value === 1);
  await until(() => f.control('saved-image', 'valid-final').disabled, value => !value);
  assert.equal(f.control('saved-image', 'empty-final').disabled, true);
  assert.deepEqual(f.sent[0], { text: 'Exact saved Final.', negativePrompt: 'Saved negative.', name: 'Saved Final' });
  assert.equal(f.current().draft.final.text, '', 'sending a saved asset must retain the active unsaved Final');
  globalThis.fetch = realFetch; await f.settled();
});

test('Prompt Save keeps its icon and puts saving status in its tooltip without saving an implicit asset', async t => {
  const f=await domFixture(t),save=f.control('save-current'),image=save.querySelector('img');
  assert.equal(save.hasAttribute('data-p-status'),true);
  assert.equal(save.getAttribute('aria-label'),'Save work');
  assert.equal(save.dataset.state,'saved');assert.equal(save.getAttribute('aria-busy'),'false');
  assert.match(save.dataset.composerTooltip,/Save work.*Saved locally/);
  assert.equal(save.textContent,'');assert.equal(f.root.querySelector('.p-save-status'),null);
  assert.equal(f.control('save-details'),undefined);
  const realFetch=globalThis.fetch;let release,saving=false;
  const gate=new Promise(resolve=>{release=resolve;});
  f.cleanup(()=>{release();globalThis.fetch=realFetch;});
  globalThis.fetch=async(url,request={})=>{if(request.method==='PUT'){saving=true;await gate;}return realFetch(url,request);};
  await f.click('finalize');await f.input('[data-p-final]','Exact Final while saving.');
  const activeSave=f.control('save-current'),activeImage=activeSave.querySelector('img');
  await until(()=>saving,Boolean);
  assert.equal(activeSave.dataset.state,'saving');assert.equal(activeSave.getAttribute('aria-busy'),'true');
  assert.match(activeSave.dataset.composerTooltip,/Saving/);assert.equal(activeSave.textContent,'');
  assert.equal(activeSave.getAttribute('aria-label'),'Save work');assert.equal(f.control('save-details'),undefined);
  release();await f.settled();await until(()=>activeSave.dataset.state,state=>state==='saved');
  assert.equal(activeSave.querySelector('img'),activeImage,'status painting must preserve the icon node');
  assert.equal(image.getAttribute('src'),activeImage.getAttribute('src'));
  assert.equal(activeSave.getAttribute('aria-busy'),'false');assert.match(activeSave.title,/Saved locally/);
  assert.equal(f.current().saved.length,0,'automatic draft persistence must not create an asset');
  await f.click('save-current');await f.settled();
  const state=await f.call('GET','state');assert.equal(state.state.saved.length,1);
  assert.equal(state.state.saved[0].savedView,'final');assert.equal(state.state.saved[0].final.text,'Exact Final while saving.');
  assert.equal(draftOutput(state.state.saved[0]).positive,'Original A.');
});

test('Prompt save failures use a compact warning with full details and retain native Retry', async t => {
  const f=await domFixture(t),realFetch=globalThis.fetch,error='Disk "D:\\prompts" unavailable.\nKeep the source, Final, and recovery copy.';
  f.cleanup(()=>{globalThis.fetch=realFetch;});
  globalThis.fetch=async(url,request={})=>request.method==='PUT'?Response.json({error:{message:error}},{status:503}):realFetch(url,request);
  await f.input('[data-p-source="positive"]','Source retained through save failure.');await f.click('save-current');
  const warning=await until(()=>f.control('save-details'),Boolean),save=f.control('save-current');
  assert.ok(warning.classList.contains('composer-save-warning'));assert.equal(warning.getAttribute('aria-haspopup'),'dialog');
  assert.equal(warning.textContent,'');assert.ok(warning.dataset.composerTooltip.includes(error));
  assert.equal(save.dataset.state,'error');assert.equal(save.getAttribute('aria-busy'),'false');
  assert.equal(save.textContent,'');assert.ok(save.title.includes(error));
  assert.equal(f.root.querySelector('.p-save-status'),null);
  assert.ok(f.root.querySelector('[data-p-save-warning] [role=alert]').textContent.includes(error));
  assert.equal(f.current().draft.savedId,f.current().saved[0].id);
  await f.click('save-details');
  const dialog=f.root.querySelector('[data-p-dialog]');assert.equal(dialog.hasAttribute('open'),true);
  assert.equal(dialog.querySelector('[data-p-save-error-detail]').textContent,'Could not save prompts: '+error);
  assert.ok(dialog.querySelector('[data-p-action=retry]'));assert.ok(dialog.querySelector('[data-p-action=export]'));
  globalThis.fetch=realFetch;dialog.querySelector('[data-p-action=retry]').click();
  await f.settled();await until(()=>f.root.querySelector('[data-p-dialog]'),value=>!value);
  assert.equal(f.control('save-details'),undefined);assert.equal(f.control('save-current').dataset.state,'saved');
  assert.match(f.control('save-current').dataset.composerTooltip,/Saved locally/);
  const state=await f.call('GET','state');
  assert.equal(draftOutput(state.state.draft).positive,'Source retained through save failure.');
  assert.equal(state.state.saved.length,1);assert.equal(state.state.saved[0].savedView,'draft');
  assert.equal(draftOutput(state.state.saved[0]).positive,'Source retained through save failure.');
});

test('Prompt revision conflicts keep the backend detail and offer native merge and export from the warning', async t => {
  const f=await domFixture(t,state=>{
    state.draft.source='original.png';state.draft.sourceSnapshot={source:'original.png',positive:'Exact original source.',negative:'Exact original negative.',reference:{type:'gallery',id:'original-image'}};
    finalizeDraft(state.draft,{text:'Exact editable Final preserved.'});
  }),remote=await f.call('GET','state');
  remote.state.saved=[{...createDraft({title:'Other browser asset',positive:'Remote prompt.'}),id:'remote-asset'}];
  await f.call('PUT','state',remote);
  await f.input('[data-p-source="positive"]','Local source kept during conflict.');await f.click('save-current');
  const kept=structuredClone(f.current().draft);
  const warning=await until(()=>f.control('save-details'),Boolean);
  assert.match(warning.dataset.composerTooltip,/Another browser/);
  await f.click('save-details');const dialog=f.root.querySelector('[data-p-dialog]');
  assert.ok(dialog.querySelector('[data-p-save-error-detail]').textContent.length);
  assert.match(dialog.textContent,/Another browser changed this collection/);
  assert.equal(dialog.querySelector('[data-p-action=retry]'),null);
  assert.ok(dialog.querySelector('[data-p-action=export]'));assert.ok(dialog.querySelector('[data-p-action=merge-current]'));
  dialog.querySelector('[data-p-action=merge-current]').click();
  await f.settled();await until(()=>f.root.querySelector('[data-p-dialog]'),value=>!value);
  assert.equal(f.control('save-details'),undefined);
  const state=await f.call('GET','state');
  assert.ok(state.state.saved.some(item=>item.id==='remote-asset'),'merge keeps the other browser asset');
  assert.ok(state.state.saved.some(item=>draftOutput(item).positive==='Local source kept during conflict.'),'merge keeps the local saved prompt');
  const recovered=state.state.saved.find(item=>draftOutput(item).positive==='Local source kept during conflict.');
  for(const key of ['sourceSnapshot','variants','materials','final'])assert.deepEqual(recovered[key],kept[key],'native recovery keeps complete '+key);
});

const namedPromptWork=state=>{state.workMetadata={currentId:'work-current',rows:[{type:'draft',id:'work-current',saveKind:'auto',updated_at:'2026-10-17T00:00:00.000Z',deleted_at:null,restored_at:null}]};};
async function addRemotePromptWork(f,title='New work from another browser'){
  const remote=await f.call('GET','state');
  remote.state.retainedDrafts.push({id:remote.state.workMetadata.currentId,draft:structuredClone(remote.state.draft)});
  remote.state.draft=createDraft({title,positive:'A separate remote draft.'});
  remote.state.workMetadata.currentId='work-remote';
  remote.state.workMetadata.rows.push({type:'draft',id:'work-remote',saveKind:'auto',updated_at:'2026-10-17T01:00:00.000Z',deleted_at:null,restored_at:null});
  remote.state.saved.push({...createDraft({title:'Remote saved prompt',positive:'A remote asset.'}),id:'remote-saved'});
  return f.call('PUT','state',remote);
}

test('Prompt Open refreshes other-browser additions while preserving dirty active work and opens the new work',async t=>{
  const f=await domFixture(t,namedPromptWork);
  await f.input('[data-p-source="positive"]','My unfinished local writing.');
  await addRemotePromptWork(f);
  await f.click('open-work');
  await until(()=>f.root.querySelector('[data-p-work-list-loading]'),value=>!value);
  assert.ok(f.control('activate-draft','work-remote'));
  assert.ok(f.control('saved-open','remote-saved'));
  assert.equal(f.root.querySelector('[data-p-work-list-conflict]'),null,'Independent work changes merge without Recover');
  assert.equal(draftOutput(f.current().draft).positive,'My unfinished local writing.');
  assert.equal(f.root.querySelector('[data-p-source="positive"]').value,'My unfinished local writing.');
  assert.equal(f.root.querySelector('[data-p-action="activate-draft"][aria-selected="true"]').dataset.pValue,'work-current');
  await f.click('activate-draft','work-remote');
  assert.equal(f.current().draft.title,'New work from another browser');
  assert.ok(f.current().retainedDrafts.some(row=>row.id==='work-current'&&draftOutput(row.draft).positive==='My unfinished local writing.'));
  await f.settled();
  const stored=await f.call('GET','state');
  assert.ok(stored.state.saved.some(row=>row.id==='remote-saved'));
  assert.ok(stored.state.retainedDrafts.some(row=>row.id==='work-current'&&draftOutput(row.draft).positive==='My unfinished local writing.'));
});

test('Prompt Open preserves both versions of the same changed work using its existing recovery action',async t=>{
  const f=await domFixture(t,namedPromptWork),remote=await f.call('GET','state');
  remote.state.draft=createDraft({title:'Remote version',positive:'Other browser changed this work.'});
  await f.call('PUT','state',remote);
  await f.input('[data-p-source="positive"]','Local version remains editable.');
  await f.click('open-work');
  await until(()=>f.root.querySelector('[data-p-work-list-conflict]'),Boolean);
  assert.equal(draftOutput(f.current().draft).positive,'Local version remains editable.');
  assert.equal(draftOutput((await f.call('GET','state')).state.draft).positive,'Other browser changed this work.');
  assert.equal(f.root.querySelector('[data-p-dialog] [data-p-action="activate-draft"][data-p-value="work-current"]').disabled,true);
  await f.click('merge-current');await f.settled();
  const stored=await f.call('GET','state');
  assert.equal(draftOutput(stored.state.draft).positive,'Other browser changed this work.');
  assert.ok(stored.state.saved.some(row=>draftOutput(row).positive==='Local version remains editable.'));
  assert.equal(f.root.querySelector('[data-p-work-list-conflict]'),null);
});

test('Prompt Open reconciles independent additions after the ordinary autosave already encountered a revision conflict',async t=>{
  const f=await domFixture(t,namedPromptWork);await addRemotePromptWork(f);
  await f.input('[data-p-source="positive"]','Local writing after another browser saved.');
  await until(()=>f.control('save-details'),Boolean);
  await f.click('open-work');
  await until(()=>f.root.querySelector('[data-p-work-list-loading]'),value=>!value);
  assert.equal(f.root.querySelector('[data-p-work-list-conflict]'),null);
  assert.ok(f.control('activate-draft','work-remote'));
  assert.equal(draftOutput(f.current().draft).positive,'Local writing after another browser saved.');
  await f.settled();
  assert.equal(f.control('save-details'),undefined);
});

test('Prompt Open merges edits typed while its fresh state request is pending',async t=>{
  const f=await domFixture(t,namedPromptWork);await addRemotePromptWork(f);
  const realFetch=globalThis.fetch;let release,started=false;
  const gate=new Promise(resolve=>{release=resolve;});
  globalThis.fetch=async(url,options={})=>{const response=await realFetch(url,options);if(String(url)==='/api/prompts/state'&&(options.method||'GET')==='GET'){started=true;await gate;}return response;};
  f.cleanup(()=>{release();globalThis.fetch=realFetch;});
  await f.click('open-work');await until(()=>started,Boolean);
  await f.input('[data-p-source="positive"]','Typed after the list request began.');
  release();globalThis.fetch=realFetch;
  await until(()=>f.root.querySelector('[data-p-work-list-loading]'),value=>!value);
  assert.ok(f.control('activate-draft','work-remote'));
  assert.equal(f.root.querySelector('[data-p-work-list-conflict]'),null);
  assert.equal(f.root.querySelector('[data-p-source="positive"]').value,'Typed after the list request began.');
  await f.settled();
  assert.equal(draftOutput((await f.call('GET','state')).state.draft).positive,'Typed after the list request began.');
});

test('Prompt Open waits for an autosave started during its GET instead of treating independent edits as a content conflict',async t=>{
  const f=await domFixture(t,namedPromptWork);await addRemotePromptWork(f);
  const realFetch=globalThis.fetch;let releaseRead,releaseWrite,reading=false,writing=false;
  const readGate=new Promise(resolve=>{releaseRead=resolve;}),writeGate=new Promise(resolve=>{releaseWrite=resolve;});
  globalThis.fetch=async(url,options={})=>{
    if(String(url)==='/api/prompts/state'&&(options.method||'GET')==='GET'){const response=await realFetch(url,options);reading=true;await readGate;return response;}
    if(String(url)==='/api/prompts/state'&&options.method==='PUT'){writing=true;await writeGate;}
    return realFetch(url,options);
  };
  f.cleanup(()=>{releaseRead();releaseWrite();globalThis.fetch=realFetch;});
  await f.click('open-work');await until(()=>reading,Boolean);
  await f.input('[data-p-source="positive"]','Typing started an overlapping autosave.');
  await until(()=>writing,Boolean);releaseRead();await pause(15);
  assert.ok(f.root.querySelector('[data-p-work-list-loading]'),'The list waits while the in-flight write settles');
  assert.equal(f.root.querySelector('[data-p-work-list-conflict]'),null);
  releaseWrite();globalThis.fetch=realFetch;
  await until(()=>f.root.querySelector('[data-p-work-list-loading]'),value=>!value);
  assert.equal(f.root.querySelector('[data-p-work-list-conflict]'),null);
  assert.ok(f.control('activate-draft','work-remote'));
  assert.equal(draftOutput(f.current().draft).positive,'Typing started an overlapping autosave.');
  assert.equal(f.root.querySelector('[data-p-action="activate-draft"][aria-selected="true"]').dataset.pValue,'work-current');
  await f.settled();
});

test('a successful Prompt Open GET cannot clear an earlier failed disk save before a real successful write',async t=>{
  const f=await domFixture(t,namedPromptWork),realFetch=globalThis.fetch;
  globalThis.fetch=async(url,options={})=>String(url)==='/api/prompts/state'&&options.method==='PUT'?Response.json({error:{message:'Prompt disk is unavailable.'}},{status:507}):realFetch(url,options);
  f.cleanup(()=>{globalThis.fetch=realFetch;});
  await f.input('[data-p-source="positive"]','Keep the unsaved local source and warning.');
  await until(()=>f.control('save-details'),Boolean);
  await addRemotePromptWork(f);
  await f.click('open-work');await until(()=>f.root.querySelector('[data-p-work-list-loading]'),value=>!value);
  assert.ok(f.control('activate-draft','work-remote'),'Independent remote additions are visible despite the disk error');
  assert.equal(f.root.querySelector('[data-p-work-list-conflict]'),null);
  assert.match(f.control('save-details').dataset.composerTooltip,/Prompt disk is unavailable/);
  assert.equal(JSON.parse(f.stored.get('awiw.prompts.recovery.v1')).dirty,true);
  assert.equal(draftOutput(f.current().draft).positive,'Keep the unsaved local source and warning.');
  assert.equal(draftOutput((await f.call('GET','state')).state.draft).positive,'A separate remote draft.','GET is not proof that local content was saved');
  globalThis.fetch=realFetch;await f.click('cancel');await f.click('retry');await f.settled();
  assert.equal(f.control('save-details'),undefined);
});

test('Prompt Open read failures retain current work and previous rows and support retry',async t=>{
  const f=await domFixture(t,namedPromptWork),realFetch=globalThis.fetch;
  globalThis.fetch=async(url,options={})=>String(url)==='/api/prompts/state'&&(options.method||'GET')==='GET'?Response.json({error:{message:'Saved list is temporarily offline.'}},{status:503}):realFetch(url,options);
  f.cleanup(()=>{globalThis.fetch=realFetch;});
  await f.input('[data-p-source="positive"]','Keep this through a list failure.');
  await f.click('open-work');
  const warning=await until(()=>f.root.querySelector('[data-p-work-list-error]'),Boolean);
  assert.equal(warning.textContent,'Saved list is temporarily offline.');
  assert.ok(f.control('activate-draft','work-current'));
  assert.equal(draftOutput(f.current().draft).positive,'Keep this through a list failure.');
  globalThis.fetch=realFetch;await f.click('open-work');
  await until(()=>f.root.querySelector('[data-p-work-list-loading]'),value=>!value);
  assert.equal(f.root.querySelector('[data-p-work-list-error]'),null);
});

test('Prompt Open ignores delayed list responses after cancellation or unmount',async t=>{
  const f=await domFixture(t,namedPromptWork);await addRemotePromptWork(f);
  const realFetch=globalThis.fetch;let release,started=false;
  const gate=new Promise(resolve=>{release=resolve;});
  globalThis.fetch=async(url,options={})=>{const response=await realFetch(url,options);if(String(url)==='/api/prompts/state'&&(options.method||'GET')==='GET'){started=true;await gate;}return response;};
  f.cleanup(()=>{release();globalThis.fetch=realFetch;});
  const before=structuredClone(f.current());
  await f.click('open-work');await until(()=>started,Boolean);
  await f.click('cancel');f.client.unmount();release();await pause(10);
  assert.deepEqual(f.current(),before,'Unmounted reads cannot mutate the retained collection or its revision');
  assert.equal(f.root.querySelector('[data-p-dialog]'),null);
});
