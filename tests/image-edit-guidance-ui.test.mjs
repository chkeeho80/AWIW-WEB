import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { createImageEditor } from '../src/image-editor.js';
import { setLocale } from '../src/i18n.js';
import { installEditorCanvas } from './fixtures/image-editor-canvas.mjs';

const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
const source = id => ({ id, environmentId: 'env', name: `${id}.png`, width: 80, height: 40, url: `/api/comfy/environments/env/image/edit/sources/${id}/file` });
const catalog = (canny = true) => ({ selection: { available: false }, editing: { available: true, preferredEngine: 'native-inpaint', nativeInpaint: { available: true } }, structureGuide: { available: canny, mode: 'canny', reason: canny ? '' : 'Canny is not installed.' } });
const models = [
  { id: 'vision-default', name: 'Local vision', provider: 'managed', available: true, canAnalyze: true, experimental: false },
  { id: 'vision-trial', name: 'User text encoder', provider: 'comfy', available: true, canAnalyze: true, experimental: true },
  { id: 'vision-missing', name: 'Missing projector', provider: 'managed', available: false, canAnalyze: false, reason: 'Image projector is missing.' },
];
const guidanceStatus = { available: true, analysisReady: true, analysisModelId: 'vision-default', models, groups: [{ id: 'managed', label: 'Prompt AI', models: [models[0], models[2]] }, { id: 'comfy', label: 'ComfyUI text encoders', models: [models[1]] }] };
const report = (input, id, { status = 'complete', summary = 'A teapot on a wooden table.', recommendations = [{ method: 'modify', reason: 'Change the teapot finish while keeping its shape.' }, { method: 'remove', reason: 'Remove the teapot while restoring the table.' }], cautions = [] } = {}) => ({ id, kind: 'analysis', status, input: { environmentId: 'env', language: 'en', ...input }, source: { ...source(input.sourceId), sha256: createHash('sha256').update(input.sourceId).digest('hex') }, ...(status === 'complete' ? { analysis: { summary, recommendations: recommendations.length === 1 ? [...recommendations, { method: recommendations[0].method === 'modify' ? 'remove' : 'modify', reason: 'Adjust the teapot material.' }] : recommendations, cautions } } : {}) });
async function until(check, message = 'Image guidance did not settle') { for (let index = 0; index < 180; index++) { if (check()) return; await pause(5); } assert.fail(message); }

// These fixtures deliberately do not load a model or execute ComfyUI. They
// exercise source ownership and user-controlled settings through the actual UI.
async function fixture(t, { override, canny = true, autoComplete = true, recommendations, open = true, language = 'en' } = {}) {
  const dom = new JSDOM('<div id="editor"></div>', { url: 'http://localhost:4173' }), previous = {};
  for (const key of ['document', 'window', 'AbortController', 'DOMException', 'CustomEvent']) { previous[key] = Object.getOwnPropertyDescriptor(globalThis, key); Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] }); }
  setLocale(language);
  const canvas = installEditorCanvas(dom.window), calls = [], runs = new Map(), jobs = new Map(); let next = 0;
  const fetcher = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : undefined, call = { url, body, method: options.method || 'GET', signal: options.signal }; calls.push(call);
    const custom = await override?.(url, options, { body, calls, runs, jobs }); if (custom) return custom;
    if (url.endsWith('/guidance/status')) return json(guidanceStatus);
    if (url.endsWith('/guidance/analyze')) { const id = `analysis-${++next}`, run = report(body, id, { status: autoComplete ? 'complete' : 'running', ...(recommendations ? { recommendations } : {}) }); runs.set(id, run); return json({ run }, 202); }
    if (/\/guidance\/runs\/[^/]+\/cancel$/.test(url)) { const id = url.split('/').at(-2), run = { ...runs.get(id), status: 'canceled' }; runs.set(id, run); return json({ run }); }
    if (/\/guidance\/runs\/[^/]+$/.test(url)) return json({ run: runs.get(url.split('/').at(-1)) });
    if (url.endsWith('/catalog')) return json(catalog(canny));
    if (url.endsWith('/sources')) return json(source(body.assetId || body.sourceId || 'teapot'));
    if (url.endsWith('/prompt-assist/status')) return json({ available: true, execution: 'cpu', manualAvailable: true });
    if (url.endsWith('/resources')) return json({ canGenerate: true, status: 'ready', issues: [] });
    if (url.endsWith('/generate')) { const promptId = `edit-${++next}`; jobs.set(promptId, { promptId, status: 'complete', result: source('edited-teapot') }); return json({ promptId }, 202); }
    if (url.endsWith('/segment')) { const promptId = `segment-${++next}`; jobs.set(promptId, { promptId, status: 'complete', mask: { id: promptId, url: `/api/comfy/environments/env/image/edit/masks/${promptId}/file`, width: 80, height: 40 } }); return json({ promptId }, 202); }
    if (url.includes('/jobs/')) return json(jobs.get(url.split('/').at(-1)));
    if (url.endsWith('/guide')) { const promptId = `guide-${++next}`; jobs.set(promptId, { promptId, status: 'complete', guide: { id: promptId, url: `/api/comfy/environments/env/image/edit/guides/${promptId}/file`, width: 80, height: 40, sourceId: body.sourceId, mode: 'canny', lowThreshold: body.lowThreshold, highThreshold: body.highThreshold } }); return json({ promptId }, 202); }
    throw new Error(`Unexpected request ${url}`);
  };
  const client = createImageEditor({ fetcher, pollMs: 5, loadBitmap: canvas.loadBitmap }), root = dom.window.document.querySelector('#editor'); client.mount(root);
  t.after(() => { client.unmount(); setLocale('en'); dom.window.close(); for (const key of Object.keys(previous)) if (previous[key]) Object.defineProperty(globalThis, key, previous[key]); else delete globalThis[key]; });
  const element = (action, value) => [...root.querySelectorAll(`[data-ie-action="${action}"]`)].find(node => value === undefined || node.dataset.value === value);
  const click = (action, value) => { const node = element(action, value); assert.ok(node, action); node.click(); };
  const input = (field, value, type = 'input') => { const node = root.querySelector(`[data-ie-field="${field}"]`); assert.ok(node, field); node.value = value; node.dispatchEvent(new dom.window.Event(type, { bubbles: true })); };
  const point = () => { for (const type of ['pointerdown', 'pointerup']) { const event = new dom.window.MouseEvent(type, { clientX: 60, clientY: 50, button: 0, bubbles: true, cancelable: true }); Object.defineProperty(event, 'pointerId', { value: 1 }); root.querySelector('[data-ie-canvas]').dispatchEvent(event); } };
  if (open) { assert.equal(await client.open({ environmentId: 'env', request: { assetId: 'teapot' } }), true); await until(() => root.querySelector('[data-ie-guidance]')); }
  return { client, root, dom, calls, runs, jobs, canvas, click, input, point, element, section: () => root.querySelector('[data-ie-guidance]') };
}

