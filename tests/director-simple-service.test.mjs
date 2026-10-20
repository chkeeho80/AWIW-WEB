import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { createDirectorService } from '../backend/director.mjs';
import { simplePlanCurrent } from '../backend/director-simple-plan.mjs';
import { directorStoryFingerprint } from '../backend/director-story.mjs';

const copy = value => structuredClone(value);
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const narrative = { title: 'The Paper Boat', synopsis: 'A paper boat travels from a puddle into a stream.',
  bible: 'One small red paper boat, rainwater and a stream in a bright garden.',
  script: 'Rainwater lifts a red paper boat from a garden puddle. The boat drifts into a narrow stream and passes under a small wooden bridge.',
  endingPrompt: 'The red paper boat emerges from under the small bridge and floats down the stream.',
  characters: [], locations: [{ id: 'garden', name: 'Garden', description: 'A garden puddle connects to a stream beneath a small bridge.', referenceIds: [] }] };
function scenes(request) {
  return { shots: Object.fromEntries(request.allocation.map((slot, index) => [slot.id, {
    title: index ? 'Under the bridge' : 'Leaving the puddle', connection: index ? 'continue' : 'cut', characterIds: [], locationId: 'garden',
    startState: index ? 'The red paper boat floats at the stream entrance.' : request.assignedScene?.startState || 'The red paper boat rests in a garden puddle.',
    action: index ? 'The boat drifts under the wooden bridge and emerges downstream.' : 'Rainwater lifts the boat and carries it into the stream.',
    endState: index === request.allocation.length - 1 && request.assignedScene ? request.assignedScene.endState
      : index ? narrative.endingPrompt : 'The red paper boat floats at the stream entrance.',
    segments: [{ start: 0, end: slot.duration / 2, visual: index ? 'The red paper boat passes into shadow under the wooden bridge.' : 'Rainwater rises and lifts the red paper boat.',
      camera: 'A low tracking view follows the boat.', sound: 'Rainwater ripples.', dialogue: [] },
    { start: slot.duration / 2, end: slot.duration, visual: index ? 'The red paper boat emerges beyond the bridge and floats downstream.' : 'The boat leaves the puddle and enters the flowing stream.',
      camera: 'The low view follows the reached position.', sound: 'The stream murmurs continuously.', dialogue: [] }],
  }])) };
}
function eventScenes(request) {
  const allocation = request.allocation, size = allocation.length <= 3 ? allocation.length : 2;
  return { scenes: Array.from({ length: Math.ceil(allocation.length / size) }, (_, index) => ({
    title: index ? 'Reaching the stream' : 'Leaving the puddle',
    startState: index ? 'The red paper boat has reached the stream.' : 'The red paper boat rests in a garden puddle.',
    action: index ? 'The boat passes under the wooden bridge and emerges downstream.' : 'Rainwater lifts the boat and carries it toward the stream.',
    endState: index === Math.ceil(allocation.length / size) - 1 ? narrative.endingPrompt : 'The boat has reached the stream.',
    characterIds: [], locationId: 'garden',
  })) };
}
async function until(service, id, predicate) {
  for (let index = 0; index < 1000; index++) {
    const project = await service.read(id);
    if (predicate(project)) { await tick(); return service.read(id); }
    await tick();
  }
  throw new Error('The bounded simple Director service fixture did not finish.');
}
const aiFinished = (service, id) => until(service, id, project => !['queued', 'running'].includes(project.ai?.status));

