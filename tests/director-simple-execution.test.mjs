import test from 'node:test';
import assert from 'node:assert/strict';
import { createDirectorSimpleExecution } from '../backend/director-simple-execution.mjs';
import { normalizeSimplePlan, combineSimplePlans, simplePlanCurrent } from '../backend/director-simple-plan.mjs';
import { createComfyVideoProjects } from '../backend/comfy-video-projects.mjs';
import { h3RelayDeliveryReceipt } from '../backend/comfy-h3-relay-workflow.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';

const copy = value => structuredClone(value);
function draft() {
  const project = { id: 'director-draft', name: 'A short journey', targetSeconds: 20,
    idea: '', script: '', style: 'Warm natural light.', language: 'English', spokenLanguage: 'English', comments: [],
    environmentId: 'env', recipeId: 'minimax-h3-ref2va', references: [],
    story: { id: 'story', title: 'A short journey', synopsis: 'A dog crosses a garden and returns home.',
      bible: 'One dog, one sunny garden.', script: 'The dog crosses the garden. It follows the path back home.', endingPrompt: 'The dog reaches home.',
      characters: [{ id: 'dog', name: 'Scout', appearance: 'A brown dog.', referenceIds: [] }],
      locations: [{ id: 'garden', name: 'Garden', description: 'A sunny garden.', referenceIds: [] }] },
    videoSettings: { width: 512, height: 768, fps: 24, steps: 4, cfg: 1, seed: 7, samplingProfileId: 'lightx2v-ref2va-4step',
      generateAudio: false, models: { primary: 'h3.safetensors', textEncoder: 'qwen.safetensors', vae: 'h3-vae.safetensors' },
      loras: [{ name: 'turbo.safetensors', strengthModel: 1, strengthClip: 0, phase: 'both' }], output: { format: 'mp4' } } };
  const allocation = { shots: [{ id: 'shot1', beatId: 'beat1', duration: 10 }, { id: 'shot2', beatId: 'beat2', duration: 10 }] };
  const scene = (title, startState, action, endState, connection) => ({ title, startState, action, endState, connection,
    characterIds: ['dog'], locationId: 'garden', segments: [
      { start: 0, end: 5, visual: startState + ' ' + action, camera: 'A clear medium view.', sound: '', dialogue: [] },
      { start: 5, end: 10, visual: endState, camera: 'Follow the dog.', sound: '', dialogue: [] }] });
  const raw = { shots: { shot1: scene('Crossing', 'Scout stands at the gate.', 'Scout walks through the garden.', 'Scout reaches the far path.', 'cut'),
    shot2: scene('Home', 'Scout stands on the far path.', 'Scout turns and trots home.', 'Scout reaches the home doorway.', 'continue') } };
  const normalized = normalizeSimplePlan(raw, project, allocation);
  project.plan = normalized.plan;
  assert(simplePlanCurrent(project.plan, project));
  return project;
}
function reauthor(project, mutate = () => {}) {
  const authored = copy(project.plan.simplePlan.authored);
  authored[0].title += ' revised';
  authored[0].segments[0].visual += ' Sunlight moves across the path.';
  mutate(authored);
  const allocation = { shots: project.plan.shots.map(shot => ({ id: shot.id, beatId: shot.beatId, duration: shot.duration })) };
  project.plan = normalizeSimplePlan({ shots: Object.fromEntries(authored.map(({ id, ...scene }) => [id, scene])) }, project, allocation).plan;
  return project;
}

function groupedDraft({ noCharacters = false, newIdentity = false } = {}) {
  const project = draft(), template = copy(project.plan.simplePlan.authored);
  project.targetSeconds = 40; project.videoSettings.generateAudio = true;
  project.story.locations.push({ id: 'home', name: 'Home', description: 'A sheltered doorway beyond the garden.', referenceIds: [] });
  if (newIdentity) {
    project.references = [{ id: 'other-look', sourceId: 'other-look-source', label: 'A second subject', role: 'character', description: '' }];
    project.story.characters.push({ id: 'other', name: 'Companion', appearance: 'A visually distinct companion.', referenceIds: ['other-look'] });
  }
  const allocation = { shots: Array.from({ length: 4 }, (_, index) => ({ id: 'shot' + (index + 1), beatId: 'beat' + (index + 1), duration: 10 })) };
  const scene = (id, location, ids, shotIds, startState, endState) => ({ id, title: location === 'garden' ? 'Across the garden' : 'Arriving home',
    startState, action: 'A visible action reaches its result in this place.', endState, characterIds: ids, locationId: location, shotIds });
  const cast = noCharacters ? [] : ['dog'];
  const groups = [scene('event_scene_1', 'garden', cast, ['shot1', 'shot2'], 'The garden path begins at a gate.', 'The far garden path is reached.'),
    scene('event_scene_2', 'home', newIdentity ? [...cast, 'other'] : cast, ['shot3', 'shot4'],
      'The sheltered home doorway fills a new side view.', 'The arrival is complete inside the home.')];
  const parts = groups.map((group, groupIndex) => {
    const slots = allocation.shots.filter(slot => group.shotIds.includes(slot.id));
    const raw = { shots: Object.fromEntries(slots.map((slot, index) => {
      const authored = copy(template[index]); delete authored.id;
      authored.characterIds = copy(group.characterIds); authored.locationId = group.locationId;
      authored.connection = index ? 'continue' : 'cut';
      if (!index) { authored.startState = group.startState; authored.segments[0].visual = group.startState;
        authored.segments[0].camera = groupIndex ? 'A side view facing the sheltered doorway.' : 'A view from the garden gate.'; }
      if (index) { authored.endState = group.endState; authored.segments[1].visual = group.endState; }
      return [slot.id, authored];
    })) };
    return normalizeSimplePlan(raw, project, { shots: slots }, { scene: group, scenes: groups });
  });
  project.plan = combineSimplePlans(parts, project, allocation, groups).plan;
  assert(simplePlanCurrent(project.plan, project));
  return project;
}

