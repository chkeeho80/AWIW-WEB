import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createVideoIdeasAssistant, restoreVideoIdeas } from '../src/video-ideas.js';
import { getLocale, setLocale } from '../src/i18n.js';

const isStatus = url => url.split('?')[0].endsWith('/status');
const storageKey = 'awiw.composer.video.ideas.v1';
const localModels = () => [{ id: 'qwen3-8b', name: 'Qwen3 8B', installed: true, vision: null }, { id: 'gemma4-e4b', name: 'Gemma 4 E4B', installed: true, vision: { installed: true } }];
const identity = value => JSON.stringify([value.environmentId, value.projectId, value.sceneId, value.recipeId, value.mode, value.sourceId || '', Boolean(value.continuation),...(value.lastSourceId?[value.lastSourceId]:[])]);
const plans = () => ['action', 'camera', 'atmosphere'].map((approachId, index) => ({ id: `plan-${index}`, approachId, title: ['A small discovery', 'Reveal the world', 'Light changes'][index], summary: `Direction ${index}`, motion: `Subject motion ${index}`, camera: `Camera movement ${index}`, beats: ['start', 'middle', 'end'].map(phase => ({ phase, description: `${phase} flow ${index}` })), prompt: ['The subject discovers a small object and smiles.', 'The camera pulls back to reveal the surrounding landscape.', 'Light slowly changes as a soft breeze moves through the scene.'][index] }));
async function until(check) { for (let index = 0; index < 200; index++) { if (check()) return; await pause(5); } assert.fail('Video ideas UI did not settle'); }
async function fixture(t, { saved, status = {}, fetchOverride, runStatus = 'complete', storageOverride, embedded = false } = {}) {
  const dom = new JSDOM('<main><textarea data-cv-field="prompt"></textarea><div data-cv-video-ideas></div></main>', { url: 'http://localhost' }), original = {};
  for (const key of ['document', 'AbortController']) { original[key] = Object.getOwnPropertyDescriptor(globalThis, key); Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] }); }
  const root = dom.window.document.querySelector('main'), context = { environmentId: 'env', projectId: 'project', sceneId: 'scene', recipeId: 'ltx23', mode: 'image', sourceId: 'source', sourceReady: true, prompt: 'My scene prompt', duration: 5, language: 'English', disabled: false, continuation: false };
  root.querySelector('[data-cv-field=prompt]').value = context.prompt;
  const calls = [], applications = [], busyChanges = [], jobs = new Map(), store = new Map(saved ? [[storageKey, JSON.stringify(saved)]] : []);
  let next = 0, setupOpened = 0;
  const json = (value, code = 200) => new Response(JSON.stringify(value), { status: code });
  const fetcher = async (url, options = {}) => {
    const call = { url, body: options.body ? JSON.parse(options.body) : undefined, headers: options.headers }; calls.push(call);
    const override = await fetchOverride?.(call, { json, jobs, context }); if (override) return override;
    if (isStatus(url)) return json({ runtime: { ready: true, models: localModels() }, textModelId: 'qwen3-8b', imageModelId: 'gemma4-e4b', textReady: true, imageReady: true, activeRun: null, runs: [], ...status });
    if (url.endsWith('/runs') || url.endsWith('/revisions')) { const revising = url.endsWith('/revisions'), run = { id: 'ideas-' + (++next), kind: revising ? 'revision' : 'ideas', status: 'running', input: { ...call.body, operation: revising ? 'revision' : 'ideas' }, completedStages: 0, totalStages: revising ? 1 : 3 }; const revised = { ...plans()[0], id: 'revision-' + next, title: 'A slower action', prompt: 'The subject moves slowly while the camera remains still.' }; jobs.set(run.id, { ...run, status: runStatus, candidates: revising ? [revised] : plans() }); return json({ run }, 202); }
    const id = url.split('/').at(url.endsWith('/cancel') ? -2 : -1);
    if (url.endsWith('/cancel')) { const run = { ...jobs.get(id), status: 'canceled', id }; jobs.set(id, run); return json({ run }); }
    if (url.includes('/runs/')) return json({ run: jobs.get(id) });
    throw new Error('Unexpected request ' + url);
  };
  const assistant = createVideoIdeasAssistant({ embedded, fetcher, storage: storageOverride === undefined ? { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) } : storageOverride, getContext: () => context, applyPrompt: text => { applications.push(text); context.prompt = text; root.querySelector('[data-cv-field=prompt]').value = text; assistant.sync(); return true; }, onBusyChange: () => busyChanges.push(assistant.busy()), openSetup: () => setupOpened++, pollMs: 10 });
  assistant.mount(root);
  t.after(() => { assistant.unmount(); dom.window.close(); for (const key of Object.keys(original)) { if (original[key]) Object.defineProperty(globalThis, key, original[key]); else delete globalThis[key]; } });
  const button = name => root.querySelector(`[data-cvi-action="${name}"]`), click = name => button(name).click();
  const idea = value => { const element = root.querySelector('[data-cvi-idea]'); element.value = value; element.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };
  const confirm = () => { const element = root.querySelector('[data-cvi-confirm]'); element.checked = true; element.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  const open = async () => { const panel = root.querySelector('[data-cvi-panel]'); if (embedded) assistant.setVisible(true); else { panel.open = true; panel.dispatchEvent(new dom.window.Event('toggle')); } await until(() => calls.some(call => isStatus(call.url)) && !button('refresh').disabled); };
  return { assistant, root, dom, context, calls, applications, busyChanges, jobs, store, button, click, idea, confirm, open, setupOpened: () => setupOpened };
}

const singleResult = 'The subject takes a step toward the window and opens its curtain as the camera gently follows.';
test('an empty reference scene asks for reference images without blaming its existing project context', async t => {
  const f = await fixture(t), locale = getLocale(); t.after(() => setLocale(locale));
  Object.assign(f.context, { recipeId: 'minimax-h3-ref2va', mode: 'reference', sourceId: '', referenceSourceIds: [], referenceReady: false });
  f.assistant.sync(); f.assistant.setVisible(true);
  const readiness = () => f.root.querySelector('[data-cvi-readiness]').textContent;
  setLocale('en'); f.assistant.sync(); assert.match(readiness(), /^Add at least one reference image/); assert.doesNotMatch(readiness(), /Choose an environment/);
  assert.equal(f.button('write').disabled, true); assert.equal(f.button('generate').disabled, true); assert.deepEqual(f.calls, []);
  setLocale('ko'); f.assistant.sync(); assert.match(readiness(), /참조 이미지를 먼저 추가/);
  assert.deepEqual(f.applications, []);
});
function singleResponse(call, { json, jobs }, status = 'complete') {
  if (!call.url.endsWith('/prompts')) return;
  const run = { id: 'single-prompt', kind: 'prompt', status: 'running', input: { ...call.body, operation: 'prompt' }, totalStages: 1, completedStages: 0 };
  jobs.set(run.id, { ...run, status, prompt: singleResult }); return json({ run }, 202);
}

test('single-prompt path accepts empty text input, previews before apply, and keeps legacy plans', async t => {
  const f = await fixture(t, { fetchOverride: singleResponse });
  Object.assign(f.context, { mode: 'text', sourceId: '', prompt: '' }); f.assistant.sync(); await f.open();
  assert.equal(f.button('write').disabled, false); assert.equal(f.button('generate').disabled, true);
  f.click('write'); await until(() => !f.assistant.busy() && !f.root.querySelector('[data-cvi-single]').hidden);
  assert.equal(f.calls.filter(call => call.url.endsWith('/prompts')).length, 1); assert.equal(f.context.prompt, ''); assert.deepEqual(f.applications, []);
  assert.equal(f.root.querySelector('[data-cvi-single-prompt]').textContent, singleResult);
  f.click('apply-prompt'); assert.equal(f.context.prompt, singleResult); f.click('undo'); assert.equal(f.context.prompt, '');
  f.idea('Keep a small action'); f.click('generate'); await until(() => !f.assistant.busy() && f.root.querySelectorAll('[data-cvi-card]').length === 3);
  assert.equal(f.root.querySelector('[data-cvi-single]').hidden, false);
  const saved = restoreVideoIdeas(JSON.parse(f.store.get(storageKey))), row = saved.records[identity(f.context)];
  assert.equal(row.single.prompt, singleResult); assert.equal(row.candidates.length, 3);
  f.assistant.mount(f.root); await f.open(); assert.equal(f.root.querySelector('[data-cvi-single-prompt]').textContent, singleResult); assert.equal(f.root.querySelectorAll('[data-cvi-card]').length, 3);
});

test('single prompt always refines the authored draft and requires confirmation after concurrent manual edits', async t => {
  let release;
  const f = await fixture(t, { fetchOverride: (call, state) => {
    if (call.url.endsWith('/prompts')) return singleResponse(call, state);
    if (call.url.endsWith('/runs/single-prompt')) return new Promise(resolve => { release = () => resolve(state.json({ run: state.jobs.get('single-prompt') })); });
  } });
  Object.assign(f.context, { recipeId: 'minimax-h3', lastSourceId: 'ending', lastSourceReady: true, includeAudio: true }); f.assistant.sync(); await f.open();
  assert.equal(f.root.querySelector('[data-cvi-guidance]').checked, false); f.click('write'); await until(() => release);
  const sent = f.calls.find(call => call.url.endsWith('/prompts')).body;
  assert.equal(sent.prompt, 'My scene prompt'); assert.equal(sent.lastSourceId, 'ending'); assert.equal(sent.includeAudio, true);
  f.context.prompt = 'My new manual direction'; f.assistant.sync(); release(); await until(() => !f.assistant.busy());
  assert.equal(f.button('apply-prompt').disabled, true); assert.equal(f.context.prompt, 'My new manual direction'); assert.deepEqual(f.applications, []);
  f.confirm(); assert.equal(f.button('apply-prompt').disabled, false); f.click('apply-prompt'); assert.equal(f.context.prompt, singleResult);
  f.click('undo'); assert.equal(f.context.prompt, 'My new manual direction');
});

test('single prompt forwards ordered references and cancellation leaves the manual draft and prior results alone', async t => {
  const f = await fixture(t, { fetchOverride: (call, state) => singleResponse(call, state, 'running') });
  Object.assign(f.context, { recipeId: 'minimax-h3-ref2va', mode: 'reference', sourceId: '', referenceSourceIds: ['ref-B', 'ref-A'], referenceReady: true });
  f.assistant.sync(); await f.open(); f.click('write'); await until(() => f.jobs.has('single-prompt') && !f.button('cancel').hidden);
  const sent = f.calls.find(call => call.url.endsWith('/prompts')).body;
  assert.deepEqual(sent.referenceSourceIds, ['ref-B', 'ref-A']); assert.equal(sent.prompt, 'My scene prompt'); assert.equal(f.button('generate').disabled, true);
  f.click('cancel'); await until(() => !f.assistant.busy());
  assert.equal(f.context.prompt, 'My scene prompt'); assert.equal(f.root.querySelector('[data-cvi-single]').hidden, true); assert.deepEqual(f.applications, []);
});

test('closed panel does no requests and explicit opening only checks metadata', async t => {
  const f = await fixture(t); assert.equal(f.calls.length, 0); assert.equal(f.root.querySelector('[data-cvi-panel]').open, false); await f.open();
  assert.deepEqual(f.calls.map(call => call.url), ['/api/video/ideas/status?environmentId=env']); assert.equal(f.button('generate').disabled, false); assert.equal(f.applications.length, 0);
});

