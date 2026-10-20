import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { createImagePostprocessing, restoreImagePostprocessingDraft } from '../src/image-postprocessing.js';
import { createFilerobotViewportFixture } from './fixtures/filerobot-viewport.mjs';

const BASE = 'data:image/png;base64,YmFzZQ==';
const LOOK = 'data:image/png;base64,bG9vaw==';
const source = (id = 'original') => ({ id, url: `/api/image-postprocessing/sources/${id}/file`, name: id + '.png', width: 640, height: 480, originalAssetId: 'asset-' + id });
const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
async function until(check) { for (let n = 0; n < 50; n++) { if (check()) return; await pause(10); } assert.fail('Image postprocessing did not settle.'); }

function fixture(t, { override, getExecutionEnvironment, hidden = false } = {}) {
  const dom = new JSDOM('<div id="editor"></div>', { url: 'http://localhost:4173' }), previous = {}, instances = [], calls = [], moves = [], receipts = [], observers = [];
  let visible = !hidden, editorLoads = 0;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function () { return this.matches('[data-ipp-editor]') && visible ? { width: 900, height: 650 } : { width: 0, height: 0 }; };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(element) { this.element = element; this.connected = true; }
    disconnect() { this.connected = false; }
  };
  for (const key of ['document', 'window', 'AbortController', 'DOMException']) {
    previous[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] });
  }
  const Vendor = createFilerobotViewportFixture({ window: dom.window, dataUrl: BASE, designState: { adjustments: { rotation: 90 }, finetunes: ['brightness'], finetunesProps: { brightness: 0.1 } }, onConstruct: instance => instances.push(instance) });
  const fetcher = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined; calls.push({ url, body, init });
    if (override) { const response = await override(url, init, body); if (response) return response; }
    if (url.endsWith('/luts')) return json(body ? { id: 'look', name: body.name, title: 'Local look', size: 2 } : { items: [{ id: 'look', name: 'look.cube', size: 2 }] });
    if (url.endsWith('/sources')) return json({ source: source(body.assetId === 'saved-asset' ? 'saved' : 'original') });
    if (/\/sources\/[\w-]+$/.test(url)) return json({ source: source(url.split('/').at(-1)) });
    if (url.endsWith('/preview')) return json({ dataUrl: LOOK, width: 640, height: 480 });
    if (url.endsWith('/save')) return json({ assetId: 'saved-asset', url: '/api/gallery/images/saved-asset/file', source: source(), postprocessing: { sourceId: body.sourceId } });
    if (url.includes('/hdr-capabilities?')) return json({ available: true });
    if (url.endsWith('/hdr')) return json({ assetId: 'hdr-asset', url: '/api/gallery/images/hdr-asset/file', previewUrl: '/api/gallery/images/hdr-asset/thumbnail', format: 'avif', source: source(), postprocessing: { hdr: { targetNits: body.targetNits } } });
    throw new Error('Unexpected request ' + url);
  };
  const editor = createImagePostprocessing({ fetcher, getExecutionEnvironment, loadEditor: async () => { editorLoads++; return Vendor; }, navigate: (...args) => moves.push(args), onSaved: value => receipts.push(value) });
  const root = dom.window.document.querySelector('#editor'); editor.mount(root);
  t.after(() => { editor.unmount(); dom.window.close(); for (const [key, descriptor] of Object.entries(previous)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } });
  return { dom, root, editor, instances, calls, moves, receipts, observers, get editorLoads() { return editorLoads; },
    setVisible(value) { visible = value; const element=root.querySelector('[data-ipp-editor]'); if(element)element.getBoundingClientRect=()=>visible?{width:900,height:650}:{width:0,height:0}; for (const observer of [...observers]) if (observer.connected) observer.callback([{ target: observer.element }]); },
  };
}