function harness(options = {}) {
  const calls = [], videoStore = new Map(); let generated = 0, imageSubmitted = 0;
  const videoProjects = {
    async create(env, body) { calls.push(['create', env, copy(body)]); const video = { id: 'video-' + (videoStore.size + 1), environmentId: env,
      name: body.name, revision: 1, scenes: body.scenes.map(scene => ({ ...copy(scene), selectedCandidateId: null, candidates: [] })),
      timeline: [], exports: [], run: null };
      videoStore.set(video.id, video); return copy(video); },
    async get(env, id) {
      const video = videoStore.get(id); assert.equal(env, video.environmentId);
      if (video.run?.status === 'running' && !options.holdVideo) {
        if (options.failVideo) { video.run.status = 'failed'; video.run.error = 'Native generation failed.'; }
        else {
          for (const scene of video.scenes.filter(scene => video.run.sceneIds.includes(scene.id))) {
            const promptId = 'job-' + scene.id;
            const candidate = { promptId, runId: video.run.id, status: 'complete', outputsFinalized: true, settings: copy(scene.settings),
              files: [{ filename: scene.id + '.mp4', mimeType: 'video/mp4', url: '/owned/' + promptId }],
              startedAt: '2026-10-16T00:00:00Z', finishedAt: '2026-10-16T00:00:03Z' };
            scene.candidates.push(candidate); scene.selectedCandidateId = promptId;
          }
          video.run.status = 'complete'; video.run.phase = 'complete';
          if (options.retainPromptIds) video.run.currentPromptId = 'job-' + video.run.sceneIds.at(-1);
        }
        video.revision++;
      }
      return copy(video);
    },
    async save(env, id, body) { const video = videoStore.get(id); assert.equal(body.revision, video.revision);
      calls.push(['save', env, id, copy(body)]);
      if (body.scenes) video.scenes = body.scenes.map(scene => ({ ...copy(scene), candidates: video.scenes.find(old => old.id === scene.id)?.candidates || [] }));
      if (body.timeline) video.timeline = copy(body.timeline);
      if (body.audioTrack !== undefined) video.audioTrack = copy(body.audioTrack);
      video.revision++; return copy(video); },
    async generate(env, id, body) { generated++; calls.push(['generate', env, id, copy(body)]);
      const video = videoStore.get(id); assert.equal(body.revision, video.revision);
      video.run = { id: 'run-' + generated, status: 'running', phase: 'generating', currentSceneId: body.sceneIds[0], sceneIds: copy(body.sceneIds) };
      video.revision++; return copy(video); },
    async stop(env, id) { calls.push(['stop', env, id]); const video = videoStore.get(id);
      if (video.run) video.run.status = 'canceled'; video.revision++; return copy(video); },
    async exportProject(env, id, body) { calls.push(['export', env, id, copy(body)]); const video = videoStore.get(id);
      assert.equal(body.revision, video.revision); assert.equal(video.timeline.length, 2);
      video.exports.push({ id: 'film-one', status: 'complete', saveStatus: 'saved', assetId: 'saved-asset',
        outputPath: 'C:\\AWIW\\output\\Director\\film.mp4' }); video.revision++; return copy(video); },
  };
  const sources = { async read(env, id) { calls.push(['readSource', env, id]); return { id, buffer: Buffer.from('owned-image') }; },
    async source(env, body) { calls.push(['source', env, copy(body)]); return options.source ? options.source(env, body)
      : { id: 'opening-source', url: '/owned/first.png' }; } };
  const images = {
    async catalog() { return { recipes: [{ id: 'available-image', available: true,
      defaults: { width: 1024, height: 1024, steps: 8, cfg: 1, seed: 0 }, modelFields: { modelName: { selected: 'image.safetensors' } } }] }; },
    async prepare(env, body) { calls.push(['prepareImage', env, copy(body)]); return body; },
    async generate(env, body) { imageSubmitted++; calls.push(['generateImage', env, copy(body)]);
      await options.imageAckGate?.(); return { prompt_id: options.imageJobId?.(imageSubmitted) || 'opening-job' }; },
    async getJob(env, promptId) { return options.holdImage ? { status: 'running' } : { status: 'complete', promptId, outputsFinalized: true,
      files: [{ filename: 'opening.png', mimeType: 'image/png' }] }; },
  };
  const recipe = { id: 'minimax-h3-ref2va', available: true, modes: ['reference'], supportsReferenceImages: true,
    supportsGuideImage: true, maxReferenceImages: 9, defaults: {}, limits: { frames: { min: 124, max: 362, step: 17, offset: 5 } },
    ...(options.h3Relay ? { h3Relay: copy(options.h3Relay) } : {}) };
  const service = createDirectorSimpleExecution({ videoProjects, sources, images, videoCatalog: async () => ({ recipes: [recipe] }),
    conditionedImages: options.conditionedImages, videoPreflight: options.videoPreflight, getEnvironment: async id => ({ id }), pollMs: 0,
    probeTake: options.probeTake, extractFrame: options.extractFrame,
    cancelJob: async (env, id) => calls.push(['cancelImage', env, id]) });
  return { service, calls, videoStore, counts: () => ({ generated, imageSubmitted }) };
}

test('new draft flow keeps authored prompts and uses ordinary sequence continuity and save lifecycle', async () => {
  const project = draft(), before = copy(project), h = harness(), updates = [];
  const result = await h.service.generate(project, { onUpdate: state => updates.push(copy(state)) });
  assert.equal(result.status, 'complete'); assert.equal(result.ownerId, project.id);
  assert.equal(result.strategy, 'source-scenes-v1'); assert.equal(result.shots.length, 2);
  assert.equal(result.shots[0].elapsedMs, undefined); // per-take time is actual job time, not film duration
  assert.equal(result.shots[0].takes[0].elapsedMs, 3000);
  assert.deepEqual(h.counts(), { generated: 1, imageSubmitted: 1 });
  assert.deepEqual(project, before, 'executing cannot rewrite authored scenes');
  const created = h.calls.find(call => call[0] === 'create')[2];
  assert.deepEqual(created.scenes.map(scene => scene.settings.prompt), project.plan.shots.map(shot => shot.prompt));
  assert(created.scenes.every(scene => !scene.renderer));
  assert.equal(created.directorVerification, undefined);
  assert.equal(created.scenes[1].continuation, null, 'durable skeleton has no continuation before real opening import');
  assert.equal(created.scenes[0].trimEnd, 10);
  const prepared = h.calls.find(call => call[0] === 'save' && call[3].scenes)[3].scenes;
  assert.deepEqual(prepared[1].continuation, { sceneId: 'shot1', target: 'guide' });
  assert.equal(prepared[0].settings.guideSourceId, 'opening-source');
  assert.deepEqual(prepared[0].settings.referenceSourceIds, ['opening-source']);
  assert.equal(prepared[1].settings.guideSourceId, undefined, 'sequence service supplies actual preceding frame');
  assert.deepEqual(prepared[1].settings.referenceSourceIds, ['opening-source'], 'shared identity uses prepared opening only as appearance memory');
  assert.match(prepared[1].settings.prompt, /Appearance memory <Picture 1> supplies only/);
  assert.match(prepared[1].settings.prompt, /actual preceding displayed frame supplies current pose, action progress, lighting and time/);
  assert.deepEqual(prepared[1].settings.models, project.videoSettings.models);
  assert.deepEqual(prepared[1].settings.loras, project.videoSettings.loras);
  assert(updates.some(state => state.opening?.status === 'submitting' && !state.opening.promptId), 'submission intent persists before image POST');
  assert(updates.some(state => state.opening?.promptId === 'opening-job'));
  const imagePrompt = h.calls.find(call => call[0] === 'generateImage')[2].settings.prompt;
  assert(imagePrompt.includes('Scout: A brown dog.'));
  assert(imagePrompt.includes('Garden: A sunny garden.'));
  assert(imagePrompt.includes(project.plan.shots[0].startState));
  assert(result.shots.every(shot => shot.takes.every(take => take.qualityReview === undefined)), 'draft cannot invent a QA verdict');
  assert.equal(result.videoProject.timeline.length, 2);
  project.execution = result;
  const saved = await h.service.export(project, { format: 'mp4' });
  assert.equal(saved.exports[0].assetId, 'saved-asset');
  assert.equal(h.calls.find(call => call[0] === 'export')[3].saveFilm, true);
  assert.equal(h.calls.find(call => call[0] === 'export')[3].target, 'sequence');
});