test('import starts one source-bound analysis while preserving manual editing and typed instructions', async t => {
  const f = await fixture(t, { autoComplete: false }); await until(() => f.calls.some(call => call.url.endsWith('/guidance/analyze')));
  assert.equal(f.client.getSessionState().canChangeSource, true, 'Optional analysis does not lock the source or editing UI.');
  f.input('replacementPrompt', 'Make the teapot blue'); f.input('scenePrompt', 'Keep the wooden table'); f.point();
  const before = f.client.exportState(), run = [...f.runs.values()][0];
  assert.equal(before.hasMask, true); assert.equal(f.element('generate').disabled, false);
  f.runs.set(run.id, report(run.input, run.id)); await until(() => f.element('use-guidance', 'modify'));
  const after = f.client.exportState();
  assert.equal(after.replacementPrompt, before.replacementPrompt); assert.equal(after.scenePrompt, before.scenePrompt); assert.equal(after.maskDataUrl, before.maskDataUrl); assert.equal(after.operation, before.operation); assert.equal(after.guideEnabled, false);
  assert.equal(f.calls.filter(call => call.url.endsWith('/guidance/analyze')).length, 1); assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false);
  assert.ok(f.section().closest('.ie-settings'), 'Guidance belongs in the existing settings panel.');
});

test('an old imported image response never appears after another source opens', async t => {
  let release;
  const f = await fixture(t, { override: async (url, options, { body }) => url.endsWith('/guidance/analyze') && body.sourceId === 'teapot' ? new Promise(resolve => { release = () => resolve(json({ run: report(body, 'late-teapot', { summary: 'OLD TEAPOT SUMMARY' }) }, 202)); }) : null });
  await until(() => release);
  assert.equal(await f.client.open({ environmentId: 'env', request: { assetId: 'room' } }), true);
  assert.doesNotMatch(f.section().textContent, /OLD TEAPOT SUMMARY/); release(); await until(() => f.element('use-guidance', 'modify')); await pause(30);
  assert.equal(f.client.getSessionState().sourceId, 'room'); assert.doesNotMatch(f.section().textContent, /OLD TEAPOT SUMMARY/);
  assert.deepEqual(f.calls.filter(call => call.url.endsWith('/guidance/analyze')).map(call => call.body.sourceId), ['teapot', 'room']);
});

test('Apply and Undo invalidate pending analysis and bind recommendations to the current accepted source', async t => {
  let release;
  const f = await fixture(t, { override: async (url, options, { body }) => url.endsWith('/guidance/analyze') && body.sourceId === 'edited-teapot' ? new Promise(resolve => { release = () => resolve(json({ run: report(body, 'late-edited', { summary: 'STALE EDITED SUMMARY' }) }, 202)); }) : null });
  await until(() => f.element('use-guidance', 'modify')); f.input('replacementPrompt', 'Make the teapot green'); f.point(); f.click('generate'); await until(() => f.element('apply'));
  const count = f.calls.filter(call => call.url.endsWith('/guidance/analyze')).length; assert.equal(count, 1, 'Reviewing a candidate does not change the accepted source.');
  f.click('apply'); await until(() => release); assert.equal(f.client.exportState().source.id, 'edited-teapot');
  f.click('undo-accepted'); assert.doesNotMatch(f.section().textContent, /STALE EDITED SUMMARY/); release(); await until(() => f.calls.filter(call => call.url.endsWith('/guidance/analyze')).length === 3); await pause(30);
  assert.equal(f.client.exportState().source.id, 'teapot'); assert.doesNotMatch(f.section().textContent, /STALE EDITED SUMMARY/);
});

