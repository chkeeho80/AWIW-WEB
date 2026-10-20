import test from 'node:test';
import { decodeDirectorPackedFixture, directorOpeningIntentFixtureReply } from './helpers/director-opening-criteria-fixture.mjs';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { prepareDirectorReference } from '../backend/director-reference-analysis.mjs';
import { prepareDirectorOpeningDetailImages, validateDirectorOpeningDetailProof } from '../backend/director-opening-detail-images.mjs';
import { createDirectorProduction, directorMaterialTasks } from '../backend/director-production.mjs';
import { createDirectorMaterialInspector } from '../backend/director-materials-inspector.mjs';
import { createDirectorMaterialReferenceAdapter } from '../backend/director-materials-reference.mjs';
import { createDirectorOpeningDepictionRevision } from '../backend/director-opening-depiction-revision.mjs';
import { compileImageWorkflow, listImageRecipes } from '../backend/comfy-image-workflow.mjs';
import { imageFixtureSchemas, imageFixtureSnapshot } from './helpers/comfy-image-fixture.mjs';
import { directorMaterialState, DIRECTOR_OPENING_INSPECTION_VERSION } from '../backend/director-materials.mjs';
import { resolveDirectorProductionExecution } from '../src/composer-director-execution.js';
import { directorContinuityStateDigest, directorStructuredShotPrompt, directorPromptProvenance, directorTimelineProvenance } from '../backend/director-shot-contract.mjs';
import { directorOpeningRequirementContext, directorCompiledOpeningStill, directorOpeningPictureContext } from '../backend/director-opening-requirements.mjs';
import { directorTimelineAuthorityDigest } from '../backend/director-plan.mjs';
import { directorGeneratedStoryScriptDigest } from '../backend/director-story.mjs';
import { normalizeDirectorShotSchedule, normalizeDirectorShotTimeline } from '../backend/director-shot-timeline.mjs';

const nativeOpeningPrefix = 'Create one complete cinematic scene image across the whole frame. The current scene description determines its physical body pose, gaze, contact, camera framing, light and weather. ';

async function intentPixelRequest(args, candidateBuffer, sourceId) {
  const content = args.messages[1].content;
  assert.ok(Array.isArray(content), 'Direct intent comparison receives candidate pixels with the complete source.');
  const text = content.filter(part => part.type === 'text'), images = content.filter(part => part.type === 'image_url');
  assert.equal(text.length, 1);
  const input = JSON.parse(text[0].text), proof = input.observedEvidence.clarification?.visualProof;
  assert.equal(images.length, proof ? 5 : 1, 'Only the exact candidate full view and its four derived details may enter semantic review; canonical pixels cannot supplement it.');
  const candidate = await prepareDirectorReference(async () => ({ buffer: candidateBuffer }), 'fixture-owner', { id: 'owned-candidate', sourceId });
  assert.equal(images[0].image_url.url, candidate.dataUrl, 'The first view remains the exact owned candidate, never a canonical reference.');
  if (proof) {
    const detail = await prepareDirectorOpeningDetailImages(candidateBuffer, { sourceId, sourceHash: candidate.sha256, fullDataUrl: candidate.dataUrl });
    assert.deepEqual(images.map(part => part.image_url.url), detail.dataUrls, 'Every added view is an exact ordered crop of the same immutable candidate bytes.');
    assert.deepEqual(proof, detail.proof, 'Original source identity/hash, oriented coordinates and view hashes are exact candidate provenance.');
    validateDirectorOpeningDetailProof(proof, { sourceId, sourceHash: candidate.sha256 }, images.map(part => part.image_url.url));
  }
  assert.equal(args.modelId, 'analyst'); assert.equal(args.samplingProfile, 'grounded');
  return { input, imageUrl: images[0].image_url.url };
}

function project() {
  return { id: 'director-one', name: 'The lost ticket', environmentId: 'authoring', modelId: 'writer', recipeId: 'minimax-h3-ref2va', targetSeconds: 60, videoSettings: { width: 512, height: 768 },
    references: [], story: { id: 'story-one', status: 'confirmed', synopsis: 'Mara finds a lost ticket in a station.',
      characters: [{ id: 'mara', name: 'Mara', appearance: 'A red coat', imagePrompt: 'A full-body portrait of Mara in a red coat.', referenceIds: [] }],
      locations: [{ id: 'station', name: 'Station', description: 'A quiet station', imagePrompt: 'A quiet station with a clock.', referenceIds: [] }] },
    plan: { shots: [{ id: 'find', characterIds: ['mara'], locationId: 'station', startState: 'Mara stands beside a ticket lying on the floor.', action: 'Mara picks up the ticket.', endState: 'Mara holds the ticket.', prompt: 'Mara picks up a ticket.', referenceIds: [] }] } };
}
function fixture(overrides = {}) {
  const calls = [], updates = []; let count = 0;
  const images = {
    catalog: async () => ({ recipes: [{ id: 'krea2', available: true, defaults: { width: 1024, height: 1024, steps: 8, cfg: 1 }, modelFields: {} }] }),
    prepare: async (env, body) => { calls.push(['prepare', env, body]); return body; },
    generate: async (env, body) => { calls.push(['image', env, body]); const promptId = 'image-' + ++count; return { prompt_id: promptId, job: { promptId } }; },
    getJob: async (env, id) => ({ promptId: id, status: 'complete', files: [{ filename: id + '.png' }], startedAt: '2026-10-07T00:00:00Z', finishedAt: '2026-10-07T00:00:08Z' }),
    ...overrides.images,
  };
  const music = {
    catalog: async () => ({ recipes: [{ id: 'yue2', ready: true, defaults: { checkpoint: 'yue2.safetensors', maxDuration: 120, steps: 32 } }] }),
    prepare: async (env, body) => { calls.push(['music-prepare', env, body]); return body; },
    generate: async (env, body) => { calls.push(['music', env, body]); return { prompt_id: 'music-one', job: { promptId: 'music-one' } }; },
    getJob: async () => ({ status: 'complete', files: [{ filename: 'score.flac' }] }), ...overrides.music,
  };
  const service = createDirectorProduction({ images, music, conditionedImages: overrides.conditionedImages, materialInspector: overrides.materialInspector,
    openingDepictionRevision: Object.hasOwn(overrides, 'openingDepictionRevision') ? overrides.openingDepictionRevision : {
      // The controlled synthetic answer comes from this fixture's known target;
      // actual model language must not receive that archived picture proposal.
      compose: args => openingRevisionFixture({ depiction: args.picture.firstPicture.text }).port.compose(args),
      revise: args => openingRevisionFixture({ depiction: args.picture.firstPicture.text }).port.revise(args) },
    prepareMaterialInspection: overrides.prepareMaterialInspection, pollMs: 0,
    sources: { source: async (env, body) => { calls.push(['source', env, body]); return { id: body.promptId, url: '/image' }; },
      clone: async (from, id, to) => { calls.push(['clone', from, id, to]); return { id: to + '-' + id, url: '/owned-image' }; }, ...overrides.sources },
    importSoundtrack: async (...args) => { calls.push(['soundtrack', ...args]); return { source: { kind: 'upload', uploadId: 'score' }, revision: 'a'.repeat(64), duration: 42, url: '/audio', filename: 'score.flac' }; },
    cancelJob: async (...args) => calls.push(['cancel', ...args]) });
  const run = (p, body, options = {}) => service.start(p, body, { onUpdate: async value => updates.push(structuredClone(value)), ...options });
  return { service, calls, updates, run };
}

function openingDepictionReply(openingState = 'One woman in a red coat stands beside the sea at dusk, facing the water with both hands at her sides.') {
  return { cameraPlacement: 'The camera frames the complete source-owned first instant.',
    sceneArrangement: 'The current location and visible source subjects share one coherent physical space.', openingState };
}
const renderedDepiction = raw => [raw.cameraPlacement, raw.sceneArrangement, raw.openingState].join(' ');
function openingRevisionFixture({ depiction = 'One woman in a red coat stands beside the sea at dusk, facing the water with both hands at her sides.', generate } = {}) {
  const calls = [];
  const raw = openingDepictionReply(depiction);
  const port = createDirectorOpeningDepictionRevision({ runtime: { generate: async args => {
    calls.push(structuredClone({ ...args, signal: undefined })); return generate ? generate(args) : structuredClone(raw);
  } }, modelState: async () => ({ ready: true, models: [
    { id: 'writer', name: 'Selected fixture writer', provider: 'managed', installed: true, available: true, context: 8192 },
  ] }) });
  return { port, calls, raw, depiction: renderedDepiction(raw) };
}

function sequentialProject() {
  const p = project(), first = p.plan.shots[0];
  p.story.continuity = { version: 1, groups: [{ id: 'same-station', locationId: 'station', layout: 'A clock over the table.', axis: 'left-right', cameraSide: 'south', props: [] }] };
  p.plan.shots = [first, { ...structuredClone(first), id: 'carry', startState: 'Mara holds the ticket in her right hand.', action: 'Mara walks left with the ticket.', endState: 'Mara is at the gate with the ticket.' },
    { ...structuredClone(first), id: 'gate', startState: 'Mara is at the gate holding the ticket.', action: 'Mara checks the gate.', endState: 'Mara waits at the gate.' }];
  for (const [index, shot] of p.plan.shots.entries()) {
    shot.connection = index === 1 ? 'continue' : 'cut';
    const actor = { id: 'mara', position: index ? 'by the gate' : 'by the table', facing: 'screen left', travel: 'none', pose: index ? 'ticket held in right hand' : 'hands empty' };
    shot.continuity = { groupId: 'same-station', cameraSide: 'south', start: { actors: [actor], props: [] }, end: { actors: [structuredClone(actor)], props: [] }, transitionReason: '' };
    shot.continuity.stateDigest = directorContinuityStateDigest(shot);
    const authored = shot.prompt; shot.prompt = directorStructuredShotPrompt(shot, p.story); shot.promptProvenance = directorPromptProvenance(authored, shot.prompt);
  }
  return p;
}
const passedMaterialInspector = { preflight: async () => ({}), inspect: async () => ({ passed: true, issues: [], sourceHash: 'synthetic-owned-image', inspectionVersion: DIRECTOR_OPENING_INSPECTION_VERSION }) };
const displayedEndpoint = (p, current = 'gate', promptId = 'passed-carry') => ({ version: 1, ownerId: p.id, storyId: p.story.id, shotId: current, previousShotId: current === 'carry' ? 'find' : 'carry', promptId,
  fileIndex: 0, sourceEnvironmentId: 'running', sourceRevision: 'a'.repeat(64), trimStart: 0, trimEnd: 10, time: 239 / 24, sourceHash: 'b'.repeat(64), source: { id: 'actual-' + promptId, environmentId: p.environmentId, width: 512, height: 768 } });

test('automatic material preparation is just in time: canonical images and first opening only, continuation needs no independent still', async () => {
  const f = fixture({ materialInspector: passedMaterialInspector }), p = sequentialProject();
  Object.assign(p, await f.run(p, { action: 'images', sequential: true, shotIds: ['find'] }));
  assert.deepEqual(p.production.tasks.map(task => [task.kind, task.shotId]), [['character', ''], ['location', ''], ['opening', 'find']]);
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 3);
  assert.deepEqual(p.materials.artifacts.filter(item => item.kind === 'opening').map(item => item.shotId), ['find']);
  const originals = structuredClone(p.materials.artifacts);
  Object.assign(p, await f.run(p, { action: 'images', sequential: true, shotIds: ['carry'] }));
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 3, 'A continuation admits existing canonical images without generating a reset pose.');
  assert.deepEqual(p.materials.artifacts, originals);
  assert.ok(directorMaterialState(p).readyShotIds.includes('carry'));
  assert.ok(directorMaterialState(p).missingShotIds.includes('gate'));
});

test('automatic production preflights exact requested task IDs and defers future opening budgets until their shot is prepared', async () => {
  const scopes = [], f = fixture({ materialInspector: { ...passedMaterialInspector, preflight: async (p, environmentId, options) => {
    assert.equal(environmentId, p.environmentId); assert.equal(p.materials.verificationRequired, true);
    scopes.push(structuredClone(options.taskIds));
  } } }), p = sequentialProject();
  const first = directorMaterialTasks({ ...p, materials: { sequential: true, verificationRequired: true, artifacts: [] } }, { includeComplete: true, shotIds: ['find'] });
  Object.assign(p, await f.run(p, { action: 'images', sequential: true, shotIds: ['find'] }));
  assert.deepEqual(scopes[0], first.map(task => task.id));
  assert.deepEqual(p.production.tasks.map(task => task.id), scopes[0]);
  assert.equal(scopes[0].some(id => directorMaterialTasks(p, { includeComplete: true }).some(task => task.id === id && task.shotId === 'gate')), false);
  p.execution = { shots: [{ id: 'carry', status: 'complete', promptId: 'passed-carry' }] };
  Object.assign(p, await f.run(p, { action: 'images', sequential: true, shotIds: ['gate'] }, { previousEndpoint: displayedEndpoint(p) }));
  assert.equal(scopes.length, 2); assert.deepEqual(scopes[1], p.production.tasks.map(task => task.id));
  assert.deepEqual(p.production.tasks.map(task => [task.kind, task.shotId]), [['character', ''], ['location', ''], ['opening', 'gate']]);
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 4, 'Previously passed canonical material survives while the new opening is admitted at its own step.');
});

test('a later automatic cut uses the actual passed displayed endpoint, preserves canonical pixels, and invalidates its still after the prior take changes', async () => {
  const references = [], f = fixture({ materialInspector: passedMaterialInspector, conditionedImages: {
    catalog: async () => ({ available: true, supportsReferences: true, maxReferenceImages: 2 }),
    prepare: async () => ({ profileId: 'reference', workingCanvasFit: 'cover' }),
    generate: async (_, request) => { references.push(structuredClone(request)); return { prompt_id: 'conditioned-' + references.length }; },
    getJob: async (_, promptId) => ({ promptId, status: 'complete', files: [{ filename: promptId + '.png' }] }),
  } }), p = sequentialProject();
  Object.assign(p, await f.run(p, { action: 'images', sequential: true, shotIds: ['find'] }));
  const originals = structuredClone(p.materials.artifacts), submissions = f.calls.filter(call => call[0] === 'image').length;
  await assert.rejects(f.run(p, { action: 'images', sequential: true, shotIds: ['gate'] }), { code: 'director_material_endpoint_required' });
  assert.equal(f.calls.filter(call => call[0] === 'image').length, submissions);
  p.execution = { shots: [{ id: 'carry', status: 'complete', promptId: 'passed-carry' }] };
  const endpoint = displayedEndpoint(p);
  Object.assign(p, await f.run(p, { action: 'images', sequential: true, shotIds: ['gate'] }, { previousEndpoint: endpoint }));
  const actual = references.at(-1), opening = p.materials.artifacts.find(item => item.kind === 'opening' && item.shotId === 'gate');
  assert.deepEqual(actual.references.map(item => item.sourceId), [originals.find(item => item.kind === 'character').sourceId, originals.find(item => item.kind === 'location').sourceId, endpoint.source.id]);
  assert.match(actual.settings.prompt, /ACTUAL DISPLAYED SCENE CANVAS/); assert.doesNotMatch(actual.settings.prompt, /previous planned still|not a video endpoint/);
  assert.ok(actual.settings.prompt.includes(p.plan.shots[2].startState));
  assert.equal(actual.references.some(item => item.sourceId === originals.find(item => item.kind === 'opening').sourceId), false);
  const catalog = await f.service.catalog(p);
  assert.equal(catalog.openingImages.planError, undefined); assert.equal(catalog.openingImages.perShot.find(item => item.shotId === 'gate').dependencyCount, 3);
  Object.assign(p, await f.run(p, { action: 'images', sequential: true, shotIds: ['gate'] }, { previousEndpoint: endpoint }));
  assert.equal(references.length, 2, 'The identical actual endpoint reuses the already inspected cut opening.');
  p.execution.shots[0].promptId = 'new-passed-carry';
  Object.assign(p, await f.run(p, { action: 'images', sequential: true, shotIds: ['gate'] }, { previousEndpoint: displayedEndpoint(p, 'gate', 'new-passed-carry') }));
  assert.equal(references.length, 3);
  assert.ok(p.materials.artifacts.some(item => item.id === opening.id), 'Prior images remain reviewable instead of being erased.');
  assert.notEqual(p.plan.shots[2].sourceId, opening.sourceId);
  assert.ok(originals.every(item => p.materials.artifacts.some(saved => saved.id === item.id)));
});

test('automatic cut preparation rejects wrong ownership, stale take or unverified state before native image work', async () => {
  const f = fixture({ materialInspector: passedMaterialInspector }), p = sequentialProject();
  p.execution = { shots: [{ id: 'carry', status: 'complete', promptId: 'passed-carry' }] };
  for (const patch of [{ ownerId: 'another-director' }, { storyId: 'another-story' }, { promptId: 'stale-take' }, { sourceRevision: 'unknown' }, { source: { id: 'pixels', environmentId: 'another-owner' } }])
    await assert.rejects(f.run(p, { action: 'images', sequential: true, shotIds: ['gate'] }, { previousEndpoint: { ...displayedEndpoint(p), ...patch } }), { code: 'director_material_endpoint_invalid' });
  p.execution.shots[0].status = 'failed';
  await assert.rejects(f.run(p, { action: 'images', sequential: true, shotIds: ['gate'] }, { previousEndpoint: displayedEndpoint(p) }), { code: 'director_material_endpoint_invalid' });
  assert.equal(f.calls.length, 0);
});