test('supported audio continuations use displayed AV history while native openings and cuts keep their original transport', async () => {
  const project = draft(); project.videoSettings.generateAudio = true; reauthor(project);
  const original = copy(project), preflights = [];
  const h = harness({ h3Relay: { available: true, version: 1 },
    videoPreflight: async (env, body, trusted) => preflights.push({ env, body: copy(body), trusted: copy(trusted) }) });
  await h.service.preflight(project);
  assert.equal(preflights[0].trusted, undefined, 'the initial shot uses the ordinary native graph');
  const check = preflights[1];
  assert.equal(check.trusted.renderer.engine, 'h3-relay');
  assert.equal(check.trusted.renderer.deliveredFrames, 240);
  assert.deepEqual(check.trusted.renderer.acceptedVideo, { video: 'awiw_video_inputs/preflight-history.mp4', endFrame: 240 });
  assert.deepEqual(h.counts(), { generated: 0, imageSubmitted: 0 }, 'preflight compiles without submitting placeholder sources');

  const result = await h.service.generate(project), scenes = result.videoProject.scenes;
  assert.equal(scenes[0].renderer, undefined);
  assert.equal(scenes[0].settings.prompt, project.plan.shots[0].prompt);
  assert.deepEqual(scenes[1].renderer, { engine: 'h3-relay', mode: 'continue', deliveredFrames: 240 });
  assert.deepEqual(scenes[1].continuation, { sceneId: 'shot1', target: 'guide' });
  assert.equal(scenes[1].trimEnd, 10, 'the complete authored ten seconds are delivered after history is trimmed');
  assert.deepEqual(scenes[1].settings.referenceSourceIds, [], 'the actual AV endpoint replaces the original full-frame appearance picture');
  assert.match(scenes[1].settings.prompt, /0\.75/);
  assert.match(scenes[1].settings.prompt, /10\.75/);
  assert(!scenes[1].settings.prompt.includes('Appearance memory'));
  assert.equal(result.openingAppearance.shot2, undefined);
  assert.equal(result.inputPolicy, 'authored-opening-appearance-and-displayed-endpoint-v7');
  assert.deepEqual(result.continuationPolicy.shot2, { mode: 'accepted-video-endpoint', sourceSceneId: 'shot1', historyFrames: 18, deliveredFrames: 240 });
  assert.deepEqual(h.counts(), { generated: 1, imageSubmitted: 1 });
  assert.deepEqual(project, original, 'native history timing cannot rewrite confirmed authored prompts');
  assert(result.shots.every(shot => shot.takes.every(take => take.qualityReview === undefined)));

  const cut = draft(); cut.videoSettings.generateAudio = true;
  reauthor(cut, authored => { authored[1].connection = 'cut'; });
  const cutHarness = harness({ h3Relay: { available: true, version: 1 } });
  const cutResult = await cutHarness.service.generate(cut);
  assert(cutResult.videoProject.scenes.every(scene => !scene.renderer), 'a planned cut never inherits AV history');
  assert.deepEqual(cutResult.videoProject.scenes[1].continuation, { sceneId: 'shot1', target: 'reference' });
  assert.equal(cutResult.continuationPolicy.shot2.mode, 'displayed-frame-reference');
  assert.deepEqual(cutResult.videoProject.scenes[1].settings.referenceSourceIds, ['opening-source'], 'intentional cuts retain the existing appearance-reference policy');
});

test('AV continuation retains newly introduced identity references without reattaching the full opening', async () => {
  const project = draft(); project.videoSettings.generateAudio = true;
  project.references = [{ id: 'new-reference', sourceId: 'new-character-picture', role: 'character', label: 'Second character', description: '' }];
  project.story.characters.push({ id: 'second', name: 'Another subject', appearance: 'A distinct subject.', referenceIds: ['new-reference'] });
  reauthor(project, authored => { authored[1].characterIds.push('second'); });
  const original = copy(project), h = harness({ h3Relay: { available: true, version: 1 } });
  const result = await h.service.generate(project), second = result.videoProject.scenes[1];
  assert.equal(second.renderer.engine, 'h3-relay');
  assert.deepEqual(second.settings.referenceSourceIds, ['new-character-picture']);
  assert.match(second.settings.prompt, /<Picture 1> supplies character appearance for Second character/);
  assert(!second.settings.prompt.includes('Appearance memory'));
  assert.equal(result.openingAppearance.shot2, undefined);
  assert.deepEqual(project, original, 'transport changes never rewrite authored scene text or user references');
});

test('event scenes prepare their own opening after the previous scene and use AV history only inside each event', async () => {
  const project = groupedDraft(), original = copy(project), imageRequests = [], probes = [], extracted = [];
  const adapter = {
    async catalog() { return { available: true, supportsReferences: true, maxReferenceImages: 2, authoredOpeningReferences: { maxSourceReferences: 9 } }; },
    async prepare(env, request) { imageRequests.push(copy(request)); return {}; },
    async generate() { return { promptId: 'new-event-opening' }; },
    async getJob() { return { promptId: 'new-event-opening', status: 'complete', outputsFinalized: true }; },
    async resultSource() { return { dataUrl: 'data:image/png;base64,YQ==', name: 'Own event opening.png' }; },
  };
  const ports = { h3Relay: { available: true, version: 1 }, conditionedImages: adapter, retainPromptIds: true,
    async probeTake(env, source) { probes.push([env, copy(source)]); return { revision: 'a'.repeat(64), fps: 24, duration: 10.125 }; },
    async extractFrame(env, { signal, ...body }) { extracted.push([env, copy(body)]); return { time: body.time, dataUrl: 'data:image/png;base64,YQ==' }; },
    source(env, body) { return { id: body.name === 'Own event opening.png' ? 'new-scene-composition' : body.name ? 'actual-prior-endpoint' : 'opening-source' }; },
  };
  const h = harness(ports);
  project.execution = await h.service.ensure(project);
  assert.deepEqual(h.counts(), { generated: 0, imageSubmitted: 1 });
  assert.equal(imageRequests.length, 0, 'later event openings are not authored before the actual preceding result exists');
  assert.deepEqual(Object.keys(project.execution.sceneOpenings), ['event_scene_1']);
  assert.equal(project.execution.videoProject.scenes[2].continuation, null);
  assert.deepEqual(project.execution.videoProject.scenes[2].settings.referenceSourceIds, []);
  const updates = [], result = await h.service.generate(project, { onUpdate: state => updates.push(copy(state)) });
  assert.equal(result.status, 'complete');
  const batches = h.calls.filter(call => call[0] === 'generate').map(call => call[3].sceneIds);
  assert.deepEqual(batches, [['shot1', 'shot2'], ['shot3', 'shot4']]);
  assert.equal(imageRequests.length, 1); const request = imageRequests[0];
  assert(request.settings.prompt.includes(project.plan.simplePlan.scenes[1].startState));
  assert(request.settings.prompt.includes('Opening camera: A side view facing the sheltered doorway.'));
  assert(!request.settings.prompt.includes(project.plan.simplePlan.scenes[0].startState));
  assert.deepEqual(request.references.map(item => item.sourceId), ['actual-prior-endpoint']);
  assert.equal(request.references[0].kind, 'appearance-context');
  assert.deepEqual(probes, [['env', { kind: 'job', promptId: 'job-shot2', fileIndex: 0 }]]);
  assert.equal(extracted[0][1].sourceRevision, 'a'.repeat(64));
  assert(Math.abs(extracted[0][1].time - (10 - 1 / 24)) < 1e-6);
  const scenes = result.videoProject.scenes;
  assert.equal(scenes[0].continuation, null); assert.equal(scenes[2].continuation, null);
  assert.equal(scenes[0].renderer, undefined); assert.equal(scenes[2].renderer, undefined);
  assert.equal(scenes[1].renderer.engine, 'h3-relay'); assert.equal(scenes[3].renderer.engine, 'h3-relay');
  assert.deepEqual(scenes[3].continuation, { sceneId: 'shot3', target: 'guide' });
  assert.equal(scenes[2].settings.guideSourceId, 'new-scene-composition');
  assert.deepEqual(scenes[2].settings.referenceSourceIds, ['new-scene-composition']);
  assert(!scenes[2].settings.referenceSourceIds.includes('actual-prior-endpoint'));
  assert(!scenes[2].settings.referenceSourceIds.includes('opening-source'));
  assert.equal(result.sceneOpenings.event_scene_2.predecessor.promptId, 'job-shot2');
  assert.equal(result.sceneOpenings.event_scene_2.predecessor.sourceId, 'actual-prior-endpoint');
  assert.equal(result.sceneOpenings.event_scene_1.sourceId, 'opening-source');
  assert.equal(result.sceneOpenings.event_scene_2.sourceId, 'new-scene-composition');
  assert.deepEqual(result.openingAppearance, {});
  assert.equal(result.inputPolicy, 'event-scene-openings-and-within-scene-endpoint-v7');
  assert(updates.some(state => state.opening?.promptId === 'new-event-opening' && state.progress.completed === 2));
  const openingUpdates = updates.filter(state => state.preparationPhase === 'generating-opening' && state.opening?.sceneId === 'event_scene_2');
  assert(openingUpdates.length >= 2);
  assert(openingUpdates.every(state => state.progress.sceneId === 'shot3' && state.progress.sceneIndex === 3
    && state.progress.sceneTitle === project.plan.shots[2].title), JSON.stringify(openingUpdates.map(state => ({ status: state.opening.status, progress: state.progress }))));
  assert(openingUpdates.some(state => !state.opening.promptId && state.progress.promptId === null), 'unacknowledged opening never shows the completed preceding video prompt');
  assert(openingUpdates.some(state => state.opening.promptId === 'new-event-opening' && state.progress.promptId === 'new-event-opening'));
  assert.deepEqual({ ...project, execution: undefined }, { ...original, execution: undefined }, 'execution preserves authored scene grouping and all shot text');
  project.execution = result;
  const resumed = harness(ports); for (const [id, video] of h.videoStore) resumed.videoStore.set(id, copy(video));
  const restored = await resumed.service.ensure(project);
  assert.equal(restored.status, 'complete'); assert.equal(resumed.counts().imageSubmitted, 0);
  assert.equal(imageRequests.length, 1, 'saved group openings survive executor restart without a new image');
});

