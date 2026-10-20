import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createDirectorExecution, directorRecipeDurationLimits, directorShotPrompt, directorExecutionVerificationContext } from '../backend/director-execution.mjs';
import { createComfyVideoProjects } from '../backend/comfy-video-projects.mjs';
import { directorMaterialTasks, directorMaterialArtifact, attachDirectorMaterials, DIRECTOR_OPENING_INSPECTION_VERSION } from '../backend/director-materials.mjs';
import { directorContinuityStateDigest, directorContinuityStateText, directorStructuredShotPrompt, directorPromptProvenance, directorTimelineProvenance, DIRECTOR_NATIVE_PROMPT_VERSION } from '../backend/director-shot-contract.mjs';
import { normalizeDirectorShotSchedule, normalizeDirectorShotTimeline } from '../backend/director-shot-timeline.mjs';
import { DIRECTOR_H3_NATIVE_PROMPT_VERSION } from '../backend/director-h3-native-prompt.mjs';
import { directorOpeningRequirementFingerprint, directorOpeningRequirementPolicy, directorOpeningRequirementContext, directorApprovedOpeningEvidence } from '../backend/director-opening-requirements.mjs';
import { createComfyVideoService } from '../backend/comfy-video-service.mjs';
import { h3RefFixtureSchemas } from './helpers/comfy-video-h3-ref-fixture.mjs';
import { directorSemanticVerificationFingerprint, directorShotVerificationFingerprint } from '../backend/director-verification-context.mjs';
import { createDirectorTakeInspector } from '../backend/director-take-inspector.mjs';
import { bindDirectorOpeningProofFixture } from './helpers/director-opening-criteria-fixture.mjs';
import { directorTimelineAuthorityDigest } from '../backend/director-plan.mjs';
import { directorGeneratedStoryScriptDigest, directorGeneratedStoryInputAuthorityDigest } from '../backend/director-story.mjs';
import { createDirectorShotExecutionProjection } from '../backend/director-shot-execution-projection.mjs';
import { bindReviewedProductionFixture } from './helpers/director-reviewed-production-fixture.mjs';
import { directorReviewedProductionAuthority, directorWithReviewedProductionSnapshot } from '../backend/director-production-source.mjs';
import { directorPlanSemanticReviewCurrent } from '../backend/director-plan-semantic-review.mjs';

const copy = value => structuredClone(value);
const sorted = value => Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value;
const contextHash = value => createHash('sha256').update(JSON.stringify(sorted(value))).digest('hex');
const passedTake = take => ({ passed: true, issues: [], repairPrompt: '', description: 'The sampled pixels preserve identity, action and endpoint.',
  scope: 'sampled-video-pixels', sourceHashes: { takeRevision: 'a'.repeat(64) }, displayedTrim: { start: take.trimStart || 0, end: take.trimEnd ?? take.settings.frames / take.settings.fps } });
const takeInspector = { preflight: async () => ({}), inspect: async ({ take }) => passedTake(take) };
const profiles = [{ id: 'ltx23', name: 'LTX 2.3', available: true, modes: ['text', 'image'], supportsLastFrame: false,
  defaults: { recipeId: 'ltx23', mode: 'text', width: 640, height: 384, frames: 49, fps: 24, steps: 20, cfg: 3, seed: 7,
    models: { primary: 'chosen.safetensors', textEncoder: 'encoder.safetensors', projection: 'projection.safetensors', vae: 'video.safetensors' },
    loras: [], generateAudio: false, output: { format: 'mp4', folder: '', embedWorkflow: true } },
  limits: { frames: { min: 9, max: 241, step: 8, offset: 1 } } },
  { id: 'minimax-h3', name: 'H3', available: true, modes: ['text', 'image'], supportsLastFrame: true,
    defaults: { recipeId: 'minimax-h3', fps: 24, frames: 124, width: 1344, height: 768, steps: 20, cfg: 1, seed: 42,
      models: { primary: 'h3-custom.safetensors', textEncoder: 'h3-encoder.safetensors', vae: 'h3-video.safetensors' }, loras: [], generateAudio: false },
    limits: { frames: { min: 124, max: 362, step: 17, offset: 5 } } },
  { id: 'wan22', name: 'Wan', available: true, modes: ['image'], supportsLastFrame: false,
    defaults: { recipeId: 'wan22', fps: 16, frames: 49, width: 640, height: 384, steps: 20, cfg: 3.5, seed: 42, models: { primary: 'wan-high.safetensors', secondary: 'wan-low.safetensors' } },
    limits: { frames: { min: 9, max: 241, step: 4, offset: 1 } } }];

function project(overrides = {}) {
  return { id: 'director-one', name: 'A short film', revision: 1, environmentId: 'env', recipeId: 'ltx23',
    videoSettings: copy(profiles[0].defaults), execution: null,
    plan: { title: 'A short film', synopsis: 'An arrival.', bible: '', shots: [
      { id: 'arrival', scene: 1, title: 'Arrival', description: 'An arrival.', prompt: 'A person walks into the station.', duration: 3, connection: 'cut', sourceId: '', lastSourceId: '' },
      { id: 'approach', scene: 1, title: 'Approach', description: 'A closer view.', prompt: 'Continue walking toward the platform.', duration: 4, connection: 'continue', sourceId: '', lastSourceId: '' },
      { id: 'train', scene: 2, title: 'Train', description: 'A departure.', prompt: 'A train departs at dawn.', duration: 2, connection: 'cut', sourceId: '', lastSourceId: '' },
    ] }, ...overrides };
}
function referenceProject() {
  const p = project({ recipeId: 'minimax-h3-ref2va', videoSettings: { ...copy(profiles[1].defaults), recipeId: 'minimax-h3-ref2va', samplingProfileId: 'base' }, references: [
    { id: 'mara', sourceId: 'reference-mara', label: 'Mara', role: 'character', description: 'A red coat.' },
    { id: 'station', sourceId: 'reference-station', label: 'Station', role: 'location', description: 'A quiet platform.' },
  ] });
  p.plan.shots.forEach(shot => { shot.connection = 'cut'; shot.referenceIds = ['mara']; shot.prompt = '<Reference mara> walks toward the camera and stops.'; });
  p.plan.shots[0].referenceIds = ['station', 'mara'];
  p.plan.shots[0].prompt = '<Reference mara> walks into <Reference station> and stops.';
  return p;
}
const referenceProfile = () => ({ ...copy(profiles[1]), id: 'minimax-h3-ref2va', name: 'H3 Ref2VA', modes: ['reference'], supportsLastFrame: false,
  supportsReferenceImages: true, maxReferenceImages: 9, version: 'native-ref-v1',
  defaults: { ...copy(profiles[1].defaults), recipeId: 'minimax-h3-ref2va', mode: 'reference', samplingProfileId: 'base', refImageSize: 'match' },
  samplingProfiles: [{ id: 'base', steps: 20 }, { id: 'lightx2v-ref2va-4step', steps: 4, fixedSteps: true }] });

function managedReferenceProject() {
  const p = referenceProject();
  p.story = { id: 'story-one', status: 'confirmed', bible: 'Mara wears a red coat in the quiet station.', characters: [
    { id: 'character-mara', name: 'Mara', appearance: 'One woman in a red coat.', referenceIds: ['mara'] },
  ], locations: [{ id: 'location-station', name: 'Station', description: 'A quiet station platform.', referenceIds: ['station'] }] };
  p.plan.storyId = p.story.id;
  for (const shot of p.plan.shots) Object.assign(shot, { characterIds: ['character-mara'], locationId: 'location-station',
    startState: 'Mara stands inside the station.', action: 'Mara takes one slow step.', endState: 'Mara stops beside the platform.' });
  p.plan.shots[1].connection = 'continue';
  return p;
}

function prepareFilmMaterials(p) {
  const imageSettings = { recipeId: 'film-stills', width: 768, height: 512 };
  for (;;) {
    const task = directorMaterialTasks(p, { imageSettings })[0];
    if (!task) break;
    const source = { id: `film-${task.kind}-${task.entityId || task.shotId}`, url: '/api/film-material/' + task.id };
    const artifact = directorMaterialArtifact(p, task, source, { promptId: 'still-' + task.id, fileIndex: 0,
      generationEnvironmentId: 'env', settings: imageSettings, conditioning: task.kind === 'opening' ? 'reference' : 'text',
      ...(p.story.continuity ? { inspection: { passed: true, issues: [], sourceHash: 'test-pixels', ...(task.kind === 'opening' ? { inspectionVersion: DIRECTOR_OPENING_INSPECTION_VERSION } : {}) } } : {}) });
    Object.assign(p, attachDirectorMaterials(p, [artifact], imageSettings));
  }
  return p.materials.artifacts;
}

function fixture({ recipes = profiles, invalidSource = '', invalidModel = '', offline = false, offlineEnvironments = [], probeTake, onPrepare, extractFrame, sourcePort, inspector = takeInspector, executionProjection } = {}) {
  const records = new Map(), calls = { creates: [], saves: [], generations: [], stops: [], exports: [], preparations: [], preflights: [], catalogs: [], sourceCopies: [], verifications: [] };
  let jobs = 0, runs = 0;
  function get(env, id) { const result = records.get(id); assert.equal(result.environmentId, env); return copy(result); }
  function commit(env, id, body) {
    const current = get(env, id); assert.equal(body.revision, current.revision);
    if (['running', 'stopping'].includes(current.run?.status) || current.exports.some(item => item.status === 'exporting')) throw Object.assign(Error('Busy'), { statusCode: 409 });
    if (body.scenes) current.scenes = body.scenes.map(scene => ({ ...copy(scene), candidates: copy(current.scenes.find(prior => prior.id === scene.id)?.candidates || []) }));
    if (body.timeline) current.timeline = body.timeline.map(clip => ({ ...copy(clip), sourceInfo: clip.sourceInfo || { duration: 3, url: '/api/recorded-video/' + clip.source.promptId } }));
    if (body.name) current.name = body.name;
    if (Object.hasOwn(body, 'audioTrack')) current.audioTrack = copy(body.audioTrack);
    if (body.autoReleaseMemory !== undefined) current.autoReleaseMemory = body.autoReleaseMemory;
    for (const scene of current.scenes) {
      const selected = scene.candidates.find(candidate => candidate.promptId === scene.selectedCandidateId);
      scene.staleContinuation = Boolean(selected?.continuation?.sceneId && selected.continuation.candidateId !== current.scenes.find(source => source.id === selected.continuation.sceneId)?.selectedCandidateId);
    }
    current.revision++; records.set(id, current); return copy(current);
  }
  const videoProjects = {
    async create(env, body) {
      calls.creates.push({ env, body: copy(body) });
      const result = { id: 'video-' + (records.size + 1), environmentId: env, name: body.name, revision: 1, autoReleaseMemory: body.autoReleaseMemory !== false,
        scenes: body.scenes.map(scene => ({ ...copy(scene), candidates: [], selectedCandidateId: null, trimStart: scene.trimStart || 0, trimEnd: scene.trimEnd ?? null })), timeline: [], run: null, exports: [] };
      records.set(result.id, result); return copy(result);
    },
    async get(env, id) { return get(env, id); },
    async configureDirectorVerification(env, id, { revision, ownerId, project }) { const current = get(env, id); assert.equal(revision, current.revision);
      calls.verifications.push({ env, id, ownerId, project: copy(project) });
      current.directorVerification = { ownerId, contextFingerprint: directorSemanticVerificationFingerprint(project), required: true }; current.directorContext = copy(project); current.revision++; records.set(id, current); return copy(current); },
    async save(env, id, body) { calls.saves.push({ env, id, body: copy(body) }); return commit(env, id, body); },
    async generate(env, id, body) {
      calls.generations.push({ env, id, body: copy(body) });
      const current = get(env, id); assert.equal(body.revision, current.revision);
      current.run = { id: 'run-' + ++runs, status: 'running', executionEnvironmentId: body.executionEnvironmentId || env, sceneIds: body.sceneIds, currentSceneId: body.sceneIds[0] }; current.revision++;
      records.set(id, current); return copy(current);
    },
    async stop(env, id) {
      calls.stops.push({ env, id });
      const current = get(env, id); current.run.status = 'canceled'; current.revision++; records.set(id, current); return copy(current);
    },
    async exportProject(env, id, body) {
      calls.exports.push({ env, id, body: copy(body) });
      const current = get(env, id); assert.equal(body.revision, current.revision);
      current.exports.push({ id: 'export-one', status: 'exporting', format: body.format, url: '' }); current.revision++; records.set(id, current); return copy(current);
    },
  };
  function finish(id, { failAt } = {}) {
    const current = records.get(id);
    for (const sceneId of current.run.sceneIds) {
      const scene = current.scenes.find(item => item.id === sceneId), source = scene.continuation && current.scenes.find(item => item.id === scene.continuation.sceneId);
      const continuation = source ? { sceneId: source.id, candidateId: source.selectedCandidateId, trimEnd: source.trimEnd ?? null,
        ...(scene.continuation.target ? { target: scene.continuation.target } : {}) } : null;
      const promptId = 'job-' + ++jobs, failed = failAt === sceneId;
      scene.candidates.push({ promptId, environmentId: current.run.executionEnvironmentId || current.environmentId, status: failed ? 'failed' : 'complete', runId: current.run.id,
        settings: copy(scene.settings), continuation, files: failed ? [] : [{ filename: promptId + '.mp4', mimeType: 'video/mp4', url: '/api/video/jobs/' + promptId + '/files/0' }],
        ...(current.directorVerification ? { qualityReview: { ...copy(current.directorVerification),
          ...(current.directorContext?.verificationMode === 'per-shot-v1' ? { shotId: sceneId, contextFingerprint: directorShotVerificationFingerprint(current.directorContext, sceneId) } : {}),
          status: 'passed', ...passedTake({ settings: scene.settings, trimStart: scene.trimStart, trimEnd: scene.trimEnd }) } } : {}),
        ...(failed ? { error: 'A generation failed.' } : {}) });
      scene.selectedCandidateId = promptId; scene.staleContinuation = false;
      if (continuation) scene.continuation = continuation;
      current.run.currentSceneId = sceneId;
      if (failed) { current.run.status = 'failed'; current.run.error = 'A generation failed.'; break; }
    }
    if (current.run.status !== 'failed') current.run.status = 'complete';
    for (const scene of current.scenes) {
      const selected = scene.candidates.find(item => item.promptId === scene.selectedCandidateId);
      if (selected?.continuation) scene.staleContinuation = selected.continuation.candidateId !== current.scenes.find(item => item.id === selected.continuation.sceneId).selectedCandidateId;
    }
    current.revision++;
  }
  const execution = createDirectorExecution({ videoProjects, probeTake, takeInspector: inspector, extractFrame, executionProjection,
    videoCatalog: async env => { calls.catalogs.push(env); return { recipes: copy(recipes) }; },
    getEnvironment: async id => { if (offline || offlineEnvironments.includes(id)) throw Object.assign(Error('Offline'), { statusCode: 409 }); return { id }; },
    sources: { async clone(owner, sourceId, target) { calls.sourceCopies.push({ owner, sourceId, target }); return { id: target + '-' + sourceId }; }, ...sourcePort },
    videoPreflight: async (env, body) => {
      calls.preflights.push({ env, body: copy(body) });
      if (body.settings.models.primary === invalidModel && invalidModel) throw Object.assign(Error('Choose an installed model.'), { statusCode: 400 });
      return { settings: copy(body.settings) };
    },
    prepare: async (env, body) => {
      calls.preparations.push({ env, body: copy(body) });
      await onPrepare?.(env, body);
      if (body.settings.models.primary === invalidModel && invalidModel) throw Object.assign(Error('Choose an installed model.'), { statusCode: 400 });
      if ([body.settings.sourceId, body.settings.lastSourceId, ...(body.settings.referenceSourceIds || [])].includes(invalidSource) && invalidSource) throw Object.assign(Error('Source not found.'), { statusCode: 404 });
      if (body.settings.mode === 'image' && !body.settings.sourceId) throw Error('Image required');
      return { settings: copy(body.settings) };
    } });
  async function ensure(p, options) { p.execution = await execution.ensure(p, options); return p.execution; }
  async function generate(p, options) { p.execution = await execution.generate(p, options); return p.execution; }
  async function snapshot(p) { p.execution = await execution.snapshot(p); return p.execution; }
  return { execution, calls, records, finish, ensure, generate, snapshot };
}

test('Director executes on the current engine while retaining its saved project, sources, media and stop ownership', async () => {
  const f = fixture({ offlineEnvironments: ['env'] }), p = project();
  p.plan.shots[0].sourceId = 'original-anchor';
  const target = { executionEnvironmentId: 'current-engine' };
  await f.ensure(p, target);
  assert.equal(p.environmentId, 'env'); assert.equal(p.execution.environmentId, 'env');
  assert.equal(p.execution.executionEnvironmentId, 'current-engine');
  assert.equal(f.calls.creates[0].env, 'env');
  assert.equal(p.execution.videoProject.scenes[0].settings.sourceId, 'original-anchor');
  assert.ok(f.calls.catalogs.every(env => env === 'current-engine'));
  assert.ok(f.calls.preparations.every(row => row.env === 'current-engine'));
  assert.equal(f.calls.preparations[0].body.settings.sourceId, 'current-engine-original-anchor');
  assert.deepEqual(f.calls.sourceCopies[0], { owner: 'env', sourceId: 'original-anchor', target: 'current-engine' });
  await f.generate(p, target);
  assert.equal(f.calls.generations[0].env, 'env');
  assert.equal(f.calls.generations[0].body.executionEnvironmentId, 'current-engine');
  p.execution = await f.execution.stop(p);
  assert.deepEqual(f.calls.stops, [{ env: 'env', id: p.execution.videoProjectId }]);
  await f.generate(p, target); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.ok(p.execution.videoProject.timeline.every(clip => clip.source.environmentId === 'current-engine'));
  await f.execution.export(p);
  assert.equal(f.calls.exports[0].env, 'env');
});

function continuityReferenceProject() {
  const p = managedReferenceProject();
  p.story.continuity = { version: 1, objective: 'Walk toward the platform and pick up one letter.', groups: [{ id: 'platform', locationId: 'location-station',
    layout: 'Gate left, bench right.', axis: 'Left to right.', cameraSide: 'South', props: [{ id: 'letter', description: 'One small white envelope.' }] }] };
  const world = { actors: [{ id: 'character-mara', position: 'Left of bench', facing: 'screen right', travel: 'left to right', pose: 'Walking with empty hands' }],
    props: [{ id: 'letter', exists: true, location: 'bench seat', ownerId: '', visibility: 'visible' }] };
  p.plan.shots.forEach((shot, index) => {
    shot.duration = 4; shot.connection = index === 2 ? 'continue' : 'cut';
    shot.continuity = { groupId: 'platform', cameraSide: 'South', start: copy(world), end: copy(world), transitionReason: '' };
    shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  });
  p.videoSettings.samplingProfileId = 'lightx2v-ref2va-4step';
  return p;
}

function markStructuredShot(p, shot) {
  const rawPrompt = shot.prompt;
  shot.prompt = directorStructuredShotPrompt(shot, p.story);
  shot.promptProvenance = directorPromptProvenance(rawPrompt, shot.prompt);
}

test('a current empty-camera shot admits only its location canonical and opening guide without requiring a held off-camera portrait', async () => {
  const p = continuityReferenceProject(); p.plan.shots = [p.plan.shots[0]];
  const shot = p.plan.shots[0], actorId = shot.characterIds[0], initial = { presence: 'in-scene', ...copy(shot.continuity.start.actors[0]) };
  delete initial.id;
  const action = 'The camera holds the quiet station platform.';
  const input = { duration: shot.duration, characterIds: copy(shot.characterIds), locationId: shot.locationId, newSet: true, physicalSchedule: true,
    startingState: copy(shot.continuity.start), initialActorPlacements: { [actorId]: initial }, sourceAction: action, sourcePassage: action, dialogue: [] };
  const schedule = normalizeDirectorShotSchedule({ dialogueWindows: {}, connection: 'cut', openingPlacements: copy(input.initialActorPlacements),
    windows: [0, 1, 2, 3].map(() => ({ actors: { [actorId]: { performance: '', ...copy(initial) } }, propChanges: {} })) }, input);
  const direction = normalizeDirectorShotTimeline({ firstPicture: 'An eye-level wide view of the quiet empty station platform, with the bench and envelope visible in soft daylight.', windows: [0, 1, 2, 3].map(() => ({
    camera: { shotSize: 'wide', angle: 'eye-level', movement: 'static', focusEntityId: shot.locationId, framedActorIds: [], endPicture: 'scene' },
    sound: { ambience: '', effects: '', music: '' } })) }, input, { schedule });
  Object.assign(shot, { action, dialogue: [], timeline: direction.timeline, camera: direction.camera, sound: direction.sound,
    startState: directorContinuityStateText(direction.continuity.start), endState: directorContinuityStateText(direction.continuity.end) });
  shot.continuity.stateDigest = directorContinuityStateDigest(shot); shot.timelineProvenance = directorTimelineProvenance(shot);
  markStructuredShot(p, shot);
  prepareFilmMaterials(p);
  p.materials.artifacts = p.materials.artifacts.filter(item => item.kind !== 'character');
  const before = copy({ story: p.story, plan: p.plan, materials: p.materials });
  const f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true, maxReferenceImages: 1 }] });
  const record = await f.ensure(p), scene = record.videoProject.scenes[0];
  assert.deepEqual(scene.settings.referenceSourceIds, ['film-location-location-station']);
  assert.equal(scene.settings.guideSourceId, 'film-opening-arrival');
  assert.deepEqual(record.shotReferences[shot.id], [p.materials.artifacts.find(item => item.kind === 'location').id]);
  assert.match(scene.settings.prompt, /<Picture 1> defines the physical setting Station/);
  assert.doesNotMatch(scene.settings.prompt, /defines the canonical identity and wardrobe of Mara/);
  assert.deepEqual(shot.characterIds, ['character-mara']); assert.equal(shot.continuity.start.actors.length, 1);
  assert.deepEqual({ story: p.story, plan: p.plan, materials: p.materials }, before);
  const manual = copy(p); manual.story.manualStoryEdit = true; manual.execution = null;
  await assert.rejects(f.ensure(manual), cause => cause.code === 'director_materials_required' && cause.message.includes('Mara'),
    'manual story authority retains its complete explicit canonical requirement');
});

