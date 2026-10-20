import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, rename } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { createComfyManagement } from '../backend/comfy-management.mjs';
import { createAtomicStateStore } from '../backend/atomic-state-store.mjs';
import { comfyEnvironmentIdentity } from '../backend/comfy-environment-identity.mjs';
import { createComfyDiagnosticHttpHandler } from '../backend/comfy-diagnostic-http.mjs';

const status = code => error => error.statusCode === code;
const deferred = () => {
  let resolvePromise, reject;
  const promise = new Promise((resolve, fail) => { resolvePromise = resolve; reject = fail; });
  return { promise, resolve: resolvePromise, reject };
};
async function until(predicate) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    if (predicate()) return;
    await new Promise(resolveWait => setTimeout(resolveWait, 1));
  }
  throw new Error('The isolated diagnostic fixture did not reach the expected state.');
}
const legacyJob = (id, output = '', changes = {}) => ({
  id, environmentId: 'fixture', kind: 'diagnostic', name: 'python', status: 'complete',
  target: 'C:\\private-installation', pid: 777, error: 'private raw error',
  startedAt: '2026-10-02T01:00:00.000Z', finishedAt: '2026-10-02T01:00:01.000Z', output,
  ...changes,
});

async function fixture(t, { jobs = [], pauseRunner = false } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'awiw-fixed-diagnostics-'));
  const root = join(dir, 'ComfyUI'), python = join(root, 'fixture-python.exe');
  await mkdir(join(root, 'custom_nodes'), { recursive: true });
  await writeFile(join(root, 'main.py'), '# isolated fixture');
  await writeFile(python, 'mock executable: never launched');
  await writeFile(join(dir, 'management.json'), JSON.stringify({ jobs }));
  const env = {
    id: 'fixture', clientId: 'client-fixture', name: 'Private environment', root, python,
    url: 'http://127.0.0.1:1/', token: 'stored-token-unique-secret', kind: 'local',
    createdAt: '2026-10-02T00:00:00.000Z',
  };
  const second = { ...env, id: 'other' }, environments = new Map([[env.id, env], [second.id, second]]);
  const calls = [], services = [], controls = { busy: false, beforeSave: null, afterSave: null, saves: 0 };
  async function open() {
    const service = await createComfyManagement({
      dir, getEnv(id) {
        const current = environments.get(id);
        if (!current) throw Object.assign(new Error('Private missing environment path'), { statusCode: 404 });
        return current;
      },
      log() {}, saveEnvironments: async () => {}, isEnvironmentBusy: () => controls.busy,
      createStateStore(options) {
        const store = createAtomicStateStore(options);
        return {
          async save(value) {
            const snapshot = structuredClone(value), sequence = ++controls.saves;
            await controls.beforeSave?.(snapshot, sequence);
            await store.save(value);
            await controls.afterSave?.(snapshot, sequence);
          },
          flush: store.flush,
        };
      },
      commandRunner(job, executable, args, cwd, options) {
        const gate = deferred();
        calls.push({ job, executable, args: [...args], cwd, options, gate });
        options.append(job, 'Fixture diagnostic output\n');
        if (!pauseRunner) gate.resolve();
        return gate.promise;
      },
    });
    services.push(service);
    return service;
  }
  const service = await open(), base = `/api/comfy/environments/${env.id}/management/mcp/diagnostics`;
  const http = (suffix = '', { method = 'GET', query, body, signal } = {}) => service.handle({ method, path: base + suffix, query, body, signal });
  const run = (helper = 'python', requestId = randomUUID()) => service.diagnosticOperations.run(env.id, { helper, requestId });
  async function finish(id) {
    await until(() => service.jobs().some(job => job.id === id && !['queued', 'running'].includes(job.status)));
    return service.jobs().find(job => job.id === id);
  }
  t.after(async () => {
    controls.beforeSave = controls.afterSave = null;
    for (const call of calls) call.gate.resolve();
    await Promise.all(services.map(owner => owner.close()));
    const resolved = resolve(dir), temporaryRoot = resolve(tmpdir()) + sep;
    assert.ok(resolved.startsWith(temporaryRoot), 'cleanup stays within the temporary fixture directory');
    await rm(resolved, { recursive: true, force: true });
  });
  return { dir, root, python, env, second, environments, service, base, controls, calls, http, run, finish, open };
}