test('event openings support no-character new-place scenes without cross-event continuation', async () => {
  const project = groupedDraft({ noCharacters: true }); let imports = 0;
  const h = harness({ h3Relay: { available: true, version: 1 }, imageJobId: count => 'image-' + count,
    source() { return { id: 'composed-scene-' + (++imports) }; } });
  const result = await h.service.generate(project);
  assert.equal(result.status, 'complete'); assert.equal(h.counts().imageSubmitted, 2);
  assert.equal(result.videoProject.scenes[2].settings.guideSourceId, 'composed-scene-2');
  assert.equal(result.videoProject.scenes[2].continuation, null);
  const imagePrompts = h.calls.filter(call => call[0] === 'generateImage').map(call => call[2].settings.prompt);
  assert(!imagePrompts[0].includes('Visible subjects:')); assert(!imagePrompts[1].includes('Visible subjects:'));
  assert(imagePrompts[1].includes('Location: Home'));
  assert.equal(result.sceneOpenings.event_scene_2.predecessor.promptId, 'job-shot2');
});

test('cancellation of a later event opening preserves completed previous shots and stops its acknowledged image', async () => {
  const controller = new AbortController();
  const adapter = {
    async catalog() { return { available: true, supportsReferences: true, maxReferenceImages: 2 }; },
    async prepare() { return {}; }, async generate() { return { promptId: 'pending-second-opening' }; },
    async getJob() { return { promptId: 'pending-second-opening', status: 'running' }; }, async resultSource() { assert.fail('Canceled image has no result'); },
  };
  // A real explicit new identity provides the later scene's reference even
  // without the optional predecessor-frame reader in this isolated fixture.
  const withIdentity = groupedDraft({ newIdentity: true });
  withIdentity.plan.shots[0].sourceId = 'chosen-first-opening';
  const h = harness({ h3Relay: { available: true, version: 1 }, conditionedImages: adapter });
  await assert.rejects(h.service.generate(withIdentity, { signal: controller.signal, onUpdate: state => {
    if (state.opening?.promptId === 'pending-second-opening') controller.abort();
  } }), { name: 'AbortError' });
  const saved = await h.service.read(withIdentity);
  assert.equal(h.counts().generated, 1);
  assert(h.calls.some(call => call[0] === 'cancelImage' && call[2] === 'pending-second-opening'));
  assert(saved.shots.slice(0, 2).every(shot => shot.status === 'complete'));
  assert(saved.shots.slice(2).every(shot => shot.status !== 'complete'));
  assert.equal(saved.sceneOpenings.event_scene_2.status, 'canceled');
  assert.equal(saved.sceneOpenings.event_scene_2.sourceId, undefined);
  assert.equal(saved.sceneOpenings.event_scene_1.sourceId, 'chosen-first-opening');
  assert.notEqual(saved.status, 'complete');
});

test('a changed selected predecessor makes the prepared later event stale until an explicit generation prepares its new opening', async () => {
  const project = groupedDraft(); let imports = 0;
  const options = { h3Relay: { available: true, version: 1 }, imageJobId: count => 'image-' + count,
    source() { return { id: 'scene-opening-' + (++imports) }; } };
  const h = harness(options); project.execution = await h.service.generate(project);
  const video = h.videoStore.get(project.execution.videoProjectId), previous = video.scenes[1];
  const replacement = { ...copy(previous.candidates[0]), promptId: 'replacement-second-shot' };
  previous.candidates.push(replacement); previous.selectedCandidateId = replacement.promptId;
  let state = await h.service.read(project);
  assert(state.shots.slice(2).every(shot => shot.status === 'stale' && shot.staleReason === 'scene-opening-changed'));
  assert.equal(h.counts().imageSubmitted, 2, 'reading a changed predecessor never generates a replacement image');
  state = await h.service.generate(project);
  assert.equal(state.status, 'complete'); assert.equal(h.counts().imageSubmitted, 3);
  assert.equal(state.sceneOpenings.event_scene_2.predecessor.promptId, 'replacement-second-shot');
  assert.equal(state.previousSceneOpenings.event_scene_2.length, 1);
  assert.equal(state.previousSceneOpenings.event_scene_2[0].sourceId, 'scene-opening-2');
  assert.equal(state.sceneOpenings.event_scene_2.sourceId, 'scene-opening-3');
});