function approvedObservedOpeningProject({ emptyCast = false, actionSuffix = '', generatedSource = false } = {}) {
  const p = continuityReferenceProject(), shot = p.plan.shots[0];
  p.modelId = 'fixture-reviewer';
  p.analysisModelId = 'fixture-analyst';
  if (emptyCast) {
    p.story.characters = []; shot.characterIds = [];
    shot.continuity.start.actors = []; shot.continuity.end.actors = [];
    shot.action = 'The camera holds the quiet station platform.';
    shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  }
  shot.action += actionSuffix;
  p.plan.shots = [shot]; p.language = 'English'; shot.beatId = 'opening-event';
  p.story.pipeline = 'narrative-first-v1'; p.story.script = shot.action;
  p.story.storyboard = { sourceRanges: [{ eventId: shot.beatId, mode: 'temporal-source-coverage', startOffset: 0, endOffset: shot.action.length, sourceText: shot.action }] };
  const initialActors = Object.fromEntries(shot.continuity.start.actors.map(({ id, ...state }) => [id, { presence: 'in-scene', ...copy(state) }]));
  shot.camera = { shotSize: 'wide', angle: 'eye-level', movement: 'static', focusEntityId: shot.locationId,
    frameCast: { startIds: copy(shot.characterIds), endIds: copy(shot.characterIds) } };
  shot.timeline = { version: 1, duration: shot.duration,
    firstPicture: { version: 1, text: emptyCast ? 'The empty station platform has a bench and a white envelope on its seat in soft daylight.'
      : 'Mara stands beside the bench with empty hands in soft daylight. A white envelope rests freely on the bench seat.' },
    opening: { actors: copy(initialActors), props: copy(shot.continuity.start.props) },
    segments: [0, 1, 2, 3].map(index => ({ index, startSeconds: index * shot.duration / 4, endSeconds: (index + 1) * shot.duration / 4,
      actors: Object.fromEntries(Object.entries(initialActors).map(([id, state]) => [id, { action: '', endState: copy(state) }])), propChanges: {}, dialogue: [],
      camera: { shotSize: 'wide', angle: 'eye-level', movement: 'static', focusEntityId: shot.locationId, framedActorIds: copy(shot.characterIds),
        framedPropIds: ['letter'], direction: 'Hold the station platform.', endPicture: 'scene' },
      sound: { ambience: '', effects: '', music: '' } })) };
  if (generatedSource) {
    p.references.forEach(reference => { reference.description = ''; });
    p.story.generatedSource = { version: 1, scriptDigest: directorGeneratedStoryScriptDigest(p.story.script),
      inputAuthorityDigest: directorGeneratedStoryInputAuthorityDigest(p) };
    const cue = { index: 0, startOffset: 0, endOffset: shot.action.length, text: shot.action };
    shot.timeline.sourceCues = [cue];
    shot.timeline.segments.forEach((segment, index) => { segment.sourceCues = index === 3 ? [copy(cue)] : [];
      segment.sourceSequence = index === 3 ? [{ kind: 'cue', index: 0 }] : []; });
  }
  shot.timeline.timelineDigest = createHash('sha256').update(JSON.stringify(shot.timeline)).digest('hex');
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  markStructuredShot(p, shot);
  shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: directorTimelineAuthorityDigest(p, shot) });
  prepareFilmMaterials(p);
  const artifact = p.materials.artifacts.find(item => item.kind === 'opening'), bytes = Buffer.from('exact approved opening pixels'), sourceHash = createHash('sha256').update(bytes).digest('hex');
  const inventory = { items: [
    { category: 'scene-setting', kind: 'station platform', region: 'whole frame', visibility: 'visible', facts: 'A bench stands on the platform.' },
    { category: 'image-appearance', kind: 'cinematic daylight', region: 'whole frame', visibility: 'visible', facts: 'The natural daylight and muted colors form a coherent cinematic scene.' },
    ...(!emptyCast ? [{ category: 'living-figure', kind: 'woman beside bench', region: 'left', visibility: 'visible', facts: 'Mara stands beside the bench facing the viewer, with empty hands visible.' }] : []),
    { category: 'other-object', kind: 'envelope', region: 'bench seat', visibility: 'visible', facts: 'The envelope rests freely on the bench seat.' },
  ], limitations: '' };
  const evidenceBindings = Object.fromEntries([['scene:setting', 0], ['scene:appearance', 1], ...(!emptyCast ? [['character-mara', 2]] : []), ['letter', emptyCast ? 2 : 3]]
    .map(([id, index]) => [id, { inventoryItemIndices: [index], observedFacts: [copy(inventory.items[index])] }]));
  const sceneStates = ['setting', 'appearance'].map((aspect, index) => ({ aspect, verdict: 'observed', evidence: inventory.items[index].facts }));
  const evidence = { version: 2, requirementFingerprint: directorOpeningRequirementFingerprint(p, shot), policy: directorOpeningRequirementPolicy(p, shot),
    sourceId: artifact.sourceId, sourceHash, observation: { facts: emptyCast ? 'The empty station platform contains a bench. The envelope rests on the seat.' : 'Mara faces the viewer beside the bench. The envelope rests on the seat.' },
    actorStates: emptyCast ? [] : [{ id: 'character-mara', verdict: 'observed', evidence: inventory.items[2].facts }],
    propStates: [{ id: 'letter', verdict: 'observed', evidence: 'The envelope rests freely on the bench seat.' }], sceneStates, evidenceBindings, independentCandidateInventory: inventory };
  bindDirectorOpeningProofFixture(p, shot, evidence);
  Object.assign(artifact.inspection, { sourceId: artifact.sourceId, sourceHash, model: copy(evidence.actualComparison.model),
    openingStateGate: { expectedMatch: true, sourceBinding: copy(evidence.sourceBinding), intentReview: copy(evidence.intentReview),
    authority: { projectId: p.id || '', shotId: shot.id, ...directorOpeningRequirementContext(p, shot) }, actualComparison: copy(evidence.actualComparison),
    model: { ...copy(evidence.actualComparison.model), role: evidence.actualComparison.role }, sourceId: artifact.sourceId, sourceHash,
    actorStates: copy(evidence.actorStates), propStates: copy(evidence.propStates), sceneStates: copy(sceneStates), evidenceBindings: copy(evidenceBindings),
    independentCandidateInventory: copy(inventory), observation: { frames: [copy(evidence.observation)] }, acceptedOpeningEvidence: evidence } });
  return { p, shot: p.plan.shots[0], artifact, bytes, evidence };
}

test('observation-only opening rows do not approve the image before a current independent intent verdict', () => {
  const { p, shot, artifact, evidence } = approvedObservedOpeningProject(), gate = artifact.inspection.openingStateGate;
  assert.equal(evidence.intentReview.input.originalInspection.passed, true, 'The separate informed material comparison remains archived.');
  assert.equal(evidence.intentReview.input.originalInspection.openingStateGate.expectedMatch, false, 'Observations alone have no source approval.');
  assert.equal(evidence.intentReview.model.id, p.analysisModelId);
  assert.equal(evidence.intentReview.model.role, 'image-analyst');
  assert.deepEqual(evidence.intentReview.input.binding.actualImage,
    { sourceId: artifact.sourceId, sourceHash: evidence.sourceHash, visualInputFormat: 'direct' });
  assert.deepEqual(evidence.intentReview.input.target.sourcePassage, directorOpeningRequirementContext(p, shot).sourcePassage);
  for (const row of [...evidence.actorStates, ...evidence.propStates, ...evidence.sceneStates]) {
    assert.equal(row.verdict, 'observed'); assert.equal(Object.hasOwn(row, 'reason'), false);
  }
  assert.deepEqual(directorApprovedOpeningEvidence(p, shot, artifact), evidence);
  bindDirectorOpeningProofFixture(p, shot, evidence, { raw: { passed: false,
    reason: 'The synthetic independent review finds the source relationship unsupported.', neededChanges: ['Show the source-owned relationship with visible evidence.'] } });
  gate.intentReview = copy(evidence.intentReview); gate.acceptedOpeningEvidence = copy(evidence);
  assert.equal(gate.expectedMatch, true, 'An optimistic outer gate cannot override the failed current intent review.');
  assert.equal(directorApprovedOpeningEvidence(p, shot, artifact), null);
  const rejected = copy(evidence); rejected.actorStates[0].verdict = 'contradicts';
  assert.throws(() => bindDirectorOpeningProofFixture(p, shot, rejected), /Do not rewrite a rejected semantic fixture/);
});

test('source-grounded automatic admission binds the exact approved image observation without editing story or planned facts', async () => {
  const { p, shot, artifact, bytes, evidence } = approvedObservedOpeningProject(), before = copy({ story: p.story, plan: p.plan, materials: p.materials }), reads = [];
  const f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }], sourcePort: { read: async (env, id) => { reads.push({ env, id }); return { buffer: bytes }; } } });
  const record = await f.ensure(p, { executionEnvironmentId: 'current-engine' }), settings = record.videoProject.scenes[0].settings;
  assert.equal(evidence.policy.mode, 'source-grounded-new-set');
  assert.equal(settings.guideSourceId, artifact.sourceId); assert.deepEqual(reads, [{ env: p.environmentId, id: artifact.sourceId }]);
  assert.ok(settings.prompt.includes(evidence.actorStates[0].evidence));
  assert.doesNotMatch(settings.prompt, /facing screen right/); assert.equal(settings.prompt.split(shot.action).length - 1, 1);
  assert.ok(settings.prompt.indexOf(evidence.actorStates[0].evidence) < settings.prompt.indexOf(shot.action));
  assert.match(settings.prompt, /The envelope rests freely on the bench seat/);
  assert.deepEqual(record.shotPlans[shot.id].nativePromptProjection.openingEvidence, evidence);
  assert.deepEqual({ story: p.story, plan: p.plan, materials: p.materials }, before);
});

function projectedExecutionService(p) {
  const calls = [], output = { windows: [0, 1, 2, 3].map(index => ({ index, sourceCueIndices: [0],
    visualDirection: ['Mara begins beside the bench with her empty hands visible in the observed platform composition.',
      'Mara starts one slow step from that established position while the bench and envelope remain clearly visible.',
      'Her weight transfers forward and the foot lands on the platform, completing the step in the continuous shot.',
      'Mara settles after her step with both hands still visible beside the unchanged platform bench.'][index] })),
    terminalResult: 'Mara has completed one slow step beside the platform bench.' };
  const model = { id: p.modelId, installed: true, available: true, context: 8192, sha256: 'a'.repeat(64) };
  return { calls, service: createDirectorShotExecutionProjection({ modelState: async () => ({ ready: true, models: [model] }),
    runtime: { generate: async request => { calls.push(copy({ ...request, signal: undefined })); return copy(output); } } }) };
}

test('explicit production preparation directs a source-owned shot once and polling reuses the exact prepared receipt without AI', async () => {
  const { p, shot, artifact, bytes } = approvedObservedOpeningProject({ generatedSource: true }), writer = projectedExecutionService(p);
  const before = copy({ story: p.story, plan: p.plan, materials: p.materials });
  const f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }], executionProjection: writer.service,
    sourcePort: { read: async () => ({ buffer: bytes }) } });
  await f.ensure(p); assert.equal(writer.calls.length, 1);
  const receipt = copy(p.execution.sourceExecutionProjections[shot.id]);
  assert.equal(receipt.input.binding.openingSourceId, artifact.sourceId);
  assert.ok(p.execution.videoProject.scenes[0].settings.prompt.includes(receipt.projection.windows[1].visualDirection));
  assert.deepEqual(p.execution.shotPlans[shot.id].nativePromptProjection.executionProjection.model, receipt.model);
  await f.snapshot(p); await f.snapshot(p); assert.equal(writer.calls.length, 1); assert.equal(p.execution.planChanged, false);
  await f.generate(p); assert.equal(writer.calls.length, 1); assert.equal(f.calls.generations.length, 1);
  assert.deepEqual(p.execution.sourceExecutionProjections[shot.id], receipt);
  const qa = f.calls.verifications.at(-1).project;
  assert.deepEqual(qa.story, before.story); assert.deepEqual(qa.plan, before.plan);
  assert.equal(Object.hasOwn(qa, 'sourceExecutionProjections'), false, 'The execution proposal never replaces independent original-source QA.');
  assert.deepEqual({ story: p.story, plan: p.plan, materials: p.materials }, before);
});

test('an existing prepared automatic project receives its execution projection before generation and authored changes remain unprepared', async () => {
  const { p, shot, bytes } = approvedObservedOpeningProject({ generatedSource: true }), writer = projectedExecutionService(p);
  let enabled = false;
  const f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }], sourcePort: { read: async () => ({ buffer: bytes }) },
    executionProjection: { compose: args => enabled ? writer.service.compose(args) : Promise.resolve(null) } });
  // Simulate a previously saved project created before this service existed.
  const old = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }], sourcePort: { read: async () => ({ buffer: bytes }) } });
  await old.ensure(p); f.records.set(p.execution.videoProjectId, copy(old.records.get(p.execution.videoProjectId)));
  enabled = true; await f.generate(p); assert.equal(writer.calls.length, 1); assert.ok(p.execution.sourceExecutionProjections[shot.id]);
  await f.execution.stop(p); p.execution = await f.execution.snapshot(p);
  shot.prompt = 'My complete replacement direction.';
  await assert.rejects(() => f.generate(p), { code: 'director_execution_plan_changed' });
  assert.equal(writer.calls.length, 1); assert.equal(f.calls.generations.length, 1);
});

test('configured execution writer does not change manual project preparation or silently accept a changed manual plan', async () => {
  let writerCalls = 0;
  const p = project(), f = fixture({ executionProjection: { compose: async () => { writerCalls++; throw Error('Manual projects must not call the execution writer.'); } } });
  await f.ensure(p); await f.snapshot(p); await f.generate(p); assert.equal(writerCalls, 0);
  await f.execution.stop(p); p.execution = await f.execution.snapshot(p); p.plan.shots[0].prompt = 'A changed manually authored direction.';
  await assert.rejects(() => f.generate(p), { code: 'director_execution_plan_changed' });
  assert.equal(writerCalls, 0); assert.equal(f.calls.generations.length, 1);
});

test('automatic H3 cuts bind their approved current place to the location slot while preserving canonical preparation and QA inputs', async t => {
  for (const emptyCast of [true, false]) await t.test(emptyCast ? 'empty place with one reference' : 'current place plus canonical actor identity', async () => {
    const { p, shot, artifact, bytes, evidence } = approvedObservedOpeningProject({ emptyCast });
    const original = copy({ story: p.story, plan: p.plan, references: p.references, materials: p.materials });
    const canonical = p.materials.artifacts.find(item => item.kind === 'location');
    const characterSources = p.materials.artifacts.filter(item => item.kind === 'character').map(item => item.sourceId);
    const f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true, maxReferenceImages: emptyCast ? 1 : 2 }],
      sourcePort: { read: async () => ({ buffer: bytes }) } });
    const record = await f.ensure(p, { executionEnvironmentId: 'current-engine' }), scene = record.videoProject.scenes[0];
    assert.deepEqual(scene.settings.referenceSourceIds, [...characterSources, artifact.sourceId]);
    assert.equal(scene.settings.guideSourceId, artifact.sourceId, 'The same approved frame may occupy the distinct guide and current-location roles.');
    assert.equal(new Set(scene.settings.referenceSourceIds).size, scene.settings.referenceSourceIds.length);
    assert.match(scene.settings.prompt, new RegExp(`<Picture ${emptyCast ? 1 : 2}> defines the physical setting Station`));
    if (!emptyCast) assert.match(scene.settings.prompt, /<Picture 1> defines the canonical identity and wardrobe of Mara/);
    const binding = record.shotPlans[shot.id].continuityConditioning.locationReferenceReplacement;
    assert.deepEqual(binding, { version: 1, role: 'location', entityId: shot.locationId, canonicalArtifactId: canonical.id,
      originalSourceId: canonical.sourceId, openingArtifactId: artifact.id, sourceId: artifact.sourceId,
      sourceHash: evidence.sourceHash, requirementFingerprint: evidence.requirementFingerprint });
    assert.deepEqual(record.shotReferences[shot.id], [...p.materials.artifacts.filter(item => item.kind === 'character').map(item => item.id), canonical.id]);
    assert.equal(f.calls.sourceCopies.filter(item => item.sourceId === artifact.sourceId).length, 1,
      'The two native roles reuse the same transferred source, without an edited or copied product image.');
    const fingerprint = record.shotFingerprints[shot.id];
    await f.ensure(p, { executionEnvironmentId: 'current-engine' });
    assert.equal(p.execution.shotFingerprints[shot.id], fingerprint); assert.equal(p.execution.planChanged, false);
    await f.generate(p, { executionEnvironmentId: 'current-engine' });
    assert.deepEqual(f.calls.verifications.at(-1).project.materials.artifacts, original.materials.artifacts,
      'Visual QA retains the complete original canonical materials as independent references.');
    assert.deepEqual({ story: p.story, plan: p.plan, references: p.references, materials: p.materials }, original);
  });
});

test('explicit H3 picture and inspiration tokens retain the canonical place even beside an approved automatic opening', async t => {
  for (const actionSuffix of [' Preserve <Picture 2> as the setting reference.', ' Preserve <Reference station> as the setting reference.']) await t.test(actionSuffix, async () => {
    const { p, shot, bytes, artifact } = approvedObservedOpeningProject({ actionSuffix });
    const f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }], sourcePort: { read: async () => ({ buffer: bytes }) } });
    const record = await f.ensure(p), scene = record.videoProject.scenes[0];
    assert.deepEqual(scene.settings.referenceSourceIds, p.materials.artifacts.map(item => item.sourceId));
    assert.equal(scene.settings.guideSourceId, artifact.sourceId);
    assert.equal(record.shotPlans[shot.id].continuityConditioning, undefined);
    assert.ok(scene.settings.referenceSourceIds.includes(p.materials.artifacts.find(item => item.kind === 'location').sourceId));
    assert.match(scene.settings.prompt, /Preserve <Picture 2> as the setting reference\./);
  });
});

test('a newly approved current-location source or pixel hash invalidates the old H3 binding instead of reusing its admitted take', async t => {
  for (const change of ['source', 'pixels']) await t.test(change, async () => {
    const { p, shot, artifact, bytes } = approvedObservedOpeningProject(); let currentBytes = bytes;
    const f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }], sourcePort: { read: async () => ({ buffer: currentBytes }) } });
    await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
    const admitted = copy(p.execution.takePlans[p.execution.videoProject.scenes[0].selectedCandidateId].generationPlan.continuityConditioning.locationReferenceReplacement);
    if (change === 'source') artifact.sourceId = 'newly-approved-opening-source';
    else currentBytes = Buffer.from('newly approved opening pixels');
    const sourceHash = createHash('sha256').update(currentBytes).digest('hex'), gate = artifact.inspection.openingStateGate;
    for (const receipt of [artifact.inspection, gate, gate.acceptedOpeningEvidence]) Object.assign(receipt, { sourceId: artifact.sourceId, sourceHash });
    for (const receipt of [gate.actualComparison, gate.acceptedOpeningEvidence.actualComparison]) Object.assign(receipt, { sourceId: artifact.sourceId, sourceHash });
    const originalInspection = copy(artifact.inspection);
    originalInspection.openingStateGate.expectedMatch = false;
    delete originalInspection.openingStateGate.intentReview;
    delete originalInspection.openingStateGate.acceptedOpeningEvidence;
    bindDirectorOpeningProofFixture(p, shot, gate.acceptedOpeningEvidence, { authority: gate.authority, inspection: originalInspection });
    gate.intentReview = copy(gate.acceptedOpeningEvidence.intentReview);
    const snapshot = await f.snapshot(p);
    assert.equal(snapshot.planChanged, true); assert.equal(snapshot.shots[0].stale, true);
    assert.deepEqual(snapshot.takePlans[snapshot.videoProject.scenes[0].selectedCandidateId].generationPlan.continuityConditioning.locationReferenceReplacement, admitted);
    await f.ensure(p);
    const fresh = p.execution.shotPlans[shot.id].continuityConditioning.locationReferenceReplacement;
    assert.equal(fresh.sourceId, artifact.sourceId); assert.equal(fresh.sourceHash, sourceHash); assert.notDeepEqual(fresh, admitted);
    assert.equal(f.calls.generations.length, 1, 'A changed binding does not silently generate or select a replacement take.');
  });
});

test('approved observation never overrides manual, rejected, stale, mismatched-source or inherited requirements', async t => {
  for (const kind of ['manual-prompt', 'human-story', 'rejected', 'wrong-source', 'stale-requirement', 'inherited']) await t.test(kind, async () => {
    const { p, shot, artifact } = approvedObservedOpeningProject();
    if (kind === 'manual-prompt') shot.prompt = 'Human direction: keep my exact opening and action.';
    if (kind === 'human-story') p.story.manualStoryEdit = true;
    if (kind === 'rejected') artifact.inspection.openingStateGate.expectedMatch = false;
    if (kind === 'wrong-source') artifact.inspection.openingStateGate.acceptedOpeningEvidence.sourceId = 'another-owned-image';
    if (kind === 'stale-requirement') artifact.inspection.openingStateGate.acceptedOpeningEvidence.requirementFingerprint = 'a'.repeat(64);
    if (kind === 'inherited') p.plan.shots.unshift({ ...copy(shot), id: 'preceding-shot' });
    const f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }], sourcePort: { read: async () => { throw Error('An ineligible observation must not be read or bound'); } } });
    // Human edits invalidate generated materials, so rebuild readiness first.
    if (['manual-prompt', 'human-story', 'inherited'].includes(kind)) prepareFilmMaterials(p);
    if (kind === 'stale-requirement') {
      await assert.rejects(f.ensure(p), { code: 'director_materials_required' });
      assert.equal(f.calls.creates.length, 0); assert.equal(f.calls.generations.length, 0); return;
    }
    const record = await f.ensure(p), scene = record.videoProject.scenes.find(item => item.id === shot.id);
    assert.equal(record.shotPlans[shot.id].nativePromptProjection?.openingEvidence, undefined);
    assert.doesNotMatch(scene.settings.prompt, /Mara stands beside the bench facing the viewer, with empty hands visible/);
    if (kind === 'manual-prompt') assert.equal(scene.settings.prompt, shot.prompt);
  });
});

test('approved opening binding rechecks owned pixels before admitting any video scene', async () => {
  const { p } = approvedObservedOpeningProject(), f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }], sourcePort: { read: async () => ({ buffer: Buffer.from('changed pixels after approval') }) } });
  await assert.rejects(f.ensure(p), { code: 'director_opening_evidence_changed' });
  assert.equal(f.calls.creates.length, 0); assert.equal(f.calls.generations.length, 0); assert.equal(f.calls.preparations.length, 0);
});

test('a whole human state instruction is never projected as an automatic baseline echo', () => {
  const { p, shot, evidence } = approvedObservedOpeningProject();
  shot.prompt = 'Human direction: in-scene, beside the table, facing the door, stationary, sitting. Keep this exact action.';
  assert.equal(directorShotPrompt(shot, p.story, true, { openingEvidence: evidence }), shot.prompt);
});

function prepareScopedMaterials(p, shotId) {
  const settings = { recipeId: 'film-stills', width: 768, height: 512 };
  for (;;) {
    const task = directorMaterialTasks(p, { imageSettings: settings, shotIds: [shotId] })[0];
    if (!task) break;
    assert.equal(task.requiresActualEndpoint === true, false);
    const artifact = directorMaterialArtifact(p, task, { id: `film-${task.kind}-${task.entityId || task.shotId}` }, { promptId: 'still-' + task.id,
      fileIndex: 0, generationEnvironmentId: 'env', settings, inspection: { passed: true, issues: [], sourceHash: 'test-pixels',
        ...(task.kind === 'opening' ? { inspectionVersion: DIRECTOR_OPENING_INSPECTION_VERSION } : {}) } });
    Object.assign(p, attachDirectorMaterials(p, [artifact], settings));
  }
}