test('drafts keep a local opaque original pointer and instructions, never a remote image or embedded output', () => {
  const draft = restoreImagePostprocessingDraft({ source: source(), designState: { imgSrc: 'https://outside/image.jpg', adjustments: { rotation: 90 } }, lutId: 'look', lutStrength: 0.7, dirty: true });
  assert.equal(draft.source.id, 'original');
  assert.equal(draft.designState.imgSrc, source().url);
  assert.equal(draft.lutStrength, 0.7);
  assert.equal(draft.dirty, true);
  assert.equal(restoreImagePostprocessingDraft({ source: { ...source(), url: 'https://outside/image.jpg' } }).source, null);
  assert.equal(restoreImagePostprocessingDraft({ source: source(), designState: { text: 'a'.repeat(1024 * 1024 + 1) } }).designState, null);
  assert.equal(restoreImagePostprocessingDraft({ source: source(), lutStrength: 3 }).lutStrength, 1);
  assert.equal(restoreImagePostprocessingDraft({ source: source(), hdrBackground: 'invalid' }).hdrBackground, '#ffffff');
});

test('basic editing needs no Comfy connection and uses only the local vendor and local image', async t => {
  const f = fixture(t); assert.equal(await f.editor.open({ request: { assetId: 'asset-original' } }), true);
  const config = f.instances[0].config;
  assert.equal(config.source, source().url);
  assert.equal(config.useBackendTranslations, false); assert.equal(config.useCloudimage, false);
  assert.equal(config.removeSaveButton, true); assert.equal(config.savingPixelRatio, 1);
  assert.equal(config.awiwCropZoom, true);
  assert.deepEqual(config.tabsIds, ['Adjust', 'Finetune', 'Filters', 'Resize']);
  assert.equal(f.editor.getSessionState().environmentId, '');
  assert.equal(f.calls.some(row => row.url.includes('/comfy/')), false);
  assert.equal(f.root.querySelector('[data-ipp-action="save"]').disabled, false);
});

test('HDR asset reuse explains SDR editing across work restore and clears the notice when changing to an ordinary image', async t => {
  const hdrSource = { ...source('hdr-preview'), previousPostprocessing: { type: 'hdr', operation: 'sdr-to-hdr', colorSpace: 'Rec.2020 HLG' } };
  const f = fixture(t, { getExecutionEnvironment: () => ({ environmentId: 'local' }), override(url, init, body) {
    if (url.endsWith('/sources') && body.assetId === 'hdr-asset' || url.endsWith('/sources/hdr-preview')) return json({ source: hdrSource });
  } });
  const note = f.root.querySelector('[data-ipp-hdr-source-note]');
  await f.editor.open({ request: { assetId: 'hdr-asset' } });
  assert.equal(note.hidden, false);
  assert.match(note.textContent, /editing an SDR preview/);
  assert.match(note.textContent, /PNG saves an SDR image/);
  assert.match(note.textContent, /HDR original stays unchanged/);

  const output = f.root.querySelector('[data-ipp-output]');
  output.value = 'hdr-avif'; output.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  assert.match(note.textContent, /does not preserve the original HDR data/);
  const savedWork = JSON.parse(JSON.stringify(f.editor.exportState()));
  assert.equal(savedWork.source.sdrFromHdr, true);
  assert.equal(savedWork.source.previousPostprocessing, undefined, 'Only the notice flag belongs in the work snapshot');
  await f.editor.restoreState(savedWork);
  assert.equal(note.hidden, false);
  assert.match(note.textContent, /does not preserve the original HDR data/);

  await until(() => !f.editor.getSessionState().busy);
  await f.editor.open({ request: { assetId: 'ordinary' } });
  assert.equal(note.hidden, true);
  output.value = 'hdr-avif'; output.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  assert.equal(note.hidden, true, 'HDR output alone does not make the input an HDR preview');
});

