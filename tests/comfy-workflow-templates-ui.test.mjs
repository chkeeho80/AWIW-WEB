import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createComfyWorkflowTemplates } from '../src/comfy-workflow-templates.js';
import { createNodeBridge } from '../src/comfy-node-bridge.js';
import { setLocale } from '../src/i18n.js';
import { workflowUpscaleDimensions } from '../src/comfy-workflow-resolution.js';

const channel = 'awiw-comfy-workflow';
const tick = () => new Promise(resolve => setImmediate(resolve));
const flush = async () => { await tick(); await tick(); };
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const recipe = (patch = {}) => ({
  id: 'krea2-turbo', name: 'Krea2 Turbo', available: true, nodeCount: 9, settingsVersion:1,
  optionalMultilineText:true, optionalRefiner:true, optionalUpscale:true,
  components: [
    { kind: 'model', label: 'Diffusion model', name: 'KR2\\krea2_turbo_bf16.safetensors', status: 'ready', candidates: [] },
    { kind: 'clip', label: 'Text encoder', name: 'qwen3vl_4b_bf16.safetensors', status: 'ready', candidates: [] },
    { kind: 'vae', label: 'VAE', name: 'qwen_image_vae.safetensors', status: 'ready', candidates: [] },
  ], ...patch,
});
const catalog = (patch = {}) => ({ sessionId: 'session-one', catalogToken: 'catalog-one', recipes: [recipe()], ...patch });
const receipt = (post, patch = {}) => ({
  ok: true, sessionId: post.message.sessionId, catalogToken: post.message.catalogToken,
  recipeId: post.message.recipeId, status: 'created', workflowName: 'AWIW · Krea2 Turbo',
  useMultilineText:post.message.useMultilineText,useRefiner:post.message.useRefiner,useUpscale:post.message.useUpscale,
  settingsVersion:1,output:post.message.output,refiner:post.message.refiner||null,upscale:post.message.upscale?{...post.message.upscale,...Object.fromEntries(Object.entries(workflowUpscaleDimensions(post.message.width,post.message.height,post.message.upscale.target)||{}).filter(([key])=>['width','height'].includes(key)))}:null,
  nodeCount:9+[post.message.useMultilineText,post.message.useRefiner,post.message.useUpscale].filter(Boolean).length, ...patch,
});

function browser(t, { timeoutMs = 5000, onCheck, onLauncher, onModels, onUpdates } = {}) {
  const dom = new JSDOM('<!doctype html><button id="opener">Create workflow</button><div id="templates"></div>', { url: 'http://localhost:4173/#comfy/workspace' });
  const keys = ['window', 'document', 'location', 'localStorage', 'AbortController', 'CustomEvent'];
  const saved = Object.fromEntries(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const key of keys) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: dom.window[key] });
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  setLocale('en');
  const posts = [], toasts = [];
  const bridge = createNodeBridge({ channel, eventTarget: dom.window, timeoutMs });
  const controller = createComfyWorkflowTemplates({ esc, bridge, onCheck, onLauncher, onModels, onUpdates, toast: message => toasts.push(message) });
  const h = {
    window: dom.window, host: dom.window.document.getElementById('templates'), posts, toasts, bridge, controller,
    frame(url = 'http://localhost:8188/') {
      const frame = dom.window.document.createElement('div');
      frame.dataset.source = url;
      frame.contentWindow = { postMessage(message, origin) { posts.push({ frame, message: structuredClone(message), origin }); } };
      return frame;
    },
    emit(frame, data, patch = {}) { dom.window.dispatchEvent(new dom.window.MessageEvent('message', { source: frame.contentWindow, origin: new URL(frame.dataset.source).origin, data, ...patch })); },
    reply(post, data, patch = {}, eventPatch = {}) { h.emit(post.frame, { channel, version: 1, type: 'result', requestId: post.message.requestId, ok: true, data, ...patch }, eventPatch); },
    fail(post, code, message = 'Native failure') { h.reply(post, null, { ok: false, error: { code, message } }); },
    ready(frame, sessionId = 'session-one') { h.emit(frame, { channel, version: 1, type: 'ready', sessionId }); },
    latest(type) { return posts.filter(post => post.message.type === type).at(-1); },
    all(type) { return posts.filter(post => post.message.type === type); },
    button(action) { return h.host.querySelector(`[data-workflow-template="${action}"]`); },
    click(action) { const button = h.button(action); assert.ok(button, `Expected ${action} button`); button.click(); },
    change(selector, value, event = 'change') {
      const input = h.host.querySelector(selector); assert.ok(input, `Expected ${selector}`);
      input.value = value; input.dispatchEvent(new dom.window.Event(event, { bubbles: true }));
    },
  };
  t.after(() => {
    controller.unmount(); bridge.disconnect(); setLocale('en'); dom.window.close();
    for (const [key, descriptor] of Object.entries(saved)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
  });
  return h;
}

async function opened(t, { data = catalog(), timeoutMs } = {}) {
  const h = browser(t, { timeoutMs });
  h.controller.mount(h.host); const frame = h.frame(); h.controller.setFrame(frame);
  h.window.document.getElementById('opener').focus(); h.controller.open();
  h.reply(h.latest('discover'), data); await flush();
  return { ...h, activeFrame: frame };
}

test('opening checks models and shows ready components without creating or running a workflow', async t => {
  const h = await opened(t);
  assert.ok(h.host.querySelector('dialog[open]')); assert.equal(h.all('discover').length, 1);
  assert.equal(h.all('apply').length, 0); assert.equal(h.posts.length, 1);
  assert.equal(h.button('create').disabled, false);
  assert.match(h.host.textContent, /Base models ready/); assert.match(h.host.textContent, /krea2_turbo_bf16/);
  assert.match(h.host.textContent, /qwen3vl_4b_bf16/); assert.match(h.host.textContent, /qwen_image_vae/);
  h.controller.open(); assert.equal(h.all('discover').length, 1); assert.equal(h.host.querySelectorAll('dialog').length, 1);
});

test('missing model files remain visible and disable creation', async t => {
  const missing = recipe({ available: false, reason: 'Missing VAE.', components: [
    ...recipe().components.slice(0, 2), { kind: 'vae', label: 'VAE', name: '', status: 'missing', candidates: [] },
  ] });
  const h = await opened(t, { data: catalog({ recipes: [missing] }) });
  assert.match(h.host.textContent, /Models need attention/); assert.match(h.host.textContent, /Not found/);
  assert.equal(h.button('create').disabled, true); h.click('create'); await h.controller.create();
  assert.equal(h.all('apply').length, 0); assert.equal(h.toasts.length, 0);
});