test('available experimental models remain a deliberate selectable choice and reanalysis uses the chosen model', async t => {
  const f = await fixture(t); await until(() => f.element('use-guidance', 'modify'));
  const field = f.root.querySelector('[data-ie-field="guidanceModel"]'); assert.ok(field); assert.equal(field.value, 'vision-default');
  const trial = [...field.options].find(option => option.value === 'vision-trial'); assert.ok(trial); assert.equal(trial.disabled, false);
  f.input('guidanceModel', 'vision-trial', 'change'); f.click('analyze-guidance'); await until(() => f.calls.filter(call => call.url.endsWith('/guidance/analyze')).length === 2);
  assert.equal(f.calls.filter(call => call.url.endsWith('/guidance/analyze'))[1].body.modelId, 'vision-trial');
  assert.equal(f.client.exportState().guideEnabled, false); assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false);
});

test('cancel and unmount stop guidance polling without preventing normal source use', async t => {
  const f = await fixture(t, { autoComplete: false }); await until(() => f.element('cancel-guidance') && !f.element('cancel-guidance').disabled);
  f.click('cancel-guidance'); await until(() => f.calls.some(call => /\/guidance\/runs\/[^/]+\/cancel$/.test(call.url)));
  assert.equal(f.client.getSessionState().canChangeSource, true); f.input('replacementPrompt', 'Make the teapot gold'); f.point(); assert.equal(f.element('generate').disabled, false);
  f.click('analyze-guidance'); await until(() => f.calls.filter(call => call.url.endsWith('/guidance/analyze')).length === 2);
  await until(() => f.calls.filter(call => /\/guidance\/runs\/[^/]+$/.test(call.url)).length > 0); f.client.unmount(); await pause(30);
  const pollCount = f.calls.filter(call => /\/guidance\/runs\/[^/]+$/.test(call.url)).length; await pause(30);
  assert.equal(f.calls.filter(call => /\/guidance\/runs\/[^/]+$/.test(call.url)).length, pollCount);
});

test('unsupported guides give help without offering a settings action or executing extraction', async t => {
  const f = await fixture(t, { recommendations: [{ method: 'pose', reason: 'The subject is standing clearly.' }, { method: 'depth', reason: 'The furniture layout is visible.' }] });
  await until(() => /standing clearly/.test(f.section().textContent));
  for (const method of ['pose', 'depth', 'lineart', 'scribble', 'hed', 'mlsd', 'grayscale']) { const button = f.element('use-guidance', method); assert.ok(!button || button.disabled, `${method} is not implemented.`); }
  assert.equal(f.calls.some(call => call.url.endsWith('/guide') || call.url.endsWith('/generate')), false); assert.equal(f.client.exportState().guideEnabled, false);
});

test('recommendations distinguish ready, configurable and import-only guides and guided advice does not request a mask', async t => {
  const f = await fixture(t, { recommendations: [{ method: 'canny', reason: 'Keep the visible silhouette.' }, { method: 'pose', reason: 'Use the same body position for a new character.' }, { method: 'lineart', reason: 'Use a prepared drawing for a new style.' }], override: async url => {
    if (!url.endsWith('/catalog')) return null;
    return json({ ...catalog(), editing: { ...catalog().editing, nativeGuidedGeneration: { available: true } }, structureGuide: { ...catalog().structureGuide, modes: [{ mode: 'canny', available: true, importAvailable: true, extractor: 'native-canny' }, { mode: 'pose', available: false, importAvailable: true, extractor: 'aux-dwpose', nodeType: 'DWPreprocessor', reasonCode: 'missing_node' }, { mode: 'lineart', available: false, importAvailable: true, extractor: '', reasonCode: 'extractor_unavailable' }] } });
  } });
  await until(() => f.element('use-guidance', 'lineart')); f.input('replacementPrompt', 'Make the teapot blue'); f.point(); const before = f.client.exportState();
  for (const [method, readiness] of [['canny', 'extract'], ['pose', 'setup'], ['lineart', 'import']]) assert.equal(f.section().querySelector(`article[data-ie-guidance-method="${method}"] [data-ie-guidance-readiness]`).dataset.ieGuidanceReadiness, readiness);
  f.click('use-guidance', 'lineart'); assert.match(f.section().querySelector('.ie-guidance-note').textContent, /import a prepared guide map/i); assert.doesNotMatch(f.section().querySelector('.ie-guidance-note').textContent, /extract/i);
  const modelAdvice = f.section().querySelector('[data-ie-disclosure="guidance-model"] p').textContent; assert.match(modelAdvice, /whole new image.*no mask/i); assert.doesNotMatch(modelAdvice, /select an area/i); assert.equal(f.client.exportState().maskDataUrl, before.maskDataUrl); assert.equal(f.client.exportState().replacementPrompt, before.replacementPrompt);
  f.click('use-guidance', 'pose'); assert.match(f.section().querySelector('.ie-guidance-note').textContent, /prepare the selected extractor or import/i); assert.doesNotMatch(f.root.textContent, /sdpose/i); assert.equal(f.calls.some(call => call.url.endsWith('/guide') || call.url.endsWith('/generate')), false);
});

