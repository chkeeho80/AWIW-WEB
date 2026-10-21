import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createVideoComposer, restoreVideoDraft } from '../src/composer-video.js';

const storageKey = 'awiw.composer.video.v1';
const binding = (environmentId, identity) => ({ adapterId: 'comfy', registryId: 'registry', environmentId, identity });
const models = { primary: 'ltx.safetensors', secondary: '', textEncoder: 'gemma.safetensors', projection: 'projection.safetensors', vae: 'video-vae.safetensors', audioVae: '' };
const recipe = {
  id: 'ltx23', name: 'LTX 2.3', available: true, modes: ['text', 'image'],
  models: { primary: [models.primary], secondary: [], textEncoders: [models.textEncoder], projections: [models.projection], vaes: [models.vae] },
  defaults: { width: 640, height: 384, frames: 49, fps: 24, steps: 8, cfg: 1, models },
  limits: { width: { min: 256, max: 1280, step: 32 }, height: { min: 256, max: 1280, step: 32 }, frames: { min: 9, max: 241, step: 8, offset: 1 }, fps: { min: 8, max: 60 }, steps: { min: 2, max: 60 }, cfg: { min: 1, max: 10 } },
};
const source = { id: 'source-1', name: 'Paper boat.png', width: 1024, height: 768, url: '/api/comfy/environments/origin/video/sources/source-1/file' };
const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
async function until(check) {
  for (let index = 0; index < 240; index++) { if (check()) return; await pause(5); }
  assert.fail('Returning Video Composer did not reach the expected state.');
}