test('sequential admission creates only the current prefix, advances from a revision-pinned passed endpoint and never needs a future continuation still', async () => {
  const pixels = Buffer.from('owned displayed endpoint'), frames = [], recipe = { ...referenceProfile(), supportsGuideImage: true };
  const f = fixture({ recipes: [recipe], extractFrame: async (owner, body) => { frames.push({ owner, ...copy(body) }); return { time: body.time, dataUrl: 'data:image/png;base64,' + pixels.toString('base64') }; },
    sourcePort: { source: async () => ({ id: 'displayed-endpoint' }), read: async () => ({ buffer: pixels }) } });
  const p = continuityReferenceProject(); p.materials = { sequential: true, artifacts: [] };
  p.plan.shots[1].connection = 'continue';
  p.plan.shots.forEach(shot => { shot.continuity.stateDigest = directorContinuityStateDigest(shot); markStructuredShot(p, shot); });
  prepareScopedMaterials(p, 'arrival');
  assert.deepEqual(p.materials.artifacts.filter(item => item.kind === 'opening').map(item => item.shotId), ['arrival']);
  await f.ensure(p, { throughShotId: 'arrival' });
  assert.deepEqual(p.execution.videoProject.scenes.map(scene => scene.id), ['arrival']);
  await assert.rejects(f.execution.generate(p, { shotIds: ['approach'] }), { code: 'director_execution_scope_invalid' });
  await f.generate(p, { shotIds: ['arrival'] }); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const firstTake = copy(p.execution.videoProject.scenes[0].candidates[0]);
  assert.deepEqual(p.execution.shots.map(shot => shot.status), ['complete', 'pending', 'pending']);
  await assert.rejects(f.execution.export(p), { code: 'director_export_incomplete' });
  await f.ensure(p, { throughShotId: 'approach' });
  assert.equal(frames[0].sourceRevision, firstTake.qualityReview.sourceHashes.takeRevision);
  assert.equal(frames[0].time, (4 * 24 - 1) / 24); assert.equal(frames[0].promptId, firstTake.promptId);
  assert.deepEqual(p.execution.videoProject.scenes[0].candidates[0], firstTake);
  assert.equal(p.execution.shots[0].status, 'complete', 'Adding a later scoped preparation preserves prior QA.');
  assert.deepEqual(p.execution.videoProject.scenes[1].settings.referenceSourceIds, p.materials.artifacts.filter(item => item.kind !== 'opening').map(item => item.sourceId));
  assert.equal(p.execution.videoProject.scenes[1].settings.guideSourceId, 'displayed-endpoint');
  assert.equal(p.execution.shotPlans.approach.continuityConditioning.plannedOpeningRequired, false);
  await f.generate(p, { shotIds: ['approach'] }); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.deepEqual(p.execution.shots.map(shot => shot.status), ['complete', 'complete', 'pending']);
  await f.ensure(p, { throughShotId: 'arrival' });
  assert.deepEqual(p.execution.videoProject.scenes.map(scene => scene.id), ['arrival', 'approach']);
  assert.equal(p.execution.videoProject.scenes[1].candidates.length, 1, 'Preparing an earlier prefix never destroys later saved takes.');
});

test('sequential advancement rejects a missing or rejected prior take and a mismatched extracted timestamp without admitting the next shot', async () => {
  const recipe = { ...referenceProfile(), supportsGuideImage: true }, f = fixture({ recipes: [recipe], extractFrame: async (_, body) => ({ time: body.time + .1, dataUrl: 'data:image/png;base64,YQ==' }),
    sourcePort: { source: async () => ({ id: 'endpoint' }), read: async () => ({ buffer: Buffer.from('a') }) } });
  const p = continuityReferenceProject(); p.materials = { sequential: true, artifacts: [] }; p.plan.shots[1].connection = 'continue';
  p.plan.shots.forEach(shot => { shot.continuity.stateDigest = directorContinuityStateDigest(shot); markStructuredShot(p, shot); });
  prepareScopedMaterials(p, 'arrival'); await f.ensure(p, { throughShotId: 'arrival' });
  await assert.rejects(f.execution.previousEndpoint(p, { shotId: 'approach' }), { code: 'director_endpoint_unverified' });
  await f.generate(p, { shotIds: ['arrival'] }); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  await assert.rejects(f.execution.ensure(p, { throughShotId: 'approach' }), { code: 'director_endpoint_frame_mismatch' });
  const stored = f.records.get(p.execution.videoProjectId), take = stored.scenes[0].candidates[0];
  take.qualityReview.passed = false; take.qualityReview.status = 'rejected';
  await assert.rejects(f.execution.previousEndpoint(p, { shotId: 'approach' }), { code: 'director_endpoint_unverified' });
  assert.equal(f.calls.creates.length, 1); assert.equal(stored.scenes.length, 1); assert.equal(f.calls.generations.length, 1);
});

test('automatic guided continuations give the endpoint pose authority without discarding planned materials or full QA facts', async () => {
  const recipe = { ...referenceProfile(), supportsGuideImage: true }, f = fixture({ recipes: [recipe] }), p = continuityReferenceProject();
  p.plan.shots.forEach(shot => markStructuredShot(p, shot));
  prepareFilmMaterials(p); const savedPlan = copy(p.plan), savedMaterials = copy(p.materials), savedReferences = copy(p.references);
  const canonical = p.materials.artifacts.filter(item => ['character', 'location'].includes(item.kind));
  const opening = p.materials.artifacts.find(item => item.kind === 'opening' && item.shotId === 'train');
  const record = await f.ensure(p), scenes = record.videoProject.scenes;
  assert.deepEqual(scenes[2].settings.referenceSourceIds, canonical.map(item => item.sourceId));
  assert.deepEqual(record.shotReferences.train, canonical.map(item => item.id));
  assert.equal(scenes[2].settings.guideSourceId, opening.sourceId, 'Preflight still verifies the owned planned guide before runtime endpoint substitution');
  assert.deepEqual(scenes[2].continuation, { sceneId: 'approach', target: 'guide' });
  assert.match(scenes[2].settings.prompt, /begins from the supplied preceding displayed endpoint, preserving its actual pose, placement and composition/);
  assert.match(scenes[2].settings.prompt, /<Picture 1> defines the canonical identity and wardrobe of Mara/);
  assert.doesNotMatch(scenes[2].settings.prompt, /<Picture 3>/);
  assert.match(scenes[2].settings.prompt, /One small white envelope\. is at bench seat, visible/);
  assert.match(scenes[2].settings.prompt, /Mara begins, at Left of bench, facing screen right, with the posture Walking with empty hands, with physical travel left to right/);
  assert.equal(scenes[2].settings.prompt.split(savedPlan.shots[2].action).length - 1, 1);
  assert.doesNotMatch(scenes[2].settings.prompt, /Actor character-mara|presence=|ownerId=/);
  assert.doesNotMatch(scenes[2].settings.prompt, /World state maintained|not held or worn|Bind every pictured actor|exact state below/);
  assert.deepEqual(scenes[0].settings.referenceSourceIds, canonical.map(item => item.sourceId), 'An automatic opening cut receives its own starting composition only through frame zero');
  assert.deepEqual(scenes[1].settings.referenceSourceIds, canonical.map(item => item.sourceId), 'A linked automatic cut keeps canonical pictures and its separate real preceding endpoint');
  for (const [index, scene] of scenes.slice(0, 2).entries()) {
    const firstOpening = savedMaterials.artifacts.find(item => item.kind === 'opening' && item.shotId === scene.id);
    assert.equal(scene.settings.guideSourceId, firstOpening.sourceId);
    assert.doesNotMatch(scene.settings.prompt, /<Picture 3>/);
    assert.match(scene.settings.prompt, /supplied first-frame image establishes the opening composition and physical starting instant/);
    assert.deepEqual(record.shotPlans[scene.id].continuityConditioning, { version: 1, startAuthority: 'planned-opening-guide',
      omittedPlannedOpening: { artifactId: firstOpening.id, sourceId: firstOpening.sourceId }, canonicalReferenceIds: canonical.map(item => item.id) });
  }
  const conditioning = { version: 1, startAuthority: 'previous-displayed-endpoint-guide',
    omittedPlannedOpening: { artifactId: opening.id, sourceId: opening.sourceId }, canonicalReferenceIds: canonical.map(item => item.id) };
  assert.deepEqual(record.shotPlans.train.continuityConditioning, conditioning);
  await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.deepEqual(p.execution.runShotPlans['run-1'].train.continuityConditioning, conditioning);
  const take = p.execution.videoProject.scenes[2].candidates[0];
  assert.deepEqual(p.execution.takePlans[take.promptId].generationPlan.continuityConditioning, conditioning);
  assert.equal(p.execution.takePlans[take.promptId].compilerVersion, 4);
  assert.deepEqual(record.shotPlans.train.nativePromptProjection, { version: DIRECTOR_NATIVE_PROMPT_VERSION, source: 'structured-shot',
    h3FormatterVersion: DIRECTOR_H3_NATIVE_PROMPT_VERSION,
    sourcePromptDigest: savedPlan.shots[2].promptProvenance.promptDigest,
    compiledPromptDigest: createHash('sha256').update(scenes[2].settings.prompt).digest('hex') });
  assert.deepEqual(p.execution.takePlans[take.promptId].generationPlan.nativePromptProjection, record.shotPlans.train.nativePromptProjection);
  assert.deepEqual(f.calls.verifications[0].project.plan, savedPlan);
  assert.deepEqual(f.calls.verifications[0].project.story, p.story);
  assert.deepEqual(f.calls.verifications[0].project.materials.artifacts, savedMaterials.artifacts);
  assert.deepEqual(p.plan, savedPlan); assert.deepEqual(p.materials, savedMaterials); assert.deepEqual(p.references, savedReferences);
});

test('manual continuation prompts and explicit native reference tokens keep their full ordered picture authority', async t => {
  for (const kind of ['manual', 'edited-after-ai', 'explicit-picture', 'explicit-reference']) await t.test(kind, async () => {
    const recipe = { ...referenceProfile(), supportsGuideImage: true }, f = fixture({ recipes: [recipe] }), p = continuityReferenceProject(), shot = p.plan.shots[2];
    if (kind === 'edited-after-ai') { markStructuredShot(p, shot); shot.prompt = 'Human direction: hold <Picture 3> composition without taking a step.'; }
    if (kind === 'explicit-picture') { shot.action = 'Mara takes one slow step while preserving <Picture 3> composition.'; markStructuredShot(p, shot); }
    if (kind === 'explicit-reference') { shot.action = '<Reference mara> takes one slow step.'; markStructuredShot(p, shot); }
    prepareFilmMaterials(p); const authored = copy(p.plan), materials = copy(p.materials), record = await f.ensure(p);
    const expected = [materials.artifacts.find(item => item.kind === 'character'), materials.artifacts.find(item => item.kind === 'location'),
      materials.artifacts.find(item => item.kind === 'opening' && item.shotId === 'train')];
    assert.deepEqual(record.videoProject.scenes[2].settings.referenceSourceIds, expected.map(item => item.sourceId));
    assert.deepEqual(record.shotReferences.train, expected.map(item => item.id));
    assert.equal(record.shotPlans.train.continuityConditioning, undefined);
    assert.match(record.videoProject.scenes[2].settings.prompt, /<Picture 3>/);
    if (kind === 'edited-after-ai') assert.equal(record.videoProject.scenes[2].settings.prompt, shot.prompt);
    assert.deepEqual(p.plan, authored); assert.deepEqual(p.materials, materials);
  });
});

test('manual first and linked cuts retain explicit Picture 3 and the complete authored prompt with all three ordered inputs', async t => {
  for (const index of [0, 1]) for (const kind of ['whole-manual', 'picture-token', 'reference-token']) await t.test(`${index ? 'linked' : 'first'} cut ${kind}`, async () => {
    const recipe = { ...referenceProfile(), supportsGuideImage: true }, f = fixture({ recipes: [recipe] }), p = continuityReferenceProject(), shot = p.plan.shots[index];
    p.plan.shots.forEach(item => markStructuredShot(p, item));
    if (kind === 'whole-manual') shot.prompt = 'Human direction: preserve <Picture 3> exactly as the opening while the camera moves left.';
    else { shot.action = kind === 'picture-token' ? 'Mara waits beside the bench shown in <Picture 3>.' : '<Reference mara> waits beside the bench.'; markStructuredShot(p, shot); }
    const completePrompt = shot.prompt; prepareFilmMaterials(p); const original = copy({ plan: p.plan, materials: p.materials, references: p.references });
    const record = await f.ensure(p), scene = record.videoProject.scenes[index];
    const expected = [...p.materials.artifacts.filter(item => ['character', 'location'].includes(item.kind)), p.materials.artifacts.find(item => item.kind === 'opening' && item.shotId === shot.id)];
    assert.deepEqual(scene.settings.referenceSourceIds, expected.map(item => item.sourceId));
    assert.equal(scene.settings.guideSourceId, kind === 'whole-manual' ? undefined : expected.at(-1).sourceId, 'A whole manual prompt does not inherit an obsolete structured-state guide'); assert.match(scene.settings.prompt, /<Picture 3>/);
    assert.equal(record.shotPlans[shot.id].continuityConditioning, undefined);
    if (kind === 'whole-manual') {
      assert.equal(scene.settings.prompt, completePrompt);
      assert.equal(record.shotPlans[shot.id].nativePromptProjection, undefined);
    }
    assert.deepEqual({ plan: p.plan, materials: p.materials, references: p.references }, original);
  });
});

test('automatic cut reference capacity counts canonical pictures and the distinct preceding endpoint without counting its frame-zero guide twice', async () => {
  const recipe = { ...referenceProfile(), supportsGuideImage: true, maxReferenceImages: 3 }, f = fixture({ recipes: [recipe] }), p = continuityReferenceProject();
  p.plan.shots.forEach(shot => markStructuredShot(p, shot));
  await f.execution.preflight(p); prepareFilmMaterials(p); const record = await f.ensure(p);
  assert.deepEqual(record.videoProject.scenes[1].settings.referenceSourceIds, ['film-character-character-mara', 'film-location-location-station']);
  assert.deepEqual(record.videoProject.scenes[1].continuation, { sceneId: 'arrival', target: 'reference' });
  const manual = continuityReferenceProject(); prepareFilmMaterials(manual);
  await assert.rejects(f.execution.preflight(manual), { code: 'director_reference_limit' });
  const tooSmall = fixture({ recipes: [{ ...recipe, maxReferenceImages: 2 }] });
  await assert.rejects(tooSmall.execution.preflight(p), { code: 'director_reference_limit' });
});

test('current spatial contract opts H3 Ref4 into opening guides and displayed-frame dependencies across cuts and continuations', async () => {
  const recipe = { ...referenceProfile(), supportsGuideImage: true, guideImageSupport: { available: true, reason: '' } }, f = fixture({ recipes: [recipe] }), p = continuityReferenceProject();
  prepareFilmMaterials(p); const record = await f.ensure(p, { executionEnvironmentId: 'current-engine' }), scenes = record.videoProject.scenes;
  assert.deepEqual(scenes.map(scene => scene.continuation), [null, { sceneId: 'arrival', target: 'reference' }, { sceneId: 'approach', target: 'guide' }]);
  assert.ok(scenes.every(scene => scene.settings.mode === 'reference' && scene.settings.steps === 4 && scene.settings.sourceId === undefined));
  assert.deepEqual(scenes.map(scene => scene.settings.guideSourceId), ['film-opening-arrival', 'film-opening-approach', 'film-opening-train']);
  assert.match(scenes[0].settings.prompt, /guides the opening composition and visible starting state/);
  assert.match(scenes[2].settings.prompt, /preceding displayed frame supplied as the frame-zero guide owns this continuation starting state/);
  assert.doesNotMatch(scenes[2].settings.prompt, /guides the opening composition and visible starting state/);
  assert.ok(f.calls.preparations.every(item => item.body.settings.guideSourceId.startsWith('current-engine-film-opening-')));
  assert.equal(record.recipeDefinition.supportsGuideImage, true);
  await f.generate(p, { executionEnvironmentId: 'current-engine' }); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.equal(p.execution.status, 'complete');
  p.plan.shots[0].duration = 3.5; await f.ensure(p, { executionEnvironmentId: 'current-engine' });
  assert.ok(p.execution.shots.every(shot => shot.stale));
  assert.equal(p.execution.shots[0].staleReason, 'quality-review-required');
});

test('Director routes supported H3 Ref4 shots through Relay without changing authored timing, cuts or semantic verification', async () => {
  const relay = { available: true, version: 1, revision: '9'.repeat(40), reason: '' };
  const recipe = { ...referenceProfile(), supportsGuideImage: true, h3Relay: relay }, f = fixture({ recipes: [recipe] }), p = continuityReferenceProject();
  p.plan.shots.forEach(shot => markStructuredShot(p, shot)); prepareFilmMaterials(p);
  const authored = copy({ story: p.story, plan: p.plan, references: p.references, materials: p.materials, videoSettings: p.videoSettings });
  const record = await f.ensure(p), scenes = record.videoProject.scenes;
  assert.deepEqual(scenes.map(scene => scene.renderer), [
    { engine: 'h3-relay', mode: 'start', deliveredFrames: 96 },
    { engine: 'h3-relay', mode: 'start', deliveredFrames: 96 },
    { engine: 'h3-relay', mode: 'continue', deliveredFrames: 96 },
  ]);
  assert.deepEqual(scenes.map(scene => scene.continuation), [null, { sceneId: 'arrival', target: 'reference' }, { sceneId: 'approach', target: 'guide' }]);
  assert.ok(scenes.every(scene => scene.settings.frames === 124 && scene.trimStart === 0 && scene.trimEnd === 4));
  assert.deepEqual(record.recipeDefinition.h3Relay, relay);
  assert.deepEqual(record.shotPlans.train.renderer, scenes[2].renderer);
  assert.ok(f.calls.preparations.every(row => row.body.renderer === undefined), 'Native model/source preflight stays independent of the renderer request');
  await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.equal(p.execution.status, 'complete');
  const take = p.execution.videoProject.scenes[2].candidates[0];
  assert.deepEqual(p.execution.takePlans[take.promptId].generationPlan.renderer, scenes[2].renderer);
  assert.deepEqual(f.calls.verifications[0].project.story, authored.story);
  assert.deepEqual(f.calls.verifications[0].project.plan, authored.plan);
  assert.deepEqual({ story: p.story, plan: p.plan, references: p.references, materials: p.materials, videoSettings: p.videoSettings }, authored);
  const stored = f.records.get(p.execution.videoProjectId), rejected = stored.scenes[0].candidates[0];
  rejected.qualityReview.passed = false; rejected.qualityReview.status = 'rejected';
  await f.snapshot(p); assert.notEqual(p.execution.shots[0].status, 'complete');
  await assert.rejects(f.execution.selectTake(p, { shotId: 'arrival', promptId: rejected.promptId }), { code: 'director_take_verification_required' });
});

test('Relay routing is selected before admission and unsupported profiles, audio weights, FPS, formats or window lengths retain native generation', async t => {
  for (const kind of ['missing-support', 'unavailable', 'other-version', 'base-profile', 'clip-weight', 'implicit-clip-weight', 'fps', 'webm', 'long-continuation', 'short-delivery', 'short-history']) await t.test(kind, async () => {
    const recipe = { ...referenceProfile(), supportsGuideImage: true, h3Relay: { available: true, version: 1, revision: '9'.repeat(40), reason: '' } };
    const p = continuityReferenceProject();
    if (kind === 'missing-support') delete recipe.h3Relay;
    if (kind === 'unavailable') recipe.h3Relay.available = false;
    if (kind === 'other-version') recipe.h3Relay.version = 2;
    if (kind === 'base-profile') p.videoSettings.samplingProfileId = 'base';
    if (kind === 'clip-weight') p.videoSettings.loras = [{ name: 'model-only.safetensors', strengthClip: 1 }];
    if (kind === 'implicit-clip-weight') p.videoSettings.loras = [{ name: 'model-only.safetensors' }];
    if (kind === 'fps') p.videoSettings.fps = 25;
    if (kind === 'webm') p.videoSettings.output = { format: 'webm' };
    if (kind === 'long-continuation') p.plan.shots[2].duration = 15;
    if (kind === 'short-delivery') p.plan.shots[2].duration = 3.5;
    if (kind === 'short-history') p.plan.shots[1].duration = .5;
    p.plan.shots.forEach(shot => markStructuredShot(p, shot)); prepareFilmMaterials(p);
    const f = fixture({ recipes: [recipe] }), record = await f.ensure(p);
    assert.equal(record.videoProject.scenes[2].renderer, undefined);
    if (['long-continuation', 'short-delivery', 'short-history'].includes(kind)) assert.equal(record.videoProject.scenes[0].renderer.engine, 'h3-relay');
    else assert.ok(record.videoProject.scenes.every(scene => scene.renderer === undefined));
    assert.deepEqual(p.plan.shots.map(shot => shot.connection), ['cut', 'cut', 'continue']);
  });
});

test('saved Relay renderer admission survives offline catalog observation and switching renderer retires previous takes honestly', async () => {
  const recipe = { ...referenceProfile(), supportsGuideImage: true, h3Relay: { available: true, version: 1, revision: '9'.repeat(40), reason: '' } };
  const f = fixture({ recipes: [recipe] }), p = continuityReferenceProject();
  p.plan.shots.forEach(shot => markStructuredShot(p, shot)); prepareFilmMaterials(p);
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.equal(p.execution.status, 'complete'); const catalogCount = f.calls.catalogs.length;
  recipe.h3Relay.available = false;
  await f.snapshot(p);
  assert.equal(p.execution.status, 'complete'); assert.equal(f.calls.catalogs.length, catalogCount);
  assert.equal(p.execution.recipeDefinition.h3Relay.available, true, 'A saved completed admission owns its renderer snapshot');
  const before = copy(p.execution);
  await assert.rejects(f.generate(p, { shotIds: ['arrival'] }), { code: 'director_execution_plan_changed' });
  assert.deepEqual(p.execution, before); assert.equal(f.calls.generations.length, 1, 'A changed capability never silently changes an admitted run');
  await f.ensure(p); await f.snapshot(p);
  assert.equal(p.execution.videoProject.scenes[0].renderer, undefined);
  assert.ok(p.execution.shots.every(shot => shot.stale));
  assert.equal(p.execution.shots[0].takes[0].staleReason, 'plan-changed');
  assert.equal(p.execution.shots[0].takes[0].admittedRecipe.h3Relay.available, true);
});

test('fractional authored Relay shot lengths reserve enough delivered frames while retaining their exact edit', async () => {
  const recipe = { ...referenceProfile(), supportsGuideImage: true, h3Relay: { available: true, version: 1, revision: '9'.repeat(40), reason: '' } };
  const f = fixture({ recipes: [recipe] }), p = continuityReferenceProject();
  p.plan.shots[0].duration = 4.01; p.plan.shots[1].duration = 4 + 1 / 24;
  p.plan.shots[2].duration = 10.001;
  p.plan.shots.forEach(shot => markStructuredShot(p, shot)); prepareFilmMaterials(p);
  const original = copy(p.plan), record = await f.ensure(p), scenes = record.videoProject.scenes;
  assert.deepEqual(scenes.map(scene => scene.renderer.deliveredFrames), [97, 97, 241]);
  assert.deepEqual(scenes.map(scene => scene.trimEnd), original.shots.map(shot => shot.duration));
  assert.ok(scenes.every((scene, index) => scene.renderer.deliveredFrames / 24 >= original.shots[index].duration - 1e-6));
  assert.deepEqual(p.plan, original);
});

