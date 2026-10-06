import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createComfyJobOperations } from '../backend/comfy-job-operations.mjs';
import { createComfyService } from '../backend/comfy.mjs';

const workflow = () => ({ '1': { class_type: 'Source', inputs: { color: 'blue' } }, '2': { class_type: 'Sink', inputs: { images: ['1', 0] } } });
const status = code => error => error.statusCode === code;
const defer = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const tick = () => new Promise(done => setImmediate(done));

function fixture({ native = async () => {}, observe = async () => new Map() } = {}) {
  const state = { jobs: [], workflows: [] }, saves = [], calls = [];
  const environment = { id: 'env', url: 'http://127.0.0.1:8188/', token: 'secret' };
  const options = { getState: () => state, getEnvironment: id => id === 'env' ? environment : null,
    save: async () => { saves.push(structuredClone(state)); },
    submitWorkflow: async (item, body) => {
      calls.push({ item, body }); body.onNativeDispatch(); await native(item, body);
      Object.assign(body.jobReservation, { promptId: 'job-1', id: 'job-1', status: 'queued', prompt: body.workflow, files: [] });
      await options.save();
    },
    observeJobs: async (item, jobs) => { calls.push({ observe: jobs.map(job => job.promptId) }); return observe(item, jobs); },
    cancelOwnedJob: async (_item, promptId) => { calls.push({ cancel: promptId }); state.jobs.find(job => job.promptId === promptId).status = 'canceled'; return { requested: true }; },
  };
  return { state, saves, calls, environment, options, operations: createComfyJobOperations(options) };
}

test('job summaries page before projection, stay local and exclude private graphs and provider errors', async () => {
  const f = fixture();
  for (let index = 0; index < 250; index++) f.state.jobs.push({ id: `job-${index}`, promptId: `job-${index}`, environmentId: 'env', name: `Name ${index}`, status: 'complete',
    prompt: { secret: 'private' }, graph: {}, settings: { token: 'private' }, error: 'C:/private/model/error', files: [{ filename: 'test.png' }] });
  const result = await f.operations.list('env', { offset: 200, limit: 2 });
  assert.deepEqual(result.items.map(job => job.promptId), ['job-49', 'job-48']); assert.equal(result.total, 250); assert.equal(result.hasMore, true);
  assert.equal(result.items[0].hasError, true); assert.equal(result.items[0].outputCount, 1);
  assert.ok(result.items.every(job => job.observation.state === 'stored'));
  assert.equal(f.calls.length, 0); assert.doesNotMatch(JSON.stringify(result), /private|settings|graph|prompt":/);
  result.items[0].name = 'changed'; assert.equal(f.state.jobs[49].name, 'Name 49');
});

test('owned admission rejects foreign jobs and malformed input before native requests or getters', async () => {
  const f = fixture(), abort = new AbortController(); abort.abort(); let getters = 0;
  const accessor = Object.defineProperty({ requestId: 'first' }, 'workflow', { enumerable: true, get() { getters++; return workflow(); } });
  const failures = [f.operations.get('env', 'foreign'), f.operations.outputs('env', 'foreign'), f.operations.cancel('env', 'foreign'),
    f.operations.get('other', 'foreign'), f.operations.get('env', '../bad'), f.operations.list('env', { status: 'all' }),
    f.operations.list('env', { limit: 101 }), f.operations.list('env', { query: {} }),
    f.operations.submit('env', accessor), f.operations.submit('env', { requestId: 'first', workflow: workflow(), savedWorkflowId: 'stored' }),
    f.operations.submit('env', { requestId: 'first', workflow: workflow() }, { signal: abort.signal })];
  const results = await Promise.allSettled(failures);
  assert.ok(results.every(result => result.status === 'rejected' && [400, 404, 499].includes(result.reason.statusCode)));
  assert.equal(f.calls.length, 0); assert.equal(getters, 0); assert.equal(f.state.jobs.length, 0);
});

test('synchronous model admission rejects inline and saved workflows before reservations, writes or native dispatch', async () => {
  const f = fixture(), inspected = [];
  const denied = createComfyJobOperations({ ...f.options, assertWorkflowAllowed(value) { inspected.push(value); throw Object.assign(new Error('Read the model notice'), { statusCode: 409, code: 'model_notice_required' }); } });
  const graph = { nodes: [{ id: 1, type: 'MiniMaxH3ImageToVideo', inputs: [], outputs: [], widgets_values: [] }], links: [] };
  f.state.workflows.push({ id: 'saved-h3', name: 'H3', workflow: graph });
  await assert.rejects(denied.submit('env', { requestId: 'inline', workflow: { prompt: { '1': { class_type: 'MiniMaxH3ImageToVideo', inputs: {} } } } }), { statusCode: 409, code: 'model_notice_required' });
  await assert.rejects(denied.submit('env', { requestId: 'saved', savedWorkflowId: 'saved-h3' }), { statusCode: 409, code: 'model_notice_required' });
  assert.equal(inspected.length, 2); assert.deepEqual(JSON.parse(JSON.stringify(inspected[1])), graph); assert.notEqual(inspected[1], graph);
  assert.deepEqual(f.state.jobs, []); assert.deepEqual(f.saves, []); assert.deepEqual(f.calls, []);
  await denied.close();
});

test('concurrent matching request IDs share one native submission and capture detached workflow/environment inputs', async () => {
  const gate = defer(), f = fixture({ native: () => gate.promise }), body = { requestId: 'first', workflow: workflow(), name: 'Example' };
  const first = f.operations.submit('env', body), second = f.operations.submit('env', structuredClone(body));
  body.workflow['1'].inputs.color = 'red'; f.environment.token = 'changed'; await tick();
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0].item.token, 'secret'); assert.equal(f.calls[0].body.workflow['1'].inputs.color, 'blue');
  assert.equal(f.saves[0].jobs[0].status, 'submitting'); assert.equal(f.saves[0].jobs[0].promptId, undefined);
  gate.resolve(); const [created, reused] = await Promise.all([first, second]);
  assert.equal(created.job.promptId, 'job-1'); assert.equal(created.reused, false); assert.equal(reused.reused, true); assert.equal(f.state.jobs.length, 1);
  const restarted = createComfyJobOperations(f.options);
  assert.equal((await restarted.submit('env', { requestId: 'first', workflow: workflow(), name: 'Example' })).reused, true);
  await assert.rejects(restarted.submit('env', { requestId: 'first', workflow: workflow(), name: 'Different' }), status(409));
  assert.equal(f.calls.length, 1);
});