async function fixture(t) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-director-simple-service-'));
  const calls = [], driverCalls = [], states = new Map();
  let failStage = '', sceneGate, generationGate, service, failSceneAt = 0, sceneCalls = 0, invalidTiming = false;
  const runtime = {
    async status() { return { ready: true, selectedModelIds: ['writer'], runtime: { installed: true },
      models: [{ id: 'writer', name: 'Writer', installed: true, context: 16384 }] }; },
    async generate(args) {
      const request = JSON.parse(args.messages[1].content), stage = args.schema.properties.shots ? 'scenes' : args.schema.properties.scenes ? 'outline' : 'story';
      calls.push({ stage, request: copy(request), schema: copy(args.schema), maxTokens: args.maxTokens });
      if (stage === 'scenes') sceneCalls++;
      if (stage === 'scenes' && sceneGate && ++sceneGate.seen === sceneGate.at) { sceneGate.entered.resolve(); await sceneGate.release.promise; args.signal.throwIfAborted(); }
      if (failStage === stage || stage === 'scenes' && failSceneAt === sceneCalls) throw Object.assign(new Error('Explicit malformed mock output.'), { code: 'invalid-ai-output', retryableOutput: true });
      const output = stage === 'scenes' ? scenes(request) : stage === 'outline' ? eventScenes(request) : copy(narrative);
      if (stage === 'scenes' && invalidTiming) Object.values(output.shots)[0].segments[0].start = 1;
      return output;
    },
  };
  const owned = (project, status, completedIds = []) => ({ strategy: 'source-scenes-v1', ownerId: project.id, environmentId: project.environmentId,
    executionEnvironmentId: project.environmentId, videoProjectId: 'video_' + project.id, status,
    planComparisonAvailable: true, planChanged: false, timelinePending: false,
    shots: project.plan.shots.map(shot => {
      const completed = status === 'complete' || completedIds.includes(shot.id);
      return { id: shot.id, status: completed ? 'complete' : 'pending', promptId: completed ? 'job_' + shot.id : null,
        files: completed ? [{ filename: shot.id + '.mp4', url: '/mock/' + shot.id + '.mp4' }] : [] };
    }),
    run: status === 'running' ? { status: 'running', currentSceneId: project.plan.shots[0].id } : null,
    progress: { phase: status === 'ready' ? 'prepared' : status, sceneId: project.plan.shots[0].id }, exports: [] });
  const remember = value => { states.set(value.ownerId, copy(value)); return copy(value); };
  const simpleExecution = {
    async preflight(project) { driverCalls.push('preflight'); assert.ok(simplePlanCurrent(project.plan, project)); },
    async ensure(project, options) { driverCalls.push('ensure'); assert.equal(options.executionEnvironmentId, 'environment_1'); return remember(owned(project, 'ready')); },
    async generate(project, options) {
      driverCalls.push('generate'); assert.equal(project.execution.status, 'ready');
      await options.onUpdate(remember(owned(project, 'running')));
      if (generationGate) { generationGate.entered.resolve(); await generationGate.release.promise; options.signal.throwIfAborted(); }
      const selectedIds = options.shotIds || project.plan.shots.map(shot => shot.id);
      return remember(owned(project, selectedIds.length === project.plan.shots.length ? 'complete' : 'partial', selectedIds));
    },
    async snapshot(project) { return copy(states.get(project.id) || project.execution); },
    async stop(project) { driverCalls.push('stop'); return remember({ ...(states.get(project.id) || owned(project, 'ready')), status: 'canceled', run: null }); },
    async export(project, options) {
      driverCalls.push('export'); assert.equal(project.execution.status, 'complete'); assert.equal(options.format, 'mp4');
      return remember({ ...project.execution, exports: [{ id: 'film_1', status: 'complete', format: 'mp4',
        filename: 'Paper Boat.mp4', url: '/mock/Paper%20Boat.mp4', fileAvailable: true, saveStatus: 'saved',
        outputPath: path.join(dataDir, 'output', 'Paper Boat.mp4'), assetId: 'asset_film_1' }] });
    },
  };
  const legacy = new Proxy({ durationLimits() { return { minSeconds: 4, maxSeconds: 6, maxShots: 96 }; } }, {
    get(target, key) { if (key in target) return target[key]; return () => { assert.fail('The legacy driver must not execute this simple plan: ' + String(key)); }; },
  });
  const options = { dataDir, runtime, execution: legacy, simpleExecution, pollMs: 0,
    getEnvironment: async id => ({ id, name: 'Mock environment' }) };
  service = await createDirectorService(options);
  t.after(async () => {
    sceneGate?.release.resolve(); generationGate?.release.resolve(); await service.close();
    const resolved = path.resolve(dataDir), temporary = path.resolve(os.tmpdir()) + path.sep;
    assert.ok(resolved.startsWith(temporary)); await rm(resolved, { recursive: true, force: true });
  });
  return { dataDir, calls, driverCalls, get service() { return service; },
    fail(stage) { failStage = stage; },
    failScene(number) { failSceneAt = number; sceneCalls = 0; },
    invalidTiming() { invalidTiming = true; },
    gateScenes(at = 1) { sceneGate = { entered: deferred(), release: deferred(), at, seen: 0 }; return sceneGate; },
    gateGeneration() { generationGate = { entered: deferred(), release: deferred() }; return generationGate; },
    async restart() { await service.close(); service = await createDirectorService(options); },
    injectStaleReview(id) {
      // Model a pre-existing server record, not a client permission to submit
      // approval metadata. Only this fixture owns its temporary database.
      const db = new DatabaseSync(path.join(dataDir, 'director', 'director.sqlite3'));
      try {
        const value = JSON.parse(db.prepare('SELECT payload FROM director_projects WHERE id=?').get(id).payload);
        value.planSemanticReview = { version: 2, status: 'stale', scope: 'whole-plan-preproduction' };
        db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), id);
      } finally { db.close(); }
    },
  };
}
async function createStory(f, input = {}) {
  let project = await f.service.create({ environmentId: 'environment_1', recipeId: 'minimax-h3', targetSeconds: 12, language: 'English', spokenLanguage: 'English', ...input });
  await f.service.story(project.id, { revision: project.revision, mode: 'random' });
  project = await aiFinished(f.service, project.id); assert.equal(project.ai.status, 'complete', project.ai.error); return project;
}
async function createPlan(f, project = null) {
  project ||= await createStory(f);
  await f.service.plan(project.id, { revision: project.revision });
  project = await aiFinished(f.service, project.id); assert.equal(project.ai.status, 'complete', project.ai.error); return project;
}