test('an explicit create sends the selected catalog, recipe, dimensions and exact Unicode prompt once', async t => {
  const h = await opened(t);
  const prompt = '  밤하늘의 고양이 🌌\nsoft light, café\n  ';
  h.change('[data-template-resolution]', '832x1216');
  h.change('[data-template-prompt]', prompt, 'input');
  h.click('create'); h.click('create'); await h.controller.create();
  const post = h.latest('apply');
  assert.equal(h.all('apply').length, 1);
  assert.deepEqual(Object.fromEntries(['sessionId', 'catalogToken', 'recipeId', 'width', 'height', 'prompt'].map(key => [key, post.message[key]])), {
    sessionId: 'session-one', catalogToken: 'catalog-one', recipeId: 'krea2-turbo', width: 832, height: 1216, prompt,
  });
  assert.equal(h.button('close').disabled, true); assert.equal(h.button('refresh').disabled, true);
  assert.equal(h.host.querySelector('[data-template-prompt]').disabled, true);
  h.reply(post, receipt(post)); await flush();
  assert.equal(h.host.querySelector('dialog'), null); assert.equal(h.toasts.length, 1);
  assert.match(h.toasts[0], /Opened AWIW · Krea2 Turbo/);
  assert.equal(h.window.document.activeElement.id, 'opener');
});

test('the default square workflow permits an empty starting prompt', async t => {
  const h = await opened(t); h.click('create');
  const post = h.latest('apply');
  assert.equal(post.message.width, 1024); assert.equal(post.message.height, 1024); assert.equal(post.message.prompt, '');
  assert.equal(post.message.useMultilineText,false);
  assert.equal(post.message.useRefiner,false);assert.equal(post.message.useUpscale,false);
});

test('advanced processing starts collapsed and explains the selected image operations',async t=>{
  const h=await opened(t),advanced=h.host.querySelector('[data-template-advanced]');
  assert.equal(h.host.querySelector('h2').textContent,'Create workflow');
  assert.equal(advanced.open,false);
  assert.equal(advanced.querySelector('summary').textContent,'AdvancedOptional processing');
  for(const option of advanced.querySelectorAll('input')){
    assert.equal(option.checked,false);assert.equal(option.disabled,false);
  }
  assert.match(advanced.textContent,/Polish mode/);assert.match(advanced.textContent,/installed SeedVR2 models/);
  assert.match(advanced.textContent,/not downloaded automatically/);
  assert.equal(h.all('apply').length,0);
});

for(const [refiner,upscale] of [[true,false],[false,true],[true,true]])test(`advanced selection refiner=${refiner} upscale=${upscale} is created with the exact selected node count`,async t=>{
  const h=await opened(t);h.host.querySelector('[data-template-advanced]').open=true;
  if(refiner)h.host.querySelector('[data-template-refiner]').click();
  if(upscale)h.host.querySelector('[data-template-upscale]').click();
  assert.equal(h.host.querySelector('[data-template-selection-summary]').textContent,`${Number(refiner)+Number(upscale)} selected`);
  h.click('create');const post=h.latest('apply');
  assert.equal(post.message.useRefiner,refiner);assert.equal(post.message.useUpscale,upscale);
  assert.equal(post.message.useMultilineText,false);
  assert.equal(h.host.querySelector('[data-template-refiner]').disabled,true);
  assert.equal(h.host.querySelector('[data-template-upscale]').disabled,true);
  h.reply(post,receipt(post));await flush();assert.equal(h.toasts.length,1);
});

test('advanced selections, expansion and prompt survive repaint and catalog refresh',async t=>{
  const h=await opened(t);h.host.querySelector('[data-template-advanced]').open=true;
  h.host.querySelector('[data-template-refiner]').click();h.host.querySelector('[data-template-upscale]').click();
  h.host.querySelector('[data-template-multiline]').click();h.change('[data-template-prompt]','원본 프롬프트','input');
  h.change('[data-template-width]','1152','input');h.change('[data-template-recipe]','krea2-turbo');
  assert.equal(h.host.querySelector('[data-template-advanced]').open,true);
  h.click('refresh');h.reply(h.latest('discover'),catalog({catalogToken:'fresh'}));await flush();
  assert.equal(h.host.querySelector('[data-template-advanced]').open,true);
  for(const option of h.host.querySelectorAll('[data-template-option]'))assert.equal(option.checked,true);
  assert.equal(h.host.querySelector('[data-template-selection-summary]').textContent,'3 selected');
  assert.equal(h.host.querySelector('[data-template-prompt]').value,'원본 프롬프트');
  assert.equal(h.host.querySelector('[data-template-width]').value,'1152');
  h.click('create');const post=h.latest('apply');assert.equal(receipt(post).nodeCount,12);
  h.reply(post,receipt(post));await flush();assert.equal(h.toasts.length,1);
});

test('older node packs disable unsupported options and cannot retain stale processing selections',async t=>{
  const h=await opened(t);h.host.querySelector('[data-template-advanced]').open=true;
  h.host.querySelector('[data-template-refiner]').click();h.host.querySelector('[data-template-upscale]').click();
  h.click('refresh');h.reply(h.latest('discover'),catalog({recipes:[recipe({optionalRefiner:undefined,optionalUpscale:undefined})]}));await flush();
  for(const selector of ['[data-template-refiner]','[data-template-upscale]']){
    const option=h.host.querySelector(selector);assert.equal(option.disabled,true);assert.equal(option.checked,false);option.click();
  }
  assert.equal(h.host.querySelector('[data-template-multiline]').disabled,false);
  assert.match(h.host.textContent,/Update the AWIW node pack/);
  h.click('create');const post=h.latest('apply');
  assert.equal(post.message.useRefiner,false);assert.equal(post.message.useUpscale,false);
  h.reply(post,receipt(post,{useRefiner:undefined,useUpscale:undefined}));await flush();assert.equal(h.toasts.length,1);
});

test('selected processing nodes cannot be silently omitted from a creation receipt',async t=>{
  const h=await opened(t);h.host.querySelector('[data-template-refiner]').click();h.host.querySelector('[data-template-upscale]').click();
  h.click('create');const post=h.latest('apply');h.reply(post,receipt(post,{nodeCount:9}));await flush();
  assert.equal(h.toasts.length,0);assert.match(h.host.querySelector('[role="alert"]').textContent,/could not be confirmed/);
});

test('Multiline Text is optional and a checked choice is sent explicitly',async t=>{
  const h=await opened(t),checkbox=h.host.querySelector('[data-template-multiline]');
  assert.equal(checkbox.checked,false);checkbox.click();h.click('create');
  const post=h.latest('apply');assert.equal(post.message.useMultilineText,true);
  h.reply(post,receipt(post));await flush();assert.equal(h.toasts.length,1);
});

test('custom dimensions preserve focus and reach the recipe without rounding',async t=>{
  const h=await opened(t),width=h.host.querySelector('[data-template-width]');width.focus();
  h.change('[data-template-width]','1152','input');h.change('[data-template-height]','896','input');
  assert.equal(h.host.querySelector('[data-template-resolution]').value,'custom');
  assert.equal(h.window.document.activeElement,width);assert.equal(h.button('create').disabled,false);
  h.click('create');assert.equal(h.latest('apply').message.width,1152);assert.equal(h.latest('apply').message.height,896);
});