test('later event openings preserve explicit identity references before optional endpoint context', async () => {
  const project = groupedDraft({ newIdentity: true }), requests = [], probeCalls = [];
  project.plan.shots[0].sourceId = 'manual-first-frame';
  const h = harness({ h3Relay: { available: true, version: 1 },
    conditionedImages: { async catalog() { return { available: true, supportsReferences: true, maxReferenceImages: 1 }; },
      async prepare(env, request) { requests.push(copy(request)); return {}; }, async generate() { return { promptId: 'new-identity-opening' }; },
      async getJob() { return { promptId: 'new-identity-opening', status: 'complete', outputsFinalized: true }; },
      async resultSource() { return { dataUrl: 'data:image/png;base64,YQ==', name: 'New identity event.png' }; } },
    async probeTake() { probeCalls.push(true); assert.fail('An optional endpoint must not displace the explicit identity at capacity'); },
    async extractFrame() { assert.fail('No free reference slot'); },
    source() { return { id: 'new-identity-scene-opening' }; } });
  const result = await h.service.generate(project);
  assert.equal(result.status, 'complete'); assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].references.map(item => item.sourceId), ['other-look-source']);
  assert.equal(requests[0].references[0].kind, 'character');
  assert.equal(probeCalls.length, 0);
  assert.deepEqual(result.videoProject.scenes[2].settings.referenceSourceIds, ['new-identity-scene-opening']);
  assert.equal(result.videoProject.scenes[2].settings.guideSourceId, 'new-identity-scene-opening');
  assert.equal(result.videoProject.scenes[3].renderer.engine, 'h3-relay');
});

test('AV production transport uses the actual displayed endpoint as its picture and aligned video history', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-simple-av-sequence-'));
  const jobs = new Map(), submissions = [], histories = [], frames = [];
  const revision = 'a'.repeat(64);
  const sources = { async read() { return { buffer: Buffer.from('owned') }; },
    async source(env, body) { assert.match(body.dataUrl, /^data:image\/png/); return { id: 'actual-displayed-endpoint' }; } };
  const videoProjects = await createComfyVideoProjects({ directory, pollMs: 1, getEnvironment: id => ({ id }), sources,
    media: {
      async frame(env, { signal, ...body }) { frames.push(copy(body)); return { dataUrl: 'data:image/png;base64,YQ==', time: body.time }; },
      async probe(env, body) { const job = jobs.get(body.promptId || body.source?.promptId);
        return { duration: job.relay?.expectedDeliveredFrames / 24 || job.settings.frames / 24, fps: 24, width: 512, height: 768,
          filename: job.promptId + '.mp4', revision }; },
    },
    async prepareRelayHistory(executionEnv, ownerEnv, value, { signal, ...trim }) {
      histories.push({ executionEnv, ownerEnv, value: copy(value), trim });
      return { video: 'awiw_video_inputs/accepted.mp4', endFrame: Math.round(trim.endSeconds * 24), sourceId: value.promptId, sha256: value.sourceRevision };
    },
    async generate(env, { settings }, { renderer }) {
      submissions.push({ settings: copy(settings), renderer: copy(renderer) });
      const promptId = 'native-av-' + submissions.length;
      const relay = renderer ? { engine: 'h3-relay', ...h3RelayDeliveryReceipt(renderer.deliveredFrames, true), exactDelivery: true,
        requestedFrames: settings.frames, fps: 24, continuationMode: 'accepted-video-endpoint', acceptedVideo: copy(renderer.acceptedVideo) } : undefined;
      const job = { environmentId: env, promptId, origin: 'composer-video', status: 'complete', outputsFinalized: true,
        settings: copy(settings), ...(relay ? { relay } : {}), files: [{ filename: promptId + '.mp4', mimeType: 'video/mp4', url: '/native/' + promptId }] };
      jobs.set(promptId, job); return { job: copy(job), settings: copy(settings), ...(relay ? { relay } : {}) };
    },
    async getJob(env, id) { return copy(jobs.get(id)); }, async cancelJob() {},
  });
  t.after(async () => { await videoProjects.close(); assert(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    await rm(directory, { recursive: true, force: true }); });
  const project = draft(); project.videoSettings.generateAudio = true; reauthor(project);
  project.plan.shots[0].sourceId = 'selected-first-image';
  const recipe = { id: project.recipeId, available: true, modes: ['reference'], supportsReferenceImages: true, supportsGuideImage: true,
    maxReferenceImages: 9, h3Relay: { available: true, version: 1 }, defaults: {}, limits: { frames: { min: 124, max: 362, step: 17, offset: 5 } } };
  const service = createDirectorSimpleExecution({ videoProjects, sources, getEnvironment: id => ({ id }),
    videoCatalog: async () => ({ recipes: [recipe] }), pollMs: 1 });
  const result = await service.generate(project);
  assert.equal(result.status, 'complete'); assert.equal(submissions.length, 2);
  assert.deepEqual(submissions[0].settings.referenceSourceIds, ['selected-first-image']);
  assert.equal(submissions[0].settings.guideSourceId, 'selected-first-image');
  assert.deepEqual(submissions[1].settings.referenceSourceIds, ['actual-displayed-endpoint']);
  assert.equal(submissions[1].settings.guideSourceId, 'actual-displayed-endpoint');
  assert(!submissions[1].settings.prompt.includes('Appearance memory'));
  assert.equal(frames.length, 1); assert.equal(frames[0].promptId, 'native-av-1');
  assert(Math.abs(frames[0].time - (10 - 1 / 24)) < 1e-6, 'picture uses displayed trim rather than sampling surplus');
  assert.equal(histories.length, 1); assert.equal(histories[0].value.promptId, 'native-av-1');
  assert.equal(histories[0].value.sourceRevision, revision); assert.equal(histories[0].trim.endSeconds, 10);
  assert.equal(submissions[1].renderer.acceptedVideo.endFrame, 240);
  assert.equal(submissions[1].renderer.acceptedVideo.sha256, revision);
  assert.equal(result.videoProject.directorVerification, undefined);
  assert(result.shots.every(shot => shot.takes.length === 1 && shot.takes[0].qualityReview === undefined));
});

test('unsupported runtime or audio/profile settings retain honest displayed-frame continuity', async () => {
  for (const change of [
    { generateAudio: false, capability: { available: true, version: 1 } },
    { generateAudio: true, capability: { available: false, version: 1 } },
    { generateAudio: true, capability: { available: true, version: 2 } },
    { generateAudio: true, capability: { available: true, version: 1 }, fps: 30 },
    { generateAudio: true, capability: { available: true, version: 1 }, samplingProfileId: 'native-ref2va' },
  ]) {
    const project = draft(), { capability, ...settings } = change;
    Object.assign(project.videoSettings, settings); reauthor(project);
    const h = harness({ h3Relay: capability });
    const prepared = await h.service.ensure(project);
    assert(prepared.videoProject.scenes.every(scene => !scene.renderer));
    assert.equal(prepared.continuationPolicy.shot2.mode, 'displayed-frame-guide');
    assert.equal(prepared.continuationPolicy.shot2.historyFrames, undefined);
    assert.deepEqual(h.counts(), { generated: 0, imageSubmitted: 1 });
  }
});