test('ordered Ref2VA references reach ideas and revisions and keep separate cached drafts when reordered',async t=>{
  const f=await fixture(t);Object.assign(f.context,{recipeId:'minimax-h3-ref2va',mode:'reference',sourceId:'',referenceSourceIds:['ref-A','ref-B'],referenceReady:true});
  f.assistant.sync();await f.open();assert.equal(f.button('generate').disabled,false);
  assert.equal(f.root.querySelector('[data-cvi-guidance-label]').hidden,false);
  assert.match(f.root.querySelector('[data-cvi-reference-note]').textContent,/up to 6/);
  f.click('generate');await until(()=>!f.assistant.busy()&&f.root.querySelector('[data-cvi-action=apply]'));
  const body=f.calls.find(call=>call.url.endsWith('/runs')).body;
  assert.equal(body.mode,'reference');assert.deepEqual(body.referenceSourceIds,['ref-A','ref-B']);assert.equal(body.sourceId,'');assert.equal(body.prompt,'');
  assert.equal(body.referenceReady,undefined);assert.equal(body.referenceCount,undefined);
  selectPlan(f,'plan-0');revisionInput(f,'Keep these identities and move toward the window.');f.click('revise');await until(()=>!f.assistant.busy());
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/revisions')).body.referenceSourceIds,['ref-A','ref-B']);
  f.context.referenceSourceIds=['ref-B','ref-A'];f.assistant.sync();await until(()=>!f.button('refresh').disabled);
  assert.equal(f.root.querySelector('[data-cvi-results]').hidden,true);assert.equal(f.root.querySelector('[data-cvi-revision]').hidden,true);
  f.context.referenceSourceIds=['ref-A','ref-B'];f.assistant.sync();assert.equal(f.root.querySelector('[data-cvi-results]').hidden,false);
  const key=JSON.stringify(['env','project','scene','minimax-h3-ref2va','reference','',false,['ref-A','ref-B']]);
  const restored=restoreVideoIdeas(JSON.parse(f.store.get(storageKey)));assert.equal(restored.records[key].candidates.length,3);
  f.context.referenceReady=false;f.assistant.sync();assert.equal(f.button('generate').disabled,true);assert.match(f.root.querySelector('[data-cvi-readiness]').textContent,/reference images/);
});

test('the reference AI analysis limit does not reduce the video reference list or fall back to a text model',async t=>{
  const native={id:'comfy-te-ref',name:'Native reference encoder',provider:'comfy',environmentId:'env',installed:true,available:true,compatibility:'unverified',supportsEndingFrame:true};
  const f=await fixture(t,{status:{runtime:{ready:true,models:[...localModels(),native]}}});
  const references=Array.from({length:7},(_,i)=>'ref-'+i);
  Object.assign(f.context,{recipeId:'minimax-h3-ref2va',mode:'reference',sourceId:'',referenceSourceIds:references,referenceReady:true});
  f.assistant.sync();await f.open();assert.equal(f.button('generate').disabled,true);
  assert.match(f.root.querySelector('[data-cvi-readiness]').textContent,/up to 6/);assert.deepEqual(f.context.referenceSourceIds,references);
  assert.equal(f.calls.some(call=>call.url.endsWith('/runs')),false);chooseModel(f,native.id);
  assert.equal(f.button('generate').disabled,false);assert.match(f.root.querySelector('[data-cvi-reference-note]').textContent,/<Picture n>/);
  f.click('generate');await until(()=>!f.assistant.busy());
  const body=f.calls.find(call=>call.url.endsWith('/runs')).body;assert.equal(body.modelId,native.id);assert.deepEqual(body.referenceSourceIds,references);
});

test('ending frame identity forwards to plans and revision while changes hide previous candidates and undo',async t=>{
  const f=await fixture(t);Object.assign(f.context,{recipeId:'minimax-h3',lastSourceId:'ending-A',lastSourceReady:true});f.assistant.sync();await f.open();f.click('generate');await until(()=>!f.assistant.busy()&&f.root.querySelector('[data-cvi-action=apply]'));
  const request=f.calls.find(call=>call.url.endsWith('/runs')).body;assert.equal(request.lastSourceId,'ending-A');assert.equal(request.sourceId,'source');
  f.click('apply');selectPlan(f,'plan-0');revisionInput(f,'Keep this ending but slow the movement.');f.click('revise');await until(()=>!f.assistant.busy());
  assert.equal(f.calls.find(call=>call.url.endsWith('/revisions')).body.lastSourceId,'ending-A');
  const before=f.context.prompt;f.context.lastSourceId='ending-B';f.assistant.sync();await until(()=>!f.button('refresh').disabled);
  assert.equal(f.root.querySelector('[data-cvi-results]').hidden,true);assert.equal(f.button('undo').hidden,true);assert.equal(f.root.querySelector('[data-cvi-revision]').hidden,true);assert.equal(f.context.prompt,before);
  f.context.lastSourceId='ending-A';f.assistant.sync();assert.equal(f.root.querySelector('[data-cvi-results]').hidden,false);assert.equal(f.root.querySelector('[data-cvi-revision]').hidden,false);
  const records=restoreVideoIdeas(JSON.parse(f.store.get(storageKey))).records;assert.ok(records[identity(f.context)]);assert.ok(records[identity({...f.context,lastSourceId:'ending-B'})]);
});

test('an unloaded optional ending frame blocks planning and a returned different ending is rejected',async t=>{
  const f=await fixture(t,{fetchOverride:(call,{json,jobs})=>call.url.includes('/runs/')?json({run:{...jobs.get('ideas-1'),input:{...jobs.get('ideas-1').input,lastSourceId:'other-ending'}}}):undefined});
  Object.assign(f.context,{recipeId:'minimax-h3',lastSourceId:'ending-A',lastSourceReady:false});f.assistant.sync();await f.open();
  assert.equal(f.button('generate').disabled,true);assert.ok(f.root.querySelector('[data-cvi-readiness]').textContent.includes('ending frame'));
  f.context.lastSourceReady=true;f.assistant.sync();f.click('generate');await until(()=>!f.assistant.busy());
  assert.equal(f.root.querySelector('[data-cvi-results]').hidden,true);assert.equal(f.root.querySelector('[data-cvi-error]').hidden,false);assert.deepEqual(f.applications,[]);
});

test('exhausted distinct-plan retries identify the AI failure, preserve the draft and allow another request', async t => {
  let reads = 0, release;
  const f = await fixture(t, { fetchOverride: async (call, { json, jobs }) => {
    if (!call.url.endsWith('/runs/ideas-1')) return;
    if (++reads === 1) return json({ run: { ...jobs.get('ideas-1'), status: 'running', phase: 'repairing', completedStages: 3 } });
    return await new Promise(resolve => { release = () => resolve(json({ run: { ...jobs.get('ideas-1'), status: 'failed', errorCode: 'video-ideas-diversity-exhausted', error: 'Internal diversity validation diagnostic' } })); });
  } });
  await f.open(); f.idea('Keep this idea'); const manual = f.root.querySelector('[data-cv-field=prompt]'); manual.focus(); manual.setSelectionRange(1, 4); f.click('generate'); await until(() => release);
  assert.ok(f.root.querySelector('[data-cvi-progress]').textContent.includes('revising its plans automatically')); assert.equal(f.button('generate').disabled, true);
  release(); await until(() => !f.assistant.busy());
  const failure = f.root.querySelector('[data-cvi-error]').textContent;
  assert.ok(failure.startsWith('AI could not create three distinct plans')); assert.ok(failure.includes('automatic retries')); assert.ok(failure.includes('your scene prompt is unchanged')); assert.ok(failure.includes('Try again')); assert.ok(!failure.includes('Internal diversity'));
  assert.equal(f.context.prompt, 'My scene prompt'); assert.equal(manual.value, 'My scene prompt'); assert.equal(document.activeElement, manual); assert.equal(manual.selectionStart, 1); assert.equal(manual.selectionEnd, 4); assert.equal(f.root.querySelector('[data-cvi-idea]').value, 'Keep this idea'); assert.deepEqual(f.applications, []); assert.equal(f.button('generate').disabled, false);
  const saved = JSON.parse(f.store.get(storageKey)); assert.equal(restoreVideoIdeas(saved).records[identity(f.context)].errorCode, 'video-ideas-diversity-exhausted');
  const locale = getLocale(); t.after(() => setLocale(locale)); setLocale('ko'); f.assistant.sync();
  assert.ok(f.root.querySelector('[data-cvi-error]').textContent.startsWith('AI가 다시 시도했지만')); assert.ok(f.root.querySelector('[data-cvi-error]').textContent.includes('장면 프롬프트는 그대로예요'));
  setLocale(locale); f.assistant.sync(); f.click('generate'); assert.equal(f.root.querySelector('[data-cvi-error]').hidden, true); await until(() => !f.assistant.busy());
  assert.equal(f.calls.filter(call => call.url.endsWith('/runs')).length, 2); assert.equal(f.root.querySelector('[data-cvi-error]').hidden, true); assert.equal(f.root.querySelectorAll('[data-cvi-action=apply]').length, 3); assert.equal(f.context.prompt, 'My scene prompt'); assert.equal(f.root.querySelector('[data-cvi-idea]').value, 'Keep this idea');
});

test('a legacy cached duplicate-concept diagnostic is localized immediately and after a status refresh', async t => {
  const initial = { environmentId: 'env', projectId: 'project', sceneId: 'scene', recipeId: 'ltx23', mode: 'image', sourceId: 'source' }, key = identity(initial);
  const legacy = 'The local AI repeated a motion or camera concept. Three materially different video concepts are required.';
  const f = await fixture(t, { saved: { records: { [key]: { idea: 'Cached original idea', runId: 'cached-run', status: 'failed', error: legacy } } } });
  assert.ok(f.root.querySelector('[data-cvi-error]').textContent.startsWith('AI could not create three distinct plans')); assert.ok(!f.root.querySelector('[data-cvi-error]').textContent.includes('are required'));
  await f.open(); f.click('refresh'); await until(() => !f.button('refresh').disabled);
  assert.ok(f.root.querySelector('[data-cvi-error]').textContent.includes('Try again')); assert.equal(f.root.querySelector('[data-cvi-idea]').value, 'Cached original idea'); assert.equal(f.button('generate').disabled, false); assert.equal(f.context.prompt, 'My scene prompt'); assert.deepEqual(f.applications, []);
});

test('a legacy duplicate-concept failure recovered from server history shows the same retry guidance', async t => {
  const input = { environmentId: 'env', projectId: 'project', sceneId: 'scene', recipeId: 'ltx23', mode: 'image', sourceId: 'source', prompt: 'My scene prompt', idea: '', duration: 5 };
  const job = { id: 'legacy-server-run', status: 'failed', input, error: 'The local AI repeated a motion or camera concept. Three materially different video concepts are required.' };
  const f = await fixture(t, { status: { runs: [job] }, fetchOverride: (call, { json }) => call.url.endsWith('/runs/legacy-server-run') ? json({ run: job }) : undefined }); await f.open();
  assert.ok(f.root.querySelector('[data-cvi-error]').textContent.includes('AI could not create three distinct plans')); assert.ok(f.root.querySelector('[data-cvi-error]').textContent.includes('Try again')); assert.equal(f.button('generate').disabled, false); assert.equal(f.context.prompt, 'My scene prompt'); assert.deepEqual(f.applications, []);
});

test('exhausted structured-output repairs explain the AI failure without showing internal output instructions', async t => {
  const f = await fixture(t, { fetchOverride: (call, { json, jobs }) => call.url.includes('/runs/') ? json({ run: { ...jobs.get('ideas-1'), status: 'failed', errorCode: 'video-ideas-output-exhausted', error: 'Write Korean for all display fields and return three complete plans.' } }) : undefined });
  await f.open(); f.idea('Keep my draft'); f.click('generate'); await until(() => !f.assistant.busy());
  assert.equal(f.root.querySelector('[data-cvi-error]').textContent, 'The AI did not return three complete video plans. Try again.'); assert.equal(f.button('generate').disabled, false); assert.equal(f.context.prompt, 'My scene prompt'); assert.equal(f.root.querySelector('[data-cv-field=prompt]').value, 'My scene prompt'); assert.equal(f.root.querySelector('[data-cvi-idea]').value, 'Keep my draft'); assert.deepEqual(f.applications, []);
  assert.equal(restoreVideoIdeas(JSON.parse(f.store.get(storageKey))).records[identity(f.context)].errorCode, 'video-ideas-output-exhausted');
});

for (const [kind, code, message] of [['setup', 'local-ai-not-ready', 'Select a writing model in AI setup.'], ['connection', 'ECONNREFUSED', 'Could not connect to the local writing service.']]) {
  test(`planning ${kind} errors retain their specific diagnostic instead of distinct-plan failure copy`, async t => {
    const f = await fixture(t, { fetchOverride: (call, { json }) => call.url.endsWith('/runs') ? json({ error: { code, message } }, 503) : undefined }); await f.open(); f.idea('Preserve my idea'); f.click('generate'); await until(() => !f.assistant.busy());
    assert.equal(f.root.querySelector('[data-cvi-error]').textContent, message); assert.equal(f.context.prompt, 'My scene prompt'); assert.equal(f.root.querySelector('[data-cvi-idea]').value, 'Preserve my idea'); assert.deepEqual(f.applications, []); assert.equal(restoreVideoIdeas(JSON.parse(f.store.get(storageKey))).records[identity(f.context)].errorCode, code);
  });
}

