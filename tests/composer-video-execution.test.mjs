import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveVideoExecution } from '../src/composer-video-execution.js';

const startedAt = '2026-10-03T01:00:00.000Z', finishedAt = '2026-10-03T01:00:40.000Z';
const candidate = (patch = {}) => ({ promptId: 'owned', status: 'running', runId: 'run', startedAt, stage: { id: 'sampling' }, progress: { node: { label: 'Sampler', value: 3, max: 20 } }, ...patch });
const project = (job = candidate(), run = { id: 'run', status: 'running', currentSceneId: 'scene', currentPromptId: 'owned', sceneIds: ['scene'], phase: 'generating', startedAt }) => ({ environmentId: 'env', run, scenes: [{ id: 'scene', selectedCandidateId: job?.promptId || '', candidates: job ? [job] : [] }] });
const resolve = options => resolveVideoExecution({ now: Date.parse(finishedAt), ...options });

test('progress follows the current project job while unrelated environment jobs and previews are ignored', () => {
  const owned = candidate(), unrelated = candidate({ promptId: 'other', progress: { node: { value: 19, max: 20 } } });
  const result = resolve({ project: project(owned), jobs: [unrelated, owned], selected: unrelated });
  assert.equal(result.job, owned);
  assert.equal(result.state, 'running');
  assert.equal(result.stage, 'sampling');
  assert.equal(result.value, 3);
  assert.equal(result.max, 20);
  assert.equal(result.elapsedMs, 40000);
  assert.equal(result.indeterminate, false);
  assert.equal(result.detail, 'Sampler');
});

test('recorded candidates support a run without currentPromptId and fresh job snapshots update their status', () => {
  const recorded = candidate({ status: 'queued', runId: undefined });
  const value = project(recorded, { id: 'run', status: 'running', sceneIds: ['scene'], currentSceneId: 'scene' });
  const observed = candidate({ runId: undefined });
  assert.equal(resolve({ project: value, jobs: [candidate({ promptId: 'other' }), observed] }).job, observed);
  const otherScene = { id: 'outside-run', candidates: [candidate({ promptId: 'outside', runId: undefined })] };
  value.scenes.push(otherScene);
  value.scenes[0].candidates = [];
  const result = resolve({ project: value });
  assert.equal(result.job, null);
  assert.equal(result.indeterminate, true);
});

test('a project executed on another environment uses that job observed progress and rejects a same-id job from the old owner',()=>{
  const recorded=candidate({environmentId:'new',status:'queued'}),observed=candidate({environmentId:'new',progress:{node:{value:7,max:20}}}),wrong=candidate({environmentId:'env',progress:{node:{value:19,max:20}}}),value=project(recorded);
  value.run.executionEnvironmentId='new';const result=resolve({project:value,jobs:[wrong,observed]});assert.equal(result.job,observed);assert.equal(result.value,7);assert.equal(result.state,'running');
});

test('a project without a run exposes only its owned active candidates', () => {
  const unrelated = candidate({ promptId: 'other' });
  for (const status of ['complete', 'failed', 'canceled']) {
    const result = resolve({ project: project(candidate({ status }), null), jobs: [unrelated], selected: unrelated, ready: true });
    assert.equal(result.state, 'ready');
    assert.equal(result.job, null);
    assert.equal(result.active, false);
  }
  const result = resolve({ project: project(candidate(), null), jobs: [unrelated] });
  assert.equal(result.job.promptId, 'owned');
  assert.equal(result.active, true);
});

test('model loading and sampler preparation never fabricate progress from zero, unknown or coercible counts', () => {
  for (const stage of ['loading', 'preparing-sampling', 'encoding', 'decoding', 'saving']) {
    const result = resolve({ project: project(candidate({ stage: { id: stage } })) });
    assert.equal(result.indeterminate, true, stage);
    assert.equal(result.value, null);
    assert.equal(result.max, null);
  }
  for (const [value, max] of [[0, 20], [null, 20], [3, null], ['3', 20], [3, '20'], [Infinity, 20], [-1, 20], [3, 0]]) {
    const result = resolve({ project: project(candidate({ progress: { node: { value, max } } })) });
    assert.equal(result.indeterminate, true, `${value}/${max}`);
  }
  const result = resolve({ project: project(candidate({ stage: undefined, progress: { node: { value: 30, max: 20 } } })) });
  assert.equal(result.stage, 'sampling');
  assert.equal(result.value, 20);
  assert.equal(result.max, 20);
});

test('preparing and submitting runs remain active before a job exists', () => {
  for (const phase of ['preparing', 'submitting']) {
    const result = resolve({ project: project(null, { id: 'run', status: 'running', phase, startedAt, sceneIds: ['scene'] }) });
    assert.equal(result.state, 'running');
    assert.equal(result.stage, phase);
    assert.equal(result.job, null);
    assert.equal(result.indeterminate, true);
    assert.equal(result.elapsedMs, 40000);
  }
  const result = resolve({ submitting: true });
  assert.equal(result.stage, 'submitting');
  assert.equal(result.active, true);
});

