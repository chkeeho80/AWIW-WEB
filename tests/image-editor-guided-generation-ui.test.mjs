import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { createImageEditor, restoreImageEditorDraft } from '../src/image-editor.js';
import { setLocale } from '../src/i18n.js';
import { installEditorCanvas } from './fixtures/image-editor-canvas.mjs';

const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
const source = id => ({ id, name: `${id}.png`, width: 80, height: 40, url: `/api/comfy/environments/env/image/edit/sources/${id}/file` });
const capabilities = ({ guided = true, native = true } = {}) => ({ selection: { available: false }, editing: { available: true, preferredEngine: native ? 'native-inpaint' : 'reference-edit', nativeInpaint: { available: native }, nativeGuidedGeneration: { available: guided, reason: guided ? '' : 'Independent Union generation is unavailable.' } }, structureGuide: { available: true, mode: 'canny', thresholdDefaults: { lowThreshold: .1, highThreshold: .2 }, modes: [{ mode: 'canny', available: true, importAvailable: true }, { mode: 'depth', available: true, importAvailable: true }, { mode: 'pose', available: false, importAvailable: true, reason: 'Pose extraction is not installed. Import a prepared pose map.' }] } });
const guide = (body, id) => ({ id, sourceId: body.sourceId, mode: body.mode || 'canny', width: 80, height: 40, sha256: createHash('sha256').update(id).digest('hex'), url: `/api/comfy/environments/env/image/edit/guides/${id}/file`, ...((body.mode || 'canny') === 'canny' ? { lowThreshold: body.lowThreshold, highThreshold: body.highThreshold } : {}), ...(body.guideSourceId ? { guideSourceId: body.guideSourceId } : {}) });
async function until(check, message = 'The guided image editor did not settle') { for (let count = 0; count < 180; count++) { if (check()) return; await pause(5); } assert.fail(message); }

async function fixture(t, { override, guided = true, native = true, open = true, language = 'en' } = {}) {
  const dom = new JSDOM('<div id="editor"></div>', { url: 'http://localhost:4173' }), previous = {};
  for (const key of ['document', 'window', 'AbortController', 'DOMException', 'CustomEvent']) { previous[key] = Object.getOwnPropertyDescriptor(globalThis, key); Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] }); }
  setLocale(language);
  const canvas = installEditorCanvas(dom.window), calls = [], jobs = new Map(); let next = 0;
  const fetcher = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : undefined; calls.push({ url, body, signal: options.signal });
    const custom = await override?.(url, options, { body, calls, jobs }); if (custom) return custom;
    if (url.endsWith('/catalog')) return json(capabilities({ guided, native }));
    if (url.endsWith('/sources')) return json(source(body.imageDataUrl || body.dataUrl ? `imported-guide-${++next}` : body.assetId || body.sourceId || 'teapot'));
    if (url.endsWith('/guidance/status')) return json({ available: false, analysisModelId: '', models: [], groups: [], code: 'edit_guidance_model_unavailable', reason: 'Manual editing is available.' });
    if (url.endsWith('/prompt-assist/status')) return json({ available: true, execution: 'cpu', manualAvailable: true });
    if (url.endsWith('/prompt-assist/prepare')) return json({ preparedId: `prepared-${++next}`, ...(body.generationMode ? { generationMode: body.generationMode } : {}), engine: body.engine, operation: body.operation, original: { replacementPrompt: body.replacementPrompt, scenePrompt: body.scenePrompt }, prepared: { replacementPrompt: body.mode === 'manual' ? body.preparedReplacementPrompt : 'A ceramic teapot in a moonlit garden', scenePrompt: '' }, method: body.mode === 'manual' ? 'manual' : 'local-ai', preparedAt: new Date().toISOString() });
    if (url.endsWith('/resources')) return json({ canGenerate: true, status: 'ready', issues: [] });
    if (url.endsWith('/guide')) { const id = `guide-${++next}`, map = guide(body, id); if (body.guideSourceId || body.mode === 'depth') return json({ guide: map }); const promptId = `outline-${next}`; jobs.set(promptId, { promptId, status: 'complete', guide: map }); return json({ promptId }, 202); }
    if (url.endsWith('/generate')) { const promptId = `generation-${++next}`; jobs.set(promptId, { promptId, status: 'complete', result: { ...source(`result-${next}`), downloadUrl: `/api/comfy/environments/env/output?promptId=${promptId}&index=0` } }); return json({ promptId }, 202); }
    if (url.endsWith('/cancel')) { const job = jobs.get(body.promptId); if (job && ['queued', 'running'].includes(job.status)) jobs.set(body.promptId, { ...job, status: 'canceled' }); return json({ canceled: true, promptId: body.promptId }); }
    if (url.includes('/jobs/')) return json(jobs.get(url.split('/').at(-1)));
    throw new Error(`Unexpected request ${url}`);
  };
  const client = createImageEditor({ fetcher, pollMs: 5, loadBitmap: canvas.loadBitmap }), root = dom.window.document.querySelector('#editor'); client.mount(root);
  t.after(() => { client.unmount(); setLocale('en'); dom.window.close(); for (const key of Object.keys(previous)) if (previous[key]) Object.defineProperty(globalThis, key, previous[key]); else delete globalThis[key]; });
  const element = (action, value) => [...root.querySelectorAll(`[data-ie-action="${action}"]`)].find(node => value === undefined || node.dataset.value === value);
  const click = (action, value) => { const node = element(action, value); assert.ok(node, action); node.click(); };
  const input = (field, value, type = 'input') => { const node = root.querySelector(`[data-ie-field="${field}"]`); assert.ok(node, field); node.value = value; node.dispatchEvent(new dom.window.Event(type, { bubbles: true })); };
  const point = () => { for (const type of ['pointerdown', 'pointerup']) { const event = new dom.window.MouseEvent(type, { clientX: 60, clientY: 50, button: 0, bubbles: true, cancelable: true }); Object.defineProperty(event, 'pointerId', { value: 1 }); root.querySelector('[data-ie-canvas]').dispatchEvent(event); } };
  const upload = (field, file) => { const node = root.querySelector(`[data-ie-field="${field}"]`); assert.ok(node, field); Object.defineProperty(node, 'files', { configurable: true, value: [file] }); node.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  const extract = async () => { click('extract-guide'); await until(() => root.querySelector('[data-ie-guide-preview]')); };
  if (open) { assert.equal(await client.open({ environmentId: 'env', request: { assetId: 'teapot' } }), true); await until(() => root.querySelector('[data-ie-preparation-state]')?.dataset.iePreparationState !== 'loading'); }
  return { client, root, dom, calls, jobs, canvas, element, click, input, point, upload, extract };
}

