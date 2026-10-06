import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppRuntime, filterActiveAppTasks } from '../backend/app-runtime.mjs';

const request = (runtime, action, body = {}) => runtime.handle({ method: 'POST', path: '/api/app/runtime/' + action, body });
const fails = (code, status = 409) => error => error.code === code && error.statusCode === status;

test('runtime shows restart capability and only minimal current tasks and Comfy shutdown effects', async () => {
  const runtime = createAppRuntime({ instanceId: 'test-runtime', supervisorId: 'test-supervisor', managed: true, startedAt: '2026-10-03T00:00:00Z', requestAction() {},
    getActiveTasks: () => [{ id: 'job-1', kind: 'execution', titleEn: 'Image generation', titleKo: '이미지 생성', status: 'running',
      workflow: { secret: 'do-not-send' }, target: 'C:\\private\\file', detail: { log: 'private logs' }, controls: [{ body: { token: 'private' } }] }],
    getComfyImpact: () => ({ ownedComfy: [{ name: 'My Comfy', pid: 123, launchArgs: ['private'] }], externalComfyCount: 1, token: 'private' }),
  });
  const result = await runtime.handle({ method: 'GET', path: '/api/app/runtime' });
  assert.equal(result.data.instanceId, 'test-runtime');
  assert.equal(result.data.supervisorId, 'test-supervisor');
  assert.equal(result.data.canRestart, true); assert.equal(result.data.canStop, true); assert.equal(result.data.state, 'running');
  assert.equal(result.data.startedAt, '2026-10-03T00:00:00.000Z');
  assert.deepEqual(result.data.activeTasks, [{ id: 'job-1', action: 'execution', titleEn: 'Image generation', titleKo: '이미지 생성', status: 'running' }]);
  assert.deepEqual(result.data.shutdownEffects, { ownedComfy: [{ name: 'My Comfy' }], externalComfyCount: 1 });
  assert.equal(JSON.stringify(result).includes('private'), false);
});

test('foreground downloads, generation, export, updates and file actions block but background work and idle sessions do not', () => {
  const items = [
    ['execution', 'queued'], ['model-download', 'running'], ['download', 'running'], ['core-update', 'running'],
    ['asset-move', 'applying'], ['asset-deletion', 'applying'], ['video-export', 'exporting'], ['studio-submit', 'uploading'],
    ['ai', 'waiting'], ['video-sequence', 'running'], ['node-dependencies', 'starting'], ['rename', 'applying'],
    ['scan', 'running'], ['source-sync', 'queued'], ['component-hash', 'running'], ['hash', 'running'], ['launch', 'running'],
    ['download', 'paused'], ['execution', 'complete'], ['model-download', 'failed'],
  ].map(([action, status], index) => ({ id: 'task-' + index, action, status }));
  assert.deepEqual(filterActiveAppTasks(items).map(item => item.action), items.slice(0, 12).map(item => item.action));
  assert.equal(filterActiveAppTasks([{ id: 'x', status: 'running', kind: 'scan' }]).length, 0);
  assert.equal(filterActiveAppTasks([{ id: 'x', status: 'running', kind: 'unknown', background: true }]).length, 0);
  assert.equal(filterActiveAppTasks([{ id: 'x', status: 'running', kind: 'unknown' }]).length, 1);
});

test('busy controls are rejected and become available when foreground work finishes', async () => {
  const calls = [], jobs = [{ id: 'download', kind: 'model-download', status: 'queued' }];
  const runtime = createAppRuntime({ managed: true, requestAction: action => calls.push(action), getActiveTasks: () => jobs });
  await assert.rejects(request(runtime, 'stop'), fails('runtime_busy'));
  assert.equal(runtime.state, 'running'); assert.deepEqual(calls, []);
  jobs[0].status = 'complete';
  const response = await request(runtime, 'stop');
  assert.equal(response.status, 202); assert.equal(response.data.state, 'stopping');
  assert.deepEqual(calls, []);
  await response.afterResponse(); assert.deepEqual(calls, ['stop']);
});

test('accepted actions run once after acknowledgement and duplicate or conflicting requests return 409', async () => {
  const calls = [];
  const runtime = createAppRuntime({ managed: true, requestAction: action => calls.push(action) });
  const response = await request(runtime, 'restart');
  assert.equal(response.data.accepted, true); assert.equal(response.data.action, 'restart');
  assert.equal(runtime.state, 'restarting'); assert.deepEqual(calls, []);
  await assert.rejects(request(runtime, 'restart'), fails('runtime_action_pending'));
  await assert.rejects(request(runtime, 'stop'), fails('runtime_action_pending'));
  const first = response.afterResponse(), second = response.afterResponse();
  assert.equal(first, second); await first;
  assert.deepEqual(calls, ['restart']);
  await assert.rejects(request(runtime, 'stop'), fails('runtime_action_pending'));
});