async function fixture(t, { running = false, archived = false, holdInitialCatalog = false, secondOutput = false, pollMs = 100000 } = {}) {
  const dom = new JSDOM('<main id="root"></main>', { url: 'http://localhost:4173' });
  const original = {};
  for (const key of ['document', 'window', 'AbortController', 'DOMException', 'FileReader']) {
    original[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] });
  }
  const draft = restoreVideoDraft({ ...recipe.defaults, recipeId: recipe.id, mode: 'image', prompt: 'The paper boat drifts across the pond.', sourceId: source.id });
  const job = {
    promptId: 'take-1', environmentId: 'origin', name: 'Paper boat take', status: running ? 'running' : 'complete', settings: structuredClone(draft),
    createdAt: '2026-10-06T00:00:00.000Z', startedAt: '2026-10-06T00:00:01.000Z',
    ...(running ? {} : { finishedAt: '2026-10-06T00:00:04.000Z' }),
    files: running ? [] : [{ filename: 'boat.mp4', url: '/api/comfy/environments/origin/files/take-1/boat.mp4', mimeType: 'video/mp4', width: 640, height: 384 }],
  };
  if (secondOutput) job.files.push({ filename:'boat-alternate.mp4',url:'/api/comfy/environments/origin/files/take-1/boat-alternate.mp4',mimeType:'video/mp4',width:384,height:640 });
  let project = {
    id: 'project-1', environmentId: 'origin', name: 'Paper boat work', revision: 3, autoReleaseMemory: true,
    scenes: [{ id: 'scene-1', name: 'Scene 1', settings: draft, random: true, continuation: null, selectedCandidateId: job.promptId, trimStart: 0, trimEnd: null, candidates: [job] }],
    clips: [], timeline: [], clipNames: [], hiddenJobIds: [], audioTrack: null, exports: [],
    run: running ? { id: 'run-1', status: 'running', sceneIds: ['scene-1'], currentSceneId: 'scene-1', executionEnvironmentId: 'origin', executionBinding: binding('origin', 'installation-one') } : null,
  };
  if (archived) project.timeline = [
    { id: 'clip-1', name: 'Boat opening', source: { kind: 'job', promptId: job.promptId, fileIndex: 0 }, sourceInfo: { ...job.files[0], duration: 4, fps: 24, revision: 'first-revision' }, trimStart: .5, trimEnd: 2 },
    { id: 'clip-2', name: 'Boat ending', source: { kind: 'job', promptId: job.promptId, fileIndex: secondOutput ? 1 : 0 }, sourceInfo: { ...job.files[secondOutput ? 1 : 0], ...(secondOutput ? {url:'/api/comfy/environments/origin/files/take-1/boat-alternate-pinned.mp4?revision=first'} : {}), duration: 4, fps: 24, revision: 'first-revision' }, trimStart: 2, trimEnd: 4 },
  ];
  const initialProject = structuredClone(project);
  let environments = [{ id: 'origin', name: 'Original engine', connection: 'connected', defaultForNewWork: true, executionBinding: binding('origin', 'installation-one') }];
  const store = new Map([[storageKey, JSON.stringify({ environmentId: 'origin', generationEnvironmentId: 'origin', executionBinding: binding('origin', 'installation-one'), draft, projectRefs: { origin: { id: project.id, sceneId: 'scene-1' } }, openedProjectIds: { origin: [project.id] } })]]);
  const calls = [], holds = [], gates = [];
  if (holdInitialCatalog) holds.push({ match: call => call.url.endsWith('/video/catalog') });
  let override;
  const json = value => Response.json(structuredClone(value));
  const fetcher = async (url, options = {}) => {
    const call = { url, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : undefined, signal: options.signal };
    calls.push(call);
    const changed = override?.(call);
    if (changed) return await changed;
    const hold = holds.find(item => item.match(call));
    if (hold) { const gate = deferred(); gates.push({ call, ...gate }); await gate.promise; }
    if (url === '/api/comfy/environments') return json({ items: environments });
    if (url.endsWith('/video/catalog')) return json({ recipes: [recipe], options: { memoryModes: [{ id: 'balanced' }] } });
    if (/\/video\/projects(?:\?.*)?$/.test(url)) return json({ items: [{ id: project.id, name: project.name, revision: project.revision, environmentId: project.environmentId }] });
    if (url.endsWith('/video/projects/project-1/save')) { project = { ...project, ...call.body, revision: project.revision + 1 }; return json(project); }
    if (url.endsWith('/video/projects/project-1/stop')) { project.run.status = 'interrupted'; project.scenes[0].candidates[0].status = 'canceled'; project.revision++; return json(project); }
    if (url.endsWith('/video/projects/project-1')) return json(project);
    if (url.endsWith('/video/sources')) { assert.equal(call.body.sourceId, source.id); return json(source); }
    if (url.endsWith('/video/jobs')) return json({ items: [project.scenes[0].candidates[0]] });
    if (url.endsWith('/video/jobs/take-1')) return json(project.scenes[0].candidates[0]);
    if (url.endsWith('/video/storage')) return json({ models: [], issues: [] });
    throw new Error('Unexpected returning Video Composer request: ' + url);
  };
  const client = createVideoComposer({ fetcher, storage: { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) }, pollMs });
  const root = dom.window.document.querySelector('#root');
  t.after(() => {
    client.unmount(); gates.forEach(gate => gate.resolve()); dom.window.close();
    for (const key of Object.keys(original)) { if (original[key]) Object.defineProperty(globalThis, key, original[key]); else delete globalThis[key]; }
  });
  client.mount(root);
  if (holdInitialCatalog) await until(() => gates.some(gate => gate.call.url.endsWith('/video/catalog')));
  else await until(() => archived
    ? root.querySelectorAll('[data-cv-archive-items] [data-cv-action=archive-clip]').length === 2 && root.querySelector('[data-cv-action=new-project]')?.disabled === false
    : root.querySelector('[data-cv-field=prompt]')?.value === draft.prompt && root.querySelector('[data-cv-source-role=first] img') && !root.querySelector('[data-cv-action=refresh]').disabled);
  return {
    client, root, dom, calls, store, gates, project: () => project, initialProject,
    hold: match => holds.push({ match }), clearHolds: () => { holds.length = 0; },
    release: gate => gate.resolve(),
    setOverride: value => { override = value; }, setEnvironments: value => { environments = value; },
    input: value => { const field = root.querySelector('[data-cv-field=prompt]'); field.value = value; field.dispatchEvent(new dom.window.Event('input', { bubbles: true })); },
    remount: () => { client.unmount(); root.replaceChildren(); client.mount(root); },
  };
}

test('opening a saved video work restores its project, form, source and result while the model catalog is still pending', async t => {
  const f = await fixture(t, { holdInitialCatalog: true });
  const catalogGate = f.gates.find(gate => gate.call.url.endsWith('/video/catalog'));
  assert.ok(catalogGate);
  await until(() => f.calls.some(call => call.url.endsWith('/video/projects/project-1')));
  await until(() => f.root.querySelector('[data-cv-source-role=first] img'));
  assertCachedWork(f, 'The paper boat drifts across the pond.');
  assert.equal(f.root.querySelector('button[type=submit]').disabled, true, 'A restored project is visible while catalog readiness remains unverified.');
  assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false);
  const prompt = 'The paper boat turns toward the sun while the catalog loads.';
  const input = f.root.querySelector('[data-cv-field=prompt]');
  assert.equal(input.disabled || input.closest('fieldset').disabled, false, 'The restored prompt must stay editable while live model availability is checked.');
  input.focus(); f.input(prompt); input.setSelectionRange(4, 14);
  f.clearHolds(); f.release(catalogGate);
  await until(() => !f.root.querySelector('[data-cv-action=refresh]').disabled);
  assertCachedWork(f, prompt);
  const restoredInput = f.root.querySelector('[data-cv-field=prompt]');
  assert.equal(f.dom.window.document.activeElement, restoredInput);
  assert.equal(restoredInput.selectionStart, 4);
  assert.equal(restoredInput.selectionEnd, 14);
  assert.equal(JSON.parse(f.store.get(storageKey)).draft.prompt, prompt);
});