test('Canny recommendation uses only actual native capability and Remove never applies a structural guide', async t => {
  const f = await fixture(t, { recommendations: [{ method: 'canny', reason: 'The teapot silhouette has clear edges.' }, { method: 'remove', reason: 'Remove the teapot from the table.' }] });
  await until(() => f.element('use-guidance', 'canny')); f.input('replacementPrompt', 'Make the teapot blue'); f.point(); const mask = f.client.exportState().maskDataUrl;
  f.click('use-guidance', 'canny'); assert.equal(f.client.exportState().engine, 'native-inpaint'); assert.equal(f.client.exportState().operation, 'modify'); assert.equal(f.client.exportState().guideEnabled, true); assert.equal(f.client.exportState().maskDataUrl, mask);
  f.click('use-guidance', 'remove'); assert.equal(f.client.exportState().operation, 'remove'); assert.equal(f.client.exportState().guideEnabled, false); assert.equal(f.root.querySelector('[data-ie-field="guideEnabled"]').disabled, true);
  f.click('generate'); await until(() => f.element('apply')); assert.equal(f.calls.find(call => call.url.endsWith('/generate')).body.structureGuide, null);
});

test('selecting Change appearance opens the actual area instruction and does not leave a prior guide blocking the edit', async t => {
  const f = await fixture(t, { recommendations: [{ method: 'modify', reason: 'Change the teapot glaze.' }, { method: 'canny', reason: 'Keep the teapot outline.' }, { method: 'pose', reason: 'Use an imported pose map for a new scene.' }], override: async (url, options, { body }) => {
    if (url.endsWith('/catalog')) return json({ ...catalog(), editing: { ...catalog().editing, nativeGuidedGeneration: { available: true } }, structureGuide: { ...catalog().structureGuide, modes: [{ mode: 'canny', available: true, importAvailable: true }, { mode: 'pose', available: false, importAvailable: true, reasonCode: 'missing_model', modelSource: 'https://huggingface.co/Comfy-Org/SDPose' }] } });
    if (!url.endsWith('/prompt-assist/prepare')) return null;
    return json({ preparedId: 'reviewed-area-instruction', engine: body.engine, operation: body.operation, original: { replacementPrompt: body.replacementPrompt, scenePrompt: body.scenePrompt }, prepared: { replacementPrompt: 'A blue ceramic teapot', scenePrompt: '' }, method: 'local-ai', preparedAt: new Date().toISOString() });
  } });
  const scrolled = []; f.dom.window.HTMLElement.prototype.scrollIntoView = function () { scrolled.push(this); };
  await until(() => f.element('use-guidance', 'canny')); f.input('replacementPrompt', 'A blue ceramic teapot'); f.point(); f.click('use-guidance', 'canny'); f.click('extract-guide'); await until(() => f.root.querySelector('[data-ie-guide-preview]'));
  const before = f.client.exportState(); assert.equal(before.operation, 'modify'); assert.equal(before.guideEnabled, true); f.click('use-guidance', 'modify');
  const field = f.root.querySelector('[data-ie-field="replacementPrompt"]'), next = f.root.querySelector('[data-ie-method-next]'); assert.equal(f.dom.window.document.activeElement, field); assert.ok(scrolled.some(node => node.contains(field))); assert.ok(next); assert.equal(next.getAttribute('role'), 'status'); assert.ok(next.textContent.trim()); assert.doesNotMatch(next.textContent, /imageEditor\./);
  const after = f.client.exportState(); assert.equal(after.generationMode, 'masked'); assert.equal(after.operation, 'modify'); assert.equal(after.guideEnabled, false); assert.equal(after.guide.id, before.guide.id); assert.equal(after.maskDataUrl, before.maskDataUrl); assert.equal(after.replacementPrompt, before.replacementPrompt); assert.equal(f.element('generate').disabled, false); assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false);
  f.input('replacementPrompt', '파란 도자기 주전자'); f.click('prepare-english'); await until(() => f.root.querySelector('[data-ie-prepared-preview]')); f.click('use-prepared'); const reviewed = f.client.exportState();
  f.click('use-guidance', 'modify'); assert.equal(f.dom.window.document.activeElement, f.root.querySelector('[data-ie-field="replacementPrompt"]')); assert.equal(f.client.exportState().prepared.preparedId, reviewed.prepared.preparedId); assert.equal(f.client.exportState().preparedAccepted, true); assert.equal(f.element('generate').disabled, false);
  f.click('use-guidance', 'pose'); assert.ok(f.root.querySelector('[data-ie-guide-model-help]')); assert.equal(f.client.exportState().generationMode, 'guided'); f.click('use-guidance', 'modify');
  const optionalGuide = f.root.querySelector('[data-ie-field="guideEnabled"]'); assert.ok(optionalGuide); assert.equal(optionalGuide.checked, false); assert.match(optionalGuide.closest('label').textContent, /structure guide/i); assert.doesNotMatch(optionalGuide.closest('label').textContent, /canny/i); assert.equal(f.root.querySelector('[data-ie-guide-model-help]'), null); assert.equal(f.client.exportState().generationMode, 'masked'); assert.equal(f.client.exportState().guideMode, 'pose'); assert.equal(f.client.exportState().guideEnabled, false); assert.equal(f.client.exportState().maskDataUrl, before.maskDataUrl); assert.equal(f.client.exportState().replacementPrompt, '파란 도자기 주전자');
});