test('embedded visibility preserves the draft and result surface without repeating status checks', async t => {
  const f = await fixture(t, { embedded: true }), panel = f.root.querySelector('[data-cvi-panel]');
  assert.equal(panel.tagName, 'DIV'); assert.equal(panel.querySelector(':scope > summary'), null); assert.equal(panel.hidden, true); assert.equal(f.calls.length, 0);
  f.click('refresh'); assert.equal(f.calls.length, 0);
  await f.open(); f.idea('Keep this planning draft'); const idea = f.root.querySelector('[data-cvi-idea]'); f.click('generate'); await until(() => !f.assistant.busy());
  const details = f.root.querySelector('[data-cvi-plan-details]'); details.open = true;
  assert.equal(f.root.querySelector('[data-cvi-duration]').hidden, true);
  f.assistant.setVisible(false); assert.equal(panel.hidden, true);
  f.button('apply').disabled = false; f.click('apply'); f.click('refresh'); f.click('setup'); f.idea('A stale inactive edit');
  assert.equal(f.applications.length, 0); assert.equal(f.setupOpened(), 0);
  f.assistant.setVisible(true); f.assistant.setVisible(false); f.assistant.setVisible(true);
  assert.equal(f.root.querySelector('[data-cvi-panel]'), panel); assert.equal(f.root.querySelector('[data-cvi-idea]'), idea); assert.equal(idea.value, 'Keep this planning draft');
  assert.equal(f.root.querySelector('[data-cvi-plan-details]'), details); assert.equal(details.open, true);
  assert.equal(f.calls.filter(call => isStatus(call.url)).length, 1); assert.equal(f.calls.filter(call => call.url.endsWith('/runs')).length, 1);
});

test('an embedded pending run completes while hidden and stays with its original scene', async t => {
  let release; const f = await fixture(t, { embedded: true, fetchOverride: async (call, { json, jobs }) => call.url.includes('/runs/') ? await new Promise(resolve => { release = () => resolve(json({ run: { ...jobs.get('ideas-1'), status: 'complete', candidates: plans() } })); }) : undefined });
  await f.open(); f.idea('Original hidden draft'); f.click('generate'); await until(() => release);
  f.assistant.setVisible(false); f.context.sceneId = 'next-scene'; f.assistant.sync(); release(); await until(() => !f.assistant.busy());
  assert.equal(f.root.querySelector('[data-cvi-panel]').hidden, true); assert.equal(f.root.querySelector('[data-cvi-results]').hidden, true); assert.equal(f.calls.filter(call => isStatus(call.url)).length, 1); assert.equal(f.applications.length, 0);
  f.context.sceneId = 'scene'; f.assistant.sync(); f.assistant.setVisible(true);
  assert.equal(f.root.querySelector('[data-cvi-idea]').value, 'Original hidden draft'); assert.equal(f.root.querySelectorAll('[data-cvi-action=apply]').length, 3); assert.equal(f.calls.filter(call => isStatus(call.url)).length, 1);
});

test('an embedded inactive surface still accepts explicit cancellation of its active run', async t => {
  const f = await fixture(t, { embedded: true, runStatus: 'running' }); await f.open(); f.click('generate'); await until(() => f.calls.some(call => call.url.includes('/runs/')));
  f.assistant.setVisible(false); f.click('cancel'); await until(() => !f.assistant.busy());
  assert.equal(f.calls.find(call => call.url.endsWith('/cancel')).url, '/api/video/ideas/runs/ideas-1/cancel'); assert.equal(f.applications.length, 0);
});

test('planning snapshots include audio and an audio change while pending needs fresh review', async t => {
  let release; const f = await fixture(t, { fetchOverride: async (call, { json, jobs }) => call.url.includes('/runs/') ? await new Promise(resolve => { release = () => resolve(json({ run: { ...jobs.get('ideas-1'), status: 'complete', candidates: plans() } })); }) : undefined });
  f.context.includeAudio = true; await f.open(); f.click('generate'); await until(() => release);
  assert.equal(f.calls.find(call => call.url.endsWith('/runs')).body.includeAudio, true); assert.equal(JSON.parse(f.store.get(storageKey)).run.snapshot.includeAudio, true);
  f.context.includeAudio = false; f.assistant.sync(); release(); await until(() => !f.assistant.busy());
  assert.equal(f.button('apply').disabled, true); assert.equal(f.root.querySelector('[data-cvi-confirm-label]').hidden, false); assert.ok(f.root.querySelector('[data-cvi-changed]').textContent.includes('audio'));
  f.confirm(); assert.equal(f.button('apply').disabled, false); f.context.duration = 8; f.assistant.sync(); assert.equal(f.button('apply').disabled, true);
  f.confirm(); f.click('apply'); assert.equal(f.context.prompt, plans()[0].prompt);
  const restored = restoreVideoIdeas(JSON.parse(f.store.get(storageKey))); assert.equal(restored.records[identity(f.context)].snapshot.includeAudio, true);
});

test('legacy planning snapshots normalize an omitted audio option to disabled', async t => {
  const initial = { environmentId: 'env', projectId: 'project', sceneId: 'scene', recipeId: 'ltx23', mode: 'image', sourceId: 'source' }, key = identity(initial);
  const f = await fixture(t, { saved: { records: { [key]: { idea: '', candidates: plans(), snapshot: { prompt: 'My scene prompt', idea: '', duration: 5 } } } } });
  assert.equal(restoreVideoIdeas(JSON.parse(f.store.get(storageKey))).records[key].snapshot.includeAudio, false); assert.equal(f.button('apply').disabled, false);
  f.context.includeAudio = false; f.assistant.sync(); assert.equal(f.button('apply').disabled, false);
  f.context.includeAudio = true; f.assistant.sync(); assert.equal(f.button('apply').disabled, true); assert.equal(f.root.querySelector('[data-cvi-confirm-label]').hidden, false);
});

test('queued POST and queued polling remain busy until the three plans complete', async t => {
  let reads = 0, release;
  const f = await fixture(t, { fetchOverride: async (call, { json, jobs }) => {
    if (call.url.endsWith('/runs')) { const run = { id: 'queued-run', input: call.body, status: 'queued', completedStages: 0 }; jobs.set(run.id, run); return json({ run }, 202); }
    if (!call.url.endsWith('/runs/queued-run')) return;
    if (++reads === 1) return json({ run: jobs.get('queued-run') });
    return await new Promise(resolve => { release = () => resolve(json({ run: { ...jobs.get('queued-run'), status: 'complete', candidates: plans() } })); });
  } });
  await f.open(); f.click('generate'); await until(() => release); assert.equal(f.assistant.busy(), true); assert.equal(f.button('generate').disabled, true); assert.equal(f.button('cancel').hidden, false); assert.ok(f.root.querySelector('[data-cvi-progress]').textContent.includes('queued')); assert.equal(f.root.querySelector('[data-cvi-error]').hidden, true);
  const saved = JSON.parse(f.store.get(storageKey)); assert.equal(saved.run.status, 'queued'); assert.equal(restoreVideoIdeas(saved).run.status, 'queued');
  release(); await until(() => !f.assistant.busy()); assert.equal(f.root.querySelectorAll('[data-cvi-action=apply]').length, 3); assert.equal(JSON.parse(f.store.get(storageKey)).run, null);
});

test('unavailable browser storage is explained and durations use at most two decimals', async t => {
  const f = await fixture(t, { storageOverride: null }); assert.equal(f.root.querySelector('[data-cvi-storage]').hidden, false); await f.open(); f.context.duration = 49 / 24; f.assistant.sync(); f.click('generate'); await until(() => !f.assistant.busy());
  assert.equal(f.root.querySelector('[data-cvi-duration]').textContent, 'Planning for the current duration · 2.04 s'); assert.equal(f.calls.find(call => call.url.endsWith('/runs')).body.duration, 49 / 24); assert.equal(f.applications.length, 0);
});

test('three distinct plans preserve manual input focus and require an explicit application', async t => {
  const f = await fixture(t); await f.open(); f.idea('고요한 발견'); const prompt = f.root.querySelector('[data-cv-field=prompt]'); prompt.focus(); prompt.setSelectionRange(1, 5); f.click('generate');
  await until(() => f.root.querySelectorAll('[data-cvi-action=apply]').length === 3);
  assert.equal(f.assistant.busy(), false); assert.ok(f.busyChanges.includes(true)); assert.equal(document.activeElement, prompt); assert.equal(prompt.selectionStart, 1); assert.equal(prompt.selectionEnd, 5); assert.equal(f.root.querySelector('[data-cv-field=prompt]'), prompt); assert.deepEqual(f.applications, []);
  assert.deepEqual(f.calls.find(call => call.url.endsWith('/runs')).body, { modelId: 'gemma4-e4b', environmentId: 'env', projectId: 'project', sceneId: 'scene', recipeId: 'ltx23', mode: 'image', sourceId: 'source', idea: '고요한 발견', prompt: '', duration: 5, includeAudio: false, language: 'English' });
  assert.ok(f.calls.every(call => call.headers['X-AWIW-Request'] === '1')); assert.equal(f.root.querySelectorAll('[data-cvi-candidates] article').length, 3); assert.ok(f.root.querySelector('[data-cvi-results]').textContent.includes('Start'));
  f.root.querySelector('[data-cvi-id=plan-1]').click(); assert.equal(f.context.prompt, plans()[1].prompt); assert.equal(f.context.duration, 5); assert.equal(f.context.sourceId, 'source'); assert.equal(f.context.recipeId, 'ltx23'); assert.equal(f.button('undo').hidden, false);
  f.click('undo'); assert.equal(f.context.prompt, 'My scene prompt'); assert.equal(f.button('undo').hidden, true); assert.equal(f.applications.length, 2);
});

test('each compact candidate keeps its title, summary, and apply action outside a closed details disclosure', async t => {
  const f = await fixture(t); await f.open(); f.click('generate'); await until(() => !f.assistant.busy());
  const cards = [...f.root.querySelectorAll('.cv-ideas-card[data-cvi-card]')]; assert.equal(cards.length, 3);
  assert.deepEqual(cards.map(card => card.querySelector('.cv-ideas-approach').textContent), ['Plan 1', 'Plan 2', 'Plan 3']);
  assert.deepEqual([...cards[0].querySelectorAll('.cv-ideas-beats strong')].map(label => label.textContent), ['Start', 'Action', 'End state']);
  for (const card of cards) {
    const details = card.querySelector('[data-cvi-plan-details]'); assert.equal(details.open, false); assert.equal(details.querySelector('summary').textContent, 'View plan details');
    assert.equal(card.querySelector('h4').closest('[data-cvi-plan-details]'), null); assert.equal(card.querySelector('[data-cvi-plan-summary]').closest('[data-cvi-plan-details]'), null); assert.equal(card.querySelector('[data-cvi-action=apply]').closest('[data-cvi-plan-details]'), null);
    assert.ok(details.querySelector('dl')); assert.ok(details.querySelector('.cv-ideas-beats')); assert.ok(details.querySelector('pre[lang=en]'));
  }
  const details = cards[0].querySelector('[data-cvi-plan-details]'); details.querySelector('summary').click(); assert.equal(details.open, true); assert.equal(f.applications.length, 0); f.assistant.sync(); assert.equal(cards[0].querySelector('[data-cvi-plan-details]'), details); assert.equal(details.open, true);
});

test('prompt, idea, and duration edits require fresh overwrite confirmation', async t => {
  let release; const f = await fixture(t, { fetchOverride: async (call, { json, jobs }) => call.url.includes('/runs/') ? await new Promise(resolve => { release = () => resolve(json({ run: { ...jobs.get('ideas-1'), status: 'complete', candidates: plans() } })); }) : undefined });
  await f.open(); f.click('generate'); await until(() => release); f.context.prompt = 'A revised manual prompt'; f.assistant.sync(); release(); await until(() => !f.assistant.busy());
  assert.equal(f.context.prompt, 'A revised manual prompt'); assert.equal(f.button('apply').disabled, true); assert.equal(f.root.querySelector('[data-cvi-confirm-label]').hidden, false);
  f.confirm(); assert.equal(f.button('apply').disabled, false); f.context.duration = 8; f.assistant.sync(); assert.equal(f.button('apply').disabled, true); f.confirm(); f.idea('A new idea'); assert.equal(f.button('apply').disabled, true);
  f.confirm(); f.click('apply'); assert.equal(f.context.prompt, plans()[0].prompt); assert.equal(f.context.duration, 8);
  f.context.prompt = 'Edited after application'; f.assistant.sync(); assert.equal(f.button('undo').hidden, true); f.click('undo'); assert.equal(f.context.prompt, 'Edited after application');
});

