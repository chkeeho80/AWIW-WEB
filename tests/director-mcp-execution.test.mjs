import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, relative, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { createDirectorService } from '../backend/director.mjs';
import { directorStoryFingerprint } from '../backend/director-story.mjs';
import { directorPlanFingerprint } from '../backend/director-review.mjs';
import { directorMcpExecutionDigest as digest } from '../backend/director-mcp-fingerprint.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';
import { directorDerivedReferenceDependencies } from '../backend/director-mcp-derived-references.mjs';
import { directorFilmBasis, DIRECTOR_FILM_REVIEW_PROFILE } from '../backend/director-mcp-film-policy.mjs';
import { createDirectorMcpAuthoring } from '../backend/director-mcp-authoring.mjs';
import { createDirectorMcpGuidance, directorMcpRecipeRules } from '../backend/director-mcp-guidance.mjs';

const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
const generationTopics = (await Promise.all(['planning', 'recipe-rules'].map(topic => createDirectorMcpGuidance().read({ topic })))).map(value => value.appliedGuidance.topics[0]);
const executionRecipe = value => ({ id: value.recipeId, version: 1 });
const generationGuidance = selected => ({ guidanceVersion: 'director-film-guidance-v1', topics: structuredClone(generationTopics), recipeRules: directorMcpRecipeRules(selected) });

function repairFilmAdapter() {
  const unreachable = () => { throw Error('This generation repair test must not render or derive any media.'); };
  return { media: {
    async probeSource(environmentId, { source, sourceRevision }) {
      const revision = digest(source); assert.equal(sourceRevision, revision);
      return { source, sourceRevision: revision, revision, width: 64, height: 64, fps: 24, duration: 5, hasAudio: false };
    }, compileRender: unreachable, startRender: unreachable, inspectRender: unreachable, cancelRender: unreachable,
    saveRender: unreachable, readRendered: unreachable,
  }, evidence: {
    capabilities: () => ({ pixels: 'verified', temporal: 'verified', audio: 'unverified', audiovisual: 'unverified' }),
    prepare: unreachable, read: unreachable,
  } };
}
const story = () => ({ title: '빛', synopsis: '빛이 방에 들어온다.', bible: '빈 방.', script: '창문으로 빛이 들어온다.', endingPrompt: 'A room is filled with warm light.',
  characters: [], locations: [{ id: 'room', name: '방', description: '빈 방.' }],
  beats: [{ id: 'light', title: '빛', description: '빛이 들어온다.', cause: '아침.', result: '방이 밝다.', weight: 1, characterIds: [], locationId: 'room' }] });
const shot = id => ({ id, title: id, description: 'Sunlight enters a room.', prompt: 'Sunlight slowly enters an empty room.', duration: 5, connection: 'cut',
  beatId: 'light', characterIds: [], locationId: 'room', startState: 'Dark room.', action: 'Sunlight enters.', endState: 'A bright room.', dialogue: [], sound: { ambience: '', effects: '', music: '' } });
function assertGenerationSummary(summary, projectId) {
  assert.equal(summary.scope, 'native-shot-generation'); assert.equal(summary.completionAuthority, 'film-state');
  assert.deepEqual(summary.filmStateReadReference, { projectId, path: '/api/director/mcp/projects/' + projectId + '/film', toolName: 'awiw_app_director_film_get' });
  for (const key of ['reviewSave', 'selection', 'assembly', 'delivery', 'completed']) assert.equal(Object.hasOwn(summary, key), false, key + ' is not a generation summary authority.');
}
function snapshot(project, input) {
  const selected = project.plan.shots.find(item => item.id === input.shotId);
  const value = { schemaVersion: 1, compilerVersion: 'fixture-v1', projectId: project.id, authoringRevision: project.revision,
    shotId: selected.id, originalShotIndex: project.plan.shots.indexOf(selected), environmentId: project.environmentId, recipeId: project.recipeId, recipeVersion: 1,
    storyFingerprint: directorStoryFingerprint(project.story), planFingerprint: directorPlanFingerprint(project.plan), shotFingerprint: digest(selected),
    workSettingsFingerprint: digest({ recipeId: project.recipeId, videoSettings: project.videoSettings || {} }),
    requirementsFingerprint: digest(project.authoring.requirements || []),
    appliedGuidance: structuredClone(project.authoring.appliedGuidance), appliedGuidanceFingerprint: digest(project.authoring.appliedGuidance),
    recipe: executionRecipe(project), recipeRules: directorMcpRecipeRules(executionRecipe(project)),
    executionBinding: { environmentId: project.environmentId, installationId: 'fixture-installation' }, sourceReceipts: [],
    scene: { id: selected.id, name: selected.title, settings: { prompt: input.executionInput.prompt, frames: 121, fps: 24, ...(input.executionInput.settings || {}) }, random: false, trimStart: 0, trimEnd: 5, continuation: null },
    requestedDuration: 5, generatedDuration: 121 / 24, visibleRange: { start: 0, end: 5 } };
  return { ...value, snapshotFingerprint: digest(value) };
}
function guidanceSnapshot(project, input) {
  const content = snapshot(project, input); delete content.snapshotFingerprint;
  content.appliedGuidance = structuredClone(project.authoring.appliedGuidance ?? null);
  content.appliedGuidanceFingerprint = digest(content.appliedGuidance);
  return { ...content, snapshotFingerprint: digest(content) };
}

test('known failed shot repair is checked before compile and reservation while an unrelated shot remains available', async t => {
  const f = await fixture(t, { externalFilm: repairFilmAdapter() }), id = await f.setup();
  const film = f.service.mcpFilm, source = { kind: 'asset', assetId: 'repair_source' }, sourceRevision = digest(source);
  const input = extra => ({ requestId: randomUUID(), expectedRevision: f.authoring.get(id).project.revision, ...extra });
  const adopted = await film.adopt(id, input({ assetId: source.assetId, sourceRevision, shotId: 'one', candidateId: 'old', purpose: 'Keep the old known source.' }));
  await film.editSave(id, input({ reason: 'Use the existing first shot.', placements: [{ id: 'first', shotId: 'one', operationId: adopted.candidateOperationId,
    sourceRevision, sourceIn: 0, sourceOut: 5 }] }));
  const project = f.authoring.get(id).project, target = { kind: 'placement', placementId: 'first' };
  const guidance = await createDirectorMcpGuidance().read({ topic: 'film-review' });
  const fingerprint = directorFilmBasis(project, { target, source, sourceRevision, range: { start: 0, end: 5 }, shot: project.plan.shots[0] });
  const observed = await film.reviewSave(id, input({ target, basisFingerprint: fingerprint, profileVersion: DIRECTOR_FILM_REVIEW_PROFILE,
    appliedGuidance: guidance.appliedGuidance, evidenceIds: [], consumption: { method: 'ordered-frames', parts: [] },
    items: ['visual-integrity', 'intended-action'].map(id => ({ id, result: 'uncertain', observed: 'Exact source has a newly reported uncertainty; no repair is chosen yet.' })) }));
  const before = f.authoring.get(id).project, baselineCompiles = f.calls.filter(item => item.kind === 'compile').length;
  await assert.rejects(f.owner.generate(id, f.input(id)), error => error.code === 'director_film_repair_plan_required' && error.requiredRepairs[0].judgmentId === observed.judgment.id);
  assert.deepEqual(f.authoring.get(id).project, before); assert.equal(f.owner.summary(id).policy.reserved, 0);
  assert.equal(f.calls.filter(item => item.kind === 'compile').length, baselineCompiles);
  const unrelated = await f.owner.generate(id, f.input(id, { shotId: 'two', todoId: 'todo_two', purpose: '후보 2' }));
  await f.wait(unrelated.operation.id, 'running'); f.succeed(unrelated.operation.id); await f.wait(unrelated.operation.id, 'succeeded');
  const choice = await createDirectorMcpGuidance().read({ topic: 'repair-choice' });
  const repairs = [{ judgmentId: observed.judgment.id, appliedGuidance: choice.appliedGuidance,
    decisions: ['visual-integrity', 'intended-action'].map(defectId => ({ defectId,
      options: [{ action: 'change-seed', assessment: 'A new take can address this exact visual/action uncertainty.' }, { action: 'stop', assessment: 'Preserve the source and retain the uncertainty.' }],
      chosenAction: 'change-seed', reason: 'Compare a new take with stopping before one explicitly requested replacement.' })) }];
  const body = f.input(id, { repairs }), accepted = await f.owner.generate(id, body);
  await f.wait(accepted.operation.id, 'running');
  assert.deepEqual(f.owner.operationGet(accepted.operation.id).operation.repairs, repairs);
  f.succeed(accepted.operation.id); await f.wait(accepted.operation.id, 'succeeded');
  await f.restart(); const replay = await f.owner.generate(id, body);
  assert.equal(replay.reused, true); assert.equal(replay.operation.id, accepted.operation.id);
  assert.equal(f.calls.filter(item => item.kind === 'start' && item.op.id === accepted.operation.id).length, 1);
  assert.equal(f.service.mcpFilm.state(id).completed, false, 'Generation success cannot review or complete the Film.');
});