test('Crop view controls, native zoom buttons and wheel keep source selection and output dimensions unchanged through save', async t => {
  const f=fixture(t);
  assert.equal(await f.editor.open({request:{assetId:'asset-original'}}),true);
  const vendor=f.instances[0], crop={x:40,y:30,width:160,height:120,ratio:null};
  vendor.modify({toolId:'Crop',adjustments:{rotation:0,crop},resize:{width:400,height:300}});
  const tools=f.root.querySelector('[data-ipp-editor]');
  tools.innerHTML='<div class="FIE_topbar-center-options"><div><button class="FIE_topbar-zoom-out-btn">−</button><label class="FIE_topbar-zoom-label">100%</label><button class="FIE_topbar-zoom-in-btn">+</button></div></div><div class="FIE_tabs"></div><div class="FIE_canvas-node" tabindex="-1"><canvas></canvas></div>';
  const canvas=tools.querySelector('.FIE_canvas-node');
  canvas.getBoundingClientRect=()=>({left:20,top:40,width:800,height:600});
  await until(()=>tools.querySelector('[data-ipp-action="actual"]')&&!tools.querySelector('[data-ipp-action="actual"]').disabled);
  tools.querySelector('[data-ipp-action="actual"]').click();
  await until(()=>vendor.state.zoom.factor===2);
  let nativeClicks=0;
  tools.querySelector('.FIE_topbar-zoom-in-btn').addEventListener('click',()=>nativeClicks++);
  tools.querySelector('.FIE_topbar-zoom-in-btn').click();
  assert.equal(nativeClicks,0);
  assert.equal(vendor.state.zoom.factor,2.2);
  const wheel=new f.dom.window.WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:-40,clientX:180,clientY:190});
  canvas.dispatchEvent(wheel);
  assert.equal(wheel.defaultPrevented,true);
  assert.ok(vendor.state.zoom.factor>2.2);
  tools.querySelector('[data-ipp-action="pan"]').click();
  assert.equal(tools.querySelector('[data-ipp-action="pan"]').getAttribute('aria-pressed'),'true');
  assert.equal(tools.classList.contains('ipp-pan-mode'),true);
  assert.deepEqual(vendor.state.adjustments.crop,crop);
  assert.deepEqual(vendor.state.resize,{width:400,height:300});
  assert.equal(await f.editor.save(),true);
  const saved=f.calls.find(row=>row.url.endsWith('/save')).body;
  assert.deepEqual(saved.designState.adjustments.crop,crop);
  assert.deepEqual(saved.designState.resize,{width:400,height:300});
});

test('LUT preview, final save and transfer to AI start from the same basic pixels, never the earlier LUT preview', async t => {
  const f = fixture(t); await f.editor.open({ request: { assetId: 'asset-original' } });
  await until(() => f.root.querySelector('[data-ipp-lut] option[value=look]'));
  const lut = f.root.querySelector('[data-ipp-lut]'); lut.value = 'look'; lut.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  const strength = f.root.querySelector('[data-ipp-strength]'); strength.value = '60'; strength.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
  assert.equal(await f.editor.preview(), true);
  assert.equal(f.root.querySelector('[data-ipp-preview-image]').src, LOOK);
  assert.equal(await f.editor.save(), true);
  const transfer = await f.editor.exportImage(); assert.equal(transfer.dataUrl, LOOK);
  const processing = f.calls.filter(row => /\/(preview|save)$/.test(row.url));
  assert.equal(processing.length, 3);
  for (const row of processing) {
    assert.equal(row.body.sourceId, 'original'); assert.equal(row.body.dataUrl, BASE);
    assert.equal(row.body.lutId, 'look'); assert.equal(row.body.lutStrength, 0.6);
    assert.equal(row.init.headers['X-AWIW-Request'], '1');
  }
  assert.equal(f.receipts.length, 1);
  f.root.querySelector('[data-ipp-action=asset]').click();
  assert.deepEqual(f.moves, [['assets', 'images?asset=saved-asset']]);
});