test('exact Relay delivery uses the accepted 240-frame length for null-end QA, timeline and previous endpoint extraction', async () => {
  const pixels = Buffer.from('exact Relay endpoint'), frames = [];
  const recipe = { ...referenceProfile(), supportsGuideImage: true,
    h3Relay: { available: true, version: 1, revision: '9'.repeat(40), reason: '' } };
  const f = fixture({ recipes: [recipe], extractFrame: async (_, body) => {
    frames.push(copy(body)); return { time: body.time, dataUrl: 'data:image/png;base64,' + pixels.toString('base64') };
  }, sourcePort: { source: async () => ({ id: 'exact-relay-endpoint' }), read: async () => ({ buffer: pixels }) } });
  const p = continuityReferenceProject(); p.materials = { sequential: true, artifacts: [] };
  p.plan.shots.forEach(shot => { shot.duration = 10; markStructuredShot(p, shot); });
  p.plan.shots[1].connection = 'continue';
  prepareScopedMaterials(p, 'arrival');
  await f.ensure(p, { throughShotId: 'arrival' });
  await f.generate(p, { shotIds: ['arrival'] }); f.finish(p.execution.videoProjectId);
  const stored = f.records.get(p.execution.videoProjectId), scene = stored.scenes[0], take = scene.candidates[0];
  assert.equal(take.settings.frames, 243);
  take.relay = { engine: 'h3-relay', exactDelivery: true, fps: 24, expectedDeliveredFrames: 240 };
  take.qualityReview.displayedTrim.end = 10;
  scene.trimEnd = null;
  delete p.execution.shotDurations.arrival.visibleDuration;
  await f.snapshot(p);
  assert.equal(p.execution.shots[0].status, 'complete');
  assert.equal(p.execution.shots[0].takes[0].selectable, true);
  assert.equal(p.execution.videoProject.timeline[0].trimEnd, null);
  const boundary = await f.execution.previousEndpoint(p, { shotId: 'approach' });
  assert.equal(boundary.trimEnd, 10);
  assert.equal(boundary.time, 239 / 24);
  assert.equal(frames[0].sourceRevision, take.qualityReview.sourceHashes.takeRevision);
  assert.equal(frames[0].promptId, take.promptId);
  p.execution = await f.execution.selectTake(p, { shotId: 'arrival', promptId: take.promptId });
  assert.equal(p.execution.videoProject.scenes[0].trimEnd, null);
  assert.equal(p.execution.shots[0].status, 'complete');
  assert.equal(p.execution.planChanged, false);
});

test('an exact Relay null-end dependency equals authored end 10 but an actually shorter edit invalidates its continuation', async () => {
  const recipe = { ...referenceProfile(), supportsGuideImage: true,
    h3Relay: { available: true, version: 1, revision: '9'.repeat(40), reason: '' } };
  const f = fixture({ recipes: [recipe] }), p = continuityReferenceProject();
  p.plan.shots.forEach((shot, index) => { shot.duration = 10; shot.connection = index === 0 ? 'cut' : 'continue'; markStructuredShot(p, shot); });
  prepareFilmMaterials(p);
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId);
  const stored = f.records.get(p.execution.videoProjectId);
  for (const scene of stored.scenes) {
    const take = scene.candidates[0];
    take.relay = { engine: 'h3-relay', exactDelivery: true, fps: 24, expectedDeliveredFrames: 240 };
    take.qualityReview.displayedTrim.end = 10;
    if (take.continuation) take.continuation.trimEnd = null;
  }
  await f.snapshot(p);
  assert.equal(p.execution.status, 'complete');
  assert.deepEqual(p.execution.videoProject.timeline.map(clip => clip.trimEnd), [null, null, null]);
  const edited = f.records.get(p.execution.videoProjectId);
  edited.scenes[0].trimEnd = 9.5;
  edited.scenes[0].candidates[0].qualityReview.displayedTrim.end = 9.5;
  delete p.execution.shotDurations.arrival.visibleDuration;
  await f.snapshot(p);
  assert.equal(p.execution.shots[1].staleReason, 'continuation-changed');
  assert.equal(p.execution.shots[2].stale, true);
});

test('selecting a passed exact Relay take preserves the authored trim and current export readiness', async () => {
  const recipe = { ...referenceProfile(), supportsGuideImage: true,
    h3Relay: { available: true, version: 1, revision: '9'.repeat(40), reason: '' } };
  const f = fixture({ recipes: [recipe] }), p = continuityReferenceProject();
  p.plan.shots.forEach(shot => { shot.duration = 10; markStructuredShot(p, shot); });
  prepareFilmMaterials(p);
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId);
  const stored = f.records.get(p.execution.videoProjectId);
  for (const scene of stored.scenes) {
    const take = scene.candidates[0];
    take.relay = { engine: 'h3-relay', exactDelivery: true, fps: 24, expectedDeliveredFrames: 240 };
    take.qualityReview.displayedTrim.end = 10;
  }
  await f.snapshot(p);
  assert.equal(p.execution.planChanged, false);
  const first = p.execution.videoProject.scenes[0].candidates[0], authored = copy(p.plan);
  p.execution = await f.execution.selectTake(p, { shotId: 'arrival', promptId: first.promptId });
  assert.equal(p.execution.videoProject.scenes[0].trimEnd, 10);
  assert.equal(p.execution.planChanged, false);
  assert.equal(p.execution.status, 'complete');
  assert.deepEqual(p.plan, authored);
  await f.execution.export(p);
  assert.equal(f.calls.exports.length, 1);
});

test('current inspection version retires older all-true approvals without changing recipes, authored plans or recorded files', async () => {
  const recipe = { ...referenceProfile(), supportsGuideImage: true, guideImageSupport: { available: true, reason: '' } };
  const f = fixture({ recipes: [recipe] }), p = continuityReferenceProject();
  prepareFilmMaterials(p); const authored = copy({ story: p.story, plan: p.plan, videoSettings: p.videoSettings, materials: p.materials });
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.equal(p.execution.status, 'complete'); assert.equal(p.execution.planChanged, false); assert.equal(f.calls.verifications[0].project.takeInspectionVersion, 13);
  const fingerprints = copy(p.execution.shotFingerprints), video = f.records.get(p.execution.videoProjectId);
  const currentContext = copy(f.calls.verifications[0].project), oldContext = copy(currentContext);
  oldContext.takeInspectionVersion = 12;
  const oldHash = contextHash(oldContext);
  assert.notEqual(oldHash, contextHash(currentContext));
  video.directorVerification.contextFingerprint = oldHash;
  for (const scene of video.scenes) for (const take of scene.candidates) {
    take.qualityReview.contextFingerprint = oldHash;
    take.qualityReview.checks = { identity: true, cast: true, causal_action: true, end_state: true, transition: true, ending: true };
  }
  const originals = video.scenes.map(scene => copy(scene.candidates[0]));
  await f.snapshot(p);
  assert.equal(p.execution.planChanged, false);
  assert.ok(p.execution.shots.every(shot => shot.staleReason === 'quality-review-required' && shot.status !== 'complete'));
  assert.ok(p.execution.shots.every(shot => shot.takes[0].selectable === false && shot.takes[0].qualityReview.passed === true));
  assert.deepEqual(p.execution.videoProject.scenes.map(scene => scene.candidates[0]), originals);
  assert.deepEqual(p.execution.shotFingerprints, fingerprints);
  await assert.rejects(f.execution.selectTake(p, { shotId: 'arrival', promptId: originals[0].promptId }), { code: 'director_take_verification_required' });
  await assert.rejects(f.execution.export(p), { code: 'director_export_incomplete' });
  assert.equal(f.calls.generations.length, 1); assert.equal(f.calls.exports.length, 0);
  assert.deepEqual({ story: p.story, plan: p.plan, videoSettings: p.videoSettings, materials: p.materials }, authored);

  await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.equal(f.calls.verifications[1].project.takeInspectionVersion, 13);
  assert.equal(p.execution.status, 'complete'); assert.deepEqual(p.execution.shotFingerprints, fingerprints);
  for (const [index, shot] of p.execution.shots.entries()) {
    assert.equal(shot.takes.length, 2); assert.equal(shot.takes[0].selectable, false); assert.equal(shot.takes[1].selectable, true);
    assert.equal(shot.takes[1].qualityReview.contextFingerprint, contextHash(currentContext));
    assert.deepEqual(p.execution.videoProject.scenes[index].candidates[0], originals[index]);
    assert.deepEqual(shot.takes[1].settings, originals[index].settings);
  }
  assert.equal(Object.keys(p.execution.runPlans).length, 2);
  assert.deepEqual({ story: p.story, plan: p.plan, videoSettings: p.videoSettings, materials: p.materials }, authored);
  await f.execution.export(p); assert.equal(f.calls.exports.length, 1);
});

test('durable video verification retains the exact selected writer and reviewer for strict managed-model preflight', async () => {
  for (const explicitReviewer of [false, true]) {
    const recipe = { ...referenceProfile(), supportsGuideImage: true, guideImageSupport: { available: true, reason: '' } };
    const f = fixture({ recipes: [recipe] }), p = continuityReferenceProject();
    p.modelId = 'selected-writer'; p.analysisModelId = 'selected-analyst';
    p.ai = { id: 'completed-plan-call', status: 'complete', modelId: p.modelId,
      ...(explicitReviewer ? { reviewModelId: 'selected-reviewer' } : {}) };
    prepareFilmMaterials(p);
    const authored = copy({ modelId: p.modelId, ai: p.ai, story: p.story, plan: p.plan, materials: p.materials });
    await f.ensure(p); await f.generate(p, { shotIds: ['arrival'] });
    const context = f.calls.verifications.at(-1).project;
    assert.equal(context.modelId, 'selected-writer'); assert.equal(context.analysisModelId, 'selected-analyst');
    if (explicitReviewer) assert.deepEqual(context.ai, { reviewModelId: 'selected-reviewer' });
    else assert.equal(context.ai, undefined);
    const state = { runtime: { ready: true, runtime: { installed: true }, preparation: { status: 'idle' }, models: [
      { id: 'selected-analyst', installed: true, vision: { installed: true }, context: 16384 },
      { id: 'selected-writer', installed: true, context: 16384 },
      { id: 'selected-reviewer', installed: true, context: 16384 },
    ] } };
    let requests = 0, pixels = 0;
    const noPixels = async () => { pixels++; throw new Error('Preflight must not read or mutate media.'); };
    const inspector = createDirectorTakeInspector({ runtime: { async generate() { requests++; throw new Error('Preflight must not infer.'); } },
      modelState: async () => copy(state), probeTake: noPixels, extractFrame: noPixels, readSourceImage: noPixels });
    const admitted = await inspector.preflight(copy(context), 'current-engine');
    assert.equal(admitted.model.id, 'selected-analyst');
    assert.equal(admitted.semanticModel.id, explicitReviewer ? 'selected-reviewer' : 'selected-writer');
    const fingerprint = directorSemanticVerificationFingerprint(context);
    assert.notEqual(directorSemanticVerificationFingerprint({ ...copy(context), modelId: 'another-writer' }), fingerprint);
    assert.notEqual(directorSemanticVerificationFingerprint({ ...copy(context), ai: { reviewModelId: 'another-reviewer' } }), fingerprint);
    await assert.rejects(inspector.preflight({ ...copy(context), ai: { reviewModelId: 'missing-reviewer' } }, 'current-engine'),
      { code: 'director_take_review_model_unavailable' });
    assert.equal(requests, 0); assert.equal(pixels, 0);
    assert.deepEqual(f.calls.generations.at(-1).body.sceneIds, ['arrival']);
    assert.deepEqual({ modelId: p.modelId, ai: p.ai, story: p.story, plan: p.plan, materials: p.materials }, authored);
  }
});

test('the real durable video registration and inspection retain current reviewed production authority and disabled audio', async t => {
  const { p, shot } = approvedObservedOpeningProject();
  p.idea = ''; p.script = ''; p.style = ''; p.language = 'English'; p.spokenLanguage = 'English';
  p.videoSettings.generateAudio = false;
  bindReviewedProductionFixture(p, { originalStory: p.story.script });
  const sourceAuthority = directorReviewedProductionAuthority(p, shot, { reviewCurrent: directorPlanSemanticReviewCurrent });
  assert.ok(sourceAuthority);
  const context = directorExecutionVerificationContext(p), oldContext = copy(context);
  delete oldContext.planSemanticReview; delete oldContext.videoSettings;
  assert.equal(directorReviewedProductionAuthority(oldContext, oldContext.plan.shots[0], { reviewCurrent: directorPlanSemanticReviewCurrent }), null);
  assert.deepEqual(directorReviewedProductionAuthority(context, context.plan.shots[0], { reviewCurrent: directorPlanSemanticReviewCurrent }), sourceAuthority);
  assert.deepEqual(context.planSemanticReview, p.planSemanticReview); assert.equal(context.videoSettings.generateAudio, false);
  const directory = await mkdtemp(join(tmpdir(), 'awiw-reviewed-production-registration-')), jobs = new Map(), observations = [];
  const inspector = { async preflight(project) {
    assert.ok(directorReviewedProductionAuthority(project, project.plan.shots[0], { reviewCurrent: directorPlanSemanticReviewCurrent }));
  }, async inspect(args) {
    const authority = directorReviewedProductionAuthority(args.project, args.shot, { reviewCurrent: directorPlanSemanticReviewCurrent });
    observations.push(copy({ context: args.project, authority })); assert.deepEqual(authority, sourceAuthority);
    return passedTake(args.take); // Synthetic service plumbing, not video pixel proof.
  } };
  const service = await createComfyVideoProjects({ directory, pollMs: 1, getEnvironment: id => ({ id }),
    generate: async (environmentId, { settings }) => { const job = { promptId: 'reviewed-context-job', environmentId, origin: 'composer-video',
      status: 'complete', outputsFinalized: true, settings: copy(settings), files: [{ filename: 'fixture.mp4', mimeType: 'video/mp4' }] };
      jobs.set(job.promptId, job); return { job: copy(job), settings: copy(settings) }; },
    getJob: async (_environmentId, promptId) => copy(jobs.get(promptId)), cancelJob: async () => {} });
  t.after(async () => { await service.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  const settings = { ...copy(profiles[0].defaults), frames: 241, prompt: 'Synthetic transport for the approved current Plan.' };
  let video = await service.create(p.environmentId, { draft: settings, scenes: [{ id: shot.id, name: 'First approved shot', settings, random: false,
    selectedCandidateId: null, trimStart: 0, trimEnd: shot.duration }] });
  video = await service.configureDirectorVerification(p.environmentId, video.id, { revision: video.revision, ownerId: p.id, project: context }, inspector);
  assert.deepEqual(video.directorVerification.project.planSemanticReview, p.planSemanticReview);
  assert.ok(directorReviewedProductionAuthority(video.directorVerification.project, video.directorVerification.project.plan.shots[0], { reviewCurrent: directorPlanSemanticReviewCurrent }));
  video = await service.generate(p.environmentId, video.id, { revision: video.revision, sceneIds: [shot.id] });
  for (let n = 0; n < 200 && ['running', 'stopping'].includes(video.run.status); n++) {
    await new Promise(resolve => setTimeout(resolve, 3)); video = await service.get(p.environmentId, video.id);
  }
  assert.equal(video.run.status, 'complete', video.run.error); assert.equal(observations.length, 1);
  assert.deepEqual(observations[0].context.videoSettings, p.videoSettings);
});

test('large retained execution history does not change compilation, source authority or required take QA', async () => {
  const { p, bytes } = approvedObservedOpeningProject();
  const f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }],
    sourcePort: { read: async () => ({ buffer: bytes }) } });
  await f.ensure(p);
  const admitted = copy({ shotFingerprints: p.execution.shotFingerprints, shotPlans: p.execution.shotPlans,
    sourceExecutionProjections: p.execution.sourceExecutionProjections, recipeDefinition: p.execution.recipeDefinition });
  const archive = 'past sampled frames and native requests '.repeat(16_000);
  f.records.get(p.execution.videoProjectId).archivedDiagnostics = archive;
  p.execution.videoProject.archivedDiagnostics = archive;
  p.execution.runShotPlans.unrelatedArchive = { nativeRaw: archive };
  p.execution.shots[0].archivedDiagnostics = archive;
  p.productionHistory = [{ actionId: 'past-action', execution: copy(p.execution), archivedDiagnostics: archive }];
  const original = copy(p), expectedContext = directorWithReviewedProductionSnapshot(p, snapshot => directorExecutionVerificationContext(snapshot));
  const expectedAuthority = directorReviewedProductionAuthority(expectedContext, expectedContext.plan.shots[0], { reviewCurrent: directorPlanSemanticReviewCurrent });
  assert.deepEqual(expectedAuthority, directorReviewedProductionAuthority(p, p.plan.shots[0], { reviewCurrent: directorPlanSemanticReviewCurrent }));
  assert.equal(directorPlanSemanticReviewCurrent(expectedContext), directorPlanSemanticReviewCurrent(p),
    'Read projections neither promote an unreviewed source nor retire an existing textual approval.');
  assert.deepEqual(directorExecutionVerificationContext(p), expectedContext);
  await f.ensure(p);
  assert.deepEqual({ shotFingerprints: p.execution.shotFingerprints, shotPlans: p.execution.shotPlans,
    sourceExecutionProjections: p.execution.sourceExecutionProjections, recipeDefinition: p.execution.recipeDefinition }, admitted);
  assert.deepEqual({ story: p.story, plan: p.plan, materials: p.materials, planSemanticReview: p.planSemanticReview },
    { story: original.story, plan: original.plan, materials: original.materials, planSemanticReview: original.planSemanticReview });
  assert.deepEqual(p.productionHistory, original.productionHistory, 'Past action reuse history remains present and unchanged on the service record.');
  await f.generate(p);
  assert.deepEqual(f.calls.verifications.at(-1).project, expectedContext);
  f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.equal(p.execution.videoProject.archivedDiagnostics, archive,
    'Full separately supplied durable video history remains in the service output.');
  assert.equal(f.records.get(p.execution.videoProjectId).archivedDiagnostics, archive,
    'The internal read view never edits the owning stored video.');
  assert.ok(p.execution.shots.every(shot => shot.status === 'complete' && shot.takes.every(take => take.qualityReview?.passed)),
    'Synthetic test transport still requires and records current take QA; history removal grants no pixel approval.');
});

test('a manually changed opening owns its prose and disables stale-ledger guide chaining without deleting continuity metadata', async () => {
  const p = continuityReferenceProject(), ledger = copy(p.plan.shots[1].continuity);
  p.plan.shots[1].startState = 'Mara is now outside at a different doorway.';
  const f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }] });
  prepareFilmMaterials(p); await f.ensure(p);
  const scenes = p.execution.videoProject.scenes;
  assert.equal(scenes[0].settings.guideSourceId, 'film-opening-arrival');
  assert.equal(scenes[1].settings.guideSourceId, undefined); assert.equal(scenes[1].continuation, null);
  assert.equal(scenes[2].continuation, null); assert.deepEqual(p.plan.shots[1].continuity, ledger);
});

test('Director projects visual review stages and retry attempts without calling a rejected native clip completed', async () => {
  const p = continuityReferenceProject(), f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }] });
  prepareFilmMaterials(p); await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId);
  const video = f.records.get(p.execution.videoProjectId), first = video.scenes[0], candidate = first.candidates[0];
  Object.assign(candidate.qualityReview, { status: 'pending', passed: false, attempt: 1, maxAttempts: 3 });
  Object.assign(video.run, { status: 'running', phase: 'checking-take', currentSceneId: first.id, currentPromptId: candidate.promptId });
  await f.snapshot(p);
  assert.equal(p.execution.progress.stage.id, 'checking-take'); assert.equal(p.execution.progress.attempt, 1); assert.equal(p.execution.progress.maxAttempts, 3);
  assert.equal(p.execution.progress.runCompleted, 2); assert.equal(p.execution.shots[0].takes[0].selectable, false);
  assert.equal(p.execution.shots[0].takes[0].qualityReview.status, 'pending'); assert.notEqual(p.execution.shots[0].status, 'complete');
  Object.assign(candidate.qualityReview, { status: 'rejected', passed: false });
  Object.assign(video.run, { phase: 'repairing-take', currentPromptId: null }); await f.snapshot(p);
  assert.equal(p.execution.progress.stage.id, 'repairing-take'); assert.equal(p.execution.progress.attempt, 2);
  assert.equal(p.execution.progress.qualityReview.status, 'rejected'); assert.equal(p.execution.progress.runCompleted, 2);
});

test('same-media reinspection shows the current checking, failure and completion without rewriting the native generation run', async () => {
  const p = continuityReferenceProject(), f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }] });
  prepareFilmMaterials(p); await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId);
  let video = f.records.get(p.execution.videoProjectId), first = video.scenes[0], candidate = first.candidates[0];
  const original = copy({ runId: candidate.runId, promptId: candidate.promptId, files: candidate.files, settings: candidate.settings });
  Object.assign(video.run, { id: 'reinspection-run', sceneIds: [first.id], status: 'running', phase: 'checking-take', currentSceneId: first.id, currentPromptId: candidate.promptId });
  first.selectedCandidateId = null;
  Object.assign(candidate.qualityReview, { status: 'pending', passed: false, attempt: 1, maxAttempts: 3, reinspectionRunId: video.run.id,
    inspectionHistory: [{ status: 'failed', error: 'Prior structured metadata failure.' }] });
  await f.snapshot(p);
  assert.equal(p.execution.progress.stage.id, 'checking-take'); assert.equal(p.execution.progress.runId, 'reinspection-run');
  assert.equal(p.execution.progress.promptId, original.promptId); assert.equal(p.execution.progress.job.runId, original.runId);
  assert.equal(p.execution.progress.qualityReview.status, 'pending'); assert.equal(p.execution.progress.runCompleted, 0);
  assert.equal(p.execution.shots[0].takes[0].selectable, false);
  video = f.records.get(p.execution.videoProjectId); first = video.scenes[0]; candidate = first.candidates[0];
  Object.assign(candidate.qualityReview, { status: 'failed', passed: false, error: 'Inspection metadata is still invalid.' });
  Object.assign(video.run, { status: 'failed', phase: 'failed', error: candidate.qualityReview.error }); await f.snapshot(p);
  assert.equal(p.execution.shots[0].status, 'failed'); assert.equal(p.execution.progress.qualityReview.status, 'failed');
  assert.equal(p.execution.progress.runCompleted, 0); assert.equal(p.execution.shots[0].takes[0].selectable, false);
  video = f.records.get(p.execution.videoProjectId); first = video.scenes[0]; candidate = first.candidates[0];
  Object.assign(candidate.qualityReview, { status: 'passed', passed: true }); first.selectedCandidateId = candidate.promptId;
  Object.assign(video.run, { status: 'complete', phase: 'complete' }); await f.snapshot(p);
  assert.equal(p.execution.shots[0].status, 'complete'); assert.equal(p.execution.progress.runCompleted, 1);
  assert.equal(p.execution.shots[0].takes[0].selectable, true); assert.equal(p.execution.progress.job.runId, original.runId);
  assert.deepEqual({ runId: candidate.runId, promptId: candidate.promptId, files: candidate.files, settings: candidate.settings }, original);
  assert.deepEqual(p.execution.progress.qualityReview.inspectionHistory, [{ status: 'failed', error: 'Prior structured metadata failure.' }]);
});

test('a new execution snapshot retires an earlier selectable take when its actual pixel review becomes pending or canceled', async () => {
  const p = continuityReferenceProject(), f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }] });
  prepareFilmMaterials(p); await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId);
  const approved = await f.snapshot(p), approvedTake = approved.shots[0].takes[0];
  assert.equal(approved.shots[0].status, 'complete'); assert.equal(approvedTake.selectable, true);
  const originalMedia = copy({ promptId: approvedTake.promptId, files: approvedTake.files, settings: approvedTake.settings });
  for (const status of ['pending', 'canceled']) {
    const video = f.records.get(p.execution.videoProjectId), candidate = video.scenes[0].candidates[0];
    Object.assign(candidate.qualityReview, { passed: false, status });
    const current = await f.snapshot(p), take = current.shots[0].takes[0];
    assert.equal(take.qualityReview.status, status); assert.equal(take.selectable, false);
    assert.notEqual(current.shots[0].status, 'complete'); assert.notEqual(current.status, 'complete');
    assert.deepEqual({ promptId: take.promptId, files: take.files, settings: take.settings }, originalMedia);
    await assert.rejects(f.execution.export(p), { code: 'director_export_incomplete' });
  }
  assert.equal(approvedTake.selectable, true, 'The already returned snapshot remains an isolated historical result.');
});