test('film save adds, updates and removes prepared soundtrack without rerendering or changing native shot audio', async () => {
  const project = draft(), h = harness(); project.videoSettings.generateAudio = true; reauthor(project);
  project.execution = await h.service.generate(project);
  const completed = copy(project.execution.videoProject), counts = h.counts();
  const track = { source: { kind: 'asset', assetId: 'prepared-music' },
    sourceInfo: { revision: 'a'.repeat(64) },
    trimStart: 1, trimEnd: 19, offset: 2, volumeDb: -18, fadeIn: 1, fadeOut: 2, originalVolumeDb: -3 };
  project.music = { audioTrack: copy(track) };
  project.execution = await h.service.export(project);
  assert.deepEqual(project.execution.videoProject.audioTrack, track);
  assert.deepEqual(h.calls.filter(call => call[0] === 'save' && Object.hasOwn(call[3], 'audioTrack')).at(-1)[3].audioTrack, track);
  assert.deepEqual(project.execution.videoProject.scenes, completed.scenes, 'soundtrack sync preserves selected takes and their native audio settings');
  assert(project.execution.videoProject.scenes.every(scene => scene.settings.generateAudio === true));
  assert.deepEqual(project.execution.videoProject.timeline, completed.timeline, 'the assembled clip order and trims stay intact');

  const stored = h.videoStore.get(project.execution.videoProjectId);
  stored.audioTrack.sourceInfo = { ...stored.audioTrack.sourceInfo, duration: 30,
    filename: 'score.wav', mimeType: 'audio/wav', url: '/api/music/score' };
  await h.service.export(project);
  assert.equal(h.calls.filter(call => call[0] === 'save' && Object.hasOwn(call[3], 'audioTrack')).length, 1,
    'verified display metadata added by VideoProjects does not resave an unchanged source revision and mix');
  project.music.audioTrack = { ...copy(track), volumeDb: -24, originalVolumeDb: -6, offset: 0, fadeOut: 3 };
  project.execution = await h.service.export(project);
  assert.deepEqual(project.execution.videoProject.audioTrack, project.music.audioTrack, 'all edited mix settings reach ordinary VideoProjects');
  delete project.music;
  project.execution = await h.service.export(project);
  assert.equal(project.execution.videoProject.audioTrack, null, 'removing prepared music clears a previously synchronized track');
  assert.equal(h.calls.filter(call => call[0] === 'save' && Object.hasOwn(call[3], 'audioTrack')).length, 3);
  assert.deepEqual(h.counts(), counts, 'music edits perform no image or video generation');
  assert.deepEqual(project.execution.videoProject.scenes, completed.scenes);
});

test('failed actual native run is surfaced once and cannot export', async () => {
  const project = draft(), h = harness({ failVideo: true });
  project.execution = await h.service.generate(project);
  assert.equal(project.execution.status, 'failed');
  assert.equal(project.execution.run.error, 'Native generation failed.');
  assert.deepEqual(h.counts(), { generated: 1, imageSubmitted: 1 });
  await assert.rejects(h.service.export(project), error => error.code === 'director_export_incomplete');
  assert(!h.calls.some(call => call[0] === 'export'));
});

test('persisted opening and owned video receipt resume without generating another image', async () => {
  const project = draft(), h = harness();
  project.execution = await h.service.ensure(project);
  await h.service.ensure(project);
  assert.equal(h.counts().imageSubmitted, 1);
  assert.equal(h.calls.filter(call => call[0] === 'create').length, 1);
  assert(h.calls.some(call => call[0] === 'readSource' && call[2] === 'opening-source'));
  const changed = copy(project); changed.plan.shots[0].prompt += ' A new ending.';
  await assert.rejects(h.service.generate(changed), error => error.code === 'director_simple_plan_stale');
  const observed = await h.service.read(changed);
  assert.equal(observed.planChanged, true);
});

test('idle legacy receipt starts a fresh draft without altering the old sequence or its QA requirement', async () => {
  const h = harness(), project = draft();
  const legacy = { id: 'legacy', environmentId: 'env', name: 'Legacy film', revision: 6,
    directorVerification: { required: true, ownerId: project.id }, scenes: [], timeline: [], run: null,
    exports: [{ id: 'legacy-film', status: 'complete', outputPath: 'C:\\AWIW\\output\\old.mp4' }] };
  h.videoStore.set(legacy.id, copy(legacy));
  project.execution = { ownerId: project.id, environmentId: 'env', videoProjectId: 'legacy' };
  const next = await h.service.ensure(project);
  assert.notEqual(next.videoProjectId, legacy.id);
  assert.equal(next.previousExecutions[0].videoProjectId, legacy.id);
  assert.equal(next.previousExecutions[0].exports[0].id, 'legacy-film');
  assert.deepEqual(h.videoStore.get(legacy.id), legacy, 'ordinary draft must never clear legacy QA or mutate old files');
  assert.equal(next.videoProject.directorVerification, undefined);
});

test('a newly authored plan starts a new owned sequence and retains links to previous outputs', async () => {
  const h = harness(), project = draft();
  project.execution = await h.service.generate(project);
  const oldVideo = copy(project.execution.videoProject), oldId = oldVideo.id;
  reauthor(project);
  const next = await h.service.ensure(project);
  assert.notEqual(next.videoProjectId, oldId); assert.equal(next.planChanged, false);
  assert.equal(next.previousExecutions.at(-1).videoProjectId, oldId);
  assert.deepEqual(h.videoStore.get(oldId), oldVideo);
  assert.equal(h.counts().imageSubmitted, 2);
});

test('active old owned runs, foreign receipts and execution environments block a new draft', async () => {
  const h = harness(), project = draft();
  h.videoStore.set('legacy-active', { id: 'legacy-active', environmentId: 'env', revision: 1, scenes: [], exports: [],
    run: { status: 'stopping', phase: 'generating', sceneIds: [] } });
  project.execution = { ownerId: project.id, environmentId: 'env', videoProjectId: 'legacy-active' };
  await assert.rejects(h.service.ensure(project), error => error.code === 'director_simple_active');
  project.execution.ownerId = 'different-director'; project.execution.strategy = 'source-scenes-v1';
  await assert.rejects(h.service.ensure(project), error => error.code === 'director_simple_owner');
  delete project.execution;
  await assert.rejects(h.service.ensure(project, { executionEnvironmentId: 'other' }), error => error.code === 'director_simple_environment');
  assert.equal(h.counts().imageSubmitted, 0);
});

test('aborted draft stops the actual owned sequence and preserves its canceled state', async () => {
  const h = harness({ holdVideo: true }), project = draft(), controller = new AbortController();
  await assert.rejects(h.service.generate(project, { signal: controller.signal,
    onUpdate: state => { if (state.run?.status === 'running') controller.abort(); } }), { name: 'AbortError' });
  // The callback can cancel immediately after submission, before first poll.
  // The owned sequence must still be stopped, with no second generation.
  assert(h.calls.some(call => call[0] === 'stop'));
  assert.equal(h.counts().generated, 1);
});

test('completed shots count during a running batch while old selected takes do not count as regenerated', async () => {
  const h = harness({ holdVideo: true }), project = draft();
  project.execution = await h.service.ensure(project);
  const video = h.videoStore.get(project.execution.videoProjectId);
  const take = (scene, runId) => ({ promptId: runId + '-' + scene.id, runId, status: 'complete', outputsFinalized: true,
    settings: copy(scene.settings), files: [{ filename: scene.id + '.mp4', mimeType: 'video/mp4', url: '/owned/' + scene.id }] });
  const first = take(video.scenes[0], 'current-run'), oldSecond = take(video.scenes[1], 'previous-run');
  video.scenes[0].candidates = [first]; video.scenes[0].selectedCandidateId = first.promptId;
  video.scenes[1].candidates = [oldSecond]; video.scenes[1].selectedCandidateId = oldSecond.promptId;
  video.run = { id: 'current-run', status: 'running', phase: 'submitting', sceneIds: ['shot1', 'shot2'], currentSceneId: 'shot2', currentPromptId: null };
  const progress = await h.service.read(project);
  assert.equal(progress.shots[0].status, 'complete'); assert.equal(progress.shots[1].status, 'running');
  assert.equal(progress.progress.completed, 1); assert.equal(progress.progress.promptId, null, 'completed image job is not the current video job');
  video.run = { ...video.run, id: 'replacement-run', currentSceneId: 'shot1' };
  const replacing = await h.service.read(project);
  assert.equal(replacing.shots[0].status, 'running'); assert.equal(replacing.shots[1].status, 'queued');
  assert.equal(replacing.progress.completed, 0);
});