test('ambiguous native failures retain request IDs across restart while explicit rejections can be retried', async () => {
  const f = fixture({ native: async () => { throw Object.assign(new Error('secret provider message'), { statusCode: 502 }); } });
  await assert.rejects(f.operations.submit('env', { requestId: 'first', workflow: workflow() }), status(409));
  assert.equal(f.state.jobs[0].status, 'unknown'); assert.equal(f.saves.at(-1).jobs[0].requestId, 'first');
  const restarted = createComfyJobOperations(f.options);
  await assert.rejects(restarted.submit('env', { requestId: 'first', workflow: workflow() }), status(409)); assert.equal(f.calls.length, 1);
  assert.equal((await restarted.list('env', { status: 'unknown' })).items[0].promptId, null);
  let rejected = true;
  const second = fixture({ native: async () => { if (rejected) throw Object.assign(new Error('Invalid native input'), { statusCode: 400 }); } });
  await assert.rejects(second.operations.submit('env', { requestId: 'first', workflow: workflow() }), status(400)); assert.equal(second.state.jobs.length, 0);
  rejected = false; await second.operations.submit('env', { requestId: 'first', workflow: workflow() }); assert.equal(second.calls.length, 2);
});

test('canceling one caller wait leaves the admitted submission running and close drains accepted work', async () => {
  const gate = defer(), f = fixture({ native: () => gate.promise }), abort = new AbortController();
  const call = f.operations.submit('env', { requestId: 'first', workflow: workflow() }, { signal: abort.signal });
  await tick(); abort.abort(); await assert.rejects(call, status(499));
  let closed = false; const closing = f.operations.close().then(() => { closed = true; }); await tick(); assert.equal(closed, false);
  await assert.rejects(f.operations.list('env'), status(503));
  gate.resolve(); await closing; assert.equal(f.state.jobs[0].promptId, 'job-1'); assert.equal(f.saves.at(-1).jobs[0].status, 'queued');
});