test('reopening the saved asset uses baked pixels with reset controls, while saved work restores original plus instructions', async t => {
  const f = fixture(t); await f.editor.open({ request: { assetId: 'asset-original' } });
  f.instances[0].modify({ finetunesProps: { brightness: 0.2 } });
  const draft = f.editor.exportState(); assert.equal(draft.designState.adjustments.rotation, 90);
  assert.equal(draft.dirty, true);
  assert.equal(await f.editor.save(), true);
  f.root.querySelector('[data-ipp-action=reopen]').click(); await until(() => f.instances.length === 2);
  assert.equal(f.instances[1].config.source, source('saved').url);
  assert.equal(f.instances[1].config.loadableDesignState, undefined);
  assert.equal(f.editor.exportState().lutId, '');
  assert.equal(await f.editor.restoreState(draft), true);
  assert.equal(f.instances.at(-1).config.source, source().url);
  assert.equal(f.instances.at(-1).config.loadableDesignState.adjustments.rotation, 90);
  assert.equal(f.calls.some(row => row.url === '/api/image-postprocessing/sources/original'), true);
});

test('a late source response cannot overwrite a newer restored work', async t => {
  let complete;
  const f = fixture(t, { override: async url => url.endsWith('/sources') ? new Promise(resolve => complete = resolve) : null });
  const first = f.editor.open({ request: { assetId: 'old-asset' } }); await until(() => complete);
  assert.equal(await f.editor.restoreState({ source: source('new-work') }), true);
  complete(json({ source: source('old') })); assert.equal(await first, false);
  assert.equal(f.editor.exportState().source.id, 'new-work');
  assert.equal(f.instances.at(-1).config.source, source('new-work').url);
  assert.equal(f.editor.getSessionState().loading, false);
});

test('a retained hidden basic draft restores immediately and initializes its exact instructions only when displayed', async t => {
  const f = fixture(t, { hidden: true });
  const designState = { adjustments: { rotation: 0, crop: { x: 40, y: 30, width: 160, height: 120, ratio: null } }, shownImageDimensions: { width: 320, height: 240 }, finetunes: ['brightness'], finetunesProps: { brightness: 0.2 } };
  const restoring = f.editor.restoreState({ source: source(), designState, lutId: 'look', lutStrength: 0.6, dirty: true });
  assert.equal(await restoring, true);
  assert.equal(f.instances.length, 0);
  assert.equal(f.editorLoads, 0);
  assert.equal(f.editor.getSessionState().canChangeSource, true);
  assert.equal(f.editor.getSessionState().loading, false);
  assert.equal(f.root.querySelector('[data-ipp-action="save"]').disabled, true);
  const draft = f.editor.exportState();
  assert.deepEqual(draft.designState.adjustments.crop, { x: 80, y: 60, width: 320, height: 240, ratio: null });
  assert.deepEqual(draft.designState.finetunesProps, designState.finetunesProps);
  assert.deepEqual(draft.designState.shownImageDimensions, { width: 640, height: 480, scaledBy: 1 });
  assert.equal(draft.lutId, 'look'); assert.equal(draft.lutStrength, 0.6); assert.equal(draft.dirty, true);
  assert.equal(f.observers.filter(observer => observer.connected).length, 1);
  // Repeated hidden resize notifications do not start the vendor or a timer.
  f.setVisible(false); f.setVisible(false);
  assert.equal(f.instances.length, 0);
  f.setVisible(true);
  await until(() => f.instances.length === 1 && !f.root.querySelector('[data-ipp-action="save"]').disabled);
  assert.deepEqual(f.instances[0].config.loadableDesignState, { ...designState, imgSrc: source().url });
  assert.deepEqual(f.instances[0].state.adjustments.crop, designState.adjustments.crop);
  assert.equal(f.root.querySelector('[data-ipp-lut]').value, 'look');
  assert.equal(f.root.querySelector('[data-ipp-strength]').value, '60');
  assert.equal(f.editor.getSessionState().loading, false);
});

