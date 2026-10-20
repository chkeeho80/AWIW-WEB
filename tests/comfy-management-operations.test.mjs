import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createComfyManagement } from '../backend/comfy-management.mjs';

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const status = code => error => error.statusCode === code;
const diskFailure = error => ['EISDIR', 'EACCES', 'EPERM'].includes(error.code);

async function fixture(t, { onActivity = () => {} } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'awiw-management-operations-')), root = join(dir, 'ComfyUI');
  await mkdir(join(root, 'custom_nodes'), { recursive: true });
  await writeFile(join(root, 'main.py'), '# isolated fixture');
  const env = { id: 'fixture', root, python: process.execPath, url: 'http://127.0.0.1:1/' };
  const second = { ...env, id: 'other' }, envs = new Map([[env.id, env], [second.id, second]]);
  const calls = [], events = [], inventory = { root, nodes: [{ name: 'Fixture', version: '1.0', files: ['original.py'] }], core: { version: '1.0' } };
  const gates = {}, entered = {}, activity = { value: {} };
  async function record(name, ...args) { calls.push({ name, args: structuredClone(args) }); entered[name]?.resolve(); if (gates[name]) await gates[name].promise; }
  const service = await createComfyManagement({ dir,
    getEnv(id) { const value = envs.get(id); if (!value) throw Object.assign(new Error('ComfyUI environment not found.'), { statusCode: 404 }); return value; },
    log() {}, saveEnvironments: async () => {}, getEnvironmentActivity: () => activity.value,
    onActivity: event => { events.push(structuredClone(event)); onActivity(event); },
    createOperations: () => ({
      async inventory(value) { await record('inventory', value); return inventory; },
      async check(value) { await record('check', value); return { rows: [{ name: 'Fixture', status: 'available' }] }; },
      async search(query) { await record('search', query); return { items: [{ id: 'fixture-node', name: query }] }; },
      async registry(id, version) { await record('registry', id, version); return { id, version, versions: ['1.0'] }; },
      async review(value, body, plan) {
        await record('review', value, body);
        plan.description = 'Reviewed fixture update'; plan.targets = body.names.map(name => ({ name, files: ['original.py'] }));
        plan.commands = [['fixture', ...body.names]];
      },
      async execute(value, plan, job) { job.output = 'Fixture execution output\n'; await record('execute', value, plan); job.evidence = { names: plan.targets.map(target => target.name) }; },
    }),
  });
  t.after(async () => {
    for (const gate of Object.values(gates)) gate.resolve();
    const temporary = join(dir, 'management.json.tmp');
    if ((await stat(temporary).catch(() => null))?.isDirectory()) await rm(temporary, { recursive: true });
    await service.close(); await rm(dir, { recursive: true, force: true });
  });
  const call = (action, body, method = body === undefined ? 'GET' : 'POST', id = env.id) => service.handle({ method, path: `/api/comfy/environments/${id}/${action}`, body });
  async function finish(id) {
    for (let index = 0; index < 300; index++) {
      const job = service.jobs().find(item => item.id === id);
      if (job && !['running', 'queued'].includes(job.status)) return job;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    throw new Error('Fixture action did not finish.');
  }
  function pause(name) { entered[name] = deferred(); gates[name] = deferred(); return { entered: entered[name].promise, release: gates[name].resolve }; }
  const failWrites = () => mkdir(join(dir, 'management.json.tmp'));
  const repairWrites = () => rm(join(dir, 'management.json.tmp'), { recursive: true, force: true });
  return { dir, root, env, second, envs, service, operations: service.operations, calls, events, inventory, activity, call, finish, pause, failWrites, repairWrites };
}