test('a new submission replaces the previous completed status while its autosave is pending', () => {
  const old = candidate({ status: 'complete', finishedAt });
  const value = project(old, { id: 'run', status: 'complete', currentPromptId: old.promptId, sceneIds: ['scene'], startedAt, finishedAt, error: 'Old run error' });
  const result = resolve({ project: value, submitting: true });
  assert.equal(result.state, 'running');
  assert.equal(result.stage, 'submitting');
  assert.equal(result.job, null);
  assert.equal(result.elapsedMs, null);
  assert.equal(result.detail, '');
  assert.equal(result.indeterminate, true);
});

test('stopping remains canceling until project terminal confirmation and exposes cancellation failures', () => {
  const value = project(candidate(), { id: 'run', status: 'stopping', currentPromptId: 'owned', sceneIds: ['scene'], error: 'The current job could not be canceled.' });
  const result = resolve({ project: value, canceling: true });
  assert.equal(result.state, 'canceling');
  assert.equal(result.active, true);
  assert.equal(result.detail, 'The current job could not be canceled.');
  value.run.status = 'canceled';
  const confirmed = resolve({ project: value, canceling: true });
  assert.equal(confirmed.state, 'canceled');
  assert.equal(confirmed.active, false);
  assert.equal(confirmed.value, null);
});

test('terminal results come from the run and elapsed freezes at confirmed execution finish time', () => {
  const own = candidate({ status: 'complete', finishedAt });
  const imported = candidate({ promptId: 'imported', status: 'complete', startedAt: '2026-10-02T01:00:00.000Z', finishedAt });
  const value = project(own, { id: 'run', status: 'complete', currentPromptId: 'owned', sceneIds: ['scene'] });
  const result = resolve({ project: value, selected: imported, now: Date.parse(finishedAt) + 60000 });
  assert.equal(result.state, 'complete');
  assert.equal(result.job, own);
  assert.equal(result.elapsedMs, 40000);
  assert.equal(result.active, false);
  assert.equal(result.indeterminate, false);
  assert.equal(result.value, null);
  delete value.run.currentPromptId;
  assert.equal(resolve({ project: value, selected: imported }).job, own);
});

test('a finished current job does not claim the whole sequence finished while publication or stopping is pending', () => {
  const own = candidate({ status: 'complete', stage: { id: 'complete' }, finishedAt });
  const value = project(own);
  const result = resolve({ project: value, now: Date.parse(finishedAt) + 60000 });
  assert.equal(result.state, 'running');
  assert.equal(result.stage, 'running');
  assert.equal(result.active, true);
  assert.equal(result.elapsedMs, 40000);
  assert.equal(result.indeterminate, true);
  value.run.status = 'stopping';
  assert.equal(resolve({ project: value }).state, 'canceling');
});

test('execution timing excludes queue wait and rejects missing, unordered or invalid timestamps', () => {
  for (const patch of [{ startedAt: null }, { startedAt: 'bad' }, { startedAt: '2026-02-30T01:00:00Z' }, { finishedAt: null }, { finishedAt: startedAt.replace('01:00:', '00:59:') }]) {
    const own = candidate({ status: 'complete', createdAt: '2026-10-02T01:00:00.000Z', finishedAt, ...patch });
    const value = project(own, { id: 'run', status: 'complete', currentPromptId: 'owned', startedAt, finishedAt, sceneIds: ['scene'] });
    assert.equal(resolve({ project: value }).elapsedMs, null, JSON.stringify(patch));
  }
  const queued = resolve({ project: project(candidate({ status: 'queued', startedAt: null, createdAt: startedAt })) });
  assert.equal(queued.state, 'queued');
  assert.equal(queued.elapsedMs, null);
});

test('connection uncertainty retains ownership and uses indeterminate progress while idle readiness retains its reason', () => {
  const result = resolve({ project: project(candidate({ progress: { status: 'disconnected', node: { value: 4, max: 20 } }, connectionError: 'Could not refresh the current job.' })) });
  assert.equal(result.state, 'disconnected');
  assert.equal(result.active, true);
  assert.equal(result.indeterminate, true);
  assert.equal(result.value, null);
  assert.equal(result.detail, 'Could not refresh the current job.');
  const blocked = resolve({ ready: false, reason: 'Choose model files.', loading: true });
  assert.equal(blocked.state, 'blocked');
  assert.equal(blocked.active, false);
  assert.equal(blocked.detail, 'Choose model files.');
  assert.equal(blocked.indeterminate, true);
});