test('default source-scenes service arranges events once and writes each event once, preserving content through save and restart', async t => {
  const f = await fixture(t); let project = await createStory(f);
  f.injectStaleReview(project.id); project = await f.service.read(project.id);
  project = await createPlan(f, project);
  assert.deepEqual(f.calls.map(call => call.stage), ['story', 'outline', 'scenes']);
  assert.equal(project.planSemanticReview, undefined); assert.equal(project.story.script, narrative.script);
  assert.equal(project.plan.shots.length, 2); assert.ok(simplePlanCurrent(project.plan, project));
  const metadata = copy(project.plan.simplePlan), prompts = project.plan.shots.map(shot => shot.prompt);
  const actualWritten = scenes(f.calls[2].request);
  assert.equal(metadata.scenes.length, 1);
  assert.deepEqual(metadata.scenes[0].shotIds, project.plan.shots.map(shot => shot.id));
  assert.deepEqual(metadata.authored.map(({ id, ...scene }) => [id, scene]), Object.entries(actualWritten.shots));
  assert.ok(prompts[1].includes('The red paper boat emerges beyond the bridge and floats downstream.'));
  assert.equal(project.plan.review, undefined); assert.equal(metadata.semanticApproval, undefined);
  project = await f.service.save(project.id, { revision: project.revision, plan: project.plan });
  assert.deepEqual(project.plan.simplePlan, metadata); assert.deepEqual(project.plan.shots.map(shot => shot.prompt), prompts);
  assert.ok(simplePlanCurrent(project.plan, project));
  await f.restart(); project = await f.service.read(project.id);
  assert.ok(simplePlanCurrent(project.plan, project)); assert.deepEqual(project.plan.simplePlan, metadata);
});