test('material preparation preflights the whole film, owns canonical images and assigns only its opening still to the shot', async () => {
  const f = fixture(), p = project();
  const result = await f.run(p, { action: 'images', executionEnvironmentId: 'running', imageSettings: { recipeId: 'krea2' } });
  assert.deepEqual(f.calls.slice(0, 4).map(call => call[0]), ['prepare', 'prepare', 'prepare', 'image']);
  assert.equal(result.production.status, 'complete');
  assert.equal(result.materials.artifacts.length, 3);
  assert.ok(result.materials.artifacts.every(reference => reference.sourceId.startsWith('authoring-')));
  assert.equal(result.references, undefined); assert.equal(result.story, undefined);
  assert.equal(result.plan.shots[0].referenceIds.length, 0);
  assert.equal(result.plan.shots[0].generatedReferenceIds.length, 3);
  assert.equal(result.plan.shots[0].sourceId, result.materials.artifacts.find(item => item.kind === 'opening').sourceId);
  assert.equal(result.plan.shots[0].prompt, p.plan.shots[0].prompt);
  assert.equal(p.references.length, 0);
  const submission = f.updates.find(update => update.state.tasks[0]?.status === 'submitting');
  assert.equal(submission.state.tasks[0].promptId, null);
});

test('every canonical and opening image compiles through the actual Image workflow and is saved in its materials folder', async () => {
  const schemas = imageFixtureSchemas(), snapshot = imageFixtureSnapshot(), compiled = [];
  const f = fixture({ images: {
    catalog: async () => ({ recipes: listImageRecipes(snapshot, schemas) }),
    prepare: async (environmentId, { settings }) => {
      const workflow = compileImageWorkflow({ settings, schemas, snapshot }); compiled.push(workflow); return workflow;
    },
  } });
  await f.run(project(), { action: 'images', imageSettings: { recipeId: 'krea2-turbo' } });
  assert.equal(compiled.length, 3);
  assert.ok(compiled.every(item => item.settings.output.subfolder === 'AWIW/Director/Materials'));
  assert.ok(compiled.every(item => Object.values(item.prompt).some(node => node.class_type === 'Anythingwhatiwant_GenerationArchive' && node.inputs.filename_prefix.startsWith('AWIW/Director/Materials/'))));
});

test('completed materials are committed before a later native failure', async () => {
  const f = fixture({ images: { generate: async (env, body) => {
    if (/CANONICAL LOCATION/.test(body.settings.prompt)) throw new Error('Native submit disconnected');
    return { prompt_id: 'first-image', job: { promptId: 'first-image' } };
  } } });
  await assert.rejects(f.run(project(), { action: 'images', imageSettings: { recipeId: 'krea2' } }), /disconnected/);
  const saved = f.updates.find(update => update.result?.materials?.artifacts.length === 1);
  assert.ok(saved);
  assert.equal(f.updates.at(-1).state.tasks[0].status, 'complete');
  assert.equal(f.updates.at(-1).state.tasks[1].status, 'unknown');
});

test('unacknowledged prior material submission blocks duplicate GPU work', async () => {
  const f = fixture(), p = project(); p.production = { action: 'images', storyId: p.story.id, tasks: [{ status: 'unknown', promptId: null }] };
  await assert.rejects(f.run(p, { action: 'images' }), error => error.code === 'director_material_submission_unknown');
  assert.equal(f.calls.length, 0);
  assert.equal(f.updates.length, 0);
});

test('only complete current film materials need no image engine; inspiration references alone are insufficient', async () => {
  const p = project(), generated = await fixture().run(p, { action: 'images' }); Object.assign(p, generated);
  const f = fixture({ images: { catalog: async () => { throw new Error('Offline'); } } });
  const result = await f.run(p, { action: 'images' });
  assert.equal(result.production.status, 'complete'); assert.equal(f.calls.length, 0);
});

test('switching to music cannot hide an unresolved image submission from the next material request', async () => {
  const f = fixture(), p = project();
  p.productionHistory = [{ action: 'images', storyId: p.story.id, tasks: [{ status: 'unknown', promptId: null }] }];
  p.production = { action: 'music', storyId: p.story.id, status: 'complete', tasks: [{ status: 'complete', promptId: 'music-one' }] };
  await assert.rejects(f.run(p, { action: 'images' }), error => error.code === 'director_material_submission_unknown');
  assert.equal(f.calls.length, 0); assert.equal(f.updates.length, 0);
});

test('inspiration images never substitute for canonical film images or a composed shot opening', () => {
  const p = project(); p.references.push({ id: 'ref-mara', role: 'character' }); p.story.characters[0].referenceIds = ['ref-mara'];
  assert.deepEqual(directorMaterialTasks(p).map(task => task.kind), ['character', 'location', 'opening']);
});

test('a prop reference cannot make an invented character or location look ready for production', () => {
  const p = project(); p.references = [{ id: 'red-cup', role: 'prop' }];
  p.story.characters[0].referenceIds = ['red-cup']; p.story.locations[0].referenceIds = ['red-cup'];
  assert.deepEqual(directorMaterialTasks(p).map(task => task.role), ['character', 'location', 'prop']);
});

test('soundtrack generation passes film length, imports actual audio and keeps original dialogue volume', async () => {
  const f = fixture(); const result = await f.run(project(), { action: 'music', executionEnvironmentId: 'running', musicSettings: { recipeId: 'yue2', style: 'A quiet orchestral score' } });
  const submission = f.calls.find(call => call[0] === 'music');
  assert.equal(submission[2].settings.maxDuration, 60);
  assert.deepEqual(f.calls.find(call => call[0] === 'soundtrack').slice(1), ['running', 'music-one', 0, 'authoring']);
  assert.equal(result.music.duration, 42);
  assert.equal(result.music.audioTrack.trimEnd, 42);
  assert.equal(result.music.audioTrack.originalVolumeDb, 0);
  assert.equal(result.music.audioTrack.volumeDb, -18);
});

test('canceling preparation cancels only the acknowledged owned job', async () => {
  const controller = new AbortController(), f = fixture({ images: { getJob: async () => { controller.abort(); return { status: 'running', files: [] }; } } });
  await assert.rejects(f.run(project(), { action: 'images' }, { signal: controller.signal }), { name: 'AbortError' });
  assert.deepEqual(f.calls.find(call => call[0] === 'cancel').slice(1), ['authoring', 'image-1']);
  assert.equal(f.updates.at(-1).state.status, 'canceled');
});

test('a soundtrack and its completed receipt are committed together even when cancellation arrives at completion', async () => {
  const controller = new AbortController(), f = fixture(), updates = [];
  const result = await f.run(project(), { action: 'music' }, { signal: controller.signal, onUpdate: async value => {
    updates.push(structuredClone(value));
    if (value.state.status === 'complete') controller.abort();
  } });
  const completed = updates.find(value => value.state.status === 'complete');
  assert.equal(completed.result.music.source.uploadId, 'score');
  assert.equal(result.production.status, 'complete');
  assert.equal(result.music.source.uploadId, 'score');
  assert.equal(f.calls.filter(call => call[0] === 'music').length, 1);
});

test('canceling at an image artifact commit preserves the canonical film artifact without rewriting story inspiration', async () => {
  const controller = new AbortController(), f = fixture(), updates = [];
  await assert.rejects(f.run(project(), { action: 'images' }, { signal: controller.signal, onUpdate: async value => {
    updates.push(structuredClone(value));
    if (value.state.tasks.some(task => task.status === 'complete')) controller.abort();
  } }), { name: 'AbortError' });
  const completed = updates.find(value => value.state.tasks.some(task => task.status === 'complete'));
  assert.equal(completed.result.materials.artifacts.length, 1);
  assert.equal(completed.result.story, undefined); assert.equal(completed.result.references, undefined);
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 1);
});

test('failed later preflight submits no earlier native jobs', async () => {
  const f = fixture({ images: { prepare: async (env, body) => { if (/CANONICAL LOCATION/.test(body.settings.prompt)) throw new Error('Missing VAE'); } } });
  await assert.rejects(f.run(project(), { action: 'images' }), /Missing VAE/);
  assert.ok(!f.calls.some(call => call[0] === 'image'));
});

test('cached film images reuse native jobs, opening edits replace only that still, and explicit regeneration keeps previous versions', async () => {
  const f = fixture(), p = project(), originals = structuredClone(p.references);
  Object.assign(p, await f.run(p, { action: 'images' }));
  const first = structuredClone(p.materials.artifacts), firstOpening = first.find(item => item.kind === 'opening');
  Object.assign(p, await f.run(p, { action: 'images' }));
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 3);
  assert.equal(p.materials.artifacts.length, 3);
  p.plan.shots[0].startState += ' The ticket faces the camera.';
  Object.assign(p, await f.run(p, { action: 'images' }));
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 4);
  assert.equal(p.materials.artifacts.length, 4);
  assert.notEqual(p.plan.shots[0].sourceId, firstOpening.sourceId);
  assert.ok(first.filter(item => item.kind !== 'opening').every(item => p.plan.shots[0].generatedReferenceIds.includes(item.id)));
  Object.assign(p, await f.run(p, { action: 'images', regenerate: true }));
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 7);
  assert.equal(p.materials.artifacts.length, 7);
  assert.ok(first.every(item => p.materials.artifacts.some(saved => saved.id === item.id)));
  assert.ok(!first.some(item => p.plan.shots[0].generatedReferenceIds.includes(item.id)));
  assert.deepEqual(p.references, originals);
});

test('an acknowledged material job survives a transient polling failure without a second GPU submission', async () => {
  let disconnected = true; const reads = [];
  const f = fixture({ images: { getJob: async (environmentId, promptId) => {
    reads.push(promptId);
    if (disconnected) { disconnected = false; throw Error('Polling connection lost'); }
    return { promptId, status: 'complete', outputsFinalized: true, files: [{ filename: promptId + '.png' }] };
  } } }), p = project();
  await assert.rejects(f.run(p, { action: 'images' }), /Polling connection lost/);
  p.production = f.updates.at(-1).state;
  assert.equal(p.production.tasks[0].promptId, 'image-1');
  const result = await f.run(p, { action: 'images' });
  assert.equal(result.production.status, 'complete'); assert.equal(result.materials.artifacts.length, 3);
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 3, 'The retry imports the acknowledged first job and submits only the other two materials.');
  assert.equal(result.production.tasks[0].promptId, 'image-1');
  assert.equal(reads.filter(promptId => promptId === 'image-1').length, 3);
});

test('reference canvas fit changes invalidate a completed job while the identical current fit reuses its owned result', async () => {
  const p = project(), submissions = [], reads = [];
  let fit = 'contain';
  const f = fixture({ conditionedImages: {
    catalog: async () => ({ available: true, supportsReferences: true, maxReferenceImages: 2, profileId: 'same-reference-profile' }),
    prepare: async () => ({ profileId: 'same-reference-profile', workingCanvasFit: fit, steps: 20 }),
    generate: async (environmentId, request) => {
      const promptId = 'reference-' + (submissions.length + 1);
      submissions.push({ environmentId, promptId, request: structuredClone(request) });
      return { prompt_id: promptId, settings: { engine: 'reference-edit', steps: 20 } };
    },
    getJob: async (environmentId, promptId) => { reads.push(promptId); return { promptId, status: 'complete', outputsFinalized: true, files: [{ filename: promptId + '.png' }] }; },
  } });
  Object.assign(p, await f.run(p, { action: 'images' }));
  const containTask = structuredClone(p.production.tasks.find(task => task.kind === 'opening'));
  assert.equal(containTask.conditioningSettings.workingCanvasFit, 'contain'); assert.equal(submissions.length, 1);
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 2);
  // Lose only the artifact link, leaving the acknowledged complete native job
  // and exact canonical dependency identities available for job recovery.
  p.materials.artifacts = p.materials.artifacts.filter(artifact => artifact.kind !== 'opening');
  fit = 'cover'; const firstReadCount = reads.length;
  Object.assign(p, await f.run(p, { action: 'images' }));
  const coverTask = structuredClone(p.production.tasks.find(task => task.kind === 'opening'));
  const coverOpening = structuredClone(p.materials.artifacts.find(artifact => artifact.kind === 'opening'));
  assert.equal(submissions.length, 2, 'The completed contain job cannot supply the cover opening.');
  assert.deepEqual(reads.slice(firstReadCount), ['reference-2']);
  assert.equal(coverTask.conditioningSettings.workingCanvasFit, 'cover');
  assert.equal(coverTask.conditioningSettings.profileId, containTask.conditioningSettings.profileId);
  assert.equal(coverTask.fingerprint, containTask.fingerprint); assert.deepEqual(coverTask.dependencyIds, containTask.dependencyIds);
  assert.deepEqual(coverTask.settings, containTask.settings); assert.equal(coverTask.prompt, containTask.prompt);
  assert.notEqual(coverTask.jobSettingsFingerprint, containTask.jobSettingsFingerprint);
  assert.notEqual(coverTask.promptId, containTask.promptId); assert.equal(coverOpening.sourceId, 'reference-2');
  assert.deepEqual(submissions[1].request.references.map(reference => reference.id), submissions[0].request.references.map(reference => reference.id));
  p.materials.artifacts = p.materials.artifacts.filter(artifact => artifact.kind !== 'opening');
  const coverReadCount = reads.length;
  Object.assign(p, await f.run(p, { action: 'images' }));
  const reused = p.production.tasks.find(task => task.kind === 'opening');
  assert.equal(submissions.length, 2, 'An unchanged cover profile recovers its already completed job without another submission.');
  assert.deepEqual(reads.slice(coverReadCount), ['reference-2', 'reference-2']);
  assert.equal(reused.promptId, coverTask.promptId); assert.equal(reused.jobSettingsFingerprint, coverTask.jobSettingsFingerprint);
  assert.equal(p.materials.artifacts.find(artifact => artifact.kind === 'opening').sourceId, coverOpening.sourceId);
  assert.equal(p.production.status, 'complete'); assert.equal(f.calls.filter(call => call[0] === 'image').length, 2);
});

test('catalog discloses exact reference capacity before generation and unsupported openings retain honest text fallback provenance', async () => {
  const conditioned = [], capability = { available: true, supportsReferences: true, maxReferenceImages: 2, steps: 20,
    defaults: { steps: 20, cfg: 1, sampler: 'euler', scheduler: 'simple' }, reason: '' };
  const f = fixture({ conditionedImages: {
    catalog: async () => capability,
    prepare: async (environmentId, request) => { conditioned.push(['prepare', request]); return { ...capability.defaults, width: 512, height: 768, seed: 0 }; },
    generate: async (environmentId, request) => { conditioned.push(['generate', request]); return { prompt_id: 'edit-1', settings: { engine: 'reference-edit', steps: 20, crop: { width: 512, height: 768 } } }; },
    getJob: async () => ({ status: 'complete', outputsFinalized: true, files: [{ filename: 'edited.png' }], result: { id: 'edit-result' } }),
    resultSource: async () => ({ dataUrl: 'data:image/png;base64,finalized', name: 'Opening.png' }),
  }, sources: { source: async (environmentId, body) => body.dataUrl
    ? { id: 'composed-opening', width: 512, height: 768, url: '/opening' }
    : { id: body.promptId, width: 1024, height: 1024, url: '/canonical' } } }), p = project();
  p.story.characters.push({ id: 'eli', name: 'Eli', appearance: 'A gray jacket', referenceIds: [] });
  p.plan.shots.push({ ...structuredClone(p.plan.shots[0]), id: 'share', characterIds: ['mara', 'eli'], startState: 'Mara and Eli stand beside the ticket.' });
  const catalog = await f.service.catalog(p);
  assert.equal(catalog.openingImages.steps, 20); assert.equal(catalog.openingImages.maxReferenceImages, 2);
  assert.deepEqual(catalog.openingImages.perShot.map(item => [item.shotId, item.conditioning, item.dependencyCount]), [['find', 'reference', 2], ['share', 'text', 3]]);
  assert.match(catalog.openingImages.perShot[1].reason, /capacity/);
  assert.equal(conditioned.length, 0); assert.equal(f.calls.length, 0);
  const result = await f.run(p, { action: 'images' }), openings = result.materials.artifacts.filter(item => item.kind === 'opening');
  assert.equal(conditioned.filter(call => call[0] === 'generate').length, 1);
  assert.equal(conditioned.find(call => call[0] === 'generate')[1].references.length, 2);
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 4, 'Three canonical materials and the unsupported three-reference opening use the native text profile.');
  assert.deepEqual(openings.map(item => item.conditioning), ['reference', 'text']);
  assert.equal(openings[0].sourceId, 'composed-opening'); assert.equal(openings[0].width, 512); assert.equal(openings[0].height, 768);
  assert.equal(openings[0].provenance.settings.steps, 20); assert.equal(openings[0].provenance.conditioningSettings.steps, 20);
  assert.equal(openings[0].provenance.conditioningSettings.sampler, 'euler'); assert.equal(openings[0].provenance.settings.recipeId, undefined);
  assert.match(openings[1].conditioningReason, /cannot condition all cast and location/);
  assert.equal(openings[1].provenance.conditioningSettings, undefined);
});