async function fixture(t, overrides = {}) {
  const parent = await ensureDevelopmentDirectory(undefined, 'runs', 'director-mcp-stage-b2-2026-10-21', 'owner-tests');
  const directory = await mkdtemp(join(parent, 'data-'));
  const observations = new Map(), calls = [], events = [], waiters = new Set(), handles = [];
  let service;
  const driver = {
    readGuidanceRecipe: async project => executionRecipe(project),
    compile: async (project, input) => { calls.push({ kind: 'compile', project: structuredClone(project), input: structuredClone(input) }); return snapshot(project, input); },
    start: async (op, callbacks) => {
      calls.push({ kind: 'start', op: structuredClone(op) });
      await callbacks.onPrepared(); await callbacks.onPrepared();
      const receipt = { videoProjectId: 'child_' + op.id, runId: 'run_' + op.id, environmentId: op.snapshot.environmentId, promptId: 'prompt_' + op.id };
      observations.set(op.id, { status: 'running', receipt }); await callbacks.onReceipt(receipt); return receipt;
    },
    inspect: async op => { calls.push({ kind: 'inspect', id: op.id }); return structuredClone(observations.get(op.id) || { status: 'unknown' }); },
    cancel: async op => { calls.push({ kind: 'cancel', id: op.id }); return structuredClone(observations.get(op.id) || { status: 'unknown' }); },
    ...overrides,
  };
  const unavailable = kind => () => { assert.fail('Hidden local operation: ' + kind); };
  const options = { dataDir: directory, runtime: { generate: unavailable('writer'), status: unavailable('writer-status') },
    modelState: unavailable('models'), execution: { generate: unavailable('legacy-video'), snapshot: unavailable('legacy-snapshot') },
    production: { start: unavailable('producer') }, externalExecution: driver, externalFilm: overrides.externalFilm, pollMs: 10,
    onActivity: event => {
      events.push(structuredClone(event));
      for (const waiter of [...waiters]) if (event.kind === 'director-operation' && event.data.id === waiter.id && waiter.matches()) {
        clearTimeout(waiter.timer); waiters.delete(waiter); waiter.resolve(event.data);
      }
    } };
  const open = async () => { service = await createDirectorService(options); };
  await open();
  t.after(async () => { for (const waiter of waiters) { clearTimeout(waiter.timer); waiter.reject(Error('Fixture closed.')); } await service.close(); for (const handle of handles) handle.close();
    const child = relative(parent, directory); assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(directory, { recursive: true, force: true }); });
  return {
    get service() { return service; }, get owner() { return service.mcpExecution; }, get authoring() { return service.mcpAuthoring; },
    calls, observations, events, driver, directory,
    openDatabase() { const db = new DatabaseSync(join(directory, 'director', 'director.sqlite3')); handles.push(db); return db; },
    async restart() { await service.close(); await open(); },
    async setup() {
      const created = await service.mcpAuthoring.create({ requestId: randomUUID(), genre: 'film', inputMode: 'blank', originalRequest: '원문을 보존한다.', environmentId: 'env_one', recipeId: 'fixture-video', targetSeconds: 15 });
      const id = created.project.id;
      await service.mcpAuthoring.save(id, { requestId: randomUUID(), expectedRevision: 1, story: story(), plan: { title: '빛', shots: ['one', 'two', 'three'].map(shot) },
        appliedGuidance: generationGuidance({ id: 'fixture-video', version: 1 }) });
      service.mcpExecution.todosSave(id, { requestId: randomUUID(), expectedRevision: 2,
        items: ['one', 'two', 'three'].map((shotId, index) => ({ id: 'todo_' + shotId, shotId, purpose: '후보 ' + (index + 1), state: 'planned', nextAction: '원본 결과를 확인한다.' })) });
      return id;
    },
    input(id, patch = {}) { return { requestId: randomUUID(), expectedRevision: service.mcpAuthoring.get(id).project.revision,
      shotId: 'one', candidateId: 'candidate_' + randomUUID(), purpose: '후보 1', todoId: 'todo_one', expectedPolicyVersion: service.mcpExecution.summary(id).policy.version,
      executionInput: { prompt: 'Sunlight slowly enters an empty room.' }, ...patch }; },
    wait(id, statuses) {
      statuses = Array.isArray(statuses) ? statuses : [statuses];
      const matches = () => { const op = service.mcpExecution.operationGet(id).operation;
        // Native dispatch preparation precedes its ACK. Tests that subsequently
        // complete the mock job must wait for that exact ACK, not a brief state.
        return statuses.includes(op.status) && (op.status !== 'running' || Boolean(op.receipt?.promptId)); };
      if (matches()) return Promise.resolve(service.mcpExecution.operationGet(id).operation);
      return new Promise((resolve, reject) => { const waiter = { id, statuses, resolve, reject, matches };
        waiter.timer = setTimeout(() => { waiters.delete(waiter); reject(Error('Expected owned operation state: ' + statuses.join(','))); }, 15000); waiters.add(waiter); });
    },
    succeed(id) { const previous = observations.get(id); observations.set(id, { ...previous, status: 'succeeded', result: { files: [{ fileIndex: 0, filename: 'fixture.mp4', url: '/fixture/video', duration: 121 / 24 }], duration: 121 / 24 } }); },
  };
}

test('one exact shot is durably admitted, duplicate native callbacks charge once and native success remains unreviewed', async t => {
  const f = await fixture(t), id = await f.setup(), input = f.input(id), original = f.authoring.get(id).project;
  const accepted = await f.owner.generate(id, input), opId = accepted.operation.id;
  assert.equal(accepted.operation.status, 'queued'); assert.equal(accepted.project.revision, 4);
  assertGenerationSummary(accepted.execution, id);
  assert.deepEqual(accepted.execution.policy, { version: 1, maxNewCandidates: null, spent: 0, reserved: 1,
    countingBasis: 'durably prepared native submission attempts, not completed files or measured GPU time', gpuSeconds: null });
  await f.wait(opId, 'running');
  assert.equal(f.owner.summary(id).policy.spent, 1); assert.equal(f.owner.summary(id).policy.reserved, 0);
  assert.equal(f.calls.filter(call => call.kind === 'start').length, 1);
  assert.equal(f.calls.find(call => call.kind === 'compile').input.shotId, 'one');
  assert.deepEqual(f.authoring.get(id).project.story, original.story); assert.deepEqual(f.authoring.get(id).project.plan, original.plan);
  assert.equal(f.service.readState(id).active, true);
  f.succeed(opId); await f.wait(opId, 'succeeded');
  const finished = f.owner.operationGet(opId).operation;
  assert.equal(finished.completed, false); assert.equal(finished.reviewStatus, 'not-evaluated'); assert.equal(finished.filmStatus, 'awaiting-ai');
  assert.equal(finished.stale, false); assert.equal(f.service.readState(id).active, false);
  const after = f.authoring.get(id).project.revision;
  f.owner.operationGet(opId); f.authoring.resume(id, after); assert.equal(f.authoring.get(id).project.revision, after);
  assert.equal(after, 4, 'Status polling never increments the authored revision.');
  const receipt = f.authoring.request(input.requestId, { includeInput: true });
  assert.deepEqual(receipt.authoredInput, input); assert.equal(receipt.receipt.operationId, opId);
});