test('Generate publishes background progress and Export routes the completed film through the simple driver', async t => {
  const f = await fixture(t); let project = await createPlan(f), gate = f.gateGeneration();
  assert.equal(project.plan.storyFingerprint, directorStoryFingerprint(project.story), JSON.stringify({ plan: project.plan.storyFingerprint, stored: project.story.fingerprint, current: directorStoryFingerprint(project.story), status: project.story.status }));
  const queued = await f.service.generate(project.id, { revision: project.revision });
  assert.equal(queued.production.status, 'queued'); await gate.entered.promise;
  project = await f.service.read(project.id);
  assert.equal(project.production.status, 'running'); assert.equal(project.execution.status, 'running');
  assert.equal(project.execution.ownerId, project.id); assert.equal(project.production.phase, 'running');
  gate.release.resolve();
  project = await until(f.service, project.id, value => !['queued', 'running'].includes(value.production?.status));
  assert.equal(project.production.status, 'complete', project.production.error); assert.equal(project.production.completedShots, 2);
  assert.equal(project.execution.status, 'complete'); assert.ok(simplePlanCurrent(project.plan, project));
  project = await f.service.export(project.id, { revision: project.revision, format: 'mp4' });
  assert.equal(project.execution.exports[0].assetId, 'asset_film_1');
  assert.equal(project.execution.exports[0].filename, 'Paper Boat.mp4');
  assert.equal(project.execution.exports[0].saveStatus, 'saved');
  assert.deepEqual(f.driverCalls, ['preflight', 'ensure', 'generate', 'export']);
  assert.deepEqual(f.calls.map(call => call.stage), ['story', 'outline', 'scenes']);
});

test('multiple events are written independently in order and published atomically with the source story unchanged', async t => {
  const f = await fixture(t), story = await createStory(f, { targetSeconds: 24 });
  const project = await createPlan(f, story);
  assert.deepEqual(f.calls.map(call => call.stage), ['story', 'outline', 'scenes', 'scenes']);
  assert.equal(project.plan.simplePlan.scenes.length, 2);
  assert.equal(project.plan.shots.reduce((sum, shot) => sum + shot.duration, 0), 24);
  assert.equal(project.story.script, narrative.script);
  assert.equal(project.ai.completedStages, 3); assert.equal(project.ai.totalStages, 3);
  const [first, second] = f.calls.filter(call => call.stage === 'scenes');
  assert.deepEqual(first.request.allocation.map(slot => slot.id), project.plan.simplePlan.scenes[0].shotIds);
  assert.deepEqual(second.request.allocation.map(slot => slot.id), project.plan.simplePlan.scenes[1].shotIds);
  assert.equal(first.request.precedingShot, undefined);
  assert.equal(second.request.precedingShot.endState, project.plan.shots[1].endState);
  assert.equal(second.request.precedingShot.prompt, undefined, 'previous full prompts are not accumulated into later calls');
  assert.deepEqual(project.plan.shots.map(shot => shot.connection), ['cut', 'continue', 'cut', 'continue']);
  const metadata = copy(project.plan.simplePlan);
  await f.service.save(project.id, { revision: project.revision, plan: project.plan });
  await f.restart(); const restored = await f.service.read(project.id);
  assert.deepEqual(restored.plan.simplePlan, metadata); assert.ok(simplePlanCurrent(restored.plan, restored));
});

test('failure in a later event keeps the entire previous plan and does not retry or publish the earlier new event', async t => {
  const f = await fixture(t); let project = await createPlan(f, await createStory(f, { targetSeconds: 24 }));
  const oldPlan = copy(project.plan), count = f.calls.length;
  f.failScene(2); await f.service.plan(project.id, { revision: project.revision });
  project = await aiFinished(f.service, project.id);
  assert.equal(project.ai.status, 'failed'); assert.deepEqual(project.plan, oldPlan);
  assert.deepEqual(f.calls.slice(count).map(call => call.stage), ['outline', 'scenes', 'scenes']);
  assert.equal(f.driverCalls.length, 0, 'an incomplete new plan cannot prepare or submit video');
});

test('canceling a later event keeps the old complete plan and never publishes a partial event plan', async t => {
  const f = await fixture(t); let project = await createPlan(f, await createStory(f, { targetSeconds: 24 }));
  const oldPlan = copy(project.plan), count = f.calls.length, gate = f.gateScenes(2);
  await f.service.plan(project.id, { revision: project.revision }); await gate.entered.promise;
  const working = await f.service.read(project.id);
  assert.equal(working.ai.completedStages, 2); assert.deepEqual(working.plan, oldPlan);
  f.service.cancelAi(project.id); gate.release.resolve(); project = await aiFinished(f.service, project.id);
  assert.equal(project.ai.status, 'canceled'); assert.deepEqual(project.plan, oldPlan);
  assert.equal(f.calls.length - count, 3); assert.equal(f.driverCalls.length, 0);
});