const passInspection = source => ({ passed: true, description: 'The candidate pixels show the required identity, cast count and static state.', issues: [], repairPrompt: '',
  sourceId: source.id, sourceHash: 'pixels-' + source.id, inspectionVersion: DIRECTOR_OPENING_INSPECTION_VERSION, model: { id: 'selected-vision', provider: 'managed' } });

async function uncertainLocationProductionFixture({ failedLocationAttempts, cancelLocation = false } = {}) {
  const buffer = await sharp({ create: { width: 24, height: 32, channels: 3, background: '#708090' } }).png().toBuffer();
  const question = 'The two apparent animals may be repeated living bodies rather than one dog shown twice.';
  const correction = 'Render the unchanged empty station, preserving its clock and geometry; remove living figures and the extra sled.';
  const controller = new AbortController(), analystCalls = []; let current;
  const runtime = { generate: async args => {
    analystCalls.push({ kind: current.task.kind, attempt: current.attempt, args });
    const props = args.schema.properties, rejected = current.task.kind === 'location' && current.attempt <= failedLocationAttempts;
    if (props.uncertaintyScopes) return { visiblePeople: 0, visibleAnimals: 2, description: 'Two dogs and sleds occupy vertically stacked station scenes.',
      uncertaintyScopes: [{ index: 0, scope: 'living-cast', evidence: 'Both animal-shaped bodies are visible in the candidate.' }], additionalCastUncertainties: [] };
    if (props.visiblePeople) return { visiblePeople: current.task.kind === 'location' ? 0 : 1, visibleAnimals: rejected ? 2 : 0,
      description: rejected ? 'Two dogs and sleds occupy vertically stacked station scenes.' : 'Explicit synthetic fixture for the requested material.',
      uncertainties: rejected ? [question] : [], ...(props.framing ? { framing: 'waist-up' } : {}) };
    assert.ok(props.passed, 'this manual-state fixture needs only cast, scope and complete material comparison stages');
    if (cancelLocation && current.task.kind === 'location') controller.abort();
    return rejected ? { passed: false, description: 'Two dogs occupy a duplicated station set.',
      issues: [{ code: 'cast-count', message: 'The empty setting contains two visible animals.' }, { code: 'props', message: 'The duplicated sled is outside the requested set.' }], repairPrompt: correction }
      : { passed: true, description: 'Explicit mocked material comparison; these colored fixture pixels do not demonstrate native visual quality.', issues: [], repairPrompt: '' };
  } };
  const inspector = createDirectorMaterialInspector({ runtime,
    modelState: async () => ({ ready: true, models: [
      { id: 'analyst', name: 'Fixture analyst', provider: 'managed', installed: true, available: true, context: 16384, vision: { installed: true }, canAnalyze: true },
      { id: 'writer', name: 'Selected fixture writer', provider: 'managed', installed: true, available: true, context: 8192 },
    ] }),
    readSourceImage: async () => ({ buffer }) });
  const f = fixture({ materialInspector: { preflight: (...args) => inspector.preflight(...args), inspect: request => { current = request; return inspector.inspect(request); } } });
  return { ...f, analystCalls, controller, question, correction };
}

test('real material inspection sends a valid uncertain empty-location rejection into image repair and preserves its exact failed receipt', async () => {
  const f = await uncertainLocationProductionFixture({ failedLocationAttempts: 1 }), p = { ...project(), analysisModelId: 'analyst' }, before = structuredClone(p);
  const result = await f.run(p, { action: 'images', imageSettings: { generation: { seed: 15, steps: 8 } } });
  const location = result.production.tasks.find(task => task.kind === 'location'), first = location.attempts[0].inspection;
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 4); assert.equal(location.attempts.length, 2);
  assert.equal(first.passed, false); assert.deepEqual(first.issues.map(issue => issue.code), ['cast-count', 'props', 'uncertain']);
  assert.equal(first.repairPrompt, f.correction); assert.deepEqual(first.candidateCastGate.uncertainties, [f.question]);
  assert.deepEqual(first.candidateCastObservation.uncertainties, [f.question]);
  assert.equal(f.analystCalls.filter(call => call.kind === 'location' && call.attempt === 1 && call.args.schema.properties.passed).length, 1);
  assert.equal(location.attempts[1].inspection.passed, true);
  const canonical = result.materials.artifacts.find(item => item.kind === 'location');
  assert.equal(canonical.sourceId, location.attempts[1].sourceId); assert.notEqual(canonical.sourceId, location.attempts[0].sourceId);
  assert.ok(!result.materials.artifacts.some(item => item.sourceId === location.attempts[0].sourceId));
  const repaired = f.calls.filter(call => call[0] === 'image')[2][2].settings;
  assert.equal(repaired.generation.seed, 15 + 104729); assert.ok(repaired.prompt.includes(f.correction));
  assert.ok(f.updates.some(update => update.state.phase === 'repairing-materials'));
  assert.deepEqual(directorMaterialState({ ...p, ...result }).readyShotIds, ['find']); assert.deepEqual(p, before);
});

test('real uncertain location failures keep the three-image cap, prior canonical artifact and failed receipts without preparing the opening', async () => {
  const f = await uncertainLocationProductionFixture({ failedLocationAttempts: 3 }), p = { ...project(), analysisModelId: 'analyst' };
  await assert.rejects(f.run(p, { action: 'images' }), { code: 'director_material_verification_failed' });
  const failed = f.updates.at(-1), location = failed.state.tasks.find(task => task.kind === 'location');
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 4, 'one passed identity plus three rejected location images');
  assert.equal(failed.state.status, 'failed'); assert.equal(location.status, 'failed'); assert.equal(location.attempts.length, 3);
  for (const attempt of location.attempts) {
    assert.equal(attempt.inspection.passed, false); assert.equal(attempt.inspection.repairPrompt, f.correction);
    assert.deepEqual(attempt.inspection.candidateCastGate.uncertainties, [f.question]);
    assert.deepEqual(attempt.inspection.candidateCastObservation.uncertainties, [f.question]);
  }
  assert.equal(f.analystCalls.filter(call => call.kind === 'location' && call.args.schema.properties.passed).length, 3, 'one valid negative comparison for each image');
  assert.equal(failed.state.tasks.find(task => task.kind === 'opening').status, 'pending');
  const committed = f.updates.filter(update => update.result?.materials).at(-1).result.materials.artifacts;
  assert.deepEqual(committed.map(item => item.kind), ['character']);
});

test('cancellation during real uncertain location comparison stops before image repair and keeps the already committed identity', async () => {
  const f = await uncertainLocationProductionFixture({ failedLocationAttempts: 3, cancelLocation: true }), p = { ...project(), analysisModelId: 'analyst' };
  await assert.rejects(f.run(p, { action: 'images' }, { signal: f.controller.signal }), { name: 'AbortError' });
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 2); assert.equal(f.updates.at(-1).state.status, 'canceled');
  assert.equal(f.updates.at(-1).state.tasks.find(task => task.kind === 'opening').status, 'pending');
  assert.deepEqual(f.updates.filter(update => update.result?.materials).at(-1).result.materials.artifacts.map(item => item.kind), ['character']);
  assert.ok(!f.updates.some(update => update.state.phase === 'repairing-materials'));
});

test('the selected image analyst is admitted before any image preparation or GPU submission', async () => {
  const f = fixture({ materialInspector: { preflight: async () => { throw Object.assign(Error('Selected image projector missing'), { code: 'director_material_analysis_model_unavailable' }); } } });
  await assert.rejects(f.run(project(), { action: 'images' }), { code: 'director_material_analysis_model_unavailable' });
  assert.equal(f.calls.length, 0);
  assert.equal(f.updates.at(-1).state.status, 'failed');
  assert.match(f.updates.at(-1).state.error, /projector missing/);
});

test('new continuity materials cannot become ready without an actual image inspector port', async () => {
  const f = fixture(), p = project(); p.story.continuity = { version: 1, groups: [] };
  await assert.rejects(f.run(p, { action: 'images' }), { code: 'director_material_inspector_unavailable' });
  assert.equal(f.calls.length, 0);
});

test('failed location pixels are repaired without losing scoped facts and only the passed candidate becomes the canonical reference', async () => {
  const inspections = [], f = fixture({ materialInspector: { preflight: async () => ({ model: { id: 'selected-vision' } }), inspect: async request => {
    inspections.push(structuredClone({ ...request, signal: undefined }));
    return request.task.kind === 'location' && request.attempt === 1
      ? { passed: false, description: 'A person is sitting in the station.', issues: [{ code: 'cast-count', message: 'The supposedly empty station contains a person.' }], repairPrompt: 'Remove every person and animal. Preserve the station geometry and lighting.' }
      : passInspection(request.source);
  } } }), p = project();
  const result = await f.run(p, { action: 'images', imageSettings: { generation: { seed: 15, steps: 8 } } });
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 4);
  const task = result.production.tasks.find(item => item.kind === 'location'), location = result.materials.artifacts.find(item => item.kind === 'location');
  assert.equal(task.attempts.length, 2); assert.equal(task.attempts[0].inspection.passed, false); assert.equal(task.attempts[1].inspection.passed, true);
  assert.notEqual(task.attempts[0].sourceId, location.sourceId); assert.equal(task.attempts[1].sourceId, location.sourceId);
  assert.equal(location.inspection.taskFingerprint, location.fingerprint); assert.equal(result.materials.verificationRequired, true);
  const repair = f.calls.filter(call => call[0] === 'image')[2][2].settings;
  assert.ok(repair.prompt.startsWith(task.prompt + '\nVERIFIED CORRECTION: ')); assert.match(repair.prompt, /quiet station/); assert.match(repair.prompt, /Remove every person/);
  assert.equal(repair.generation.seed, 15 + 104729); assert.equal(location.provenance.settings.prompt, repair.prompt);
  assert.equal(inspections.find(item => item.task.kind === 'opening').references.find(item => item.kind === 'location').sourceId, location.sourceId);
  assert.deepEqual(directorMaterialState({ ...p, ...result }).readyShotIds, ['find']);
  assert.ok(f.updates.some(update => update.state.phase === 'inspecting-materials' && update.state.tasks.some(item => item.status === 'inspecting')));
  assert.ok(f.updates.some(update => update.state.phase === 'repairing-materials'));
  assert.deepEqual(p.references, []);
});

test('three failed visual candidates preserve actionable receipts and cannot silently pass or start subsequent materials', async () => {
  const f = fixture({ materialInspector: { preflight: async () => ({}), inspect: async () => ({ passed: false, description: 'The portrait shows two people.',
    issues: [{ code: 'cast-count', message: 'Two copies of Mara are visible instead of one.' }], repairPrompt: 'Show exactly one Mara; no second person or reflected copy.' }) } });
  await assert.rejects(f.run(project(), { action: 'images' }), error => error.code === 'director_material_verification_failed' && /after 3 attempts/.test(error.message));
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 3);
  assert.equal(f.updates.at(-1).state.tasks[0].status, 'failed');
  assert.equal(f.updates.at(-1).state.tasks[0].attempts.length, 3);
  assert.ok(f.updates.at(-1).state.tasks[0].attempts.every(item => item.inspection.passed === false));
  assert.equal(f.updates.at(-1).state.errorCode, 'director_material_verification_failed');
  assert.match(f.updates.at(-1).state.error, /Two copies/);
  assert.equal(f.updates.at(-1).state.tasks[1].status, 'pending');
  assert.ok(!f.updates.some(update => update.result?.materials?.artifacts?.length));
});

function stoppedOpeningProject() {
  const p = sequentialProject(); p.plan.shots = [p.plan.shots[0]];
  const shot = p.plan.shots[0];
  p.story.continuity.groups[0].layout = 'One room with curtains on the left wall and a mirror on the right wall.';
  shot.action = 'Mara stands still with both feet planted, then walks to the doorway.';
  shot.continuity.start.actors[0] = { id: 'mara', position: 'At the room center.', facing: 'Toward the camera.', travel: 'Stopped.', pose: 'Standing with both feet planted and hands at her sides.' };
  shot.continuity.end.actors[0] = { id: 'mara', position: 'At the doorway.', facing: 'Toward the doorway.', travel: 'Walking.', pose: 'Mid-stride.' };
  shot.camera = { shotSize: 'wide', angle: 'eye-level', movement: 'static', focusEntityId: 'mara', frameCast: { startIds: ['mara'], endIds: ['mara'] } };
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  shot.prompt = directorStructuredShotPrompt(shot, p.story); shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  return p;
}
function walkingOpeningFailure(source) {
  const correction = 'Correct the initial source posture to reflect the observed state: Mara is walking down a hallway with one foot forward and curtains on both left and right.';
  return { passed: false, description: 'Mara is walking down a hallway, one foot in front of the other.',
    issues: [{ code: 'current-state', message: 'The rejected image shows walking rather than the stopped opening pose.' }], repairPrompt: correction,
    sourceId: source.id, sourceHash: 'pixels-' + source.id, inspectionVersion: DIRECTOR_OPENING_INSPECTION_VERSION,
    candidateCastObservation: { visiblePeople: 1, visibleAnimals: 0, description: 'One clearly visible woman; a distant human-shaped shadow is unresolved.',
      uncertainties: ['A shadow near the doorway may be another person.'] },
    openingStateGate: { expectedMatch: false,
      actorStates: [{ id: 'mara', verdict: 'contradicts', position: 'In a hallway.', facing: 'Toward the camera.', pose: 'Walking with one foot forward.', hands: 'Hands at her sides.' }],
      propStates: [], repairPrompt: correction } };
}

function boundOpeningFailure(source) {
  const failure = walkingOpeningFailure(source), sourceHash = 'a'.repeat(64);
  return { ...failure, sourceHash, openingStateGate: { ...failure.openingStateGate, sourceId: source.id, sourceHash } };
}

function sourceGroundedOpeningProject() {
  const p = stoppedOpeningProject(), shot = p.plan.shots[0];
  const action = 'Mara stands by the sea at dusk, looking toward the water, with both hands at her sides. She then starts walking along the shore.';
  p.language = 'English';
  p.idea = 'Preserve the dusk atmosphere. 사용자 원문  그대로.';
  p.story.pipeline = 'narrative-first-v1'; p.story.script = action + '\n';
  shot.beatId = 'opening-source'; shot.action = action;
  p.story.storyboard = { sourceRanges: [{ eventId: shot.beatId, mode: 'temporal-source-coverage', startOffset: 0, endOffset: p.story.script.length, sourceText: p.story.script }] };
  // These disagreeing coordinates are automatic suggestions, not source.
  shot.continuity.start.actors[0].facing = 'Toward the camera.';
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  shot.prompt = directorStructuredShotPrompt(shot, p.story); shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  return p;
}