test('new continuity guide requirements and native model preflight fail before any materials, transfers or video project writes', async () => {
  const p = continuityReferenceProject(), before = copy(p), missing = fixture({ recipes: [referenceProfile()] });
  await assert.rejects(missing.execution.preflight(p), { code: 'director_guide_unavailable' });
  assert.deepEqual(p, before); assert.equal(missing.calls.creates.length, 0); assert.equal(missing.calls.preparations.length, 0);
  const recipe = { ...referenceProfile(), supportsGuideImage: true }, good = fixture({ recipes: [recipe] });
  assert.deepEqual(await good.execution.preflight(p, { executionEnvironmentId: 'new-engine' }), { recipeId: p.recipeId, executionEnvironmentId: 'new-engine', shotCount: 3, validated: true });
  assert.equal(good.calls.preflights.length, 3); assert.ok(good.calls.preflights.every(item => item.env === 'new-engine' && item.body.settings.frames === 124));
  assert.equal(good.calls.sourceCopies.length, 0); assert.equal(good.calls.creates.length, 0); assert.deepEqual(p, before);
  const invalid = fixture({ recipes: [recipe], invalidModel: p.videoSettings.models.primary });
  await assert.rejects(invalid.execution.preflight(p), /Choose an installed model/); assert.equal(invalid.calls.creates.length, 0);
});

test('selected-shot preflight budgets and prepares only requested clips while retaining the complete plan authority', async () => {
  const p = continuityReferenceProject(), before = copy(p), inspected = [];
  const f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }], inspector: { ...takeInspector,
    async preflight(value, environmentId, options) {
      inspected.push({ plan: copy(value.plan), environmentId, shotIds: copy(options.shotIds) });
      const ids = options.shotIds || value.plan.shots.map(shot => shot.id);
      if (ids.includes('train')) throw Object.assign(new Error('The future take contract exceeds its inspection budget.'), { code: 'future_contract_budget' });
    } } });
  const result = await f.execution.preflight(p, { executionEnvironmentId: 'current-engine', shotIds: ['arrival'] });
  assert.equal(result.shotCount, 1); assert.equal(f.calls.preflights.length, 1);
  assert.deepEqual(inspected[0], { plan: before.plan, environmentId: 'current-engine', shotIds: ['arrival'] });
  assert.deepEqual(p, before); assert.equal(f.calls.generations.length, 0); assert.equal(f.calls.creates.length, 0);
  await assert.rejects(f.execution.preflight(p), { code: 'future_contract_budget' }, 'no selector retains whole-batch admission');
  for (const shotIds of [[], ['missing'], ['arrival', 'arrival'], 'arrival']) {
    const count = inspected.length;
    await assert.rejects(f.execution.preflight(p, { shotIds }), { code: 'director_execution_scope_invalid', statusCode: 400 });
    assert.equal(inspected.length, count, 'invalid selection cannot start inspection/native preparation');
  }
  assert.deepEqual(p, before);
});

test('take generation preflight uses its exact prerequisite-expanded scene IDs without cropping the full project', async () => {
  for (const [requested, expected] of [[['arrival'], ['arrival']], [['approach'], ['arrival', 'approach']], [undefined, ['arrival', 'approach', 'train']]]) {
    const inspected = [], p = continuityReferenceProject();
    const f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }], inspector: { ...takeInspector,
      async preflight(value, environmentId, options) {
        inspected.push({ shotIds: copy(options.shotIds), plan: copy(value.plan), story: copy(value.story) });
        assert.equal(environmentId, 'env');
        if (requested?.[0] === 'arrival' && options.shotIds.includes('train')) throw new Error('Future contract must not block a first-only run.');
      } } });
    prepareFilmMaterials(p); const plan = copy(p.plan), story = copy(p.story);
    await f.ensure(p); await f.generate(p, requested ? { shotIds: requested } : {});
    assert.equal(inspected.length, 1); assert.deepEqual(inspected[0], { shotIds: expected, plan, story });
    assert.deepEqual(f.calls.generations[0].body.sceneIds, expected);
    assert.deepEqual(f.calls.verifications[0].project.plan.shots.map(shot => shot.id), ['arrival', 'approach', 'train']);
    assert.deepEqual(p.plan, plan); assert.deepEqual(p.story, story);
  }
});

test('the actual prepared opening is budgeted again before video submission while initial admission preserves the full known source', async () => {
  const { p, shot, bytes } = approvedObservedOpeningProject({ generatedSource: true });
  const initial = copy(p); initial.materials.artifacts = initial.materials.artifacts.filter(item => item.kind !== 'opening');
  const model = { id: p.analysisModelId, installed: true, vision: { installed: true }, context: 16384 },
    reviewer = { id: p.modelId, installed: true, context: 16384 };
  let aiCalls = 0, pixelReads = 0;
  const noPixels = async () => { pixelReads++; throw new Error('Admission must not inspect media.'); };
  const inspector = createDirectorTakeInspector({ runtime: { async generate() { aiCalls++; throw new Error('Admission must not infer.'); } },
    modelState: async () => ({ runtime: { ready: true, runtime: { installed: true }, models: [copy(model), copy(reviewer)] } }),
    probeTake: noPixels, extractFrame: noPixels, readSourceImage: noPixels });
  const minimumContext = async (value, requirePreparedOpening) => {
    let low = 1, high = 16384;
    while (low < high) {
      reviewer.context = Math.floor((low + high) / 2);
      try { await inspector.preflight(value, 'env', { shotIds: [shot.id], requirePreparedOpening }); high = reviewer.context; }
      catch (error) { assert.equal(error.code, 'director_take_inspection_context_too_large'); low = reviewer.context + 1; }
    }
    reviewer.context = low; return low;
  };
  const preparedBudget = await minimumContext(p, true);
  const f = fixture({ recipes: [{ ...referenceProfile(), supportsGuideImage: true }], inspector,
    sourcePort: { read: async () => ({ buffer: bytes }) } });
  reviewer.context = 16384;
  const known = copy({ story: initial.story, plan: initial.plan, materials: initial.materials, references: initial.references });
  await f.execution.preflight(initial, { shotIds: [shot.id] });
  assert.deepEqual({ story: initial.story, plan: initial.plan, materials: initial.materials, references: initial.references }, known);
  await f.ensure(p); const actual = copy({ story: p.story, plan: p.plan, materials: p.materials, references: p.references });
  reviewer.context = preparedBudget - 1;
  await assert.rejects(f.execution.generate(p, { shotIds: [shot.id] }), { code: 'director_take_inspection_context_too_large', statusCode: 413 });
  assert.equal(f.calls.generations.length, 0); assert.equal(f.calls.verifications.length, 0);
  assert.deepEqual({ story: p.story, plan: p.plan, materials: p.materials, references: p.references }, actual);
  reviewer.context = preparedBudget;
  await f.execution.generate(p, { shotIds: [shot.id] });
  assert.equal(f.calls.generations.length, 1); assert.equal(f.calls.verifications.length, 1);
  assert.deepEqual(f.calls.verifications[0].project.materials.artifacts, actual.materials.artifacts);
  assert.equal(aiCalls, 0); assert.equal(pixelReads, 0);
});

test('canceling the automatic handoff during final video preparation admits no new native sequence and retains its saved execution', async () => {
  const controller = new AbortController(); let abortDuringPrepare = false;
  const f = fixture({ onPrepare() { if (abortDuringPrepare) controller.abort(); } }), p = project();
  await f.ensure(p); const prior = copy(p.execution);
  abortDuringPrepare = true;
  await assert.rejects(f.execution.generate(p, { signal: controller.signal }), error => error.name === 'AbortError' && error.code === 'director_execution_canceled');
  assert.equal(f.calls.generations.length, 0); assert.deepEqual(p.execution, prior);
  assert.equal(f.records.get(prior.videoProjectId).run, null);
});