test('management HTTP and direct operations share snapshots and existing response envelopes', async t => {
  const f = await fixture(t), op = f.operations;
  assert.equal(Object.isFrozen(op), true);
  assert.deepEqual(Object.keys(op).sort(), ['getInventory', 'getJobs', 'checkUpdates', 'reviewAction', 'applyAction', 'stopOwnedRuntime', 'runDiagnostic', 'cancelJob', 'getConsole', 'consoleAction', 'searchRegistry', 'getRegistryPackage',
    'checkMaintenanceUpdates', 'reviewMaintenanceAction', 'getMaintenanceReview', 'applyMaintenanceAction', 'cancelMaintenanceJob', 'reviewSourceAction', 'getSourceReview'].sort());
  assert.deepEqual((await f.call('management')).data, await op.getInventory(f.env.id));
  assert.deepEqual((await f.call('jobs')).data, await op.getJobs(f.env.id));
  assert.deepEqual((await f.call('update-check', {})).data, await op.checkUpdates(f.env.id));
  assert.deepEqual((await f.call('registry', { query: 'Exact term' })).data, await op.searchRegistry(f.env.id, { query: 'Exact term' }));
  assert.deepEqual((await f.call('registry/name%20with%20spaces/versions/1.0%2Bcpu')).data,
    await op.getRegistryPackage(f.env.id, { packageId: 'name with spaces', version: '1.0+cpu' }));
  const sessionResponse = await f.call('console', { action: 'create', title: 'Fixture console' });
  assert.equal(sessionResponse.status, 202);
  assert.deepEqual((await f.call('console')).data, await op.getConsole(f.env.id));
  assert.equal(await f.call('unrelated'), null);
  assert.equal(await f.call('registry/name/versions', {}, 'POST'), null);
  await assert.rejects(f.call('management', {}, 'POST'), status(405));
  await assert.rejects(f.call('management', {}, 'POST', 'missing'), status(404));
  f.envs.set('literal%20id', { ...f.env, id: 'literal%20id' });
  assert.equal((await f.call('management', undefined, 'GET', 'literal%20id')).data.root, f.root, 'environment IDs retain literal URL-path semantics');
  const direct = await op.getInventory(f.env.id); direct.nodes[0].files.push('caller.py');
  const response = await f.call('management'); response.data.core.version = 'caller';
  assert.deepEqual(f.inventory.nodes[0].files, ['original.py']); assert.equal(f.inventory.core.version, '1.0');
  sessionResponse.data.jobIds.push('caller');
  const consoleState = await op.getConsole(f.env.id); consoleState.sessions[0].jobIds.push('another');
  assert.deepEqual((await op.getConsole(f.env.id)).sessions[0].jobIds, []);
});

test('every direct operation validates its environment and rejects new calls once management closes', async t => {
  const f = await fixture(t);
  for (const [name, operation] of Object.entries(f.operations)) {
    await assert.rejects(operation('missing'), status(404), name);
    await assert.rejects(operation(undefined), status(400), name);
    await assert.rejects(operation(f.env.id, null), status(400), name);
  }
  assert.equal(f.calls.length, 0, 'invalid requests cannot enter the engine');
  await f.service.close();
  for (const [name, operation] of Object.entries(f.operations)) await assert.rejects(operation(f.env.id), status(503), name);
  await assert.rejects(f.call('registry/package/versions'), status(503));
  await assert.rejects(f.call('console', {}), status(503));
  assert.equal(await f.call('unrelated'), null);
});