test('returning to archived multi-clip work restores its read-only media before environment revalidation without rewriting the work', async t => {
  const f = await fixture(t, { archived: true });
  const names = () => [...f.root.querySelectorAll('[data-cv-archive-items] [data-cv-action=archive-clip]')].map(button => button.textContent.trim());
  assert.equal(f.root.querySelector('.cv-workspace').dataset.view, 'single');
  assert.equal(f.root.querySelector('.cv-workspace').dataset.videoReadonly, 'true');
  assert.deepEqual(names(), ['Boat opening', 'Boat ending']);
  f.hold(call => call.url === '/api/comfy/environments');
  f.remount();
  assert.equal(f.root.querySelector('.cv-workspace').dataset.view, 'single');
  assert.equal(f.root.querySelector('.cv-workspace').dataset.videoReadonly, 'true');
  assert.equal(f.root.querySelector('[data-cv-archive]').hidden, false);
  assert.equal(f.root.querySelector('.cv-form').hidden, true);
  assert.deepEqual(names(), ['Boat opening', 'Boat ending'], 'Saved media order must paint without waiting for a live environment response.');
  assert.equal(f.root.querySelector('[data-cv-action=archive-play]').hidden, false);
  assert.equal(f.root.querySelector('[data-cv-action=duplicate-clip]'), null);
  assert.equal(f.root.querySelector('[data-cv-timeline]'), null);
  assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false);
  f.clearHolds(); f.gates.forEach(gate => f.release(gate));
  await until(() => f.root.querySelector('[data-cv-action=new-project]')?.disabled === false);
  assert.deepEqual(f.project(), f.initialProject);
  assert.equal(f.calls.some(call => call.url.endsWith('/save')), false);
});

test('archived multi-output selection keeps its file index, pinned media and trim when updated job details arrive', async t => {
  const f = await fixture(t,{archived:true,secondOutput:true,pollMs:25});
  const pinned = f.project().timeline[1], retained = structuredClone(f.project());
  f.root.querySelector('[data-cv-action=archive-clip][data-value=clip-2]').click();
  assert.equal(f.root.querySelector('.cv-stage video').getAttribute('src'),pinned.sourceInfo.url);
  const latest = structuredClone(f.project().scenes[0].candidates[0]);
  latest.delivery={status:'complete',downloadFormat:'webm'};
  latest.files=latest.files.map((file,index)=>({...file,url:'/api/comfy/environments/origin/files/take-1/current-'+index+'.mp4'}));
  const before = f.calls.filter(call=>call.url.endsWith('/video/jobs/take-1')).length;
  f.setOverride(call=>call.url.endsWith('/video/jobs') ? Response.json({items:[latest]}) : call.url.endsWith('/video/jobs/take-1') ? Response.json(latest) : undefined);
  Object.defineProperty(f.dom.window.document,'hidden',{configurable:true,value:false});
  await until(()=>f.calls.filter(call=>call.url.endsWith('/video/jobs/take-1')).length>before);
  await pause(30);
  assert.equal(f.root.querySelector('[data-cv-action=archive-clip][aria-pressed=true]').dataset.value,'clip-2');
  assert.equal(f.root.querySelector('.cv-stage video').getAttribute('src'),pinned.sourceInfo.url);
  assert.equal(f.root.querySelector('[data-cv-preview-name]').textContent,'Boat ending');
  assert.deepEqual(f.project(),retained);
  assert.equal(f.calls.some(call=>call.url.endsWith('/save')),false);
});

function assertCachedWork(f, prompt) {
  assert.equal(f.root.querySelector('[data-cv-field=prompt]')?.value, prompt);
  assert.equal(f.root.querySelector('[data-cv-source-role=first] img')?.getAttribute('src'), source.url);
  assert.equal(f.root.querySelector('.cv-stage video')?.getAttribute('src'), '/api/comfy/environments/origin/files/take-1/boat.mp4');
  assert.equal(f.root.querySelector('.composer-work-tab-button[aria-selected=true]')?.textContent.trim(), 'Paper boat work');
  assert.equal(f.root.querySelector('.cv-editing-grid').hidden, false);
  assert.equal(f.root.querySelector('.cv-media-bin'), null);
  assert.equal(f.root.querySelector('.cv-timeline'), null);
  assert.equal(f.root.querySelector('.cv-workspace').dataset.view, 'single');
  assert.equal(f.root.querySelector('.cv-workspace').dataset.videoReadonly, 'false');
  assert.equal(f.root.querySelector('[data-cv-empty-workspace]').hidden, true);
}