test('async busy checks reserve synchronously to close concurrent control admission', async () => {
  let resolveJobs;
  const jobs = new Promise(resolve => { resolveJobs = resolve; });
  const runtime = createAppRuntime({ managed: true, requestAction() {}, getActiveTasks: () => jobs });
  const first = request(runtime, 'restart');
  assert.equal(runtime.state, 'restarting');
  await assert.rejects(request(runtime, 'stop'), fails('runtime_action_pending'));
  resolveJobs([{ id: 'update', kind: 'core-update', status: 'running' }]);
  await assert.rejects(first, fails('runtime_busy')); assert.equal(runtime.state, 'running');
});

test('direct servers support stop with an adapter and advertise that restart needs the launcher', async () => {
  const calls = [], runtime = createAppRuntime({ requestAction: action => calls.push(action) });
  const status = await runtime.snapshot();
  assert.equal(status.managed, false); assert.equal(status.canRestart, false); assert.equal(status.canStop, true);
  await assert.rejects(request(runtime, 'restart'), fails('runtime_restart_unavailable'));
  assert.equal(runtime.state, 'running');
  const response = await request(runtime, 'stop'); await response.afterResponse();
  assert.deepEqual(calls, ['stop']);
  const unavailable = createAppRuntime();
  await assert.rejects(request(unavailable, 'stop'), fails('runtime_stop_unavailable'));
});

test('a disconnected acknowledgement can abandon an undispatched action and stale callbacks cannot affect a new action', async () => {
  const calls = [], runtime = createAppRuntime({ managed: true, requestAction: action => calls.push(action) });
  const abandoned = await request(runtime, 'restart'); abandoned.abandonResponse();
  assert.equal(runtime.state, 'running');
  const next = await request(runtime, 'stop');
  abandoned.abandonResponse(); await abandoned.afterResponse();
  assert.equal(runtime.state, 'stopping'); assert.deepEqual(calls, []);
  await next.afterResponse(); next.abandonResponse();
  assert.equal(runtime.state, 'stopping'); assert.deepEqual(calls, ['stop']);
});

test('adapter failures recover a running control state and expose a generic error without leaking callback details', async () => {
  const error = new Error('C:\\private\\path secret=abc');
  let broken = true;
  const runtime = createAppRuntime({ managed: true, requestAction() { if (broken) throw error; } });
  const response = await request(runtime, 'restart');
  await assert.rejects(response.afterResponse(), actual => actual === error);
  const status = await runtime.snapshot();
  assert.equal(status.state, 'running'); assert.equal(status.lastError, 'The server action could not be completed.');
  assert.equal(JSON.stringify(status).includes('private'), false);
  broken = false;
  const next = await request(runtime, 'stop'); assert.equal(next.data.lastError, undefined); await next.afterResponse();
});

test('closed task owners are not queried after dispatch and busy reports do not truncate admission checks', async () => {
  let closed = false, reads = 0;
  const jobs = Array.from({ length: 30 }, (_, index) => ({ id: String(index), kind: 'download', status: 'running' }));
  const runtime = createAppRuntime({ managed: true, requestAction() { closed = true; }, getActiveTasks() {
    assert.equal(closed, false); reads++; return jobs;
  }, getComfyImpact() { assert.equal(closed, false); return {}; } });
  const busy = await runtime.snapshot(); assert.equal(busy.activeTasks.length, 20); assert.equal(busy.activeTaskCount, 30);
  await assert.rejects(request(runtime, 'restart'), fails('runtime_busy'));
  jobs.splice(0); const response = await request(runtime, 'stop'); await response.afterResponse();
  const previousReads = reads; assert.equal((await runtime.snapshot()).state, 'stopping'); assert.equal(reads, previousReads);
});

test('routing and body validation reject methods, unknown controls and unexpected input without dispatch', async () => {
  const calls = [], runtime = createAppRuntime({ managed: true, requestAction: action => calls.push(action) });
  assert.equal(await runtime.handle({ method: 'GET', path: '/api/other' }), null);
  assert.equal((await runtime.handle({ method: 'HEAD', path: '/api/app/runtime' })).data.state, 'running');
  await assert.rejects(runtime.handle({ method: 'POST', path: '/api/app/runtime' }), fails('runtime_method_not_allowed', 405));
  await assert.rejects(runtime.handle({ method: 'GET', path: '/api/app/runtime/stop' }), fails('runtime_method_not_allowed', 405));
  await assert.rejects(runtime.handle({ method: 'POST', path: '/api/app/runtime/arbitrary' }), fails('runtime_endpoint_not_found', 404));
  for (const body of [[], null, 'stop', { force: true }, { pid: process.pid }, { action: 'restart' }, Object.create({ inherited: true })]) {
    await assert.rejects(request(runtime, 'stop', body), fails('runtime_invalid_body', 400));
  }
  assert.equal(runtime.state, 'running'); assert.deepEqual(calls, []);
});

test('snapshot callback failure releases admission for the next request', async () => {
  let broken = true;
  const runtime = createAppRuntime({ managed: true, requestAction() {}, getActiveTasks() { if (broken) throw new Error('Task snapshot failed'); return []; } });
  await assert.rejects(request(runtime, 'stop'), /Task snapshot failed/); assert.equal(runtime.state, 'running');
  broken = false;
  const next = await request(runtime, 'stop'); await next.afterResponse();
});