test('invalid custom sizes block mutation and a preset restores valid dimensions',async t=>{
  const h=await opened(t);
  for(const value of ['','511','513','2112','1024.5']){
    h.change('[data-template-width]',value,'input');assert.equal(h.button('create').disabled,true);
    await h.controller.create();assert.equal(h.all('apply').length,0);
    assert.equal(h.host.querySelector('[data-template-width]').getAttribute('aria-invalid'),'true');
  }
  h.change('[data-template-resolution]','1344x768');
  assert.equal(h.host.querySelector('[data-template-width]').value,'1344');
  assert.equal(h.host.querySelector('[data-template-height]').value,'768');
  assert.equal(h.button('create').disabled,false);h.click('create');
  assert.equal(h.latest('apply').message.width,1344);assert.equal(h.latest('apply').message.height,768);
});

for (const code of ['stale-catalog', 'stale-session', 'recipe-unavailable']) test(`${code} requires checking models again and an explicit create`, async t => {
  const h = await opened(t); h.click('create'); h.fail(h.latest('apply'), code, 'Required model is missing'); await flush();
  assert.ok(h.host.querySelector('[role="alert"]')); assert.equal(h.button('create').disabled, true);
  h.ready(h.activeFrame, 'session-new'); await flush();
  assert.equal(h.all('discover').length, 1); assert.equal(h.all('apply').length, 1);
  h.click('refresh'); h.reply(h.latest('discover'), catalog({ sessionId: 'session-new', catalogToken: 'catalog-new' })); await flush();
  assert.equal(h.all('apply').length, 1); h.click('create');
  assert.equal(h.all('apply').length, 2); assert.equal(h.latest('apply').message.catalogToken, 'catalog-new');
  assert.equal(h.latest('apply').message.sessionId, 'session-new');
});

test('an unconfirmed apply timeout never automatically replays a possibly successful creation', async t => {
  const h = await opened(t, { timeoutMs: 20 }); h.click('create'); const post = h.latest('apply');
  await new Promise(resolve => setTimeout(resolve, 40)); await flush();
  assert.match(h.host.querySelector('[role="alert"]').textContent, /could not be confirmed/);
  h.ready(h.activeFrame, 'session-two'); h.reply(post, receipt(post)); await flush();
  assert.equal(h.toasts.length, 0); assert.equal(h.all('apply').length, 1); assert.equal(h.all('discover').length, 1);
  h.click('refresh'); h.reply(h.latest('discover'), catalog()); await flush();
  assert.equal(h.all('apply').length, 1); assert.equal(h.button('create').disabled, false);
});

for (const [label, patch] of Object.entries({
  wrongSession: { sessionId: 'other' }, missingName: { workflowName: undefined }, emptyName: { workflowName: '' },
  blankName: { workflowName: '  \n ' }, wrongRecipe: { recipeId: 'other-recipe' }, wrongCatalog: { catalogToken: 'other-catalog' },
  missingRecipe: { recipeId: undefined }, missingCatalog: { catalogToken: undefined }, wrongStatus: { status: 'queued' },
  missingCount: { nodeCount: undefined }, fractionalCount: { nodeCount: 2.5 }, zeroCount: { nodeCount: 0 },
  wrongCount: { nodeCount: 7 }, wrongTextOption: {useMultilineText:true}, missingTextOption:{useMultilineText:undefined},
  wrongRefinerOption:{useRefiner:true},missingRefinerOption:{useRefiner:undefined},
  wrongUpscaleOption:{useUpscale:true},missingUpscaleOption:{useUpscale:undefined},
})) test(`an invalid ${label} creation receipt cannot report success`, async t => {
  const h = await opened(t); h.click('create'); const post = h.latest('apply'); h.reply(post, receipt(post, patch)); await flush();
  assert.equal(h.toasts.length, 0); assert.match(h.host.querySelector('[role="alert"]').textContent, /could not be confirmed/);
  h.ready(h.activeFrame, 'session-two'); await flush(); assert.equal(h.all('apply').length, 1);
});

test('a reply from another window, origin or request cannot complete creation', async t => {
  const h = await opened(t); h.click('create'); const post = h.latest('apply');
  h.reply(post, receipt(post), {}, { source: h.frame().contentWindow });
  h.reply(post, receipt(post), {}, { origin: 'https://example.com' });
  h.reply(post, receipt(post), { requestId: 'another-request' });
  h.reply(post, receipt(post), { channel: 'awiw-comfy-prompt' });
  await flush(); assert.equal(h.toasts.length, 0); assert.ok(h.host.querySelector('dialog'));
  assert.match(h.host.querySelector('[role="status"]').textContent, /Opening a new workflow/);
  h.reply(post, receipt(post)); await flush(); assert.equal(h.toasts.length, 1);
});

for (const [label, data] of Object.entries({
  missingSession: catalog({ sessionId: undefined }), emptyToken: catalog({ catalogToken: '' }),
  noRecipes: catalog({ recipes: [] }), stringAvailability: catalog({ recipes: [recipe({ available: 'true' })] }),
  nullRecipe: catalog({ recipes: [null] }), duplicateRecipeIds: catalog({ recipes: [recipe(), recipe()] }),
  emptyRecipeId: catalog({ recipes: [recipe({ id: '' })] }), emptyRecipeName: catalog({ recipes: [recipe({ name: '' })] }),
  nullComponent: catalog({ recipes: [recipe({ components: [null] })] }),
  nonTextComponent: catalog({ recipes: [recipe({ components: [{ label: 'Model', name: { file: 'model.safetensors' } }] })] }),
  missingComponents: catalog({ recipes: [recipe({ components: undefined })] }),
  missingCount: catalog({ recipes: [recipe({ nodeCount: undefined })] }),
  invalidCount: catalog({ recipes: [recipe({ nodeCount: 1.5 })] }),
  invalidRefinerCapability:catalog({recipes:[recipe({optionalRefiner:'true'})]}),
  invalidUpscaleCapability:catalog({recipes:[recipe({optionalUpscale:1})]}),
})) test(`malformed ${label} discovery cannot enable workflow creation`, async t => {
  const h = await opened(t, { data });
  assert.ok(h.host.querySelector('[role="alert"]')); assert.equal(h.button('create').disabled, true);
  assert.equal(h.all('apply').length, 0); assert.equal(h.toasts.length, 0);
});

test('reload during creation cancels its generation and requires a manual model check', async t => {
  const h = await opened(t); h.click('create'); const post = h.latest('apply');
  h.activeFrame.dispatchEvent(new h.window.Event('load')); h.ready(h.activeFrame, 'next-session');
  h.reply(post, receipt(post)); await flush();
  assert.equal(h.toasts.length, 0); assert.equal(h.all('apply').length, 1); assert.equal(h.all('discover').length, 1);
  assert.match(h.host.querySelector('[role="alert"]').textContent, /could not be confirmed/);
});