test('saved workflows snapshot version/name and outputs use only owned canonical references', async () => {
  const f = fixture({ observe: async (_item, jobs) => new Map(jobs.map(job => [job.promptId, { state: 'missing', checkedAt: '2026-10-01T00:00:00Z' }])) });
  f.state.workflows.push({ id: 'saved', name: 'Saved name', prompt: workflow() });
  await f.operations.submit('env', { requestId: 'first', savedWorkflowId: 'saved' });
  f.state.jobs[0].files = [{ filename: 'test.png', subfolder: 'C:/private', kind: 'images', url: 'https://private' },
    { filename: '../private.png', kind: 'images' }, { filename: 'music.wav', kind: 'audio' }];
  assert.equal(f.calls[0].body.name, 'Saved name');
  const outputs = await f.operations.outputs('env', 'job-1', { offset: 1, limit: 1 });
  assert.deepEqual(outputs.items, [{ index: 2, kind: 'audio', filename: 'music.wav', url: '/api/comfy/environments/env/output?promptId=job-1&index=2' }]);
  assert.equal(outputs.observation.state, 'missing'); assert.doesNotMatch(JSON.stringify(outputs), /private/);
  assert.equal((await f.operations.cancel('env', 'job-1')).job.status, 'canceled'); assert.deepEqual(f.calls.at(-1), { cancel: 'job-1' });
  const count = f.calls.length; assert.equal((await f.operations.cancel('env', 'job-1')).requested, false); assert.equal(f.calls.length, count);
});

test('real owner persists generic workflow files/progress and keeps references after native history eviction', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-owned-jobs-')), calls = []; let complete = false, evicted = false;
  const server = createServer(async (req, res) => {
    calls.push({ method: req.method, path: req.url }); res.setHeader('Content-Type', 'application/json');
    let body = ''; for await (const chunk of req) body += chunk;
    if (req.url === '/object_info') return res.end(JSON.stringify({ Source: { output: ['IMAGE'] }, Sink: { output_node: true } }));
    if (req.url === '/system_stats') return res.end(JSON.stringify({ system: {}, devices: [] }));
    if (req.url === '/prompt') return res.end(JSON.stringify({ prompt_id: 'owned-1', number: 0 }));
    if (req.url.startsWith('/history')) return res.end(JSON.stringify(complete && !evicted ? { 'owned-1': { status: { completed: true, messages: [['execution_start', { timestamp: 1000 }], ['execution_success', { timestamp: 2000 }]] },
      outputs: { '2': { images: [{ filename: 'saved.png', type: 'output', subfolder: '' }] } } } } : {}));
    if (req.url === '/queue') return res.end(JSON.stringify({ queue_running: [], queue_pending: complete ? [] : [[0, 'owned-1']] }));
    if (req.url.startsWith('/view?')) { res.setHeader('Content-Type', 'image/png'); return res.end(Buffer.from([137, 80, 78, 71])); }
    res.statusCode = 404; res.end('{}');
  });
  await listenForFetch(server);
  const service = await createComfyService({ dataDir });
  t.after(async () => { await service.close(); server.closeAllConnections(); await new Promise(done => server.close(done)); await rm(dataDir, { recursive: true, force: true }); });
  const env = (await service.environments.save({ name: 'Fixture', url: `http://127.0.0.1:${server.address().port}/`, token: 'test' })).item.id;
  const saved = (await service.workflows.save({ name: 'Original', workflow: workflow() })).item;
  const submitted = await service.jobs.submit(env, { requestId: 'persisted', savedWorkflowId: saved.id });
  assert.equal(submitted.job.promptId, 'owned-1'); assert.equal(submitted.job.origin, null);
  assert.equal((await service.jobs.get(env, 'owned-1')).observation.state, 'queued');
  const before = calls.length;
  await assert.rejects(service.jobs.get(env, 'foreign'), status(404)); await assert.rejects(service.jobs.outputs(env, 'foreign'), status(404));
  await assert.rejects(service.jobs.cancel(env, 'foreign'), status(404)); assert.equal(calls.length, before);
  complete = true; const completed = await service.jobs.get(env, 'owned-1'); assert.equal(completed.job.status, 'complete'); assert.equal(completed.job.progress.percent, 100);
  const state = JSON.parse(await readFile(join(dataDir, 'comfy', 'state.json'), 'utf8'));
  assert.equal(state.jobs[0].files[0].filename, 'saved.png'); assert.equal(state.jobs[0].outputsFinalized, true); assert.equal(state.jobs[0].requestId, 'persisted');
  evicted = true; const outputs = await service.jobs.outputs(env, 'owned-1'); assert.equal(outputs.items.length, 1); assert.equal(outputs.observation.state, 'missing');
  const output = await service.execution.output(env, { promptId: 'owned-1', index: 0 }); assert.deepEqual(await output.file.handle.readFile(), Buffer.from([137, 80, 78, 71])); await output.file.handle.close();
  assert.equal(calls.filter(call => call.path === '/prompt').length, 1);
});