test('missing Canny capability cannot be enabled by an AI recommendation', async t => {
  const f = await fixture(t, { canny: false, recommendations: [{ method: 'canny', reason: 'The silhouette has clear edges.' }] });
  await until(() => /clear edges/.test(f.section().textContent)); const action = f.element('use-guidance', 'canny'); assert.ok(!action || action.disabled);
  assert.equal(f.client.exportState().guideEnabled, false); assert.equal(f.calls.some(call => call.url.endsWith('/guide')), false);
});

test('model change discards a pending completion and waits for an explicit experimental analysis request', async t => {
  let release;
  const f = await fixture(t, { override: async (url, options, { body }) => url.endsWith('/guidance/analyze') && body.modelId === 'vision-default' ? new Promise(resolve => { release = () => resolve(json({ run: report(body, 'late-default', { summary: 'OLD MODEL SUMMARY' }) }, 202)); }) : null });
  await until(() => release);
  f.input('guidanceModel', 'vision-trial', 'change'); release(); await pause(30);
  assert.equal(f.calls.filter(call => call.url.endsWith('/guidance/analyze')).length, 1, 'An experimental model is not run automatically.');
  assert.doesNotMatch(f.section().textContent, /OLD MODEL SUMMARY/); assert.equal(f.element('use-guidance', 'modify'), undefined);
  f.click('analyze-guidance'); await until(() => f.element('use-guidance', 'modify'));
  assert.equal(f.calls.filter(call => call.url.endsWith('/guidance/analyze')).at(-1).body.modelId, 'vision-trial');
});

test('unavailable analysis leaves the image, mask, instructions and generation usable without an AI dependency', async t => {
  const f = await fixture(t, { override: async url => url.endsWith('/guidance/status') ? json({ available: false, analysisReady: false, analysisModelId: '', models: [], groups: [], code: 'analysis-unavailable', reason: 'No local vision model is installed.' }) : null });
  await until(() => f.root.querySelector('[data-ie-guidance-state]')?.dataset.ieGuidanceState === 'idle');
  assert.equal(f.calls.some(call => call.url.endsWith('/guidance/analyze')), false); assert.equal(f.client.getSessionState().canChangeSource, true);
  f.input('replacementPrompt', 'Make the teapot red'); f.point(); assert.equal(f.client.exportState().hasMask, true); assert.equal(f.element('generate').disabled, false);
  assert.equal(f.client.exportState().source.id, 'teapot'); assert.equal(f.client.exportState().replacementPrompt, 'Make the teapot red');
});

test('starting a manual edit cancels optional analysis before generation without losing the painted request', async t => {
  const f = await fixture(t, { autoComplete: false }); await until(() => f.calls.some(call => /\/guidance\/runs\/[^/]+$/.test(call.url)));
  f.input('replacementPrompt', 'Make the teapot white'); f.point(); const before = f.client.exportState();
  f.click('generate'); await until(() => f.element('apply'));
  const cancelIndex = f.calls.findIndex(call => /\/guidance\/runs\/[^/]+\/cancel$/.test(call.url)), generationIndex = f.calls.findIndex(call => call.url.endsWith('/generate'));
  assert.ok(cancelIndex >= 0 && cancelIndex < generationIndex, `The local analysis is stopped before ComfyUI starts the edit: ${JSON.stringify(f.calls.map(call => call.url))}`);
  assert.equal(f.calls[generationIndex].body.sourceId, before.source.id); assert.equal(f.calls[generationIndex].body.replacementPrompt, before.replacementPrompt);
  assert.deepEqual(f.canvas.snapshots.get(f.calls[generationIndex].body.maskDataUrl).pixels, f.canvas.snapshots.get(before.maskDataUrl).pixels);
});

test('Canny recommendation cannot activate a missing native editing engine even when extraction is available', async t => {
  const f = await fixture(t, { recommendations: [{ method: 'canny', reason: 'The silhouette has clear edges.' }], override: async url => url.endsWith('/catalog') ? json({ ...catalog(), editing: { available: true, preferredEngine: 'reference-edit', nativeInpaint: { available: false, reason: 'Union patch is missing.' } } }) : null });
  await until(() => /clear edges/.test(f.section().textContent)); const action = f.element('use-guidance', 'canny'); assert.ok(!action || action.disabled);
  assert.equal(f.client.exportState().engine, 'reference-edit'); assert.equal(f.client.exportState().guideEnabled, false); assert.equal(f.calls.some(call => call.url.endsWith('/guide')), false);
});

