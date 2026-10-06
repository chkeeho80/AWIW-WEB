import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createVideoComposer } from '../src/composer-video.js';

async function until(check) {
  for (let n = 0; n < 250; n++) { if (check()) return; await pause(5); }
  assert.fail('Video composer did not settle');
}

test('video plans apply and undo through project autosave without changing generation settings or starting a video', async t => {
  const dom = new JSDOM('<main id="root"></main>', { url: 'http://localhost' }), original = {};
  for (const key of ['document', 'window', 'AbortController', 'DOMException', 'FileReader']) {
    original[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] });
  }
  const draft = { recipeId: 'ltx23', mode: 'image', prompt: 'A paper boat floats on still water.', sourceId: 'source-1', width: 640, height: 384, frames: 121, fps: 24, steps: 20, cfg: 3, seed: 17,
    models: { primary: 'ltx.safetensors', secondary: '', textEncoder: 'gemma.safetensors', projection: 'projection.safetensors', vae: 'vae.safetensors' },
    loras: [{ name: 'motion.safetensors', strength: 0.6 }], output: { folder: '', embedWorkflow: true, format: 'mp4' } };
  const recipe = { id: 'ltx23', name: 'LTX', available: true, modes: ['text', 'image'], models: { primary: ['ltx.safetensors'], textEncoders: ['gemma.safetensors'], projections: ['projection.safetensors'], vaes: ['vae.safetensors'] }, defaults: draft };
  const candidates = ['action', 'camera', 'atmosphere'].map((approachId, n) => ({ id: 'plan-' + n, approachId, title: 'Direction ' + n, summary: 'Distinct development ' + n, motion: 'Motion ' + n, camera: 'Camera ' + n,
    beats: ['start', 'middle', 'end'].map(phase => ({ phase, description: 'The ' + phase + ' of direction ' + n })),
    prompt: ['The paper boat gently drifts forward, creating small ripples as the camera remains still.', 'The camera slowly moves sideways past the paper boat, revealing its reflected shape on the calm water.', 'Warm light gradually moves across the paper boat while a breeze makes tiny ripples in the water.'][n] }));
  const store = new Map([['awiw.composer.video.v1', JSON.stringify({ environmentId: 'env', draft })]]), calls = [];
  let project, run, release;
  const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
  const fetcher = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : undefined; calls.push({ url, body });
    if (url.split('?')[0] === '/api/video/ideas/status') return json({ runtime: { ready: true, models: [{ id: 'qwen3-8b', name: 'Qwen3 8B', installed: true }, { id: 'gemma4-e4b', name: 'Gemma 4 E4B', installed: true, vision: { installed: true } }] }, textModelId: 'qwen3-8b', imageModelId: 'gemma4-e4b', textReady: true, imageReady: true, activeRun: null, runs: [] });
    if (url === '/api/video/ideas/runs') { run = { id: 'ideas-1', status: 'queued', input: { ...body, modelName: 'Gemma 4 E4B' } }; return json({ run }, 202); }
    if (url === '/api/video/ideas/runs/ideas-1') return await new Promise(resolve => { release = () => resolve(json({ run: { ...run, status: 'complete', candidates } })); });
    if (url.endsWith('/prompt-assist/catalog')) return json({ ready: false, models: [], reason: 'Native helper is not needed for these plans.' });
    if (url.endsWith('/environments')) return json({ items: [{ id: 'env', name: 'ComfyUI' }] });
    if (url.endsWith('/catalog')) return json({ recipes: [recipe], options: {} });
    if (url.endsWith('/projects')) {
      if (!body) return json({ items: project ? [project] : [] });
      project = { id: 'project', name: 'Project', revision: 1, scenes: [{ id: 'scene', name: 'Scene', settings: body.draft, random: true, candidates: [] }], timeline: [], clips: [], clipNames: [], hiddenJobIds: [], exports: [] };
      return json(project);
    }
    if (url.endsWith('/projects/project/save')) { project = { ...project, ...body, revision: project.revision + 1, scenes: body.scenes.map(scene => ({ ...scene, candidates: [] })) }; return json(project); }
    if (url.endsWith('/projects/project')) return json(project);
    if (url.endsWith('/jobs')) return json({ items: [] });
    if (url.endsWith('/sources')) return json({ id: 'source-1', name: 'Paper boat', url: '/api/comfy/environments/env/video/sources/source-1/file', width: 640, height: 384 });
    if (url.endsWith('/storage')) return json({ models: [] });
    throw new Error('Unexpected request: ' + url);
  };
  const client = createVideoComposer({ fetcher, storage: { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) }, pollMs: 10 }), root = dom.window.document.querySelector('#root');
  client.mount(root);
  t.after(() => {
    client.unmount(); dom.window.close();
    for (const key of Object.keys(original)) { if (original[key]) Object.defineProperty(globalThis, key, original[key]); else delete globalThis[key]; }
  });
  await until(() => root.querySelector('img[data-cv-source-key]') && !root.querySelector('[data-cv-action=refresh]').disabled);
  const preserved = structuredClone(JSON.parse(store.get('awiw.composer.video.v1')).draft);
  const panel = root.querySelector('[data-cvai-panel]'); panel.open = true; panel.dispatchEvent(new dom.window.Event('toggle'));
  await until(() => !root.querySelector('[data-cvi-action=generate]').disabled);
  assert.equal(root.querySelector('[data-cvi-model]').value, 'gemma4-e4b');
  assert.equal(calls.find(call => call.url.split('?')[0] === '/api/video/ideas/status').url, '/api/video/ideas/status?environmentId=env');
  const prompt = root.querySelector('[data-cv-field=prompt]'); prompt.focus(); prompt.setSelectionRange(2, 8);
  root.querySelector('[data-cvi-action=generate]').click(); await until(() => release);
  assert.equal(root.querySelector('button[type=submit]').disabled, true);
  assert.equal(root.querySelector('[data-cvp-action=generate]'), null);
  assert.equal(calls.find(call => call.url === '/api/video/ideas/runs').body.prompt, '');
  assert.equal(calls.find(call => call.url === '/api/video/ideas/runs').body.modelId, 'gemma4-e4b');
  assert.equal(prompt.value, draft.prompt); assert.equal(document.activeElement, prompt); assert.equal(prompt.selectionStart, 2);
  release(); await until(() => root.querySelectorAll('[data-cvi-action=apply]').length === 3 && !root.querySelector('[data-cvi-action=apply]').disabled);
  assert.equal(root.querySelector('[data-cvi-error]').hidden, true);
  assert.equal(root.querySelector('[data-cvi-result-model]').textContent, 'Created with Gemma 4 E4B');
  assert.equal(prompt.value, draft.prompt);
  root.querySelector('[data-cvi-id=plan-1]').click();
  assert.equal(prompt.value, candidates[1].prompt);
  await until(() => calls.some(call => call.url.endsWith('/save') && call.body.scenes[0].settings.prompt === candidates[1].prompt));
  const changed = structuredClone(JSON.parse(store.get('awiw.composer.video.v1')).draft);
  changed.prompt = preserved.prompt; assert.deepEqual(changed, preserved);
  assert.equal(root.querySelector('[data-cvi-action=undo]').hidden, false);
  root.querySelector('[data-cvi-action=undo]').click(); assert.equal(prompt.value, draft.prompt);
  await until(() => calls.some(call => call.url.endsWith('/save') && call.body.scenes[0].settings.prompt === draft.prompt));
  assert.deepEqual(JSON.parse(store.get('awiw.composer.video.v1')).draft, preserved);
  assert.ok(store.has('awiw.composer.video.ideas.v1'));
  assert.deepEqual(project.timeline, []);
  assert.ok(!calls.some(call => /\/(generate|prepare)$/.test(call.url)));
});