test('review and apply snapshot nested caller input and output while preserving plan ownership and one-use tokens', async t => {
  const f = await fixture(t), gate = f.pause('review');
  const body = { kind: 'nodes-update', names: ['reviewed'] };
  const reviewing = f.operations.reviewAction(f.env.id, body);
  body.names[0] = 'caller-before-await';
  await gate.entered; gate.release();
  const plan = await reviewing, planId = plan.id;
  assert.deepEqual(plan.targets[0].files, ['original.py']);
  plan.targets[0].name = 'caller'; plan.targets[0].files.push('caller.py'); plan.commands[0][1] = 'caller'; plan.root = 'caller';
  await assert.rejects(f.operations.applyAction(f.second.id, { planId }), status(409));
  const applyBody = { planId }, applying = f.operations.applyAction(f.env.id, applyBody); applyBody.planId = 'caller';
  const started = await applying; started.commands[0][1] = 'caller-again';
  const job = await f.finish(started.id);
  assert.equal(job.status, 'complete'); assert.deepEqual(job.evidence.names, ['reviewed']);
  assert.deepEqual(f.calls.find(call => call.name === 'execute').args[1].commands, [['fixture', 'reviewed']]);
  job.evidence.names.push('caller');
  const jobs = await f.operations.getJobs(f.env.id); jobs.jobs[0].commands[0][1] = 'caller';
  assert.deepEqual(f.service.jobs()[0].evidence.names, ['reviewed']);
  assert.deepEqual(f.service.jobs()[0].commands, [['fixture', 'reviewed']]);
  await assert.rejects(f.call('apply', { planId }), status(409));
  const secondPlan = (await f.call('review', { kind: 'nodes-update', names: ['from-http'] })).data;
  const result = await f.call('apply', { planId: secondPlan.id }); assert.equal(result.status, 202);
  assert.equal((await f.finish(result.data.id)).status, 'complete');
});

test('review expiry, changed registration and runtime guards are identical for direct apply', async t => {
  const f = await fixture(t);
  const expired = await f.operations.reviewAction(f.env.id, { kind: 'core-update', names: [] });
  const now = Date.now;
  try { Date.now = () => expired.expiresAt + 1; await assert.rejects(f.operations.applyAction(f.env.id, { planId: expired.id }), /expired/); }
  finally { Date.now = now; }
  const plan = await f.operations.reviewAction(f.env.id, { kind: 'core-update', names: [] });
  f.env.python = 'changed'; await assert.rejects(f.operations.applyAction(f.env.id, { planId: plan.id }), /environment changed/); f.env.python = process.execPath;
  f.activity.value = { runtime: { state: 'running', owned: true, pid: 123 } };
  assert.equal((await f.operations.getJobs(f.env.id)).operation.canApply, false);
  await f.operations.checkUpdates(f.env.id);
  await assert.rejects(f.operations.applyAction(f.env.id, { planId: plan.id }), error => error.code === 'runtime_running');
  await assert.rejects(f.operations.reviewAction(f.env.id, { kind: 'node-disable', name: 'Fixture' }), error => error.code === 'runtime_running');
  await assert.rejects(f.operations.stopOwnedRuntime(f.env.id), /does not own/);
  f.activity.value = { consoleBusy: true };
  await assert.rejects(f.operations.checkUpdates(f.env.id), error => error.code === 'console_busy');
  f.activity.value = { maintenanceBusy: true };
  await assert.rejects(f.operations.reviewAction(f.env.id, { kind: 'core-update', names: [] }), error => error.code === 'management_busy');
});

test('direct and HTTP reviews share inspection locks and closing drains admitted work', async t => {
  const f = await fixture(t), gate = f.pause('review');
  const reviewing = f.operations.reviewAction(f.env.id, { kind: 'core-update', names: [] });
  await gate.entered;
  await assert.rejects(f.call('update-check', {}), error => error.code === 'management_busy');
  await assert.rejects(f.operations.reviewAction(f.env.id, { kind: 'nodes-update', names: [] }), error => error.code === 'management_busy');
  let closed = false; const closing = f.service.close(); closing.then(() => { closed = true; });
  assert.equal(closing, f.service.close());
  await assert.rejects(f.operations.getInventory(f.env.id), status(503));
  assert.equal(closed, false);
  gate.release(); assert.equal((await reviewing).kind, 'core-update');
  await closing; assert.equal(closed, true); assert.equal(f.service.hasActiveAction(f.env.id), false);
});