test('guided Director compiles actual Ref4 graphs through the durable worker with displayed-frame chaining and cut context', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-director-guided-native-')), jobs = new Map(), ownedSources = new Map(), submitted = [], frames = [], uploads = [], inspections = [];
  let serial = 0, boundary = 0;
  const sources = {
    async get(env, id) { assert.equal(ownedSources.get(id), env, 'Every guide/reference belongs to the execution environment'); return { id }; },
    async upload(env, id, { beforeMutation }) { await beforeMutation(); await this.get(env, id); uploads.push(id); return 'awiw_video_inputs/' + id + '.png'; },
    async clone(owner, id, target) { assert.equal(ownedSources.get(id), owner); const cloned = target + '-' + id; ownedSources.set(cloned, target); return { id: cloned }; },
    async source(env, body) { assert.match(body.dataUrl, /^data:image\/png/); const id = 'displayed-boundary-' + ++boundary; ownedSources.set(id, env); return { id }; },
    handle: async () => null, close() {},
  };
  const native = createComfyVideoService({ getEnvironment: id => ({ id }), request: async () => h3RefFixtureSchemas(), check: async () => ({ connection: 'connected' }), sources,
    async submit(env, body) {
      const promptId = 'guide-native-' + ++serial, settings = copy(body.video.settings);
      const job = { promptId, environmentId: env.id, origin: 'composer-video', status: 'complete', outputsFinalized: true,
        settings, files: [{ filename: promptId + '.mp4', mimeType: 'video/mp4', url: '/api/video/' + promptId }] };
      jobs.set(promptId, job); submitted.push(copy(body)); return { job: copy(job) };
    },
  });
  const videoProjects = await createComfyVideoProjects({ directory, getEnvironment: id => ({ id }), sources, pollMs: 1,
    generate: (env, body) => native.generate(env, body), getJob: async (env, id) => { const job = jobs.get(id); assert.equal(job.environmentId, env); return copy(job); }, cancelJob: async () => {},
    media: { async frame(env, value) { frames.push({ env, ...value, signal: undefined }); return { dataUrl: 'data:image/png;base64,YQ==' }; } },
  });
  t.after(async () => { await videoProjects.close(); await native.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  const execution = createDirectorExecution({ videoProjects, getEnvironment: id => ({ id }), sources,
    takeInspector: { preflight: async () => ({}), inspect: async value => { inspections.push(copy(value)); return passedTake(value.take); } },
    videoCatalog: env => native.catalog(env), videoPreflight: (env, body) => native.preflight(env, body), prepare: (env, body) => native.prepare(env, body) });
  const p = continuityReferenceProject(), recipe = (await native.catalog('engine')).recipes.find(item => item.id === p.recipeId), target = { executionEnvironmentId: 'engine' };
  p.videoSettings = { ...copy(recipe.defaults), samplingProfileId: 'lightx2v-ref2va-4step', steps: 99 };
  p.plan.shots.forEach(shot => markStructuredShot(p, shot));
  const authored = copy(p); await execution.preflight(p, target);
  assert.equal(uploads.length, 0); assert.equal(submitted.length, 0); assert.deepEqual(p, authored);
  for (const artifact of prepareFilmMaterials(p)) ownedSources.set(artifact.sourceId, 'env');
  const plannedMaterials = copy(p.materials), plannedShots = copy(p.plan);
  p.execution = await execution.ensure(p, target); p.execution = await execution.generate(p, target);
  async function settle() {
    for (let n = 0; n < 200; n++) { p.execution = await execution.snapshot(p); if (!['running', 'stopping'].includes(p.execution.status)) return; await new Promise(resolve => setTimeout(resolve, 2)); }
    throw Error('Guided native worker did not settle');
  }
  await settle(); assert.equal(p.execution.status, 'complete'); assert.equal(submitted.length, 3);
  assert.deepEqual(frames.map(frame => [frame.env, frame.promptId, frame.time]), [['engine', 'guide-native-1', 4 - 1 / 24], ['engine', 'guide-native-2', 4 - 1 / 24]]);
  const imageForGuide = body => { const guide = Object.values(body.prompt).find(node => node.class_type === 'MiniMaxH3AddGuide'); return body.prompt[guide.inputs.image[0]].inputs.image; };
  assert.equal(imageForGuide(submitted[0]), 'awiw_video_inputs/engine-film-opening-arrival.png');
  assert.equal(imageForGuide(submitted[1]), 'awiw_video_inputs/engine-film-opening-approach.png');
  assert.equal(imageForGuide(submitted[2]), 'awiw_video_inputs/displayed-boundary-2.png');
  assert.equal(submitted[1].video.settings.referenceSourceIds.at(-1), 'displayed-boundary-1');
  const referenceImages = body => {
    const condition = Object.values(body.prompt).find(node => node.class_type === 'MiniMaxH3ReferenceToVideo');
    return Object.entries(condition.inputs).filter(([key]) => key.startsWith('ref_images.ref_image_'))
      .sort(([left], [right]) => Number(left.split('_').at(-1)) - Number(right.split('_').at(-1)))
      .map(([, link]) => body.prompt[link[0]].inputs.image);
  };
  const canonicalImages = ['character-character-mara', 'location-location-station'].map(id => 'awiw_video_inputs/engine-film-' + id + '.png');
  assert.deepEqual(referenceImages(submitted[0]), canonicalImages);
  assert.deepEqual(referenceImages(submitted[1]), [...canonicalImages, 'awiw_video_inputs/displayed-boundary-1.png']);
  assert.deepEqual(referenceImages(submitted[2]), canonicalImages);
  assert.equal(Object.values(submitted[2].prompt).some(node => node.class_type === 'LoadImage' && node.inputs.image.includes('film-opening-train')), false,
    'The independent planned opening cannot compete with the validated preceding endpoint in the native continuation graph');
  for (const [index, body] of submitted.slice(0, 2).entries()) {
    assert.equal(referenceImages(body).includes(imageForGuide(body)), false, 'The automatic cut guide is not duplicated among all-clip picture references');
    const condition = Object.values(body.prompt).find(node => node.class_type === 'MiniMaxH3ReferenceToVideo');
    assert.match(condition.inputs.prompt, /<Picture 1> defines the canonical identity and wardrobe of Mara/);
    assert.match(condition.inputs.prompt, /<Picture 2> defines the physical setting Station/);
    if (!index) assert.doesNotMatch(condition.inputs.prompt, /<Picture 3>/);
    else assert.match(condition.inputs.prompt, /Displayed previous state: <Picture 3> is the preceding shot's last displayed frame/);
    assert.match(condition.inputs.prompt, /supplied first-frame image establishes the opening composition and physical starting instant/);
  }
  assert.equal(Object.values(submitted[2].prompt).find(node => node.class_type === 'MiniMaxH3AddGuide').inputs.frame_idx, 0);
  const thirdTake = p.execution.videoProject.scenes[2].candidates[0], priorTake = p.execution.videoProject.scenes[1].candidates[0];
  assert.equal(thirdTake.continuation.candidateId, priorTake.promptId);
  assert.equal(thirdTake.continuation.trimEnd, 4);
  assert.equal(frames[1].sourceRevision, priorTake.qualityReview.sourceHashes.takeRevision, 'The endpoint extraction pins the prior approved physical media revision');
  const thirdOpening = plannedMaterials.artifacts.find(item => item.kind === 'opening' && item.shotId === 'train');
  const conditioning = p.execution.shotPlans.train.continuityConditioning;
  assert.deepEqual(conditioning.omittedPlannedOpening, { artifactId: thirdOpening.id, sourceId: thirdOpening.sourceId });
  assert.deepEqual(p.execution.takePlans[thirdTake.promptId].generationPlan.continuityConditioning, conditioning);
  assert.deepEqual(inspections[2].project.plan, plannedShots);
  assert.deepEqual(inspections[2].project.materials.artifacts, plannedMaterials.artifacts);
  assert.deepEqual(p.plan, plannedShots); assert.deepEqual(p.materials, plannedMaterials);
  for (const body of submitted) {
    assert.equal(body.video.settings.steps, 4); assert.equal(body.video.settings.mode, 'reference'); assert.equal(body.video.settings.sourceId, undefined);
    assert.equal(Object.values(body.prompt).find(node => node.class_type === 'BasicScheduler').inputs.denoise, 1);
    assert.ok(body.video.settings.models.primary.includes('ref2va'));
  }
  assert.deepEqual(p.execution.videoProject.scenes.map(scene => scene.trimEnd), [4, 4, 4]);
  assert.equal(p.execution.videoProject.scenes[1].candidates[0].continuation.target, 'reference');
  assert.equal(p.execution.videoProject.scenes[2].candidates[0].continuation.target, 'guide');
  p.plan.shots[0].duration = 3.5; p.execution = await execution.ensure(p, target);
  assert.deepEqual(p.execution.shots.map(shot => shot.stale), [true, true, true]);
  p.execution = await execution.generate(p, target); await settle();
  assert.equal(p.execution.status, 'complete'); assert.equal(submitted.length, 6);
  assert.equal(frames[2].time, 3.5 - 1 / 24); assert.equal(frames[2].promptId, 'guide-native-4');
  assert.equal(p.execution.shots[0].takes.length, 2); assert.equal(p.execution.shots[1].takes.length, 2); assert.deepEqual(p.references, authored.references);
});

test('Director compiles a stable ordered video plan and preserves explicit model and seed choices', async () => {
  const f = fixture(), p = project();
  p.videoSettings.models.primary = 'user-choice.safetensors';
  const record = await f.ensure(p), scenes = record.videoProject.scenes;
  assert.equal(record.ownerId, p.id);
  assert.equal(record.status, 'ready');
  assert.deepEqual(scenes.map(scene => scene.id), ['arrival', 'approach', 'train']);
  assert.deepEqual(scenes.map(scene => scene.settings.frames), [73, 97, 49]);
  assert.equal(scenes[1].settings.mode, 'image');
  assert.equal(scenes[1].settings.sourceId, undefined);
  assert.deepEqual(scenes[1].continuation, { sceneId: 'arrival' });
  assert.equal(scenes[0].settings.models.primary, 'user-choice.safetensors');
  assert.equal(scenes[0].settings.seed, 7);
  assert.equal(scenes[0].random, false);
  assert.equal(f.calls.preparations[1].body.settings.mode, 'text');
  assert.equal(f.calls.generations.length, 0);
  const saves = f.calls.saves.length;
  const initial = copy(p.execution);
  assert.deepEqual(await f.snapshot(p), initial);
  await f.ensure(p);
  assert.equal(f.calls.creates.length, 1);
  assert.equal(f.calls.saves.length, saves);
  assert.deepEqual(p.execution, initial);
});

test('Director projects an existing run’s observed clip stage, steps, settings and fixed execution owner', async () => {
  const f = fixture(), p = project({ videoSettings: {} });
  await f.ensure(p, { executionEnvironmentId: 'current-engine' });
  await f.generate(p, { executionEnvironmentId: 'current-engine' });
  const video = f.records.get(p.execution.videoProjectId), scene = video.scenes[0];
  Object.assign(video.run, { currentPromptId: 'active-job', phase: 'generating', startedAt: '2026-10-07T01:00:00.000Z' });
  video.updatedAt = '2026-10-07T01:00:08.000Z';
  const observed = { status: 'running', promptId: 'active-job', startedAt: 1791334800000, endedAt: null,
    completed: 3, total: 10, percent: 34, node: { id: 'sampler-high', label: 'High noise sampler', value: 2, max: 5, percent: 40 }, queueRemaining: 1 };
  scene.candidates.push({ promptId: 'active-job', runId: video.run.id, environmentId: 'current-engine', status: 'running', files: [],
    stage: { id: 'sampling', nodeId: 'sampler-high', nodeType: 'KSamplerAdvanced' }, progress: copy(observed),
    queuePosition: 0, createdAt: '2026-10-07T01:00:00.000Z', startedAt: '2026-10-07T01:00:02.000Z', settings: copy(scene.settings) });
  scene.selectedCandidateId = 'active-job';
  // A persisted production opened after construction must observe its existing
  // take rather than needing to submit another job to acquire progress.
  const restored = createDirectorExecution({ videoProjects: { async get(env, id) { assert.equal(env, 'env'); return copy(f.records.get(id)); } },
    videoCatalog: async () => { throw Error('A snapshot must not check another engine'); }, prepare: async () => { throw Error('Unexpected generation'); }, getEnvironment: async () => { throw Error('Unexpected environment change'); } });
  p.execution = await restored.snapshot(p);
  assert.equal(p.execution.progress.environmentId, 'current-engine');
  assert.equal(p.execution.environmentId, 'env');
  assert.equal(p.execution.progress.sceneIndex, 1); assert.equal(p.execution.progress.sceneTitle, 'Arrival');
  assert.equal(p.execution.progress.promptId, 'active-job');
  assert.equal(p.execution.progress.runId, video.run.id);
  assert.equal(p.execution.progress.job.runId, video.run.id);
  assert.equal(p.execution.progress.job.promptId, 'active-job');
  assert.equal(p.execution.progress.job.environmentId, 'current-engine');
  assert.equal(p.execution.progress.startedAt, video.run.startedAt); assert.equal(p.execution.progress.updatedAt, video.updatedAt);
  assert.deepEqual(p.execution.progress.job.progress, observed);
  assert.equal(p.execution.progress.stage.id, 'sampling');
  assert.equal(p.execution.progress.settings.width, profiles[0].defaults.width);
  assert.equal(p.execution.progress.settings.frames, 73); assert.equal(p.execution.progress.settings.fps, 24);
  assert.equal(p.execution.progress.completed, 0); assert.equal(p.execution.progress.runCompleted, 0); assert.equal(p.execution.progress.runTotal, 3);
  assert.deepEqual(p.execution.shots[0].progress, observed); assert.equal(p.execution.shots[0].stage.id, 'sampling');
  scene.candidates[0].stage = { id: 'decoding', nodeId: 'decode', nodeType: 'VAEDecode' };
  scene.candidates[0].progress.node = { id: 'decode', label: 'Decode video', value: null, max: null, percent: null };
  p.execution = await restored.snapshot(p);
  assert.equal(p.execution.progress.stage.id, 'decoding'); assert.equal(p.execution.progress.job.progress.node.percent, null);
  assert.equal(Object.hasOwn(p.execution.progress, 'percent'), false);
  scene.candidates[0].connectionError = 'The original engine cannot be reached.';
  p.execution = await restored.snapshot(p);
  assert.equal(p.execution.progress.connectionError, scene.candidates[0].connectionError);
  assert.equal(p.execution.progress.job.activityUnverified, true);
  assert.equal(p.execution.progress.environmentId, 'current-engine');
  video.run.phase = 'reconnecting';
  p.execution = await restored.snapshot(p);
  assert.equal(p.execution.progress.stage.id, 'reconnecting');
  assert.equal(p.execution.progress.job.stage.id, 'decoding', 'Keep the last observed native stage as history without presenting it as current progress.');
});

test('replacement preparation never presents a previous take as current sampling work', async () => {
  const f = fixture(), p = project();
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const video = f.records.get(p.execution.videoProjectId), first = video.scenes[0];
  first.candidates[0].stage = { id: 'sampling', nodeId: 'old', nodeType: 'KSampler' };
  first.candidates[0].progress = { status: 'success', promptId: first.candidates[0].promptId, node: { id: 'old', value: 20, max: 20, percent: 100 } };
  await f.generate(p, { shotIds: ['arrival'] });
  Object.assign(f.records.get(p.execution.videoProjectId).run, { currentPromptId: null, phase: 'preparing', currentSceneId: 'arrival' });
  await f.snapshot(p);
  assert.equal(p.execution.progress.job, null); assert.equal(p.execution.progress.promptId, null);
  assert.equal(p.execution.progress.stage.id, 'preparing');
  assert.equal(p.execution.shots[0].progress, null); assert.equal(p.execution.shots[0].stage.id, 'preparing');
  assert.equal(p.execution.progress.runCompleted, 0); assert.equal(p.execution.progress.runTotal, 1);
});

test('H3 uses its 17-frame offset grid and minimum; long shots request splitting', async () => {
  const f = fixture(), p = project({ recipeId: 'minimax-h3', videoSettings: copy(profiles[1].defaults) });
  p.plan.shots[0].duration = 1; p.plan.shots[1].duration = 8;
  p.plan.shots[1].lastSourceId = 'ending-image';
  const record = await f.ensure(p);
  assert.deepEqual(record.videoProject.scenes.map(scene => scene.settings.frames), [124, 192, 124]);
  assert.equal(record.shots[0].requestedDuration, 1);
  assert.equal(record.shots[0].actualDuration, 124 / 24);
  assert.equal(f.calls.preparations[1].body.settings.sourceId, 'ending-image');
  p.plan.shots[2].duration = 30;
  await assert.rejects(f.ensure(p), { code: 'director_duration_requires_split' });
  assert.equal(f.calls.generations.length, 0);
});

test('offline planning distinguishes authoring and training policy from observed native frame bounds', () => {
  assert.deepEqual(directorRecipeDurationLimits(), { minSeconds: 4, maxSeconds: 15, maxShots: 96 });
  const h3 = directorRecipeDurationLimits({ recipeId: 'minimax-h3' });
  assert.equal(h3.fps, 24); assert.equal(h3.minFrames, 124); assert.equal(h3.maxFrames, 362);
  assert.equal(h3.minSeconds, 4); assert.equal(h3.nativeMinSeconds, undefined); assert.equal(h3.maxSeconds, 15);
  assert.equal(h3.nativeLimitsKnown, false); assert.equal(h3.limitsSource, 'training-policy');
  const offlineLtx = directorRecipeDurationLimits({ recipeId: 'ltx23', fps: 30 });
  assert.equal(offlineLtx.nativeLimitsKnown, false); assert.equal(offlineLtx.limitsSource, 'authoring-policy');
  assert.equal(offlineLtx.maxSeconds, 15); assert.equal(offlineLtx.maxFrames, undefined);
  const catalog = { recipes: copy(profiles) };
  const ltx = directorRecipeDurationLimits({ recipeId: 'ltx23', fps: 30, catalog });
  assert.equal(ltx.minSeconds, 4); assert.equal(ltx.maxSeconds, 8.03);
  assert.equal(ltx.nativeLimitsKnown, true); assert.equal(ltx.limitsSource, 'native-node');
  assert.equal(directorRecipeDurationLimits({ recipeId: 'ltx23', fps: 24, catalog }).maxSeconds, 10.04);
  assert.equal(directorRecipeDurationLimits({ recipeId: 'minimax-h3', catalog }).nativeMinSeconds, 124 / 24);
  assert.equal(directorRecipeDurationLimits({ recipeId: 'wan22-i2v', fps: 16 }).maxSeconds, 15);
  assert.throws(() => directorRecipeDurationLimits({ recipeId: 'minimax-h3', fps: 30 }), error => error.statusCode === 400);
  assert.throws(() => directorRecipeDurationLimits({ recipeId: 'unknown' }), error => error.statusCode === 400);
  const f = fixture({ offline: true });
  assert.deepEqual(f.execution.durationLimits(project({ environmentId: '' })), directorRecipeDurationLimits({ recipeId: 'ltx23', fps: 24 }));
});

test('missing native bounds stay unknown while invalid observed frame grids are rejected', () => {
  const missing = directorRecipeDurationLimits({ recipeId: 'ltx23', catalog: { recipes: [{ id: 'ltx23', limits: { frames: null } }] } });
  assert.equal(missing.nativeLimitsKnown, false); assert.equal(missing.maxFrames, undefined);
  for (const frames of [{ min: 9, max: 241, step: 0 }, { min: 9, max: 241, step: 8, offset: .5 }, { min: 4, max: 5, step: 8, offset: 1 }]) {
    assert.throws(() => directorRecipeDurationLimits({ recipeId: 'ltx23', catalog: { recipes: [{ id: 'ltx23', limits: { frames } }] } }), error => error.statusCode === 400);
  }
});

test('service-only random and memory preferences never reach Video prepare and map to existing project controls', async () => {
  const f = fixture(), p = project();
  p.videoSettings.random = true; p.videoSettings.autoRelease = false;
  await f.ensure(p);
  assert.equal(f.calls.creates[0].body.autoReleaseMemory, false);
  assert.ok(p.execution.videoProject.scenes.every(scene => scene.random === true));
  assert.ok(f.calls.preparations.every(item => !Object.hasOwn(item.body.settings, 'random') && !Object.hasOwn(item.body.settings, 'autoRelease')));
  assert.ok(f.calls.preparations.every(item => item.body.settings.seed === 7));
  await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  p.videoSettings.random = false; p.videoSettings.autoRelease = true;
  await f.ensure(p);
  assert.equal(p.execution.videoProject.autoReleaseMemory, true);
  assert.ok(p.execution.videoProject.scenes.every(scene => scene.random === false));
  assert.ok(p.execution.shots.every(shot => shot.stale));
});

test('image-only profiles require cut anchors, reuse them only for preflight, and preserve continuation dependencies', async () => {
  const f = fixture(), p = project({ recipeId: 'wan22', videoSettings: copy(profiles[2].defaults) });
  await assert.rejects(f.ensure(p), { code: 'director_video_mode_unavailable' });
  p.plan.shots[0].sourceId = 'first-image'; p.plan.shots[2].sourceId = 'new-location';
  const record = await f.ensure(p);
  assert.equal(f.calls.preparations[1].body.settings.sourceId, 'first-image');
  assert.equal(record.videoProject.scenes[1].settings.sourceId, undefined);
  await f.generate(p, { shotIds: ['approach'] });
  assert.deepEqual(f.calls.generations[0].body.sceneIds, ['arrival', 'approach']);
});

test('all sources and settings are admitted before generation and no execution can begin before ensure is persisted', async () => {
  const f = fixture({ invalidSource: 'missing-ending' }), p = project({ recipeId: 'minimax-h3', videoSettings: copy(profiles[1].defaults) });
  await assert.rejects(f.execution.generate(p), { code: 'director_execution_missing' });
  p.plan.shots[2].sourceId = 'valid-source'; p.plan.shots[2].lastSourceId = 'missing-ending';
  await assert.rejects(f.ensure(p), { statusCode: 404 });
  assert.equal(f.calls.creates.length, 0);
  assert.equal(f.calls.generations.length, 0);
  const invalid = fixture({ invalidModel: 'chosen.safetensors' });
  await assert.rejects(invalid.ensure(project()), { statusCode: 400 });
  assert.equal(invalid.calls.generations.length, 0);
});

test('generation executes in plan order, snapshots assemble successful recorded video once, and completed clips are not regenerated', async () => {
  const f = fixture(), p = project();
  await f.ensure(p);
  assert.equal((await f.generate(p)).status, 'running');
  assert.deepEqual(f.calls.generations[0].body.sceneIds, ['arrival', 'approach', 'train']);
  await f.generate(p);
  assert.equal(f.calls.generations.length, 1);
  assert.equal(p.execution.videoProject.timeline.length, 0);
  f.finish(p.execution.videoProjectId);
  const result = await f.snapshot(p);
  assert.equal(result.status, 'complete');
  assert.equal(result.shots[0].url, '/api/video/jobs/job-1/files/0');
  assert.deepEqual(result.videoProject.timeline.map(item => item.source.promptId), ['job-1', 'job-2', 'job-3']);
  assert.deepEqual(result.videoProject.scenes[1].candidates[0].continuation, { sceneId: 'arrival', candidateId: 'job-1', trimEnd: 3 });
  const saves = f.calls.saves.length, revision = result.videoProjectRevision;
  const repeated = await f.snapshot(p);
  assert.equal(f.calls.saves.length, saves);
  assert.equal(p.execution.videoProjectRevision, revision);
  assert.deepEqual(repeated, result);
  await f.generate(p);
  assert.equal(f.calls.generations.length, 1);
});

test('deleting a completed final cut reconciles its export timeline without preparing or regenerating valid takes', async () => {
  const f = fixture(), p = project(); p.plan.shots.forEach(shot => { shot.connection = 'cut'; });
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const originalScenes = copy(p.execution.videoProject.scenes), originalTakes = copy(p.execution.takePlans);
  const preparations = f.calls.preparations.length, generations = f.calls.generations.length;
  p.plan.shots.pop();
  p.execution = await f.execution.export(p);
  assert.equal(p.execution.planChanged, false); assert.equal(p.execution.timelinePending, false);
  assert.deepEqual(p.execution.shots.map(shot => [shot.id,shot.promptId,shot.stale]), [['arrival','job-1',false],['approach','job-2',false]]);
  assert.deepEqual(p.execution.videoProject.timeline.map(clip => clip.source.promptId), ['job-1','job-2']);
  assert.deepEqual(p.execution.videoProject.scenes, originalScenes);
  assert.deepEqual(p.execution.takePlans, originalTakes);
  assert.equal(f.calls.preparations.length, preparations); assert.equal(f.calls.generations.length, generations);
  assert.equal(f.calls.exports.length, 1); assert.equal(f.calls.exports[0].body.target, 'sequence');
});

test('reordering completed independent cuts reconciles GET and export order while preserving every admitted take', async () => {
  const f = fixture(), p = project(); p.plan.shots.forEach(shot => { shot.connection = 'cut'; });
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const originalScenes = copy(p.execution.videoProject.scenes), originalTakes = copy(p.execution.takePlans);
  const preparations = f.calls.preparations.length, generations = f.calls.generations.length;
  p.plan.shots = [p.plan.shots[2],p.plan.shots[0],p.plan.shots[1]];
  let result = await f.snapshot(p);
  assert.equal(result.status, 'complete'); assert.equal(result.planChanged, false); assert.equal(result.timelinePending, false);
  assert.deepEqual(result.shots.map(shot => [shot.id,shot.promptId,shot.stale]), [['train','job-3',false],['arrival','job-1',false],['approach','job-2',false]]);
  assert.deepEqual(result.videoProject.timeline.map(clip => clip.source.promptId), ['job-3','job-1','job-2']);
  assert.deepEqual(result.videoProject.scenes, originalScenes); assert.deepEqual(result.takePlans, originalTakes);
  const saves = f.calls.saves.length; await f.snapshot(p); assert.equal(f.calls.saves.length, saves);
  result = await f.execution.export(p);
  assert.equal(result.planChanged, false); assert.equal(f.calls.exports.length, 1);
  assert.equal(f.calls.preparations.length, preparations); assert.equal(f.calls.generations.length, generations);
});

test('editing timeline order never admits changed generation sources, models, prompts or continuation dependencies', async t => {
  const edits = [
    ['source', p => { p.references[0].sourceId = 'a-different-source'; }],
    ['model', p => { p.videoSettings.models.primary = 'a-different-model.safetensors'; }],
    ['prompt', p => { p.plan.shots[0].prompt += ' The person starts running.'; }],
    ['new shot', p => { p.plan.shots.push({ ...copy(p.plan.shots[0]), id: 'new-shot' }); }],
  ];
  for (const [name, edit] of edits) await t.test(name, async () => {
    const f = fixture({ recipes: [referenceProfile()] }), p = referenceProject();
    await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
    p.plan.shots = [p.plan.shots[2],p.plan.shots[0],p.plan.shots[1]]; edit(p);
    const preparations = f.calls.preparations.length, generations = f.calls.generations.length;
    const result = await f.snapshot(p);
    assert.equal(result.planChanged, true);
    assert.ok(result.shots.some(shot => shot.stale || shot.status === 'pending'));
    await assert.rejects(f.execution.export(p), { code: 'director_export_incomplete' });
    assert.equal(f.calls.exports.length, 0); assert.equal(f.calls.preparations.length, preparations); assert.equal(f.calls.generations.length, generations);
  });
  await t.test('native continuation', async () => {
    const f = fixture(), p = project();
    await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
    p.plan.shots = [p.plan.shots[0],p.plan.shots[2],p.plan.shots[1]];
    const result = await f.snapshot(p);
    assert.equal(result.planChanged, true); assert.equal(result.shots.find(shot => shot.id === 'approach').stale, true);
    assert.ok(result.shots.filter(shot => shot.id !== 'approach').every(shot => !shot.stale));
    await assert.rejects(f.execution.export(p), { code: 'director_export_incomplete' });
    assert.equal(f.calls.generations.length, 1); assert.equal(f.calls.exports.length, 0);
  });
});

test('changed upstream prompts mark continuing descendants stale and regenerate only affected clips', async () => {
  const f = fixture(), p = project();
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const originalTrain = copy(p.execution.videoProject.scenes[2].candidates);
  p.plan.shots[0].prompt = 'A person runs into the station.';
  const beforeEnsure = await f.snapshot(p);
  assert.equal(beforeEnsure.planChanged, true);
  assert.deepEqual(beforeEnsure.shots.map(shot => shot.stale), [true, true, false]);
  await f.ensure(p);
  assert.deepEqual(p.execution.shots[1].affectedBy, ['arrival']);
  assert.equal(p.execution.videoProject.scenes[0].candidates.length, 1);
  await f.generate(p);
  assert.deepEqual(f.calls.generations[1].body.sceneIds, ['arrival', 'approach']);
  f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.equal(p.execution.status, 'complete');
  assert.deepEqual(p.execution.videoProject.scenes[2].candidates, originalTrain);
  assert.deepEqual(p.execution.videoProject.timeline.map(item => item.source.promptId), ['job-4', 'job-5', 'job-3']);
});

test('explicit upstream regeneration marks completed continuations stale while preserving the previous successful clip', async () => {
  const f = fixture(), p = project();
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  await f.generate(p, { shotIds: ['arrival'] });
  assert.deepEqual(f.calls.generations[1].body.sceneIds, ['arrival']);
  assert.equal(p.execution.shots[1].stale, true);
  assert.deepEqual(p.execution.shots[1].affectedBy, ['arrival']);
  f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.equal(p.execution.shots[0].status, 'complete');
  assert.equal(p.execution.shots[1].status, 'stale');
  assert.equal(p.execution.videoProject.timeline[1].source.promptId, 'job-2');
  await f.generate(p);
  assert.deepEqual(f.calls.generations[2].body.sceneIds, ['approach']);
  f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.equal(p.execution.status, 'complete');
});

test('failed sequences retain successes and retry pending or failed clips without duplicating completed work', async () => {
  const f = fixture(), p = project();
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId, { failAt: 'approach' });
  const result = await f.snapshot(p);
  assert.equal(result.status, 'failed');
  assert.deepEqual(result.shots.map(shot => shot.status), ['complete', 'failed', 'pending']);
  assert.equal(result.videoProject.timeline.length, 1);
  await assert.rejects(f.execution.export(p), { code: 'director_export_incomplete' });
  await f.generate(p);
  assert.deepEqual(f.calls.generations[1].body.sceneIds, ['approach', 'train']);
  f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.equal(p.execution.status, 'complete');
});

test('completed jobs without recorded video remain incomplete and cannot be exported', async () => {
  const f = fixture(), p = project();
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId);
  const backing = f.records.get(p.execution.videoProjectId);
  backing.scenes[2].candidates[0].files = [];
  backing.run.status = 'failed'; backing.run.error = 'The scene has no recorded video.';
  await f.snapshot(p);
  assert.equal(p.execution.status, 'failed');
  assert.equal(p.execution.shots[2].status, 'awaiting-output');
  assert.equal(p.execution.videoProject.timeline.length, 2);
  await assert.rejects(f.execution.export(p), { code: 'director_export_incomplete' });
});

test('stop and export stay scoped to the Director-owned video project and require a current complete plan', async () => {
  const f = fixture(), p = project();
  assert.equal(await f.execution.snapshot(p), null);
  await f.ensure(p); await f.generate(p);
  p.execution = await f.execution.stop(p);
  assert.equal(p.execution.status, 'canceled');
  assert.deepEqual(f.calls.stops, [{ env: 'env', id: p.execution.videoProjectId }]);
  await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const foreign = { ...p, id: 'another-director' };
  await assert.rejects(f.execution.stop(foreign), { code: 'director_execution_owner' });
  await assert.rejects(f.execution.export(foreign), { code: 'director_execution_owner' });
  await assert.rejects(f.execution.export({ ...p, environmentId: 'other' }), { code: 'director_environment_changed' });
  p.execution = await f.execution.export(p, { format: 'mp4' });
  assert.equal(p.execution.status, 'exporting');
  assert.deepEqual(f.calls.exports[0], { env: 'env', id: p.execution.videoProjectId, body: { revision: p.execution.videoProjectRevision - 1, target: 'sequence', format: 'mp4', saveFilm: true } });
  const saves = f.calls.saves.length;
  await f.snapshot(p);
  assert.equal(f.calls.saves.length, saves);
});

test('take duration is measured from media and generation time excludes its queued period', async () => {
  const probes = [], f = fixture({ probeTake: async (env, source) => { probes.push({ env, source }); return { duration: 3.75 }; } }), p = project();
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId);
  const candidate = f.records.get(p.execution.videoProjectId).scenes[0].candidates[0];
  candidate.createdAt = '2026-10-07T00:00:00Z'; candidate.startedAt = '2026-10-07T00:01:00Z'; candidate.finishedAt = '2026-10-07T00:01:08Z';
  await f.snapshot(p);
  assert.equal(p.execution.shots[0].takes[0].elapsedMs, 8000);
  assert.equal(p.execution.shots[1].takes[0].elapsedMs, null);
  assert.equal(p.execution.shots[0].takes[0].actualDuration, undefined);
  await new Promise(resolve => setImmediate(resolve));
  await f.snapshot(p);
  assert.equal(p.execution.shots[0].takes[0].actualDuration, 3.75);
  assert.equal(p.execution.shots[0].actualDuration, 3.75);
  assert.equal(probes.length, 3);
  await f.snapshot(p); assert.equal(probes.length, 3);
});

test('blocked duration inspection leaves snapshots and film assembly responsive without duplicate probes', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  t.after(() => release());
  const probes = [], f = fixture({ probeTake: async (env, source) => {
    probes.push({ env, source }); await gate; return { duration: 3.75 };
  } }), p = project();
  async function responsive(operation) {
    let timer;
    try {
      return await Promise.race([operation, new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(Error('A project response waited for media inspection.')), 1000);
      })]);
    } finally { clearTimeout(timer); }
  }
  const target = { executionEnvironmentId: 'current-engine' };
  await f.ensure(p, target); await f.generate(p, target); f.finish(p.execution.videoProjectId);
  const initial = await responsive(f.snapshot(p));
  assert.equal(initial.status, 'complete');
  assert.equal(initial.shots[0].takes[0].actualDuration, undefined);
  await responsive(Promise.all([f.execution.snapshot(p), f.execution.snapshot(p)]));
  assert.equal(probes.length, 1);
  p.execution = await responsive(f.execution.export(p));
  assert.equal(p.execution.status, 'exporting');
  assert.equal(f.calls.exports.length, 1);
  assert.equal(f.calls.generations.length, 1);
  assert.equal(probes.length, 1);
  release(); await new Promise(resolve => setImmediate(resolve));
  await f.snapshot(p);
  assert.deepEqual(p.execution.shots.map(shot => shot.takes[0].actualDuration), [3.75, 3.75, 3.75]);
  assert.equal(initial.shots[0].takes[0].actualDuration, undefined);
  assert.equal(probes.length, 3);
  assert.ok(probes.every(probe => probe.env === 'current-engine' && probe.source.kind === 'job' && probe.source.fileIndex === 0));
});

test('failed and invalid duration inspections stay optional and retry after a backoff', async t => {
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const attempts = new Map(), f = fixture({ probeTake: (env, source) => {
    const count = (attempts.get(source.promptId) || 0) + 1; attempts.set(source.promptId, count);
    if (count > 1) return Promise.resolve({ duration: 3.75 });
    if (source.promptId === 'job-1') throw Error('Synchronous inspection failure.');
    if (source.promptId === 'job-2') return Promise.reject(Error('The inspection queue is unavailable.'));
    return { duration: 0 };
  } }), p = project();
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId);
  await f.snapshot(p); await new Promise(resolve => setImmediate(resolve));
  await f.snapshot(p); await f.snapshot(p);
  assert.equal(p.execution.status, 'complete');
  assert.equal(p.execution.pollError, null);
  assert.ok(p.execution.shots.every(shot => shot.takes[0].actualDuration === undefined));
  assert.deepEqual([...attempts.values()], [1, 1, 1]);
  now += 30000;
  await f.snapshot(p); await new Promise(resolve => setImmediate(resolve));
  await f.snapshot(p);
  assert.deepEqual([...attempts.values()], [2, 2, 2]);
  assert.deepEqual(p.execution.shots.map(shot => shot.takes[0].actualDuration), [3.75, 3.75, 3.75]);
  assert.equal(f.calls.generations.length, 1);
});

test('a late duration result cannot replace the measurement for a changed take file', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  t.after(() => release());
  let arrivalProbes = 0;
  const f = fixture({ probeTake: async (env, source) => {
    if (source.promptId !== 'job-1') return { duration: 4.25 };
    if (++arrivalProbes === 1) { await gate; return { duration: 3.75 }; }
    return { duration: 6.5 };
  } }), p = project();
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId);
  await f.snapshot(p);
  const file = f.records.get(p.execution.videoProjectId).scenes[0].candidates[0].files[0];
  file.filename = 'replaced.mp4'; file.url = '/api/video/jobs/job-1/files/0?revision=2';
  await f.snapshot(p);
  release(); await new Promise(resolve => setImmediate(resolve));
  await f.snapshot(p);
  assert.equal(arrivalProbes, 2);
  assert.equal(p.execution.shots[0].takes[0].actualDuration, 6.5);
  assert.equal(p.execution.shots[0].actualDuration, 6.5);
});

test('structured state and exact dialogue are compiled into actual native generation prompts', () => {
  const shot = { prompt: 'Mara finds a ticket.', startState: 'Mara stands at a bench.', action: 'She picks up the ticket.', endState: 'She holds it toward the camera.',
    dialogue: [{ characterId: 'mara', text: '이건 누구의 표지?', delivery: 'Whisper softly.' }], sound: { ambience: 'Distant trains.', effects: ['Paper rustles.'], music: 'A quiet piano.' } };
  const story = { characters: [{ id: 'mara', name: 'Mara' }] };
  const prompt = directorShotPrompt(shot, story, true);
  assert.match(prompt, /She picks up the ticket/); assert.match(prompt, /이건 누구의 표지/); assert.match(prompt, /Paper rustles/);
  const silent = directorShotPrompt(shot, story, false);
  assert.match(silent, /She holds it toward the camera/); assert.doesNotMatch(silent, /이건 누구의 표지|Distant trains/);
});