test('fixed diagnostic HTTP and direct operations share one owner without changing existing UI operation keys', async t => {
  const f = await fixture(t);
  assert.ok(Object.isFrozen(f.service.diagnosticOperations));
  assert.deepEqual(Object.keys(f.service.diagnosticOperations).sort(), ['cancel', 'get', 'list', 'readLog', 'run']);
  // Pin the existing UI entry points, while allowing separate new management
  // adapters to be added without pretending diagnostic ownership changed.
  for (const name of ['getInventory', 'getJobs', 'checkUpdates', 'reviewAction', 'applyAction', 'stopOwnedRuntime',
    'runDiagnostic', 'cancelJob', 'getConsole', 'consoleAction', 'searchRegistry', 'getRegistryPackage',
    'reviewMaintenanceAction', 'getMaintenanceReview', 'applyMaintenanceAction', 'cancelMaintenanceJob', 'checkMaintenanceUpdates']) {
    assert.equal(typeof f.service.operations[name], 'function', name);
  }
  for (const name of ['reviewSourceAction', 'getSourceReview']) assert.equal(typeof f.service.operations[name], 'function', name);
  assert.equal(Object.hasOwn(f.service.operations, 'diagnosticOperations'), false);
  for (const helper of ['python', 'dependencies', 'packages', 'torch']) {
    const requestId = randomUUID();
    const response = await f.http('/run', { method: 'POST', body: { helper, requestId } });
    assert.equal(response.status, 202);
    assert.equal(response.data.jobId, requestId);
    assert.equal(response.data.origin, 'mcp');
    assert.equal(response.data.reused, false);
    await f.finish(requestId);
  }
  const expected = [
    ['--version'], ['-I', '-m', 'pip', 'check'], ['-I', '-m', 'pip', 'list', '--format=json'],
    ['-I', '-c', 'import json,torch; print(json.dumps({"version":torch.__version__,"cuda":torch.version.cuda,"available":torch.cuda.is_available(),"devices":torch.cuda.device_count()}))'],
  ];
  assert.deepEqual(f.calls.map(call => call.args), expected);
  assert.ok(f.calls.every(call => call.executable === f.python && call.cwd === f.root && call.options.timeout === 120_000));
  assert.deepEqual((await f.http()).data, await f.service.diagnosticOperations.list(f.env.id));
  const ui = await f.service.operations.runDiagnostic(f.env.id, { helper: 'python' });
  await f.finish(ui.id);
  assert.deepEqual(f.calls.at(-1).args, ['--version']);
  assert.equal((await f.service.diagnosticOperations.get(f.env.id, { jobId: ui.id })).origin, 'legacy');
});

test('retained diagnostic requests replay after restart and bind full environment identity and helper', async t => {
  const f = await fixture(t), requestId = randomUUID();
  const started = await f.run('python', requestId);
  await f.finish(requestId);
  await f.service.close();
  const reopened = await f.open();
  const replay = await reopened.diagnosticOperations.run(f.env.id, { helper: 'python', requestId });
  assert.equal(replay.jobId, started.jobId);
  assert.equal(replay.reused, true);
  assert.equal(replay.status, 'complete');
  assert.equal(f.calls.length, 1);
  await assert.rejects(reopened.diagnosticOperations.run(f.second.id, { helper: 'python', requestId }), status(409));
  await assert.rejects(reopened.diagnosticOperations.run(f.env.id, { helper: 'packages', requestId }), status(409));
  for (const key of ['clientId', 'name', 'url', 'root', 'python', 'token', 'kind', 'createdAt']) {
    const previous = f.env[key];
    f.env[key] = previous + '-changed';
    await assert.rejects(reopened.diagnosticOperations.run(f.env.id, { helper: 'python', requestId }), status(409), key);
    f.env[key] = previous;
  }
  assert.equal(f.calls.length, 1);
});

test('concurrent same-intent requests join durable admission and execute exactly once', async t => {
  const f = await fixture(t, { pauseRunner: true }), gate = deferred(), entered = deferred(), requestId = randomUUID();
  f.controls.beforeSave = async state => {
    if (state.jobs.some(job => job.id === requestId && job.status === 'queued')) {
      entered.resolve();
      await gate.promise;
    }
  };
  let firstDone = false, secondDone = false;
  const first = f.run('python', requestId).then(value => { firstDone = true; return value; });
  await entered.promise;
  const second = f.run('python', requestId).then(value => { secondDone = true; return value; });
  await new Promise(resolveWait => setImmediate(resolveWait));
  assert.equal(firstDone, false);
  assert.equal(secondDone, false, 'a queued in-memory record is not an admitted receipt');
  await assert.rejects(f.run('packages', requestId), status(409));
  gate.resolve();
  const [one, two] = await Promise.all([first, second]);
  assert.equal(one.jobId, two.jobId);
  assert.equal(one.reused, false);
  assert.equal(two.reused, true);
  assert.equal(f.calls.length, 1);
  f.calls[0].gate.resolve();
  await f.finish(requestId);
});

