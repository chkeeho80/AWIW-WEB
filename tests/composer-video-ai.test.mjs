import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createVideoAIAssistant } from '../src/composer-video-ai.js';

const model = 'gemma-3-12b-it-fp8.safetensors';
const suggestion = 'The subject slowly turns left, then settles while the camera remains still.';
const plans = () => ['action', 'camera', 'atmosphere'].map((approachId, index) => ({
  id: 'plan-' + index, approachId, title: ['A small action', 'Reveal the scene', 'Changing light'][index], summary: 'Direction ' + index, motion: 'Motion ' + index, camera: 'Camera ' + index,
  beats: ['start', 'middle', 'end'].map(phase => ({ phase, description: phase + ' flow ' + index })), prompt: ['The subject turns to the left and settles.', 'The camera pulls back to reveal the existing scene.', 'Light gradually changes across the still subject.'][index],
}));
async function until(check) { for (let index = 0; index < 200; index++) { if (check()) return; await pause(5); } assert.fail('Unified video AI did not settle'); }
function fixture(t, { savedMode, legacyRun = false, fetchOverride } = {}) {
  const dom = new JSDOM('<main><textarea data-cv-field="prompt"></textarea><div data-cv-ai-assistant></div></main>', { url: 'http://localhost' }), original = {};
  for (const key of ['document', 'AbortController']) { original[key] = Object.getOwnPropertyDescriptor(globalThis, key); Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] }); }
  const root = dom.window.document.querySelector('main'), context = { environmentId: 'env', projectId: 'project', sceneId: 'scene', recipeId: 'ltx23', mode: 'image', sourceId: 'source', sourceName: 'Starting portrait.png', sourceReady: true, prompt: 'My original scene prompt', durationSeconds: 241 / 24, includeAudio: true, continuation: false, disabled: false }, calls = [], applications = [], busyChanges = [], jobs = new Map(), store = new Map();
  if (savedMode !== undefined) store.set('awiw.composer.video.ai.mode.v1', savedMode);
  if (legacyRun) {
    const key = JSON.stringify(['env', 'project', 'scene', 'image', 'source', false]), snapshot = { prompt: context.prompt, intent: 'Turn left.', model, sourceName: context.sourceName, usePrompt: false, durationSeconds: context.durationSeconds, includeAudio: true };
    store.set('awiw.composer.video.prompt-assist.v1', JSON.stringify({ records: { [key]: { ...snapshot, suggestion: '', snapshot } }, run: { environmentId: 'env', promptId: 'legacy-motion', contextKey: key, status: 'running', snapshot } }));
    jobs.set('legacy-motion', { promptId: 'legacy-motion', status: 'complete', suggestion });
  }
  root.querySelector('[data-cv-field=prompt]').value = context.prompt;
  let ideaNumber = 0;
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
  const fetcher = async (url, options = {}) => {
    const call = { url, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : undefined }; calls.push(call);
    const override = await fetchOverride?.(call, { json, jobs, context }); if (override) return override;
    if (url.split('?')[0] === '/api/video/ideas/status') return json({ runtime: { ready: true, models: [{ id: 'qwen3-8b', name: 'Qwen3 8B', installed: true }, { id: 'gemma4-e4b', name: 'Gemma 4 E4B', installed: true, vision: { installed: true } }] }, textModelId: 'qwen3-8b', imageModelId: 'gemma4-e4b', textReady: true, imageReady: true, activeRun: null, runs: [] });
    if (url === '/api/video/ideas/runs') { const run = { id: 'ideas-' + (++ideaNumber), kind: 'ideas', status: 'queued', input: call.body }; jobs.set(run.id, { ...run, status: 'complete', candidates: plans() }); return json({ run }, 202); }
    if (url.includes('/video/ideas/runs/')) return json({ run: jobs.get(url.split('/').at(-1)) });
    if (url.endsWith('/prompt-assist/catalog')) return json({ ready: true, models: [model], defaults: { model, seed: 0, maxLength: 512 } });
    if (url.includes('/prompt-assist/jobs/')) return json(jobs.get(url.split('/').at(-1)));
    if (url.endsWith('/prompt-assist/cancel')) { jobs.set('legacy-motion', { promptId: 'legacy-motion', status: 'canceled' }); return json({ canceled: true }); }
    throw new Error('Unexpected unified video AI request: ' + url);
  };
  let assistant;
  assistant = createVideoAIAssistant({ fetcher, storage: { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) }, getContext: () => context, pollMs: 10,
    applyPrompt: text => { applications.push(text); context.prompt = text; root.querySelector('[data-cv-field=prompt]').value = text; assistant.sync(); return true; }, onBusyChange: () => busyChanges.push(assistant.busy()),
  }); assistant.mount(root);
  t.after(() => { assistant.unmount(); dom.window.close(); for (const key of Object.keys(original)) { if (original[key]) Object.defineProperty(globalThis, key, original[key]); else delete globalThis[key]; } });
  const find = selector => root.querySelector(selector), button = name => find(`[data-cvi-action="${name}"]`);
  const open = async () => { const panel = find('[data-cvai-panel]'); panel.open = true; panel.dispatchEvent(new dom.window.Event('toggle')); await until(() => !button('refresh').disabled); };
  const input = (selector, value) => { const field = find(selector); field.value = value; field.dispatchEvent(new dom.window.Event('input', { bubbles: true })); return field; };
  return { assistant, root, dom, context, calls, applications, busyChanges, jobs, store, find, button, open, input };
}