function compiledOpeningProject({ visibleIds = ['mara'], preexistingClara = false, shotSize = 'wide', sourceAction, laterSource = '', worldStillText, firstPicture } = {}) {
  const p = sourceGroundedOpeningProject(), shot = p.plan.shots[0], group = p.story.continuity.groups[0];
  if (sourceAction) { shot.action = sourceAction; p.story.script = sourceAction + '\n';
    Object.assign(p.story.storyboard.sourceRanges[0], { endOffset: p.story.script.length, sourceText: p.story.script }); }
  p.story.script += laterSource;
  p.story.characters.push({ id: 'clara', name: 'Clara', appearance: 'A white dress', imagePrompt: 'Clara in a white dress.', referenceIds: [] });
  if (preexistingClara) shot.characterIds.push('clara');
  group.props = [
    { id: 'coat', description: 'Mara red coat', initialState: { exists: true, location: 'Mara torso', ownerId: 'mara', visibility: 'visible' } },
    { id: 'future-dress', description: 'Clara white dress reserved for her later arrival', initialState: { exists: true, location: 'Clara torso', ownerId: 'clara', visibility: preexistingClara ? 'visible' : 'offscreen' } },
  ];
  shot.continuity.start.props = group.props.map(prop => ({ id: prop.id, ...structuredClone(prop.initialState) }));
  shot.continuity.end.props = structuredClone(shot.continuity.start.props);
  shot.continuity.stateDigest = directorContinuityStateDigest(shot); shot.duration = 10;
  const range = p.story.storyboard.sourceRanges[0]; range.shotId = shot.id; range.startFraction = 0; range.endFraction = 1;
  const actor = { presence: 'in-scene', ...Object.fromEntries(Object.entries(shot.continuity.start.actors[0]).filter(([key]) => key !== 'id')) };
  const openingStill = { version: 1, text: worldStillText || 'At dusk, Mara stands by the sea with both hands at her sides and her gaze toward the water; purple evening light falls across the shore.' };
  p.story.storyboard.initialStaging = { version: 2, scriptDigest: directorGeneratedStoryScriptDigest(p.story.script), sets: [
    { groupId: group.id, locationId: shot.locationId, openingSourceRange: structuredClone(range), openingStill, actors: { mara: structuredClone(actor),
      clara: preexistingClara ? { presence: 'in-scene', position: 'At the far window.', facing: 'Toward the coast.', travel: 'Stationary.', pose: 'Seated on the window bench.' }
        : { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' } } },
  ] };
  const placements = structuredClone(p.story.storyboard.initialStaging.sets[0].actors);
  const input = { duration: 10, characterIds: ['mara', 'clara'], locationId: shot.locationId, newSet: true, physicalSchedule: true,
    startingState: structuredClone(shot.continuity.start), initialActorPlacements: placements, dialogue: [], sourceAction: shot.action, sourcePassage: p.story.script };
  const schedule = normalizeDirectorShotSchedule({ connection: 'cut', dialogueWindows: {}, openingPlacements: placements,
    windows: [0, 1, 2, 3].map(() => ({ actors: Object.fromEntries(Object.entries(placements).map(([id, actor]) => [id, { performance: '', ...structuredClone(actor) }])), propChanges: {} })) }, input);
  const firstPictureText = firstPicture || (visibleIds.length ? (shotSize === 'close-up' ? 'An eye-level close-up' : 'An eye-level wide view')
    + ' of Mara in her red coat, standing by the sea at dusk, looking toward the water with both hands at her sides.'
    + (visibleIds.includes('clara') ? ' Clara sits at the far window wearing a white dress.' : '') : sourceAction);
  const directed = normalizeDirectorShotTimeline({ firstPicture: firstPictureText, windows: [0, 1, 2, 3].map(() => ({
    camera: { shotSize, angle: 'eye-level', movement: 'static', focusEntityId: visibleIds[0] || shot.locationId, framedActorIds: visibleIds,
      framedPropIds: group.props.filter(prop => prop.initialState.visibility === 'visible' && visibleIds.includes(prop.initialState.ownerId)).map(prop => prop.id), endPicture: 'scene' },
    sound: { ambience: 'waves', effects: 'none', music: 'none' } })) }, input, { schedule });
  Object.assign(shot, { connection: directed.connection, timeline: directed.timeline, camera: directed.camera, sound: directed.sound,
    continuity: { ...shot.continuity, ...directed.continuity } });
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: directorTimelineAuthorityDigest(p, shot) });
  shot.prompt = directorStructuredShotPrompt(shot, p.story); shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  return p;
}

test('automatic opening cache requires the exact current native composition contract while preserving canonical and historical artifacts', async () => {
  const p = compiledOpeningProject(), f = fixture({ materialInspector: passedMaterialInspector });
  Object.assign(p, await f.run(p, { action: 'images', shotIds: ['find'] }));
  const originals = structuredClone(p.materials.artifacts), first = originals.find(item => item.kind === 'opening');
  const firstCount = f.calls.filter(call => call[0] === 'image').length, originalSource = p.story.script;
  assert.equal(first.provenance.firstPromptAuthority.nativePromptContract.referenceRoleVersion, 2);
  assert.equal(first.provenance.firstPromptAuthority.nativePromptContract.version, 2);
  assert.equal(first.provenance.initialOpeningDepiction.receipt.input.purpose, 'initial');
  assert.equal(first.provenance.firstPromptAuthority.nativePromptContract.promptDigest.length, 64);
  assert.equal(first.provenance.firstPromptAuthority.nativePromptContract.targetDigest.length, 64);
  Object.assign(p, await f.run(p, { action: 'images', shotIds: ['find'] }));
  assert.equal(f.calls.filter(call => call[0] === 'image').length, firstCount, 'A freshly inspected identical current native contract reuses its actual pixels.');
  const prior = p.materials.artifacts.find(item => item.id === first.id);
  delete prior.provenance.firstPromptAuthority.nativePromptContract;
  const staleProduction = structuredClone(p.production);
  p.production = { ...staleProduction, tasks: staleProduction.tasks.map(task => task.kind !== 'opening' ? task
    : { ...task, firstPromptAuthority: { ...task.firstPromptAuthority, nativePromptContract: { version: 0 } } }) };
  const historical = structuredClone(p.materials.artifacts);
  Object.assign(p, await f.run(p, { action: 'images', shotIds: ['find'] }));
  assert.equal(f.calls.filter(call => call[0] === 'image').length, firstCount + 1, 'Old composition contracts cannot reuse an artifact or its acknowledged old native job.');
  assert.deepEqual(p.materials.artifacts.filter(item => item.kind !== 'opening'), originals.filter(item => item.kind !== 'opening'));
  assert.ok(historical.every(item => p.materials.artifacts.some(saved => saved.id === item.id && JSON.stringify(saved) === JSON.stringify(item))));
  const current = p.materials.artifacts.filter(item => item.kind === 'opening').at(-1);
  assert.notEqual(current.sourceId, first.sourceId); assert.equal(current.fingerprint, first.fingerprint, 'Source/material identity is intact; native generation provenance determines the cache boundary.');
  current.provenance.firstPromptAuthority.nativePromptContract.promptDigest = '0'.repeat(64);
  p.production.tasks.find(task => task.kind === 'opening').firstPromptAuthority.nativePromptContract.promptDigest = '0'.repeat(64);
  Object.assign(p, await f.run(p, { action: 'images', shotIds: ['find'] }));
  assert.equal(f.calls.filter(call => call[0] === 'image').length, firstCount + 2, 'A changed native prompt digest also requires fresh generation.');
  assert.equal(p.story.script, originalSource);
});

test('initial source-grounded writer composes current camera/subject geometry before native submission and preserves exact original target independently of generated direction', async () => {
  const p = compiledOpeningProject(), before = structuredClone(p), order = [];
  const depiction = 'An eye-level wide camera beside the shore shows the woman in a red coat facing the visible water, with her body and gaze aligned to that water in the same dusk light.';
  const writer = openingRevisionFixture({ depiction, generate: async request => {
    order.push('compose'); const data = JSON.parse(request.messages[1].content);
    assert.equal(data.target, undefined); assert.equal(data.sourceAuthority.firstPicture, undefined);
    assert.equal(data.sourceAuthority.allocatedSource.sourceText, before.story.script);
    assert.equal(data.sourceAuthority.currentAction, before.plan.shots[0].action);
    assert.deepEqual(data.sourceAuthority.humanDirections, directorOpeningRequirementContext(p, p.plan.shots[0]).humanDirections);
    assert.deepEqual(data.sceneContext.actors.map(actor => actor.id), ['mara']);
    const camera = directorOpeningRequirementContext(p, p.plan.shots[0]).currentFirstFrame.camera;
    assert.deepEqual(data.sceneContext.cameraProposal, { shotSize: camera.shotSize, angle: camera.angle });
    assert.equal(request.samplingProfile, 'grounded');
    assert.equal(request.reasoningTokens, 256, 'The native composition call reserves bounded reasoning for the current physical arrangement.');
    assert.deepEqual(Object.keys(request.schema.properties), ['cameraPlacement', 'sceneArrangement', 'openingState']);
    return openingDepictionReply(depiction);
  } });
  const f = fixture({ openingDepictionRevision: writer.port, materialInspector: passedMaterialInspector,
    images: { generate: async (environmentId, body) => { order.push(body.settings.prompt.startsWith(nativeOpeningPrefix) ? 'opening' : 'canonical');
      const promptId = 'ordered-' + order.length; return { prompt_id: promptId }; } } });
  const result = await f.run(p, { action: 'images', shotIds: ['find'] });
  assert.deepEqual(order, ['canonical', 'canonical', 'compose', 'opening']);
  const task = result.production.tasks.find(item => item.kind === 'opening'), artifact = result.materials.artifacts.find(item => item.kind === 'opening');
  assert.equal(task.attempts[0].settings.prompt, nativeOpeningPrefix + writer.depiction);
  assert.deepEqual(task.initialOpeningDepiction.receipt.rawOutput, writer.raw);
  assert.deepEqual(artifact.provenance.initialOpeningDepiction, task.initialOpeningDepiction);
  assert.deepEqual(task.initialOpeningDepiction.receipt.input.target.firstPicture, before.plan.shots[0].timeline.firstPicture);
  assert.equal(task.initialOpeningDepiction.receipt.semanticApproval, false); assert.equal(task.initialOpeningDepiction.receipt.pixelApproval, false);
  assert.equal(task.attempts[0].inspection.passed, true, 'Only subsequent independent pixel inspection approves the actual candidate.');
  assert.deepEqual(p, before);
});

for (const mode of ['missing port', 'unavailable selected writer', 'invalid output', 'canceled initial composition', 'stale receipt'])
test(`initial source-grounded ${mode} stops before the first opening image and preserves completed canonical artifacts`, async () => {
  const p = compiledOpeningProject(), before = structuredClone(p), controller = new AbortController();
  const writer = openingRevisionFixture({ generate: async () => {
    if (mode === 'canceled initial composition') controller.abort();
    return openingDepictionReply(mode === 'invalid output' ? '' : 'A complete source-faithful first-instant composition.');
  } });
  let port = writer.port;
  if (mode === 'missing port') port = undefined;
  if (mode === 'unavailable selected writer') port = createDirectorOpeningDepictionRevision({ runtime: { generate: async () => assert.fail('No model substitution') },
    modelState: async () => ({ ready: true, models: [] }) });
  if (mode === 'stale receipt') port = { ...writer.port, compose: async args => ({ ...await writer.port.compose(args), inputFingerprint: '0'.repeat(64) }) };
  const f = fixture({ openingDepictionRevision: port, materialInspector: passedMaterialInspector });
  const code = { 'missing port': 'director_opening_depiction_revision_unavailable', 'unavailable selected writer': 'director_opening_depiction_model_unavailable',
    'invalid output': 'director_opening_depiction_output_invalid', 'stale receipt': 'director_opening_depiction_revision_stale' }[mode];
  await assert.rejects(f.run(p, { action: 'images', shotIds: ['find'] }, { signal: controller.signal }),
    mode === 'canceled initial composition' ? { name: 'AbortError' } : { code });
  const task = f.updates.at(-1).state.tasks.find(item => item.kind === 'opening');
  assert.equal(task.status, mode === 'canceled initial composition' ? 'canceled' : 'failed');
  assert.equal(task.attempts?.length || 0, 0); assert.equal(f.calls.filter(call => call[0] === 'image').length, 2);
  assert.equal(f.calls.filter(call => call[0] === 'cancel').length, 0);
  assert.ok(f.updates.some(update => update.result?.materials?.artifacts?.length === 2));
  if (mode !== 'missing port') {
    const receipt = task.initialOpeningDepiction.receipt;
    assert.equal(receipt.input.purpose, 'initial'); assert.equal(receipt.input.target.allocatedSource.sourceText, before.story.script);
    assert.equal(Object.hasOwn(receipt.input.authorityArchive, 'inspection'), false);
    assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
  }
  assert.deepEqual(p, before);
});

test('compiled first image uses the source-owned first instant and current visible cast/props while preserving full action, later wardrobe and old START separately', async () => {
  const p = compiledOpeningProject(), before = structuredClone(p), f = fixture({ materialInspector: passedMaterialInspector });
  const shot = p.plan.shots[0], compiled = directorCompiledOpeningStill(p, shot);
  assert.equal(compiled.text, p.story.storyboard.initialStaging.sets[0].openingStill.text);
  const result = await f.run(p, { action: 'images', shotIds: [shot.id] });
  const task = result.production.tasks.find(item => item.kind === 'opening'), attempt = task.attempts[0], artifact = result.materials.artifacts.find(item => item.kind === 'opening');
  const native = f.calls.filter(call => call[0] === 'image').at(-1)[2].settings;
  assert.equal(native.prompt, nativeOpeningPrefix + renderedDepiction(openingDepictionReply(shot.timeline.firstPicture.text)));
  const first = attempt.firstPromptAuthority.currentFirstFrame;
  assert.deepEqual(first.visibleActorIds, ['mara']); assert.deepEqual(first.camera.frameCast, { startIds: ['mara'] });
  assert.equal(first.actors[0].physicalStart.pose, before.plan.shots[0].continuity.start.actors[0].pose);
  assert.equal(first.actors[0].physicalStart.travel, 'Stopped.');
  assert.ok(native.prompt.includes('dusk')); assert.ok(native.prompt.includes('looking toward the water')); assert.ok(native.prompt.includes('red coat'));
  assert.doesNotMatch(native.prompt, /Clara|future-dress|white dress|EXACT OPENING STATE|Toward the camera\./);
  const sourceContext = attempt.firstPromptAuthority.requiredOpening;
  assert.equal(sourceContext.currentAction, before.plan.shots[0].action);
  assert.equal(sourceContext.sourcePassage.sourceText, before.story.script);
  assert.ok(sourceContext.currentAction.includes('starts walking'), 'the complete later action is preserved in authority, not used as the opening posture');
  assert.doesNotMatch(native.prompt, /starts walking|CURRENT SOURCE|humanDirections|sourcePassage|physicalStart|\{|\}/);
  assert.deepEqual(attempt.firstPromptAuthority.visibleActorIds, ['mara']); assert.deepEqual(attempt.firstPromptAuthority.visibleProps, [{ id: 'coat', description: 'Mara red coat' }]);
  assert.equal(attempt.firstPromptAuthority.stagingProposal.prompt, task.prompt);
  assert.deepEqual(attempt.firstPromptAuthority.stagingProposal.openingAuthority, task.openingAuthority);
  assert.equal(attempt.firstPromptAuthority.requiredOpening.currentAction, before.plan.shots[0].action);
  assert.equal(attempt.firstPromptAuthority.requiredOpening.sourcePassage.sourceText, before.story.script);
  assert.equal(attempt.firstPromptAuthority.requiredOpening.humanDirections.idea, before.idea);
  assert.equal(Object.hasOwn(attempt.firstPromptAuthority.requiredOpening, 'compiledOpeningStill'), false);
  assert.deepEqual(attempt.firstPromptAuthority.requiredOpening.proposedWorldOpening.compiledOpeningStill, compiled);
  assert.equal(native.prompt.includes(compiled.text), false, 'pre-camera world prose is not a picture command');
  assert.deepEqual(artifact.provenance.firstPromptAuthority, attempt.firstPromptAuthority);
  assert.equal(task.prompt.includes('Clara white dress'), false, 'future off-camera wardrobe is not native opening direction');
  assert.ok(task.openingAuthority.group.props.some(prop => prop.description.includes('Clara white dress')), 'the complete physical registry stays archived');
  assert.equal(f.calls.filter(call => call[0] === 'prepare').at(-1)[2].settings.prompt, native.prompt, 'preflight prepares the same initial native prompt');
  assert.deepEqual(p, before); assert.equal(f.calls.filter(call => call[0] === 'image').length, 3);
});

test('an empty opening crop uses only its allocated landscape and preserves pre-existing future-reveal figures solely in the world receipt', async () => {
  const sourceAction = 'A vast lake mirrors the deep indigo night sky, with a pink cosmic streak and a golden horizon reflected in its still water.';
  const worldStillText = 'The golden lake reflects the sky. Mara stands at its edge, and Clara sits at the far window in a white dress.';
  const p = compiledOpeningProject({ visibleIds: [], preexistingClara: true, sourceAction,
    laterSource: '\nMara stands at the edge of the lake; Clara is revealed seated at the window.\n', worldStillText });
  const shot = p.plan.shots[0], original = structuredClone(p), f = fixture({ materialInspector: passedMaterialInspector });
  const result = await f.run(p, { action: 'images', shotIds: [shot.id] });
  const task = result.production.tasks.find(item => item.kind === 'opening'), native = f.calls.filter(call => call[0] === 'image').at(-1)[2].settings;
  const picture = task.attempts[0].firstPromptAuthority.currentFirstFrame;
  assert.deepEqual(picture.visibleActorIds, []); assert.deepEqual(picture.camera.frameCast.startIds, []);
  assert.deepEqual(picture.actors, []); assert.deepEqual(picture.props, []);
  assert.equal(picture.camera.focusEntityId, shot.locationId);
  assert.ok(native.prompt.includes(sourceAction)); assert.doesNotMatch(native.prompt, /Mara|Clara|white dress|future-dress|lone figure/);
  assert.equal(native.prompt, nativeOpeningPrefix + renderedDepiction(openingDepictionReply(shot.timeline.firstPicture.text)));
  assert.doesNotMatch(native.prompt, /CURRENT FIRST|sourcePassage|physicalStart|\{|\}/);
  const receipt = task.attempts[0].firstPromptAuthority;
  assert.equal(receipt.compiledOpeningStill.text, worldStillText);
  assert.equal(receipt.requiredOpening.proposedWorldOpening.compiledOpeningStill.text, worldStillText);
  assert.equal(receipt.requiredOpening.sourcePassage.sourceText, sourceAction + '\n');
  assert.deepEqual(receipt.currentFirstFrame.actors, []);
  assert.deepEqual(receipt.stagingProposal.openingAuthority.start.actors.map(actor => actor.id), ['mara', 'clara']);
  assert.deepEqual(p, original, 'camera projection never edits source, still, physical presence or authored inputs');
  assert.equal(f.calls.filter(call => call[0] === 'prepare').at(-1)[2].settings.prompt, native.prompt);
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 2, 'only the existing location and opening tasks run; no additional writer/image call');
});