test('same ID concurrent compile and replay after revision changes or restart return one operation and one native start', async t => {
  const ready = deferred(), release = deferred(); let compiled = 0;
  const f = await fixture(t, { compile: async (project, input) => { if (++compiled === 2) ready.resolve(); await release.promise; return snapshot(project, input); } });
  const id = await f.setup(), input = f.input(id), one = f.owner.generate(id, input), two = f.owner.generate(id, structuredClone(input));
  await ready.promise; release.resolve(); const [a, b] = await Promise.all([one, two]);
  assert.equal(a.operation.id, b.operation.id); assert.deepEqual([a.reused, b.reused].sort(), [false, true]);
  await f.wait(a.operation.id, 'running'); await f.restart();
  const replay = await f.owner.generate(id, structuredClone(input));
  assert.equal(replay.operation.id, a.operation.id); assert.equal(replay.reused, true); assert.equal(f.authoring.get(id).project.revision, 4);
  assert.equal(f.calls.filter(call => call.kind === 'start').length, 1);
  await assert.rejects(f.owner.generate(id, { ...input, purpose: '다른 요청' }), error => error.code === 'director_external_request_conflict');
});

test('different IDs for a stable target conflict even after its plan version changes, and original request IDs cannot cross operation kinds', async t => {
  const f = await fixture(t), id = await f.setup(), input = f.input(id), accepted = await f.owner.generate(id, input);
  await f.wait(accepted.operation.id, 'running');
  await f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 4, plan: { title: 'changed', shots: ['one', 'two', 'three'].map(shot) } });
  await assert.rejects(f.owner.generate(id, f.input(id)), error => error.code === 'director_external_target_active' && error.operationId === accepted.operation.id);
  const creation = f.openDatabase().prepare("SELECT request_id FROM director_authoring_requests WHERE project_id=? AND kind='create'").get(id).request_id;
  await assert.rejects(f.owner.generate(id, f.input(id, { requestId: creation })), error => error.code === 'director_external_request_conflict');
  assert.equal(f.owner.summary(id).policy.spent, 1); assert.equal(f.calls.filter(call => call.kind === 'start').length, 1);
});

test('one remaining finite reservation admits one concurrent request and usage is never reset by policy edits', async t => {
  const compileReady = deferred(), compileRelease = deferred(); let compiled = 0;
  const f = await fixture(t, { compile: async (project, input) => { if (++compiled === 2) compileReady.resolve(); await compileRelease.promise; return snapshot(project, input); } });
  const id = await f.setup(); f.owner.settingsSave(id, { requestId: randomUUID(), expectedRevision: 3, maxNewCandidates: 1 });
  const a = f.owner.generate(id, f.input(id)), b = f.owner.generate(id, f.input(id, { shotId: 'two', todoId: 'todo_two', purpose: '후보 2' }));
  await compileReady.promise; compileRelease.resolve(); const results = await Promise.allSettled([a, b]);
  assert.equal(results.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(results.find(item => item.status === 'rejected').reason.code, 'director_revision_conflict');
  const accepted = results.find(item => item.status === 'fulfilled').value; await f.wait(accepted.operation.id, 'running');
  await assert.rejects(f.owner.generate(id, f.input(id, { shotId: accepted.operation.shotId === 'one' ? 'two' : 'one', todoId: accepted.operation.shotId === 'one' ? 'todo_two' : 'todo_one', purpose: accepted.operation.shotId === 'one' ? '후보 2' : '후보 1' })), error => error.code === 'director_external_limit_reached');
  assert.throws(() => f.owner.settingsSave(id, { requestId: randomUUID(), expectedRevision: 5, maxNewCandidates: 0 }), error => error.code === 'director_external_limit_below_usage');
  f.owner.settingsSave(id, { requestId: randomUUID(), expectedRevision: 5, maxNewCandidates: null });
  assert.equal(f.owner.summary(id).policy.spent, 1); assert.equal(f.owner.summary(id).policy.maxNewCandidates, null);
});

test('request, operation, stable target, quota and todo binding roll back together when any admission write fails', async t => {
  const f = await fixture(t), id = await f.setup(), db = f.openDatabase(), input = f.input(id), before = f.authoring.get(id);
  db.exec("CREATE TRIGGER fixture_reject_link BEFORE INSERT ON director_external_todo_operations BEGIN SELECT RAISE(ABORT,'fixture-admission-failed'); END;");
  await assert.rejects(f.owner.generate(id, input), /fixture-admission-failed/);
  assert.deepEqual(f.authoring.get(id), before);
  assert.equal(db.prepare('SELECT count(*) AS count FROM director_external_operations').get().count, 0);
  assert.equal(db.prepare('SELECT count(*) AS count FROM director_external_active_targets').get().count, 0);
  assert.equal(f.owner.summary(id).policy.reserved, 0); assert.equal(f.owner.summary(id).todos[0].operationId, null);
  assert.throws(() => f.authoring.request(input.requestId), error => error.statusCode === 404);
  assert.equal(f.calls.filter(call => call.kind === 'start').length, 0);
  db.exec('DROP TRIGGER fixture_reject_link'); const recovered = await f.owner.generate(id, input); assert.equal(recovered.reused, false);
});

test('prepared native ACK uncertainty retains target and usage after restart without dispatching again', async t => {
  const f = await fixture(t, { start: async (op, callbacks) => { await callbacks.onPrepared(); throw Object.assign(Error('Synthetic ACK lost'), { code: 'fixture_ack_lost' }); } });
  const id = await f.setup(), input = f.input(id), accepted = await f.owner.generate(id, input); await f.wait(accepted.operation.id, 'unknown');
  assert.equal(f.owner.summary(id).policy.spent, 1); assert.deepEqual(f.owner.summary(id).activeOperationIds, [accepted.operation.id]);
  await f.restart(); assert.equal((await f.owner.generate(id, input)).operation.id, accepted.operation.id);
  assert.equal(f.owner.operationGet(accepted.operation.id).operation.status, 'unknown');
  await assert.rejects(f.owner.generate(id, f.input(id)), error => error.code === 'director_external_target_active');
});

test('a proven pre-dispatch failure releases one reservation while an unproven failure preserves unknown', async t => {
  const f = await fixture(t, { start: async () => { throw Object.assign(Error('Synthetic source unavailable before Video start'), { definitelyNotSubmitted: true, code: 'fixture_pre_dispatch' }); } });
  const id = await f.setup(), accepted = await f.owner.generate(id, f.input(id)); await f.wait(accepted.operation.id, 'failed');
  assert.equal(f.owner.summary(id).policy.reserved, 0); assert.equal(f.owner.summary(id).policy.spent, 0); assert.equal(f.owner.hasActive(id), false);
  f.driver.start = async () => { throw Error('Unknown cross-store start outcome'); };
  const next = await f.owner.generate(id, f.input(id)); await f.wait(next.operation.id, 'unknown');
  assert.equal(f.owner.summary(id).policy.reserved, 1); assert.equal(f.owner.summary(id).policy.spent, 0);
  assert.equal(f.owner.hasActive(id), true);
});

test('late success preserves the immutable original snapshot and newer authored plan while marking the candidate stale', async t => {
  const f = await fixture(t), id = await f.setup(), accepted = await f.owner.generate(id, f.input(id)); await f.wait(accepted.operation.id, 'running');
  const originalSnapshot = f.owner.operationGet(accepted.operation.id).operation.snapshot;
  const changed = { title: '새 계획', shots: ['one', 'two', 'three'].map(shot) }; changed.shots[0].action = 'A curtain closes.';
  await f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 4, plan: changed });
  f.succeed(accepted.operation.id); await f.wait(accepted.operation.id, 'succeeded');
  const finished = f.owner.operationGet(accepted.operation.id).operation;
  assert.equal(finished.stale, true); assert.deepEqual(finished.snapshot, originalSnapshot); assert.equal(finished.completed, false);
  assert.equal(f.authoring.get(id).project.plan.shots[0].action, 'A curtain closes.'); assert.equal(f.authoring.get(id).project.revision, 5);
});