for (const failure of ['save', 'registration']) {
  test(`concurrent replay shares ${failure} admission failure with no ghost receipt or process`, async t => {
    const f = await fixture(t), gate = deferred(), entered = deferred(), requestId = randomUUID();
    f.controls.beforeSave = async state => {
      if (!state.jobs.some(job => job.id === requestId && job.status === 'queued')) return;
      entered.resolve();
      await gate.promise;
      if (failure === 'save') throw new Error('Private disk error C:\\secret-path');
      f.env.token = 'changed-during-admission';
    };
    const first = f.run('python', requestId);
    void first.catch(() => {});
    await entered.promise;
    const second = f.run('python', requestId);
    void second.catch(() => {});
    gate.resolve();
    const results = await Promise.allSettled([first, second]);
    assert.ok(results.every(result => result.status === 'rejected'));
    assert.ok(results.every(result => result.reason.statusCode === (failure === 'save' ? 500 : 409)));
    assert.ok(results.every(result => !result.reason.message.includes('secret-path')));
    assert.equal(f.calls.length, 0);
    assert.deepEqual(f.service.jobs(), []);
    assert.equal(f.service.hasActiveAction(f.env.id), false);
    const saved = JSON.parse(await readFile(join(f.dir, 'management.json'), 'utf8'));
    assert.deepEqual(saved.jobs, []);
  });
}

for (const change of ['token', 'external-busy', 'python-file', 'root-folder', 'main-file']) {
  test(`final saved admission rejects changed ${change} before any command starts`, async t => {
    const f = await fixture(t), requestId = randomUUID();
    let changed = false;
    f.controls.afterSave = async state => {
      if (changed || !state.jobs.some(job => job.id === requestId && job.status === 'running')) return;
      changed = true;
      if (change === 'token') f.env.token = 'late-token';
      else if (change === 'external-busy') f.controls.busy = true;
      else if (change === 'python-file') await writeFile(f.python, 'replaced executable bytes');
      else if (change === 'root-folder') {
        await rename(f.root, f.root + '-old');
        await mkdir(f.root);
        await writeFile(join(f.root, 'main.py'), '# replaced root');
        await writeFile(f.python, 'replaced executable');
      } else await rm(join(f.root, 'main.py'));
    };
    await assert.rejects(f.run('python', requestId), error => [400, 409].includes(error.statusCode));
    assert.equal(f.calls.length, 0);
    assert.deepEqual(f.service.jobs(), []);
    assert.equal(f.service.hasActiveAction(f.env.id), false);
    assert.deepEqual(JSON.parse(await readFile(join(f.dir, 'management.json'), 'utf8')).jobs, []);
  });
}

test('running-state admission cancellation never invokes the command runner and remains a retained canceled receipt', async t => {
  const f = await fixture(t), requestId = randomUUID();
  let canceling;
  f.controls.afterSave = async state => {
    if (canceling || !state.jobs.some(job => job.id === requestId && job.status === 'running')) return;
    canceling = f.service.diagnosticOperations.cancel(f.env.id, { jobId: requestId });
    void canceling.catch(() => {});
  };
  await f.run('python', requestId);
  const canceled = await canceling;
  assert.equal(canceled.requested, true);
  assert.equal(canceled.cancelRequested, true);
  assert.equal(canceled.canCancel, false);
  const finished = await f.finish(requestId);
  assert.equal(finished.status, 'canceled');
  assert.equal(f.calls.length, 0);
  assert.equal((await f.run('python', requestId)).reused, true);
  assert.equal(f.service.hasActiveAction(f.env.id), false);
});