test('switching frames during creation cannot accept the old frame receipt or auto-create in the next frame', async t => {
  const h = await opened(t); h.click('create'); const post = h.latest('apply');
  const next = h.frame('http://localhost:8288/'); h.controller.setFrame(next); h.ready(next, 'next-session');
  h.reply(post, receipt(post)); await flush();
  assert.equal(h.toasts.length, 0); assert.equal(h.all('apply').length, 1); assert.equal(h.all('discover').length, 1);
  assert.match(h.host.querySelector('[role="alert"]').textContent, /could not be confirmed/);
});

test('unmount ignores a late receipt and remount never replays the creation', async t => {
  const h = await opened(t); h.click('create'); const post = h.latest('apply');
  h.controller.unmount(); h.reply(post, receipt(post)); await flush();
  h.controller.mount(h.host); h.controller.setFrame(h.activeFrame); h.ready(h.activeFrame); await flush();
  assert.equal(h.toasts.length, 0); assert.equal(h.all('apply').length, 1); assert.equal(h.host.querySelector('dialog'), null);
});

test('a late model check from a previous dialog cannot overwrite the newly opened dialog', async t => {
  const h = browser(t); h.controller.mount(h.host); const frame = h.frame(); h.controller.setFrame(frame); h.controller.open();
  const previous = h.latest('discover'); h.click('close'); h.controller.open(); const current = h.latest('discover');
  h.reply(previous, catalog({ recipes: [recipe({ name: 'Stale choice' })] })); await flush();
  assert.doesNotMatch(h.host.textContent, /Stale choice/); assert.equal(h.button('create').disabled, true);
  h.reply(current, catalog({ catalogToken: 'catalog-current' })); await flush(); h.click('create');
  assert.equal(h.latest('apply').message.catalogToken, 'catalog-current');
});

test('reload during discovery ignores stale inventory and accepts only the current generation', async t => {
  const h = browser(t); h.controller.mount(h.host); const frame = h.frame(); h.controller.setFrame(frame); h.controller.open();
  const previous = h.latest('discover'); frame.dispatchEvent(new h.window.Event('load')); const current = h.latest('discover');
  h.reply(previous, catalog()); await flush(); assert.equal(h.button('create').disabled, true);
  h.reply(current, catalog({ catalogToken: 'fresh-catalog' })); await flush();
  assert.equal(h.button('create').disabled, false); assert.equal(h.all('apply').length, 0);
});

test('offline opening explains how to start ComfyUI without posting a request', t => {
  const h = browser(t); h.controller.mount(h.host); h.controller.open();
  assert.match(h.host.querySelector('[role="alert"]').textContent, /Start ComfyUI in Launcher/);
  assert.equal(h.posts.length, 0); assert.equal(h.button('create').disabled, true);
});

test('model and prompt markup is displayed as text without creating executable DOM', async t => {
  const h = await opened(t, { data: catalog({ recipes: [recipe({ name: '<img src=x onerror=alert(1)>', components: [{ kind: 'model', name: '<script>bad()</script>', label: 'Model' }] })] }) });
  const prompt = '</textarea><img src=x onerror=alert(2)>';
  h.change('[data-template-prompt]', prompt, 'input');
  h.change('[data-template-recipe]', 'krea2-turbo');
  assert.equal(h.host.querySelector('img,script,iframe'), null);
  assert.match(h.host.textContent, /<script>bad\(\)<\/script>/);
  assert.equal(h.host.querySelector('[data-template-prompt]').value, prompt);
});

test('a cached iframe cannot bypass a fresh offline check or expose the raw fetch failure',async t=>{
  let checks=0;const h=browser(t,{onCheck:async()=>{checks++;return 'offline';}});
  h.controller.mount(h.host);h.controller.setFrame(h.frame());h.controller.openFromMetadata(metadataDraft());await flush();
  assert.equal(checks,1);assert.equal(h.all('discover').length,0);assert.equal(h.all('apply').length,0);
  assert.match(h.host.textContent,/ComfyUI is not running or cannot be reached/);
  assert.match(h.host.textContent,/image metadata and selected settings are kept/);
  assert.equal(h.host.querySelector('[role="alert"]'),null);assert.equal(h.button('create'),null);
  assert.equal(h.button('refresh').textContent,'Check connection again');
  h.click('refresh');await flush();assert.equal(checks,2);assert.equal(h.all('discover').length,0);
});

test('offline availability revokes a ready cached catalog and recovery never automatically creates',async t=>{
  let status='ready';const h=browser(t,{onCheck:async()=>status});
  h.controller.mount(h.host);h.controller.setFrame(h.frame());h.controller.open();await flush();h.reply(h.latest('discover'),catalog());await flush();
  h.change('[data-template-prompt]','keep this text','input');h.change('[data-template-output="format"]','webp');
  status='stale';h.controller.setAvailability('stale');assert.equal(h.button('create'),null);
  await h.controller.create();assert.equal(h.all('apply').length,0);
  status='ready';h.controller.setAvailability('ready');await flush();
  assert.equal(h.all('discover').length,2);h.reply(h.latest('discover'),catalog({catalogToken:'renewed'}));await flush();
  assert.equal(h.host.querySelector('[data-template-prompt]').value,'keep this text');
  assert.equal(h.host.querySelector('[data-template-output="format"]').value,'webp');
  assert.equal(h.all('apply').length,0);assert.equal(h.button('create').disabled,false);
});

test('the create action checks the server again and stops if ComfyUI went away after discovery',async t=>{
  let status='ready',checks=0;const h=browser(t,{onCheck:async()=>{checks++;return status;}});
  h.controller.mount(h.host);h.controller.setFrame(h.frame());h.controller.open();await flush();h.reply(h.latest('discover'),catalog());await flush();
  status='offline';h.click('create');h.controller.create();await flush();
  assert.equal(checks,2);assert.equal(h.all('apply').length,0);assert.match(h.host.textContent,/cannot be reached/);
});

test('fresh checks guard both discovery and apply, and duplicate create clicks launch only once',async t=>{
  let checks=0;const h=browser(t,{onCheck:async()=>{checks++;return 'ready';}});
  h.controller.mount(h.host);h.controller.setFrame(h.frame());h.controller.open();await flush();
  h.reply(h.latest('discover'),catalog());await flush();h.click('create');h.click('create');await flush();
  assert.equal(checks,2);assert.equal(h.all('apply').length,1);h.reply(h.latest('apply'),receipt(h.latest('apply')));await flush();
  assert.equal(h.toasts.length,1);
});

test('native discovery failures recheck connection before classifying an error',async t=>{
  let status='ready';const h=browser(t,{onCheck:async()=>status});
  h.controller.mount(h.host);h.controller.setFrame(h.frame());h.controller.open();await flush();
  status='offline';h.fail(h.latest('discover'),'fetch-failed','Failed to fetch');await flush();
  assert.match(h.host.textContent,/cannot be reached/);assert.doesNotMatch(h.host.textContent,/Failed to fetch/);
  assert.equal(h.host.querySelector('[role="alert"]'),null);
});