test('ordinary production sequence actually carries the displayed endpoint to the next native settings', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-simple-sequence-'));
  const jobs = new Map(), nativeSettings = [], frames = [], sourcesRead = [];
  const sources = { async read(env, id) { sourcesRead.push(id); return { buffer: Buffer.from('owned') }; },
    async source(env, body) { assert.match(body.dataUrl, /^data:image\/png/); return { id: 'actual-displayed-endpoint' }; } };
  const media = {
    async frame(env, body) { frames.push(copy(body)); return { dataUrl: 'data:image/png;base64,YQ==', time: body.time }; },
    async probe(env, { source }) { const job = jobs.get(source.promptId);
      return { duration: job.settings.frames / job.settings.fps, fps: job.settings.fps, width: 512, height: 768,
        filename: source.promptId + '.mp4', revision: 'a'.repeat(64) }; },
  };
  const videoProjects = await createComfyVideoProjects({ directory, pollMs: 1, getEnvironment: id => ({ id }), sources, media,
    async generate(env, { settings }) { nativeSettings.push(copy(settings)); const promptId = 'native-' + nativeSettings.length;
      const job = { environmentId: env, promptId, origin: 'composer-video', status: 'complete', outputsFinalized: true,
        settings: copy(settings), files: [{ filename: promptId + '.mp4', mimeType: 'video/mp4', url: '/native/' + promptId }] };
      jobs.set(promptId, job); return { job: copy(job), settings: copy(settings) }; },
    async getJob(env, id) { assert(jobs.has(id)); return copy(jobs.get(id)); }, async cancelJob() {} });
  t.after(async () => { await videoProjects.close(); assert(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    await rm(directory, { recursive: true, force: true }); });
  const project = draft(); project.plan.shots[0].sourceId = 'selected-first-image';
  assert(simplePlanCurrent(project.plan, project));
  const recipe = { id: project.recipeId, available: true, modes: ['reference'], supportsReferenceImages: true, supportsGuideImage: true,
    maxReferenceImages: 9, defaults: {}, limits: { frames: { min: 124, max: 362, step: 17, offset: 5 } } };
  const preflights = [];
  const service = createDirectorSimpleExecution({ videoProjects, sources, getEnvironment: id => ({ id }),
    videoCatalog: async () => ({ recipes: [recipe] }), videoPreflight: async (env, body) => preflights.push(copy(body)), pollMs: 1 });
  const result = await service.generate(project);
  assert.equal(result.status, 'complete'); assert.equal(nativeSettings.length, 2);
  assert.equal(nativeSettings[0].guideSourceId, 'selected-first-image');
  assert.equal(nativeSettings[1].guideSourceId, 'actual-displayed-endpoint');
  assert.deepEqual(nativeSettings[1].referenceSourceIds, ['selected-first-image']);
  assert(nativeSettings[1].prompt.startsWith(project.plan.shots[1].prompt));
  assert.match(nativeSettings[1].prompt, /Appearance memory <Picture 1>/);
  assert.equal(frames.length, 1); assert.equal(frames[0].promptId, 'native-1');
  assert(Math.abs(frames[0].time - (10 - 1 / 24)) < 1e-6, 'continuation uses visible trim endpoint, not padded native ending');
  assert(preflights.length >= 2); assert(preflights.every(body => body.requireGuideImage));
  assert(result.videoProject.scenes.every(scene => !scene.renderer));
  assert.equal(result.videoProject.directorVerification, undefined);
  assert.equal(result.videoProject.timeline.length, 2);
  assert.equal(result.videoProject.timeline[0].trimEnd, 10);
  assert(result.shots.every(shot => shot.status === 'complete' && !shot.stale));

  // A blank-reference film may author a motivated cut. The new project must
  // first exist without a fake reference, then acquire the real opening image
  // before its reference-target continuation can be normalized and generated.
  const cut = draft(); cut.id = 'director-cut';
  reauthor(cut, authored => { authored[1].connection = 'cut'; });
  const imageCalls = [];
  const cutService = createDirectorSimpleExecution({ videoProjects, sources: { ...sources,
    async source(env, body) {
      if (body.promptId) { assert.equal(body.promptId, 'cut-opening'); return { id: 'generated-cut-opening' }; }
      return sources.source(env, body);
    } }, getEnvironment: id => ({ id }), videoCatalog: async () => ({ recipes: [recipe] }), pollMs: 1,
    images: { async catalog() { return { recipes: [{ id: 'image', available: true, defaults: { width: 512, height: 768 } }] }; },
      async prepare(env, body) { return body; },
      async generate(env, body) { imageCalls.push(copy(body)); return { prompt_id: 'cut-opening' }; },
      async getJob() { return { promptId: 'cut-opening', status: 'complete', outputsFinalized: true, files: [{ filename: 'opening.png' }] }; } } });
  cut.execution = await cutService.ensure(cut);
  assert.equal(imageCalls.length, 1);
  assert.deepEqual(cut.execution.videoProject.scenes[1].continuation, { sceneId: 'shot1', candidateId: null, target: 'reference' });
  assert.deepEqual(cut.execution.videoProject.scenes[1].settings.referenceSourceIds, ['generated-cut-opening']);
  cut.execution = await cutService.ensure(cut);
  assert.equal(imageCalls.length, 1, 'ensure recovery reuses real imported opening');
  const finishedCut = await cutService.generate(cut);
  assert.equal(finishedCut.status, 'complete'); assert.equal(imageCalls.length, 1);
  assert.equal(nativeSettings.length, 4);
  assert.deepEqual(nativeSettings[3].referenceSourceIds, ['generated-cut-opening', 'actual-displayed-endpoint']);
  assert.match(nativeSettings[3].prompt, /Appearance memory <Picture 1>/);
  assert.match(nativeSettings[3].prompt, /Displayed previous state: <Picture 2>/);
  assert.equal(nativeSettings[3].guideSourceId, undefined, 'a source-authored cut remains a cut');

  const explicit = draft(); explicit.id = 'director-explicit-reference';
  explicit.references = Array.from({ length: 8 }, (_, index) => ({ id: 'reference-' + index, sourceId: 'user-source-' + index,
    label: 'User reference ' + index, role: 'character', description: '' }));
  explicit.story.characters.push({ id: 'new-identity', name: 'A new subject', appearance: 'A distinct new identity.',
    referenceIds: explicit.references.map(reference => reference.id) });
  reauthor(explicit, authored => { authored[1].connection = 'cut'; authored[1].characterIds.push('new-identity'); });
  explicit.plan.shots[0].sourceId = 'selected-first-image';
  const explicitResult = await service.generate(explicit);
  assert.equal(explicitResult.status, 'complete');
  const userIds = explicit.references.map(reference => reference.sourceId);
  assert.deepEqual(nativeSettings[4].referenceSourceIds, ['selected-first-image']);
  assert.deepEqual(nativeSettings[5].referenceSourceIds, [...userIds, 'actual-displayed-endpoint']);
  assert.equal(nativeSettings[4].referenceSourceIds.length, 1);
  assert.equal(nativeSettings[5].referenceSourceIds.length, 9, 'capacity belongs to each scene, not opening plus later boundary together');
  assert.equal(explicitResult.openingAppearance[explicit.plan.shots[1].id].role, 'omitted-at-native-capacity');

  const unrelated = draft(); unrelated.id = 'director-unrelated';
  unrelated.story.characters.push({ id: 'other-subject', name: 'A different subject', appearance: 'Different appearance.', referenceIds: [] });
  unrelated.story.locations.push({ id: 'other-place', name: 'A different place', description: 'An unrelated setting.', referenceIds: [] });
  reauthor(unrelated, authored => { authored[1].characterIds = ['other-subject']; authored[1].locationId = 'other-place'; authored[1].connection = 'cut'; });
  unrelated.plan.shots[0].sourceId = 'selected-first-image';
  const unrelatedResult = await service.generate(unrelated);
  assert.equal(unrelatedResult.status, 'complete');
  assert.deepEqual(nativeSettings[7].referenceSourceIds, ['actual-displayed-endpoint']);
  assert(!nativeSettings[7].prompt.includes('Appearance memory'), 'unrelated cast and place never receive opening memory');
  assert.equal(unrelatedResult.openingAppearance[unrelated.plan.shots[1].id], undefined);

  const audioProbes = [];
  media.probeAudio = async (env, body) => { audioProbes.push([env, copy(body)]); return { revision: 'a'.repeat(64), duration: 30,
    filename: 'current.wav', mimeType: 'audio/wav', url: '/api/music/current' }; };
  project.music = { audioTrack: { source: { kind: 'asset', assetId: 'prepared-music' }, sourceInfo: { revision: 'b'.repeat(64) } } };
  await assert.rejects(service.export(project), error => error.statusCode === 409 && /selected audio changed/.test(error.message),
    'the ordinary VideoProjects save verifies the prepared audio revision before film assembly');
  assert.deepEqual(audioProbes, [['env', { source: project.music.audioTrack.source, sourceRevision: 'b'.repeat(64) }]]);
  const rejected = await service.read(project);
  assert.equal(rejected.videoProject.audioTrack, null);
  assert.deepEqual(rejected.videoProject.exports, []);
  assert.equal(nativeSettings.length, 8, 'rejected music cannot regenerate any shot');
});