test('cancel marks a request independently of completion and excludes legacy jobs from the MCP scope', async t => {
  const f = await fixture(t, { pauseRunner: true }), requestId = randomUUID();
  const running = await f.run('python', requestId);
  assert.equal(running.canCancel, true);
  const canceled = await f.http(`/${requestId}/cancel`, { method: 'POST', body: {} });
  assert.equal(canceled.status, 202);
  assert.equal(canceled.data.requested, true);
  assert.equal(canceled.data.cancelRequested, true);
  assert.equal(canceled.data.status, 'running');
  assert.equal(canceled.data.canCancel, false);
  assert.equal((await f.http(`/${requestId}/log`)).data.complete, false);
  f.calls[0].gate.resolve();
  assert.equal((await f.finish(requestId)).status, 'canceled');
  assert.equal((await f.http(`/${requestId}/log`)).data.complete, true);
  await assert.rejects(f.service.diagnosticOperations.cancel(f.second.id, { jobId: requestId }), status(404));
  const ui = await f.service.operations.runDiagnostic(f.env.id, { helper: 'python' });
  await assert.rejects(f.service.diagnosticOperations.cancel(f.env.id, { jobId: ui.id }), status(409));
  assert.deepEqual(await f.service.operations.cancelJob(f.env.id, { jobId: ui.id }), { requested: true });
  f.calls.at(-1).gate.resolve();
  assert.equal((await f.finish(ui.id)).status, 'canceled');
});

test('fixed helpers reject inherited keys and caller command fields before admission', async t => {
  const f = await fixture(t);
  for (const helper of ['constructor', 'toString', '__proto__', 'python --version']) {
    await assert.rejects(f.run(helper), status(400));
    await assert.rejects(f.service.operations.runDiagnostic(f.env.id, { helper }), status(400));
  }
  for (const body of [
    { helper: 'python', requestId: randomUUID(), args: ['private'] },
    { helper: 'python', requestId: randomUUID(), executable: f.python },
    { helper: 'python', requestId: randomUUID(), root: f.root },
    { helper: 'python', requestId: randomUUID(), command: 'python --version' },
    { helper: 'python', requestId: randomUUID().toUpperCase() },
    { helper: 'python', requestId: randomUUID() + '\n' },
  ]) await assert.rejects(f.http('/run', { method: 'POST', body }), status(400));
  const getter = {};
  Object.defineProperty(getter, 'helper', { enumerable: true, get() { throw new Error('must not evaluate'); } });
  await assert.rejects(f.service.diagnosticOperations.run(f.env.id, getter), status(400));
  assert.equal(f.calls.length, 0);
  assert.deepEqual(f.service.jobs(), []);
});

test('local registered paths and shared management locks prevent invalid or competing admission', async t => {
  const f = await fixture(t, { pauseRunner: true });
  for (const root of ['relative/root', '\\\\server\\share', '\\\\?\\C:\\device']) {
    const previous = f.env.root;
    f.env.root = root;
    await assert.rejects(f.run(), status(400));
    f.env.root = previous;
  }
  f.controls.busy = true;
  await assert.rejects(f.run(), status(409));
  f.controls.busy = false;
  const first = await f.run();
  await assert.rejects(f.run(), status(409));
  await assert.rejects(f.service.operations.runDiagnostic(f.env.id, { helper: 'python' }), status(409));
  f.calls[0].gate.resolve();
  await f.finish(first.jobId);
  assert.equal(f.calls.length, 1);
});

test('restart preserves interrupted receipts and refuses request IDs occupied by other jobs', async t => {
  const requestId = randomUUID(), interrupted = legacyJob(requestId, 'partial', {
    status: 'running', name: 'python', diagnosticRequest: { requestId, helper: 'python' },
  });
  const f = await fixture(t, { jobs: [interrupted, legacyJob('other-record', 'private', { kind: 'console' })] });
  // The existing persisted identity must describe the exact registered fixture.
  await f.service.close();
  const saved = JSON.parse(await readFile(join(f.dir, 'management.json'), 'utf8'));
  saved.jobs[0].diagnosticRequest.environmentIdentity = comfyEnvironmentIdentity(f.env);
  await writeFile(join(f.dir, 'management.json'), JSON.stringify(saved));
  const reopened = await f.open();
  const receipt = await reopened.diagnosticOperations.run(f.env.id, { helper: 'python', requestId });
  assert.equal(receipt.status, 'interrupted');
  assert.equal(receipt.reused, true);
  assert.equal(receipt.hasError, true);
  assert.equal(f.calls.length, 0);
  const collision = randomUUID();
  await reopened.close();
  saved.jobs.push(legacyJob(collision, '', { kind: 'console' }));
  await writeFile(join(f.dir, 'management.json'), JSON.stringify(saved));
  const occupied = await f.open();
  await assert.rejects(occupied.diagnosticOperations.run(f.env.id, { helper: 'python', requestId: collision }), status(409));
});