test('the explicit launcher detour preserves metadata and review edits until the resumed workspace is ready',async t=>{
  let launches=0,status='ready';const h=browser(t,{onCheck:async()=>status,onLauncher:()=>{launches++;h.controller.unmount();}});
  h.controller.mount(h.host);h.controller.setFrame(h.frame());h.controller.openFromMetadata(metadataDraft());await flush();
  h.reply(h.latest('discover'),extendedCatalog());await flush();
  h.change('[data-template-prompt]','reviewed draft','input');h.change('[data-template-output="format"]','webp');
  h.host.querySelector('[data-template-refiner]').click();h.change('[data-template-refiner-strength]','1.15');
  status='offline';h.controller.setAvailability('offline');h.click('launcher');
  assert.equal(launches,1);assert.deepEqual(h.controller.getResumeInfo(),{name:'원본.png'});assert.equal(h.host.querySelector('dialog'),null);
  status='ready';h.controller.mount(h.host);h.controller.setFrame(h.frame());await flush();
  h.reply(h.latest('discover'),extendedCatalog({catalogToken:'after-start'}));await flush();
  assert.equal(h.controller.getResumeInfo(),null);assert.equal(h.host.querySelector('[data-template-prompt]').value,'reviewed draft');
  assert.equal(h.host.querySelector('[data-template-output="format"]').value,'webp');
  assert.equal(h.host.querySelector('[data-template-refiner]').checked,true);assert.equal(h.host.querySelector('[data-template-refiner-strength]').value,'1.15');
  assert.equal(h.all('apply').length,0);
  status='offline';h.controller.setAvailability('offline');h.click('launcher');h.controller.clearResume();h.controller.mount(h.host);await flush();
  assert.equal(h.host.querySelector('dialog'),null);assert.equal(h.controller.getResumeInfo(),null);
});

for(const metadata of [false,true])test(`Model Hub detour preserves ${metadata?'metadata':'basic'} workflow edits and rechecks files on return`,async t=>{
  const requests=[];const h=browser(t,{onModels:request=>{requests.push(request);h.controller.unmount();}});
  h.controller.mount(h.host);h.controller.setFrame(h.frame());
  if(metadata)h.controller.openFromMetadata(metadataDraft({recipeId:'qwen-image-2.1'}));else h.controller.open();
  const missing=recipe({id:'qwen-image-2.1',name:'Qwen Image 2.1',available:false,reasonCode:'missing_files',components:[{kind:'model',label:'Diffusion model',name:'',status:'missing',candidates:[]}],defaults:{width:1024,height:1024,seed:0,steps:20,cfg:4,sampler:'euler',scheduler:'simple'},supportsNegativePrompt:true});
  h.reply(h.latest('discover'),extendedCatalog({recipes:[missing]}));await flush();
  assert.ok(h.button('models'));assert.equal(h.button('updates'),null);
  h.change('[data-template-prompt]','보관할 prompt 🌱','input');h.change('[data-template-negative]','blur, low quality','input');h.change('[data-template-output="format"]','webp');h.change('[data-template-resolution]','832x1216');h.host.querySelector('[data-template-upscale]').click();h.change('[data-template-upscale-target]','4k');
  h.click('models');assert.deepEqual(requests,[{bundleId:'qwen-image-2.1',recipeId:'qwen-image-2.1'}]);assert.deepEqual(h.controller.getResumeInfo(),{name:metadata?'원본.png':'',destination:'models'});assert.equal(h.host.querySelector('dialog'),null);
  h.controller.mount(h.host);h.controller.setFrame(h.frame());await flush();h.reply(h.latest('discover'),extendedCatalog({catalogToken:'prepared',recipes:[{...missing,available:true,reasonCode:'',components:recipe().components}]}));await flush();
  assert.equal(h.controller.getResumeInfo(),null);assert.equal(h.host.querySelector('[data-template-prompt]').value,'보관할 prompt 🌱');assert.equal(h.host.querySelector('[data-template-negative]').value,'blur, low quality');assert.equal(h.host.querySelector('[data-template-output="format"]').value,'webp');assert.equal(h.host.querySelector('[data-template-width]').value,'832');assert.equal(h.host.querySelector('[data-template-height]').value,'1216');assert.equal(h.host.querySelector('[data-template-upscale]').checked,true);assert.equal(h.host.querySelector('[data-template-upscale-target]').value,'4k');assert.equal(h.all('apply').length,0);
});

test('unsupported runtime leads to Updates rather than downloading the same model files again',async t=>{
  let updates=0;const h=browser(t,{onUpdates:()=>{updates++;h.controller.unmount();}});h.controller.mount(h.host);h.controller.setFrame(h.frame());h.controller.open();h.reply(h.latest('discover'),catalog({recipes:[recipe({available:false,reasonCode:'unsupported_runtime'})]}));await flush();
  assert.equal(h.button('models'),null);assert.ok(h.button('updates'));h.change('[data-template-prompt]','keep me','input');h.click('updates');assert.equal(updates,1);assert.deepEqual(h.controller.getResumeInfo(),{name:'',destination:'updates'});assert.equal(h.all('apply').length,0);
});

test('a late connection response cannot revive a closed or normally abandoned review',async t=>{
  let finish;const h=browser(t,{onCheck:()=>new Promise(resolve=>{finish=resolve;})});
  h.controller.mount(h.host);h.controller.setFrame(h.frame());h.controller.openFromMetadata(metadataDraft());
  h.controller.unmount();finish('ready');await flush();h.controller.mount(h.host);await flush();
  assert.equal(h.all('discover').length,0);assert.equal(h.all('apply').length,0);assert.equal(h.host.querySelector('dialog'),null);
});

test('a shared workspace check can attach its iframe and publish availability without recursive discovery',async t=>{
  let checks=0,attached=false;const h=browser(t,{onCheck:async()=>{
    checks++;if(!attached){attached=true;h.controller.setFrame(h.frame());}
    h.controller.setAvailability('ready');return 'ready';
  }});
  h.controller.mount(h.host);h.controller.open();await flush();
  assert.equal(checks,2);assert.equal(h.all('discover').length,1);
  h.reply(h.latest('discover'),catalog());await flush();h.click('create');await flush();
  assert.equal(checks,3);assert.equal(h.all('apply').length,1);
});