test('assembled films use the selected folder, synchronize the actual soundtrack and clear a removed soundtrack', async () => {
  const f = fixture(), p = project(); await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  p.music = { audioTrack: { source: { kind: 'upload', uploadId: 'score' }, trimStart: 0, trimEnd: 8, volumeDb: -18, originalVolumeDb: 0 } };
  p.execution = await f.execution.export(p, { saveFolder: 'C:\\Films' });
  assert.deepEqual(f.records.get(p.execution.videoProjectId).audioTrack, p.music.audioTrack);
  assert.equal(f.calls.exports.at(-1).body.saveFolder, 'C:\\Films');
  f.records.get(p.execution.videoProjectId).exports[0].status = 'complete';
  p.music.audioTrack.volumeDb = -12; await f.execution.export(p);
  assert.equal(f.records.get(p.execution.videoProjectId).audioTrack.volumeDb, -12);
  f.records.get(p.execution.videoProjectId).exports.forEach(item => { item.status = 'complete'; });
  p.music = null; await f.execution.export(p);
  assert.equal(f.records.get(p.execution.videoProjectId).audioTrack, null);
});

test('execution receipts survive a service restart and changed global settings invalidate completed clips', async () => {
  const f = fixture(), p = project();
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const restarted = createDirectorExecution({
    videoProjects: { get: async (env, id) => { assert.equal(env, 'env'); return copy(f.records.get(id)); }, save: async () => { throw Error('Unexpected save'); } },
    getEnvironment: async id => ({ id }), videoCatalog: async () => ({ recipes: copy(profiles) }), prepare: async () => ({}),
  });
  p.execution = await restarted.snapshot(p);
  assert.equal(p.execution.status, 'complete');
  p.videoSettings.cfg = 4;
  p.execution = await restarted.snapshot(p);
  assert.deepEqual(p.execution.shots.map(shot => shot.stale), [true, true, true]);
  await assert.rejects(restarted.generate(p), { code: 'director_execution_plan_changed' });
});

test('unchanged recorded take inputs remain current when fingerprint encoding changes, without inventing an admission snapshot', async () => {
  const f = fixture(), p = project();
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  delete p.execution.runShotPlans; delete p.execution.runCompilerVersions; delete p.execution.shotPlans;
  for (const shot of p.execution.shots) {
    const old = 'previous-encoding-' + shot.id;
    p.execution.shotFingerprints[shot.id] = old;
    p.execution.runPlans['run-1'][shot.id] = old;
    p.execution.resultFingerprints[shot.id].fingerprint = old;
    delete p.execution.takePlans[shot.promptId];
  }
  const restarted = createDirectorExecution({ videoProjects: { get: async (env, id) => copy(f.records.get(id)), save: async () => { throw Error('No media changes expected'); } },
    videoCatalog: async () => { throw Error('No live catalog expected'); }, getEnvironment: async () => { throw Error('No engine required'); }, prepare: async () => { throw Error('No generation required'); } });
  p.execution = await restarted.snapshot(p);
  assert.equal(p.execution.status, 'complete'); assert.equal(p.execution.planChanged, false);
  assert.ok(p.execution.shots.every(shot => !shot.stale && !shot.staleReason));
  for (const shot of p.execution.shots) {
    const admission = p.execution.takePlans[shot.promptId];
    assert.equal(admission.fingerprint, 'previous-encoding-' + shot.id);
    assert.equal(admission.compilerVersion, null); assert.equal(admission.comparisonSource, 'recorded-settings');
  }
  p.plan.shots[0].prompt += ' Rain begins.';
  p.execution = await restarted.snapshot(p);
  assert.equal(p.execution.shots[0].staleReason, 'plan-changed');
  assert.deepEqual(p.execution.shots.map(shot => shot.stale), [true, true, false]);
});

test('recipe changes and unverifiable compiler receipts have distinct stale reasons from edited inputs', async () => {
  const recipe = referenceProfile(), f = fixture({ recipes: [recipe] }), p = referenceProject();
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const original = copy(p.execution);
  p.execution.recipeDefinition.version = 'native-ref-v2';
  await f.snapshot(p);
  assert.ok(p.execution.shots.every(shot => shot.staleReason === 'recipe-updated'));
  p.execution = copy(original);
  delete p.execution.shotPlans; delete p.execution.runShotPlans; delete p.execution.runCompilerVersions;
  for (const shot of p.execution.shots) {
    p.execution.runPlans['run-1'][shot.id] = 'unverifiable-encoding-' + shot.id;
    p.execution.shotFingerprints[shot.id] = 'another-admitted-plan-' + shot.id;
    delete p.execution.takePlans[shot.promptId];
  }
  const restarted = createDirectorExecution({ videoProjects: { get: async (env, id) => copy(f.records.get(id)) },
    videoCatalog: async () => ({ recipes: [copy(recipe)] }), getEnvironment: async id => ({ id }), prepare: async () => { throw Error('No generation expected'); } });
  p.execution = await restarted.snapshot(p);
  assert.ok(p.execution.shots.every(shot => shot.staleReason === 'compiler-updated'));
  assert.ok(Object.values(p.execution.takePlans).every(take => !take.generationPlan));
});

test('saving the same effective model defaults keeps completed clips valid without repeated catalog reads', async () => {
  const f = fixture(), p = project({ videoSettings: {} });
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const urls = p.execution.shots.map(shot => shot.url), admitted = copy(p.execution);
  p.videoSettings = copy(profiles[0].defaults);
  const catalogs = f.calls.catalogs.length;
  await f.snapshot(p);
  assert.equal(p.execution.status, 'complete'); assert.equal(p.execution.planChanged, false);
  assert.deepEqual(p.execution.shots.map(shot => shot.stale), [false, false, false]);
  assert.deepEqual(p.execution.shots.map(shot => shot.url), urls);
  assert.equal(f.calls.catalogs.length, catalogs);
  assert.deepEqual(p.execution.shotFingerprints, admitted.shotFingerprints);
  assert.equal(Object.hasOwn(p.execution, 'authoringFingerprint'), false);
  assert.equal(Object.hasOwn(p.execution, 'shotAuthoringFingerprints'), false);
  // A fresh execution service reuses durable recipe metadata even if ComfyUI is
  // stopped. Saving explicit defaults does not require fresh inference/readiness.
  const offline = createDirectorExecution({ videoProjects: { async get(env, id) { return copy(f.records.get(id)); } },
    videoCatalog: async () => { throw Error('ComfyUI is stopped'); }, getEnvironment: async () => { throw Error('ComfyUI is stopped'); }, prepare: async () => { throw Error('No GPU work expected'); } });
  p.execution = await offline.snapshot(p);
  assert.equal(p.execution.status, 'complete'); assert.equal(p.execution.planComparisonAvailable, true);
  assert.deepEqual(p.execution.shots.map(shot => shot.url), urls);
});

test('actual effective setting changes invalidate results, including removal of a custom override', async () => {
  const f = fixture(), p = project();
  p.videoSettings.cfg = 4; p.videoSettings.models.primary = 'custom-model.safetensors';
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const original = copy(p.videoSettings);
  const changes = [
    settings => { settings.width = 1024; }, settings => { settings.fps = 30; }, settings => { settings.steps = 8; },
    settings => { delete settings.cfg; }, settings => { delete settings.models.primary; }, settings => { settings.seed = 11; },
    settings => { settings.negativePrompt = 'Avoid rain.'; }, settings => { settings.random = true; },
  ];
  for (const change of changes) {
    p.videoSettings = copy(original); change(p.videoSettings); await f.snapshot(p);
    assert.equal(p.execution.planChanged, true);
    assert.deepEqual(p.execution.shots.map(shot => shot.stale), [true, true, true]);
    p.videoSettings = copy(original); await f.snapshot(p);
    assert.equal(p.execution.status, 'complete'); assert.equal(p.execution.planChanged, false);
  }
});

test('effective clip changes invalidate continuation descendants while labels and edits within the same endpoint frame retain takes', async () => {
  const f = fixture(), p = project();
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const original = copy(p.plan);
  p.plan.shots[0].title = 'A more helpful label'; p.plan.shots[0].description = 'A note for review.';
  p.plan.shots[0].duration += .001;
  await f.snapshot(p);
  assert.equal(p.execution.status, 'complete'); assert.equal(p.execution.planChanged, true);
  assert.ok(p.execution.shots.every(shot => !shot.stale)); // Only a timeline edit is pending.
  for (const change of [shot => { shot.prompt += ' It begins to rain.'; }, shot => { shot.duration = 4; }, shot => { shot.sourceId = 'another-image'; }]) {
    p.plan = copy(original); change(p.plan.shots[0]); await f.snapshot(p);
    assert.deepEqual(p.execution.shots.map(shot => shot.stale), [true, true, false]);
    assert.deepEqual(p.execution.shots[1].affectedBy, [p.plan.shots[0].id]);
  }
  p.plan = copy(original); p.plan.shots[1].connection = 'cut'; await f.snapshot(p);
  assert.deepEqual(p.execution.shots.map(shot => shot.stale), [false, true, false]);
});

test('same-frame Ref2VA duration edits update scene and timeline trims without regenerating an admitted take', async () => {
  const f = fixture({ recipes: [referenceProfile()] }), p = referenceProject();
  p.plan.shots.forEach(shot => { shot.duration = 5; });
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const fingerprints = copy(p.execution.shotFingerprints), promptIds = p.execution.shots.map(shot => shot.promptId);
  p.plan.shots[0].duration = 4.5;
  await f.snapshot(p);
  assert.equal(p.execution.planChanged, true); assert.ok(p.execution.shots.every(shot => !shot.stale));
  await assert.rejects(f.execution.export(p), { code: 'director_export_incomplete' });
  await f.ensure(p);
  assert.equal(p.execution.status, 'complete'); assert.equal(p.execution.planChanged, false);
  assert.deepEqual(p.execution.shotFingerprints, fingerprints); assert.deepEqual(p.execution.shots.map(shot => shot.promptId), promptIds);
  assert.equal(p.execution.videoProject.scenes[0].trimEnd, 4.5);
  assert.deepEqual(p.execution.videoProject.timeline.map(clip => clip.trimEnd), [4.5, 5, 5]);
  await f.generate(p); assert.equal(f.calls.generations.length, 1);
  await f.execution.export(p); assert.equal(f.calls.exports.length, 1);
});

test('a changed visible endpoint invalidates only continuing descendants and preserves the same native-frame source take', async () => {
  const f = fixture(), p = project({ recipeId: 'minimax-h3', videoSettings: copy(profiles[1].defaults) });
  p.plan.shots.forEach(shot => { shot.duration = 5; }); p.plan.shots[2].connection = 'continue';
  p.plan.shots.push({ ...copy(p.plan.shots[0]), id: 'independent', title: 'Independent cut' });
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const fingerprints = copy(p.execution.shotFingerprints), independent = copy(p.execution.videoProject.scenes[3].candidates);
  p.plan.shots[0].duration = 4.5;
  await f.snapshot(p);
  assert.deepEqual(p.execution.shots.map(shot => shot.stale), [false, true, true, false]);
  assert.equal(p.execution.shots[1].staleReason, 'continuation-changed');
  await f.ensure(p);
  assert.deepEqual(p.execution.shotFingerprints, fingerprints);
  assert.equal(p.execution.videoProject.scenes[0].trimEnd, 4.5);
  assert.deepEqual(p.execution.shots[1].affectedBy, ['arrival']);
  await f.generate(p);
  assert.deepEqual(f.calls.generations[1].body.sceneIds, ['approach', 'train']);
  f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.equal(p.execution.status, 'complete'); assert.equal(p.execution.shots[0].promptId, 'job-1');
  assert.equal(p.execution.videoProject.scenes[1].candidates.at(-1).continuation.trimEnd, 4.5);
  assert.deepEqual(p.execution.videoProject.scenes[3].candidates, independent);
});

test('preparing unchanged recorded native-length takes preserves their original edit and explicit regeneration admits the new visible trim', async () => {
  const f = fixture(), p = project({ recipeId: 'minimax-h3', videoSettings: copy(profiles[1].defaults) });
  p.plan.shots.forEach(shot => { shot.duration = 5; });
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const video = f.records.get(p.execution.videoProjectId);
  video.scenes.forEach(scene => { scene.trimEnd = null; scene.candidates.forEach(take => { if (take.continuation) take.continuation.trimEnd = null; }); });
  video.timeline.forEach(clip => { clip.trimEnd = null; });
  Object.values(p.execution.shotDurations).forEach(duration => { delete duration.visibleDuration; delete duration.padded; });
  await f.ensure(p);
  assert.equal(p.execution.status, 'complete'); assert.equal(p.execution.planChanged, false);
  assert.ok(p.execution.videoProject.scenes.every(scene => scene.trimEnd === null));
  await f.snapshot(p); assert.equal(p.execution.status, 'complete'); assert.equal(p.execution.planChanged, false);
  await f.generate(p, { shotIds: ['arrival'] });
  assert.equal(p.execution.videoProject.scenes[0].trimEnd, 5);
  f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.equal(p.execution.shots[0].status, 'complete'); assert.equal(p.execution.videoProject.timeline[0].trimEnd, 5);
  assert.equal(p.execution.shots[1].status, 'stale');
});

test('profile metadata is bounded to one initial lookup and recorded videos remain viewable if it is unavailable', async () => {
  const f = fixture(), p = project({ videoSettings: {} });
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  delete p.execution.recipeDefinition;
  p.videoSettings = copy(profiles[0].defaults);
  let catalogs = 0, online = true;
  const restored = createDirectorExecution({ videoProjects: { async get(env, id) { return copy(f.records.get(id)); } },
    videoCatalog: async () => { catalogs++; if (!online) throw Error('ComfyUI is stopped'); return { recipes: copy(profiles) }; },
    getEnvironment: async () => { throw Error('Read must not adopt another environment'); }, prepare: async () => { throw Error('No generation expected'); } });
  p.execution = await restored.snapshot(p);
  assert.equal(p.execution.status, 'complete'); assert.equal(catalogs, 1);
  online = false;
  p.execution = await restored.snapshot(p);
  assert.equal(p.execution.status, 'complete'); assert.equal(catalogs, 1);
  const urls = p.execution.shots.map(shot => shot.url);
  delete p.execution.recipeDefinition;
  let failedCatalogs = 0;
  const offline = createDirectorExecution({ videoProjects: { async get(env, id) { return copy(f.records.get(id)); } },
    videoCatalog: async () => { failedCatalogs++; throw Error('ComfyUI is stopped'); }, getEnvironment: async () => ({}), prepare: async () => ({}) });
  p.execution = await offline.snapshot(p);
  assert.equal(p.execution.status, 'complete'); assert.equal(p.execution.planComparisonAvailable, false);
  assert.deepEqual(p.execution.shots.map(shot => shot.url), urls);
  p.execution = await offline.snapshot(p);
  assert.equal(failedCatalogs, 1);
  assert.deepEqual(p.execution.shots.map(shot => shot.url), urls);
});