test('a duplicate Generate click cannot bypass pending analysis cancellation or submit the edit twice', async t => {
  let release;
  const f = await fixture(t, { autoComplete: false, override: async (url, options, { runs }) => {
    if (!/\/guidance\/runs\/[^/]+\/cancel$/.test(url)) return null;
    const id = url.split('/').at(-2);
    return new Promise(resolve => { release = () => { const run = { ...runs.get(id), status: 'canceled' }; runs.set(id, run); resolve(json({ run })); }; });
  } });
  await until(() => f.calls.some(call => /\/guidance\/runs\/[^/]+$/.test(call.url))); f.input('replacementPrompt', 'Make the teapot silver'); f.point();
  f.click('generate'); await until(() => release); assert.equal(f.element('generate').disabled, true, 'Generation admission locks immediately while waiting for analysis cancellation.');
  f.click('generate'); await pause(20); assert.equal(f.calls.filter(call => call.url.endsWith('/generate')).length, 0);
  release(); await until(() => f.element('apply')); assert.equal(f.calls.filter(call => call.url.endsWith('/generate')).length, 1);
});

test('a new source waits for the retired running analysis before checking readiness and automatically analyzing its own image', async t => {
  const f = await fixture(t, { autoComplete: false, override: async (url, options, { runs }) => {
    if (url.endsWith('/guidance/status') && [...runs.values()].some(run => run.status === 'running')) return json({ ...guidanceStatus, available: false, code: 'edit_guidance_busy', reason: 'The old local analysis is stopping.' });
    if (/\/guidance\/runs\/[^/]+\/cancel$/.test(url)) return json({ run: runs.get(url.split('/').at(-2)) });
    return null;
  } });
  await until(() => f.calls.some(call => /\/guidance\/runs\/[^/]+$/.test(call.url))); const old = [...f.runs.values()][0];
  assert.equal(await f.client.open({ environmentId: 'env', request: { assetId: 'room' } }), true); await until(() => f.calls.some(call => call.url.endsWith(`/guidance/runs/${old.id}/cancel`)));
  await pause(20); assert.equal(f.calls.filter(call => call.url.endsWith('/guidance/analyze') && call.body.sourceId === 'room').length, 0);
  f.runs.set(old.id, { ...old, status: 'canceled' }); await until(() => f.calls.some(call => call.url.endsWith('/guidance/analyze') && call.body.sourceId === 'room'));
  const room = [...f.runs.values()].find(run => run.input.sourceId === 'room'); f.runs.set(room.id, report(room.input, room.id, { summary: 'A room with a wooden chair.' }));
  await until(() => /A room with a wooden chair/.test(f.section().textContent)); assert.equal(f.client.exportState().source.id, 'room');
});

test('SAM selection waits for running analysis cancellation before submitting its point request', async t => {
  let release;
  const f = await fixture(t, { autoComplete: false, override: async (url, options, { runs }) => {
    if (url.endsWith('/catalog')) return json({ ...catalog(), selection: { available: true } });
    if (!/\/guidance\/runs\/[^/]+\/cancel$/.test(url)) return null;
    const id = url.split('/').at(-2); return new Promise(resolve => { release = () => { const run = { ...runs.get(id), status: 'canceled' }; runs.set(id, run); resolve(json({ run })); }; });
  } });
  await until(() => f.calls.some(call => /\/guidance\/runs\/[^/]+$/.test(call.url))); f.point(); await until(() => release);
  assert.equal(f.calls.filter(call => call.url.endsWith('/segment')).length, 0); assert.equal(f.client.getSessionState().canChangeSource, false);
  release(); await until(() => f.calls.some(call => call.url.endsWith('/segment'))); assert.deepEqual(f.calls.find(call => call.url.endsWith('/segment')).body, { sourceId: 'teapot', points: [{ x: 25, y: 15, label: 1 }] });
});

test('Canny extraction waits for optional image analysis to stop before starting ComfyUI', async t => {
  let release;
  const f = await fixture(t, { recommendations: [{ method: 'canny', reason: 'The teapot has clear edges.' }, { method: 'modify', reason: 'Change the finish.' }], override: async (url, options, { body, calls, runs }) => {
    if (url.endsWith('/guidance/analyze') && calls.filter(call => call.url.endsWith('/guidance/analyze')).length === 2) { const run = report(body, 'canny-running-analysis', { status: 'running' }); runs.set(run.id, run); return json({ run }, 202); }
    if (!/\/guidance\/runs\/[^/]+\/cancel$/.test(url)) return null;
    const id = url.split('/').at(-2); return new Promise(resolve => { release = () => { const run = { ...runs.get(id), status: 'canceled' }; runs.set(id, run); resolve(json({ run })); }; });
  } });
  await until(() => f.element('use-guidance', 'canny')); f.click('use-guidance', 'canny'); f.click('analyze-guidance'); await until(() => f.calls.some(call => call.url.endsWith('/guidance/runs/canny-running-analysis')));
  f.click('extract-guide'); await until(() => release); assert.equal(f.calls.filter(call => call.url.endsWith('/guide')).length, 0);
  release(); await until(() => f.root.querySelector('[data-ie-guide-preview]')); assert.equal(f.calls.filter(call => call.url.endsWith('/guide')).length, 1); assert.equal(f.calls.find(call => call.url.endsWith('/guide')).body.sourceId, 'teapot');
});