test('canceling a direct action is scoped to its environment and HTTP observes the same job', async t => {
  const f = await fixture(t), gate = f.pause('execute');
  const plan = await f.operations.reviewAction(f.env.id, { kind: 'nodes-update', names: ['fixture'] });
  const started = await f.operations.applyAction(f.env.id, { planId: plan.id }); await gate.entered;
  await assert.rejects(f.operations.cancelJob(f.second.id, { jobId: started.id }), status(409));
  await assert.rejects(f.operations.checkUpdates(f.env.id), error => error.code === 'management_busy');
  assert.deepEqual(await f.operations.cancelJob(f.env.id, { jobId: started.id }), { requested: true });
  assert.equal((await f.call('jobs')).data.jobs.find(job => job.id === started.id).cancelRequested, true);
  gate.release(); await f.finish(started.id);
});

test('failed queued persistence removes the unstarted job, releases its lock and retains the reviewed plan for retry', async t => {
  const f = await fixture(t), plan = await f.operations.reviewAction(f.env.id, { kind: 'core-update', names: ['fixture'] });
  await f.failWrites();
  await assert.rejects(f.operations.applyAction(f.env.id, { planId: plan.id }), diskFailure);
  assert.deepEqual(f.service.jobs(), []); assert.equal(f.service.hasActiveAction(f.env.id), false);
  assert.equal(f.calls.some(call => call.name === 'execute'), false); assert.equal(f.events.length, 0);
  await f.repairWrites();
  const started = await f.operations.applyAction(f.env.id, { planId: plan.id }); assert.equal((await f.finish(started.id)).status, 'complete');
  await f.service.close();
  const saved = JSON.parse(await readFile(join(f.dir, 'management.json'), 'utf8'));
  assert.equal(saved.jobs.length, 1); assert.equal(saved.jobs[0].status, 'complete');
});

test('failed diagnostic admission does not retain a phantom running job or spawn its command', async t => {
  const f = await fixture(t); await f.failWrites();
  await assert.rejects(f.operations.runDiagnostic(f.env.id, { helper: 'python' }), diskFailure);
  assert.deepEqual(f.service.jobs(), []); assert.equal(f.service.hasActiveAction(f.env.id), false);
  await f.repairWrites();
  const result = await f.call('diagnostic', { helper: 'python' }); assert.equal(result.status, 202);
  const job = await f.finish(result.data.id); assert.equal(job.status, 'complete'); assert.match(job.output, /v\d+/);
});

test('failed console admission restores the ready session and later commands remain usable', async t => {
  const f = await fixture(t);
  const session = await f.operations.consoleAction(f.env.id, { action: 'create', title: 'Kept session' });
  await f.failWrites();
  await assert.rejects(f.operations.consoleAction(f.env.id, { action: 'run', sessionId: session.id, command: 'python --version' }), diskFailure);
  await assert.rejects(f.operations.consoleAction(f.env.id, { action: 'create', title: 'Failed session' }), diskFailure);
  const snapshot = await f.operations.getConsole(f.env.id);
  assert.equal(snapshot.sessions.length, 1); assert.equal(snapshot.sessions[0].status, 'ready');
  assert.equal(snapshot.sessions[0].activeJobId, undefined); assert.deepEqual(snapshot.sessions[0].jobIds, []);
  assert.deepEqual(f.service.jobs(), []); assert.equal(f.service.hasActiveAction(f.env.id), false);
  await f.repairWrites();
  const running = await f.operations.consoleAction(f.env.id, { action: 'run', sessionId: session.id, command: 'python --version' });
  assert.equal((await f.finish(running.activeJobId)).status, 'complete');
  assert.equal(running.status, 'running', 'return value is an immutable-in-time snapshot, not the live session');
  assert.equal((await f.operations.getConsole(f.env.id)).sessions[0].status, 'ready');
});