test('Director integrates with durable video projects, real sequence workers, recorded continuation frames and sequence export', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-director-execution-'));
  const jobs = new Map(), submissions = [], frames = [], exports = [];
  let serial = 0;
  const getEnvironment = id => ({ id });
  const options = { directory, getEnvironment, pollMs: 5,
    generate: async (environmentId, { settings }) => {
      submissions.push(copy(settings));
      const promptId = 'actual-job-' + ++serial;
      const job = { promptId, environmentId, origin: 'composer-video', status: 'complete', outputsFinalized: true,
        settings: copy(settings), files: [{ filename: promptId + '.mp4', mimeType: 'video/mp4', url: '/api/comfy/file/' + promptId }] };
      jobs.set(promptId, copy(job)); return { job, settings: copy(settings) };
    },
    getJob: async (env, id) => { assert.equal(jobs.get(id).environmentId, env); return copy(jobs.get(id)); },
    cancelJob: async (env, id) => { jobs.get(id).status = 'canceled'; },
    sources: { source: async (env, body) => { assert.ok(['env', 'current-engine'].includes(env)); assert.match(body.dataUrl, /^data:image\/png/); return { id: 'recorded-continuation-image' }; } },
    media: {
      assemblyKey: async (_, body) => JSON.stringify(body.clips),
      saveFilm: async (_, id) => ({ id, url: '/api/comfy/export/' + id, saveStatus: 'saved', outputPath: join(directory, id + '.mp4') }),
      frame: async (env, body) => { frames.push({ env, body: copy(body) }); return { dataUrl: 'data:image/png;base64,YQ==' }; },
      probe: async (env, { source }) => ({ duration: jobs.get(source.promptId).settings.frames / jobs.get(source.promptId).settings.fps, width: 640, height: 384, fps: 24, filename: source.promptId + '.mp4', url: '/api/comfy/file/' + source.promptId }),
      export: async (env, body) => { exports.push({ env, body: { ...body, signal: undefined } }); return { id: body.exportId, url: '/api/comfy/export/' + body.exportId, duration: 9 }; },
    },
  };
  let videoProjects = await createComfyVideoProjects(options);
  t.after(async () => {
    await videoProjects.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    await rm(directory, { recursive: true, force: true });
  });
  const makeExecution = () => createDirectorExecution({ videoProjects, getEnvironment,
    videoCatalog: async () => ({ recipes: copy(profiles) }), prepare: async (env, body) => ({ settings: copy(body.settings) }) });
  let execution = makeExecution(), p = project();
  p.execution = await execution.ensure(p);
  p.execution = await execution.generate(p);
  async function settle() {
    for (let n = 0; n < 100; n++) {
      p.execution = await execution.snapshot(p);
      if (!['running', 'stopping', 'exporting'].includes(p.execution.status)) return;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    throw Error('Director production did not settle.');
  }
  await settle();
  assert.equal(p.execution.status, 'complete');
  assert.equal(submissions.length, 3);
  assert.equal(submissions[1].mode, 'image');
  assert.equal(submissions[1].sourceId, 'recorded-continuation-image');
  assert.equal(frames[0].body.promptId, 'actual-job-1');
  assert.equal(frames[0].body.time, 3 - 1 / 24);
  assert.deepEqual(p.execution.videoProject.timeline.map(item => item.trimEnd), [3, 4, 2]);
  assert.deepEqual(p.execution.videoProject.timeline.map(item => item.source.promptId), ['actual-job-1', 'actual-job-2', 'actual-job-3']);
  p.plan.shots[0].duration += .001;
  p.execution = await execution.ensure(p);
  assert.equal(p.execution.videoProject.scenes[1].staleContinuation, true); // Generic trim changed; its last visible frame did not.
  assert.equal(p.execution.status, 'complete'); assert.ok(p.execution.shots.every(shot => !shot.stale));
  assert.equal(p.execution.videoProject.timeline[0].trimEnd, 3.001);
  const revision = p.execution.videoProjectRevision;
  const completedSnapshot = copy(p.execution);
  p.execution = await execution.snapshot(p);
  assert.equal(p.execution.videoProjectRevision, revision);
  assert.deepEqual(p.execution, completedSnapshot);
  await videoProjects.close();
  videoProjects = await createComfyVideoProjects(options); execution = makeExecution();
  p.execution = await execution.snapshot(p);
  assert.equal(p.execution.status, 'complete');
  p.execution = await execution.generate(p);
  assert.equal(submissions.length, 3);
  p.plan.shots[0].prompt = 'The person rushes into the station.';
  const selectedEngine = { executionEnvironmentId: 'current-engine' };
  p.execution = await execution.ensure(p, selectedEngine);
  assert.deepEqual(p.execution.shots.map(shot => shot.status), ['stale', 'stale', 'complete']);
  p.execution = await execution.generate(p, selectedEngine); await settle();
  assert.equal(submissions.length, 5);
  assert.equal(frames[1].body.promptId, 'actual-job-4');
  assert.deepEqual(p.execution.videoProject.timeline.map(item => item.source.promptId), ['actual-job-4', 'actual-job-5', 'actual-job-3']);
  assert.equal(p.execution.environmentId, 'env'); assert.equal(p.execution.executionEnvironmentId, 'current-engine');
  assert.equal(p.execution.run.executionEnvironmentId, 'current-engine');
  assert.deepEqual(p.execution.videoProject.timeline.map(item => item.source.environmentId || 'env'), ['current-engine', 'current-engine', 'env']);
  p.execution = await execution.export(p); await settle();
  assert.equal(exports.length, 1);
  assert.equal(exports[0].body.clips.length, 3);
  assert.equal(p.execution.exports[0].status, 'complete');
  assert.match(p.execution.exports[0].url, /^\/api\/comfy\/export\//);
});

test('Ref2VA compiles only the selected ordered subset, stable prompt ordinals, complete settings and transferred sources', async () => {
  const f = fixture({ recipes: [...profiles, referenceProfile()] }), p = referenceProject();
  p.plan.shots[0].sourceId = 'stored-first-frame'; p.plan.shots[0].lastSourceId = 'stored-last-frame';
  p.videoSettings.referenceSourceIds = ['unrelated-old-source'];
  await f.ensure(p, { executionEnvironmentId: 'new-engine' });
  const scenes = p.execution.videoProject.scenes;
  assert.deepEqual(scenes[0].settings.referenceSourceIds, ['reference-mara', 'reference-station']);
  assert.equal(scenes[0].settings.prompt, '<Picture 1> walks into <Picture 2> and stops.');
  assert.equal(scenes[0].settings.mode, 'reference'); assert.equal(scenes[0].settings.refImageSize, 'match');
  assert.equal(scenes[0].settings.sourceId, undefined); assert.equal(scenes[0].settings.lastSourceId, undefined);
  assert.equal(p.plan.shots[0].sourceId, 'stored-first-frame');
  assert.deepEqual(f.calls.preparations[0].body.settings.referenceSourceIds, ['new-engine-reference-mara', 'new-engine-reference-station']);
  assert.equal(f.calls.sourceCopies.length, 2); assert.equal(p.execution.shots[0].settingsAvailable, true);
  assert.deepEqual(p.execution.shots[0].settings.referenceSourceIds, ['reference-mara', 'reference-station']);
  p.videoSettings.samplingProfileId = 'lightx2v-ref2va-4step'; await f.ensure(p);
  assert.equal(p.execution.videoProject.scenes[0].settings.steps, 4);
  p.recipeId = 'ltx23'; p.videoSettings = { ...copy(profiles[0].defaults), referenceSourceIds: ['reference-mara'], refImageSize: 'max', samplingProfileId: 'lightx2v-ref2va-4step' };
  p.plan.shots[0].lastSourceId = '';
  await f.ensure(p);
  assert.equal(p.execution.videoProject.scenes[0].settings.referenceSourceIds, undefined);
  assert.equal(p.execution.videoProject.scenes[0].settings.refImageSize, undefined);
  assert.equal(p.execution.videoProject.scenes[0].settings.samplingProfileId, undefined);
  assert.equal(p.execution.videoProject.scenes[0].settings.sourceId, 'stored-first-frame');
  assert.equal(p.execution.videoProject.scenes[0].settings.prompt, 'Mara walks into Station and stops.');
});

test('Ref2VA rejects missing, unknown or mismatched references before creating jobs', async () => {
  const f = fixture({ recipes: [referenceProfile()] });
  for (const [change, code] of [
    [p => { p.plan.shots[0].referenceIds = []; }, 'director_reference_required'],
    [p => { p.plan.shots[0].referenceIds = ['mara']; }, 'director_reference_not_selected'],
    [p => { p.plan.shots[0].referenceIds = ['unknown']; }, undefined],
  ]) {
    const p = referenceProject(); change(p);
    await assert.rejects(f.ensure(p), error => error.statusCode === 400 && (!code || error.code === code));
  }
  const incomplete = referenceProject(); incomplete.videoSettings.width = undefined;
  const incompleteProfile = referenceProfile(); delete incompleteProfile.defaults.width;
  await assert.rejects(fixture({ recipes: [incompleteProfile] }).ensure(incomplete), { code: 'director_settings_incomplete' });
  assert.equal(f.calls.creates.length, 0); assert.equal(f.calls.generations.length, 0);
});

test('Ref2VA retains logical continuity while generating independent reference cuts without ancestors or stale descendants', async () => {
  const f = fixture({ recipes: [referenceProfile()] }), p = referenceProject();
  p.plan.shots[1].connection = 'continue'; p.plan.shots[2].connection = 'continue';
  const authored = copy(p.plan);
  await f.ensure(p);
  assert.deepEqual(p.plan, authored);
  assert.ok(p.execution.videoProject.scenes.every(scene => scene.continuation === null && scene.settings.mode === 'reference'));
  await f.generate(p, { shotIds: ['approach'] });
  assert.deepEqual(f.calls.generations.at(-1).body.sceneIds, ['approach']);
  f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.equal(p.execution.shots[1].status, 'complete');
  assert.equal(p.execution.videoProject.scenes[1].candidates[0].continuation, null);
  await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  p.plan.shots[0].prompt += ' A slow lateral camera move.';
  await f.snapshot(p);
  assert.deepEqual(p.execution.shots.map(shot => shot.stale), [true, false, false]);
  await f.ensure(p); await f.generate(p, { shotIds: ['arrival'] });
  assert.deepEqual(p.execution.shots.map(shot => shot.stale), [true, false, false]);
  f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.deepEqual(p.execution.shots.map(shot => shot.status), ['complete', 'complete', 'complete']);
  assert.equal(p.plan.shots[1].connection, 'continue');
  assert.equal(p.plan.shots[2].connection, 'continue');
});

test('switching from frame continuation to reference cuts and back preserves every authored shot and admitted take', async () => {
  const f = fixture({ recipes: [...profiles, referenceProfile()] }), p = referenceProject();
  p.plan.shots[1].connection = 'continue';
  p.recipeId = 'minimax-h3'; p.videoSettings = copy(profiles[1].defaults);
  const authored = copy(p.plan);
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const originalJob = p.execution.shots[1].promptId;
  assert.equal(p.execution.videoProject.scenes[1].continuation.sceneId, 'arrival');
  p.recipeId = 'minimax-h3-ref2va'; p.videoSettings = copy(referenceProfile().defaults);
  await f.ensure(p);
  assert.deepEqual(p.plan, authored);
  assert.equal(p.execution.videoProject.scenes[1].continuation, null);
  assert.equal(p.execution.shots[1].takes[0].promptId, originalJob);
  await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.equal(p.execution.shots[1].takes.length, 2);
  p.recipeId = 'minimax-h3'; p.videoSettings = copy(profiles[1].defaults);
  await f.ensure(p);
  assert.deepEqual(p.plan, authored);
  assert.equal(p.execution.videoProject.scenes[1].continuation.sceneId, 'arrival');
  assert.equal(p.execution.shots[1].takes.length, 2);
});

test('managed stories compile only current canonical film materials and remap inspiration tokens without changing the authored plan', async () => {
  const f = fixture({ recipes: [referenceProfile()] }), p = managedReferenceProject();
  p.references.push({ id: 'inspiration-style', sourceId: 'unrelated-style-image', label: 'Source style', role: 'style', description: 'An unrelated rendering style.' });
  p.plan.shots[0].referenceIds.push('inspiration-style');
  p.plan.shots[0].prompt += ' <Reference inspiration-style> inspires the composition.';
  prepareFilmMaterials(p);
  // Stored draft source IDs and client-supplied material selections are not
  // evidence of current material ownership or readiness.
  p.plan.shots[0].sourceId = 'raw-inspiration-opening';
  p.plan.shots[0].generatedReferenceIds = ['invented-film-reference'];
  const authored = copy(p.plan), originalReferences = copy(p.references);
  await f.ensure(p, { executionEnvironmentId: 'new-engine' });
  const scenes = p.execution.videoProject.scenes;
  assert.deepEqual(scenes[0].settings.referenceSourceIds, ['film-character-character-mara', 'film-location-location-station', 'film-opening-arrival']);
  assert.match(scenes[0].settings.prompt, /^<Picture 1> walks into <Picture 2>/);
  assert.match(scenes[0].settings.prompt, /<Picture 3> inspires the composition/);
  assert.match(scenes[0].settings.prompt, /<Picture 3> guides the opening composition and visible starting state/);
  assert.match(scenes[0].settings.prompt, /<Picture 1> defines the canonical character Mara \(identity character-mara\)/);
  assert.doesNotMatch(scenes[0].settings.prompt, /defines the canonical character identity film_/);
  assert.match(scenes[0].settings.prompt, /Planned cast identities: 1 subject: Mara\. Bind every pictured actor to these planned identities/);
  assert.match(scenes[0].settings.prompt, /Repeated references and the opening guide depict those same subjects rather than separate cast members/);
  assert.ok(scenes.every(scene => scene.continuation === null));
  assert.ok(f.calls.sourceCopies.every(item => item.sourceId.startsWith('film-')));
  assert.deepEqual(f.calls.preparations[0].body.settings.referenceSourceIds, ['new-engine-film-character-character-mara', 'new-engine-film-location-location-station', 'new-engine-film-opening-arrival']);
  assert.deepEqual(p.plan, authored);
  assert.deepEqual(p.references, originalReferences);
});

test('canonical identity binding preserves explicitly authored reflected appearances without treating reference images as extra cast', async () => {
  const f = fixture({ recipes: [referenceProfile()] }), p = managedReferenceProject();
  const authoredPrompt = '<Reference mara> turns toward a glass window. Her reflection turns with her while the same red coat remains visible in the glass.';
  Object.assign(p.plan.shots[0], { prompt: authoredPrompt, action: 'Mara turns toward the window and sees her own reflection.',
    endState: 'Mara faces the glass, which reflects the same person and red coat.' });
  prepareFilmMaterials(p);
  const authored = copy(p.plan);
  await f.ensure(p);
  const submitted = p.execution.videoProject.scenes[0].settings.prompt;
  assert.ok(submitted.startsWith(authoredPrompt.replace('<Reference mara>', '<Picture 1>')));
  assert.match(submitted, /Planned cast identities: 1 subject: Mara/);
  assert.match(submitted, /Bind every pictured actor to these planned identities/);
  assert.match(submitted, /Her reflection turns with her while the same red coat remains visible in the glass/);
  assert.match(submitted, /Depict the appearances specified by this shot's current action, all using their canonical identities/);
  assert.doesNotMatch(submitted, /including reflections or repeated appearances/);
  assert.doesNotMatch(submitted, /Show each identity once|No additional cast|No.*reflected copies/);
  assert.deepEqual(p.plan, authored);
  assert.deepEqual(p.execution.videoProject.scenes[0].settings.referenceSourceIds,
    ['film-character-character-mara', 'film-location-location-station', 'film-opening-arrival']);
});

test('auto inspiration tokens resolve current canonical cast before location and opening without submitting raw reference pixels', async () => {
  const f = fixture({ recipes: [referenceProfile()] }), p = managedReferenceProject();
  p.references.forEach(reference => { reference.role = 'auto'; });
  p.references.push({ id: 'shared', sourceId: 'raw-person-in-station', label: 'Person and station', role: 'auto', description: '' },
    { id: 'unassigned', sourceId: 'raw-other-image', label: 'Other inspiration', role: 'auto', description: '' });
  p.story.characters[0].referenceIds.push('shared'); p.story.locations[0].referenceIds.push('shared');
  p.plan.shots[0].referenceIds = ['mara','station','shared','unassigned'];
  p.plan.shots[0].prompt = '<Reference mara> enters <Reference station>. <Reference shared> defines the recurring person. <Reference unassigned> inspires the opening.';
  p.plan.shots[1].characterIds = []; p.plan.shots[1].referenceIds = ['shared'];
  p.plan.shots[1].prompt = '<Reference shared> defines the empty station.';
  p.plan.shots[2].characterIds = []; p.plan.shots[2].locationId = ''; p.plan.shots[2].referenceIds = ['shared'];
  p.plan.shots[2].prompt = '<Reference shared> guides the opening composition.';
  prepareFilmMaterials(p);
  const authored = copy(p.plan), originals = copy(p.references), story = copy(p.story);
  await f.ensure(p, { executionEnvironmentId: 'new-engine' });
  const scenes = p.execution.videoProject.scenes;
  assert.match(scenes[0].settings.prompt, /^<Picture 1> enters <Picture 2>\. <Picture 1> defines the recurring person\. <Picture 3> inspires the opening/);
  assert.deepEqual(scenes[0].settings.referenceSourceIds, ['film-character-character-mara','film-location-location-station','film-opening-arrival']);
  assert.match(scenes[1].settings.prompt, /^<Picture 1> defines the empty station/);
  assert.deepEqual(scenes[1].settings.referenceSourceIds, ['film-location-location-station','film-opening-approach']);
  assert.match(scenes[2].settings.prompt, /^<Picture 1> guides the opening composition/);
  assert.deepEqual(scenes[2].settings.referenceSourceIds, ['film-opening-train']);
  const rawSources = new Set(p.references.map(reference => reference.sourceId));
  assert.ok(f.calls.sourceCopies.length > 0);
  assert.ok(f.calls.sourceCopies.every(item => item.sourceId.startsWith('film-') && !rawSources.has(item.sourceId)));
  assert.ok(f.calls.preparations.every(item => item.body.settings.referenceSourceIds.every(id => id.startsWith('new-engine-film-'))));
  assert.deepEqual(p.plan, authored); assert.deepEqual(p.references, originals); assert.deepEqual(p.story, story);
});

test('managed material readiness rejects raw inspiration, missing openings and stale style before native admission', async () => {
  for (const prepare of [
    () => {},
    p => { prepareFilmMaterials(p); p.materials.artifacts = p.materials.artifacts.filter(item => item.kind !== 'opening'); },
    p => { prepareFilmMaterials(p); p.style = 'A completely different film art direction.'; },
    p => { prepareFilmMaterials(p); p.plan.shots[0].startState = 'Mara waits outside the closed station.'; },
  ]) {
    const f = fixture({ recipes: [referenceProfile()] }), p = managedReferenceProject();
    p.plan.shots.forEach(shot => { shot.sourceId = 'raw-opening'; shot.generatedReferenceIds = ['mara', 'station']; });
    prepare(p);
    await assert.rejects(f.ensure(p), { code: 'director_materials_required', statusCode: 409 });
    assert.equal(f.calls.creates.length, 0);
    assert.equal(f.calls.preparations.length, 0);
    assert.equal(f.calls.generations.length, 0);
  }
  const missingSource = managedReferenceProject(); prepareFilmMaterials(missingSource);
  const f = fixture({ recipes: [referenceProfile()], invalidSource: 'film-opening-arrival' });
  await assert.rejects(f.ensure(missingSource), /Source not found/);
  assert.equal(f.calls.creates.length, 0); assert.equal(f.calls.generations.length, 0);
});

test('switching a material-ready film from Ref2VA to image-only generation resolves opening stills and native continuation without regenerating materials', async () => {
  const f = fixture({ recipes: [...profiles, referenceProfile()] }), p = managedReferenceProject();
  prepareFilmMaterials(p);
  const materials = copy(p.materials), plan = copy(p.plan);
  await f.ensure(p);
  p.recipeId = 'wan22'; p.videoSettings = { ...copy(profiles[2].defaults), width: p.videoSettings.width, height: p.videoSettings.height };
  p.plan.shots[0].sourceId = 'old-unrelated-source';
  await f.ensure(p);
  const scenes = p.execution.videoProject.scenes;
  assert.equal(scenes[0].settings.sourceId, 'film-opening-arrival');
  assert.equal(scenes[2].settings.sourceId, 'film-opening-train');
  assert.equal(scenes[1].continuation.sceneId, 'arrival');
  assert.equal(scenes[1].settings.sourceId, undefined);
  assert.ok(scenes.every(scene => scene.settings.mode === 'image' && !scene.settings.referenceSourceIds));
  assert.deepEqual(p.materials, materials);
  assert.deepEqual(p.plan.shots.map(shot => [shot.id, shot.connection, shot.duration]), plan.shots.map(shot => [shot.id, shot.connection, shot.duration]));
  const missingSource = copy(p); missingSource.execution = null;
  await assert.rejects(fixture({ recipes: profiles, invalidSource: 'film-opening-arrival' }).ensure(missingSource), /Source not found/);
  const wrongModel = copy(p); wrongModel.execution = null; wrongModel.videoSettings.models.primary = 'not-installed';
  await assert.rejects(fixture({ recipes: profiles, invalidModel: 'not-installed' }).ensure(wrongModel), /installed model/);
  const changedFraming = copy(p); changedFraming.execution = null;
  changedFraming.videoSettings.width = profiles[2].defaults.width; changedFraming.videoSettings.height = profiles[2].defaults.height;
  const framingFixture = fixture({ recipes: profiles });
  await assert.rejects(framingFixture.ensure(changedFraming), { code: 'director_materials_required' });
  assert.equal(framingFixture.calls.creates.length, 0); assert.equal(framingFixture.calls.generations.length, 0);
});

test('reference sources, selected IDs, sizing and sampling change fingerprints only for affected cuts and durable take settings', async () => {
  const f = fixture({ recipes: [referenceProfile()] }), p = referenceProject();
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const originals = copy(p.execution.shotFingerprints), recipe = copy(p.execution.shots[0].takes[0].admittedRecipe);
  assert.equal(recipe.id, 'minimax-h3-ref2va'); assert.equal(p.execution.shots[0].takes[0].referenceIds[0], 'mara');
  assert.match(p.execution.shots[0].takes[0].settingsFingerprint, /^[a-f0-9]{64}$/);
  p.references[1].sourceId = 'new-station-image'; await f.snapshot(p);
  assert.deepEqual(p.execution.shots.map(shot => shot.stale), [true, false, false]);
  const originalTrain = copy(p.execution.videoProject.scenes[2].candidates);
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.deepEqual(f.calls.generations.at(-1).body.sceneIds, ['arrival']);
  assert.deepEqual(p.execution.videoProject.scenes[2].candidates, originalTrain);
  assert.notEqual(p.execution.shotFingerprints.arrival, originals.arrival);
  assert.equal(p.execution.shots[0].takes.length, 2);
  assert.equal(p.execution.shots[0].takes[0].staleReason, 'plan-changed');
  assert.equal(p.execution.shots[0].takes[0].settings.referenceSourceIds[1], 'reference-station');
  assert.equal(p.execution.shots[0].takes[1].settings.referenceSourceIds[1], 'new-station-image');
  p.videoSettings.refImageSize = 'max'; await f.snapshot(p); assert.ok(p.execution.shots.every(shot => shot.stale));
  p.videoSettings.refImageSize = 'match'; p.videoSettings.samplingProfileId = 'lightx2v-ref2va-4step'; await f.snapshot(p); assert.ok(p.execution.shots.every(shot => shot.stale));
});

test('selecting an admitted alternative take rebuilds its timeline and restores matching continuation without touching independent cuts', async () => {
  const f = fixture(), p = project();
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const train = copy(p.execution.videoProject.scenes[2]);
  await f.generate(p, { shotIds: ['arrival'] }); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  assert.equal(p.execution.shots[1].stale, true); assert.equal(p.execution.shots[0].selectedPromptId, 'job-4');
  p.execution = await f.execution.selectTake(p, { shotId: 'arrival', promptId: 'job-1' });
  assert.equal(p.execution.status, 'complete'); assert.equal(p.execution.shots[0].selectedPromptId, 'job-1');
  assert.deepEqual(p.execution.videoProject.timeline.map(clip => clip.source.promptId), ['job-1', 'job-2', 'job-3']);
  assert.deepEqual(p.execution.videoProject.scenes[2], train);
  assert.deepEqual(p.execution.shots[0].takes.map(take => take.selected), [true, false]);
  await assert.rejects(f.execution.selectTake(p, { shotId: 'arrival', promptId: 'job-3' }), { code: 'director_take_invalid' });
  assert.equal(f.calls.generations.length, 2);
});

test('missing take settings remain unavailable and block selection and export instead of displaying current form settings', async () => {
  const f = fixture(), p = project();
  await f.ensure(p); await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  delete f.records.get(p.execution.videoProjectId).scenes[0].candidates[0].settings;
  await f.snapshot(p);
  assert.equal(p.execution.shots[0].settings, null); assert.equal(p.execution.shots[0].settingsAvailable, false);
  assert.equal(p.execution.shots[0].staleReason, 'settings-missing');
  await assert.rejects(f.execution.selectTake(p, { shotId: 'arrival', promptId: 'job-1' }), { code: 'director_take_settings_missing' });
  await assert.rejects(f.execution.export(p), { code: 'director_export_incomplete' });
});

test('reviewed selected takes finalize through the existing export/upscale pipeline with complete-plan guards', async () => {
  const f = fixture(), p = project();
  await f.ensure(p); await assert.rejects(f.execution.export(p, { format: 'mp4', width: 1920, height: 1080 }), { code: 'director_export_incomplete' });
  await f.generate(p); f.finish(p.execution.videoProjectId); await f.snapshot(p);
  const upscale = { engine: 'seedvr2', scale: 2, model: 'seedvr2_3b.safetensors', vae: 'seedvr2_vae.safetensors' };
  await assert.rejects(f.execution.export(p, { format: 'webm', upscale }), { statusCode: 400 });
  await assert.rejects(f.execution.export(p, { format: 'mp4', width: 1920, upscale }), { statusCode: 400 });
  p.execution = await f.execution.export(p, { format: 'mp4', upscale, executionEnvironmentId: 'new-engine' });
  assert.deepEqual(f.calls.exports[0].body.upscale, upscale); assert.equal(f.calls.exports[0].body.executionEnvironmentId, 'new-engine');
  assert.equal(f.calls.exports[0].body.target, 'sequence'); assert.equal(p.execution.status, 'exporting');
  assert.deepEqual(f.calls.generations[0].body.sceneIds, ['arrival', 'approach', 'train']);
});

test('Ref2VA production integrates durable worker source migration, take selection and selected-only SeedVR2 sequence finalization', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-director-ref-integration-'));
  const jobs = new Map(), submitted = [], transferred = [], exported = [];
  let serial = 0;
  const videoProjects = await createComfyVideoProjects({ directory, getEnvironment: id => ({ id }), pollMs: 1,
    sources: { async clone(owner, sourceId, target) { transferred.push({ owner, sourceId, target }); return { id: target + '-' + sourceId }; } },
    generate: async (environmentId, { settings }) => {
      const promptId = 'reference-job-' + ++serial;
      const job = { promptId, environmentId, origin: 'composer-video', status: 'complete', outputsFinalized: true,
        createdAt: '2026-10-07T00:00:00Z', startedAt: '2026-10-07T00:00:02Z', finishedAt: '2026-10-07T00:00:05Z',
        timings: { source: 'native-events', phaseDurationsMs: { sampling: 2000, conditioning: 200 }, complete: true },
        preparationTimings: { totalMs: 120, phases: { sources: 80, schema: 40 } },
        settings: copy(settings), files: [{ filename: promptId + '.mp4', mimeType: 'video/mp4', url: '/api/comfy/file/' + promptId }] };
      jobs.set(promptId, copy(job)); submitted.push(copy(settings)); return { job, settings: copy(settings) };
    },
    getJob: async (env, promptId) => { const job = jobs.get(promptId); assert.equal(job.environmentId, env); return copy(job); },
    cancelJob: async () => {}, validateUpscale: async (_, settings) => copy(settings),
    media: {
      assemblyKey: async (_, body) => JSON.stringify(body.clips),
      saveFilm: async (_, id) => ({ saveStatus: 'saved', outputPath: join(directory, id + '.mp4') }),
      frame: async () => { throw Error('Ref2VA must not extract a first/last frame.'); },
      probe: async (_, { source }) => ({ duration: 124 / 24, width: 768, height: 1344, fps: 24, hasAudio: true, filename: source.promptId + '.mp4' }),
      export: async (_, body) => { exported.push({ ...body, signal: undefined, onProgress: undefined }); return { id: body.exportId, url: '/api/comfy/export/' + body.exportId }; },
    },
  });
  t.after(async () => { await videoProjects.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  const execution = createDirectorExecution({ videoProjects, getEnvironment: id => ({ id }), videoCatalog: async () => ({ recipes: [referenceProfile()] }),
    sources: { async clone(owner, sourceId, target) { return { id: target + '-' + sourceId }; } }, prepare: async (_, { settings }) => ({ settings: copy(settings) }) });
  const p = referenceProject(), target = { executionEnvironmentId: 'current-engine' };
  p.plan.shots.forEach(shot => { shot.duration = 5; });
  p.execution = await execution.ensure(p, target); p.execution = await execution.generate(p, target);
  async function settle() {
    for (let index = 0; index < 200; index++) {
      p.execution = await execution.snapshot(p);
      if (!['running', 'stopping', 'exporting'].includes(p.execution.status)) return;
      await new Promise(resolve => setTimeout(resolve, 2));
    }
    throw Error('Ref2VA worker did not settle.');
  }
  await settle(); assert.equal(p.execution.status, 'complete');
  assert.deepEqual(submitted.map(settings => settings.frames), [124, 124, 124]);
  assert.ok(p.execution.shots.every(shot => shot.requestedDuration === 5 && shot.visibleDuration === 5 && shot.padded && shot.actualDuration === 124 / 24));
  assert.deepEqual(p.execution.videoProject.timeline.map(clip => clip.trimEnd), [5, 5, 5]);
  assert.deepEqual(submitted[0].referenceSourceIds, ['current-engine-reference-mara', 'current-engine-reference-station']);
  assert.equal(submitted[1].mode, 'reference');
  assert.equal(p.execution.shots[0].takes[0].elapsedMs, 3000);
  assert.deepEqual(p.execution.shots[0].takes[0].timings.phaseDurationsMs, { sampling: 2000, conditioning: 200 });
  assert.equal(p.execution.shots[0].takes[0].preparationTimings.totalMs, 120);
  assert.ok(transferred.every(copy => copy.owner === 'env' && copy.target === 'current-engine'));
  const originalFingerprint = p.execution.shotFingerprints.arrival;
  p.plan.shots[0].duration = 4.5;
  p.execution = await execution.ensure(p, target);
  assert.equal(p.execution.status, 'complete'); assert.equal(p.execution.shotFingerprints.arrival, originalFingerprint);
  assert.equal(p.execution.videoProject.scenes[0].trimEnd, 4.5); assert.equal(p.execution.videoProject.timeline[0].trimEnd, 4.5);
  assert.equal(submitted.length, 3);
  p.execution = await execution.generate(p, { ...target, shotIds: ['arrival'] }); await settle();
  assert.equal(submitted.length, 4);
  p.execution = await execution.selectTake(p, { shotId: 'arrival', promptId: 'reference-job-1' });
  assert.equal(p.execution.status, 'complete');
  const upscale = { engine: 'seedvr2', scale: 2, model: 'seedvr2_3b.safetensors', vae: 'seedvr2_vae.safetensors' };
  p.execution = await execution.export(p, { format: 'mp4', upscale, ...target }); await settle();
  assert.equal(exported.length, 1); assert.deepEqual(exported[0].upscale, upscale);
  assert.deepEqual(exported[0].clips.map(clip => clip.source.promptId), ['reference-job-1', 'reference-job-2', 'reference-job-3']);
  assert.deepEqual(exported[0].clips.map(clip => clip.trimEnd), [4.5, 5, 5]);
  assert.equal(exported[0].executionEnvironmentId, 'current-engine');
  assert.ok(!exported[0].clips.some(clip => clip.source.promptId === 'reference-job-4'));
});