test('a late result stays in its original source, recipe, environment and scene context', async t => {
  let release; const f = await fixture(t, { fetchOverride: async (call, { json, jobs }) => call.url.includes('/runs/') ? await new Promise(resolve => { release = () => resolve(json({ run: { ...jobs.get('ideas-1'), status: 'complete', candidates: plans() } })); }) : undefined });
  await f.open(); f.idea('Original helper draft'); f.click('generate'); await until(() => release);
  const original = { ...f.context }; f.context.environmentId = 'other-env'; f.context.sceneId = 'other-scene'; f.context.recipeId = 'wan'; f.context.sourceId = 'other-source'; f.context.prompt = 'Another scene'; f.assistant.sync();
  assert.equal(f.root.querySelector('[data-cvi-idea]').value, ''); assert.ok(f.root.querySelector('[data-cvi-progress]').textContent.includes('another scene')); release(); await until(() => !f.assistant.busy()); assert.equal(f.root.querySelector('[data-cvi-results]').hidden, true); assert.equal(f.context.prompt, 'Another scene');
  Object.assign(f.context, original); f.assistant.sync(); assert.equal(f.root.querySelector('[data-cvi-idea]').value, 'Original helper draft'); assert.equal(f.root.querySelectorAll('[data-cvi-action=apply]').length, 3);
  for (const field of ['environmentId', 'projectId', 'sceneId', 'recipeId', 'sourceId']) { f.context[field] += '-changed'; f.assistant.sync(); assert.equal(f.root.querySelector('[data-cvi-results]').hidden, true, field); Object.assign(f.context, original); f.assistant.sync(); }
  assert.ok(!f.calls.some(call => call.url.endsWith('/cancel'))); assert.equal(f.applications.length, 0);
});

test('late submission and cancel keep targeting the original run after a context switch', async t => {
  let release; const f = await fixture(t, { runStatus: 'running', fetchOverride: async (call, { json, jobs }) => {
    if (!call.url.endsWith('/runs')) return;
    return await new Promise(resolve => { release = () => { const run = { id: 'original-run', input: call.body, status: 'running', completedStages: 0 }; jobs.set(run.id, run); resolve(json({ run }, 202)); }; });
  } });
  await f.open(); f.click('generate'); await until(() => release); f.context.sceneId = 'new-scene'; f.context.environmentId = 'new-env'; f.assistant.sync(); release(); await until(() => !f.button('cancel').hidden); f.click('cancel'); await until(() => !f.assistant.busy());
  assert.equal(f.calls.find(call => call.url.endsWith('/cancel')).url, '/api/video/ideas/runs/original-run/cancel'); assert.equal(f.context.prompt, 'My scene prompt'); assert.equal(f.applications.length, 0);
});

test('an unmounted late submission is retained and recovered after mounting again', async t => {
  let release; const f = await fixture(t, { fetchOverride: async (call, { json, jobs }) => {
    if (!call.url.endsWith('/runs')) return;
    return await new Promise(resolve => { release = () => { const run = { id: 'late-mounted-run', input: call.body, status: 'queued', completedStages: 0 }; jobs.set(run.id, { ...run, status: 'complete', candidates: plans() }); resolve(json({ run }, 202)); }; });
  } });
  await f.open(); f.click('generate'); await until(() => release); f.assistant.unmount(); release(); await until(() => JSON.parse(f.store.get(storageKey)).run?.id === 'late-mounted-run');
  assert.equal(f.calls.filter(call => call.url.includes('/runs/')).length, 0); assert.equal(f.applications.length, 0); f.assistant.mount(f.root); await until(() => !f.assistant.busy()); assert.equal(f.root.querySelectorAll('[data-cvi-action=apply]').length, 3); assert.equal(f.context.prompt, 'My scene prompt');
});

test('missing image, idea, and AI setup explain how to continue without locking the prompt', async t => {
  const f = await fixture(t, { status: { runtime: { ready: false, models: localModels() }, textReady: false, imageReady: false } }); await f.open(); assert.equal(f.button('generate').disabled, true); assert.equal(f.button('setup').hidden, false); f.click('setup'); assert.equal(f.setupOpened(), 1);
  assert.ok(f.root.querySelector('[data-cvi-readiness]').textContent.includes('writing AI')); f.context.sourceReady = false; f.assistant.sync(); assert.ok(f.root.querySelector('[data-cvi-readiness]').textContent.includes('starting image'));
  f.context.mode = 'text'; f.context.sourceId = ''; f.context.prompt = ''; f.assistant.sync(); assert.equal(f.button('write').disabled, true); assert.ok(f.root.querySelector('[data-cvi-readiness]').textContent.includes('writing AI')); f.idea('A small journey'); await until(() => !f.button('refresh').disabled); assert.equal(f.button('generate').disabled, true);
  const prompt = f.root.querySelector('[data-cv-field=prompt]'); assert.equal(prompt.disabled, false); assert.equal(prompt.readOnly, false); assert.ok(!f.calls.some(call => call.url.endsWith('/runs')));
});

test('text planning needs no image and image planning reports missing image capability', async t => {
  const f = await fixture(t, { status: { runtime: { ready: true, models: localModels().map(model => ({ ...model, vision: null })) }, textReady: true, imageReady: false } }); await f.open(); assert.ok(f.root.querySelector('[data-cvi-readiness]').textContent.includes('image support'));
  f.context.mode = 'text'; f.context.sourceId = ''; f.context.sourceReady = false; f.context.language = 'Korean'; f.assistant.sync(); await until(() => !f.button('generate').disabled); f.click('generate'); await until(() => !f.assistant.busy());
  assert.equal(f.calls.find(call => call.url.endsWith('/runs')).body.language, 'Korean'); assert.equal(f.calls.find(call => call.url.endsWith('/runs')).body.mode, 'text'); assert.equal(f.applications.length, 0);
});

test('metadata recovery reads only the exact current context and restores failures', async t => {
  const input = { environmentId: 'env', projectId: 'project', sceneId: 'scene', recipeId: 'ltx23', mode: 'image', sourceId: 'source', prompt: 'My scene prompt', idea: 'Recovered idea', duration: 5 };
  const other = { id: 'other-run', status: 'complete', input: { ...input, sourceId: 'another-source' } }, own = { id: 'own-run', status: 'interrupted', input, error: 'Writer restarted' };
  const f = await fixture(t, { status: { runs: [other, own] }, fetchOverride: (call, { json }) => call.url.endsWith('/runs/own-run') ? json({ run: own }) : undefined }); await f.open();
  assert.deepEqual(f.calls.filter(call => call.url.includes('/runs/')).map(call => call.url), ['/api/video/ideas/runs/own-run']); assert.ok(f.root.querySelector('[data-cvi-error]').textContent.includes('Writer restarted')); assert.equal(f.assistant.busy(), false); assert.equal(f.applications.length, 0);
});

test('a foreign active run blocks shared generation using metadata only and clears after completion', async t => {
  let active = true;
  const foreign = { id: 'foreign-run', status: 'queued', input: { environmentId: 'other-env', projectId: 'other-project', sceneId: 'other-scene', recipeId: 'wan', mode: 'text', sourceId: '', prompt: 'Private other draft', idea: 'Private idea', duration: 4 } };
  const f = await fixture(t, { fetchOverride: (call, { json }) => isStatus(call.url) ? json({ runtime: { ready: true, models: localModels() }, textModelId: 'qwen3-8b', imageModelId: 'gemma4-e4b', textReady: true, imageReady: true, activeRun: active ? foreign : null, runs: active ? [foreign] : [{ ...foreign, status: 'complete' }] }) : undefined });
  await f.open(); assert.equal(f.assistant.busy(), true); assert.equal(f.button('generate').disabled, true); assert.ok(f.busyChanges.includes(true)); assert.ok(f.root.querySelector('[data-cvi-progress]').textContent.includes('another scene'));
  f.assistant.unmount(); active = false; f.assistant.mount(f.root); await until(() => !f.assistant.busy()); assert.equal(f.button('generate').disabled, false); assert.ok(f.calls.every(call => isStatus(call.url))); assert.ok(!f.store.get(storageKey).includes('Private other draft')); assert.equal(f.applications.length, 0);
});

test('foreign request cancellation targets its opaque ID without reading its result', async t => {
  const foreign = { id: 'foreign-run', status: 'running', input: { environmentId: 'other-env', projectId: 'other-project', sceneId: 'other-scene', recipeId: 'wan', mode: 'text', sourceId: '' } }; let active = true;
  const f = await fixture(t, { fetchOverride: (call, { json }) => {
    if (isStatus(call.url)) return json({ runtime: { ready: true, models: localModels() }, textModelId: 'qwen3-8b', imageModelId: 'gemma4-e4b', textReady: true, imageReady: true, activeRun: active ? foreign : null, runs: [] });
    if (call.url.endsWith('/foreign-run/cancel')) { active = false; return json({ run: { ...foreign, status: 'canceled' } }); }
  } }); await f.open(); f.click('cancel'); await until(() => !f.assistant.busy()); assert.ok(!f.calls.some(call => call.url.endsWith('/runs/foreign-run'))); assert.equal(f.calls.find(call => call.url.endsWith('/cancel')).url, '/api/video/ideas/runs/foreign-run/cancel');
});

test('active persisted run resumes by ID, preserving drafts and avoiding a history read', async t => {
  const initial = { environmentId: 'env', projectId: 'project', sceneId: 'scene', recipeId: 'ltx23', mode: 'image', sourceId: 'source' }, key = identity(initial);
  const f = await fixture(t, { saved: { records: { [key]: { idea: 'Kept helper text' } }, run: { id: 'resume-run', key, status: 'running', snapshot: { prompt: 'My scene prompt', idea: 'Kept helper text', duration: 5 } } }, fetchOverride: (call, { json }) => call.url.endsWith('/runs/resume-run') ? json({ run: { id: 'resume-run', input: initial, status: 'complete', candidates: plans() } }) : undefined });
  assert.equal(f.assistant.busy(), true); await until(() => !f.assistant.busy()); assert.deepEqual(f.calls.map(call => call.url), ['/api/video/ideas/runs/resume-run']); assert.equal(f.root.querySelector('[data-cvi-idea]').value, 'Kept helper text'); assert.equal(f.root.querySelectorAll('[data-cvi-action=apply]').length, 3); assert.equal(JSON.parse(f.store.get(storageKey)).run, null);
});

test('drafts and candidates restore separately in a bounded cache containing sanitized text only', async t => {
  const f = await fixture(t); await f.open(); f.idea('Saved idea'); f.click('generate'); await until(() => !f.assistant.busy()); const saved = JSON.parse(f.store.get(storageKey)), restored = restoreVideoIdeas(saved);
  assert.equal(restored.records[identity(f.context)].idea, 'Saved idea'); assert.equal(restored.records[identity(f.context)].candidates.length, 3); assert.ok(!f.store.has('awiw.composer.video.v1'));
  for (let index = 0; index < 60; index++) { f.context.sceneId = 'extra-' + index; f.assistant.sync(); } assert.equal(Object.keys(JSON.parse(f.store.get(storageKey)).records).length, 50);
  assert.equal(Object.keys(restoreVideoIdeas({ records: { 'bad-key': { idea: 'Discarded' } } }).records).length, 0);
  const key = identity(f.context), safe = restoreVideoIdeas({ records: { [key]: { idea: 'Safe text', sourcePath: 'C:\\private\\image.png', candidates: plans(), snapshot: { prompt: 'A scene', idea: 'An idea', duration: 5, bytes: 'secret' } } } }); assert.equal(safe.records[key].sourcePath, undefined); assert.equal(safe.records[key].snapshot.bytes, undefined);
});

test('invalid partial output and connection failures preserve the editable prompt', async t => {
  const f = await fixture(t, { fetchOverride: (call, { json, jobs }) => call.url.includes('/runs/') ? json({ run: { ...jobs.get('ideas-1'), status: 'complete', candidates: plans().slice(0, 1) } }) : undefined }); await f.open(); f.click('generate'); await until(() => !f.assistant.busy());
  assert.equal(f.root.querySelector('[data-cvi-results]').hidden, true); assert.ok(f.root.querySelector('[data-cvi-error]').textContent.includes('three complete')); assert.equal(f.context.prompt, 'My scene prompt');
});