test('one closed assistant has no duplicate mode controls and only checks the planning service on opening', async t => {
  const f = fixture(t, { savedMode: 'motion' }), panel = f.find('[data-cvai-panel]');
  assert.equal(panel.open, false); assert.equal(f.calls.length, 0); assert.equal(f.find('[data-cvai-mode]'), null); assert.equal(f.find('[role=tablist]'), null); assert.equal(f.find('[data-cvp-panel]'), null);
  await f.open(); assert.deepEqual(f.calls.map(call => call.url), ['/api/video/ideas/status?environmentId=env']); assert.equal(f.find('[data-cvi-panel]').hidden, false);
  assert.ok(f.find('[data-cvai-context]').textContent.includes(f.context.sourceName)); assert.ok(f.calls.every(call => call.method === 'GET')); assert.deepEqual(f.applications, []);
});

test('H3 assistant shows both image names and forwards ending-frame provenance to the single planner',async t=>{
  const f=fixture(t);Object.assign(f.context,{recipeId:'minimax-h3',lastSourceId:'ending-image',lastSourceName:'Final portrait.png',lastSourceReady:true});f.assistant.sync();await f.open();
  assert.equal(f.find('[data-cvai-context]').textContent.startsWith('Starting portrait.png → Final portrait.png'),true);
  f.button('generate').click();await until(()=>!f.assistant.busy());const body=f.calls.find(call=>call.url.endsWith('/ideas/runs')).body;
  assert.equal(body.lastSourceId,'ending-image');assert.equal(body.sourceId,'source');
  f.context.lastSourceId='another-ending';f.assistant.sync();assert.equal(f.find('[data-cvi-results]').hidden,true);assert.deepEqual(f.applications,[]);
});

test('Ref2VA assistant labels ordered references and sends the reference context without calling it a text video',async t=>{
  const f=fixture(t);Object.assign(f.context,{recipeId:'minimax-h3-ref2va',mode:'reference',sourceId:'',sourceReady:false,
    referenceSourceIds:['character-ref','scene-ref'],referenceNames:['Character.png','Scene.png'],referenceReady:true});
  f.assistant.sync();assert.equal(f.calls.length,0);
  const label=f.find('[data-cvai-context]');assert.ok(label.textContent.startsWith('References · 2 images'));assert.ok(!label.textContent.includes('Text to video'));
  assert.match(label.title,/<Picture 1> Character.png/);assert.match(label.title,/<Picture 2> Scene.png/);
  await f.open();assert.equal(f.button('generate').disabled,false);f.button('generate').click();await until(()=>!f.assistant.busy());
  const body=f.calls.find(call=>call.url.endsWith('/ideas/runs')).body;assert.equal(body.mode,'reference');assert.deepEqual(body.referenceSourceIds,['character-ref','scene-ref']);
  assert.equal(body.includeAudio,true);assert.equal(f.calls.filter(call=>call.url.endsWith('/ideas/runs')).length,1);
});