test('cancel before dispatch performs no native start and the immutable candidate identity cannot be reused', async t => {
  const f = await fixture(t), id = await f.setup(), input = f.input(id), accepted = await f.owner.generate(id, input);
  const request = { requestId: randomUUID(), expectedRevision: 4 }, canceled = f.owner.cancel(id, accepted.operation.id, request);
  assert.equal(canceled.operation.status, 'canceled'); assert.equal(canceled.operation.accounting, 'released');
  assert.equal(f.calls.filter(call => call.kind === 'start').length, 0); assert.equal(f.owner.summary(id).policy.reserved, 0);
  assert.equal(f.owner.cancel(id, accepted.operation.id, request).reused, true);
  await assert.rejects(f.owner.generate(id, f.input(id, { candidateId: input.candidateId })), error => error.code === 'director_external_candidate_conflict');
});

test('explicit cancellation targets only its exact operation and does not infer termination from an unknown cancel outcome', async t => {
  const f = await fixture(t), id = await f.setup(), accepted = await f.owner.generate(id, f.input(id)); await f.wait(accepted.operation.id, 'running');
  f.observations.set(accepted.operation.id, { status: 'unknown' });
  const canceled = f.owner.cancel(id, accepted.operation.id, { requestId: randomUUID(), expectedRevision: 4 });
  assert.equal(canceled.operation.status, 'canceling'); await f.wait(accepted.operation.id, 'unknown');
  assert.ok(f.calls.filter(call => call.kind === 'cancel').every(call => call.id === accepted.operation.id));
  assert.equal(f.owner.summary(id).policy.spent, 1); assert.equal(f.owner.hasActive(id), true);
  await assert.rejects(f.service.delete(id, { revision: 5 }), error => error.code === 'director_project_active');
});

test('three authored todos and one admission resume independently, and caller completion declarations cannot review a result', async t => {
  const f = await fixture(t), id = await f.setup(), accepted = await f.owner.generate(id, f.input(id)); await f.wait(accepted.operation.id, 'running');
  f.owner.todosSave(id, { requestId: randomUUID(), expectedRevision: 4, items: [{ id: 'todo_two', shotId: 'two', purpose: '후보 2', state: 'done', nextAction: 'AI가 끝났다고 선언함' }] });
  await f.restart(); const resumed = f.authoring.resume(id, 3);
  assert.equal(resumed.execution.todos.length, 3); assert.equal(resumed.operations.length, 1);
  assert.equal(resumed.execution.todos.filter(item => item.operationId).length, 1);
  const declared = resumed.execution.todos.find(item => item.id === 'todo_two'); assert.equal(declared.state, 'done'); assert.equal(declared.completionVerified, false);
  assertGenerationSummary(resumed.execution, id); assert.equal(resumed.operations[0].reviewStatus, 'not-evaluated');
  assert.throws(() => f.owner.todosSave(id, { requestId: randomUUID(), expectedRevision: 5, items: [{ id: 'todo_one', shotId: 'two', purpose: '후보 2', state: 'planned', nextAction: '' }] }), error => error.code === 'director_external_todo_conflict');
});

test('resume preserves an independently completed Film state beside native-only generation summaries and original candidate receipts', async t => {
  const f = await fixture(t), id = await f.setup(), request = f.input(id), accepted = await f.owner.generate(id, request);
  await f.wait(accepted.operation.id, 'running'); f.succeed(accepted.operation.id); await f.wait(accepted.operation.id, 'succeeded');
  const originalCandidate = f.owner.operationGet(accepted.operation.id).operation, revision = f.authoring.get(id).project.revision;
  const ownerFilmState = { available: true, completed: true, editVersion: 2, currentRenderOperationId: randomUUID(), currentDeliveryId: randomUUID() };
  const forbidden = () => assert.fail('This read-only composition must not mutate or execute a work.');
  const authoring = createDirectorMcpAuthoring({ db: f.openDatabase(), newProject: forbidden, persist: forbidden,
    stored: projectId => f.authoring.get(projectId).project, listStored: () => [], assertOpen() {},
    executionAvailable: () => true, executionState: (projectId, options) => f.owner.summary(projectId, options),
    filmAvailable: () => true, filmState: () => structuredClone(ownerFilmState) });
  for (const restored of [authoring.resume(id, revision), await authoring.handle({ method: 'GET', path: '/api/director/mcp/projects/' + id + '/resume', query: new URLSearchParams({ lastSeenRevision: String(revision) }) }).then(result => result.data)]) {
    assert.deepEqual(restored.film, ownerFilmState); assert.equal(restored.project.externalFilm.completed, true);
    assertGenerationSummary(restored.execution, id); assertGenerationSummary(restored.project.externalExecution, id);
    assert.equal(restored.operations[0].reviewStatus, 'not-evaluated');
  }
  assert.equal(f.authoring.get(id).project.revision, revision);
  assert.deepEqual(f.owner.operationGet(accepted.operation.id).operation, originalCandidate);
  assert.equal(originalCandidate.completed, false); assert.equal(originalCandidate.reviewStatus, 'not-evaluated');
  assertGenerationSummary(f.owner.summary(id, { includeItems: false }), id);
});

test('shutdown does not wait for a native result and restart reconciles that same owned operation', async t => {
  const inspecting = deferred(), entered = deferred(); let held = true;
  const f = await fixture(t, { inspect: async op => { entered.resolve(); if (held) await inspecting.promise; return { status: 'unknown', receipt: op.receipt }; } });
  const id = await f.setup(), input = f.input(id), accepted = await f.owner.generate(id, input); await entered.promise;
  await f.restart(); held = false; inspecting.resolve();
  const replay = await f.owner.generate(id, input); assert.equal(replay.operation.id, accepted.operation.id);
  await f.wait(accepted.operation.id, 'unknown'); assert.equal(f.owner.hasActive(id), true); assert.equal(f.owner.summary(id).policy.spent, 1);
});

test('missing adapter, unsupported continuation, invalid snapshot and stale revision never dispatch', async t => {
  const f = await fixture(t), id = await f.setup();
  await assert.rejects(f.owner.generate(id, f.input(id, { expectedRevision: 1 })), error => error.code === 'director_revision_conflict');
  const continued = { shots: ['one', 'two', 'three'].map(shot) }; continued.shots[1].connection = 'continue';
  await f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 3, plan: continued });
  await assert.rejects(f.owner.generate(id, f.input(id, { shotId: 'two', todoId: 'todo_two', purpose: '후보 2' })), error => error.code === 'director_external_connection_unsupported');
  f.driver.compile = async (project, input) => ({ ...snapshot(project, input), originalShotIndex: 20 });
  await assert.rejects(f.owner.generate(id, f.input(id)), error => error.code === 'director_external_snapshot_invalid');
  assert.equal(f.owner.summary(id).operationPage.total, 0); assert.equal(f.owner.summary(id).policy.reserved, 0); assert.equal(f.calls.filter(call => call.kind === 'start').length, 0);
});