test('legacy drafts stay masked and invalid generation modes cannot create an independent workflow', () => {
  assert.equal(restoreImageEditorDraft({}).generationMode, 'masked'); assert.equal(restoreImageEditorDraft({ generationMode: 'unexpected' }).generationMode, 'masked');
  assert.equal(restoreImageEditorDraft({ generationMode: 'guided', generationPrompt: 'A new scene', guideMode: 'depth' }).generationMode, 'guided');
  assert.equal(restoreImageEditorDraft({ generationMode: 'guided', generationPrompt: 'A new scene', guideMode: 'depth' }).generationPrompt, 'A new scene');
});

test('a guide and full-image prompt become ready and generate without a selection or source-preserving mask', async t => {
  const f = await fixture(t); assert.equal(f.client.exportState().generationMode, 'masked'); f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A cobalt ceramic teapot in a moonlit garden');
  assert.equal(f.element('generate').disabled, true, 'A bound guide is required.'); assert.equal(f.client.exportState().hasMask, false);
  await f.extract(); assert.equal(f.element('generate').disabled, false); f.click('generate'); await until(() => f.element('apply'));
  const body = f.calls.find(call => call.url.endsWith('/generate')).body;
  assert.equal(body.generationMode, 'guided'); assert.equal(body.engine, 'native-inpaint'); assert.equal(body.operation, 'modify'); assert.equal(body.sourceId, 'teapot'); assert.equal(body.replacementPrompt, 'A cobalt ceramic teapot in a moonlit garden');
  assert.deepEqual(body.structureGuide, { mode: 'canny', guideId: f.client.exportState().guide.id, lowThreshold: .1, highThreshold: .2 });
  for (const field of ['maskId', 'maskDataUrl', 'maskExpansion', 'feather', 'contextPadding', 'referenceSourceId', 'scenePrompt']) assert.equal(Object.hasOwn(body, field), false, field);
  assert.equal(f.client.exportState().hasMask, false); assert.equal(f.calls.some(call => call.url.endsWith('/segment') || call.url.endsWith('/region-preview')), false);
});

test('the independent prompt, guide, thresholds and positive Union strength remain necessary even when a mask exists', async t => {
  const f = await fixture(t); f.input('replacementPrompt', 'Make the teapot red'); f.point(); f.click('generation-mode', 'guided'); await f.extract();
  assert.equal(f.element('generate').disabled, true, 'A masked editing instruction cannot silently become the full-image prompt.'); f.input('generationPrompt', 'A red teapot under soft daylight'); assert.equal(f.element('generate').disabled, false);
  f.input('controlStrength', '0'); assert.equal(f.element('generate').disabled, true); f.input('controlStrength', '.7'); assert.equal(f.element('generate').disabled, false);
  f.input('lowThreshold', '.9'); assert.equal(f.client.exportState().guide, null); assert.equal(f.element('generate').disabled, true);
  assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false);
});

test('switching masked and independent modes preserves the raw painted selection and separate editing and generation instructions', async t => {
  const f = await fixture(t); f.input('replacementPrompt', 'A red glazed teapot'); f.input('scenePrompt', 'A sunny wooden table'); f.point(); const original = f.client.exportState();
  f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A cobalt teapot in a snowy garden'); await f.extract();
  assert.equal(f.client.exportState().maskDataUrl, original.maskDataUrl); assert.equal(f.client.exportState().replacementPrompt, original.replacementPrompt); assert.equal(f.client.exportState().scenePrompt, original.scenePrompt);
  f.click('generation-mode', 'masked'); const restored = f.client.exportState(); assert.equal(restored.maskDataUrl, original.maskDataUrl); assert.equal(restored.hasMask, true); assert.equal(restored.generationPrompt, 'A cobalt teapot in a snowy garden'); assert.equal(f.root.querySelector('[data-ie-field="replacementPrompt"]').value, original.replacementPrompt);
  f.click('generate'); await until(() => f.element('apply')); const body = f.calls.find(call => call.url.endsWith('/generate')).body; assert.notEqual(body.generationMode, 'guided'); assert.equal(body.replacementPrompt, original.replacementPrompt); assert.equal(body.scenePrompt, original.scenePrompt);
  assert.deepEqual(f.canvas.snapshots.get(body.maskDataUrl).pixels, f.canvas.snapshots.get(original.maskDataUrl).pixels);
});

test('independent generation ignores remembered invalid mask-only controls without losing them from masked editing', async t => {
  const f = await fixture(t); f.input('replacementPrompt', 'A white teapot'); f.point(); f.input('feather', '1.5'); assert.equal(f.element('generate').disabled, true);
  f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A white porcelain teapot on a pedestal'); await f.extract(); assert.equal(f.element('generate').disabled, false);
  f.click('generation-mode', 'masked'); assert.equal(f.root.querySelector('[data-ie-field="feather"]').value, '1.5'); assert.equal(f.element('generate').disabled, true);
});

test('a remembered masked reference is preserved but cannot enter the independent prompt-and-guide request', async t => {
  const f = await fixture(t); f.upload('referenceFile', new f.dom.window.File(['synthetic reference'], 'reference.png', { type: 'image/png' })); await until(() => f.client.exportState().reference);
  const reference = f.client.exportState().reference; f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A porcelain teapot in a snowy garden'); await f.extract();
  assert.equal(f.root.querySelector('[data-ie-reference-conflict]'), null); assert.equal(f.element('generate').disabled, false); assert.equal(f.client.exportState().reference.id, reference.id);
  f.click('generate'); await until(() => f.element('apply')); assert.equal(Object.hasOwn(f.calls.find(call => call.url.endsWith('/generate')).body, 'referenceSourceId'), false);
});

test('Reference edit stays the masked method across independent mode and a saved guided draft', async t => {
  const f = await fixture(t); f.input('scenePrompt', 'Keep the wooden table'); f.click('engine', 'reference-edit'); f.input('replacementPrompt', 'Match the reference teapot finish'); f.point();
  f.upload('referenceFile', new f.dom.window.File(['synthetic reference'], 'reference.png', { type: 'image/png' })); await until(() => f.client.exportState().reference);
  const masked = f.client.exportState(); f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A porcelain teapot in a snowy garden'); await f.extract();
  const saved = f.client.exportState(); assert.equal(saved.engine, 'native-inpaint'); assert.equal(saved.maskedEngine, 'reference-edit');
  f.click('generation-mode', 'masked'); assert.equal(f.client.exportState().engine, 'reference-edit'); assert.equal(f.root.querySelector('[data-ie-reference-conflict]'), null); assert.equal(f.element('generate').disabled, false);
  assert.equal(await f.client.restoreState(saved), true); assert.equal(f.client.exportState().generationMode, 'guided'); assert.equal(f.client.exportState().maskedEngine, 'reference-edit');
  f.click('generation-mode', 'masked'); const restored = f.client.exportState(); assert.equal(restored.engine, 'reference-edit'); assert.equal(restored.reference.id, masked.reference.id); assert.equal(restored.replacementPrompt, masked.replacementPrompt); assert.equal(restored.scenePrompt, masked.scenePrompt); assert.deepEqual(f.canvas.snapshots.get(restored.maskDataUrl).pixels, f.canvas.snapshots.get(masked.maskDataUrl).pixels);
  assert.equal(f.element('engine', 'reference-edit').getAttribute('aria-pressed'), 'true'); assert.equal(f.element('generate').disabled, false); f.click('generate'); await until(() => f.element('apply'));
  const body = f.calls.find(call => call.url.endsWith('/generate')).body; assert.equal(body.engine, 'reference-edit'); assert.equal(body.referenceSourceId, masked.reference.id); assert.equal(body.replacementPrompt, masked.replacementPrompt); assert.equal(body.scenePrompt, masked.scenePrompt); assert.notEqual(body.generationMode, 'guided');
  assert.equal(restoreImageEditorDraft({ engine: 'reference-edit' }).maskedEngine, 'reference-edit'); assert.equal(restoreImageEditorDraft({ engine: 'native-inpaint' }).maskedEngine, 'native-inpaint');
});