test('candidate markup escapes AI text and polling keeps the focused helper textarea', async t => {
  let reads = 0, release; const f = await fixture(t, { fetchOverride: async (call, { json, jobs }) => {
    if (!call.url.includes('/runs/')) return; reads++;
    if (reads === 1) return json({ error: { message: 'Temporary connection failure' } }, 502);
    return await new Promise(resolve => { release = () => { const result = plans(); result[0].title = '<img src=x onerror="alert(1)">'; resolve(json({ run: { ...jobs.get('ideas-1'), status: 'complete', candidates: result } })); }; });
  } }); await f.open(); f.click('generate'); const field = f.root.querySelector('[data-cvi-idea]'); field.focus(); field.setSelectionRange(0, 0); await until(() => release); assert.equal(f.assistant.busy(), true); assert.ok(f.root.querySelector('[data-cvi-progress]').textContent.includes('Connection interrupted'));
  release(); await until(() => !f.assistant.busy()); assert.equal(f.root.querySelector('[data-cvi-idea]'), field); assert.equal(document.activeElement, field); assert.equal(f.root.querySelector('[data-cvi-candidates] img'), null); assert.ok(f.root.querySelector('[data-cvi-candidates] h4').textContent.includes('<img'));
});

test('image guidance is opt in, resets when the image changes, and text video keeps authored instructions', async t => {
  const f = await fixture(t); await f.open();
  const guidance = () => f.root.querySelector('[data-cvi-guidance]');
  assert.equal(guidance().checked, false); f.click('generate'); await until(() => !f.assistant.busy());
  assert.equal(f.calls.find(call => call.url.endsWith('/runs')).body.prompt, '');
  guidance().checked = true; guidance().dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  f.click('generate'); await until(() => !f.assistant.busy());
  assert.equal(f.calls.filter(call => call.url.endsWith('/runs')).at(-1).body.prompt, 'My scene prompt');
  f.context.sourceId = 'new-image'; f.assistant.sync(); await until(() => !f.button('generate').disabled);
  assert.equal(guidance().checked, false); f.click('generate'); await until(() => !f.assistant.busy());
  assert.equal(f.calls.filter(call => call.url.endsWith('/runs')).at(-1).body.sourceId, 'new-image');
  assert.equal(f.calls.filter(call => call.url.endsWith('/runs')).at(-1).body.prompt, '');
  f.context.sourceId = 'source'; f.assistant.sync(); assert.equal(guidance().checked, false);
  f.context.mode = 'text'; f.context.sourceId = ''; f.context.prompt = 'A boat finds a way downstream.'; f.assistant.sync(); await until(() => !f.button('generate').disabled);
  assert.equal(f.root.querySelector('[data-cvi-guidance-label]').hidden, true); f.click('generate'); await until(() => !f.assistant.busy());
  assert.equal(f.calls.filter(call => call.url.endsWith('/runs')).at(-1).body.prompt, f.context.prompt);
});

const revisionInput = (f, value) => { const element = f.root.querySelector('[data-cvi-revision-instruction]'); element.value = value; element.dispatchEvent(new f.dom.window.Event('input', { bubbles: true })); return element; };
const selectPlan = (f, id = 'plan-0') => f.root.querySelector(`[data-cvi-action=select][data-cvi-id="${id}"]`).click();
const chooseModel = (f, id) => { const select = f.root.querySelector('[data-cvi-model]'); select.value = id; select.dispatchEvent(new f.dom.window.Event('change', { bubbles: true })); return select; };
const comfyModel = (overrides = {}) => ({ id: 'comfy-te-a1b2c3', name: 'gemma_3_12B_it_fp8_scaled.safetensors', provider: 'comfy', environmentId: 'env', installed: true, available: true, compatibility: 'unverified', vision: { installed: true }, supportsEndingFrame: false, ...overrides });

test('installed unverified T5 and custom Qwen encoders remain visible and selectable without claimed image support', async t => {
  const t5 = comfyModel({ id: 'comfy-te-d4e5f6', name: 't5xxl_fp16.safetensors', vision: null });
  const qwen = comfyModel({ id: 'comfy-te-abc123', name: 'Custom Qwen text encoder.safetensors', vision: { installed: false } });
  const f = await fixture(t, { status: { runtime: { ready: true, models: [...localModels(), t5, qwen] } } }); await f.open();
  const select = f.root.querySelector('[data-cvi-model]'), note = f.root.querySelector('[data-cvi-model-note]');
  assert.equal(note.hidden, true);
  for (const model of [t5, qwen]) {
    const option = [...select.options].find(option => option.value === model.id);
    assert.equal(option.textContent, model.name); assert.equal(option.disabled, false); chooseModel(f, model.id);
    assert.equal(select.value, model.id); assert.equal(f.button('generate').disabled, false); assert.equal(note.hidden, false);
    assert.equal(note.textContent, 'Text and image compatibility is checked when this encoder runs.');
    assert.equal(f.root.querySelector('[data-cvi-readiness]').textContent, 'Ready to write a video prompt');
  }
  f.click('generate'); await until(() => !f.assistant.busy());
  const request = f.calls.find(call => call.url === '/api/video/ideas/runs').body;
  assert.equal(request.modelId, qwen.id); assert.equal(request.sourceId, 'source'); assert.equal(request.mode, 'image');
  assert.equal(request.modelName, undefined); assert.equal(request.filename, undefined); assert.equal(f.context.prompt, 'My scene prompt'); assert.deepEqual(f.applications, []);
  chooseModel(f, 'gemma4-e4b'); assert.equal(note.hidden, true);
  assert.equal(f.root.querySelector('[data-cvi-result-model]').textContent, 'Created with ' + qwen.name);
});

test('a failed trial of an installed unverified encoder reports the execution error and keeps the scene intact', async t => {
  const model = comfyModel({ id: 'comfy-te-d4e5f6', name: 't5xxl_fp16.safetensors', vision: null });
  const message = 'The selected text encoder cannot generate text.';
  const f = await fixture(t, { status: { runtime: { ready: true, models: [...localModels(), model] } }, fetchOverride: (call, { json, jobs }) => call.url.includes('/runs/') ? json({ run: { ...jobs.get('ideas-1'), status: 'failed', candidates: [], error: { message }, errorCode: 'video-ideas-model-incompatible' } }) : undefined });
  await f.open(); f.idea('A paper boat drifts toward a bridge.'); const original = structuredClone(f.context); chooseModel(f, model.id);
  assert.equal(f.button('generate').disabled, false); f.click('generate'); await until(() => !f.assistant.busy());
  const request = f.calls.find(call => call.url === '/api/video/ideas/runs').body;
  assert.equal(request.modelId, model.id); assert.equal(request.sourceId, original.sourceId); assert.equal(request.sceneId, original.sceneId);
  assert.equal(f.root.querySelector('[data-cvi-error]').hidden, false); assert.equal(f.root.querySelector('[data-cvi-error]').textContent, message);
  assert.equal(f.root.querySelector('[data-cvi-results]').hidden, true); assert.deepEqual(f.context, original); assert.deepEqual(f.applications, []);
  assert.equal(f.root.querySelector('[data-cvi-idea]').value, 'A paper boat drifts toward a bridge.'); assert.equal(f.root.querySelector('[data-cvi-model]').value, model.id);
  assert.equal(f.button('generate').disabled, false); assert.equal(f.button('setup').hidden, true);
});

test('the chooser groups exact model names by provider and queries only the current Comfy environment', async t => {
  const models = [...localModels(), comfyModel(), comfyModel({ id: 'comfy-te-foreign', environmentId: 'other-env', name: 'Other environment model' })];
  const f = await fixture(t, { status: { runtime: { ready: true, models } } }); await f.open();
  const select = f.root.querySelector('[data-cvi-model]');
  assert.deepEqual([...select.querySelectorAll('optgroup')].map(group => group.label), ['App local AI', 'Comfy text encoders · try installed models']);
  assert.equal(select.value, 'gemma4-e4b'); assert.equal(select.querySelector('option[value=comfy-te-a1b2c3]').textContent, models[2].name);
  assert.equal(select.querySelector('option[value=comfy-te-foreign]'), null);
  assert.deepEqual(f.calls.map(call => call.url), ['/api/video/ideas/status?environmentId=env']);
  const locale = getLocale(); t.after(() => setLocale(locale)); setLocale('ko'); f.assistant.sync();
  assert.deepEqual([...f.root.querySelectorAll('[data-cvi-model] optgroup')].map(group => group.label), ['앱 로컬 AI', 'Comfy 텍스트 인코더 · 설치 모델 시도']);
  assert.equal(f.root.querySelector('option[value=comfy-te-a1b2c3]').textContent, models[2].name);
});

test('an available Comfy encoder can plan from an image without an installed app AI runtime', async t => {
  const runtime = { ready: false, runtime: { installed: false, fallbackInstalled: false }, preparation: { status: 'running' }, models: [...localModels(), comfyModel()] };
  const f = await fixture(t, { status: { runtime, textReady: false, imageReady: false } }); await f.open();
  assert.equal(f.button('generate').disabled, true); chooseModel(f, 'comfy-te-a1b2c3');
  assert.equal(f.button('generate').disabled, false); assert.equal(f.button('setup').hidden, true);
  f.click('generate'); await until(() => !f.assistant.busy());
  const request = f.calls.find(call => call.url === '/api/video/ideas/runs');
  assert.equal(request.body.modelId, 'comfy-te-a1b2c3'); assert.equal(request.body.sourceId, 'source');
  assert.equal(f.root.querySelector('[data-cvi-result-model]').textContent, 'Created with gemma_3_12B_it_fp8_scaled.safetensors');
  assert.ok(f.calls.every(call => !call.url.includes('prepare') && !call.url.includes('preferences')));
});

test('an available Comfy encoder also handles text plans independently of the missing default writer', async t => {
  const f = await fixture(t, { status: { runtime: { ready: false, models: [comfyModel()] }, textReady: false, imageReady: false } });
  f.context.mode = 'text'; f.context.sourceId = ''; f.assistant.sync(); await f.open(); chooseModel(f, 'comfy-te-a1b2c3');
  assert.equal(f.button('generate').disabled, false); f.click('generate'); await until(() => !f.assistant.busy());
  const request = f.calls.find(call => call.url.endsWith('/runs')).body;
  assert.equal(request.modelId, 'comfy-te-a1b2c3'); assert.equal(request.mode, 'text'); assert.equal(request.sourceId, ''); assert.equal(request.prompt, 'My scene prompt');
});

test('an offline Comfy encoder remains disabled while stock models remain usable', async t => {
  const model = comfyModel(), f = await fixture(t, { status: { runtime: { ready: true, models: [...localModels(), model] } } });
  await f.open(); chooseModel(f, model.id); model.available = false; f.click('refresh'); await until(() => !f.button('refresh').disabled);
  const select = f.root.querySelector('[data-cvi-model]');
  assert.equal(select.value, model.id); assert.equal(select.selectedOptions[0].disabled, true); assert.ok(select.selectedOptions[0].textContent.includes('Comfy unavailable'));
  assert.equal(f.button('generate').disabled, true); assert.equal(f.button('setup').hidden, true);
  assert.ok(f.root.querySelector('[data-cvi-readiness]').textContent.includes('Check the connection'));
  f.click('generate'); assert.ok(!f.calls.some(call => call.url.endsWith('/runs')));
  chooseModel(f, 'gemma4-e4b'); assert.equal(f.button('generate').disabled, false);
  chooseModel(f, model.id); assert.equal(select.value, 'gemma4-e4b');
});

test('an unavailable saved Comfy choice never directs the user to app AI setup', async t => {
  const model = comfyModel(), models = [...localModels(), model];
  const f = await fixture(t, { status: { runtime: { ready: true, models }, textEncoders: { ready: false, reason: 'ComfyUI is offline.' } } });
  await f.open(); chooseModel(f, model.id); models.splice(2, 1); f.click('refresh'); await until(() => !f.button('refresh').disabled);
  const select = f.root.querySelector('[data-cvi-model]');
  assert.equal(select.value, model.id); assert.equal(select.selectedOptions[0].disabled, true); assert.equal(f.button('generate').disabled, true); assert.equal(f.button('setup').hidden, true);
  assert.ok(f.root.querySelector('[data-cvi-readiness]').textContent.includes('ComfyUI is unavailable'));
  f.click('generate'); assert.ok(!f.calls.some(call => call.url.endsWith('/runs')));
  chooseModel(f, 'gemma4-e4b'); assert.equal(f.button('generate').disabled, false);
});