test('invalid native timing retains the rejected output for diagnosis without another writer call', async t => {
  const f = await fixture(t); let project = await createPlan(f);
  const oldPlan = copy(project.plan), count = f.calls.length;
  f.invalidTiming(); await f.service.plan(project.id, { revision: project.revision });
  project = await aiFinished(f.service, project.id);
  assert.equal(project.ai.status, 'failed'); assert.deepEqual(project.plan, oldPlan);
  assert.deepEqual(f.calls.slice(count).map(call => call.stage), ['outline', 'scenes']);
  assert.equal(project.ai.outputRepairs.length, 1);
  assert.equal(Object.values(project.ai.outputRepairs[0].output.shots)[0].segments[0].start, 1);
  assert.equal(f.driverCalls.length, 0);
});

test('a completed selected shot finishes its production request while the remaining film correctly stays partial', async t => {
  const f = await fixture(t); let project = await createPlan(f);
  const selectedId = project.plan.shots[0].id, remainingId = project.plan.shots[1].id;
  const queued = await f.service.generate(project.id, { revision: project.revision, shotIds: [selectedId] });
  assert.equal(queued.production.status, 'queued');
  project = await until(f.service, project.id, value => !['queued', 'running'].includes(value.production?.status));
  assert.equal(project.production.status, 'complete', project.production.error);
  assert.equal(project.production.completedShots, 1);
  assert.equal(project.execution.status, 'partial');
  assert.equal(project.execution.shots.find(shot => shot.id === selectedId).status, 'complete');
  assert.equal(project.execution.shots.find(shot => shot.id === remainingId).status, 'pending');
  assert.equal(project.execution.exports.length, 0);
  assert.deepEqual(f.driverCalls, ['preflight', 'ensure', 'generate']);
  assert.deepEqual(f.calls.map(call => call.stage), ['story', 'outline', 'scenes']);
  assert.ok(simplePlanCurrent(project.plan, project));
});

test('malformed Story and scene responses stop after one attempt without replacing saved creative content', async t => {
  for (const stage of ['story', 'outline', 'scenes']) await t.test(stage, async t => {
    const f = await fixture(t); let project;
    if (stage !== 'story') project = await createPlan(f);
    else project = await createStory(f);
    const before = copy({ story: project.story, plan: project.plan }), start = f.calls.length;
    f.fail(stage);
    if (stage === 'story') await f.service.story(project.id, { revision: project.revision, mode: 'random' });
    else await f.service.plan(project.id, { revision: project.revision });
    project = await aiFinished(f.service, project.id);
    assert.equal(project.ai.status, 'failed'); assert.equal(f.calls.length - start, stage === 'scenes' ? 2 : 1);
    assert.deepEqual(project.plan, before.plan);
    // Planning may adopt a Story draft's status, never change its authored body.
    assert.equal(project.story.script, before.story.script);
  });
});

test('canceling scene authoring preserves the previous plan and cancellation does not schedule another native request', async t => {
  const f = await fixture(t); let project = await createPlan(f), oldPlan = copy(project.plan), count = f.calls.length;
  const gate = f.gateScenes(); await f.service.plan(project.id, { revision: project.revision }); await gate.entered.promise;
  f.service.cancelAi(project.id); gate.release.resolve();
  project = await aiFinished(f.service, project.id);
  assert.equal(project.ai.status, 'canceled'); assert.deepEqual(project.plan, oldPlan); assert.equal(f.calls.length, count + 2);
});

test('canceling background simple generation stops the owned driver and retains authored scenes', async t => {
  const f = await fixture(t); let project = await createPlan(f), oldPlan = copy(project.plan);
  const gate = f.gateGeneration(); await f.service.generate(project.id, { revision: project.revision }); await gate.entered.promise;
  project = await f.service.read(project.id); f.service.cancelProduction(project.id, { revision: project.revision }); gate.release.resolve();
  project = await until(f.service, project.id, value => !['queued', 'running'].includes(value.production?.status));
  assert.equal(project.production.status, 'canceled'); assert.equal(project.execution.status, 'canceled');
  assert.ok(f.driverCalls.includes('stop')); assert.deepEqual(project.plan, oldPlan); assert.ok(simplePlanCurrent(project.plan, project));
});