test('AI guide recommendations use the available independent capability and require a map instead of a mask', async t => {
  const f = await fixture(t, { native: false, override: async (url, options, { body }) => {
    if (url.endsWith('/guidance/status')) return json({ available: true, analysisReady: true, analysisModelId: 'vision-default', models: [{ id: 'vision-default', name: 'Local vision', available: true, canAnalyze: true, experimental: false }], groups: [] });
    if (url.endsWith('/guidance/analyze')) return json({ run: { id: 'guide-recommendations', status: 'complete', input: { environmentId: 'env', ...body }, source: { ...source(body.sourceId), environmentId: 'env', sha256: createHash('sha256').update(body.sourceId).digest('hex') }, analysis: { summary: 'A teapot on a wooden table.', recommendations: [{ method: 'pose', reason: 'Import a prepared pose map for a new scene.' }, { method: 'canny', reason: 'Keep the visible teapot silhouette.' }], cautions: [] } } }, 202);
    return null;
  } });
  await until(() => f.element('use-guidance', 'pose')); assert.equal(f.client.exportState().hasMask, false); f.click('use-guidance', 'pose');
  let state = f.client.exportState(); assert.equal(state.generationMode, 'guided'); assert.equal(state.guideMode, 'pose'); assert.equal(state.engine, 'native-inpaint'); assert.equal(state.operation, 'modify'); assert.equal(f.root.querySelector('[data-ie-field="guideMode"]').value, 'pose');
  f.input('generationPrompt', 'A person holding a porcelain teapot'); assert.equal(f.element('generate').disabled, true, 'The recommendation selects settings but cannot invent a prepared map.'); assert.equal(f.calls.some(call => call.url.endsWith('/guide') || call.url.endsWith('/generate')), false);
  f.upload('guideFile', new f.dom.window.File(['synthetic pose map'], 'pose.png', { type: 'image/png' })); await until(() => f.root.querySelector('[data-ie-guide-preview]')); assert.equal(f.element('generate').disabled, false); assert.equal(f.client.exportState().hasMask, false);
  f.click('use-guidance', 'canny'); state = f.client.exportState(); assert.equal(state.generationMode, 'guided'); assert.equal(state.guideMode, 'canny'); assert.equal(state.guide, null); assert.equal(f.element('generate').disabled, true); await f.extract(); assert.equal(f.element('generate').disabled, false); assert.equal(f.client.exportState().hasMask, false);
  f.click('generate'); await until(() => f.element('apply')); const body = f.calls.find(call => call.url.endsWith('/generate')).body; assert.equal(body.generationMode, 'guided'); assert.equal(body.structureGuide.mode, 'canny'); assert.equal(Object.hasOwn(body, 'maskDataUrl'), false);
});

test('the independent capability is checked separately from the installed masked Union engine', async t => {
  const f = await fixture(t, { guided: false }); f.input('replacementPrompt', 'A jade teapot'); f.point(); assert.equal(f.element('generate').disabled, false);
  const independent = f.element('generation-mode', 'guided');
  if (independent && !independent.disabled) { f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A jade teapot in a garden'); if (f.element('extract-guide') && !f.element('extract-guide').disabled) await f.extract(); assert.equal(f.element('generate').disabled, true); f.click('generation-mode', 'masked'); }
  assert.equal(f.client.exportState().generationMode, 'masked'); assert.equal(f.element('generate').disabled, false); assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false);
});

test('an available independent Union branch can run even when native masked inpainting is unavailable', async t => {
  const f = await fixture(t, { native: false }); f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A green ceramic teapot in a forest'); await f.extract(); assert.equal(f.element('generate').disabled, false);
  f.click('generate'); await until(() => f.element('apply')); assert.equal(f.calls.find(call => call.url.endsWith('/generate')).body.generationMode, 'guided');
});

test('changing guide type clears the old map and immediate depth extraction emits no Canny thresholds', async t => {
  const f = await fixture(t); f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A stone teapot in an ancient room'); await f.extract(); const canny = f.client.exportState().guide.id;
  f.input('guideMode', 'depth', 'change'); assert.equal(f.client.exportState().guide, null); assert.equal(f.element('generate').disabled, true); await f.extract();
  const depth = f.calls.filter(call => call.url.endsWith('/guide')).at(-1).body; assert.equal(depth.mode, 'depth'); assert.equal(Object.hasOwn(depth, 'lowThreshold'), false); assert.equal(Object.hasOwn(depth, 'highThreshold'), false);
  assert.notEqual(f.client.exportState().guide.id, canny); f.click('generate'); await until(() => f.element('apply')); const body = f.calls.find(call => call.url.endsWith('/generate')).body; assert.deepEqual(body.structureGuide, { mode: 'depth', guideId: f.client.exportState().guide.id });
});

test('a prepared pose map can be imported when automatic pose extraction is unavailable', async t => {
  const f = await fixture(t); f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A person holding a teapot'); f.input('guideMode', 'pose', 'change');
  assert.equal(f.element('extract-guide').disabled, true); const file = new f.dom.window.File(['synthetic prepared guide'], 'pose.png', { type: 'image/png' }); f.upload('guideFile', file);
  await until(() => f.root.querySelector('[data-ie-guide-preview]')); assert.equal(f.element('generate').disabled, false);
  const normalized = f.calls.find(call => call.url.endsWith('/guide')).body; assert.equal(normalized.sourceId, 'teapot'); assert.equal(normalized.mode, 'pose'); assert.match(normalized.guideSourceId, /^imported-guide-/); assert.equal(Object.hasOwn(normalized, 'lowThreshold'), false);
  f.click('generate'); await until(() => f.element('apply')); assert.deepEqual(f.calls.find(call => call.url.endsWith('/generate')).body.structureGuide, { mode: 'pose', guideId: f.client.exportState().guide.id });
});