test('remounting on a new scene stays closed and does not eagerly query either assistant', async t => {
  const f = fixture(t); await f.open(); const reads = f.calls.length;
  f.context.environmentId = 'second-env'; f.context.sceneId = 'second-scene'; f.context.sourceId = 'second-source'; f.assistant.mount(f.root); await pause(20);
  assert.equal(f.find('[data-cvai-panel]').open, false); assert.equal(f.find('[data-cvi-panel]').hidden, true); assert.equal(f.calls.length, reads);
  await f.open(); await until(() => f.calls.length === reads + 1); assert.equal(f.calls.at(-1).url, '/api/video/ideas/status?environmentId=second-env'); assert.deepEqual(f.applications, []);
});

test('the single surface preserves authored input, details and prompt undo when collapsed and reopened', async t => {
  const f = fixture(t), originalPrompt = f.context.prompt; await f.open(); const idea = f.input('[data-cvi-idea]', 'A portrait turns toward the window.');
  f.button('generate').click(); await until(() => !f.assistant.busy() && f.find('[data-cvi-action=apply]'));
  const details = f.find('[data-cvi-plan-details]'); details.open = true; const panel = f.find('[data-cvai-panel]'); panel.open = false; panel.dispatchEvent(new f.dom.window.Event('toggle'));
  await f.open(); assert.equal(f.find('[data-cvi-idea]'), idea); assert.equal(idea.value, 'A portrait turns toward the window.'); assert.equal(f.find('[data-cvi-plan-details]'), details); assert.equal(details.open, true);
  assert.equal(f.context.prompt, originalPrompt); f.find('[data-cvi-action=apply]').click(); assert.equal(f.context.prompt, plans()[0].prompt); assert.equal(f.find('[data-cvi-revision]').hidden, false); f.button('undo').click(); assert.equal(f.context.prompt, originalPrompt);
  idea.focus(); idea.setSelectionRange(2, 8); f.assistant.sync(); assert.equal(document.activeElement, idea); assert.equal(idea.selectionStart, 2); assert.equal(idea.selectionEnd, 8);
  assert.equal(f.calls.filter(call => call.url.split('?')[0].endsWith('/status')).length, 1); assert.ok(f.calls.every(call => !call.url.includes('/prompt-assist/')));
});

test('a hidden planning job continues polling and blocks another request until completion', async t => {
  let release, reads = 0; const f = fixture(t, { fetchOverride: async (call, { json, jobs }) => call.url.includes('/video/ideas/runs/') ? await new Promise(resolve => { reads++; release = () => resolve(json({ run: jobs.get(call.url.split('/').at(-1)) })); }) : undefined });
  await f.open(); f.button('generate').click(); await until(() => release); assert.equal(f.assistant.busyMode(), 'ideas'); assert.equal(f.button('generate').disabled, true);
  const panel = f.find('[data-cvai-panel]'); panel.open = false; panel.dispatchEvent(new f.dom.window.Event('toggle')); assert.equal(f.find('[data-cvi-panel]').hidden, true); assert.equal(f.assistant.busy(), true); release(); await until(() => !f.assistant.busy());
  await f.open(); assert.equal(f.button('generate').disabled, false); assert.equal(f.find('[data-cvi-results]').hidden, false); assert.equal(reads, 1); assert.deepEqual(f.applications, []);
});