test('a queued operation resumes after restart under the same identity without a second logical admission', async t => {
  const f = await fixture(t), id = await f.setup(), input = f.input(id), accepted = await f.owner.generate(id, input);
  assert.equal(accepted.operation.phase, 'accepted'); await f.restart(); await f.wait(accepted.operation.id, 'running');
  const recovered = await f.owner.generate(id, input);
  assert.equal(recovered.reused, true); assert.equal(recovered.operation.id, accepted.operation.id);
  assert.equal(f.calls.filter(call => call.kind === 'start').length, 1); assert.equal(f.owner.summary(id).policy.spent, 1);
});

test('native retention is released only after terminal SQL commit and a failed release retries without changing the terminal result', async t => {
  const failed = deferred(), settled = deferred(); let database, attempts = 0;
  const f = await fixture(t, { settle: async op => {
    attempts++;
    assert.equal(database.prepare('SELECT status FROM director_external_operations WHERE id=?').get(op.id).status, 'succeeded');
    assert.equal(database.prepare('SELECT count(*) AS count FROM director_external_active_targets WHERE operation_id=?').get(op.id).count, 0);
    assert.equal(database.prepare('SELECT spent FROM director_external_policies WHERE project_id=?').get(op.projectId).spent, 1);
    if (attempts === 1) { failed.resolve(); throw Error('Synthetic temporary unpin failure'); }
    settled.resolve();
  } });
  const id = await f.setup(); database = f.openDatabase();
  const accepted = await f.owner.generate(id, f.input(id)); await f.wait(accepted.operation.id, 'running');
  f.succeed(accepted.operation.id); await f.wait(accepted.operation.id, 'succeeded'); await failed.promise; await nextTurn();
  assert.equal(f.owner.operationGet(accepted.operation.id).operation.status, 'succeeded');
  await settled.promise; await nextTurn();
  assert.equal(f.owner.operationGet(accepted.operation.id).operation.nativeSettled, true); assert.equal(attempts, 2);
  f.driver.start = async (op, callbacks) => { await callbacks.onPrepared(); throw Error('Synthetic unknown native outcome'); };
  const unknown = await f.owner.generate(id, f.input(id, { shotId: 'two', todoId: 'todo_two', purpose: '후보 2' }));
  await f.wait(unknown.operation.id, 'unknown'); f.owner.operationGet(unknown.operation.id); await nextTurn();
  assert.equal(attempts, 2, 'An unknown operation never releases its native retention pin.');
});

test('a different native identity cannot replace the owned receipt or supply an accepted result', async t => {
  const f = await fixture(t, { inspect: async op => ({ status: 'succeeded', receipt: { ...op.receipt, promptId: 'unrelated_prompt' }, result: { files: [{ filename: 'unrelated.mp4' }] } }) });
  const id = await f.setup(), accepted = await f.owner.generate(id, f.input(id)); await f.wait(accepted.operation.id, 'unknown');
  const retained = f.owner.operationGet(accepted.operation.id).operation;
  assert.equal(retained.receipt.promptId, 'prompt_' + accepted.operation.id); assert.equal(retained.result, null);
  assert.equal(f.owner.hasActive(id), true); assert.equal(retained.reviewStatus, 'not-evaluated');
});

test('an unavailable external adapter keeps authoring available and refuses generation without a model or legacy fallback', async t => {
  const f = await fixture(t, { compile: undefined }), id = await f.setup();
  assert.equal(f.authoring.capabilities().generation, false);
  await assert.rejects(f.owner.generate(id, f.input(id)), error => error.code === 'director_external_execution_unavailable');
  assert.equal(f.owner.summary(id).operationPage.total, 0); assert.equal(f.calls.length, 0);
});

test('execution HTTP routes preserve exact operation ownership and reject undeclared query or body fields', async t => {
  const f = await fixture(t), id = await f.setup(), other = await f.setup(), input = f.input(id);
  const response = await f.service.handle({ method: 'POST', path: '/api/director/mcp/projects/' + id + '/generate-shot', body: input });
  assert.equal(response.status, 202); const operationId = response.data.operation.id;
  const read = await f.service.handle({ method: 'GET', path: '/api/director/mcp/operations/' + operationId });
  assert.equal(read.data.operation.id, operationId);
  const resumed = await f.service.handle({ method: 'GET', path: '/api/director/mcp/projects/' + id + '/operations', query: new URLSearchParams({ offset: '0', limit: '1' }) });
  assert.equal(resumed.data.operationPage.total, 1); assert.equal(resumed.data.todos.length, 1);
  assertGenerationSummary(resumed.data, id);
  await assert.rejects(f.service.handle({ method: 'GET', path: '/api/director/mcp/projects/' + id + '/operations', query: new URLSearchParams({ execute: 'true' }) }), error => error.statusCode === 400);
  await assert.rejects(f.service.handle({ method: 'GET', path: '/api/director/mcp/operations/' + operationId, query: new URLSearchParams({ execute: 'true' }) }), error => error.statusCode === 400);
  await assert.rejects(f.service.handle({ method: 'POST', path: '/api/director/mcp/projects/' + id + '/execution-settings', query: new URLSearchParams({ execute: 'true' }), body: { requestId: randomUUID(), expectedRevision: 4, maxNewCandidates: null } }), error => error.statusCode === 400);
  await assert.rejects(f.service.handle({ method: 'POST', path: '/api/director/mcp/projects/' + other + '/operations/' + operationId + '/cancel', body: { requestId: randomUUID(), expectedRevision: 3 } }), error => error.statusCode === 403);
  await assert.rejects(f.owner.generate(id, { ...f.input(id), completed: true }), error => error.statusCode === 400);
});

test('cancellation rereads native state inside its transaction and cannot overwrite a newly terminal receipt', async t => {
  const f = await fixture(t), id = await f.setup(), accepted = await f.owner.generate(id, f.input(id)); await f.wait(accepted.operation.id, 'running');
  const db = f.openDatabase();
  db.exec(`CREATE TRIGGER fixture_terminal_before_cancel BEFORE INSERT ON director_authoring_requests WHEN NEW.kind='operation-cancel' BEGIN
    UPDATE director_external_operations SET status='succeeded',status_version=99,
      payload=json_set(payload,'$.status','succeeded','$.statusVersion',99,'$.result',json('{"fixture":"exact-terminal-result"}'))
      WHERE id=NEW.operation_id;
    DELETE FROM director_external_active_targets WHERE operation_id=NEW.operation_id;
    END;`);
  const response = f.owner.cancel(id, accepted.operation.id, { requestId: randomUUID(), expectedRevision: 4 });
  assert.equal(response.operation.status, 'succeeded'); assert.equal(response.operation.statusVersion, 99);
  assert.deepEqual(response.operation.result, { fixture: 'exact-terminal-result' }); assert.equal(response.operation.cancelRequested, false);
  assert.equal(response.operation.receipt.promptId, 'prompt_' + accepted.operation.id); assert.equal(response.operation.accounting, 'spent');
  assert.equal(f.owner.hasActive(id), false); assert.equal(f.owner.summary(id).policy.spent, 1);
});

test('owner shutdown rejects new policy, todo, admission and cancellation writes before database close', async t => {
  const f = await fixture(t), id = await f.setup(), accepted = await f.owner.generate(id, f.input(id));
  const input = f.input(id); await f.owner.close();
  for (const change of [() => f.owner.settingsSave(id, { requestId: randomUUID(), expectedRevision: 4, maxNewCandidates: null }),
    () => f.owner.todosSave(id, { requestId: randomUUID(), expectedRevision: 4, items: [{ id: 'new', shotId: 'one', purpose: '새 후보', nextAction: '', state: 'planned' }] }),
    () => f.owner.cancel(id, accepted.operation.id, { requestId: randomUUID(), expectedRevision: 4 })])
    assert.throws(change, error => error.code === 'director_external_execution_stopping');
  await assert.rejects(f.owner.generate(id, input), error => error.code === 'director_external_execution_stopping');
  assert.equal(f.authoring.get(id).project.revision, 4); assert.equal(f.calls.filter(call => call.kind === 'start').length, 0);
});