test('missing pose extraction clearly directs to map import or its official checkpoint setup before generation', async t => {
  const f = await fixture(t, { override: async url => {
    if (!url.endsWith('/catalog')) return null;
    const catalog = capabilities(); Object.assign(catalog.structureGuide.modes.find(row => row.mode === 'pose'), { extractor: 'native-sdpose', reasonCode: 'missing_model', modelSource: 'https://huggingface.co/Comfy-Org/SDPose' }); return json(catalog);
  } });
  f.click('generation-mode', 'guided'); f.input('guideMode', 'pose', 'change'); f.input('generationPrompt', 'A person holding a porcelain teapot');
  const step = f.root.querySelector('[data-ie-guide-step]'), modelHelp = f.root.querySelector('[data-ie-guide-model-help]'), modelSource = f.root.querySelector('a[data-ie-guide-model-source]'); assert.ok(step); assert.equal(step.getAttribute('role'), 'status'); assert.match(step.textContent, /import/i); assert.match(f.root.querySelector('[data-ie-blocker]').textContent, /import/i);
  assert.equal(f.element('extract-guide').disabled, true); assert.equal(f.root.querySelector('[data-ie-field="guideFile"]').disabled, false); assert.ok(modelHelp); assert.match(modelHelp.textContent, /sdpose/i); assert.match(modelHelp.textContent, /checkpoint/i); assert.ok(modelSource); assert.equal(modelSource.href, 'https://huggingface.co/Comfy-Org/SDPose'); assert.ok(f.element('refresh')); assert.equal(f.element('generate').disabled, true);
  assert.equal(f.calls.some(call => call.url.endsWith('/guide') || call.url.endsWith('/generate')), false); f.upload('guideFile', new f.dom.window.File(['synthetic prepared pose map'], 'pose.png', { type: 'image/png' })); await until(() => f.root.querySelector('[data-ie-guide-preview]'));
  assert.match(f.root.querySelector('[data-ie-guide-step]').textContent, /ready|generate/i); assert.equal(f.element('generate').disabled, false); assert.equal(f.client.exportState().hasMask, false);
});

test('import-only guide types do not promise an extractor setup and still accept owned prepared maps', async t => {
  const f = await fixture(t, { override: async url => {
    if (!url.endsWith('/catalog')) return null;
    const catalog = capabilities(); catalog.structureGuide.modes.push(...['hed', 'lineart', 'mlsd', 'scribble'].map(mode => ({ mode, available: false, importAvailable: true, extractor: '', reasonCode: 'extractor_unavailable' }))); return json(catalog);
  } });
  f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A cobalt teapot in a sunlit room');
  for (const mode of ['hed', 'lineart', 'mlsd', 'scribble']) {
    f.input('guideMode', mode, 'change'); const step = f.root.querySelector('[data-ie-guide-step]');
    assert.equal(step.dataset.ieGuideStep, 'import'); assert.match(step.textContent, /import.*prepared/i); assert.doesNotMatch(step.textContent, /set up|prepare the extractor/i);
    assert.equal(f.root.querySelector('[data-ie-guide-readiness]').dataset.ieGuideReadiness, 'import'); assert.equal(f.root.querySelector('[data-ie-guide-model-help]'), null);
    assert.equal(f.element('extract-guide').disabled, true); assert.equal(f.root.querySelector('[data-ie-field="guideFile"]').disabled, false); assert.equal(f.element('generate').disabled, true);
    assert.match([...f.root.querySelector('[data-ie-field="guideMode"]').options].find(option => option.value === mode).textContent, /prepared map only/i);
    f.upload('guideFile', new f.dom.window.File(['synthetic map'], `${mode}.png`, { type: 'image/png' })); await until(() => f.client.exportState().guide?.mode === mode);
    assert.equal(f.element('generate').disabled, false); assert.equal(f.client.exportState().hasMask, false);
  }
  assert.equal(f.calls.filter(call => call.url.endsWith('/guide')).length, 4); assert.ok(f.calls.filter(call => call.url.endsWith('/guide')).every(call => call.body.guideSourceId)); assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false);
});

test('DWPose setup uses its actual node and model requirements and transitions to extraction readiness after refresh', async t => {
  let installed = false;
  const f = await fixture(t, { override: async url => {
    if (!url.endsWith('/catalog')) return null;
    const catalog = capabilities(); Object.assign(catalog.structureGuide.modes.find(row => row.mode === 'pose'), { available: installed, extractor: 'aux-dwpose', nodeType: 'DWPreprocessor', reasonCode: installed ? '' : 'missing_node', setupSource: 'https://github.com/Fannovel16/comfyui_controlnet_aux', modelSource: 'https://huggingface.co/yzd-v/DWPose', modelProvisioning: 'extractor-managed', requiredModels: ['yolox_l.onnx', 'dw-ll_ucoco_384.onnx'] }); return json(catalog);
  } });
  f.click('generation-mode', 'guided'); f.input('guideMode', 'pose', 'change'); f.input('generationPrompt', 'A person holding a cobalt teapot');
  const setup = f.root.querySelector('[data-ie-guide-model-help]'); assert.ok(setup); assert.match(setup.textContent, /DWPreprocessor/); assert.match(setup.textContent, /yolox_l\.onnx/); assert.match(setup.textContent, /dw-ll_ucoco_384\.onnx/); assert.doesNotMatch(f.root.textContent, /sdpose|checkpoints folder/i);
  assert.equal(f.root.querySelector('[data-ie-guide-readiness]').dataset.ieGuideReadiness, 'setup'); assert.equal(f.root.querySelector('a[data-ie-guide-setup-source]').href, 'https://github.com/Fannovel16/comfyui_controlnet_aux'); assert.equal(f.root.querySelector('a[data-ie-guide-model-source]').href, 'https://huggingface.co/yzd-v/DWPose');
  assert.match(f.root.querySelector('[data-ie-guide-provisioning]').textContent, /first use.*download.*missing weights/i); assert.equal(f.element('extract-guide').disabled, true); assert.equal(f.element('generate').disabled, true);
  installed = true; f.click('refresh'); await until(() => !f.element('extract-guide').disabled);
  assert.equal(f.root.querySelector('[data-ie-guide-readiness]').dataset.ieGuideReadiness, 'extract'); const files = f.root.querySelector('details[data-ie-guide-model-help]'); assert.ok(files); assert.equal(files.open, false); assert.match(files.textContent, /does not confirm.*downloaded/i); assert.match(files.textContent, /dw-ll_ucoco_384\.onnx/); assert.equal(f.element('generate').disabled, true, 'Installing an extractor does not create a guide map.');
  await f.extract(); assert.equal(f.client.exportState().guide.mode, 'pose'); assert.equal(f.element('generate').disabled, false); assert.equal(f.client.exportState().hasMask, false);
});