test('diagnostic metadata whitelists legacy records and paginates only the global retained window', async t => {
  const jobs = Array.from({ length: 125 }, (_, index) => legacyJob(`job-${index}`, 'private output', {
    kind: index === 124 ? 'console' : 'diagnostic', name: index === 123 ? 'private command code' : 'python',
  }));
  const f = await fixture(t, { jobs });
  const first = (await f.http('', { query: { limit: '1' } })).data;
  assert.equal(first.retainedLimit, 100);
  assert.equal(first.total, 99);
  assert.equal(first.jobs[0].jobId, 'job-25');
  assert.equal(first.hasMore, true);
  const rest = await f.service.diagnosticOperations.list(f.env.id, { offset: 1, limit: 100, revision: first.revision });
  assert.equal(rest.jobs.length, 98);
  assert.equal(rest.jobs.at(-1).helper, null);
  assert.equal(rest.jobs.at(-1).origin, 'legacy');
  const serialized = JSON.stringify(rest);
  for (const secret of ['private output', 'private raw error', 'private-installation', 'private command code']) {
    assert.equal(serialized.includes(secret), false, secret);
  }
  assert.ok(rest.jobs.every(job => !Object.hasOwn(job, 'pid') && !Object.hasOwn(job, 'output') && !Object.hasOwn(job, 'error') && !Object.hasOwn(job, 'target')));
  await assert.rejects(f.service.diagnosticOperations.get(f.env.id, { jobId: 'job-0' }), error => {
    assert.equal(error.statusCode, 404);
    assert.match(error.message, /do not establish whether an action ran/);
    return true;
  });
  await assert.rejects(f.service.diagnosticOperations.get(f.env.id, { jobId: 'job-124' }), status(404));
  await assert.rejects(f.service.diagnosticOperations.list(f.env.id, { offset: 1 }), status(400));
});

test('logs redact complete retained content before tail and page clipping and preserve UTF-16 boundaries', async t => {
  const output = 'prefix'.repeat(7000) + 'Authorization: Bearer private-secret\n'
    + 'stored-token-unique-secret\nhttps://user:password@example.test/path\n'
    + '界'.repeat(59900) + '😀tail';
  const f = await fixture(t, { jobs: [legacyJob('log-record', output)] });
  const meta = await f.service.diagnosticOperations.get(f.env.id, { jobId: 'log-record' });
  assert.equal(meta.outputLength, 60000);
  assert.equal(meta.retainedTruncated, true);
  const first = await f.service.diagnosticOperations.readLog(f.env.id, { jobId: 'log-record', limit: 16000 });
  assert.equal(first.totalLength, 60000);
  assert.equal(first.retainedTruncated, true);
  assert.equal(first.complete, true);
  assert.ok(first.text.isWellFormed());
  assert.equal(first.text.includes('private-secret'), false);
  assert.equal(first.text.includes('stored-token-unique-secret'), false);
  assert.equal(first.text.includes('user:password'), false);
  const emojiOffset = first.totalLength - '😀tail'.length;
  const emoji = await f.service.diagnosticOperations.readLog(f.env.id, { jobId: 'log-record', offset: emojiOffset, limit: 2, revision: first.revision });
  assert.equal(emoji.text, '😀');
  await assert.rejects(f.service.diagnosticOperations.readLog(f.env.id, { jobId: 'log-record', offset: emojiOffset + 1, revision: first.revision }), status(400));
  await assert.rejects(f.service.diagnosticOperations.readLog(f.env.id, { jobId: 'log-record', offset: emojiOffset, limit: 1, revision: first.revision }), status(400));
  const end = await f.service.diagnosticOperations.readLog(f.env.id, { jobId: 'log-record', offset: first.totalLength, revision: first.revision });
  assert.equal(end.text, '');
  assert.equal(end.hasMore, false);
});

test('log and list continuations pin raw content and current credential identity', async t => {
  const f = await fixture(t, { pauseRunner: true }), running = await f.run();
  const job = f.calls[0].job;
  job.output = 'API_KEY=first-secret\n' + f.env.token + '\n😀text';
  const first = await f.service.diagnosticOperations.readLog(f.env.id, { jobId: running.jobId, limit: 4 });
  const list = await f.service.diagnosticOperations.list(f.env.id);
  job.output = job.output.replace('first-secret', 'other-secret');
  await assert.rejects(f.service.diagnosticOperations.readLog(f.env.id, { jobId: running.jobId, revision: first.revision }), status(409));
  await assert.rejects(f.service.diagnosticOperations.list(f.env.id, { offset: 1, revision: list.revision }), status(409));
  const refreshed = await f.service.diagnosticOperations.readLog(f.env.id, { jobId: running.jobId });
  assert.equal(refreshed.text.includes('other-secret'), false);
  assert.equal(refreshed.text.includes(f.env.token), false);
  f.env.token = 'replacement-private-token';
  await assert.rejects(f.service.diagnosticOperations.readLog(f.env.id, { jobId: running.jobId, revision: refreshed.revision }), status(409));
  f.calls[0].gate.resolve();
  await f.finish(running.jobId);
});