test('returning to an open video work paints its cached form, source, result and layout before network refresh', async t => {
  const f = await fixture(t), prompt = 'Keep this unsaved motion while I visit Assets.';
  f.input(prompt);
  f.hold(call => call.url === '/api/comfy/environments' || call.url.endsWith('/video/catalog') || call.url.endsWith('/video/jobs'));
  f.remount();
  assertCachedWork(f, prompt);
  assert.equal(f.root.querySelector('button[type=submit]').disabled, true, 'Cached readiness cannot admit generation before live revalidation.');
  const environmentGate = f.gates.find(gate => gate.call.url === '/api/comfy/environments');
  assert.ok(environmentGate);
  f.release(environmentGate);
  await until(() => f.gates.some(gate => gate.call.url.endsWith('/video/catalog')));
  assertCachedWork(f, prompt);
  f.release(f.gates.find(gate => gate.call.url.endsWith('/video/catalog')));
  await until(() => f.gates.some(gate => gate.call.url.endsWith('/video/jobs')));
  assertCachedWork(f, prompt);
  f.clearHolds(); f.gates.forEach(gate => f.release(gate));
  await until(() => !f.root.querySelector('[data-cv-action=refresh]').disabled);
  assertCachedWork(f, prompt);
  assert.equal(JSON.parse(f.store.get(storageKey)).draft.prompt, prompt);
  assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false);
});

test('a catalog reply from an abandoned return cannot overwrite the newer mount or its authoring state', async t => {
  const f = await fixture(t), held = deferred(); let oldCall;
  f.setOverride(call => { if (call.url.endsWith('/video/catalog') && !oldCall) { oldCall = call; return held.promise; } });
  f.remount();
  await until(() => oldCall);
  assertCachedWork(f, 'The paper boat drifts across the pond.');
  f.setOverride(call => call.url.endsWith('/video/catalog') ? Response.json({ recipes: [{ ...recipe, name: 'Current engine recipe' }] }) : undefined);
  f.remount();
  await until(() => !f.root.querySelector('[data-cv-action=refresh]').disabled);
  f.input('The currently mounted boat turns left.');
  held.resolve(Response.json({ recipes: [{ ...recipe, name: 'Obsolete engine recipe' }] }));
  await pause(25);
  assert.equal(oldCall.signal.aborted, true);
  assertCachedWork(f, 'The currently mounted boat turns left.');
  assert.match(f.root.querySelector('[data-cv-field=recipeId]').textContent, /Current engine recipe/);
  assert.doesNotMatch(f.root.querySelector('[data-cv-field=recipeId]').textContent, /Obsolete engine recipe/);
  assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false);
});

test('return refresh keeps an active video run on its owner when the app default changes', async t => {
  const f = await fixture(t, { running: true });
  f.setEnvironments([
    { id: 'origin', name: 'Original engine', connection: 'connected', defaultForNewWork: false, executionBinding: binding('origin', 'installation-one') },
    { id: 'replacement', name: 'New engine', connection: 'connected', defaultForNewWork: true, executionBinding: binding('replacement', 'installation-two') },
  ]);
  const before = f.calls.length;
  f.remount();
  assert.equal(f.root.querySelector('[data-cv-field=prompt]')?.value, 'The paper boat drifts across the pond.');
  await until(() => !f.root.querySelector('[data-cv-action=refresh]').disabled);
  const saved = JSON.parse(f.store.get(storageKey));
  assert.equal(saved.generationEnvironmentId, 'origin');
  assert.deepEqual(saved.executionBinding, binding('origin', 'installation-one'));
  const catalogRequests = f.calls.slice(before).filter(call => call.url.endsWith('/video/catalog'));
  assert.ok(catalogRequests.length);
  assert.equal(catalogRequests.every(call => call.url === '/api/comfy/environments/origin/video/catalog'), true);
  f.root.querySelector('[data-cv-action=stop-project]').click();
  await until(() => f.calls.some(call => call.url.endsWith('/stop')));
  assert.equal(f.calls.find(call => call.url.endsWith('/stop')).url, '/api/comfy/environments/origin/video/projects/project-1/stop');
  assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false);
});