for (const language of ['en', 'ko']) test(`${language} extractor recovery distinguishes installation with restart from an incompatible preprocessor update`, async t => {
  let reasonCode = 'missing_node';
  const f = await fixture(t, { language, override: async url => {
    if (!url.endsWith('/catalog')) return null;
    const catalog = capabilities(); Object.assign(catalog.structureGuide.modes.find(row => row.mode === 'pose'), { extractor: 'aux-dwpose', nodeType: 'DWPreprocessor', available: false, reasonCode, modelProvisioning: 'extractor-managed', setupSource: 'https://github.com/Fannovel16/comfyui_controlnet_aux', modelSource: 'https://huggingface.co/yzd-v/DWPose', requiredModels: ['yolox_l.onnx', 'dw-ll_ucoco_384.onnx'] }); return json(catalog);
  } });
  f.click('generation-mode', 'guided'); f.input('guideMode', 'pose', 'change');
  let help = f.root.querySelector('[data-ie-guide-model-help]'); assert.ok(help); assert.match(help.textContent, language === 'en' ? /install.*DWPreprocessor.*restart ComfyUI/i : /DWPreprocessor.*설치.*ComfyUI.*재시작/); assert.equal(f.element('extract-guide').disabled, true);
  reasonCode = 'incompatible_node'; f.click('refresh'); await until(() => (language === 'en' ? /update.*DWPreprocessor/i : /DWPreprocessor.*업데이트/).test(f.root.querySelector('[data-ie-guide-model-help]').textContent));
  help = f.root.querySelector('[data-ie-guide-model-help]'); assert.match(help.textContent, language === 'en' ? /update.*DWPreprocessor.*restart ComfyUI/i : /DWPreprocessor.*업데이트.*ComfyUI.*재시작/); assert.equal(help.querySelector('a[data-ie-guide-setup-source]').href, 'https://github.com/Fannovel16/comfyui_controlnet_aux'); assert.equal(f.element('extract-guide').disabled, true); assert.equal(f.calls.some(call => call.url.endsWith('/guide') || call.url.endsWith('/generate')), false); assert.doesNotMatch(help.textContent, /imageEditor\./);
});

test('ready managed extractors keep weight recovery links after a failed download and prepared-map import remains usable', async t => {
  const f = await fixture(t, { override: async (url, options, { body }) => {
    if (url.endsWith('/catalog')) { const catalog = capabilities(); Object.assign(catalog.structureGuide.modes.find(row => row.mode === 'pose'), { available: true, extractor: 'aux-dwpose', nodeType: 'DWPreprocessor', modelProvisioning: 'extractor-managed', setupSource: 'https://github.com/Fannovel16/comfyui_controlnet_aux', modelSource: 'https://huggingface.co/yzd-v/DWPose', requiredModels: ['yolox_l.onnx', 'dw-ll_ucoco_384.onnx'] }); return json(catalog); }
    if (url.endsWith('/guide') && !body.guideSourceId) return json({ error: { code: 'preprocessor_download_failed', message: 'Could not download dw-ll_ucoco_384.onnx.' } }, 503);
    return null;
  } });
  f.click('generation-mode', 'guided'); f.input('guideMode', 'pose', 'change'); f.input('generationPrompt', 'A different person holding a porcelain teapot');
  let help = f.root.querySelector('details[data-ie-guide-model-help]'); assert.ok(help); assert.equal(help.open, false); assert.match(help.textContent, /does not confirm.*downloaded/i); assert.equal(f.element('extract-guide').disabled, false); assert.equal(f.element('generate').disabled, true);
  help.open = true; f.click('extract-guide'); await until(() => /could not download/i.test(f.root.querySelector('[data-ie-guide-status]').textContent));
  help = f.root.querySelector('details[data-ie-guide-model-help]'); assert.ok(help); assert.equal(help.open, true, 'Rerendering an extraction failure keeps the recovery disclosure open.'); assert.match(help.querySelector('[data-ie-guide-model-requirements]').textContent, /yolox_l\.onnx.*dw-ll_ucoco_384\.onnx/); assert.equal(help.querySelector('a[data-ie-guide-model-source]').href, 'https://huggingface.co/yzd-v/DWPose'); assert.equal(help.querySelector('a[data-ie-guide-setup-source]').href, 'https://github.com/Fannovel16/comfyui_controlnet_aux'); assert.equal(f.element('generate').disabled, true); assert.equal(f.calls.filter(call => call.url.endsWith('/guide')).length, 1, 'Download failures do not auto retry.');
  f.upload('guideFile', new f.dom.window.File(['synthetic prepared pose map'], 'pose.png', { type: 'image/png' })); await until(() => f.root.querySelector('[data-ie-guide-preview]'));
  assert.equal(f.element('generate').disabled, false); assert.equal(f.client.exportState().hasMask, false); assert.ok(f.root.querySelector('details[data-ie-guide-model-help]')); assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false);
});

test('non-Canny map mismatch and preview errors direct to map recovery without threshold or outline claims', async t => {
  let mismatch = true;
  const f = await fixture(t, { override: async (url, options, { body }) => {
    if (url.endsWith('/guide') && body.guideSourceId && mismatch) return json({ guide: { ...guide(body, 'wrong-map'), sourceId: 'another-image' } });
    return null;
  } });
  f.click('generation-mode', 'guided'); f.input('guideMode', 'pose', 'change'); f.input('generationPrompt', 'A person holding a porcelain teapot');
  f.upload('guideFile', new f.dom.window.File(['synthetic map'], 'pose.png', { type: 'image/png' })); await until(() => /did not match/i.test(f.root.querySelector('[data-ie-guide-status]').textContent));
  let message = f.root.querySelector('[data-ie-guide-status]').textContent; assert.match(message, /guide map.*extract or import/i); assert.doesNotMatch(message, /outlines|thresholds/i); assert.equal(f.element('generate').disabled, true); assert.equal(f.client.exportState().guide, null);
  mismatch = false; f.upload('guideFile', new f.dom.window.File(['synthetic corrected map'], 'pose.png', { type: 'image/png' })); await until(() => f.root.querySelector('[data-ie-guide-preview]')); assert.equal(f.element('generate').disabled, false);
  f.root.querySelector('[data-ie-guide-preview]').dispatchEvent(new f.dom.window.Event('error')); message = f.root.querySelector('[data-ie-guide-status]').textContent;
  assert.match(message, /guide map.*extract or import/i); assert.doesNotMatch(message, /outlines|thresholds/i); assert.equal(f.client.exportState().guide, null); assert.equal(f.element('generate').disabled, true); assert.equal(f.client.exportState().generationPrompt, 'A person holding a porcelain teapot');
});