test('reference materials condition one opening instead of competing with its actual start frame in every video', async () => {
  const conditionedCalls = [];
  const adapter = {
    async catalog() { return { available: true, supportsReferences: true, maxReferenceImages: 2, profileId: 'qwen-image-2.1-edit',
      steps: 20, authoredOpeningReferences: { maxSourceReferences: 9 } }; },
    async prepare(env, body) { conditionedCalls.push(['prepare', env, copy(body)]); return { conditioning: 'reference', nativeInputCount: 2 }; },
    async generate(env, body) { conditionedCalls.push(['generate', env, copy(body)]); return { promptId: 'conditioned-opening-job' }; },
    async getJob() { return { promptId: 'conditioned-opening-job', status: 'complete', outputsFinalized: true,
      result: { id: 'owned-edited-result' }, files: [] }; },
    async resultSource(env, job) { conditionedCalls.push(['resultSource', env, copy(job)]);
      return { dataUrl: 'data:image/png;base64,YQ==', name: 'Authored first frame.png' }; },
  };
  const h = harness({ conditionedImages: adapter }), project = draft();
  project.references = Array.from({ length: 9 }, (_, index) => ({ id: 'material-' + index, sourceId: 'source-material-' + index,
    label: 'Material ' + index, role: index === 8 ? 'style' : 'auto', description: '' }));
  project.story.characters[0].referenceIds = project.references.slice(0, 8).map(reference => reference.id);
  reauthor(project);
  project.execution = await h.service.generate(project);
  assert.equal(h.counts().imageSubmitted, 0, 'reference edit replaces text image generation, not an additional image stage');
  assert.equal(conditionedCalls.filter(call => call[0] === 'generate').length, 1);
  const request = conditionedCalls.find(call => call[0] === 'generate')[2];
  assert.equal(request.references.length, 9, 'all relevant user materials reach the existing adapter');
  assert.equal(request.task.firstPromptAuthority.source, 'authored-scene-opening');
  assert.equal(request.task.firstPromptAuthority.taskFingerprint, request.task.fingerprint);
  assert(request.references.some(reference => reference.kind === 'style'));
  assert(request.references.slice(0, 8).every(reference => reference.kind === 'appearance-context'),
    'AI story links do not promote automatic input photographs into confirmed character roles');
  assert.equal(project.execution.opening.origin, 'reference-conditioned-opening');
  assert.equal(project.execution.opening.conditioning, 'reference');
  assert.equal(project.execution.opening.inputReferences.length, 9);
  const body = h.calls.find(call => call[0] === 'source')[2];
  assert.equal(body.dataUrl, 'data:image/png;base64,YQ==', 'reference-edit owned result uses resultSource import');
  const scenes = project.execution.videoProject.scenes;
  assert.deepEqual(scenes[0].settings.referenceSourceIds, ['opening-source']);
  assert.equal(scenes[0].settings.guideSourceId, 'opening-source');
  assert.deepEqual(scenes[1].settings.referenceSourceIds, ['opening-source'], 'prepared appearance memory replaces repeated raw input poses');
  assert(scenes[1].settings.referenceSourceIds.every(id => !project.references.some(reference => reference.sourceId === id)));
  assert.equal(scenes[1].settings.guideSourceId, undefined, 'actual endpoint is injected just before native generation');
  await h.service.ensure(project);
  assert.equal(conditionedCalls.filter(call => call[0] === 'generate').length, 1, 'completed conditioned opening is reused honestly');
});

test('unavailable conditioned opening is explicit and never falls back to an unrelated text image', async () => {
  const h = harness({ conditionedImages: { catalog: async () => ({ available: false, supportsReferences: false, reason: 'Install the reference model.' }), resultSource() {} } });
  const project = draft(); project.references = [{ id: 'look', sourceId: 'source-look', label: 'Appearance', role: 'auto', description: '' }];
  reauthor(project);
  await assert.rejects(h.service.ensure(project), error => error.code === 'director_simple_reference_opening_unavailable');
  assert.equal(h.counts().imageSubmitted, 0); assert.equal(h.counts().generated, 0);
});

test('aborting first-frame preparation cancels the acknowledged owned image job without a video submission', async () => {
  const h = harness({ holdImage: true }), project = draft(), controller = new AbortController();
  await assert.rejects(h.service.ensure(project, { signal: controller.signal,
    onUpdate: state => { if (state.opening?.promptId) controller.abort(); } }), { name: 'AbortError' });
  assert(h.calls.some(call => call[0] === 'cancelImage' && call[2] === 'opening-job'));
  assert.equal(h.counts().generated, 0); assert.equal(h.counts().imageSubmitted, 1);
});

test('an image acknowledgment arriving after cancellation remains owned and is canceled by its real ID', async () => {
  let release, announced;
  const gate = new Promise(resolve => { release = resolve; }), submitting = new Promise(resolve => { announced = resolve; });
  const h = harness({ imageAckGate: async () => { announced(); await gate; } }), project = draft(), controller = new AbortController();
  const pending = h.service.ensure(project, { signal: controller.signal });
  await submitting; controller.abort(); release();
  await assert.rejects(pending, { name: 'AbortError' });
  assert(h.calls.some(call => call[0] === 'cancelImage' && call[2] === 'opening-job'));
  const current = await h.service.read(project);
  assert.equal(current.opening.promptId, 'opening-job');
  assert.equal(h.counts().generated, 0); assert.equal(h.counts().imageSubmitted, 1);
});