test('an ending frame disables incompatible Comfy encoders without silently changing a saved choice', async t => {
  const model = comfyModel(), ending = comfyModel({ id: 'comfy-te-ending', supportsEndingFrame: true });
  const f = await fixture(t, { status: { runtime: { ready: true, models: [...localModels(), model, ending] } } }); await f.open(); chooseModel(f, model.id);
  Object.assign(f.context, { recipeId: 'minimax-h3', lastSourceId: 'ending-source', lastSourceReady: true }); f.assistant.sync(); await until(() => !f.button('refresh').disabled);
  const select = f.root.querySelector('[data-cvi-model]'); assert.equal(select.value, model.id); assert.equal(select.selectedOptions[0].disabled, true);
  assert.ok(select.selectedOptions[0].textContent.includes('Does not support the ending frame')); assert.equal(f.button('generate').disabled, true);
  chooseModel(f, ending.id); assert.equal(f.button('generate').disabled, false); f.click('generate'); await until(() => !f.assistant.busy());
  assert.equal(f.calls.find(call => call.url.endsWith('/runs')).body.lastSourceId, 'ending-source');
  f.context.lastSourceId = ''; f.assistant.sync(); await until(() => !f.button('refresh').disabled); chooseModel(f, model.id);
  assert.equal(select.selectedOptions[0].disabled, false); assert.equal(f.button('generate').disabled, false);
});

test('switching provider forwards the opaque choice for runs and revisions while preserving scene and result identity', async t => {
  const models = [...localModels(), comfyModel()], f = await fixture(t, { status: { runtime: { ready: true, models } }, fetchOverride: (call, { json, jobs }) => call.url.includes('/runs/') ? json({ run: { ...jobs.get(call.url.split('/').at(-1)), input: { ...jobs.get(call.url.split('/').at(-1)).input, modelName: 'Original ' + jobs.get(call.url.split('/').at(-1)).input.modelId } } }) : undefined });
  await f.open(); const original = { environmentId: f.context.environmentId, projectId: f.context.projectId, sceneId: f.context.sceneId, recipeId: f.context.recipeId, sourceId: f.context.sourceId };
  chooseModel(f, 'comfy-te-a1b2c3'); f.click('generate'); await until(() => !f.assistant.busy());
  const run = f.calls.find(call => call.url === '/api/video/ideas/runs').body;
  assert.equal(run.modelId, 'comfy-te-a1b2c3'); for (const [key, value] of Object.entries(original)) assert.equal(run[key], value);
  selectPlan(f); revisionInput(f, 'Keep the camera still.'); chooseModel(f, 'gemma4-e4b'); f.click('revise'); await until(() => !f.assistant.busy());
  const revised = f.calls.find(call => call.url === '/api/video/ideas/revisions').body;
  assert.equal(revised.modelId, 'gemma4-e4b'); for (const [key, value] of Object.entries(original)) assert.equal(revised[key], value);
  assert.equal(f.root.querySelector('[data-cvi-result-model]').textContent, 'Created with Original comfy-te-a1b2c3');
  assert.equal(f.root.querySelector('[data-cvi-revision-model]').textContent, 'Created with Original gemma4-e4b');
  assert.equal(f.context.prompt, 'My scene prompt'); assert.deepEqual(f.applications, []);
  assert.ok(f.calls.filter(call => !isStatus(call.url)).every(call => !call.url.includes('?')));
  models[2].name = 'Renamed current catalog'; f.click('refresh'); await until(() => !f.button('refresh').disabled);
  assert.equal(f.root.querySelector('[data-cvi-result-model]').textContent, 'Created with Original comfy-te-a1b2c3');
});

test('changing Comfy environments rechecks the new environment and never offers another environment encoder', async t => {
  const models = [...localModels(), comfyModel(), comfyModel({ id: 'comfy-te-other', environmentId: 'next-env' })];
  const f = await fixture(t, { status: { runtime: { ready: true, models } } }); await f.open(); chooseModel(f, 'comfy-te-a1b2c3');
  Object.assign(f.context, { environmentId: 'next-env', sceneId: 'next-scene', sourceId: 'next-source' }); f.assistant.sync(); await until(() => f.calls.filter(call => isStatus(call.url)).length === 2 && !f.button('refresh').disabled);
  const select = f.root.querySelector('[data-cvi-model]'); assert.equal(f.calls.at(-1).url, '/api/video/ideas/status?environmentId=next-env');
  assert.equal(select.querySelector('optgroup option[value=comfy-te-a1b2c3]'), null); assert.equal(select.querySelector('option[value=comfy-te-other]').disabled, false);
  assert.equal(select.value, 'comfy-te-a1b2c3'); assert.equal(select.selectedOptions[0].disabled, true); assert.equal(f.button('generate').disabled, true);
  chooseModel(f, 'comfy-te-other'); assert.equal(f.button('generate').disabled, false); assert.deepEqual(f.applications, []);
});

test('a running Comfy encoder plans and revises an old project without changing its source identity or cached plans',async t=>{
  const binding={adapterId:'comfy',environmentId:'running',registryId:'comfy:running',identity:'current-installation'},native=comfyModel({id:'comfy-te-running',environmentId:'running',supportsEndingFrame:true});
  const f=await fixture(t,{status:{runtime:{ready:false,models:[native]},textReady:false,imageReady:false,imageModelId:native.id,textModelId:native.id}});
  Object.assign(f.context,{executionEnvironmentId:'running',executionBinding:binding,executionRuntimeState:'ready',lastSourceId:'ending',lastSourceReady:true});f.assistant.sync();await f.open();
  assert.equal(f.calls[0].url,'/api/video/ideas/status?environmentId=running');assert.equal(f.button('generate').disabled,false);
  f.idea('Keep the old starting and ending image.');f.click('generate');await until(()=>!f.assistant.busy()&&f.root.querySelector('[data-cvi-action=apply]'));
  const request=f.calls.find(call=>call.url==='/api/video/ideas/runs').body;assert.equal(request.environmentId,'env');assert.equal(request.sourceId,'source');assert.equal(request.lastSourceId,'ending');assert.equal(request.executionEnvironmentId,'running');assert.deepEqual(request.executionBinding,binding);
  const originalKey=identity(f.context);assert.ok(restoreVideoIdeas(JSON.parse(f.store.get(storageKey))).records[originalKey].candidates.length===3);
  selectPlan(f);revisionInput(f,'Keep the same first and last image.');f.click('revise');await until(()=>!f.assistant.busy());
  const revised=f.calls.find(call=>call.url.endsWith('/revisions')).body;assert.equal(revised.environmentId,'env');assert.equal(revised.sourceId,'source');assert.equal(revised.executionEnvironmentId,'running');assert.deepEqual(revised.executionBinding,binding);
  const idea=f.root.querySelector('[data-cvi-idea]'),cards=f.root.querySelector('[data-cvi-candidates]'),reads=f.calls.filter(call=>isStatus(call.url)).length;
  f.context.executionRuntimeState='offline';f.assistant.sync();await until(()=>f.calls.filter(call=>isStatus(call.url)).length===reads+1&&!f.button('refresh').disabled);
  assert.equal(f.root.querySelector('[data-cvi-idea]'),idea);assert.equal(idea.value,'Keep the old starting and ending image.');assert.equal(f.root.querySelector('[data-cvi-candidates]'),cards);assert.equal(identity(f.context),originalKey);assert.equal(f.context.prompt,'My scene prompt');assert.deepEqual(f.applications,[]);
});

test('local AI chooser shows the resolved default and disables unprepared or image-incompatible models', async t => {
  const models = [...localModels(), { id: 'unprepared', name: 'Unprepared vision', installed: false, vision: { installed: false } }, { id: 'missing-projector', name: 'Vision awaiting setup', installed: true, vision: { installed: false } }];
  const f = await fixture(t, { status: { runtime: { ready: true, models } } }); await f.open();
  const select = f.root.querySelector('[data-cvi-model]'), option = id => [...select.options].find(option => option.value === id);
  assert.equal(select.value, 'gemma4-e4b'); assert.equal(select.selectedOptions[0].textContent, 'Gemma 4 E4B'); assert.equal(select.disabled, false);
  assert.equal(option('qwen3-8b').disabled, true); assert.ok(option('qwen3-8b').textContent.includes('Text only')); assert.equal(option('unprepared').disabled, true); assert.equal(option('missing-projector').disabled, true);
  chooseModel(f, 'qwen3-8b'); assert.equal(select.value, 'gemma4-e4b'); chooseModel(f, 'unprepared'); assert.equal(select.value, 'gemma4-e4b');
  assert.equal(f.calls.length, 1); assert.ok(!f.calls.some(call => call.url.includes('preferences') || call.url.includes('prepare'))); assert.equal(f.context.prompt, 'My scene prompt');
});

test('text and image choices remain separate and never overwrite the shared runtime preferences', async t => {
  const f = await fixture(t); f.context.mode = 'text'; f.context.sourceId = ''; f.assistant.sync(); await f.open();
  assert.equal(f.root.querySelector('[data-cvi-model]').value, 'qwen3-8b'); chooseModel(f, 'gemma4-e4b');
  f.click('generate'); await until(() => !f.assistant.busy()); assert.equal(f.calls.find(call => call.url.endsWith('/runs')).body.modelId, 'gemma4-e4b');
  f.context.mode = 'image'; f.context.sourceId = 'new-image'; f.assistant.sync(); await until(() => !f.button('refresh').disabled);
  assert.equal(f.root.querySelector('[data-cvi-model]').value, 'gemma4-e4b'); f.context.mode = 'text'; f.context.sourceId = ''; f.assistant.sync();
  assert.equal(f.root.querySelector('[data-cvi-model]').value, 'gemma4-e4b');
  assert.deepEqual(restoreVideoIdeas(JSON.parse(f.store.get(storageKey))).modelChoices, { text: 'gemma4-e4b', image: '' });
  assert.ok(f.calls.every(call => call.url.startsWith('/api/video/ideas')));
});

test('requested model IDs reach both plan and revision APIs while each result retains its actual model name', async t => {
  const models = [...localModels(), { id: 'second-vision', name: 'Second vision', installed: true, vision: { installed: true } }];
  const status = { runtime: { ready: true, models } };
  const f = await fixture(t, { status, fetchOverride: (call, { json, jobs }) => call.url.includes('/runs/') ? json({ run: { ...jobs.get(call.url.split('/').at(-1)), input: { ...jobs.get(call.url.split('/').at(-1)).input, modelName: 'Frozen ' + jobs.get(call.url.split('/').at(-1)).input.modelId } } }) : undefined }); await f.open();
  chooseModel(f, 'second-vision'); f.click('generate'); await until(() => !f.assistant.busy());
  assert.equal(f.calls.find(call => call.url.endsWith('/runs')).body.modelId, 'second-vision');
  // The server's immutable run name takes precedence over a client catalog label.
  assert.equal(f.root.querySelector('[data-cvi-result-model]').textContent, 'Created with Frozen second-vision');
  chooseModel(f, 'gemma4-e4b'); assert.equal(f.root.querySelector('[data-cvi-result-model]').textContent, 'Created with Frozen second-vision');
  selectPlan(f); revisionInput(f, 'Keep the camera still.'); f.click('revise'); await until(() => !f.assistant.busy());
  assert.equal(f.calls.find(call => call.url.endsWith('/revisions')).body.modelId, 'gemma4-e4b'); assert.equal(f.root.querySelector('[data-cvi-revision-model]').textContent, 'Created with Frozen gemma4-e4b');
  models.find(model => model.id === 'second-vision').name = 'Renamed catalog model'; f.click('refresh'); await until(() => !f.button('refresh').disabled);
  assert.equal(f.root.querySelector('[data-cvi-result-model]').textContent, 'Created with Frozen second-vision');
  const restored = restoreVideoIdeas(JSON.parse(f.store.get(storageKey))).records[identity(f.context)]; assert.deepEqual(restored.model, { id: 'second-vision', name: 'Frozen second-vision' }); assert.equal(restored.revision.model.id, 'gemma4-e4b');
  f.assistant.unmount(); f.assistant.mount(f.root); assert.equal(f.root.querySelector('[data-cvi-result-model]').textContent, 'Created with Frozen second-vision'); assert.equal(f.root.querySelector('[data-cvi-revision-model]').textContent, 'Created with Frozen gemma4-e4b');
});