test('mounting a retained basic draft while hidden defers it without losing saved settings', async t => {
  const f = fixture(t, { hidden: true });
  f.editor.unmount();
  assert.equal(await f.editor.restoreState({ source: source('retained'), designState: { adjustments: { rotation: 90 } }, lutId: 'look', lutStrength: 0.4 }), true);
  f.editor.mount(f.root);
  assert.equal(f.instances.length, 0);
  assert.equal(f.editor.getSessionState().canChangeSource, true);
  assert.equal(f.editor.exportState().lutStrength, 0.4);
  f.setVisible(true);
  await until(() => f.instances.length === 1 && !f.root.querySelector('[data-ipp-action="save"]').disabled);
  assert.equal(f.instances[0].config.source, source('retained').url);
  assert.equal(f.instances[0].config.loadableDesignState.adjustments.rotation, 90);
});

test('replacing or clearing a hidden draft disconnects its observer and stale callbacks cannot initialize it', async t => {
  const f = fixture(t, { hidden: true });
  await f.editor.restoreState({ source: source('old') });
  const oldObserver = f.observers.at(-1);
  await f.editor.restoreState({ source: source('new') });
  assert.equal(oldObserver.connected, false);
  oldObserver.callback([]);
  assert.equal(f.instances.length, 0);
  f.setVisible(true);
  await until(() => f.instances.length === 1 && !f.editor.getSessionState().loading);
  assert.equal(f.instances[0].config.source, source('new').url);
  f.setVisible(false);
  await f.editor.restoreState({ source: source('cleared') });
  const clearedObserver = f.observers.at(-1);
  assert.equal(await f.editor.restoreState({}), false);
  assert.equal(clearedObserver.connected, false);
  clearedObserver.callback([]); f.setVisible(true);
  assert.equal(f.instances.length, 1);
  assert.equal(f.editor.exportState().source, null);
});

test('unmount cancels deferred initialization and an empty hidden draft installs no observer', async t => {
  const f = fixture(t, { hidden: true });
  const before = f.observers.length;
  assert.equal(await f.editor.restoreState({}), false);
  assert.equal(f.observers.length, before);
  await f.editor.restoreState({ source: source() });
  const observer = f.observers.at(-1);
  f.editor.unmount();
  assert.equal(observer.connected, false);
  observer.callback([]); f.setVisible(true);
  await pause(10);
  assert.equal(f.instances.length, 0);
});

test('changing the source before a hidden draft is displayed cancels its old deferred initialization immediately', async t => {
  let complete;
  const f = fixture(t, { hidden: true, override: async url => url.endsWith('/sources') ? new Promise(resolve => complete = resolve) : null });
  await f.editor.restoreState({ source: source('retained') });
  const observer = f.observers.at(-1);
  const opening = f.editor.open({ request: { assetId: 'replacement' } });
  await until(() => complete);
  assert.equal(observer.connected, false);
  f.setVisible(true); observer.callback([]);
  assert.equal(f.instances.length, 0);
  complete(json({ source: source('replacement') }));
  assert.equal(await opening, true);
  assert.equal(f.instances.length, 1);
  assert.equal(f.instances[0].config.source, source('replacement').url);
  assert.equal(f.instances[0].config.loadableDesignState, undefined);
});

test('a late save receipt cannot attach an old result to a newer restored work', async t => {
  let complete;
  const f = fixture(t, { override: async url => url.endsWith('/save') ? new Promise(resolve => complete = resolve) : null });
  await f.editor.open({ request: { assetId: 'old-asset' } });
  const saving = f.editor.save(); await until(() => complete);
  assert.equal(await f.editor.restoreState({ source: source('new-work') }), true);
  complete(json({ assetId: 'old-result', url: '/api/gallery/images/old-result/file', source: source() }));
  assert.equal(await saving, false); assert.equal(f.receipts.length, 0);
  assert.equal(f.editor.exportState().source.id, 'new-work');
  assert.equal(f.root.querySelector('[data-ipp-result]').hidden, true);
});