test('large retained history uses explicit read references without duplicating native results or truncating authored work', async t => {
  const f = await fixture(t), id = await f.setup(), input = f.input(id), accepted = await f.owner.generate(id, input); await f.wait(accepted.operation.id, 'running');
  const bigPlan = { title: '원문 전체 보존', shots: Array.from({ length: 70 }, (_, index) => ({ ...shot(index < 3 ? ['one', 'two', 'three'][index] : 'shot_' + index), prompt: 'P'.repeat(3000) })) };
  await f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 4, plan: bigPlan });
  const db = f.openDatabase(), original = f.owner.operationGet(accepted.operation.id).operation;
  const insert = db.prepare('INSERT INTO director_external_operations(id,project_id,shot_id,candidate_id,status,status_version,payload,updated_at) VALUES(?,?,?,?,?,?,?,?)');
  for (let index = 0; index < 40; index++) {
    const op = { ...original, id: randomUUID(), candidateId: 'history_' + index, status: 'succeeded',
      receipt: { ...original.receipt, fixtureReceipt: 'r'.repeat(11000) }, result: { fixtureResult: 'unreviewed' } };
    insert.run(op.id, id, op.shotId, op.candidateId, op.status, op.statusVersion, JSON.stringify(op), op.updatedAt);
  }
  const current = f.authoring.get(id).project;
  assert.equal(current.externalExecution.itemsIncluded, false); assert.equal(current.externalExecution.operationPage.total, 41);
  assert.equal(current.plan.shots.length, 70); assert.equal(current.plan.shots[69].prompt, bigPlan.shots[69].prompt);
  const resumed = f.authoring.resume(id, 4);
  assert.equal(resumed.execution.itemsIncluded, false); assert.equal(resumed.execution.detailsRequirePage, true);
  assert.equal(resumed.execution.operationPage.total, 41); assert.ok(Buffer.byteLength(JSON.stringify(resumed)) < 460000);
  assert.deepEqual(resumed.project.plan, current.plan); assert.match(resumed.execution.readReference.path, /\/operations$/);
  const page = f.owner.summary(id, { offset: 10, limit: 1 }); assert.equal(page.operations.length, 1); assert.equal(page.operationPage.total, 41);
  assert.throws(() => f.owner.summary(id, { limit: 100 }), error => error.statusCode === 413);
  const recovered = f.authoring.request(input.requestId, { includeInput: true });
  assert.deepEqual(recovered.authoredInput, input); assert.equal(recovered.operation.operationReadId, accepted.operation.id);
  assert.equal('snapshot' in recovered.operation, false); assert.equal('result' in recovered.operation, false);
  assert.equal(f.owner.operationGet(accepted.operation.id).operation.snapshot.shotId, 'one');
});

test('work configuration is replaceable and idempotent without recreating the authored work or changing its quota', async t => {
  const f = await fixture(t), id = await f.setup(), before = f.authoring.get(id).project, policy = f.owner.summary(id).policy;
  const db = f.openDatabase(), change = { requestId: randomUUID(), expectedRevision: 3, recipeId: 'another-video',
    videoSettings: { recipeId: 'another-video', fps: 24, models: { primary: 'new-model' }, steps: 12 } };
  f.owner.settingsSave(id, change);
  let current = f.authoring.get(id).project;
  assert.equal(current.id, id); assert.equal(current.revision, 4); assert.equal(current.recipeId, 'another-video');
  assert.deepEqual(current.videoSettings, change.videoSettings); assert.deepEqual(current.story, before.story); assert.deepEqual(current.plan, before.plan);
  assert.deepEqual(current.authoring, before.authoring); assert.deepEqual(f.owner.summary(id).policy, policy);
  assert.equal(db.prepare('SELECT count(*) AS count FROM director_external_policies WHERE project_id=?').get(id).count, 0);
  f.owner.settingsSave(id, { requestId: randomUUID(), expectedRevision: 4, videoSettings: { fps: 30 } });
  current = f.authoring.get(id).project;
  assert.deepEqual(current.videoSettings, { fps: 30 }, 'Same-recipe settings replace the previous configuration instead of merging old models.');
  f.owner.settingsSave(id, { requestId: randomUUID(), expectedRevision: 5, recipeId: 'third-video' });
  current = f.authoring.get(id).project;
  assert.equal(current.recipeId, 'third-video'); assert.deepEqual(current.videoSettings, {}, 'Recipe-only changes clear old profile settings.');
  assert.equal(f.owner.settingsSave(id, change).reused, true); assert.equal(f.authoring.get(id).project.revision, 6);
  assert.throws(() => f.owner.settingsSave(id, { ...change, recipeId: 'different-intent' }), error => error.code === 'director_external_request_conflict');
  assert.deepEqual(f.authoring.request(change.requestId, { includeInput: true }).authoredInput, change);
  assert.deepEqual(f.owner.summary(id).policy, policy); assert.equal(f.calls.length, 0);
});

test('changing same-recipe work settings preserves an admitted snapshot and active lock and marks its later result stale', async t => {
  const f = await fixture(t), id = await f.setup(), accepted = await f.owner.generate(id, f.input(id)); await f.wait(accepted.operation.id, 'running');
  const original = f.authoring.get(id).project, snapshot = f.owner.operationGet(accepted.operation.id).operation.snapshot, policy = f.owner.summary(id).policy;
  assert.throws(() => f.owner.settingsSave(id, { requestId: randomUUID(), expectedRevision: 4, environmentId: 'env_two' }), error => error.code === 'director_external_environment_changed');
  assert.deepEqual(f.owner.operationGet(accepted.operation.id).operation.snapshot, snapshot);
  assert.deepEqual(f.authoring.get(id).project, original);
  f.owner.settingsSave(id, { requestId: randomUUID(), expectedRevision: 4, videoSettings: { steps: 18 } });
  const current = f.authoring.get(id).project;
  assert.equal(current.revision, 5); assert.deepEqual(current.story, original.story); assert.deepEqual(current.plan, original.plan);
  assert.deepEqual(current.authoring, original.authoring); assert.deepEqual(f.owner.summary(id).policy, policy);
  assert.deepEqual(f.owner.operationGet(accepted.operation.id).operation.snapshot, snapshot); assert.equal(f.owner.operationGet(accepted.operation.id).operation.stale, true);
  await assert.rejects(f.owner.generate(id, f.input(id)), error => error.code === 'director_external_target_active');
  f.succeed(accepted.operation.id); await f.wait(accepted.operation.id, 'succeeded');
  const finished = f.owner.operationGet(accepted.operation.id).operation;
  assert.deepEqual(finished.snapshot, snapshot); assert.equal(finished.stale, true); assert.equal(finished.reviewStatus, 'not-evaluated');
  assert.deepEqual(f.owner.summary(id).policy, policy); assert.equal(f.calls.filter(call => call.kind === 'start').length, 1);
});

test('configuration and quota share one transaction and invalid replacement settings cannot partially change the work', async t => {
  const f = await fixture(t), id = await f.setup(), before = f.authoring.get(id), policy = f.owner.summary(id).policy, db = f.openDatabase();
  for (const patch of [{}, { recipeId: 'new-video', videoSettings: { recipeId: 'wrong-video' } }, { videoSettings: { sourceId: 'not-owned' } }])
    assert.throws(() => f.owner.settingsSave(id, { requestId: randomUUID(), expectedRevision: 3, ...patch }), error => error.statusCode === 400);
  const change = { requestId: randomUUID(), expectedRevision: 3, recipeId: 'new-video', videoSettings: { fps: 30 }, maxNewCandidates: 3 };
  db.exec("CREATE TRIGGER fixture_reject_config BEFORE INSERT ON director_authoring_requests WHEN NEW.kind='execution-settings' BEGIN SELECT RAISE(ABORT,'fixture-config-failed'); END;");
  assert.throws(() => f.owner.settingsSave(id, change), /fixture-config-failed/);
  assert.deepEqual(f.authoring.get(id), before); assert.deepEqual(f.owner.summary(id).policy, policy);
  assert.throws(() => f.authoring.request(change.requestId), error => error.statusCode === 404);
  db.exec('DROP TRIGGER fixture_reject_config');
  f.owner.settingsSave(id, change);
  assert.equal(f.authoring.get(id).project.recipeId, 'new-video'); assert.equal(f.owner.summary(id).policy.version, 2);
  assert.equal(f.owner.summary(id).policy.maxNewCandidates, 3); assert.equal(f.calls.length, 0);
});