test('a configurable extractor without map-import support does not offer or promise map import', async t => {
  const f = await fixture(t, { override: async url => {
    if (!url.endsWith('/catalog')) return null;
    const catalog = capabilities(); Object.assign(catalog.structureGuide.modes.find(row => row.mode === 'pose'), { available: false, importAvailable: false, extractor: 'aux-dwpose', nodeType: 'DWPreprocessor', reasonCode: 'missing_node' }); return json(catalog);
  } });
  f.click('generation-mode', 'guided'); f.input('guideMode', 'pose', 'change'); f.input('generationPrompt', 'A person holding a teapot');
  assert.equal(f.element('extract-guide').disabled, true); assert.equal(f.root.querySelector('[data-ie-field="guideFile"]'), null); assert.equal(f.root.querySelector('[data-ie-guide-readiness]').dataset.ieGuideReadiness, 'setup');
  assert.match(f.root.querySelector('[data-ie-guide-step]').textContent, /prepare the selected extractor/i); assert.doesNotMatch(f.root.querySelector('[data-ie-guide-step]').textContent, /import/i); assert.doesNotMatch(f.root.querySelector('[data-ie-blocker]').textContent, /import/i); assert.equal(f.element('generate').disabled, true); assert.equal(f.calls.some(call => call.url.endsWith('/guide') || call.url.endsWith('/generate')), false);
});

test('Reference edit availability is independent of the native masked engine and blocks stale Reference drafts', async t => {
  const f = await fixture(t, { override: async url => {
    if (!url.endsWith('/catalog')) return null;
    const catalog = capabilities(); catalog.editing.referenceEdit = { available: false, reason: 'The Reference edit base image model is missing.' }; return json(catalog);
  } });
  f.input('replacementPrompt', 'A cobalt teapot'); f.point(); const saved = f.client.exportState(); assert.equal(f.element('engine', 'reference-edit').disabled, true); assert.equal(f.element('engine', 'native-inpaint').disabled, false); assert.equal(f.element('generate').disabled, false);
  f.click('engine', 'reference-edit'); assert.equal(f.client.exportState().engine, 'native-inpaint');
  assert.equal(await f.client.restoreState({ ...saved, engine: 'reference-edit', maskedEngine: 'reference-edit' }), true);
  assert.equal(f.client.exportState().engine, 'reference-edit'); assert.equal(f.client.exportState().replacementPrompt, saved.replacementPrompt); assert.deepEqual(f.canvas.snapshots.get(f.client.exportState().maskDataUrl).pixels, f.canvas.snapshots.get(saved.maskDataUrl).pixels); assert.match(f.root.querySelector('[data-ie-reference-status]').textContent, /base image model is missing/i); assert.equal(f.element('generate').disabled, true);
  f.click('generate'); assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false); f.click('engine', 'native-inpaint'); assert.equal(f.element('generate').disabled, false);
});

test('available pose extraction shows the next map and description steps and only enables generation when both exist', async t => {
  const f = await fixture(t, { override: async url => {
    if (!url.endsWith('/catalog')) return null;
    const catalog = capabilities(), pose = catalog.structureGuide.modes.find(row => row.mode === 'pose'); pose.available = true; pose.reason = ''; return json(catalog);
  } });
  f.click('generation-mode', 'guided'); f.input('guideMode', 'pose', 'change'); assert.match(f.root.querySelector('[data-ie-guide-step]').textContent, /extract/i); assert.equal(f.root.querySelector('[data-ie-guide-step]').dataset.ieGuideStep, 'extract'); assert.match(f.root.querySelector('[data-ie-blocker]').textContent, /extract/i); assert.equal(f.element('extract-guide').disabled, false); assert.equal(f.element('generate').disabled, true);
  await f.extract(); assert.match(f.root.querySelector('[data-ie-guide-step]').textContent, /describe/i); assert.equal(f.root.querySelector('[data-ie-guide-step]').dataset.ieGuideStep, 'describe'); assert.equal(f.element('generate').disabled, true, 'A prepared map alone cannot describe the new image.'); assert.equal(f.client.exportState().hasMask, false);
  const promptField = f.root.querySelector('[data-ie-field="generationPrompt"]'); promptField.focus(); f.input('generationPrompt', 'A different person in a cobalt coat holding a teapot'); assert.match(f.root.querySelector('[data-ie-guide-step]').textContent, /ready|generate/i); assert.equal(f.root.querySelector('[data-ie-guide-step]').dataset.ieGuideStep, 'ready'); assert.equal(f.root.querySelector('[data-ie-field="generationPrompt"]'), promptField); assert.equal(f.dom.window.document.activeElement, promptField); assert.equal(f.element('generate').disabled, false); f.click('generate'); await until(() => f.element('apply'));
  const body = f.calls.find(call => call.url.endsWith('/generate')).body; assert.equal(body.generationMode, 'guided'); assert.equal(body.structureGuide.mode, 'pose'); assert.equal(Object.hasOwn(body, 'maskDataUrl'), false);
});

test('late guide extraction from a previous source cannot enable independent generation for a new image', async t => {
  let release;
  const f = await fixture(t, { override: async (url, options, { body, jobs }) => {
    if (!url.endsWith('/guide') || body.sourceId !== 'teapot') return null;
    return new Promise(resolve => { release = () => { jobs.set('old-outline', { promptId: 'old-outline', status: 'complete', guide: guide(body, 'old-guide') }); resolve(json({ promptId: 'old-outline' }, 202)); }; });
  } });
  f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A new teapot'); f.click('extract-guide'); await until(() => release);
  assert.equal(await f.client.open({ environmentId: 'env', request: { assetId: 'room' } }), true); f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A room with a moonlit window'); release(); await pause(30);
  assert.equal(f.client.exportState().guide, null); assert.equal(f.element('generate').disabled, true); assert.equal(f.root.querySelector('[data-ie-guide-preview]'), null);
  await f.extract(); assert.equal(f.client.exportState().guide.sourceId, 'room'); assert.equal(f.element('generate').disabled, false);
});