test('failed analysis cancellation retains the owned task and a later Generate retries cancellation before ComfyUI submission', async t => {
  let attempts = 0;
  const f = await fixture(t, { autoComplete: false, override: async (url, options, { runs }) => {
    if (!/\/guidance\/runs\/[^/]+\/cancel$/.test(url)) return null;
    if (++attempts === 1) throw new TypeError('Cancellation connection lost.');
    const id = url.split('/').at(-2), run = { ...runs.get(id), status: 'canceled' }; runs.set(id, run); return json({ run });
  } });
  await until(() => f.calls.some(call => /\/guidance\/runs\/[^/]+$/.test(call.url))); f.input('replacementPrompt', 'Make the teapot bronze'); f.point(); f.click('generate');
  await until(() => attempts === 1 && !f.element('generate').disabled); assert.equal(f.calls.filter(call => call.url.endsWith('/generate')).length, 0); assert.equal([...f.runs.values()][0].status, 'running');
  f.click('generate'); await until(() => f.element('apply')); assert.equal(attempts, 2); assert.equal(f.calls.filter(call => call.url.endsWith('/generate')).length, 1);
});

test('a source change during analysis cancellation cannot redirect the pending Generate to the replacement image', async t => {
  let release;
  const f = await fixture(t, { autoComplete: false, override: async (url, options, { runs }) => {
    if (!/\/guidance\/runs\/[^/]+\/cancel$/.test(url)) return null;
    const id = url.split('/').at(-2); return new Promise(resolve => { release = () => { const run = { ...runs.get(id), status: 'canceled' }; runs.set(id, run); resolve(json({ run })); }; });
  } });
  await until(() => f.calls.some(call => /\/guidance\/runs\/[^/]+$/.test(call.url))); f.input('replacementPrompt', 'Make the teapot cream'); f.point(); f.click('generate'); await until(() => release);
  assert.equal(await f.client.open({ environmentId: 'env', request: { assetId: 'room' } }), true); f.input('replacementPrompt', 'Make the chair cream'); f.point();
  release(); await pause(40); assert.equal(f.calls.filter(call => call.url.endsWith('/generate')).length, 0); assert.equal(f.client.exportState().source.id, 'room'); assert.equal(f.client.exportState().replacementPrompt, 'Make the chair cream');
});

test('an experimental-only ready model stays idle until deliberate analysis despite the missing default-model status', async t => {
  const info = { available: false, analysisModelId: '', models: [models[1]], groups: [{ id: 'comfy', label: 'Experimental vision', models: [models[1]] }], code: 'edit_guidance_model_unavailable', reason: 'No default vision model is prepared.' };
  const f = await fixture(t, { override: async url => url.endsWith('/guidance/status') ? json(info) : null });
  await until(() => f.root.querySelector('[data-ie-guidance-state]')?.dataset.ieGuidanceState === 'idle'); assert.equal(f.calls.filter(call => call.url.endsWith('/guidance/analyze')).length, 0);
  const field = f.root.querySelector('[data-ie-field="guidanceModel"]'); assert.equal(field.value, 'vision-trial'); f.click('analyze-guidance'); await until(() => f.element('use-guidance', 'modify'));
  assert.equal(f.calls.find(call => call.url.endsWith('/guidance/analyze')).body.modelId, 'vision-trial');
});

test('Korean guidance requests its own language and renders localized methods and unavailable-tool help', async t => {
  const f = await fixture(t, { language: 'ko', recommendations: [{ method: 'modify', reason: '주전자의 색을 바꿀 수 있어요.' }, { method: 'pose', reason: '자세 기능은 인물 이미지에 적합해요.' }] });
  await until(() => f.element('use-guidance', 'modify')); assert.equal(f.calls.find(call => call.url.endsWith('/guidance/analyze')).body.language, 'ko');
  assert.match(f.section().textContent, /모습 바꾸기/); assert.match(f.section().textContent, /주전자의 색/); assert.match(f.section().textContent, /준비 필요/); assert.equal(f.section().querySelector('article[data-ie-guidance-method="pose"] [data-ie-guidance-readiness]').dataset.ieGuidanceReadiness, 'unavailable'); assert.equal(f.element('use-guidance', 'pose'), undefined);
  assert.doesNotMatch(f.section().textContent, /imageEditGuidance\./);
});

test('a malformed completed recommendation schema leaves manual editing usable and offers no settings action', async t => {
  const f = await fixture(t, { override: async (url, options, { body }) => url.endsWith('/guidance/analyze') ? json({ run: { ...report(body, 'invalid-guidance'), analysis: { summary: 'A teapot.', recommendations: [{ method: 'modify', reason: 'Change its color.' }] } } }, 202) : null });
  await until(() => f.root.querySelector('[data-ie-guidance-state]')?.dataset.ieGuidanceState === 'failed');
  assert.equal(f.element('use-guidance', 'modify'), undefined); f.input('replacementPrompt', 'Make the teapot violet'); f.point(); assert.equal(f.element('generate').disabled, false); assert.equal(f.client.exportState().guideEnabled, false);
});