test('historical server model names are authoritative and remain safely escaped after catalog changes', async t => {
  const input = { environmentId: 'env', projectId: 'project', sceneId: 'scene', recipeId: 'ltx23', mode: 'image', sourceId: 'source', prompt: '', idea: '', duration: 5, includeAudio: false, modelId: 'gemma4-e4b', modelName: '<img src=x onerror=alert(1)> Original model' };
  const job = { id: 'historical-model', status: 'complete', input, candidates: plans() };
  const f = await fixture(t, { status: { runs: [job] }, fetchOverride: (call, { json }) => call.url.endsWith('/runs/historical-model') ? json({ run: job }) : undefined }); await f.open();
  assert.equal(f.root.querySelector('[data-cvi-result-model]').textContent, 'Created with ' + input.modelName); assert.equal(f.root.querySelector('[data-cvi-result-model] img'), null);
  assert.equal(f.root.querySelector('[data-cvi-model]').selectedOptions[0].textContent, 'Gemma 4 E4B'); f.assistant.unmount(); f.assistant.mount(f.root);
  assert.equal(f.root.querySelector('[data-cvi-result-model]').textContent, 'Created with ' + input.modelName);
});

test('an active request shows its pinned model and ignores attempted chooser changes until it finishes', async t => {
  let release;
  const f = await fixture(t, { fetchOverride: async (call, { json, jobs }) => call.url.endsWith('/runs/ideas-1') ? await new Promise(resolve => { release = () => resolve(json({ run: jobs.get('ideas-1') })); }) : undefined });
  f.context.mode = 'text'; f.context.sourceId = ''; f.assistant.sync(); await f.open(); chooseModel(f, 'gemma4-e4b'); f.click('generate'); await until(() => release);
  const select = f.root.querySelector('[data-cvi-model]'); assert.equal(select.disabled, true); assert.equal(f.root.querySelector('[data-cvi-active-model]').textContent, 'Using Gemma 4 E4B');
  chooseModel(f, 'qwen3-8b'); assert.equal(select.value, 'gemma4-e4b'); assert.equal(restoreVideoIdeas(JSON.parse(f.store.get(storageKey))).modelChoices.text, 'gemma4-e4b');
  f.assistant.setVisible(false); release(); await until(() => !f.assistant.busy()); f.assistant.setVisible(true);
  assert.equal(select.disabled, false); assert.equal(f.root.querySelector('[data-cvi-active-model]').hidden, true); assert.equal(f.root.querySelector('[data-cvi-result-model]').textContent, 'Created with Gemma 4 E4B');
});

test('an explicitly chosen model that becomes unavailable remains visible and blocks requests without silent substitution', async t => {
  const models = [...localModels(), { id: 'second-vision', name: 'Second vision', installed: true, vision: { installed: true } }];
  const f = await fixture(t, { status: { runtime: { ready: true, models } } }); await f.open(); chooseModel(f, 'second-vision');
  models[2].installed = false; f.click('refresh'); await until(() => !f.button('refresh').disabled);
  const select = f.root.querySelector('[data-cvi-model]'); assert.equal(select.value, 'second-vision'); assert.equal(select.selectedOptions[0].disabled, true); assert.equal(f.button('generate').disabled, true);
  f.click('generate'); assert.ok(!f.calls.some(call => call.url.endsWith('/runs'))); chooseModel(f, 'gemma4-e4b'); assert.equal(f.button('generate').disabled, false);
  models.splice(2, 1); f.click('refresh'); await until(() => !f.button('refresh').disabled); assert.equal(select.value, 'gemma4-e4b');
});

test('unmodified chooser follows refreshed shared defaults while an explicit choice stays selected', async t => {
  const status = { textModelId: 'qwen3-8b' }, f = await fixture(t, { status }); f.context.mode = 'text'; f.context.sourceId = ''; f.assistant.sync(); await f.open();
  status.textModelId = 'gemma4-e4b'; f.click('refresh'); await until(() => !f.button('refresh').disabled); assert.equal(f.root.querySelector('[data-cvi-model]').value, 'gemma4-e4b');
  chooseModel(f, 'qwen3-8b'); f.click('refresh'); await until(() => !f.button('refresh').disabled); assert.equal(f.root.querySelector('[data-cvi-model]').value, 'qwen3-8b');
});

test('a changed model in the polled response is rejected without mislabeling or applying its plans', async t => {
  const f = await fixture(t, { fetchOverride: (call, { json, jobs }) => call.url.includes('/runs/') ? json({ run: { ...jobs.get('ideas-1'), input: { ...jobs.get('ideas-1').input, modelId: 'qwen3-8b' } } }) : undefined }); await f.open(); f.click('generate'); await until(() => !f.assistant.busy());
  assert.equal(f.root.querySelector('[data-cvi-results]').hidden, true); assert.ok(f.root.querySelector('[data-cvi-error]').textContent.includes('different AI model')); assert.equal(f.button('generate').disabled, false); assert.deepEqual(f.applications, []);
});

test('legacy plans never inherit the current chooser as their historical model', async t => {
  const context = { environmentId: 'env', projectId: 'project', sceneId: 'scene', recipeId: 'ltx23', mode: 'image', sourceId: 'source' }, key = identity(context);
  const f = await fixture(t, { saved: { modelChoices: { text: 'bad/model', image: 'gemma4-e4b' }, records: { [key]: { candidates: plans(), runId: 'legacy', status: 'complete', model: { id: '../bad', name: '<script>' } } } } }); await f.open();
  assert.equal(f.root.querySelector('[data-cvi-result-model]').textContent, 'The model was not recorded for these saved plans.'); assert.equal(f.root.querySelector('[data-cvi-model]').value, 'gemma4-e4b');
  const restored = restoreVideoIdeas(JSON.parse(f.store.get(storageKey))); assert.equal(restored.modelChoices.text, ''); assert.equal(restored.records[key].model, null);
});

test('a prepared alternate writer can plan while the shared default model is missing', async t => {
  const runtime = { ready: false, runtime: { installed: true }, preparation: { status: 'idle' }, models: localModels().map(model => ({ ...model, installed: model.id !== 'qwen3-8b' })) };
  const f = await fixture(t, { status: { runtime, textReady: false } }); f.context.mode = 'text'; f.context.sourceId = ''; f.assistant.sync(); await f.open();
  assert.equal(f.button('generate').disabled, true); chooseModel(f, 'gemma4-e4b'); assert.equal(f.button('generate').disabled, false);
  f.click('generate'); await until(() => !f.assistant.busy()); assert.equal(f.calls.find(call => call.url.endsWith('/runs')).body.modelId, 'gemma4-e4b');
  runtime.preparation.status = 'running'; f.click('refresh'); await until(() => !f.button('refresh').disabled); assert.equal(f.button('generate').disabled, true);
});

test('same-run status metadata upgrades legacy plan and revision credits without reading or replacing their results', async t => {
  const input = { environmentId: 'env', projectId: 'project', sceneId: 'scene', recipeId: 'ltx23', mode: 'image', sourceId: 'source', duration: 5 }, key = identity(input), captured = { prompt: 'My scene prompt', duration: 5, idea: '', usePrompt: false };
  const base = { id: 'old-plans', status: 'complete', input: { ...input, modelId: 'gemma4-e4b', modelName: 'Original vision' } }, revised = { id: 'old-revision', kind: 'revision', status: 'complete', input: { ...input, operation: 'revision', baseRunId: 'old-plans', candidateId: 'plan-0', modelId: 'gemma4-e4b', modelName: 'Original revision writer' } };
  const foreign = { ...base, input: { ...base.input, sourceId: 'private-other-image', modelName: 'Private foreign model name' } };
  const result = { candidate: plans()[0], runId: 'old-revision', snapshot: captured };
  const f = await fixture(t, { saved: { records: { [key]: { candidates: plans(), runId: 'old-plans', lastRunId: 'old-revision', status: 'complete', snapshot: captured, revision: result, selection: result } } }, status: { runs: [foreign, revised, base] } });
  const originalPlans = f.root.querySelector('[data-cvi-candidates]').innerHTML; await f.open();
  assert.equal(f.root.querySelector('[data-cvi-result-model]').textContent, 'Created with Original vision'); assert.equal(f.root.querySelector('[data-cvi-revision-model]').textContent, 'Created with Original revision writer');
  assert.equal(f.root.querySelector('[data-cvi-candidates]').innerHTML, originalPlans); assert.equal(f.context.prompt, 'My scene prompt'); assert.deepEqual(f.applications, []);
  assert.deepEqual(f.calls.map(call => call.url), ['/api/video/ideas/status?environmentId=env']); const saved = restoreVideoIdeas(JSON.parse(f.store.get(storageKey))).records[key];
  assert.equal(saved.selection.model.name, 'Original revision writer'); assert.equal(saved.revision.model.name, 'Original revision writer'); assert.equal(saved.model.name, 'Original vision'); assert.ok(!f.store.get(storageKey).includes('Private foreign'));
});

test('selected-plan revision returns one complete plan, requires explicit application and preserves undo', async t => {
  const f = await fixture(t); await f.open(); f.click('generate'); await until(() => !f.assistant.busy());
  selectPlan(f, 'plan-1'); assert.equal(f.root.querySelector('[data-cvi-revision]').hidden, false);
  assert.ok(f.root.querySelector('[data-cvi-selected-title]').textContent.includes('Reveal'));
  assert.equal(f.context.prompt, 'My scene prompt'); assert.equal(f.button('revise').disabled, true);
  const instruction = revisionInput(f, 'Keep the camera fixed and slow the action.'); instruction.focus(); instruction.setSelectionRange(3, 8);
  f.click('revise'); await until(() => !f.assistant.busy() && !f.root.querySelector('[data-cvi-revised-result]').hidden);
  const request = f.calls.find(call => call.url.endsWith('/revisions')).body;
  assert.equal(request.baseRunId, 'ideas-1'); assert.equal(request.candidateId, 'plan-1'); assert.equal(request.instruction, instruction.value);
  assert.equal(request.prompt, undefined); assert.equal(request.idea, undefined); assert.equal(request.sourceId, 'source');
  assert.equal(f.context.prompt, 'My scene prompt'); assert.deepEqual(f.applications, []);
  assert.equal(f.root.querySelectorAll('[data-cvi-action=apply]').length, 3); assert.equal(f.root.querySelectorAll('[data-cvi-action=apply-revision]').length, 1);
  assert.ok(f.root.querySelector('[data-cvi-revised-result]').textContent.includes('Start')); assert.equal(document.activeElement, instruction); assert.equal(instruction.selectionStart, 3);
  f.click('apply-revision'); assert.equal(f.context.prompt, 'The subject moves slowly while the camera remains still.');
  f.click('undo'); assert.equal(f.context.prompt, 'My scene prompt');
  const restored = restoreVideoIdeas(JSON.parse(f.store.get(storageKey))).records[identity(f.context)];
  assert.equal(restored.revision.runId, 'ideas-2'); assert.equal(restored.selection.runId, 'ideas-2'); assert.equal(restored.revisionDrafts[JSON.stringify(['ideas-2', 'revision-2'])], instruction.value);
});

test('a revised plan can be revised again and manual edits during the request need explicit overwrite review', async t => {
  let release;
  const f = await fixture(t, { fetchOverride: async (call, { json, jobs }) => call.url.endsWith('/runs/ideas-3') ? await new Promise(resolve => { release = () => resolve(json({ run: jobs.get('ideas-3') })); }) : undefined });
  await f.open(); f.click('generate'); await until(() => !f.assistant.busy()); f.click('apply');
  revisionInput(f, 'Move more slowly.'); f.click('revise'); await until(() => !f.assistant.busy()); f.click('apply-revision');
  revisionInput(f, 'Keep that action and remove the camera movement.'); f.click('revise'); await until(() => release);
  const request = f.calls.filter(call => call.url.endsWith('/revisions')).at(-1).body;
  assert.equal(request.baseRunId, 'ideas-2'); assert.equal(request.candidateId, 'revision-2');
  f.context.prompt = 'My careful manual edit'; f.assistant.sync(); release(); await until(() => !f.assistant.busy());
  assert.equal(f.context.prompt, 'My careful manual edit'); assert.equal(f.button('apply-revision').disabled, true); assert.equal(f.root.querySelector('[data-cvi-confirm-label]').hidden, false);
  f.confirm(); f.click('apply-revision'); assert.equal(f.context.prompt, 'The subject moves slowly while the camera remains still.');
  f.click('undo'); assert.equal(f.context.prompt, 'My careful manual edit');
});