const extendedCatalog=(patch={})=>catalog({
  recipes:[recipe({defaults:{width:1024,height:1024,seed:0,steps:8,cfg:1,sampler:'euler',scheduler:'simple'},supportsNegativePrompt:false}),
    recipe({id:'sd15-checkpoint',name:'SD 1.5 checkpoint',modelSelection:true,modelChoices:['SD15\\portrait.safetensors','other.safetensors'],vaeChoices:['vae-ft-mse.safetensors'],components:[],supportsNegativePrompt:true,defaults:{width:512,height:512,seed:0,steps:20,cfg:8,sampler:'euler',scheduler:'normal'}}),
    recipe({id:'sdxl-checkpoint',name:'SDXL checkpoint',modelSelection:true,modelChoices:['IL\\illustration.safetensors'],vaeChoices:['sdxl_vae.safetensors'],components:[],supportsNegativePrompt:true,defaults:{width:1024,height:1024,seed:0,steps:20,cfg:7.5,sampler:'euler',scheduler:'normal'}})],
  options:{loras:['styles\\ink.safetensors'],samplers:['euler','euler_ancestral'],schedulers:['simple','normal'],vaes:['vae-ft-mse.safetensors','sdxl_vae.safetensors']},...patch,
});
const metadataDraft=(patch={})=>({version:1,name:'Gallery image',source:{id:'image_1',file:'원본.png'},prompt:'  숲, café 🌲\n  ',negativePrompt:'blur',recipeId:'sd15-checkpoint',modelName:'portrait',vaeName:'',width:512,height:768,generation:{seed:0,steps:24,cfg:6,sampler:'euler_ancestral',scheduler:'normal'},loras:[],notices:[{code:'metadataOnly'},{code:'localEdits'}],...patch});
async function metadataOpened(t,{draft=metadataDraft(),data=extendedCatalog()}={}){
  const h=browser(t);assert.equal(h.controller.openFromMetadata(draft),true);
  h.controller.unmount();h.controller.unmount();h.controller.mount(h.host);
  const frame=h.frame();h.controller.setFrame(frame);h.reply(h.latest('discover'),data);await flush();return {...h,activeFrame:frame};
}

test('model recipes apply their own defaults and require an explicit installed checkpoint',async t=>{
  const h=await opened(t,{data:extendedCatalog()});
  assert.match(h.host.textContent,/8 steps · CFG 1/);
  h.change('[data-template-recipe]','sd15-checkpoint');
  assert.equal(h.host.querySelector('[data-template-width]').value,'512');
  assert.equal(h.host.querySelector('[data-template-height]').value,'512');
  assert.equal(h.host.querySelector('[data-template-generation="cfg"]').value,'8');
  assert.equal(h.button('create').disabled,true);
  assert.match(h.host.querySelector('[data-template-model-state]').textContent,/Catalog available · choose a model/);
  assert.equal(h.host.querySelector('[data-template-model-state]').classList.contains('ready'),false);
  assert.match(h.host.querySelector('#comfy-template-checkpoint-help').textContent,/SD 1.5.*Turbo, Lightning.*not detected automatically/);
  h.change('[data-template-model]','SD15\\portrait.safetensors');
  assert.equal(h.button('create').disabled,false);
  assert.equal(h.host.querySelector('[data-template-model-state]').textContent,'Model selected');
  assert.equal(h.host.querySelector('[data-template-model-state]').classList.contains('ready'),true);
  h.change('[data-template-recipe]','sdxl-checkpoint');
  assert.equal(h.host.querySelector('[data-template-width]').value,'1024');
  assert.equal(h.host.querySelector('[data-template-generation="cfg"]').value,'7.5');
  assert.match(h.host.querySelector('#comfy-template-checkpoint-help').textContent,/SDXL/);
  assert.equal(h.button('create').disabled,true);assert.equal(h.all('apply').length,0);
});

test('metadata pending survives initial mounts and sends reviewed Unicode prompts, zero seed, exact native names and weights only on create',async t=>{
  const draft=metadataDraft({loras:[{sourceName:'ink',name:'ink',strengthModel:0.7,strengthClip:0.4}]});
  const h=await metadataOpened(t,{draft});
  assert.match(h.host.textContent,/원본.png/);assert.match(h.host.textContent,/locally edited prompt/);
  assert.equal(h.host.querySelector('[data-template-prompt]').value,draft.prompt);
  assert.equal(h.host.querySelector('[data-template-model]').value,'SD15\\portrait.safetensors');
  assert.equal(h.host.querySelector('[data-template-lora="name"]').value,'styles\\ink.safetensors');
  assert.equal(h.all('apply').length,0);assert.equal(h.button('create').disabled,false);
  h.click('create');const post=h.latest('apply');
  assert.equal(post.message.modelName,'SD15\\portrait.safetensors');assert.equal(post.message.negativePrompt,'blur');
  assert.equal(post.message.prompt,draft.prompt);assert.deepEqual(post.message.generation,draft.generation);
  assert.deepEqual(post.message.loras,[{name:'styles\\ink.safetensors',strengthModel:0.7,strengthClip:0.4}]);
  assert.equal(post.message.width,512);assert.equal(post.message.height,768);
  h.reply(post,receipt(post));await flush();assert.equal(h.toasts.length,1);assert.doesNotMatch(h.toasts[0],/Enter a prompt/);
});

test('unknown metadata family cannot silently pick Krea and ambiguous local filenames require a selection',async t=>{
  const data=extendedCatalog();data.recipes[1].modelChoices=['first\\portrait.safetensors','second\\portrait.safetensors'];
  const h=await metadataOpened(t,{data,draft:metadataDraft({recipeId:'',notices:[{code:'recipeUnknown'}]})});
  assert.equal(h.host.querySelector('[data-template-recipe]').value,'');assert.equal(h.button('create').disabled,true);
  h.change('[data-template-recipe]','sd15-checkpoint');
  assert.equal(h.host.querySelector('[data-template-model]').value,'');assert.equal(h.button('create').disabled,true);
  h.change('[data-template-model]','second\\portrait.safetensors');assert.equal(h.button('create').disabled,false);
  assert.equal(h.all('apply').length,0);
});

test('unavailable sampler and VAE stay unresolved until explicit supported choices are made',async t=>{
  const h=await metadataOpened(t,{draft:metadataDraft({vaeName:'old-vae.safetensors',generation:{seed:0,steps:24,cfg:6,sampler:'Unknown sampler',scheduler:'normal'},notices:[{code:'invalidSetting',field:'sampler',value:'Unknown sampler'}]})});
  assert.match(h.host.textContent,/Unknown sampler/);assert.match(h.host.textContent,/old-vae/);
  assert.equal(h.button('create').disabled,true);
  h.change('[data-template-generation="sampler"]','euler');assert.equal(h.button('create').disabled,true);
  h.change('[data-template-vae]','');assert.equal(h.button('create').disabled,false);
  h.click('create');assert.equal(h.latest('apply').message.vaeName,'');assert.equal(h.latest('apply').message.generation.sampler,'euler');
});

test('missing LoRA files and weights require input or explicit skip and never become weight one',async t=>{
  const h=await metadataOpened(t,{draft:metadataDraft({loras:[{sourceName:'missing',name:'missing',strengthModel:null,strengthClip:null}]})});
  assert.equal(h.host.querySelector('[data-template-lora="strengthModel"]').value,'');assert.equal(h.button('create').disabled,true);
  h.change('[data-template-lora="name"]','styles\\ink.safetensors');
  h.change('[data-template-lora="strengthModel"]','0','input');assert.equal(h.button('create').disabled,true);
  h.change('[data-template-lora="strengthClip"]','0.5','input');assert.equal(h.button('create').disabled,false);
  h.host.querySelector('[data-template-lora="skip"]').click();
  assert.equal(h.host.querySelector('[data-template-lora="name"]').disabled,true);
  h.click('create');assert.deepEqual(h.latest('apply').message.loras,[]);
});