test('native first-image prose retains compiled night/light/color while screenplay, later actors and exact human input stay authority-only', async () => {
  const sourceAction = 'EXT. LAKE - NIGHT\n\nThe lake reflects deep indigo, dark blue and fiery orange. A pink/red cosmic streak crosses the upper sky above a brilliant golden horizon.';
  const firstPicture = 'A low-angle wide view of an empty lake at night: its surface reflects deep indigo, dark blue and fiery orange. A pink/red cosmic streak crosses the upper starry sky above a brilliant golden glow at the horizon.';
  const p = compiledOpeningProject({ visibleIds: [], preexistingClara: true, sourceAction, firstPicture,
    laterSource: '\nA solitary figure is revealed at the shore and then raises a hand.\n', worldStillText: 'A lone figure at the lakeshore faces the night sky and prepares to raise a hand.' });
  const before = structuredClone(p), f = fixture({ materialInspector: passedMaterialInspector });
  const result = await f.run(p, { action: 'images', shotIds: ['find'] }), opening = result.production.tasks.find(task => task.kind === 'opening');
  const submitted = f.calls.filter(call => call[0] === 'image').at(-1)[2].settings.prompt;
  assert.equal(submitted, nativeOpeningPrefix + renderedDepiction(openingDepictionReply(firstPicture)));
  assert.doesNotMatch(submitted, /EXT\.|LAKE - NIGHT|\bscript\b|sourcePassage|openingSourceRange|Mara|Clara|figure|raises a hand|\{|\}/);
  assert.deepEqual(opening.attempts[0].firstPromptAuthority.currentFirstFrame.firstPicture, { version: 1, text: firstPicture });
  assert.equal(opening.attempts[0].firstPromptAuthority.requiredOpening.sourcePassage.sourceText, sourceAction + '\n');
  assert.deepEqual(opening.attempts[0].firstPromptAuthority.requiredOpening.humanDirections, { idea: p.idea });
  assert.equal(opening.attempts[0].firstPromptAuthority.compiledOpeningStill.text, before.story.storyboard.initialStaging.sets[0].openingStill.text);
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 2);
  assert.deepEqual(p, before);
});

test('subset and complete opening crops project visible owned objects without importing off-camera wardrobe or changing the physical world', async () => {
  for (const visibleIds of [['mara'], ['mara', 'clara']]) {
    const p = compiledOpeningProject({ visibleIds, preexistingClara: true, shotSize: 'close-up',
      worldStillText: 'Mara stands by the coast; Clara sits by the far window in a white dress. Both are physically present in the same set.' });
    const shot = p.plan.shots[0], before = structuredClone(p), picture = directorOpeningPictureContext(p, shot);
    const f = fixture({ materialInspector: passedMaterialInspector }), result = await f.run(p, { action: 'images', shotIds: [shot.id] });
    const task = result.production.tasks.find(item => item.kind === 'opening'), native = f.calls.filter(call => call[0] === 'image').at(-1)[2].settings;
    const rendered = task.attempts[0].firstPromptAuthority.currentFirstFrame;
    assert.deepEqual(rendered.visibleActorIds, visibleIds); assert.equal(rendered.camera.shotSize, 'close-up');
    assert.deepEqual(rendered.actors.map(actor => actor.id), visibleIds);
    assert.deepEqual(rendered.props.map(prop => prop.id), visibleIds.length === 1 ? ['coat'] : ['coat', 'future-dress']);
    assert.deepEqual(picture.props.map(prop => prop.id), rendered.props.map(prop => prop.id));
    assert.ok(picture.actors.every(actor => actor.physicalStart.presence === 'in-scene'));
    assert.equal(native.prompt, nativeOpeningPrefix + renderedDepiction(openingDepictionReply(shot.timeline.firstPicture.text)));
    assert.doesNotMatch(native.prompt, /physicalStart|ownerId|future-dress|\{|\}/, 'automatic custody/IDs are preserved in receipts, not replayed as native instructions');
    if (visibleIds.length === 1) assert.doesNotMatch(native.prompt, /Clara|white dress|future-dress/);
    assert.equal(native.prompt.includes(p.story.storyboard.initialStaging.sets[0].openingStill.text), false);
    assert.equal(task.attempts[0].firstPromptAuthority.compiledOpeningStill.text, before.story.storyboard.initialStaging.sets[0].openingStill.text);
    assert.deepEqual(task.attempts[0].firstPromptAuthority.stagingProposal.openingAuthority.start, before.plan.shots[0].continuity.start);
    assert.deepEqual(p, before);
  }
});

for (const context of [8192, 16384])
test(context === 8192
  ? 'the unchanged 8K analyst rejects the complete direct-pixel opening reserve before any image port is used'
  : 'the 16K catalog analyst receives current camera composition and archives the complete pre-camera proposal', async () => {
  const sourceAction = 'A wide lake reflects the indigo sky and its golden horizon.';
  const p = compiledOpeningProject({ visibleIds: [], preexistingClara: true, sourceAction,
    laterSource: '\nMara and Clara are revealed by a later view.\n', worldStillText: 'Mara stands beside the lake and Clara sits near the window in a white dress.' });
  p.analysisModelId = 'analyst';
  const shot = p.plan.shots[0], before = structuredClone(p), calls = [];
  const buffer = await sharp({ create: { width: 24, height: 32, channels: 3, background: '#708090' } }).png().toBuffer();
  const reference = { id: 'canonical-place', kind: 'location', entityId: shot.locationId, sourceId: 'place', environmentId: p.environmentId,
    inspection: { passed: true, description: 'A calm empty lake with the reflected sky.' } };
  p.materials = { artifacts: [reference] };
  const definition = directorMaterialTasks(p, { includeComplete: true, shotIds: [shot.id] }).find(task => task.kind === 'opening');
  const task = { ...definition, dependencyIds: [reference.id] };
  const decode = payload => {
    const resolve = value => Array.isArray(value) ? value.map(resolve) : value && typeof value === 'object'
      ? Object.keys(value).length === 1 && Object.hasOwn(value, 'factRef') ? payload.sharedFacts[value.factRef]
        : Object.keys(value).length === 1 && Object.hasOwn(value, 'textParts') ? value.textParts.map(resolve).join('')
          : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolve(item)])) : value;
    return resolve(payload);
  };
  let pixelReads = 0;
  const inspector = createDirectorMaterialInspector({ modelState: async () => ({ ready: true, models: [
    { id: 'analyst', provider: 'managed', installed: true, available: true, context, vision: { installed: true }, canAnalyze: true },
    { id: 'writer', provider: 'managed', installed: true, available: true, context: 8192 },
  ] }), readSourceImage: async () => { pixelReads++; return { buffer }; },
    runtime: { generate: async args => {
      calls.push(args); const props = args.schema.properties;
      if (props.visiblePeople) return { visiblePeople: 0, visibleAnimals: 0, framing: 'no-subject', description: 'Only the empty lake and sky are visible.', uncertainties: [] };
      if (props.subjectCount) return { subjectCount: 0, framing: 'no-subject', facts: 'Only the empty lake and reflected sky are visible.',
        bodyRegions: Object.fromEntries(['head', 'shoulders', 'torso', 'hands', 'hips', 'legs', 'feet'].map(key => [key, 'no-subject'])) };
      if (props.items) return {
        sceneSetting: { category: 'scene-setting', kind: 'lake and sky', region: 'whole frame', visibility: 'visible', facts: 'An empty lake occupies the lower frame beneath a broad sky.' },
        imageAppearance: { category: 'image-appearance', kind: 'night landscape', region: 'whole frame', visibility: 'visible', facts: 'The lake reflects an indigo sky and a golden horizon in photographic lighting.' },
        items: [], limitations: '' };
      if (props.actorStates) {
        const input = decodeDirectorPackedFixture(JSON.parse(args.messages[1].content[0].text)), opening = input.currentOpening;
        assert.deepEqual(opening.currentFirstFrame.visibleActorIds, []);
        assert.deepEqual(opening.currentFirstFrame.camera.frameCast.startIds, []);
        assert.equal(opening.sourcePassage.sourceText, sourceAction + '\n');
        assert.equal(Object.hasOwn(opening, 'compiledOpeningStill'), false);
        assert.equal(Object.hasOwn(opening, 'proposedWorldOpening'), false);
        assert.equal(Object.hasOwn(input, 'stagingProposal'), false, 'Automatic staging remains archived, not competing with the literal source in the writer request.');
        assert.equal(Object.hasOwn(opening, 'start'), false);
        assert.ok(opening.currentFirstFrame.actors.every(actor => !Object.hasOwn(actor, 'physicalStart')));
        assert.match(args.messages[0].content, /These rows are observations and mappings, not compatibility judgments/);
        assert.match(args.messages[0].content, /Independent intent and material comparisons make decisions separately/);
        assert.equal(Object.hasOwn(props.actorStates.items.properties, 'verdict'), false);
        assert.equal(Object.hasOwn(props.actorStates.items.properties, 'reason'), false);
        assert.deepEqual(opening.currentFirstFrame.firstPicture, shot.timeline.firstPicture);
        assert.deepEqual(opening.observableScope.propIds, []);
        return { actorStates: [], propStates: opening.propDefinitions.filter(prop => (props.propStates.items.properties.id.enum || []).includes(prop.id))
          .map(prop => ({ id: prop.id, evidence: 'This physically retained garment is outside the current empty camera crop.', inventoryItemIndices: [] })),
          sceneStates: [{ aspect: 'setting', inventoryItemIndices: [0] }, { aspect: 'appearance', inventoryItemIndices: [1] }] };
      }
      if (props.neededChanges) {
        const { input, imageUrl } = await intentPixelRequest(args, buffer, 'candidate');
        const mappedCandidate = calls.find(call => call.schema.properties.actorStates);
        assert.equal(imageUrl, mappedCandidate.messages[1].content.find(part => part.type === 'image_url').image_url.url);
        assert.equal(input.sourceAuthority.sourcePassage.sourceText, sourceAction + '\n');
        assert.deepEqual(input.sourceAuthority.humanDirections, directorOpeningRequirementContext(p, shot).humanDirections);
        return directorOpeningIntentFixtureReply(input, {
          passed: true, reason: 'The synthetic direct candidate comparison preserves the complete current empty-lake source.', neededChanges: [] });
      }
      if (props.passed) {
        const desired = decode(JSON.parse(args.messages[1].content[0].text)).desiredMaterial.shotOpening;
        assert.deepEqual(desired.currentFirstFrame.actors, []); assert.deepEqual(desired.currentFirstFrame.props, []);
        assert.equal(Object.hasOwn(desired, 'compiledOpeningStill'), false); assert.equal(Object.hasOwn(desired, 'proposedWorldOpening'), false);
        assert.equal(desired.stagingProposal.proposedWorldOpening.compiledOpeningStill.text, before.story.storyboard.initialStaging.sets[0].openingStill.text);
        return { passed: true, description: 'Mocked contract verification of the empty current view; these fixture pixels do not demonstrate native quality.', issues: [], repairPrompt: '' };
      }
      return { description: 'An empty lake reflects the night sky.', subjects: [], setting: 'Lake and sky', style: 'Photographic', uncertainties: [] };
    } } });
  if (context === 8192) {
    const unchanged = structuredClone(p);
    await assert.rejects(inspector.preflight(p, p.environmentId, { taskIds: [definition.id] }), error => {
      assert.equal(error.code, 'director_opening_intent_context_too_large');
      assert.equal(error.contextTokens, 8192); assert.equal(error.imageTokens, 5120);
      assert.ok(error.totalTokens > error.contextTokens);
      assert.equal(error.totalTokens, error.inputTokens + error.schemaTokens + error.imageTokens
        + error.outputTokens + error.reasoningTokens + error.reasoningOverheadTokens + 256);
      return true;
    });
    assert.equal(pixelReads, 0); assert.equal(calls.length, 0);
    assert.deepEqual(p, unchanged, 'Honest admission preserves the complete source, human text, physical ledger and declared model context.');
    return;
  }
  await inspector.preflight(p, p.environmentId, { taskIds: [definition.id] });
  const result = await inspector.inspect({ project: p, task, references: [reference], source: { id: 'candidate', environmentId: p.environmentId } });
  assert.equal(result.passed, true); assert.equal(result.openingStateGate.expectedMatch, true);
  assert.deepEqual(result.openingStateGate.propStates, []);
  assert.deepEqual(result.openingStateGate.observableScope, { version: 1, propIds: [] });
  assert.deepEqual(result.openingStateGate.authority.start, before.plan.shots[0].continuity.start);
  assert.equal(result.openingStateGate.authority.proposedWorldOpening.compiledOpeningStill.text, before.story.storyboard.initialStaging.sets[0].openingStill.text);
  assert.equal(calls.filter(call => call.schema.properties.actorStates).length, 1);
  assert.equal(calls.filter(call => call.schema.properties.passed && !call.schema.properties.neededChanges).length, 1);
  assert.equal(calls.filter(call => call.schema.properties.neededChanges).length, 1, 'The selected image analyst directly compares the same candidate with the immutable source.');
  assert.equal(result.openingStateGate.intentReview.model.id, p.analysisModelId);
  assert.equal(result.openingStateGate.intentReview.model.role, 'image-analyst');
  assert.deepEqual(result.openingStateGate.intentReview.input.binding.actualImage,
    { sourceId: result.sourceId, sourceHash: result.sourceHash, visualInputFormat: 'direct' });
  assert.equal(calls.filter(call => call.schema.properties.items).length, 1, 'the independent candidate inventory grounds the first-picture comparison');
  const { materials, ...unchanged } = p; assert.deepEqual(unchanged, before);
});

test('compiled still is current only with exact source scope, human/timed authority and a source-grounded first/new set', async () => {
  const p = compiledOpeningProject();
  const changes = [
    q => q.story.script += ' Another source fact.', q => q.story.storyboard.initialStaging.scriptDigest = '0'.repeat(64),
    q => q.story.storyboard.initialStaging.sets[0].openingSourceRange.startFraction = .25,
    q => q.story.storyboard.initialStaging.sets[0].openingSourceRange.shotId = 'another-shot',
    q => q.story.storyboard.initialStaging.sets[0].openingSourceRange.sourceText += 'changed',
    q => q.idea += ' New explicit gaze.', q => q.story.manualStoryEdit = true, q => q.plan.shots[0].timelineProvenance.authorityDigest = '0'.repeat(64),
    q => q.plan.shots.unshift({ ...structuredClone(q.plan.shots[0]), id: 'previous' }),
    q => q.materials = { openingCanvases: { [q.plan.shots[0].id]: { previousShotId: 'previous' } } },
  ];
  for (const change of changes) { const changed = structuredClone(p); change(changed); assert.equal(directorCompiledOpeningStill(changed, changed.plan.shots.find(shot => shot.id === 'find')), null); }
  const originalTasks = directorMaterialTasks(p, { includeComplete: true });
  const changed = structuredClone(p); changed.story.storyboard.initialStaging.sets[0].openingStill.text += ' A softer violet light.';
  assert.notEqual(originalTasks.find(task => task.kind === 'opening').fingerprint, directorMaterialTasks(changed, { includeComplete: true }).find(task => task.kind === 'opening').fingerprint);
  assert.equal(originalTasks.find(task => task.kind === 'character').fingerprint, directorMaterialTasks(changed, { includeComplete: true }).find(task => task.kind === 'character').fingerprint);
});

test('a source-grounded saved plan without the current camera-compiled first picture explicitly requires rebuilding before submitting an image', async () => {
  const p = sourceGroundedOpeningProject(), f = fixture({ materialInspector: passedMaterialInspector });
  await assert.rejects(f.run(p, { action: 'images' }), { code: 'director_first_picture_required' });
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 0, 'preflight cannot submit a screenplay/old world fallback');
});