test('a revision stays with its originating image after a source change and hidden completion', async t => {
  let release;
  const f = await fixture(t, { embedded: true, fetchOverride: async (call, { json, jobs }) => call.url.endsWith('/runs/ideas-2') ? await new Promise(resolve => { release = () => resolve(json({ run: jobs.get('ideas-2') })); }) : undefined });
  await f.open(); f.click('generate'); await until(() => !f.assistant.busy()); selectPlan(f); revisionInput(f, 'Keep the camera still.'); f.click('revise'); await until(() => release);
  f.context.sourceId = 'second-image'; f.assistant.sync(); f.assistant.setVisible(false); release(); await until(() => !f.assistant.busy());
  assert.equal(f.root.querySelector('[data-cvi-revision]').hidden, true); assert.equal(f.root.querySelector('[data-cvi-results]').hidden, true); assert.deepEqual(f.applications, []);
  f.context.sourceId = 'source'; f.assistant.sync(); f.assistant.setVisible(true);
  assert.equal(f.root.querySelector('[data-cvi-revised-result]').hidden, false); assert.equal(f.root.querySelector('[data-cvi-revision-instruction]').value, 'Keep the camera still.'); assert.equal(f.context.prompt, 'My scene prompt');
});

for (const field of ['sourceId', 'environmentId', 'projectId', 'sceneId', 'recipeId', 'mode']) test(`polled result with wrong ${field} is rejected without locking future planning`, async t => {
  const f = await fixture(t, { fetchOverride: (call, { json, jobs }) => call.url.includes('/runs/') ? json({ run: { ...jobs.get('ideas-1'), input: { ...jobs.get('ideas-1').input, [field]: field === 'mode' ? 'text' : 'wrong' } } }) : undefined });
  await f.open(); f.click('generate'); await until(() => !f.assistant.busy());
  assert.equal(f.root.querySelector('[data-cvi-results]').hidden, true); assert.ok(f.root.querySelector('[data-cvi-error]').textContent.includes('different image or scene')); assert.equal(f.button('generate').disabled, false); assert.deepEqual(f.applications, []); assert.equal(f.context.prompt, 'My scene prompt');
});

test('revision completion must match the exact base run and candidate requested', async t => {
  const f = await fixture(t, { fetchOverride: (call, { json, jobs }) => call.url.endsWith('/runs/ideas-2') ? json({ run: { ...jobs.get('ideas-2'), input: { ...jobs.get('ideas-2').input, candidateId: 'wrong-plan' } } }) : undefined });
  await f.open(); f.click('generate'); await until(() => !f.assistant.busy()); selectPlan(f); revisionInput(f, 'Slow the movement.'); f.click('revise'); await until(() => !f.assistant.busy());
  assert.equal(f.root.querySelector('[data-cvi-revised-result]').hidden, true); assert.equal(f.root.querySelectorAll('[data-cvi-action=apply]').length, 3); assert.ok(f.root.querySelector('[data-cvi-error]').textContent.includes('different image or scene')); assert.equal(f.context.prompt, 'My scene prompt');
});

test('revision failure keeps the original plans, selected plan and authored revision instruction', async t => {
  const f = await fixture(t, { fetchOverride: (call, { json, jobs }) => call.url.endsWith('/runs/ideas-2') ? json({ run: { ...jobs.get('ideas-2'), status: 'failed', errorCode: 'video-ideas-revision-output-exhausted', error: 'Internal validation instruction' } }) : undefined });
  await f.open(); f.click('generate'); await until(() => !f.assistant.busy()); selectPlan(f); revisionInput(f, 'Keep the original action but use a fixed camera.'); f.click('revise'); await until(() => !f.assistant.busy());
  assert.ok(f.root.querySelector('[data-cvi-error]').textContent.includes('could not revise this plan')); assert.ok(!f.root.querySelector('[data-cvi-error]').textContent.includes('Internal')); assert.equal(f.root.querySelectorAll('[data-cvi-action=apply]').length, 3);
  assert.equal(f.root.querySelector('[data-cvi-selected-title]').textContent, plans()[0].title); assert.equal(f.root.querySelector('[data-cvi-revision-instruction]').value, 'Keep the original action but use a fixed camera.'); assert.equal(f.button('revise').disabled, false); assert.equal(f.context.prompt, 'My scene prompt');
});

test('active revised-plan request resumes after a browser remount with one result and no automatic application', async t => {
  let release;
  const f = await fixture(t, { fetchOverride: async (call, { json, jobs }) => call.url.endsWith('/runs/ideas-2') ? await new Promise(resolve => { release = () => resolve(json({ run: jobs.get('ideas-2') })); }) : undefined });
  await f.open(); f.click('generate'); await until(() => !f.assistant.busy()); selectPlan(f); revisionInput(f, 'Hold the camera.'); f.click('revise'); await until(() => release);
  const saved = restoreVideoIdeas(JSON.parse(f.store.get(storageKey))); assert.equal(saved.run.kind, 'revision'); assert.equal(saved.run.baseRunId, 'ideas-1'); assert.equal(saved.run.candidateId, 'plan-0');
  f.assistant.unmount(); release(); release = undefined; await pause(15); f.assistant.mount(f.root); await until(() => release); release(); await until(() => !f.assistant.busy());
  assert.equal(f.root.querySelectorAll('[data-cvi-action=apply-revision]').length, 1); assert.equal(f.root.querySelectorAll('[data-cvi-action=apply]').length, 3); assert.deepEqual(f.applications, []); assert.equal(f.context.prompt, 'My scene prompt');
});

test('server history recovery never rebases an older request onto the current manually edited draft', async t => {
  const input = { environmentId: 'env', projectId: 'project', sceneId: 'scene', recipeId: 'ltx23', mode: 'image', sourceId: 'source', prompt: '', idea: '', duration: 5, includeAudio: false };
  const job = { id: 'recovered-plan', kind: 'ideas', status: 'complete', input, candidates: plans() };
  const f = await fixture(t, { status: { runs: [job] }, fetchOverride: (call, { json }) => call.url.endsWith('/runs/recovered-plan') ? json({ run: job }) : undefined }); await f.open();
  assert.equal(f.context.prompt, 'My scene prompt'); assert.equal(f.button('apply').disabled, true); assert.equal(f.root.querySelector('[data-cvi-confirm-label]').hidden, false); assert.equal(f.root.querySelector('[data-cvi-guidance]').checked, false);
  f.confirm(); f.click('apply'); assert.equal(f.context.prompt, plans()[0].prompt); f.click('undo'); assert.equal(f.context.prompt, 'My scene prompt');
});

test('continued scene with an explicitly selected starting image preserves its provenance through planning and revision', async t => {
  const f = await fixture(t); f.context.continuation = true; f.assistant.sync(); await f.open();
  f.click('generate'); await until(() => !f.assistant.busy()); assert.equal(f.calls.find(call => call.url.endsWith('/runs')).body.continuation, true);
  assert.equal(f.root.querySelectorAll('[data-cvi-action=apply]').length, 3); selectPlan(f); revisionInput(f, 'Hold the camera.'); f.click('revise'); await until(() => !f.assistant.busy());
  assert.equal(f.calls.find(call => call.url.endsWith('/revisions')).body.continuation, true); assert.equal(f.root.querySelector('[data-cvi-revised-result]').hidden, false);
});

test('revision cancellation preserves the selected original plan and revision input', async t => {
  const f = await fixture(t, { fetchOverride: (call, { json, jobs }) => call.url.endsWith('/runs/ideas-2') ? json({ run: { ...jobs.get('ideas-2'), status: 'running' } }) : undefined });
  await f.open(); f.click('generate'); await until(() => !f.assistant.busy()); selectPlan(f); revisionInput(f, 'Keep the camera still.'); f.click('revise'); await until(() => f.calls.some(call => call.url.endsWith('/runs/ideas-2')));
  f.click('cancel'); await until(() => !f.assistant.busy()); assert.equal(f.calls.find(call => call.url.endsWith('/cancel')).url, '/api/video/ideas/runs/ideas-2/cancel');
  assert.equal(f.root.querySelectorAll('[data-cvi-action=apply]').length, 3); assert.equal(f.root.querySelector('[data-cvi-revised-result]').hidden, true); assert.equal(f.root.querySelector('[data-cvi-revision-instruction]').value, 'Keep the camera still.'); assert.equal(f.context.prompt, 'My scene prompt');
});

for (const bad of ['missing-input', 'wrong-run-id']) test(`a polled ${bad} response is rejected and releases the busy lock`, async t => {
  const f = await fixture(t, { fetchOverride: (call, { json, jobs }) => {
    if (!call.url.includes('/runs/')) return;
    const run = { ...jobs.get('ideas-1') }; if (bad === 'missing-input') delete run.input; else run.id = 'unrelated-run'; return json({ run });
  } }); await f.open(); f.click('generate'); await until(() => !f.assistant.busy());
  assert.equal(f.root.querySelector('[data-cvi-results]').hidden, true); assert.equal(f.button('generate').disabled, false); assert.equal(f.root.querySelector('[data-cvi-error]').hidden, false); assert.equal(f.context.prompt, 'My scene prompt'); assert.deepEqual(f.applications, []);
});

test('saved approach identities render as numbered complete plans while selection, revision and undo survive recovery', async t => {
  const locale = getLocale(); t.after(() => setLocale(locale)); setLocale('en');
  const value = { environmentId: 'env', projectId: 'project', sceneId: 'scene', recipeId: 'ltx23', mode: 'image', sourceId: 'source' }, key = identity(value);
  const previousPlans = plans(); previousPlans[0].prompt = 'My scene prompt';
  const savedPlans = [previousPlans[2], previousPlans[0], previousPlans[1]], captured = { prompt: 'Saved manual draft', idea: '', duration: 5, includeAudio: false, usePrompt: false };
  const selected = { candidate: previousPlans[0], runId: 'saved-plans', snapshot: captured }, instruction = 'Keep the discovery and finish with a smile.';
  const f = await fixture(t, { saved: { records: { [key]: { candidates: savedPlans, runId: 'saved-plans', lastRunId: 'saved-plans', status: 'complete', snapshot: captured, selection: selected, revisionDrafts: { [JSON.stringify(['saved-plans', previousPlans[0].id])]: instruction }, undo: { before: captured.prompt, after: previousPlans[0].prompt } } } } });
  const labels = () => [...f.root.querySelectorAll('[data-cvi-candidates] .cv-ideas-approach')].map(label => label.textContent);
  assert.deepEqual(labels(), ['Plan 1', 'Plan 2', 'Plan 3']); assert.equal(f.button('undo').hidden, false);
  assert.equal(f.root.querySelector('[data-cvi-selected-title]').textContent, previousPlans[0].title); assert.equal(f.root.querySelector('[data-cvi-revision-instruction]').value, instruction);
  setLocale('ko'); f.assistant.sync(); assert.deepEqual(labels(), ['구상 1', '구상 2', '구상 3']);
  assert.deepEqual([...f.root.querySelectorAll('[data-cvi-candidates] article:first-child .cv-ideas-beats strong')].map(label => label.textContent), ['시작', '행동', '끝 상태']);
  assert.ok(f.root.querySelector('.cv-ideas-body > p').textContent.includes('프롬프트 하나를 작성')); assert.equal(f.root.querySelector('[data-cvi-revision-instruction]').value, instruction);
  setLocale('en'); f.assistant.sync(); await f.open(); assert.ok(f.root.querySelector('[data-cvi-readiness]').textContent.includes('Ready to write a video prompt'));
  f.click('undo'); assert.equal(f.context.prompt, captured.prompt);
  f.click('apply'); assert.equal(f.context.prompt, savedPlans[0].prompt); f.click('undo'); assert.equal(f.context.prompt, captured.prompt);
  selectPlan(f, previousPlans[0].id); assert.equal(f.root.querySelector('[data-cvi-revision-instruction]').value, instruction);
  f.click('revise'); await until(() => !f.assistant.busy());
  const request = f.calls.find(call => call.url.endsWith('/revisions')).body;
  assert.equal(request.baseRunId, 'saved-plans'); assert.equal(request.candidateId, previousPlans[0].id); assert.equal(request.instruction, instruction);
  assert.equal(f.root.querySelector('[data-cvi-revised-result] .cv-ideas-approach').textContent, 'Revised plan');
  f.click('apply-revision'); assert.equal(f.context.prompt, 'The subject moves slowly while the camera remains still.'); f.click('undo'); assert.equal(f.context.prompt, captured.prompt);
  const recovered = restoreVideoIdeas(JSON.parse(f.store.get(storageKey))).records[key];
  assert.deepEqual(recovered.candidates, savedPlans); assert.deepEqual(recovered.candidates.map(candidate => candidate.approachId), ['atmosphere', 'action', 'camera']); assert.equal(recovered.runId, 'saved-plans'); assert.equal(recovered.selection.runId, recovered.revision.runId);
});