test('Krea requires explicit base replacement and explicit clearing of a recorded negative prompt',async t=>{
  const h=await metadataOpened(t,{draft:metadataDraft({recipeId:'krea2-turbo',modelName:'different-model.safetensors',generation:{}})});
  assert.match(h.host.textContent,/does not use a negative prompt/);assert.equal(h.button('create').disabled,true);
  assert.equal(h.host.querySelector('[data-template-negative-help]').classList.contains('comfy-template-error'),true);
  h.host.querySelector('[data-template-fixed-model]').click();assert.equal(h.button('create').disabled,true);
  h.change('[data-template-negative]','','input');assert.equal(h.button('create').disabled,false);
  assert.equal(h.host.querySelector('[data-template-negative-help]').classList.contains('comfy-template-error'),false);
  assert.equal(h.host.querySelector('[data-template-negative-help]').classList.contains('muted'),true);
  assert.doesNotMatch(h.host.querySelector('[data-template-negative-help]').textContent,/Clear it/);
  h.click('create');const post=h.latest('apply');assert.equal(post.message.negativePrompt,'');assert.equal(Object.hasOwn(post.message,'modelName'),false);
});

test('metadata edits and skipped rows survive a catalog refresh while removed models cannot remain valid',async t=>{
  const h=await metadataOpened(t,{draft:metadataDraft({loras:[{sourceName:'ink',name:'ink',strengthModel:null,strengthClip:null}]})});
  h.change('[data-template-prompt]','changed locally','input');h.change('[data-template-generation="steps"]','30','input');
  h.host.querySelector('[data-template-lora="skip"]').click();
  h.click('refresh');const data=extendedCatalog();data.recipes[1].modelChoices=['other.safetensors'];h.reply(h.latest('discover'),data);await flush();
  assert.equal(h.host.querySelector('[data-template-prompt]').value,'changed locally');assert.equal(h.host.querySelector('[data-template-generation="steps"]').value,'30');
  assert.equal(h.host.querySelector('[data-template-lora="skip"]').checked,true);assert.equal(h.button('create').disabled,true);
  h.change('[data-template-model]','other.safetensors');assert.equal(h.button('create').disabled,false);
});

test('generation values outside native bounds block creation without rounding and respect the Seed Memory maximum',async t=>{
  const h=await metadataOpened(t);
  for(const [field,value]of [['seed',String(2**50+1)],['seed','1.5'],['steps','0'],['steps','1001'],['cfg','-1'],['cfg','101']]){
    h.change(`[data-template-generation="${field}"]`,value,'input');assert.equal(h.button('create').disabled,true);await h.controller.create();assert.equal(h.all('apply').length,0);
    h.change(`[data-template-generation="${field}"]`,String({seed:0,steps:24,cfg:6}[field]),'input');assert.equal(h.button('create').disabled,false);
  }
  h.change('[data-template-generation="seed"]',String(2**50),'input');h.click('create');assert.equal(h.latest('apply').message.generation.seed,2**50);
});

test('leaving an active metadata review clears the handoff and cannot reopen or apply on return',async t=>{
  const h=await metadataOpened(t);h.controller.unmount();h.controller.mount(h.host);h.controller.setFrame(h.activeFrame);h.ready(h.activeFrame);await flush();
  assert.equal(h.host.querySelector('dialog'),null);assert.equal(h.all('apply').length,0);
});

test('Korean metadata notices and untrusted source values are escaped in the review',async t=>{
  const h=browser(t);setLocale('ko');h.controller.openFromMetadata(metadataDraft({source:{file:'<img src=x onerror=bad()>'},notices:[{code:'invalidSetting',field:'seed',value:'<script>bad()</script>'}]}));
  h.controller.mount(h.host);const frame=h.frame();h.controller.setFrame(frame);h.reply(h.latest('discover'),extendedCatalog());await flush();
  assert.match(h.host.textContent,/이미지 정보로 워크플로 만들기/);assert.match(h.host.textContent,/사용할 수 없는 값/);assert.equal(h.host.querySelector('script,img'),null);
  assert.match(h.host.textContent,/<script>bad\(\)<\/script>/);
});

test('long source notes collapse with a localized count, retain every value and preserve expansion on refresh',async t=>{
  const h=await metadataOpened(t,{draft:metadataDraft({notices:[{code:'metadataOnly'},...['seed','steps','cfg','sampler'].map(field=>({code:'missingSetting',field,value:'source '+field}))]})});
  const disclosure=h.host.querySelector('[data-template-source-notices]');
  assert.equal(disclosure.open,false);assert.equal(disclosure.querySelector('summary').textContent,'Review 4 source notes');
  assert.equal(disclosure.querySelectorAll('li').length,4);assert.doesNotMatch(h.host.textContent,/This creates a new AWIW workflow from recorded values/);
  for(const field of ['seed','steps','cfg','sampler'])assert.ok(disclosure.textContent.includes('source '+field));
  disclosure.open=true;setLocale('ko');h.click('refresh');h.reply(h.latest('discover'),extendedCatalog());await flush();
  assert.equal(h.host.querySelector('[data-template-source-notices]').open,true);
  assert.equal(h.host.querySelector('[data-template-source-notices] summary').textContent,'원본 정보 안내 4개 확인');
  assert.equal(h.host.querySelectorAll('[data-template-source-notices] li').length,4);
});

test('large source images get a usable matching-aspect recommendation, alternatives and a return to the recommendation',async t=>{
  const h=await metadataOpened(t,{draft:metadataDraft({recipeId:'sdxl-checkpoint',modelName:'illustration',width:2730,height:4096,sourceWidth:2730,sourceHeight:4096,dimensionsOrigin:'image'})});
  assert.equal(h.host.querySelector('[data-template-resolution]').value,'recommended');
  assert.match(h.host.querySelector('[data-template-resolution] option:checked').textContent,/Recommended from source · 1024 × 1536/);
  assert.match(h.host.querySelector('.comfy-template-resolution-source').textContent,/Source image · 2730 × 4096/);
  assert.equal(h.host.querySelector('[data-template-width]').value,'1024');assert.equal(h.host.querySelector('[data-template-height]').value,'1536');
  h.change('[data-template-resolution]','1216x832');assert.equal(h.host.querySelector('[data-template-height]').value,'832');
  h.change('[data-template-resolution]','recommended');assert.equal(h.host.querySelector('[data-template-height]').value,'1536');
  h.change('[data-template-width]','1152','input');assert.equal(h.host.querySelector('[data-template-resolution]').value,'custom');
  h.click('create');assert.equal(h.latest('apply').message.width,1152);assert.equal(h.latest('apply').message.height,1536);
});