test('source-grounded opening repair revises a positive depiction from complete source/human requirements while preserving the original automatic target and critic', async () => {
  const correction = 'Show the sea at dusk and Mara looking toward its water, with both hands at her sides. Preserve her canonical identity.';
  const revision = openingRevisionFixture(), p = { ...compiledOpeningProject(), modelId: 'writer' }, before = structuredClone(p), f = fixture({ openingDepictionRevision: revision.port, materialInspector: {
    preflight: async () => ({}), inspect: async request => request.task.kind === 'opening' && request.attempt === 1
      ? { ...boundOpeningFailure(request.source), repairPrompt: correction } : passInspection(request.source),
  } });
  assert.equal(directorOpeningRequirementContext(p, p.plan.shots[0]).requirementPolicy.mode, 'source-grounded-new-set');
  const result = await f.run(p, { action: 'images', imageSettings: { generation: { seed: 17, steps: 8 } } });
  const task = result.production.tasks.find(item => item.kind === 'opening'), second = task.attempts[1], submitted = f.calls.filter(call => call[0] === 'image');
  const repaired = submitted.at(-1)[2].settings;
  assert.equal(submitted.length, 5); assert.equal(task.attempts.length, 2); assert.equal(repaired.generation.seed, 17 + 104729);
  assert.equal(repaired.prompt, nativeOpeningPrefix + revision.depiction);
  const primary = second.repairAuthority.requiredOpening;
  assert.equal(primary.currentAction, before.plan.shots[0].action); assert.equal(primary.sourcePassage.sourceText, before.story.script);
  assert.equal(primary.humanDirections.idea, before.idea); assert.deepEqual(primary.actorLabels, [{ id: 'mara', name: 'Mara' }]);
  assert.equal(primary.filmFrame.targetWidth, 512); assert.equal(primary.filmFrame.targetHeight, 768);
  assert.equal(Object.hasOwn(primary, 'start'), false); assert.equal(Object.hasOwn(primary, 'startState'), false);
  const producedRevision = task.attempts[0].openingDepictionRevision;
  assert.deepEqual(second.appliedOpeningDepictionRevision, producedRevision);
  assert.equal(producedRevision.nativePrompt, repaired.prompt); assert.equal(producedRevision.nativePromptFingerprint.length, 64);
  const revisionInput = JSON.stringify(producedRevision.receipt.input);
  assert.ok(revisionInput.includes(JSON.stringify(before.story.script))); assert.ok(revisionInput.includes(JSON.stringify(before.idea)));
  assert.ok(revisionInput.includes(JSON.stringify(correction)));
  assert.equal(producedRevision.receipt.model.id, 'writer'); assert.equal(producedRevision.receipt.semanticApproval, false); assert.equal(producedRevision.receipt.pixelApproval, false);
  assert.deepEqual(producedRevision.receipt.rawOutput, revision.raw); assert.equal(producedRevision.receipt.depiction, revision.depiction); assert.equal(revision.calls.length, 2);
  assert.equal(task.initialOpeningDepiction.receipt.input.purpose, 'initial');
  assert.equal(producedRevision.receipt.input.purpose, 'repair');
  assert.doesNotMatch(repaired.prompt, /sourcePassage|startState|\{|\}|starts walking/);
  assert.doesNotMatch(repaired.prompt, /AUTHORITATIVE CURRENT OPENING TARGET|EXACT OPENING STATE/);
  assert.doesNotMatch(repaired.prompt, /PREVIOUS REJECTED CANDIDATE EVIDENCE|Toward the camera\./);
  assert.equal(primary.currentFirstFrame.actors[0].physicalStart.facing, 'Toward the camera.', 'the original proposed world state remains intact in the receipt');
  assert.ok(!repaired.prompt.includes(task.prompt), 'automatic START imperative prose is not replayed as native requirements');
  assert.equal(second.repairAuthority.source, 'source-grounded-opening'); assert.deepEqual(second.repairAuthority.requiredOpening, primary);
  assert.deepEqual(second.repairAuthority.stagingProposal.start, before.plan.shots[0].continuity.start);
  assert.equal(second.repairAuthority.stagingProposal.startState, before.plan.shots[0].startState);
  assert.equal(second.repairAuthority.stagingProposal.prompt, task.prompt); assert.equal(second.repairAuthority.correction, correction);
  assert.equal(second.repairAuthority.taskFingerprint, task.fingerprint); assert.equal(second.repairAuthority.rejectedSourceId, task.attempts[0].sourceId);
  assert.equal(task.attempts[0].inspection.repairPrompt, correction); assert.equal(task.attempts[0].inspection.passed, false);
  assert.deepEqual(result.materials.artifacts.find(item => item.kind === 'opening').provenance.openingAuthority, task.openingAuthority);
  assert.deepEqual(result.materials.artifacts.find(item => item.kind === 'opening').provenance.openingDepictionRevision, producedRevision);
  assert.deepEqual(p, before, 'neither source, task authority nor generated plan is rewritten by the repair');
});

for (const failureMode of ['source-incompatible observations', 'exhausted observation mapping format'])
test(`real opening ${failureMode} survives a positive comparator and reaches a writer revision before the next positive native image request`, async () => {
  const buffer = await sharp({ create: { width: 24, height: 32, channels: 3, background: '#708090' } }).png().toBuffer();
  const analystCalls = [], nativeRequests = []; let current, ownedCount = 0, importedCount = 0;
  const failedFacts = 'One woman stands facing the viewer on a bright interior floor; both hands hang at her sides.';
  const failedSetting = 'A tiled interior floor and plain walls surround the figure; no shore or water is visible.';
  const failedAppearance = 'Bright neutral indoor light fills the whole image.';
  const runtime = { generate: async args => {
    const props = args.schema.properties, opening = current.task.kind === 'opening', failed = opening && current.attempt === 1;
    analystCalls.push({ kind: current.task.kind, attempt: current.attempt, schema: args.schema, modelId: args.modelId, messages: args.messages });
    if (props.visiblePeople) return { visiblePeople: current.task.kind === 'location' ? 0 : 1, visibleAnimals: 0,
      description: failed ? failedFacts : 'Synthetic fixture observation of the requested material.', uncertainties: [], ...(props.framing ? { framing: 'full-body' } : {}) };
    if (props.subjectCount) return { subjectCount: 1, framing: 'full-body',
      bodyRegions: Object.fromEntries(Object.keys(props.bodyRegions.properties).map(key => [key, 'visible'])),
      facts: failed ? failedFacts : 'One woman in a red coat stands by the sea at dusk, looking toward the water with both hands at her sides.' };
    if (props.sceneSetting) {
      const item = (category, kind, facts) => ({ category, kind, region: 'whole frame', visibility: 'visible', facts });
      return { sceneSetting: item('scene-setting', failed ? 'interior room' : 'shore', failed ? failedSetting : 'The sea and shoreline lie beside the standing woman.'),
        imageAppearance: item('image-appearance', failed ? 'bright indoor light' : 'dusk light', failed ? failedAppearance : 'Purple dusk light falls across the sea and shore.'),
        items: [item('living-figure', 'one woman', failed ? failedFacts : 'One woman stands facing the water, hands at her sides.'),
          item('head-or-body-clothing', 'red coat', 'A red coat covers the visible woman torso.')], limitations: '' };
    }
    if (props.sceneStates) return {
      actorStates: props.actorStates.items.properties.id.enum.map(id => {
        const observed = { position: failed ? 'On an interior floor.' : 'Beside the sea.', facing: failed ? 'Toward the viewer.' : 'Toward the water.',
          pose: 'Standing.', hands: 'At her sides.' };
        const inventoryItemIndices = [failed && failureMode === 'exhausted observation mapping format' ? 99 : 2];
        assert.equal(Object.hasOwn(props.actorStates.items.properties, 'verdict'), false);
        assert.equal(Object.hasOwn(props.actorStates.items.properties, 'reason'), false);
        return { id, evidence: Object.values(observed).join(' '), inventoryItemIndices };
      }),
      propStates: props.propStates.items.properties.id.enum.map(id => ({ id,
        evidence: id === 'coat' ? 'A red coat is worn by the visible woman.' : 'This later-source garment is outside the current frame.', inventoryItemIndices: id === 'coat' ? [3] : [] })),
      sceneStates: [{ aspect: 'setting', inventoryItemIndices: [0] }, { aspect: 'appearance', inventoryItemIndices: [1] }],
    };
    if (props.neededChanges) {
      const { input, imageUrl } = await intentPixelRequest(args, buffer, current.source.id);
      const mappedCandidate = analystCalls.find(call => call.kind === current.task.kind && call.attempt === current.attempt && call.schema.properties.sceneStates);
      assert.equal(imageUrl, mappedCandidate.messages[1].content.find(part => part.type === 'image_url').image_url.url);
      const required = directorOpeningRequirementContext(current.project, current.project.plan.shots.find(shot => shot.id === current.task.shotId));
      assert.equal(input.sourceAuthority.sourcePassage.sourceText, required.sourcePassage.sourceText);
      assert.deepEqual(input.sourceAuthority.humanDirections, required.humanDirections);
      return directorOpeningIntentFixtureReply(input, { passed: !failed,
        reason: failed ? 'The independently observed indoor viewer-facing figure contradicts the source shore, dusk and water-facing gaze.' : 'The synthetic direct candidate comparison preserves the exact seaside dusk source.',
        neededChanges: failed ? ['Compose the source seaside dusk first instant with the subject looking toward the visible water.'] : [] });
    }
    if (props.observations) return { observations: [{ changeIndex: 0, facts: failedFacts + ' ' + failedSetting }], limitations: '' };
    assert.ok(props.passed, 'The inspector retains its existing independent inspection stages.');
    return { passed: true, description: 'Positive mocked material comparison; synthetic fixture pixels do not establish native visual quality.', issues: [], repairPrompt: '' };
  } };
  const inspector = createDirectorMaterialInspector({ runtime,
    modelState: async () => ({ ready: true, models: [
      { id: 'analyst', name: 'Fixture analyst', provider: 'managed', installed: true, available: true, context: 16384, vision: { installed: true }, canAnalyze: true },
      { id: 'writer', name: 'Selected fixture writer', provider: 'managed', installed: true, available: true, context: 8192 },
    ] }),
    readSourceImage: async () => ({ buffer }) });
  const conditionedImages = createDirectorMaterialReferenceAdapter({ readSourceImage: async () => ({ buffer }),
    preparePrompt: async () => { throw Error('The bounded English depiction needs no translation or critic-stuffing preparation.'); }, imageEdits: {
    catalog: async () => ({ editing: { recipeId: 'fixture-reference', referenceEdit: { available: true } } }),
    resources: async () => ({ canGenerate: true }), source: async () => ({ id: 'import-' + ++importedCount, width: 512, height: 768 }),
    generate: async (environmentId, body) => { nativeRequests.push(structuredClone(body)); return { prompt_id: 'reference-' + nativeRequests.length }; },
    getJob: async (environmentId, promptId) => ({ promptId, status: 'complete', outputsFinalized: true, result: { id: promptId }, files: [{ filename: promptId + '.png' }] }),
    readSourceImage: async () => ({ buffer }),
  } });
  const revision = openingRevisionFixture();
  const p = { ...compiledOpeningProject(), analysisModelId: 'analyst', modelId: 'unselected-writer', ai: { reviewModelId: 'writer' } }, before = structuredClone(p);
  const f = fixture({ conditionedImages, openingDepictionRevision: revision.port,
    materialInspector: { preflight: (...args) => inspector.preflight(...args), inspect: request => { current = request; return inspector.inspect(request); } },
    sources: { source: async () => ({ id: 'owned-' + ++ownedCount, url: '/synthetic-image' }) } });
  const result = await f.run(p, { action: 'images', shotIds: [p.plan.shots[0].id], imageSettings: { generation: { seed: 17, steps: 8 } } });
  const task = result.production.tasks.find(task => task.kind === 'opening'), first = task.attempts[0].inspection, second = task.attempts[1];
  assert.equal(first.passed, false); assert.equal(first.openingStateGate.expectedMatch, false);
  if (failureMode === 'source-incompatible observations') {
    assert.deepEqual(first.openingStateGate.sceneStates.map(row => row.verdict), ['observed', 'observed']);
    const actor = first.openingStateGate.actorStates[0];
    assert.equal(actor.verdict, 'observed'); assert.equal(Object.hasOwn(actor, 'reason'), false); assert.match(actor.evidence, /Toward the viewer/);
    assert.match(actor.evidence, /On an interior floor/);
    assert.equal(first.openingStateGate.intentReview.passed, false);
    assert.equal(first.openingStateGate.intentReview.model.id, 'analyst');
    assert.equal(first.openingStateGate.intentReview.model.role, 'image-analyst');
    assert.deepEqual(first.openingStateGate.intentReview.input.binding.actualImage,
      { sourceId: first.sourceId, sourceHash: first.sourceHash, visualInputFormat: 'direct', detailProof: first.openingStateGate.intentClarification.visualProof });
    assert.match(first.openingStateGate.intentReview.reason, /contradicts the source shore, dusk and water-facing gaze/);
    assert.deepEqual(first.openingStateGate.intentReview.neededChanges, ['Compose the source seaside dusk first instant with the subject looking toward the visible water.']);
    assert.equal(first.openingStateGate.intentReview.input.originalInspection.passed, true, 'An optimistic independent material match cannot override negative source intent.');
  }
  else {
    const gate = first.openingStateGate, unresolved = gate.unresolvedJudgment;
    assert.equal(unresolved.status, 'unresolved'); assert.equal(unresolved.semanticApproval, false); assert.equal(unresolved.pixelApproval, false);
    assert.equal(unresolved.attempts.length, 2);
    for (const rowField of ['actorStates', 'propStates', 'sceneStates', 'evidenceBindings']) assert.equal(Object.hasOwn(gate, rowField), false, 'No invalid comparison becomes a fabricated verdict or evidence binding.');
    for (const trace of unresolved.attempts) {
      assert.equal(trace.model.id, 'analyst'); assert.equal(trace.role, 'image-analyst'); assert.equal(trace.status, 'rejected'); assert.equal(trace.errorStage, 'normalizer');
      assert.equal(trace.sourceId, first.sourceId); assert.equal(trace.sourceHash, first.sourceHash);
      assert.deepEqual(trace.output.actorStates[0].inventoryItemIndices, [99], 'Both exact invalid raw outputs remain diagnostic evidence.');
    }
    assert.equal(unresolved.informedComparison.model.id, 'analyst'); assert.equal(unresolved.informedComparison.rawOutput.passed, true);
    assert.equal(unresolved.informedComparison.normalizedResult.passed, true, 'An optimistic independent comparator is preserved but supplies no source-state approval.');
    assert.ok(first.issues.some(issue => issue.code === 'uncertain'));
    assert.equal(gate.observation.frames[0].facts, failedFacts);
    assert.equal(gate.independentCandidateInventory.items[0].facts, failedSetting);
  }
  assert.equal(first.openingStateGate.acceptedOpeningEvidence, undefined);
  assert.equal(analystCalls.filter(call => call.kind === 'opening' && call.attempt === 1 && call.schema.properties.passed && !call.schema.properties.neededChanges).length, 1);
  assert.equal(analystCalls.filter(call => call.kind === 'opening' && call.attempt === 1 && call.schema.properties.neededChanges).length,
    failureMode === 'exhausted observation mapping format' ? 0 : 2, 'An unresolved malformed mapping remains unapproved; a valid negative gets one factual observation and fresh review.');
  assert.equal(nativeRequests.length, 2); assert.equal(task.attempts.length, 2);
  const prompt = nativeRequests[1].replacementPrompt, produced = task.attempts[0].openingDepictionRevision, revisionReceipt = produced.receipt;
  assert.equal(prompt, nativeOpeningPrefix + revision.depiction + '\n' + task.conditioningSettings.referenceRolePolicy.instructions);
  assert.equal(produced.nativePrompt, nativeOpeningPrefix + revision.depiction); assert.equal(produced.nativePromptFingerprint.length, 64);
  assert.deepEqual(second.appliedOpeningDepictionRevision, produced);
  assert.equal(revisionReceipt.model.id, 'writer'); assert.equal(revision.calls.length, 2);
  assert.equal(revision.calls[1].modelId, 'writer');
  assert.deepEqual(revisionReceipt.input.target.firstPicture, p.plan.shots[0].timeline.firstPicture);
  assert.equal(revisionReceipt.input.target.allocatedSource.sourceText, before.story.storyboard.sourceRanges[0].sourceText);
  assert.equal(revisionReceipt.input.target.humanDirections.idea, before.idea);
  assert.deepEqual(revisionReceipt.input.rejectedEvidence.openingState.actorStates, first.openingStateGate.actorStates);
  assert.deepEqual(revisionReceipt.input.rejectedEvidence.openingState.sceneStates, first.openingStateGate.sceneStates);
  assert.deepEqual(revisionReceipt.input.rejectedEvidence.openingState.evidenceBindings, first.openingStateGate.evidenceBindings);
  if (failureMode === 'exhausted observation mapping format') {
    assert.deepEqual(revisionReceipt.input.rejectedEvidence.openingState.unresolvedJudgment, first.openingStateGate.unresolvedJudgment);
    assert.deepEqual(revisionReceipt.input.rejectedEvidence.openingState.observation, first.openingStateGate.observation);
    assert.deepEqual(revisionReceipt.input.rejectedEvidence.openingState.independentCandidateInventory, first.openingStateGate.independentCandidateInventory);
    for (const rowField of ['actorStates', 'propStates', 'sceneStates', 'evidenceBindings']) assert.equal(Object.hasOwn(revisionReceipt.input.rejectedEvidence.openingState, rowField), false);
    assert.match(revision.calls[1].messages[0].content, /rejected text-comparison outputs.*diagnostic|rejected text-comparison outputs.*not valid observed facts/);
  }
  const languageInput = JSON.stringify(revision.calls[1].messages);
  for (const fact of [failedFacts, failedSetting, failedAppearance, ...(first.openingStateGate.intentReview ? first.openingStateGate.intentReview.neededChanges : [])]) {
    assert.ok(JSON.stringify(revisionReceipt.input).includes(fact), 'The revision receives the exact independent rejected observations and failed rows.');
    assert.ok(languageInput.includes(fact)); assert.ok(!prompt.includes(fact), 'The decoder receives the positive depiction without rejected captions.');
  }
  assert.ok(languageInput.includes(JSON.stringify(before.idea).slice(1, -1)));
  assert.equal(revisionReceipt.semanticApproval, false); assert.equal(revisionReceipt.pixelApproval, false);
  assert.ok(!prompt.includes(before.idea)); assert.doesNotMatch(prompt, /rejectedEvidence|sourcePassage|\{|\}/);
  assert.ok(prompt.length <= 8000); assert.equal(nativeRequests[1].seed, 17 + 104729);
  assert.equal(second.inspection.passed, true, 'The fresh candidate must independently pass; transport grants no acceptance.');
  assert.equal(second.inspection.openingStateGate.expectedMatch, true);
  assert.equal(second.inspection.openingStateGate.intentReview.passed, true);
  assert.equal(second.inspection.openingStateGate.intentReview.input.originalInspection.passed, true);
  assert.equal(second.inspection.openingStateGate.intentReview.input.originalInspection.openingStateGate.expectedMatch, false,
    'Frozen observed rows cannot approve themselves before the independent current-source review.');
  assert.equal([...second.inspection.openingStateGate.actorStates, ...second.inspection.openingStateGate.propStates,
    ...second.inspection.openingStateGate.sceneStates].every(row => row.verdict === 'observed'), true);
  assert.equal(second.inspection.openingStateGate.unresolvedJudgment, undefined);
  assert.ok(analystCalls.some(call => call.kind === 'opening' && call.attempt === 2 && call.schema.properties.subjectCount && call.modelId === 'analyst'));
  assert.ok(analystCalls.some(call => call.kind === 'opening' && call.attempt === 2 && call.schema.properties.sceneStates && call.modelId === 'analyst'));
  if (first.openingStateGate.evidenceBindings) assert.deepEqual(task.attempts[0].inspection.openingStateGate.evidenceBindings['scene:setting'].observedFacts[0].facts, failedSetting);
  assert.deepEqual(second.repairAuthority.rejectedCandidate.stateFindings.actorStates, first.openingStateGate.actorStates);
  assert.equal(result.materials.artifacts.find(item => item.kind === 'opening').sourceId, second.sourceId);
  assert.ok(!result.materials.artifacts.some(item => item.sourceId === task.attempts[0].sourceId));
  assert.deepEqual(p, before);
});