test('HTTP caller cancellation does not stop an accepted native submission and shutdown drains its stored confirmation', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-owned-wait-')), gate = defer(), received = defer(), activities = []; let submissions = 0;
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json'); for await (const _chunk of req) { /* Drain the exact native request. */ }
    if (req.url === '/object_info') return res.end(JSON.stringify({ Source: { output: ['IMAGE'] }, Sink: { output_node: true } }));
    if (req.url === '/system_stats') return res.end(JSON.stringify({ system: {}, devices: [] }));
    if (req.url === '/prompt') { submissions++; received.resolve(); await gate.promise; return res.end(JSON.stringify({ prompt_id: 'accepted', number: 0 })); }
    res.statusCode = 404; res.end('{}');
  });
  await listenForFetch(server);
  const service = await createComfyService({ dataDir, onActivity: event => activities.push(event) });
  t.after(async () => { gate.resolve(); await service.close(); server.closeAllConnections(); await new Promise(done => server.close(done)); await rm(dataDir, { recursive: true, force: true }); });
  const env = (await service.environments.save({ name: 'Fixture', url: `http://127.0.0.1:${server.address().port}/`, token: 'test' })).item.id;
  const before = submissions;
  const management = await service.handle({ method: 'GET', path: `/api/comfy/environments/${env}/jobs` });
  assert.ok(Array.isArray(management.data.jobs)); assert.equal(submissions, before);
  const abort = new AbortController(), body = { requestId: 'keep-accepted', workflow: workflow() };
  const call = service.handle({ method: 'POST', path: `/api/comfy/environments/${env}/workflow-jobs/submit`, body, signal: abort.signal });
  await received.promise; abort.abort(); await assert.rejects(call, status(499));
  assert.equal(activities.filter(event => event.kind === 'comfy-job').length, 0, 'Unconfirmed reservations do not create a separate Activity identity.');
  const retry = service.jobs.submit(env, body); let closed = false;
  const closing = service.close().then(() => { closed = true; }); await tick(); assert.equal(closed, false);
  gate.resolve(); const recovered = await retry; await closing;
  assert.equal(recovered.job.promptId, 'accepted'); assert.equal(recovered.reused, true); assert.equal(submissions, 1);
  const stored = JSON.parse(await readFile(join(dataDir, 'comfy', 'state.json'), 'utf8'));
  assert.equal(stored.jobs[0].promptId, 'accepted'); assert.equal(stored.jobs[0].status, 'queued');
  assert.deepEqual(activities.filter(event => event.kind === 'comfy-job').map(event => event.data.id), ['accepted']);
});

test('startup turns only interrupted submissions into durable unknown records without contacting Comfy or republishing unchanged jobs', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-owned-recovery-')), activities = [];
  await mkdir(join(dataDir, 'comfy'));
  const persisted = { environments: [{ id: 'env', name: 'Offline', url: 'http://127.0.0.1:1/' }], workflows: [], jobs: [
    { id: 'reservation', environmentId: 'env', requestId: 'interrupted', requestFingerprint: 'saved', kind: 'execution', status: 'submitting' },
    { id: 'old-job', promptId: 'old-job', environmentId: 'env', kind: 'execution', status: 'complete' },
  ] };
  await writeFile(join(dataDir, 'comfy', 'state.json'), JSON.stringify(persisted));
  t.mock.method(globalThis, 'fetch', () => { throw new Error('Recovery must not contact Comfy.'); });
  const service = await createComfyService({ dataDir, onActivity: event => activities.push(event) });
  t.after(async () => { await service.close(); await rm(dataDir, { recursive: true, force: true }); });
  const result = await service.jobs.list('env', { status: 'unknown' }); assert.equal(result.items.length, 1);
  assert.equal(result.items[0].requestId, 'interrupted'); assert.equal(result.items[0].activityUnverified, true); assert.equal(result.items[0].hasError, true);
  const state = JSON.parse(await readFile(join(dataDir, 'comfy', 'state.json'), 'utf8')); assert.equal(state.jobs[0].status, 'unknown');
  assert.equal(state.jobs[1].status, 'complete'); assert.deepEqual(activities.filter(event => event.kind === 'comfy-job').map(event => event.data.id), ['reservation']);
});