test('compact management reads omit only completed output and preserve active output and saved history', async t => {
  const f = await fixture(t);
  const firstPlan = await f.operations.reviewAction(f.env.id, { kind: 'core-update', names: ['first'] });
  const first = await f.operations.applyAction(f.env.id, { planId: firstPlan.id }); await f.finish(first.id);
  const gate = f.pause('execute');
  const secondPlan = await f.operations.reviewAction(f.env.id, { kind: 'nodes-update', names: ['second'] });
  const second = await f.operations.applyAction(f.env.id, { planId: secondPlan.id }); await gate.entered;
  for (const [route, method] of [['management', 'getInventory'], ['jobs', 'getJobs']]) {
    const full = await f.operations[method](f.env.id);
    assert.ok(full.jobs.every(job => job.output === 'Fixture execution output\n'));
    const compact = await f.operations[method](f.env.id, { includeCompletedOutput: false });
    assert.equal(Object.hasOwn(compact.jobs.find(job => job.id === first.id), 'output'), false);
    assert.equal(compact.jobs.find(job => job.id === second.id).output, 'Fixture execution output\n');
    const response = await f.service.handle({ method: 'GET', path: `/api/comfy/environments/${f.env.id}/${route}`,
      query: new URLSearchParams({ includeCompletedOutput: '0' }) });
    assert.deepEqual(response.data, compact);
    const defaultResponse = await f.service.handle({ method: 'GET', path: `/api/comfy/environments/${f.env.id}/${route}`,
      query: { includeCompletedOutput: '1' } });
    assert.deepEqual(defaultResponse.data, full);
    await assert.rejects(f.operations[method](f.env.id, { includeCompletedOutput: '0' }), status(400));
  }
  gate.release(); await f.finish(second.id); await f.service.close();
  const saved = JSON.parse(await readFile(join(f.dir, 'management.json'), 'utf8'));
  assert.ok(saved.jobs.every(job => job.output === 'Fixture execution output\n'));
  assert.ok(f.service.jobs().every(job => job.output === 'Fixture execution output\n'));
});

for (const [kind, cancelAction] of [['diagnostic', 'cancel-job'], ['console', 'cancel-job'], ['console', 'end']]) {
  test(`${kind} cancellation during admission save (${cancelAction}) finishes without starting a command or leaving a lock`, async t => {
    let canceling, admitted;
    const f = await fixture(t, { onActivity(event) {
      if (admitted || event.kind !== 'comfy-job' || event.data.kind !== kind || event.data.status !== 'running') return;
      // A committed event is published before the admission save waiter resolves.
      // Request cancellation here, before the command can be constructed/spawned.
      admitted = event.data;
      canceling = cancelAction === 'end'
        ? f.operations.consoleAction(f.env.id, { action: 'end', sessionId: admitted.sessionId })
        : f.operations.cancelJob(f.env.id, { jobId: admitted.id });
      void canceling.catch(() => {});
    } });
    const session = kind === 'console' ? await f.operations.consoleAction(f.env.id, { action: 'create' }) : null;
    if (kind === 'diagnostic') await f.operations.runDiagnostic(f.env.id, { helper: 'python' });
    else await f.operations.consoleAction(f.env.id, { action: 'run', sessionId: session.id, command: 'python --version' });
    assert.ok(canceling); await canceling;
    const job = await f.finish(admitted.id);
    assert.equal(job.status, 'canceled'); assert.match(job.error, /canceled/); assert.ok(job.finishedAt);
    assert.equal(job.pid, undefined); assert.equal(job.output, '', 'the command must be rejected before any spawn/log append');
    assert.equal(f.service.hasActiveAction(f.env.id), false);
    assert.equal((await f.operations.getJobs(f.env.id)).operation.canApply, true);
    if (session) {
      const restored = (await f.operations.getConsole(f.env.id)).sessions.find(value => value.id === session.id);
      assert.equal(restored.status, cancelAction === 'end' ? 'ended' : 'ready');
      assert.equal(restored.activeJobId, undefined); assert.deepEqual(restored.jobIds, [job.id]);
    }
    await f.service.close();
    const saved = JSON.parse(await readFile(join(f.dir, 'management.json'), 'utf8'));
    assert.equal(saved.jobs.find(value => value.id === job.id).status, 'canceled');
  });
}