test('diagnostic HTTP strictly validates encoded IDs, query fields, bodies and page limits', async t => {
  const f = await fixture(t, { jobs: [legacyJob('record')] });
  for (const query of [
    { offset: '01' }, { limit: '0' }, { limit: '101' }, { offset: '101', revision: 'a'.repeat(64) },
    { revision: 'a'.repeat(64) + '\n' }, { output: 'yes' }, new URLSearchParams('limit=1&limit=2'),
  ]) await assert.rejects(f.http('', { query }), status(400));
  for (const query of [{ limit: 16001 }, { offset: 60001, revision: 'a'.repeat(64) }, { offset: 1 }]) {
    await assert.rejects(f.http('/record/log', { query }), status(400));
  }
  for (const id of ['bad%0Aid', '%ZZ', 'folder%2Fpath', 'a'.repeat(201)]) {
    await assert.rejects(f.service.handle({ method: 'GET', path: `/api/comfy/environments/${id}/management/mcp/diagnostics` }), status(400));
    await assert.rejects(f.http('/' + id), status(400));
  }
  await assert.rejects(f.http('/record', { query: { revision: 'a'.repeat(64) } }), status(400));
  await assert.rejects(f.http('/record', { body: { unexpected: true } }), status(400));
  await assert.rejects(f.http('/record/cancel', { method: 'POST', body: { jobId: 'record' } }), status(400));
  await assert.rejects(f.http('/run', { method: 'POST', query: { limit: 1 }, body: { helper: 'python', requestId: randomUUID() } }), status(400));
  await assert.rejects(f.http('/record', { method: 'DELETE' }), status(405));
  assert.equal(f.calls.length, 0);
});

test('unknown stored diagnostic statuses fail safe instead of inventing completion', async t => {
  const f = await fixture(t, { jobs: [legacyJob('invalid', 'private output', { status: 'unexpected-private-status' })] });
  await assert.rejects(f.http('/invalid'), error => error.statusCode === 500 && !error.message.includes('unexpected-private-status'));
  await assert.rejects(f.http(), status(500));
});

test('read cancellation retains owner admission for draining while aborted POST still admits its fixed job', async t => {
  const gate = deferred(), entered = deferred();
  let drained = false;
  const handler = createComfyDiagnosticHttpHandler({ operations: {
    async list() { entered.resolve(); await gate.promise; drained = true; return {}; },
  } });
  const controller = new AbortController();
  const reading = handler({ method: 'GET', path: '/api/comfy/environments/fixture/management/mcp/diagnostics', signal: controller.signal });
  await entered.promise;
  controller.abort();
  await assert.rejects(reading, status(499));
  assert.equal(drained, false);
  gate.resolve();
  await until(() => drained);
  const f = await fixture(t), requestId = randomUUID();
  const response = await f.http('/run', { method: 'POST', signal: controller.signal, body: { helper: 'python', requestId } });
  assert.equal(response.status, 202);
  await f.finish(requestId);
  assert.equal(f.calls.length, 1);
});

test('idempotent close drains pending durable admission and blocks execution when shutdown intervenes', async t => {
  const f = await fixture(t), gate = deferred(), entered = deferred(), requestId = randomUUID();
  f.controls.beforeSave = async state => {
    if (state.jobs.some(job => job.id === requestId && job.status === 'queued')) {
      entered.resolve();
      await gate.promise;
    }
  };
  const admitted = f.run('python', requestId);
  void admitted.catch(() => {});
  await entered.promise;
  let finished = false;
  const closing = f.service.close();
  closing.then(() => { finished = true; });
  assert.equal(f.service.close(), closing);
  await assert.rejects(f.service.diagnosticOperations.list(f.env.id), status(503));
  assert.equal(finished, false);
  gate.resolve();
  await assert.rejects(admitted, status(503));
  await closing;
  assert.equal(finished, true);
  assert.equal(f.calls.length, 0);
  assert.deepEqual(f.service.jobs(), []);
  assert.equal(f.service.hasActiveAction(f.env.id), false);
});