test('Canny admission locks thresholds while analysis cancellation is pending and recovers after ignored input attempts', async t => {
  let releaseCancellation, releaseGuide, analysisRun, guideRequests = 0;
  const f = await fixture(t, { override: async (url, options, { body, jobs }) => {
    if (url.endsWith('/guidance/status')) return json({ available: true, analysisReady: true, analysisModelId: 'vision-default', models: [{ id: 'vision-default', name: 'Local vision', available: true, canAnalyze: true, experimental: false }], groups: [] });
    if (url.endsWith('/guidance/analyze')) { analysisRun = { id: 'analysis-before-guide', status: 'running', input: { environmentId: 'env', ...body }, source: { ...source(body.sourceId), environmentId: 'env', sha256: createHash('sha256').update(body.sourceId).digest('hex') } }; return json({ run: analysisRun }, 202); }
    if (url.endsWith('/guidance/runs/analysis-before-guide')) return json({ run: analysisRun });
    if (url.endsWith('/guidance/runs/analysis-before-guide/cancel')) return new Promise(resolve => { releaseCancellation = () => { analysisRun = { ...analysisRun, status: 'canceled' }; resolve(json({ run: analysisRun })); }; });
    if (url.endsWith('/guide') && ++guideRequests === 1) return new Promise(resolve => { releaseGuide = () => { jobs.set('admitted-outline', { promptId: 'admitted-outline', status: 'complete', guide: guide(body, 'admitted-map') }); resolve(json({ promptId: 'admitted-outline' }, 202)); }; });
    return null;
  } });
  await until(() => f.element('cancel-guidance') && !f.element('cancel-guidance').disabled); f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A blue teapot in a quiet room'); f.click('extract-guide'); await until(() => releaseCancellation);
  assert.equal(f.root.querySelector('[data-ie-field="lowThreshold"]').disabled, true); assert.equal(f.root.querySelector('[data-ie-field="highThreshold"]').disabled, true); assert.equal(f.calls.some(call => call.url.endsWith('/guide')), false);
  f.input('lowThreshold', '.15'); assert.equal(f.client.exportState().lowThreshold, .1, 'A synthetic event cannot change the locked extraction settings.');
  releaseCancellation(); await until(() => releaseGuide); assert.equal(f.root.querySelector('[data-ie-field="highThreshold"]').disabled, true); f.input('highThreshold', '.5'); assert.equal(f.client.exportState().highThreshold, .2);
  releaseGuide(); await until(() => f.root.querySelector('[data-ie-guide-preview]')); const request = f.calls.find(call => call.url.endsWith('/guide')).body; assert.equal(request.lowThreshold, .1); assert.equal(request.highThreshold, .2); assert.equal(f.element('generate').disabled, false); assert.equal(f.client.getSessionState().canChangeSource, true);
  assert.equal(f.root.querySelector('[data-ie-field="lowThreshold"]').disabled, false); f.input('lowThreshold', '.15'); assert.equal(f.client.exportState().guide, null); await f.extract(); assert.equal(f.client.exportState().guide.lowThreshold, .15); assert.equal(f.element('generate').disabled, false);
});

test('a late owned guide admission is retired before generation for the replacement source and never displays its old map', async t => {
  let releaseGuide, releaseCancellation;
  const f = await fixture(t, { override: async (url, options, { body, jobs }) => {
    if (url.endsWith('/guide') && body.sourceId === 'teapot') return new Promise(resolve => { releaseGuide = () => { jobs.set('obsolete-outline', { promptId: 'obsolete-outline', status: 'running', guide: guide(body, 'obsolete-map') }); resolve(json({ promptId: 'obsolete-outline' }, 202)); }; });
    if (url.endsWith('/cancel') && body.promptId === 'obsolete-outline') return new Promise(resolve => { releaseCancellation = () => { jobs.set('obsolete-outline', { promptId: 'obsolete-outline', status: 'canceled' }); resolve(json({ canceled: true, promptId: 'obsolete-outline' })); }; });
    return null;
  } });
  f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A blue teapot'); f.click('extract-guide'); await until(() => releaseGuide); const admission = f.calls.find(call => call.url.endsWith('/guide'));
  assert.equal(await f.client.open({ environmentId: 'env', request: { assetId: 'room' } }), true); assert.ok(!admission.signal?.aborted, 'Admission must retain the late job ID after source navigation.'); f.click('generation-mode', 'masked'); f.input('replacementPrompt', 'A moonlit room'); f.point(); assert.equal(f.element('generate').disabled, true); f.click('generate'); await pause(25);
  assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false, 'The next job waits even before the obsolete guide admission returns.'); assert.equal(f.root.querySelector('[data-ie-guide-preview]'), null);
  releaseGuide(); await until(() => releaseCancellation); await pause(25); assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false, 'The admitted obsolete guide is canceled and drained before the next generation.'); assert.equal(f.client.exportState().guide, null); assert.equal(f.root.querySelector('[data-ie-guide-preview]'), null);
  assert.equal(f.element('generate').disabled, true); releaseCancellation(); await until(() => !f.element('generate').disabled); f.click('generate'); await until(() => f.element('apply')); const generated = f.calls.filter(call => call.url.endsWith('/generate')); assert.equal(generated.length, 1); assert.equal(generated[0].body.sourceId, 'room'); assert.equal(f.client.exportState().source.id, 'room'); assert.equal(f.client.exportState().guide, null); assert.equal(f.root.querySelector('[data-ie-guide-preview]'), null);
});

test('replacement-source analysis and English preparation wait for an obsolete guide admission and its terminal retirement', async t => {
  let releaseGuide, terminalReady = false; const events = [];
  const f = await fixture(t, { override: async (url, options, { body }) => {
    if (url.endsWith('/guidance/status')) return json({ available: true, analysisReady: true, analysisModelId: 'vision-default', models: [{ id: 'vision-default', name: 'Local vision', available: true, canAnalyze: true, experimental: false }], groups: [] });
    if (url.endsWith('/guidance/analyze')) { events.push(`analyze-${body.sourceId}`); return json({ run: { id: `analysis-${body.sourceId}`, status: 'complete', input: { environmentId: 'env', ...body }, source: { ...source(body.sourceId), environmentId: 'env', sha256: createHash('sha256').update(body.sourceId).digest('hex') }, analysis: { summary: `The current ${body.sourceId} image.`, recommendations: [{ method: 'modify', reason: 'Change its material.' }, { method: 'remove', reason: 'Remove a small object.' }], cautions: [] } } }, 202); }
    if (url.endsWith('/guide') && body.sourceId === 'teapot') return new Promise(resolve => { releaseGuide = () => resolve(json({ promptId: 'analysis-holding-outline' }, 202)); });
    if (url.endsWith('/cancel') && body.promptId === 'analysis-holding-outline') { events.push('cancel-guide'); return json({ canceled: true, promptId: body.promptId }); }
    if (url.endsWith('/jobs/analysis-holding-outline')) { if (terminalReady) events.push('guide-terminal'); return json({ promptId: 'analysis-holding-outline', status: terminalReady ? 'canceled' : 'running' }); }
    if (url.endsWith('/prompt-assist/prepare')) events.push('prepare-English');
    return null;
  } });
  await until(() => f.element('use-guidance', 'modify')); f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A blue teapot'); f.click('extract-guide'); await until(() => releaseGuide);
  assert.equal(await f.client.open({ environmentId: 'env', request: { assetId: 'room' } }), true); f.input('replacementPrompt', '달빛이 비치는 방'); await until(() => f.element('prepare-english')); await pause(25);
  assert.deepEqual(events.filter(event => event.startsWith('analyze-')), ['analyze-teapot']); assert.equal(f.element('prepare-english').disabled, true); f.click('prepare-english'); assert.equal(f.calls.some(call => call.url.endsWith('/prompt-assist/prepare')), false);
  releaseGuide(); await until(() => events.includes('cancel-guide') && f.calls.some(call => call.url.endsWith('/jobs/analysis-holding-outline'))); await pause(25);
  assert.deepEqual(events.filter(event => event.startsWith('analyze-')), ['analyze-teapot'], 'Cancellation acceptance is not terminal GPU retirement.'); assert.equal(f.element('prepare-english').disabled, true); assert.equal(f.root.querySelector('[data-ie-guide-preview]'), null);
  terminalReady = true; await until(() => events.includes('analyze-room')); await until(() => !f.element('prepare-english').disabled); f.click('prepare-english'); await until(() => f.root.querySelector('[data-ie-prepared-preview]'));
  assert.deepEqual(events.filter(event => event.startsWith('analyze-')), ['analyze-teapot', 'analyze-room']); assert.ok(events.indexOf('guide-terminal') < events.indexOf('analyze-room')); assert.ok(events.indexOf('guide-terminal') < events.indexOf('prepare-English')); assert.equal(f.calls.filter(call => call.url.endsWith('/prompt-assist/prepare')).length, 1); assert.equal(f.client.exportState().source.id, 'room');
});