test('older retained snapshots without a work-settings fingerprint remain readable and become stale after a recipe change', async t => {
  const f = await fixture(t), id = await f.setup(), accepted = await f.owner.generate(id, f.input(id)); await f.wait(accepted.operation.id, 'running');
  const op = f.owner.operationGet(accepted.operation.id).operation, db = f.openDatabase();
  delete op.snapshot.workSettingsFingerprint; delete op.snapshot.snapshotFingerprint;
  op.snapshotFingerprint = digest(op.snapshot); op.snapshot.snapshotFingerprint = op.snapshotFingerprint;
  db.prepare('UPDATE director_external_operations SET payload=? WHERE id=?').run(JSON.stringify(op), op.id);
  assert.equal(f.owner.operationGet(op.id).operation.stale, false);
  f.owner.settingsSave(id, { requestId: randomUUID(), expectedRevision: 4, recipeId: 'new-video' });
  const retained = f.owner.operationGet(op.id).operation;
  assert.equal(retained.stale, true); assert.equal(retained.snapshot.recipeId, 'fixture-video');
  assert.equal(retained.snapshot.workSettingsFingerprint, undefined); assert.equal(f.owner.hasActive(id), true);
});

test('requirements changes stale immutable candidates while older snapshots retain version-zero compatibility', async t => {
  const f = await fixture(t), id = await f.setup(), accepted = await f.owner.generate(id, f.input(id)); await f.wait(accepted.operation.id, 'running');
  const original = f.owner.operationGet(accepted.operation.id).operation, db = f.openDatabase();
  assert.equal(original.snapshot.requirementsFingerprint, digest([]));
  const legacy = structuredClone(original); delete legacy.snapshot.requirementsFingerprint; delete legacy.snapshot.snapshotFingerprint;
  legacy.snapshotFingerprint = digest(legacy.snapshot); legacy.snapshot.snapshotFingerprint = legacy.snapshotFingerprint;
  db.prepare('UPDATE director_external_operations SET payload=? WHERE id=?').run(JSON.stringify(legacy), legacy.id);
  assert.equal(f.owner.operationGet(legacy.id).operation.stale, false);
  const requirements = [{ id: 'keep-light', kind: 'required', text: '빛이 끝까지 남아 있어야 한다.' }];
  await f.authoring.requirementsSave(id, { requestId: randomUUID(), expectedRevision: 4, userInstruction: '마지막까지 빛이 남도록 해줘.', reason: '사람의 새 지시를 반영한다.', requirements });
  assert.equal(f.owner.operationGet(legacy.id).operation.stale, true);
  assert.deepEqual(f.owner.operationGet(legacy.id).operation.snapshot, legacy.snapshot);
  const next = await f.owner.generate(id, f.input(id, { shotId: 'two', todoId: 'todo_two', purpose: '후보 2' })); await f.wait(next.operation.id, 'running');
  const current = f.owner.operationGet(next.operation.id).operation, revision = f.authoring.get(id).project.revision;
  assert.equal(current.snapshot.requirementsFingerprint, digest(requirements)); assert.equal(current.stale, false);
  await f.authoring.requirementsSave(id, { requestId: randomUUID(), expectedRevision: revision, userInstruction: '동일한 지시를 다시 확인할게.', reason: '기준 내용은 그대로다.', requirements });
  assert.equal(f.owner.operationGet(next.operation.id).operation.stale, false, 'New snapshots compare actual requirement content, not an unrelated save version.');
  assert.deepEqual(f.owner.operationGet(next.operation.id).operation.snapshot, current.snapshot);
  f.succeed(next.operation.id); await f.wait(next.operation.id, 'succeeded');
  assert.equal(f.calls.filter(call => call.kind === 'start').length, 2, 'No requirement change automatically submits replacement work.');
});

test('requirements are rechecked atomically before dispatch and cannot spend a changed unsubmitted snapshot', async t => {
  const entered = deferred(), resume = deferred(); let submissions = 0, starts = 0;
  const f = await fixture(t, { start: async (op, callbacks) => { starts++; entered.resolve(); await resume.promise;
    try { await callbacks.onPrepared(); } catch (error) { throw Object.assign(error, { definitelyNotSubmitted: true }); }
    submissions++; assert.fail('The changed requirement snapshot cannot reach native submission.'); } });
  const id = await f.setup(), accepted = await f.owner.generate(id, f.input(id)), snapshot = accepted.operation.snapshot;
  await entered.promise;
  await f.authoring.requirementsSave(id, { requestId: randomUUID(), expectedRevision: 4, userInstruction: '다른 결말로 바꿔줘.', reason: '새로운 필수 조건이다.',
    requirements: [{ id: 'ending', kind: 'required', text: '마지막에 창문을 닫는다.' }] });
  resume.resolve(); await f.wait(accepted.operation.id, 'failed');
  const retained = f.owner.operationGet(accepted.operation.id).operation;
  assert.equal(retained.dispatchPrepared, false); assert.equal(retained.accounting, 'released'); assert.equal(retained.stale, true);
  assert.equal(retained.error.code, 'director_external_snapshot_changed'); assert.deepEqual(retained.snapshot, snapshot);
  assert.equal(f.owner.summary(id).policy.spent, 0); assert.equal(f.owner.summary(id).policy.reserved, 0); assert.equal(submissions, 0); assert.equal(starts, 1);
  await f.restart(); assert.equal(f.owner.operationGet(accepted.operation.id).operation.status, 'failed'); assert.equal(starts, 1);
});