test('the unified planner forwards current source duration and audio, excludes stale image prompt and reviews later changes', async t => {
  const f = fixture(t); await f.open(); f.button('generate').click(); await until(() => !f.assistant.busy() && f.find('[data-cvi-action=apply]'));
  const request = f.calls.find(call => call.url === '/api/video/ideas/runs').body; assert.equal(request.sourceId, f.context.sourceId); assert.equal(request.duration, f.context.durationSeconds); assert.equal(request.includeAudio, true); assert.equal(request.prompt, '');
  f.context.includeAudio = false; f.assistant.sync(); assert.equal(f.find('[data-cvi-action=apply]').disabled, true); assert.equal(f.find('[data-cvi-confirm-label]').hidden, false);
  f.context.includeAudio = true; f.context.durationSeconds = 5; f.assistant.sync(); assert.equal(f.find('[data-cvi-action=apply]').disabled, true); assert.deepEqual(f.applications, []);
});

test('loading or pending-source handoff disables requesting and applying a plan', async t => {
  const f = fixture(t); await f.open(); f.button('generate').click(); await until(() => !f.assistant.busy());
  f.context.disabled = true; f.assistant.sync(); assert.equal(f.button('generate').disabled, true); assert.equal(f.button('apply').disabled, true); f.button('apply').click(); assert.deepEqual(f.applications, []);
  f.context.disabled = false; f.assistant.sync(); assert.equal(f.button('generate').disabled, false); assert.equal(f.button('apply').disabled, false);
});

test('previously started native motion job resumes in a recovery section without restoring its idle duplicate mode', async t => {
  let release; const f = fixture(t, { legacyRun: true, fetchOverride: async (call, { json, jobs }) => call.url.includes('/prompt-assist/jobs/') ? await new Promise(resolve => { release = () => resolve(json(jobs.get('legacy-motion'))); }) : undefined });
  await until(() => release); assert.equal(f.assistant.busyMode(), 'recovery'); assert.ok(f.find('[data-cvai-recovery-title]').textContent.includes('Previously started')); assert.equal(f.find('[data-cvai-mode]'), null);
  await f.open(); assert.equal(f.button('generate').disabled, true); assert.equal(f.find('[data-cvi-model]').disabled, true); const posts = f.calls.filter(call => call.method === 'POST').length;
  f.find('[data-cvp-action=generate]').disabled = false; f.find('[data-cvp-action=generate]').click(); assert.equal(f.calls.filter(call => call.method === 'POST').length, posts);
  release(); await until(() => !f.assistant.busy()); assert.equal(f.find('[data-cvp-result]').hidden, false); assert.equal(f.context.prompt, 'My original scene prompt');
  f.find('[data-cvp-action=apply]').click(); assert.equal(f.context.prompt, suggestion); f.find('[data-cvp-action=undo]').click(); assert.equal(f.context.prompt, 'My original scene prompt');
  assert.equal(f.button('generate').disabled, false);
});

test('the unified assistant exposes the actual local planner model and keeps the selected writer with its results', async t => {
  const f = fixture(t); f.context.mode = 'text'; f.context.sourceId = ''; f.assistant.sync(); await f.open();
  const select = f.find('[data-cvi-model]'); assert.equal(select.value, 'qwen3-8b'); assert.equal(select.selectedOptions[0].textContent, 'Qwen3 8B');
  select.value = 'gemma4-e4b'; select.dispatchEvent(new f.dom.window.Event('change', { bubbles: true })); f.button('generate').click(); await until(() => !f.assistant.busy());
  assert.equal(f.calls.find(call => call.url.endsWith('/ideas/runs')).body.modelId, 'gemma4-e4b'); assert.equal(f.find('[data-cvi-result-model]').textContent, 'Created with Gemma 4 E4B');
  select.value = 'qwen3-8b'; select.dispatchEvent(new f.dom.window.Event('change', { bubbles: true })); assert.equal(f.find('[data-cvi-result-model]').textContent, 'Created with Gemma 4 E4B');
  const panel = f.find('[data-cvai-panel]'); panel.open = false; panel.dispatchEvent(new f.dom.window.Event('toggle')); await f.open();
  assert.equal(f.find('[data-cvi-model]'), select); assert.equal(select.value, 'qwen3-8b'); assert.equal(f.find('[data-cvi-result-model]').textContent, 'Created with Gemma 4 E4B');
  assert.ok(f.calls.every(call => !call.url.includes('/prompt-assist/') && !call.url.includes('/preferences'))); assert.deepEqual(f.applications, []);
});