test('independent mode, prompt and source-bound guide survive draft restore without importing, extracting or generating again', async t => {
  const f = await fixture(t); f.input('replacementPrompt', 'The preserved editing instruction'); f.point(); const mask = f.client.exportState().maskDataUrl;
  f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A teapot in a snowstorm'); f.input('guideMode', 'depth', 'change'); await f.extract(); const saved = f.client.exportState(), before = f.calls.length;
  assert.equal(await f.client.restoreState(saved), true); assert.equal(f.client.exportState().generationMode, 'guided'); assert.equal(f.client.exportState().guideMode, 'depth'); assert.equal(f.client.exportState().generationPrompt, 'A teapot in a snowstorm'); assert.deepEqual(f.canvas.snapshots.get(f.client.exportState().maskDataUrl).pixels, f.canvas.snapshots.get(mask).pixels); assert.equal(f.client.exportState().replacementPrompt, 'The preserved editing instruction');
  assert.equal(f.client.exportState().guide.id, saved.guide.id); assert.equal(f.root.querySelector('[data-ie-field="generationPrompt"]').value, 'A teapot in a snowstorm'); assert.equal(f.element('generate').disabled, false);
  assert.equal(f.calls.slice(before).some(call => call.url.endsWith('/sources') || call.url.endsWith('/guide') || call.url.endsWith('/generate')), false);
  const wrong = restoreImageEditorDraft({ ...saved, source: source('another-source') }); assert.equal(wrong.guide, null);
});

test('Apply and Undo retain independent intent but invalidate the map for each changed source', async t => {
  const f = await fixture(t); f.click('generation-mode', 'guided'); f.input('generationPrompt', 'A teapot on a distant planet'); await f.extract(); const original = f.client.exportState().source.id; f.click('generate'); await until(() => f.element('apply'));
  const candidate = f.client.exportState().candidate; assert.equal(f.root.querySelector('a[download]').getAttribute('href'), candidate.downloadUrl); f.click('apply'); assert.equal(f.client.exportState().source.id, candidate.id); assert.equal(f.client.exportState().generationMode, 'guided'); assert.equal(f.client.exportState().guide, null); assert.equal(f.element('generate').disabled, true);
  f.click('undo-accepted'); assert.equal(f.client.exportState().source.id, original); assert.equal(f.client.exportState().guide, null); assert.equal(f.client.exportState().generationPrompt, 'A teapot on a distant planet');
});

test('a Korean independent prompt prepares and submits that full scene rather than remembered masked instructions', async t => {
  const f = await fixture(t); f.input('replacementPrompt', 'Masked editing text'); f.input('scenePrompt', 'Masked background context'); f.point();
  f.click('generation-mode', 'guided'); f.input('generationPrompt', '달빛 정원에 놓인 도자기 주전자'); await f.extract(); assert.equal(f.element('generate').disabled, true); f.click('prepare-english'); await until(() => f.root.querySelector('[data-ie-prepared-preview]'));
  const preparation = f.calls.find(call => call.url.endsWith('/prompt-assist/prepare')).body; assert.equal(preparation.generationMode, 'guided'); assert.equal(preparation.replacementPrompt, '달빛 정원에 놓인 도자기 주전자'); assert.equal(preparation.scenePrompt, ''); assert.equal(preparation.operation, 'modify');
  f.click('use-prepared'); assert.equal(f.element('generate').disabled, false); f.click('generate'); await until(() => f.element('apply')); const body = f.calls.find(call => call.url.endsWith('/generate')).body; assert.equal(body.replacementPrompt, '달빛 정원에 놓인 도자기 주전자'); assert.ok(body.preparedId); assert.equal(Object.hasOwn(body, 'scenePrompt'), false); assert.equal(Object.hasOwn(body, 'maskDataUrl'), false);
});


test('restored accepted guided English gets a fresh manual preparation ID without image analysis or repeated translation',async t=>{
  const f=await fixture(t);f.click('generation-mode','guided');f.input('generationPrompt','달빛 정원의 도자기 주전자');await f.extract();f.click('prepare-english');await until(()=>f.client.exportState().prepared);f.click('use-prepared');
  const saved=f.client.exportState();saved.prepared.preparedAt=new Date(Date.now()-31*60*1000).toISOString();const oldId=saved.prepared.preparedId;
  await f.client.restoreState(saved);const before=f.calls.length;assert.equal(f.element('generate').disabled,false);f.click('generate');await until(()=>f.element('apply'));
  const calls=f.calls.slice(before),registration=calls.find(call=>call.url.endsWith('/prompt-assist/prepare'));assert.ok(registration);assert.equal(registration.body.mode,'manual');assert.equal(registration.body.generationMode,'guided');assert.equal(registration.body.preparedReplacementPrompt,saved.prepared.prepared.replacementPrompt);assert.equal(registration.body.scenePrompt,'');assert.equal(registration.body.maskId,undefined);assert.equal(registration.body.maskDataUrl,undefined);
  const submitted=calls.find(call=>call.url.endsWith('/generate')).body;assert.notEqual(submitted.preparedId,oldId);assert.equal(submitted.generationMode,'guided');assert.equal(submitted.replacementPrompt,saved.generationPrompt);assert.equal(f.client.exportState().prepared.method,'manual');assert.equal(calls.filter(call=>call.url.endsWith('/prompt-assist/prepare')).length,1);
});