test('a newer visual failure makes an existing cached-reference candidate stale and blocks dispatch and subsequent admission', async t => {
  const entered = deferred(), resume = deferred(); let submitted = 0;
  const f = await fixture(t, { start: async (op, callbacks) => { entered.resolve(); await resume.promise;
    try { await callbacks.onPrepared(); } catch (error) { throw Object.assign(error, { definitelyNotSubmitted: true }); }
    submitted++; assert.fail('A stale reviewed reference cannot reach native submission.'); } });
  const id = await f.setup(), db = f.openDatabase(), value = f.authoring.get(id).project;
  const placement = { id: 'source-placement', shotId: 'one', operationId: randomUUID(), sourceRevision: 'a'.repeat(64), sourceIn: 0, sourceOut: 5,
    source: { kind: 'job', environmentId: 'env_one', promptId: 'original_source', fileIndex: 0 } };
  value.authoring.film = { schemaVersion: 1, editVersion: 1, placements: [placement], currentRenderOperationId: null, currentDeliveryId: null, nextActions: [] };
  value.references = [{ id: 'edge-ref', sourceId: 'derived_cache', role: 'auto', label: '원본 프레임' }]; value.plan.shots[1].referenceIds = ['edge-ref'];
  value.authoring.referenceReceipts = [{ referenceId: 'edge-ref', sourceId: 'derived_cache', environmentId: 'env_one', revision: 'b'.repeat(64), width: 64, height: 64 }];
  const fingerprint = directorFilmBasis(value, { target: { kind: 'placement', placementId: placement.id }, source: placement.source,
    sourceRevision: placement.sourceRevision, range: { start: 0, end: 5 }, shot: value.plan.shots[0] }), passId = randomUUID();
  value.authoring.derivedReferences = [{ referenceId: 'edge-ref', sourceId: 'derived_cache', environmentId: 'env_one', targetShotId: 'two', placementId: placement.id,
    operationId: placement.operationId, sourceRevision: placement.sourceRevision, sourceIn: 0, sourceOut: 5, edge: 'end', revision: 'b'.repeat(64), frameIndex: 119, time: 4.9,
    reviewIds: [passId], basisFingerprint: fingerprint, dependencyPurpose: 'generation-visual-reference' }];
  db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), id);
  const review = result => ({ id: randomUUID(), projectId: id, profileVersion: DIRECTOR_FILM_REVIEW_PROFILE, basisFingerprint: fingerprint,
    target: { kind: 'placement', placementId: placement.id }, items: [{ id: 'visual-integrity', result }, { id: 'intended-action', result }] });
  const original = { ...review('pass'), id: passId };
  const insert = item => db.prepare('INSERT INTO director_external_reviews VALUES(?,?,?)').run(item.id, id, JSON.stringify(item)); insert(original);
  f.driver.compile = async (project, input) => {
    const basic = snapshot(project, input), derived = directorDerivedReferenceDependencies(project, { shotId: input.shotId, sourceIds: ['derived_cache'] });
    basic.scene.settings.referenceSourceIds = ['derived_cache']; basic.derivedReferenceDependencies = derived.dependencies; basic.derivedReferenceFingerprint = derived.fingerprint;
    basic.sourceReceipts = [{ ...project.authoring.referenceReceipts[0], dependencyFingerprint: digest(derived.dependencies[0]) }];
    delete basic.snapshotFingerprint; return { ...basic, snapshotFingerprint: digest(basic) };
  };
  const accepted = await f.owner.generate(id, f.input(id, { shotId: 'two', todoId: 'todo_two', purpose: '후보 2' })); await entered.promise;
  const savedSnapshot = f.owner.operationGet(accepted.operation.id).operation.snapshot; insert(review('fail'));
  assert.equal(f.owner.operationGet(accepted.operation.id).operation.stale, true);
  resume.resolve(); await f.wait(accepted.operation.id, 'failed');
  const finished = f.owner.operationGet(accepted.operation.id).operation;
  assert.equal(finished.error.code, 'director_external_derived_reference_stale'); assert.equal(finished.dispatchPrepared, false); assert.equal(submitted, 0);
  assert.deepEqual(finished.snapshot, savedSnapshot); assert.equal(f.owner.summary(id).policy.spent, 0); assert.equal(f.owner.summary(id).policy.reserved, 0);
  await assert.rejects(f.owner.generate(id, f.input(id, { shotId: 'two', todoId: 'todo_two', purpose: '후보 2' })), error => error.statusCode === 409);
  assert.equal(db.prepare('SELECT count(*) AS count FROM director_external_reviews WHERE project_id=?').get(id).count, 2);
  assert.equal(db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(passId).payload, JSON.stringify(original));
  assert.deepEqual(f.authoring.get(id).project.authoring.referenceReceipts, value.authoring.referenceReceipts);
});

test('admission requires the guidance snapshot to contain the exact saved receipt and its own matching fingerprint', async t => {
  const appliedGuidance = generationGuidance({ id: 'fixture-video', version: 1 });
  for (const variant of ['changed-content', 'missing-pin']) await t.test(variant, async t => {
    const f = await fixture(t), id = await f.setup();
    await f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 3, appliedGuidance });
    const before = f.authoring.get(id).project, db = f.openDatabase();
    const retainedRequests = db.prepare('SELECT count(*) AS count FROM director_authoring_requests').get().count;
    f.driver.compile = async (project, input) => {
      const value = guidanceSnapshot(project, input); delete value.snapshotFingerprint;
      if (variant === 'changed-content') value.appliedGuidance.topics = [];
      else { delete value.appliedGuidance; delete value.appliedGuidanceFingerprint; }
      return { ...value, snapshotFingerprint: digest(value) };
    };
    await assert.rejects(f.owner.generate(id, f.input(id)), error => ['director_external_snapshot_invalid', 'director_external_guidance_required'].includes(error.code));
    assert.deepEqual(f.authoring.get(id).project, before);
    assert.equal(db.prepare('SELECT count(*) AS count FROM director_authoring_requests').get().count, retainedRequests);
    assert.equal(f.owner.summary(id).operationPage.total, 0);
    assert.equal(f.owner.summary(id).policy.spent, 0); assert.equal(f.owner.summary(id).policy.reserved, 0);
    assert.equal(f.calls.some(call => call.kind === 'start'), false);
  });
});

test('changing applied guidance preserves an admitted snapshot and marks its result stale', async t => {
  const guidance = createDirectorMcpGuidance(), original = generationGuidance({ id: 'fixture-video', version: 1 });
  const replacement = { ...structuredClone(original), topics: [...original.topics, ...(await guidance.read({ topic: 'repair-choice' })).appliedGuidance.topics] };
  const f = await fixture(t, { compile: async (project, input) => guidanceSnapshot(project, input) }), id = await f.setup();
  await f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 3, appliedGuidance: original });
  const accepted = await f.owner.generate(id, f.input(id)); await f.wait(accepted.operation.id, 'running');
  const retained = f.owner.operationGet(accepted.operation.id).operation.snapshot;
  assert.deepEqual(retained.appliedGuidance, original); assert.equal(f.owner.operationGet(accepted.operation.id).operation.stale, false);
  await f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 5, appliedGuidance: replacement });
  const current = f.owner.operationGet(accepted.operation.id).operation;
  assert.equal(current.stale, true); assert.deepEqual(current.snapshot, retained);
  assert.deepEqual(current.snapshot.appliedGuidance, original); assert.deepEqual(f.authoring.get(id).project.authoring.appliedGuidance, replacement);
  assert.equal(f.owner.summary(id).policy.spent, 1); assert.equal(f.owner.summary(id).policy.reserved, 0);
});

test('older snapshots without applied generation guidance remain readable but cannot dispatch or spend quota', async t => {
  for (const pinned of [true, false]) await t.test(pinned ? 'pinned null receipt' : 'older absent receipt', async t => {
    const entered = deferred(), resume = deferred(); let submitted = 0;
    const f = await fixture(t, {
      compile: async (project, input) => guidanceSnapshot(project, input),
      start: async (_operation, callbacks) => {
        entered.resolve(); await resume.promise;
        try { await callbacks.onPrepared(); }
        catch (error) { error.definitelyNotSubmitted = true; throw error; }
        submitted++; assert.fail('A changed guidance receipt must not reach native submission.');
      },
    });
    const id = await f.setup(), accepted = await f.owner.generate(id, f.input(id)); await entered.promise;
    const db = f.openDatabase(), value = f.authoring.get(id).project; delete value.authoring.appliedGuidance;
    db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), id);
    const old = JSON.parse(db.prepare('SELECT payload FROM director_external_operations WHERE id=?').get(accepted.operation.id).payload);
    if (pinned) { old.snapshot.appliedGuidance = null; old.snapshot.appliedGuidanceFingerprint = digest(null); }
    else { delete old.snapshot.appliedGuidance; delete old.snapshot.appliedGuidanceFingerprint; }
    delete old.snapshot.snapshotFingerprint; old.snapshot.snapshotFingerprint = digest(old.snapshot); old.snapshotFingerprint = old.snapshot.snapshotFingerprint;
    db.prepare('UPDATE director_external_operations SET payload=? WHERE id=?').run(JSON.stringify(old), old.id);
    const retained = f.owner.operationGet(accepted.operation.id).operation.snapshot;
    assert.equal(f.owner.operationGet(accepted.operation.id).operation.stale, false);
    resume.resolve(); await f.wait(accepted.operation.id, 'failed');
    const finished = f.owner.operationGet(accepted.operation.id).operation;
    assert.equal(finished.error.code, 'director_external_guidance_required'); assert.equal(finished.dispatchPrepared, false);
    assert.equal(submitted, 0); assert.deepEqual(finished.snapshot, retained);
    assert.equal(f.owner.summary(id).policy.spent, 0); assert.equal(f.owner.summary(id).policy.reserved, 0);
    assert.equal(f.authoring.get(id).project.authoring.appliedGuidance, undefined);
  });
});