test('recorded generation resolution stays distinct from a larger output image',async t=>{
  const h=await metadataOpened(t,{draft:metadataDraft({width:832,height:1216,sourceWidth:1664,sourceHeight:2432,dimensionsOrigin:'generation'})});
  assert.match(h.host.querySelector('[data-template-resolution] option:checked').textContent,/Recorded generation size · 832 × 1216/);
  assert.match(h.host.querySelector('.comfy-template-resolution-source').textContent,/1664 × 2432/);
  h.change('[data-template-resolution]','1024x1024');
  assert.match(h.host.querySelector('.comfy-template-resolution-source').textContent,/Recorded generation size · 832 × 1216/);
  h.change('[data-template-resolution]','recommended');
  h.click('create');assert.equal(h.latest('apply').message.width,832);assert.equal(h.latest('apply').message.height,1216);
});

test('saving distinguishes lossless PNG compression from JPEG and WebP quality and persists selected settings',async t=>{
  const h=await opened(t);
  assert.ok(h.host.querySelector('[data-template-output="pngCompression"]'));assert.equal(h.host.querySelector('[data-template-output="quality"]'),null);
  assert.match(h.host.querySelector('.comfy-template-output').textContent,/PNG is lossless/);
  h.change('[data-template-output="pngCompression"]','8','input');
  h.change('[data-template-output="format"]','jpeg');assert.equal(h.host.querySelector('[data-template-output="pngCompression"]'),null);
  assert.equal(h.host.querySelector('[data-template-jpeg-help]').hidden,false);
  h.change('[data-template-output="quality"]','88','input');h.host.querySelector('[data-template-output="embedWorkflow"]').click();
  assert.equal(h.host.querySelector('[data-template-jpeg-help]').hidden,true);
  h.change('[data-template-output="format"]','webp');assert.equal(h.host.querySelector('[data-template-output="quality"]').value,'88');
  h.click('refresh');h.reply(h.latest('discover'),catalog());await flush();
  assert.equal(h.host.querySelector('[data-template-output="format"]').value,'webp');assert.equal(h.host.querySelector('[data-template-output="embedWorkflow"]').checked,false);
  h.click('create');const post=h.latest('apply');assert.deepEqual(post.message.output,{format:'webp',quality:88,pngCompression:8,embedWorkflow:false});
  h.reply(post,receipt(post));await flush();assert.equal(h.toasts.length,1);
});

test('invalid save and polishing settings block creation and keep input focus',async t=>{
  const h=await opened(t);
  for(const value of ['','-1','10','4.5']){h.change('[data-template-output="pngCompression"]',value,'input');assert.equal(h.button('create').disabled,true);}
  h.change('[data-template-output="pngCompression"]','4','input');h.change('[data-template-output="format"]','jpeg');
  for(const value of ['','0','101','95.5']){h.change('[data-template-output="quality"]',value,'input');assert.equal(h.button('create').disabled,true);}
  h.change('[data-template-output="quality"]','95','input');h.host.querySelector('[data-template-refiner]').click();
  const strength=h.host.querySelector('[data-template-refiner-strength]');strength.focus();
  for(const value of ['','-0.1','2.1']){h.change('[data-template-refiner-strength]',value,'input');assert.equal(h.button('create').disabled,true);}
  h.change('[data-template-refiner-strength]','0.75','input');assert.equal(h.window.document.activeElement,strength);assert.equal(h.button('create').disabled,false);
  h.click('create');assert.deepEqual(h.latest('apply').message.refiner,{mode:'polish',strength:0.75});
});

test('upscale targets show resulting portrait dimensions and avoid accidental downsizing',async t=>{
  const h=await opened(t);h.change('[data-template-width]','1024','input');h.change('[data-template-height]','1536','input');
  h.host.querySelector('[data-template-upscale]').click();
  assert.equal(h.host.querySelector('[data-template-upscale-target] option[value="2k"]').textContent,'2K · 1365 × 2048');
  assert.match(h.host.querySelector('[data-template-upscale-result]').textContent,/1365 × 2048/);
  h.change('[data-template-height]','2048','input');assert.equal(h.host.querySelector('[data-template-upscale-target] option[value="2k"]').disabled,true);assert.equal(h.button('create').disabled,true);
  h.change('[data-template-upscale-target]','4k');assert.equal(h.button('create').disabled,false);
  assert.match(h.host.querySelector('[data-template-upscale-result]').textContent,/2048 × 4096/);
  h.click('create');const post=h.latest('apply');assert.deepEqual(post.message.upscale,{target:'4k'});
  h.reply(post,receipt(post));await flush();assert.equal(h.toasts.length,1);
});

test('native select input before change preserves the chosen 4K target and output format',async t=>{
  const h=await opened(t);h.host.querySelector('[data-template-upscale]').click();
  const choose=selector=>{
    const select=h.host.querySelector(selector);
    return value=>{select.value=value;select.dispatchEvent(new h.window.Event('input',{bubbles:true}));assert.equal(select.value,value);select.dispatchEvent(new h.window.Event('change',{bubbles:true}));};
  };
  choose('[data-template-upscale-target]')('4k');
  assert.match(h.host.querySelector('[data-template-upscale-result]').textContent,/4096 × 4096/);
  choose('[data-template-output="format"]')('webp');
  assert.ok(h.host.querySelector('[data-template-output="quality"]'));assert.equal(h.host.querySelector('[data-template-output="format"]').value,'webp');
  h.click('create');const post=h.latest('apply');assert.deepEqual(post.message.upscale,{target:'4k'});assert.equal(post.message.output.format,'webp');
  h.reply(post,receipt(post));await flush();assert.equal(h.toasts.length,1);
});

test('old settings capability exposes update action and cannot silently discard settings after a reconnect',async t=>{
  const h=await opened(t);h.change('[data-template-output="format"]','webp');
  h.click('refresh');h.reply(h.latest('discover'),catalog({recipes:[recipe({settingsVersion:undefined})]}));await flush();
  assert.equal(h.host.querySelector('[data-template-output="format"]').disabled,true);assert.equal(h.host.querySelector('[data-template-refiner]').disabled,true);
  assert.ok(h.button('nodes'));assert.match(h.host.textContent,/Update AWIW nodes to configure saving/);
  assert.match(h.host.textContent,/already updated, reload the canvas/);
  assert.equal(h.button('create').disabled,true);await h.controller.create();assert.equal(h.all('apply').length,0);
  h.click('refresh');h.reply(h.latest('discover'),catalog());await flush();assert.equal(h.button('create').disabled,false);
  h.click('create');assert.equal(h.latest('apply').message.output.format,'webp');
});

for(const [label,patch]of Object.entries({version:{settingsVersion:undefined},output:{output:{format:'png'}},refiner:{refiner:{mode:'polish',strength:1}},upscale:{upscale:{target:'2k',width:1024,height:1024}}}))test(`a mismatched ${label} settings receipt never reports success`,async t=>{
  const h=await opened(t);h.host.querySelector('[data-template-refiner]').click();h.host.querySelector('[data-template-upscale]').click();
  h.click('create');const post=h.latest('apply');h.reply(post,receipt(post,patch));await flush();
  assert.equal(h.toasts.length,0);assert.match(h.host.querySelector('[role="alert"]').textContent,/could not be confirmed/);
});