test('complete source-grounded source above the writer budget fails before the initial opening image is submitted', async () => {
  const revision = openingRevisionFixture(), p = { ...compiledOpeningProject(), modelId: 'writer' };
  p.idea += ' Complete unchanged human direction.'.repeat(1000);
  p.plan.shots[0].timelineProvenance = directorTimelineProvenance(p.plan.shots[0], { authorityDigest: directorTimelineAuthorityDigest(p, p.plan.shots[0]) });
  const before = structuredClone(p), f = fixture({ openingDepictionRevision: revision.port, materialInspector: { preflight: async () => ({}), inspect: async request =>
    request.task.kind === 'opening' ? boundOpeningFailure(request.source) : passInspection(request.source) } });
  await assert.rejects(f.run(p, { action: 'images' }), { code: 'director_opening_depiction_context_too_large' });
  const task = f.updates.at(-1).state.tasks.find(task => task.kind === 'opening');
  assert.equal(task.attempts?.length || 0, 0);
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 3, 'Canonical dependencies finish; no opening is submitted after its initial writer preflight fails.');
  assert.deepEqual(p, before);
  const receipt = task.initialOpeningDepiction.receipt;
  assert.equal(receipt.status, 'failed'); assert.equal(receipt.error.code, 'director_opening_depiction_context_too_large');
  assert.equal(receipt.input.target.humanDirections.idea, before.idea);
  assert.equal(receipt.input.target.allocatedSource.sourceText, before.story.script);
  assert.equal(receipt.attempts.length, 0); assert.equal(revision.calls.length, 0);
});

for (const mode of ['missing port', 'unavailable selected writer', 'invalid output', 'canceled revision', 'stale receipt'])
  test(`source-grounded opening stops before another native request for ${mode}`, async () => {
    const p = compiledOpeningProject(), before = structuredClone(p), controller = new AbortController();
    const revision = openingRevisionFixture({ generate: async () => {
      if (mode === 'canceled revision') controller.abort();
      return openingDepictionReply(mode === 'invalid output' ? '' : 'One woman in a red coat stands beside the sea at dusk, looking toward the water with her hands at her sides.');
    } });
    let port = revision.port;
    if (mode === 'missing port') port = undefined;
    if (mode === 'unavailable selected writer') port = createDirectorOpeningDepictionRevision({
      modelState: async () => ({ ready: true, models: [{ id: 'different-writer', provider: 'managed', installed: true, available: true, context: 8192 }] }),
      runtime: { generate: async () => { throw Error('Never substitute another writer.'); } },
    });
    if (mode === 'stale receipt') port = { revise: async args => ({ ...await revision.port.revise(args), inputFingerprint: '0'.repeat(64) }) };
    port = { ...(port || {}), compose: openingRevisionFixture().port.compose };
    const f = fixture({ openingDepictionRevision: port, materialInspector: { preflight: async () => ({}), inspect: async request =>
      request.task.kind === 'opening' ? boundOpeningFailure(request.source) : passInspection(request.source) } });
    const expected = {
      'missing port': { code: 'director_opening_depiction_revision_unavailable' },
      'unavailable selected writer': { code: 'director_opening_depiction_model_unavailable' },
      'invalid output': { code: 'director_opening_depiction_output_invalid' },
      'canceled revision': { name: 'AbortError' },
      'stale receipt': { code: 'director_opening_depiction_revision_stale' },
    }[mode];
    await assert.rejects(f.run(p, { action: 'images' }, { signal: controller.signal }), expected);
    const state = f.updates.at(-1).state, task = state.tasks.find(item => item.kind === 'opening'), attempt = task.attempts[0];
    assert.equal(task.attempts.length, 1); assert.equal(attempt.inspection.passed, false);
    assert.deepEqual(attempt.inspection.openingStateGate.actorStates, boundOpeningFailure({ id: attempt.sourceId }).openingStateGate.actorStates);
    assert.equal(f.calls.filter(call => call[0] === 'image').length, 4);
    assert.equal(f.calls.filter(call => call[0] === 'prepare').length, 5, 'The initial positive depiction is prepared once; no second candidate is prepared after a rejected revision.');
    assert.equal(f.calls.filter(call => call[0] === 'cancel').length, 0, 'The already finalized rejected image is not canceled.');
    assert.equal(state.status, mode === 'canceled revision' ? 'canceled' : 'failed');
    if (mode === 'missing port') assert.equal(attempt.openingDepictionRevision, undefined);
    else {
      const receipt = attempt.openingDepictionRevision.receipt;
      assert.equal(receipt.input.target.humanDirections.idea, before.idea);
      assert.equal(receipt.input.target.allocatedSource.sourceText, before.story.script);
      assert.equal(receipt.input.binding.rejectedSourceId, attempt.sourceId);
      assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
      assert.equal(receipt.attempts.length, mode === 'invalid output' ? 2 : mode === 'unavailable selected writer' ? 0 : 1);
      if (mode === 'invalid output') assert.deepEqual(receipt.attempts.map(item => item.rawOutput), [openingDepictionReply(''), openingDepictionReply('')]);
      if (mode === 'canceled revision') assert.equal(receipt.status, 'canceled');
      if (mode === 'stale receipt') assert.equal(receipt.inputFingerprint, '0'.repeat(64), 'The rejected receipt is preserved without silently rebinding it.');
    }
    assert.deepEqual(p, before);
  });

for (const mode of ['manual story authority', 'inherited same physical set']) test(`source-bound opening repair retains strict full START authority for ${mode}`, async () => {
  const p = sourceGroundedOpeningProject();
  if (mode === 'manual story authority') p.story.manualStoryEdit = true;
  else p.plan.shots.unshift({ ...structuredClone(p.plan.shots[0]), id: 'previous', beatId: 'previous-source' });
  const before = structuredClone(p), f = fixture({ openingDepictionRevision: { revise: async () => { throw Error('Strict authority must bypass depiction revision.'); } },
    materialInspector: { preflight: async () => ({}), inspect: async request =>
    request.task.kind === 'opening' && request.task.shotId === 'find' && request.attempt === 1 ? walkingOpeningFailure(request.source) : passInspection(request.source) } });
  const result = await f.run(p, { action: 'images' }), task = result.production.tasks.find(item => item.shotId === 'find');
  const repaired = task.attempts[1].settings.prompt;
  assert.match(repaired, /AUTHORITATIVE CURRENT OPENING TARGET \(unchanged\)/);
  assert.doesNotMatch(repaired, /SOURCE-OWNED READY-TO-ACT OPENING|SOURCE-PRESERVING DEPICTION CORRECTION/);
  assert.equal(task.attempts[1].repairAuthority.source, 'current-automatic-opening');
  assert.deepEqual(task.attempts[1].repairAuthority.target.start, before.plan.shots.find(shot => shot.id === 'find').continuity.start);
  assert.deepEqual(p, before);
});

test('automatic opening repair treats a wrong walking candidate as old evidence and keeps the unchanged stopped START and camera last', async () => {
  const seen = [], f = fixture({ materialInspector: { preflight: async () => ({}), inspect: async request => {
    seen.push(structuredClone({ ...request, signal: undefined }));
    return request.task.kind === 'opening' && request.attempt === 1 ? walkingOpeningFailure(request.source) : passInspection(request.source);
  } } }), p = stoppedOpeningProject(), original = structuredClone(p);
  const result = await f.run(p, { action: 'images', imageSettings: { generation: { seed: 15, steps: 8 } } });
  assert.deepEqual(p, original, 'repair must not change the saved source, future action, typed boundaries or camera');
  const task = result.production.tasks.find(item => item.kind === 'opening'), artifact = result.materials.artifacts.find(item => item.kind === 'opening');
  assert.equal(task.attempts.length, 2); assert.equal(task.attempts[0].inspection.passed, false); assert.equal(task.attempts[1].inspection.passed, true);
  const originalInspection = walkingOpeningFailure({ id: task.attempts[0].sourceId });
  const { taskFingerprint, inspectedAt, ...retainedInspection } = task.attempts[0].inspection;
  assert.deepEqual(retainedInspection, originalInspection, 'unsupported analyst wording and all observations remain diagnostic history');
  const submitted = f.calls.filter(call => call[0] === 'image'), repairedSettings = submitted.at(-1)[2].settings;
  assert.equal(submitted.length, 4); assert.equal(repairedSettings.generation.seed, 15 + 104729);
  assert.ok(repairedSettings.prompt.startsWith(task.prompt + '\nPREVIOUS REJECTED CANDIDATE FINDINGS'));
  assert.doesNotMatch(repairedSettings.prompt, /VERIFIED CORRECTION/);
  assert.ok(!repairedSettings.prompt.includes(originalInspection.repairPrompt), 'a free-text request to copy the rejected pose is not a native target');
  assert.match(repairedSettings.prompt, /Walking with one foot forward/); assert.match(repairedSettings.prompt, /may be another person/);
  assert.match(repairedSettings.prompt, /observed defects, not the requested depiction/);
  const marker = '\nAUTHORITATIVE CURRENT OPENING TARGET (unchanged): ';
  const target = JSON.parse(repairedSettings.prompt.slice(repairedSettings.prompt.lastIndexOf(marker) + marker.length));
  assert.deepEqual(target.start, original.plan.shots[0].continuity.start);
  assert.equal(target.startState, original.plan.shots[0].startState);
  assert.deepEqual(target.camera, { shotSize: 'wide', angle: 'eye-level', focusEntityId: 'mara', frameCast: original.plan.shots[0].camera.frameCast });
  assert.deepEqual(target.visibleActorIds, ['mara']);
  assert.equal(target.world.layout, original.story.continuity.groups[0].layout);
  assert.deepEqual(target.actorLabels, [{ id: 'mara', name: 'Mara' }]);
  assert.ok(!repairedSettings.prompt.includes(original.plan.shots[0].action), 'the later walking event remains source authority, not a still-image action instruction');
  assert.equal(task.openingAuthority.currentAction, original.plan.shots[0].action);
  assert.equal(seen.filter(request => request.task.kind === 'opening')[1].task.openingAuthority.currentAction, original.plan.shots[0].action);
  assert.equal(task.attempts[0].repairAuthority, undefined);
  assert.equal(task.attempts[1].repairAuthority.source, 'current-automatic-opening');
  assert.equal(task.attempts[1].repairAuthority.taskFingerprint, task.fingerprint);
  assert.equal(task.attempts[1].repairAuthority.rejectedSourceId, task.attempts[0].sourceId);
  assert.deepEqual(task.attempts[1].repairAuthority.target, target);
  assert.equal(artifact.provenance.settings.prompt, repairedSettings.prompt); assert.equal(artifact.sourceId, task.attempts[1].sourceId);
  assert.deepEqual(artifact.provenance.openingAuthority.start, original.plan.shots[0].continuity.start);
});

for (const mode of ['manual whole prompt', 'stale physical provenance']) test(`opening repair preserves the existing free correction path for ${mode}`, async () => {
  const p = stoppedOpeningProject();
  if (mode === 'manual whole prompt') p.plan.shots[0].prompt = 'User authored: let Mara stand still at the station in a low close-up.';
  else p.plan.shots[0].startState = 'A new opening state authored after the saved physical-state digest.';
  const original = structuredClone(p), f = fixture({ materialInspector: { preflight: async () => ({}), inspect: async request =>
    request.task.kind === 'opening' && request.attempt === 1 ? walkingOpeningFailure(request.source) : passInspection(request.source) } });
  const result = await f.run(p, { action: 'images' });
  assert.deepEqual(p, original);
  const task = result.production.tasks.find(item => item.kind === 'opening'), repair = f.calls.filter(call => call[0] === 'image').at(-1)[2].settings;
  assert.equal(task.openingAuthority, undefined);
  assert.equal(repair.prompt, task.prompt + '\nVERIFIED CORRECTION: ' + task.attempts[0].inspection.repairPrompt);
  assert.doesNotMatch(repair.prompt, /AUTHORITATIVE CURRENT OPENING TARGET/);
  assert.equal(task.attempts[1].repairAuthority, undefined);
  assert.equal(task.attempts[0].inspection.repairPrompt, walkingOpeningFailure({ id: task.attempts[0].sourceId }).repairPrompt);
});

test('material pixel inspection hands finalized native models off with their captured binding and preserves a candidate if the handoff fails', async () => {
  const releases = [], inspections = [], binding = { registryId: 'comfy:authoring', identity: 'image-installation-one' };
  const f = fixture({ images: { getJob: async (env, id) => ({ promptId: id, status: 'complete', executionBinding: binding, files: [{ filename: id + '.png' }] }) },
    prepareMaterialInspection: async (env, input) => { assert.equal(env, 'authoring'); assert.deepEqual(input.executionBinding, binding); releases.push(input); return { requested: true, reason: 'visual-inspection' }; },
    materialInspector: { preflight: async () => ({}), inspect: async request => { inspections.push(request); assert.equal(releases.length, inspections.length); return passInspection(request.source); } },
  });
  const result = await f.run(project(), { action: 'images' });
  assert.equal(result.production.status, 'complete'); assert.equal(releases.length, 3);
  assert.ok(result.production.tasks.every(task => task.attempts[0].inspectionMemoryRelease.requested === true));
  const failed = fixture({ prepareMaterialInspection: async () => { throw Object.assign(Error('A different job owns the GPU.'), { code: 'director_inspection_memory_unavailable' }); },
    materialInspector: { preflight: async () => ({}), inspect: async () => { throw Error('Must not load the analyst after failed handoff'); } } });
  await assert.rejects(failed.run(project(), { action: 'images' }), { code: 'director_inspection_memory_unavailable' });
  assert.equal(failed.calls.filter(call => call[0] === 'image').length, 1);
  assert.ok(failed.updates.at(-1).state.tasks[0].attempts[0].sourceId);
  assert.equal(failed.updates.at(-1).state.tasks[0].status, 'failed');
});

test('canceling pixel inspection stops before committing the candidate and does not cancel its already finalized native job', async () => {
  const controller = new AbortController(), f = fixture({ materialInspector: { preflight: async () => ({}), inspect: async request => {
    assert.equal(request.signal, controller.signal); controller.abort(); return passInspection(request.source);
  } } });
  await assert.rejects(f.run(project(), { action: 'images' }, { signal: controller.signal }), { name: 'AbortError' });
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 1); assert.equal(f.calls.filter(call => call[0] === 'cancel').length, 0);
  assert.equal(f.updates.at(-1).state.status, 'canceled'); assert.equal(f.updates.at(-1).state.tasks[0].status, 'canceled');
  assert.ok(!f.updates.some(update => update.result?.materials?.artifacts?.length));
});