test('PNG remains independent of Comfy, while HDR checks readiness and uses the same edited pixels and LUT', async t => {
  const f = fixture(t, { getExecutionEnvironment: () => ({ environmentId: 'env-one' }) });
  await f.editor.open({ request: { assetId: 'original' } });
  assert.equal(f.editor.exportState().outputFormat, 'png');
  assert.equal(f.calls.some(call => call.url.includes('hdr-capabilities')), false);
  assert.equal(await f.editor.save(), true);
  assert.equal(f.calls.at(-1).url, '/api/image-postprocessing/save');
  const format = f.root.querySelector('[data-ipp-output]'); format.value = 'hdr-avif'; format.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  await until(() => !f.root.querySelector('[data-ipp-action=save]').disabled);
  const nits = f.root.querySelector('[data-ipp-nits]'); nits.value = '900'; nits.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  const background = f.root.querySelector('[data-ipp-hdr-background]'); background.value = '#eef4ff'; background.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  const lut = f.root.querySelector('[data-ipp-lut]'); lut.value = 'look'; lut.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  assert.equal(await f.editor.save(), true);
  const saved = f.calls.findLast(call => call.url.endsWith('/hdr'));
  assert.equal(saved.body.sourceId, 'original'); assert.equal(saved.body.dataUrl, BASE);
  assert.equal(saved.body.environmentId, 'env-one'); assert.equal(saved.body.targetNits, 900); assert.equal(saved.body.lutId, 'look');
  assert.equal(saved.body.hdrBackground, '#eef4ff');
  assert.equal(f.root.querySelector('.ipp-result-image').getAttribute('src'), '/api/gallery/images/hdr-asset/thumbnail');
  assert.match(f.root.querySelector('[data-ipp-result]').textContent, /tone-mapped SDR preview/);
  const draft = f.editor.exportState(); assert.equal(draft.outputFormat, 'hdr-avif'); assert.equal(draft.targetNits, 900); assert.equal(draft.hdrBackground, '#eef4ff');
  await f.editor.restoreState(draft);
  await until(() => !f.root.querySelector('[data-ipp-action=save]').disabled);
  assert.equal(f.root.querySelector('[data-ipp-output]').value, 'hdr-avif'); assert.equal(f.root.querySelector('[data-ipp-nits]').value, '900');
  assert.equal(f.root.querySelector('[data-ipp-hdr-background]').value, '#eef4ff');
});

test('missing or unavailable HDR environment never blocks PNG editing or silently falls back on saving', async t => {
  const f = fixture(t); await f.editor.open({ request: { assetId: 'original' } });
  const format = f.root.querySelector('[data-ipp-output]'); format.value = 'hdr-avif'; format.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  assert.equal(f.root.querySelector('[data-ipp-action=save]').disabled, true);
  assert.equal(await f.editor.save(), false);
  assert.equal(f.calls.some(call => call.url.endsWith('/hdr')), false);
  assert.match(f.root.querySelector('[data-ipp-hdr-status]').textContent, /Choose and start/);
  format.value = 'png'; format.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  assert.equal(f.root.querySelector('[data-ipp-action=save]').disabled, false);
  assert.equal(await f.editor.save(), true);
  assert.equal(f.calls.at(-1).url, '/api/image-postprocessing/save');
});

test('HDR capability replies from an earlier environment cannot enable saving in a new one', async t => {
  let finishOld;
  const f = fixture(t, { getExecutionEnvironment: () => ({ environmentId: 'old-env' }), override: async url => {
    if (url.includes('hdr-capabilities?environmentId=old-env')) return new Promise(resolve => finishOld = resolve);
    if (url.includes('hdr-capabilities?environmentId=new-env')) return json({ available: false, reason: 'New environment is stopped.' });
  } });
  await f.editor.open({ request: { assetId: 'original' } });
  const format = f.root.querySelector('[data-ipp-output]'); format.value = 'hdr-avif'; format.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  await until(() => finishOld);
  assert.equal(await f.editor.setExecutionEnvironment({ environmentId: 'new-env' }), false);
  finishOld(json({ available: true })); await pause(15);
  assert.equal(f.root.querySelector('[data-ipp-action=save]').disabled, true);
  assert.equal(f.root.querySelector('[data-ipp-hdr-status]').textContent, 'New environment is stopped.');
  assert.equal(await f.editor.save(), false);
});
