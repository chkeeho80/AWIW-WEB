import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createVideoComposer } from '../src/composer-video.js';
import { inspectVideoCatalog } from '../backend/comfy-video-workflow.mjs';
import { h3FixtureChoices } from './helpers/comfy-video-h3-fixture.mjs';
import { h3RefFixtureSchemas, refTurboFile } from './helpers/comfy-video-h3-ref-fixture.mjs';

const storageKey = 'awiw.composer.video.v1';
const v12 = 'Installed/minimax_h3_fl2v_turbo_4step_v1.2_768p_comfyui_bf16.safetensors';
const old = 'Earlier/minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors';
const style = { name: 'H3/scene-motion.safetensors', strengthModel: .6, strengthClip: .2, phase: 'both' };
const source = id => ({ id, name: id + '.png', width: 864, height: 480, url: `/api/comfy/environments/env/video/sources/${id}/file` });
const binding = { adapterId: 'comfy', registryId: 'comfy:env', environmentId: 'env', identity: 'installation-1' };
async function until(check, message = 'Video reference UI did not settle') {
  for (let i = 0; i < 240; i++) { if (check()) return; await pause(10); }
  assert.fail(typeof message === 'function' ? message() : message);
}

async function fixture(t, { legacy = false, referenceJob = false } = {}) {
  const schemas = h3RefFixtureSchemas();
  for (const type of ['LoraLoader', 'LoraLoaderModelOnly']) h3FixtureChoices(schemas, type, 'lora_name', [v12, refTurboFile, style.name]);
  const catalog = inspectVideoCatalog({ schemas });
  const fl = catalog.recipes.find(r => r.id === 'minimax-h3'), ref = catalog.recipes.find(r => r.id === 'minimax-h3-ref2va');
  const draft = { ...structuredClone(fl.defaults), recipeId: fl.id, mode: 'text', generateAudio: false, prompt: 'One standalone video scene.',
    ...(legacy ? { samplingProfileId: 'lightx2v-fl2va-v1-8step', steps: 8, loras: [{ name: old, strengthModel: 1, strengthClip: 0, phase: 'both' }, style] } : {}) };
  const jobSettings = { ...structuredClone(ref.defaults), recipeId: ref.id, mode: 'reference', generateAudio: false, prompt: '<Picture 1> moves beside <Picture 2>.',
    referenceSourceIds: ['source-a', 'source-b'], refImageSize: 'max', guideSourceId: 'guide-1' };
  const job = { promptId: 'take-1', environmentId: 'env', status: 'complete', name: 'Reference video', createdAt: '2026-10-17T00:00:00Z', settings: jobSettings,
    files: [{ filename: 'reference.mp4', type: 'output', url: '/api/comfy/environments/env/output?promptId=take-1&index=0', mimeType: 'video/mp4' }] };
  let project = { id: 'project-1', environmentId: 'env', name: 'Reference work', revision: 1, autoReleaseMemory: true,
    scenes: [{ id: 'scene-1', name: 'Scene 1', settings: structuredClone(draft), random: false, continuation: null,
      selectedCandidateId: referenceJob ? job.promptId : '', candidates: referenceJob ? [structuredClone(job)] : [], trimStart: 0, trimEnd: null }],
    clips: [], timeline: [], clipNames: [], hiddenJobIds: [], audioTrack: null, run: null, exports: [] };
  const originalJob = structuredClone(job), originalDraft = structuredClone(draft);
  const store = new Map([[storageKey, JSON.stringify({ environmentId: 'env', generationEnvironmentId: 'env', executionBinding: binding, draft,
    projectRefs: { env: { id: project.id, sceneId: 'scene-1' } }, openedProjectIds: { env: [project.id] } })]]);
  const dom = new JSDOM('<main id="root"></main>', { url: 'http://localhost:4173' }), originals = {};
  for (const key of ['document', 'window', 'AbortController', 'DOMException', 'FileReader']) {
    originals[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] });
  }
  if (!dom.window.HTMLDialogElement.prototype.showModal) dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  if (!dom.window.HTMLDialogElement.prototype.close) dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new dom.window.Event('close')); };
  const calls = [], messages = [], root = dom.window.document.querySelector('#root');
  const json = value => Response.json(structuredClone(value));
  const fetcher = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ url, body, method: options.method || 'GET' });
    if (url === '/api/comfy/model-notices/minimax-h3') return json({ id: 'minimax-h3', version: '2026-10-05-v1', acknowledged: true, acknowledgedAt: '2026-10-17T00:00:00Z', licenseUrl: 'https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE', requestUrl: 'https://platform.minimax.io/h3-license' });
    if (url === '/api/comfy/environments') return json({ items: [{ id: 'env', name: 'Connected Comfy', connection: 'connected', defaultForNewWork: true, executionBinding: binding }] });
    if (url.endsWith('/video/catalog')) return json(catalog);
    if (/\/video\/projects(?:\?.*)?$/.test(url)) return json({ items: [project] });
    if (url.endsWith('/video/projects/project-1/save')) {
      assert.equal(body.revision, project.revision);
      project = { ...project, ...body, revision: project.revision + 1, scenes: body.scenes.map(scene => ({ ...scene,
        candidates: project.scenes.find(prior => prior.id === scene.id)?.candidates || [] })) };
      return json(project);
    }
    if (url.endsWith('/video/projects/project-1')) return json(project);
    if (url.endsWith('/video/jobs')) return json({ items: referenceJob ? [job] : [] });
    if (url.endsWith('/video/jobs/take-1')) return json(job);
    if (url.endsWith('/video/storage')) return json({ models: [], issues: [] });
    if (url.endsWith('/video/sources')) {
      const id = body.sourceId || ({ 'asset-a': 'source-a', 'asset-b': 'source-b' })[body.assetId];
      assert.ok(id, 'A reference source must be transferred using its registered asset/source identity.');
      return json(source(id));
    }
    if (url.startsWith('/api/gallery/images?')) return json({ items: ['a', 'b'].map(id => ({ id: 'asset-' + id, file: id + '.png', mediaType: 'image', availability: 'available', format: 'png', width: 864, height: 480, thumbnailUrl: `/api/gallery/images/asset-${id}/thumbnail` })), total: 2 });
    if (url.startsWith('/api/models?')) return json({ items: [], total: 0 });
    throw new Error('Unexpected reference UI request: ' + url);
  };
  const storage = { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) };
  let client;
  function mountNewClient() {
    client = createVideoComposer({ fetcher, storage, pollMs: 100000, toast: message => messages.push(message) });
    client.mount(root);
  }
  t.after(() => {
    client?.unmount(); dom.window.close();
    for (const [key, descriptor] of Object.entries(originals)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
  });
  mountNewClient();
  const ready = () => root.querySelector('[data-cv-field=recipeId]') && root.querySelector('[data-cv-action=refresh]')?.disabled === false;
  await until(ready, 'Initial reference UI failed: ' + messages.join('; '));
  const draftOf = () => JSON.parse(store.get(storageKey)).draft;
  const input = (key, value) => { const field = root.querySelector(`[data-cv-field="${key}"]`); assert.ok(field, key); field.value = value; field.dispatchEvent(new dom.window.Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
  const click = (action, value) => { const control = [...root.querySelectorAll(`[data-cv-action="${action}"]`)].find(item => value === undefined || item.dataset.value === String(value)); assert.ok(control, action); assert.equal(control.disabled, false, action + ' must be available'); control.click(); };
  const addAsset = async id => {
    click('choose-reference-asset');
    await until(() => root.querySelector(`[data-ies-choose="${id}"]`)?.disabled === false, 'Reference asset picker did not open.');
    root.querySelector(`[data-ies-choose="${id}"]`).click();
    const expected = id.replace('asset-', 'source-');
    await until(() => draftOf().referenceSourceIds?.includes(expected) && !root.querySelector('.ies-dialog'), 'Chosen asset was not retained as a video reference.');
  };
  return { root, dom, calls, store, input, click, addAsset, draftOf, ready, messages, catalog, fl, ref, originalDraft, originalJob,
    project: () => project, job: () => job,
    remount: async () => { client.unmount(); root.replaceChildren(); mountNewClient(); await until(ready); } };
}

test('one H3 model selector switches Reference input to its dedicated native recipe and multiple-image controls', async t => {
  const f = await fixture(t);
  const options = [...f.root.querySelector('[data-cv-field=recipeId]').options].map(option => option.value);
  assert.equal(options.filter(id => id.startsWith('minimax-h3')).length, 1);
  assert.ok([...f.root.querySelector('[data-cv-field=mode]').options].some(option => option.value === 'reference'));
  f.input('mode', 'reference');
  await until(() => f.draftOf().recipeId === 'minimax-h3-ref2va' && f.root.querySelector('[data-cv-upload=reference]'));
  assert.equal(f.draftOf().models.primary, f.ref.defaults.models.primary);
  assert.equal(f.root.querySelector('[data-cv-source-role=first]'), null);
  assert.equal(f.root.querySelector('[data-cv-upload=reference]').multiple, true);
  assert.equal(f.root.querySelector('button[type=submit]').disabled, true, 'No reference image is not a valid Ref2VA generation.');
  assert.equal(f.calls.some(call => /\/generate$/.test(call.url)), false);
});

test('reference assets are added, reordered and removed in UI, then saved and restored by a new composer instance', async t => {
  const f = await fixture(t); f.input('mode', 'reference');
  await until(() => f.root.querySelector('[data-cv-action=choose-reference-asset]')?.disabled === false);
  await f.addAsset('asset-a'); await f.addAsset('asset-b');
  assert.deepEqual(f.draftOf().referenceSourceIds, ['source-a', 'source-b']);
  f.click('reference-down', 0); assert.deepEqual(f.draftOf().referenceSourceIds, ['source-b', 'source-a']);
  f.click('reference-remove', 1); assert.deepEqual(f.draftOf().referenceSourceIds, ['source-b']);
  await f.addAsset('asset-a'); f.input('refImageSize', 'max');
  f.click('save-project');
  await until(() => f.calls.some(call => call.url.endsWith('/save') && call.body.scenes[0].settings.refImageSize === 'max'));
  await until(() => f.project().scenes[0].settings.refImageSize === 'max');
  await f.remount();
  await until(() => f.root.querySelectorAll('.cv-reference-thumb > img').length === 2, () => JSON.stringify({ phase: 'reference remount', ids: f.draftOf().referenceSourceIds, images: [...f.root.querySelectorAll('.cv-reference-thumb > img')].map(img => img.getAttribute('src')), messages: f.messages }));
  assert.deepEqual(f.draftOf().referenceSourceIds, ['source-b', 'source-a']);
  assert.equal(f.root.querySelector('[data-cv-field=refImageSize]').value, 'max');
  assert.deepEqual([...f.root.querySelectorAll('.cv-reference-thumb > img')].map(img => img.getAttribute('src')), [source('source-b').url, source('source-a').url]);
  assert.equal(f.calls.some(call => /\/generate$/.test(call.url)), false);
});

test('reuse restores ordered Ref2VA ingredients, sizing and guide from a completed take without editing its stored settings', async t => {
  const f = await fixture(t, { referenceJob: true });
  await until(() => f.root.querySelector('[data-cv-action=reuse]')?.disabled === false);
  f.click('reuse');
  await until(() => f.draftOf().mode === 'reference' && f.root.querySelectorAll('.cv-reference-thumb > img').length === 2, () => JSON.stringify({ phase: 'reference reuse', ids: f.draftOf().referenceSourceIds, images: [...f.root.querySelectorAll('.cv-reference-thumb > img')].map(img => img.getAttribute('src')), messages: f.messages }));
  assert.equal(f.draftOf().recipeId, 'minimax-h3-ref2va');
  assert.deepEqual(f.draftOf().referenceSourceIds, ['source-a', 'source-b']);
  assert.equal(f.draftOf().refImageSize, 'max'); assert.equal(f.draftOf().guideSourceId, 'guide-1');
  assert.equal(f.root.querySelector('[data-cv-field=refImageSize]').value, 'max');
  assert.deepEqual(f.job(), f.originalJob);
  assert.equal(f.calls.some(call => /\/generate$/.test(call.url)), false);
});

test('opening a retired FL draft upgrades its executable UI selection to v1.2 while retaining ordinary styles', async t => {
  const f = await fixture(t, { legacy: true });
  await until(() => f.draftOf().samplingProfileId === 'lightx2v-fl2va-v1.2-4step');
  assert.equal(f.draftOf().steps, 4);
  assert.deepEqual(f.draftOf().loras, [{ name: v12, strengthModel: 1, strengthClip: 0, phase: 'both' }, style]);
  assert.equal(f.root.querySelector('[data-cv-field=samplingProfileId]').value, 'lightx2v-fl2va-v1.2-4step');
  assert.ok(![...f.root.querySelector('[data-cv-field=samplingProfileId]').options].some(option => /v1-(4|8)step$/.test(option.value)));
  assert.equal(f.originalDraft.samplingProfileId, 'lightx2v-fl2va-v1-8step');
  assert.equal(f.originalDraft.loras[0].name, old);
  assert.equal(f.calls.some(call => /\/generate$/.test(call.url)), false);
});