test('a delayed manual Reanalyze readiness response cannot start a duplicate analysis for a newly opened image', async t => {
  let release, oldStatus;
  const f = await fixture(t, { override: async (url, options, { body, calls, runs }) => {
    if (url.endsWith('/guidance/status') && calls.filter(call => call.url.endsWith('/guidance/status')).length === 2) { oldStatus = options.signal; return new Promise(resolve => { release = () => resolve(json(guidanceStatus)); }); }
    if (url.endsWith('/guidance/analyze') && body.sourceId === 'room') { const id = `room-live-${calls.filter(call => call.url.endsWith('/guidance/analyze') && call.body.sourceId === 'room').length}`, run = report(body, id, { status: 'running' }); runs.set(id, run); return json({ run }, 202); }
    return null;
  } });
  await until(() => f.element('use-guidance', 'modify')); f.click('analyze-guidance'); await until(() => release);
  assert.equal(await f.client.open({ environmentId: 'env', request: { assetId: 'room' } }), true); await until(() => f.calls.some(call => call.url.endsWith('/guidance/runs/room-live-1')));
  assert.equal(oldStatus.aborted, true); release(); await pause(30);
  assert.equal(f.calls.filter(call => call.url.endsWith('/guidance/analyze') && call.body.sourceId === 'room').length, 1, 'The obsolete image-A continuation must not reuse image-B context.');
  const live = f.runs.get('room-live-1'); f.runs.set(live.id, report(live.input, live.id, { summary: 'The current room analysis is retained.' }));
  await until(() => /The current room analysis is retained/.test(f.section().textContent)); assert.equal(f.client.exportState().source.id, 'room');
});

test('English preparation drains running guidance and rechecks shared AI availability before translating the painted edit', async t => {
  let release;
  const f = await fixture(t, { autoComplete: false, override: async (url, options, { body, calls, runs }) => {
    if (url.endsWith('/prompt-assist/status')) { const initial = calls.filter(call => call.url.endsWith('/prompt-assist/status')).length === 1, active = [...runs.values()].some(run => run.status === 'running'); return json({ available: initial || !active, ...(active && !initial ? { code: 'prompt_assist_busy', reason: 'The image analysis owns local AI.' } : {}), execution: 'cpu', manualAvailable: true }); }
    if (/\/guidance\/runs\/[^/]+\/cancel$/.test(url)) { const id = url.split('/').at(-2); return new Promise(resolve => { release = () => { const run = { ...runs.get(id), status: 'canceled' }; runs.set(id, run); resolve(json({ run })); }; }); }
    if (url.endsWith('/prompt-assist/prepare')) return json({ preparedId: 'english-guidance', engine: body.engine, operation: body.operation, original: { replacementPrompt: body.replacementPrompt, scenePrompt: body.scenePrompt }, prepared: { replacementPrompt: 'A glossy blue teapot', scenePrompt: '' }, method: 'local-ai', preparedAt: new Date().toISOString() });
    return null;
  } });
  await until(() => f.calls.some(call => /\/guidance\/runs\/[^/]+$/.test(call.url))); f.input('replacementPrompt', '주전자를 파란색으로 바꿔줘'); f.point(); const before = f.client.exportState(); f.click('prepare-english'); await until(() => release);
  assert.equal(f.calls.some(call => call.url.endsWith('/prompt-assist/prepare')), false); assert.equal(f.client.getSessionState().canChangeSource, false);
  release(); await until(() => f.root.querySelector('[data-ie-prepared-preview]'));
  const cancelIndex = f.calls.findIndex(call => /\/guidance\/runs\/[^/]+\/cancel$/.test(call.url)), prepareIndex = f.calls.findIndex(call => call.url.endsWith('/prompt-assist/prepare'));
  const refreshed = f.calls.map((call, index) => ({ call, index })).filter(item => item.call.url.endsWith('/prompt-assist/status')).at(-1).index;
  assert.ok(cancelIndex < refreshed && refreshed < prepareIndex); assert.equal(f.calls[prepareIndex].body.replacementPrompt, before.replacementPrompt); assert.equal(f.client.exportState().maskDataUrl, before.maskDataUrl); assert.equal(f.client.exportState().replacementPrompt, before.replacementPrompt);
  assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false);
});

test('cached temporary shared-AI busy status still allows English preparation to stop its owned guidance and recover', async t => {
  const f = await fixture(t, { autoComplete: false, override: async (url, options, { body, calls }) => {
    if (url.endsWith('/prompt-assist/status')) return json({ available: calls.filter(call => call.url.endsWith('/prompt-assist/status')).length > 1, code: 'prompt_assist_busy', reason: 'Local image analysis is active.', execution: 'cpu', manualAvailable: true });
    if (url.endsWith('/prompt-assist/prepare')) return json({ preparedId: 'recovered-english', engine: body.engine, operation: body.operation, original: { replacementPrompt: body.replacementPrompt, scenePrompt: body.scenePrompt }, prepared: { replacementPrompt: 'A red teapot', scenePrompt: '' }, method: 'local-ai', preparedAt: new Date().toISOString() });
    return null;
  } });
  await until(() => f.calls.some(call => /\/guidance\/runs\/[^/]+$/.test(call.url))); f.input('replacementPrompt', '주전자를 빨갛게 바꿔줘'); f.point();
  assert.equal(f.element('prepare-english').disabled, false, 'Owned optional guidance can be retired before rechecking a temporarily busy shared runtime.');
  f.click('prepare-english'); await until(() => f.root.querySelector('[data-ie-prepared-preview]')); assert.equal(f.calls.filter(call => call.url.endsWith('/prompt-assist/prepare')).length, 1);
});