test('unverified saved candidates are inspected in place, while verified materials remain ready without extra image or analyst requests', async () => {
  const p = project(); Object.assign(p, await fixture().run(p, { action: 'images' }));
  const before = p.materials.artifacts.map(item => item.sourceId), inspections = [], f = fixture({ materialInspector: { preflight: async () => ({}), inspect: async request => {
    inspections.push(request.source.id); return passInspection(request.source);
  } } });
  assert.deepEqual(directorMaterialState({ ...p, materials: { ...p.materials, verificationRequired: true } }).readyShotIds, []);
  Object.assign(p, await f.run(p, { action: 'images' }));
  assert.deepEqual(inspections, before); assert.equal(f.calls.filter(call => call[0] === 'image').length, 0);
  assert.equal(p.materials.artifacts.length, 3); assert.ok(p.materials.artifacts.every(item => item.inspection.passed));
  assert.deepEqual(directorMaterialState(p).readyShotIds, ['find']);
  await f.run(p, { action: 'images' }); assert.equal(inspections.length, 3);
});

test('a retired opening approval bypasses the completed shortcut and rechecks only its existing pixels', async () => {
  const p = project(), first = fixture({ materialInspector: { preflight: async () => ({}), inspect: async request => passInspection(request.source) } });
  Object.assign(p, await first.run(p, { action: 'images' }));
  const original = structuredClone(p.materials.artifacts), opening = p.materials.artifacts.find(item => item.kind === 'opening');
  delete opening.inspection.inspectionVersion;
  const inspected = [], next = fixture({ materialInspector: { preflight: async () => ({}), inspect: async request => {
    inspected.push({ kind: request.task.kind, sourceId: request.source.id }); return passInspection(request.source);
  } } });
  Object.assign(p, await next.run(p, { action: 'images' }));
  assert.deepEqual(inspected, [{ kind: 'opening', sourceId: opening.sourceId }]);
  assert.equal(next.calls.filter(call => call[0] === 'image').length, 0);
  const generation = artifacts => artifacts.map(({ id, sourceId, promptId, fingerprint, provenance }) => ({ id, sourceId, promptId, fingerprint, provenance }));
  assert.deepEqual(generation(p.materials.artifacts), generation(original));
  assert.equal(p.materials.artifacts.find(item => item.kind === 'opening').inspection.inspectionVersion, DIRECTOR_OPENING_INSPECTION_VERSION);
  assert.deepEqual(p.materials.artifacts.filter(item => item.kind !== 'opening'), original.filter(item => item.kind !== 'opening'));
  assert.deepEqual(directorMaterialState(p).readyShotIds, ['find']);
});

test('a cached completed native job receives a fresh QA-inclusive attempt clock without counting the paused history', async t => {
  const oldStart = '2026-10-07T00:00:00Z', oldFinish = '2026-10-07T00:00:08Z', currentStart = Date.parse('2026-10-08T06:13:00.000Z');
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(oldFinish) });
  const p = project(); Object.assign(p, await fixture().run(p, { action: 'images' }));
  const original = structuredClone(p.materials.artifacts), oldProduction = structuredClone(p.production);
  t.mock.timers.setTime(currentStart);
  const during = [], f = fixture({ materialInspector: { preflight: async () => ({}), inspect: async request => {
    assert.equal(Date.parse(request.task.attemptStartedAt), Date.now());
    t.mock.timers.tick(12000);
    during.push({ task: structuredClone(request.task), now: Date.now() });
    return passInspection(request.source);
  } } });
  const result = await f.run(p, { action: 'images' });
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 0, 'every owned candidate is inspected in place');
  assert.deepEqual(result.materials.artifacts.map(item => item.sourceId), original.map(item => item.sourceId));
  assert.deepEqual(p.production, oldProduction, 'the previous run remains unchanged');
  for (const [index, task] of result.production.tasks.entries()) {
    const receipt = task.attempts[0];
    assert.equal(Date.parse(task.attemptStartedAt), currentStart + index * 12000);
    assert.equal(Date.parse(task.attemptFinishedAt) - Date.parse(task.attemptStartedAt), 12000);
    assert.equal(receipt.startedAt, task.attemptStartedAt); assert.equal(receipt.finishedAt, task.attemptFinishedAt);
    assert.deepEqual(receipt.nativeJobTiming, { startedAt: oldStart, finishedAt: oldFinish });
    assert.deepEqual(result.materials.artifacts[index].provenance.nativeJobTiming, original[index].provenance.nativeJobTiming);
    assert.equal(result.materials.artifacts[index].createdAt, original[index].createdAt);
    const active = resolveDirectorProductionExecution({ production: { status: 'running', environmentId: 'authoring', tasks: [during[index].task] }, now: during[index].now });
    assert.equal(active.elapsedMs, 12000); assert.equal(active.stage, 'inspecting'); assert.equal(active.value, null);
    const complete = resolveDirectorProductionExecution({ production: result.production, task, now: Date.now() + 900000 });
    assert.equal(complete.elapsedMs, 12000);
  }
});

test('new generation and failed QA finish their own attempt clocks while preserving real native generation timing', async t => {
  const currentStart = Date.parse('2026-10-08T06:13:00.000Z'); t.mock.timers.enable({ apis: ['Date'], now: currentStart });
  const nativeTimes = [], f = fixture({ images: { getJob: async (environmentId, promptId) => {
    const startedAt = new Date(Date.now()).toISOString(); t.mock.timers.tick(8000); const finishedAt = new Date(Date.now()).toISOString();
    nativeTimes.push({ startedAt, finishedAt }); return { promptId, status: 'complete', files: [{ filename: promptId + '.png' }], startedAt, finishedAt };
  } }, materialInspector: { preflight: async () => ({}), inspect: async request => { t.mock.timers.tick(12000); return passInspection(request.source); } } });
  const result = await f.run(project(), { action: 'images' });
  for (const [index, task] of result.production.tasks.entries()) {
    assert.equal(Date.parse(task.attemptFinishedAt) - Date.parse(task.attemptStartedAt), 20000);
    assert.deepEqual(task.attempts[0].nativeJobTiming, nativeTimes[index]);
    assert.deepEqual(result.materials.artifacts[index].provenance.nativeJobTiming, nativeTimes[index]);
    assert.equal(task.startedAt, nativeTimes[index].startedAt); assert.equal(task.finishedAt, nativeTimes[index].finishedAt);
    assert.equal(resolveDirectorProductionExecution({ production: result.production, task, now: Date.now() }).elapsedMs, 20000);
  }
  const failed = fixture({ materialInspector: { preflight: async () => ({}), inspect: async () => { t.mock.timers.tick(7000); throw Object.assign(Error('QA failed.'), { code: 'inspection-failed' }); } } });
  await assert.rejects(failed.run(project(), { action: 'images' }), { code: 'inspection-failed' });
  const saved = failed.updates.at(-1).state, task = saved.tasks[0];
  assert.equal(Date.parse(task.attemptFinishedAt) - Date.parse(task.attemptStartedAt), 7000);
  assert.equal(task.attempts[0].finishedAt, task.attemptFinishedAt); assert.equal(task.attempts[0].inspection, null);
  assert.equal(resolveDirectorProductionExecution({ production: saved, task, now: Date.now() + 900000 }).elapsedMs, 7000);
});

test('resuming the acknowledged complete job after failed QA starts a new inspection clock, never the original job clock', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-07T00:00:08Z') });
  const p = project(), inspections = []; let failFirst = true;
  const f = fixture({ materialInspector: { preflight: async () => ({}), inspect: async request => {
    if (failFirst) throw Object.assign(Error('Prior QA could not resolve the image.'), { code: 'inspection-failed' });
    t.mock.timers.tick(12000); inspections.push({ task: structuredClone(request.task), now: Date.now() }); return passInspection(request.source);
  } } });
  await assert.rejects(f.run(p, { action: 'images' }), { code: 'inspection-failed' });
  p.production = f.updates.at(-1).state; const prior = structuredClone(p.production);
  const currentStart = Date.parse('2026-10-08T06:13:00.000Z'); t.mock.timers.setTime(currentStart); failFirst = false;
  const result = await f.run(p, { action: 'images' }), current = result.production.tasks[0];
  assert.equal(current.promptId, prior.tasks[0].promptId); assert.equal(current.promptId, 'image-1');
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 3, 'the first completed job is recovered; only the two subsequent materials are submitted');
  assert.equal(inspections[0].task.startedAt, '2026-10-07T00:00:00Z');
  assert.equal(inspections[0].task.finishedAt, '2026-10-07T00:00:08Z');
  assert.equal(Date.parse(inspections[0].task.attemptStartedAt), currentStart);
  assert.equal(resolveDirectorProductionExecution({ production: { status: 'running', environmentId: 'authoring', tasks: [inspections[0].task] }, now: inspections[0].now }).elapsedMs, 12000);
  assert.equal(resolveDirectorProductionExecution({ production: result.production, task: current, now: Date.now() }).elapsedMs, 12000);
  assert.deepEqual(current.attempts[0].nativeJobTiming, { startedAt: '2026-10-07T00:00:00Z', finishedAt: '2026-10-07T00:00:08Z' });
  assert.deepEqual(p.production, prior);
});

test('an inconsistent image inspection fails closed instead of accepting a nominal pass with visible issues', async () => {
  const f = fixture({ materialInspector: { preflight: async () => ({}), inspect: async () => ({ passed: true, issues: [{ code: 'identity', message: 'Different face.' }] }) } });
  await assert.rejects(f.run(project(), { action: 'images' }), { code: 'director_material_inspection_invalid' });
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 1); assert.ok(!f.updates.some(update => update.result?.materials?.artifacts?.length));
});

test('failed material inspection persists original diagnostic evidence on its failed attempt without publishing approval', async () => {
  const diagnostics = { taskId: 'character_mara', materialAttempt: 1, environmentId: 'authoring', sourceId: 'image-1', sourceHash: 'a'.repeat(64),
    model: { id: 'analyst', name: 'Local image analyst', provider: 'managed' }, phase: 'material-comparison',
    candidateCastObservation: { visiblePeople: 1, visibleAnimals: 0, description: 'One man beside the pillar.', uncertainties: ['The edge shape could be another living figure.'] },
    calls: [{ phase: 'candidate-cast', attempt: 1, status: 'accepted', output: { visiblePeople: 1, visibleAnimals: 0, description: 'One man beside the pillar.', uncertainties: ['The edge shape could be another living figure.'] } },
      ...[1, 2].map(attempt => ({ phase: 'material-comparison', attempt, status: 'rejected', errorStage: 'normalizer', output: { passed: true, description: `Optimistic answer ${attempt}.`, issues: [], repairPrompt: '' },
        error: { code: 'director_material_inspection_invalid', message: 'The isolated candidate observation has unresolved cast uncertainty.' }, ...(attempt === 2 ? { correction: 'The isolated candidate observation has unresolved cast uncertainty.' } : {}) }))] };
  const intentFailure = { status: 'failed', pixelApproval: false, inputFingerprint: 'b'.repeat(64),
    attempts: [{ status: 'rejected', rawOutput: { passed: false, neededChanges: ['Compare the unresolved scene relationship.'] },
      error: { code: 'director_opening_intent_output_invalid', message: 'Original structured answer did not validate.' } }],
    error: { code: 'director_opening_intent_output_invalid', message: 'Original structured answer did not validate.' } };
  const failure = Object.assign(Error('The isolated candidate observation has unresolved cast uncertainty.'), { code: 'director_material_inspection_invalid', inspectionDiagnostics: diagnostics, openingIntentReview: intentFailure });
  const f = fixture({ materialInspector: { preflight: async () => ({}), inspect: async () => { throw failure; } } });
  await assert.rejects(f.run(project(), { action: 'images' }), { code: failure.code });
  const saved = JSON.parse(JSON.stringify(f.updates.at(-1).state)), task = saved.tasks[0], receipt = task.attempts[0];
  assert.equal(saved.status, 'failed'); assert.equal(saved.errorCode, failure.code);
  assert.equal(task.status, 'failed'); assert.equal(task.errorCode, failure.code); assert.equal(task.attempts.length, 1);
  assert.equal(receipt.inspection, null); assert.equal(receipt.errorCode, failure.code);
  assert.deepEqual(receipt.inspectionDiagnostics, diagnostics);
  assert.deepEqual(receipt.openingIntentReview, intentFailure);
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 1); assert.equal(saved.tasks[1].status, 'pending');
  assert.ok(!f.updates.some(update => update.result?.materials?.artifacts?.length));
  diagnostics.calls[1].output.description = 'Changed after persistence';
  assert.equal(receipt.inspectionDiagnostics.calls[1].output.description, 'Optimistic answer 1.');
  intentFailure.attempts[0].rawOutput.passed = true;
  assert.equal(receipt.openingIntentReview.attempts[0].rawOutput.passed, false);
});

test('automatic missing-opening preparation preserves the saved image profile and nested sampler settings', async () => {
  const p = project(), f = fixture();
  Object.assign(p, await f.run(p, { action: 'images', imageSettings: { recipeId: 'krea2', width: 768, height: 1024, generation: { steps: 12, seed: 55, cfg: 2 } } }));
  p.plan.shots[0].startState += ' The clock reads noon.';
  Object.assign(p, await f.run(p, { action: 'images' }));
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 4);
  assert.deepEqual(f.calls.filter(call => call[0] === 'image').at(-1)[2].settings.generation, { steps: 12, seed: 55, cfg: 2 });
  assert.equal(p.materials.artifacts.length, 4);
});

test('a supported canonical cast plate keeps two-character openings on the reference edit engine and discloses its actual two inputs', async () => {
  const submissions = [], capability = { available: true, supportsReferences: true, maxReferenceImages: 2, steps: 20,
    referenceGrouping: { available: true, maxCharacters: 8, maxLocations: 1, maxNativeInputs: 2 } }, p = project();
  p.story.characters.push({ id: 'eli', name: 'Eli', appearance: 'A gray jacket', referenceIds: [] }); p.plan.shots[0].characterIds.push('eli');
  const f = fixture({ conditionedImages: { catalog: async () => capability,
    prepare: async (environmentId, request) => { assert.equal(request.references.length, 3); return { steps: 20, nativeInputCount: 2, castPlate: { members: request.references.filter(item => item.kind === 'character').map(item => ({ id: item.id, sourceId: item.sourceId })) } }; },
    generate: async (environmentId, request) => { submissions.push(request); return { prompt_id: 'grouped-opening', settings: { engine: 'reference-edit', steps: 20, crop: { width: 512, height: 768 } } }; },
    getJob: async () => ({ status: 'complete', files: [{ filename: 'opening.png' }] }),
  } });
  const catalog = await f.service.catalog(p);
  assert.equal(catalog.openingImages.maxReferenceImages, 2);
  assert.deepEqual([catalog.openingImages.perShot[0].conditioning, catalog.openingImages.perShot[0].dependencyCount, catalog.openingImages.perShot[0].nativeInputCount, catalog.openingImages.perShot[0].castPlate], ['reference', 3, 2, true]);
  const result = await f.run(p, { action: 'images' }), opening = result.materials.artifacts.find(item => item.kind === 'opening');
  assert.equal(f.calls.filter(call => call[0] === 'image').length, 3, 'Only canonical identities and the empty location use the text image profile.');
  assert.equal(submissions.length, 1); assert.equal(opening.conditioning, 'reference'); assert.equal(opening.provenance.settings.steps, 20);
  assert.equal(opening.provenance.conditioningSettings.nativeInputCount, 2); assert.equal(opening.provenance.conditioningSettings.castPlate.members.length, 2);
});

test('original linked character pixels use reference edit before the canonical identity is verified and supplied to later openings', async () => {
  const seen = [], p = project(); p.references.push({ id: 'portrait', role: 'auto', sourceId: 'original-person', label: 'Original person' }); p.story.characters[0].referenceIds = ['portrait'];
  const f = fixture({ materialInspector: { preflight: async () => ({}), inspect: async request => passInspection(request.source) }, conditionedImages: {
    catalog: async () => ({ available: true, supportsReferences: true, maxReferenceImages: 2, steps: 20, profileId: 'actual-edit' }),
    prepare: async (environmentId, request) => ({ steps: 20, sourceReferenceIds: request.references.map(item => item.sourceId) }),
    generate: async (environmentId, request) => { seen.push(structuredClone(request)); return { prompt_id: 'edit-' + request.task.kind, settings: { engine: 'reference-edit', steps: 20 } }; },
    getJob: async (environmentId, id) => ({ status: 'complete', files: [{ filename: id + '.png' }] }),
  } });
  const before = structuredClone(p.references), catalog = await f.service.catalog(p);
  assert.equal(catalog.canonicalImages.perEntity[0].conditioning, 'reference'); assert.equal(catalog.canonicalImages.perEntity[0].steps, 20);
  const result = await f.run(p, { action: 'images' });
  assert.deepEqual(seen.map(item => item.task.kind), ['character', 'opening']); assert.equal(seen[0].references[0].sourceId, 'original-person');
  assert.equal(seen[1].references[0].sourceId, 'edit-character'); assert.equal(seen[1].references[0].inspection.passed, true);
  assert.equal(result.materials.artifacts[0].provenance.settings.steps, 20); assert.deepEqual(p.references, before);
});
