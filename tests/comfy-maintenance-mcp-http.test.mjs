import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, rm, stat, rename, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createComfyManagement } from '../backend/comfy-management.mjs';
import { createComfyMaintenanceOperations } from '../backend/comfy-maintenance-operations.mjs';

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const rejected = code => error => error.statusCode === code;
const tick = () => new Promise(resolve => setImmediate(resolve));
async function fixture(t, { extended = false, saved = [] } = {}) {
  const temp = await mkdtemp(join(tmpdir(), 'awiw-maintenance-http-')), root = join(temp, 'ComfyUI'), dir = join(temp, 'state');
  await mkdir(dir); await mkdir(join(root, 'custom_nodes', 'fixture-node'), { recursive: true });
  await writeFile(join(root, 'main.py'), '# Isolated test fixture: never start ComfyUI.');
  await writeFile(join(root, 'custom_nodes', 'fixture-node', '__init__.py'), '# Isolated node.');
  await writeFile(join(dir, 'management.json'), JSON.stringify({ jobs: saved }));
  const env = { id: 'fixture', root, python: process.execPath, url: 'http://127.0.0.1:1/' }, other = { ...env, id: 'other' };
  const state = { service: null, runtime: 'stopped', calls: [], execute: 0, warnings: [], expire: false, gates: [], executed: deferred() };
  const initialize = async () => {
    state.service = await createComfyManagement({ dir,
      getEnv(id) { if (id === env.id) return env; if (id === other.id) return other; throw Object.assign(new Error('private unavailable path'), { statusCode: 404 }); },
      log() {}, saveEnvironments: async () => {}, getEnvironmentActivity: () => ({ runtime: { state: state.runtime, owned: false } }),
      ...(extended ? { createOperations: () => ({
        async inventory() { state.calls.push('inventory'); return { root, core: { version: '1.0.0' }, nodes: [{ id: 'fixture-node', name: 'fixture-node', version: '1.0.0', head: 'a'.repeat(40) }] }; },
        async check() { state.calls.push('check'); if (state.checkGate) { state.checked.resolve(); await state.checkGate.promise; } return { checkedAt: '2026-10-02T00:00:00.000Z', rows: state.rows || [{ id: 'core', state: 'failed' }, { id: 'fixture-node', state: 'available' }] }; },
        async review(_env, body, plan) { state.calls.push('review'); plan.targets = (body.kind === 'core-update' ? ['core'] : body.names || [body.nodeId]).map(id => ({ id, name: id,
          installedVersion: '1.0.0', latestVersion: '2.0.0', head: 'a'.repeat(40), commit: 'b'.repeat(40), runInstallScript: false }));
          plan.description = 'Isolated fixture update'; plan.warnings.push(...state.warnings); if (state.expire) plan.expiresAt = Date.now() - 1; },
        async execute(_env, _plan, job) { state.execute++; state.executed.resolve(); if (state.executeGate) await state.executeGate.promise;
          if (job.cancelRequested) throw new Error('The fixture operation was canceled.'); },
      }) } : {}) });
    return state.service;
  };
  await initialize();
  const server = http.createServer(async (request, response) => {
    const controller = new AbortController(); response.once('close', () => { if (!response.writableEnded) controller.abort(); });
    try {
      let text = ''; for await (const chunk of request) text += chunk;
      const url = new URL(request.url, 'http://127.0.0.1');
      const result = await state.service.handle({ method: request.method, path: url.pathname, query: url.searchParams,
        body: text ? JSON.parse(text) : {}, signal: controller.signal });
      if (response.destroyed) return;
      response.writeHead(result ? 200 : 404, { 'Content-Type': 'application/json', Connection: 'close' }); response.end(JSON.stringify(result?.data ?? null));
    } catch (error) { if (!response.destroyed) { response.writeHead(error.statusCode || 500, { 'Content-Type': 'application/json', Connection: 'close' }); response.end(JSON.stringify({ error: error.message })); } }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const send = (suffix, body, { method = body === undefined ? 'GET' : 'POST', id = env.id } = {}) => new Promise((resolve, reject) => {
    const bytes = body === undefined ? undefined : JSON.stringify(body), request = http.request({ host: '127.0.0.1', port: server.address().port,
      path: `/api/comfy/environments/${id}/management/mcp${suffix}`, method, headers: { 'Content-Type': 'application/json' } }, response => {
      let text = ''; response.setEncoding('utf8'); response.on('data', chunk => { text += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(text), bytes: Buffer.byteLength(text) }));
    }); request.once('error', reject); request.end(bytes);
  });
  const direct = (suffix, body, options = {}) => state.service.handle({ method: body === undefined ? 'GET' : 'POST',
    path: `/api/comfy/environments/${options.id || env.id}/management/mcp${suffix}`, body: body || {}, signal: options.signal });
  const finish = async id => {
    for (let count = 0; count < 300; count++) {
      const job = state.service.jobs().find(item => item.id === id);
      if (job && !['running', 'queued'].includes(job.status)) return job;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    throw new Error('The isolated maintenance action did not finish.');
  };
  const restart = async () => { await state.service.close(); return initialize(); };
  t.after(async () => {
    state.checkGate?.resolve(); state.executeGate?.resolve();
    const temporary = join(dir, 'management.json.tmp'); if ((await stat(temporary).catch(() => null))?.isDirectory()) await rm(temporary, { recursive: true });
    await state.service.close(); await new Promise(resolve => server.close(resolve)); await rm(temp, { recursive: true, force: true });
  });
  return { temp, root, dir, env, other, state, send, direct, finish, restart };
}
const token = review => ({ planId: review.planId, reviewDigest: review.reviewDigest });
const privateAbsent = value => assert.doesNotMatch(JSON.stringify(value), /"(?:path|root|python|commands|target|requirements|archiveUrl|environmentSnapshot)"/);

test('named lifecycle reviews use exact installed identities and durable shared-owner apply receipts', async t => {
  const f = await fixture(t), review = (await f.send('/review', { kind: 'node-disable', nodeId: 'fixture-node' })).body;
  assert.equal(review.state, 'reviewed'); assert.equal(review.reviewComplete, true); assert.equal(review.targets[0].id, 'fixture-node');
  assert.equal(review.intent.dependencyChanges, false); assert.equal(review.intent.runInstallScript, false);
  assert.match(review.reviewDigest, /^[a-f0-9]{64}$/); privateAbsent(review);
  const apply = await f.send('/apply', token(review)); assert.equal(apply.status, 200); assert.equal(apply.body.replayed, false);
  await f.finish(apply.body.job.id);
  assert.equal((await stat(join(f.root, 'custom_nodes', 'fixture-node.disabled'))).isDirectory(), true);
  const stored = JSON.parse(await readFile(join(f.dir, 'management.json'), 'utf8')).jobs[0];
  assert.equal(stored.planId, review.planId); assert.equal(stored.maintenance.reviewDigest, review.reviewDigest);
  const receipt = (await f.send('/reviews/' + review.planId)).body;
  assert.equal(receipt.state, 'accepted'); assert.equal(receipt.job.status, 'complete'); privateAbsent(receipt);
});

test('enable, recoverable remove and restore share original lifecycle implementation', async t => {
  const f = await fixture(t);
  async function perform(body) { const review = (await f.send('/review', body)).body; const applied = (await f.send('/apply', token(review))).body; return f.finish(applied.job.id); }
  await perform({ kind: 'node-disable', nodeId: 'fixture-node' });
  await perform({ kind: 'node-enable', nodeId: 'fixture-node.disabled' });
  const removed = await perform({ kind: 'node-remove', nodeId: 'fixture-node' });
  assert.equal((await stat(join(f.root, 'custom_nodes', 'fixture-node')).catch(() => null)), null);
  assert.equal((await stat(removed.backup)).isDirectory(), true);
  await perform({ kind: 'node-restore', jobId: removed.id });
  assert.equal(await readFile(join(f.root, 'custom_nodes', 'fixture-node', '__init__.py'), 'utf8'), '# Isolated node.');
});

test('same plan replay and concurrent double apply return one accepted job without a second execution', async t => {
  const f = await fixture(t, { extended: true }); f.state.executeGate = deferred();
  const review = (await f.direct('/review', { kind: 'core-update' })).data;
  const results = await Promise.all([f.direct('/apply', token(review)), f.direct('/apply', token(review))]);
  assert.equal(results[0].data.job.id, results[1].data.job.id); assert.deepEqual(results.map(item => item.data.replayed).sort(), [false, true]);
  await f.state.executed.promise; assert.equal(f.state.execute, 1); assert.equal(f.state.service.jobs().length, 1);
  const receipt = await f.direct('/reviews/' + review.planId); assert.equal(receipt.data.state, 'accepted');
  f.state.executeGate.resolve(); await f.finish(results[0].data.job.id);
  await f.restart(); const replay = (await f.direct('/apply', token(review))).data;
  assert.equal(replay.job.id, results[0].data.job.id); assert.equal(replay.replayed, true); assert.equal(f.state.execute, 1);
});

test('forged digests, legacy reviews, wrong environments and changed registration cannot admit MCP apply', async t => {
  const f = await fixture(t), review = (await f.direct('/review', { kind: 'node-disable', nodeId: 'fixture-node' })).data;
  await assert.rejects(f.direct('/apply', { ...token(review), reviewDigest: '0'.repeat(64) }), rejected(409));
  await assert.rejects(f.direct('/apply', token(review), { id: 'other' }), rejected(409));
  const legacy = await f.state.service.operations.reviewAction(f.env.id, { kind: 'node-disable', name: 'fixture-node' });
  await assert.rejects(f.direct('/apply', { planId: legacy.id, reviewDigest: review.reviewDigest }), rejected(409));
  f.env.python = 'changed-registration'; await assert.rejects(f.direct('/apply', token(review)), rejected(409));
  assert.equal(f.state.service.jobs().length, 0);
});

test('package changes after review require re-review and returned summaries cannot alter the private plan', async t => {
  const f = await fixture(t), review = (await f.direct('/review', { kind: 'node-disable', nodeId: 'fixture-node' })).data;
  review.targets[0].id = 'other-node'; review.intent.dependencyChanges = true;
  await writeFile(join(f.root, 'custom_nodes', 'fixture-node', 'new-source.py'), '# changed');
  await assert.rejects(f.direct('/apply', token(review)), rejected(409));
  const renewed = (await f.direct('/review', { kind: 'node-disable', nodeId: 'fixture-node' })).data;
  assert.notEqual(renewed.reviewDigest, review.reviewDigest); const applied = (await f.direct('/apply', token(renewed))).data;
  await f.finish(applied.job.id); assert.equal((await f.direct('/reviews/' + renewed.planId)).data.targets[0].id, 'fixture-node');
});

test('unaccepted reviews expire and restart discards them without inventing an accepted result', async t => {
  const f = await fixture(t, { extended: true }); f.state.expire = true;
  const expired = (await f.direct('/review', { kind: 'core-update' })).data;
  await assert.rejects(f.direct('/apply', token(expired)), rejected(409)); await assert.rejects(f.direct('/reviews/' + expired.planId), rejected(404));
  f.state.expire = false; const pending = (await f.direct('/review', { kind: 'core-update' })).data;
  await f.restart(); await assert.rejects(f.direct('/reviews/' + pending.planId), rejected(404));
  await assert.rejects(f.direct('/apply', token(pending)), rejected(409)); assert.equal(f.state.execute, 0);
});

test('failed durable admission releases locks, records no accepted receipt and can retry the same review', async t => {
  const f = await fixture(t), review = (await f.direct('/review', { kind: 'node-disable', nodeId: 'fixture-node' })).data;
  await mkdir(join(f.dir, 'management.json.tmp'));
  const results = await Promise.allSettled([f.direct('/apply', token(review)), f.direct('/apply', token(review))]);
  assert.equal(results.every(item => item.status === 'rejected'), true); assert.equal(f.state.service.jobs().length, 0);
  assert.equal((await f.direct('/reviews/' + review.planId)).data.state, 'reviewed');
  await rm(join(f.dir, 'management.json.tmp'), { recursive: true });
  const result = (await f.direct('/apply', token(review))).data; await f.finish(result.job.id);
  assert.equal(f.state.service.jobs().length, 1);
});

test('fresh check returns honest failed-row counts and executes only an explicit check request', async t => {
  const f = await fixture(t, { extended: true });
  const result = await f.send('/update-check', {});
  assert.equal(result.status, 200); assert.equal(result.body.rowCount, 2); assert.equal(result.body.hasErrors, true);
  assert.equal(result.body.stateCounts.failed, 1); assert.equal(result.body.stateCounts.available, 1); assert.equal(result.body.rowsTruncated, false);
  assert.deepEqual(f.state.calls, ['check']); privateAbsent(result.body);
  const large = Array.from({ length: 513 }, (_, index) => ({ id: 'fixture' + index, state: 'current' })); f.state.rows = large;
  assert.equal((await f.send('/update-check', {})).body.rowsTruncated, true);
});

test('strict maintenance fields, full identifiers and methods reject hidden mutation knobs before review or check', async t => {
  const f = await fixture(t, { extended: true });
  const invalid = [{ kind: 'launch' }, { kind: 'git-update' }, { kind: 'diagnostic' }, { kind: 'node-local-install', source: 'C:/private' },
    { kind: 'core-update', runInstallScript: 'true' }, { kind: 'core-update', name: 'fixture-node' },
    { kind: 'nodes-update', nodeIds: [] }, { kind: 'nodes-update', nodeIds: ['fixture-node', 'fixture-node'] },
    { kind: 'nodes-update', nodeIds: Array(33).fill('fixture-node') }, { kind: 'node-disable', nodeId: 'fixture-node\n' },
    { kind: 'node-disable', nodeId: '../fixture-node' }, { kind: 'node-registry-install', packageId: 'fixture\n', version: '1.0.0' },
    { kind: 'node-registry-install', packageId: 'fixture', version: '1.0.0\n' }, { kind: 'node-registry-install', packageId: 'fixture', version: 'latest' }];
  for (const body of invalid) assert.equal((await f.send('/review', body)).status, 400, JSON.stringify(body));
  assert.equal((await f.send('/update-check', { offset: 0 })).status, 400);
  assert.equal((await f.send('/review', { kind: 'core-update' }, { method: 'PUT' })).status, 405);
  assert.equal((await f.send('/review?secret=1', { kind: 'core-update' })).status, 400);
  assert.equal((await f.send('/reviews/not-a-uuid')).status, 400);
  assert.equal((await f.send('/apply', { planId: 'not-a-uuid', reviewDigest: 'a'.repeat(64) })).status, 400);
  assert.equal((await f.send('/review', { kind: 'node-disable', nodeId: 'Fixture-node' })).status, 404);
  assert.equal(f.state.calls.filter(item => item === 'review' || item === 'check').length, 0);
});

test('truncated review warnings are disclosed and cannot silently approve incomplete evidence', async t => {
  const f = await fixture(t, { extended: true }); f.state.warnings = ['Unicode ' + '😀'.repeat(10000), 'token=private-secret https://private.invalid/package C:\\private\\source.py'];
  const review = (await f.send('/review', { kind: 'core-update' })).body;
  assert.equal(review.reviewComplete, false); assert.equal(review.warningsTruncated, true); assert.doesNotMatch(JSON.stringify(review), /private-secret|private\.invalid|C:\\\\private/);
  assert.equal((await f.send('/apply', token(review))).status, 409); assert.equal(f.state.execute, 0);
  assert.ok(Buffer.byteLength(JSON.stringify(review)) < 512000);
});

test('cancel is restricted to bound maintenance jobs and remains cooperative until owned execution settles', async t => {
  const f = await fixture(t, { extended: true }); f.state.executeGate = deferred();
  const review = (await f.direct('/review', { kind: 'core-update' })).data, apply = (await f.direct('/apply', token(review))).data;
  await f.state.executed.promise;
  await assert.rejects(f.direct(`/jobs/${apply.job.id}/cancel`, {}, { id: 'other' }), rejected(404));
  const canceled = (await f.direct(`/jobs/${apply.job.id}/cancel`, {})).data;
  assert.equal(canceled.cancelRequested, true); assert.equal(canceled.job.status, 'running'); assert.equal(canceled.planId, review.planId);
  f.state.executeGate.resolve(); assert.equal((await f.finish(apply.job.id)).status, 'canceled');
  assert.equal((await f.direct(`/jobs/${apply.job.id}/cancel`, {})).data.job.status, 'canceled');
  const unbound = await f.state.service.operations.reviewAction(f.env.id, { kind: 'nodes-update', names: ['fixture-node'] });
  const uiJob = await f.state.service.operations.applyAction(f.env.id, { planId: unbound.id });
  await assert.rejects(f.direct(`/jobs/${uiJob.id}/cancel`, {}), rejected(404));
});

test('abandoning an admitted apply response does not cancel its job or detach owner close', async t => {
  const f = await fixture(t, { extended: true }); f.state.executeGate = deferred();
  const review = (await f.direct('/review', { kind: 'core-update' })).data, controller = new AbortController();
  const wait = f.direct('/apply', token(review), { signal: controller.signal }); controller.abort();
  await assert.rejects(wait, rejected(499)); await f.state.executed.promise;
  const receipt = (await f.direct('/reviews/' + review.planId)).data;
  assert.equal(receipt.state, 'accepted'); assert.equal(receipt.job.cancelRequested, false);
  let closed = false; const closing = f.state.service.close().then(() => { closed = true; }); await tick(); assert.equal(closed, false);
  f.state.executeGate.resolve(); await closing; assert.equal(f.state.service.jobs()[0].status, 'complete');
});

test('accepted receipts use retained100 history while old job reads stay40 and eviction is explicit', async t => {
  const f = await fixture(t), review = (await f.direct('/review', { kind: 'node-disable', nodeId: 'fixture-node' })).data;
  const apply = (await f.direct('/apply', token(review))).data; await f.finish(apply.job.id); await f.state.service.close();
  const stored = JSON.parse(await readFile(join(f.dir, 'management.json'), 'utf8')).jobs[0];
  const dummy = index => ({ id: 'old_' + index, environmentId: 'fixture', kind: 'diagnostic', status: 'complete', canCancel: false,
    startedAt: '2026-10-02T00:00:00.000Z', finishedAt: '2026-10-02T00:00:01.000Z', output: '' });
  await writeFile(join(f.dir, 'management.json'), JSON.stringify({ jobs: [stored, ...Array.from({ length: 99 }, (_, index) => dummy(index))] }));
  await f.restart(); assert.equal((await f.direct('/jobs')).data.jobs.length, 40); assert.equal((await f.direct('/reviews/' + review.planId)).data.job.id, stored.id);
  assert.equal((await f.direct('/apply', token(review))).data.replayed, true);
  await f.state.service.close(); await writeFile(join(f.dir, 'management.json'), JSON.stringify({ jobs: Array.from({ length: 100 }, (_, index) => dummy(index)) }));
  await f.restart(); await assert.rejects(f.direct('/reviews/' + review.planId), rejected(404)); await assert.rejects(f.direct('/apply', token(review)), rejected(409));
});

test('maintenance direct methods reject calls during close and preserve exactly the same HTTP envelopes', async t => {
  const f = await fixture(t, { extended: true });
  const read = await f.state.service.operations.checkMaintenanceUpdates(f.env.id, {});
  assert.deepEqual((await f.send('/update-check', {})).body, read);
  await f.state.service.close();
  for (const [name, body] of [['checkMaintenanceUpdates', {}], ['reviewMaintenanceAction', { kind: 'core-update' }],
    ['getMaintenanceReview', { planId: '00000000-0000-0000-0000-000000000000' }],
    ['applyMaintenanceAction', { planId: '00000000-0000-0000-0000-000000000000', reviewDigest: 'a'.repeat(64) }], ['cancelMaintenanceJob', { jobId: 'fixture' }]])
    await assert.rejects(f.state.service.operations[name](f.env.id, body), rejected(503));
});

test('concurrent reviews in different environments retain at most100 pending reviews', async t => {
  const f = await fixture(t, { extended: true }), reviews = [];
  for (let index = 0; index < 100; index++) reviews.push({ id: 'fixture', value: (await f.direct('/review', { kind: 'core-update' })).data });
  const tail = await Promise.all(['fixture', 'other'].map(async id => ({ id, value: (await f.direct('/review', { kind: 'core-update' }, { id })).data })));
  reviews.push(...tail);
  let retained = 0;
  for (const item of reviews) {
    try { await f.direct('/reviews/' + item.value.planId, undefined, { id: item.id }); retained++; }
    catch (error) { assert.equal(error.statusCode, 404); }
  }
  assert.equal(retained, 100);
  for (const item of tail) assert.equal((await f.direct('/reviews/' + item.value.planId, undefined, { id: item.id })).data.state, 'reviewed');
});

test('restart classifies an accepted interrupted receipt without rerunning its prior operation', async t => {
  const f = await fixture(t, { extended: true }), review = (await f.direct('/review', { kind: 'core-update' })).data;
  const applied = (await f.direct('/apply', token(review))).data; await f.finish(applied.job.id); await f.state.service.close();
  const saved = JSON.parse(await readFile(join(f.dir, 'management.json'), 'utf8')); saved.jobs[0].status = 'running'; delete saved.jobs[0].finishedAt;
  await writeFile(join(f.dir, 'management.json'), JSON.stringify(saved)); await f.restart();
  const receipt = (await f.direct('/reviews/' + review.planId)).data;
  assert.equal(receipt.job.status, 'interrupted'); assert.equal(receipt.job.hasError, true);
  const replayed = (await f.direct('/apply', token(review))).data;
  assert.equal(replayed.job.status, 'interrupted'); assert.equal(replayed.replayed, true); assert.equal(f.state.execute, 1);
  privateAbsent(await f.state.service.operations.getMaintenanceReview(f.env.id, { planId: review.planId }));
});

test('malformed retained receipts fail before cancellation or apply can claim successful acceptance', async t => {
  const f = await fixture(t), review = (await f.direct('/review', { kind: 'node-disable', nodeId: 'fixture-node' })).data;
  const applied = (await f.direct('/apply', token(review))).data; await f.finish(applied.job.id); await f.state.service.close();
  const saved = JSON.parse(await readFile(join(f.dir, 'management.json'), 'utf8')); saved.jobs[0].maintenance.review.intent.registryVersion = { path: 'C:/private/location' };
  await writeFile(join(f.dir, 'management.json'), JSON.stringify(saved)); await f.restart();
  await assert.rejects(f.direct('/reviews/' + review.planId), rejected(502));
  await assert.rejects(f.direct('/apply', token(review)), rejected(502));
  await assert.rejects(f.direct(`/jobs/${applied.job.id}/cancel`, {}), rejected(502));
  assert.equal(f.state.service.jobs()[0].cancelRequested, undefined);
});

test('active noncancelable maintenance cannot claim cancellation, while terminal receipts replay unchanged', async () => {
  const job = { id: 'fixture_job', environmentId: 'fixture', planId: '00000000-0000-0000-0000-000000000000', kind: 'node-disable',
    status: 'running', canCancel: false, startedAt: '2026-10-02T00:00:00.000Z', output: '', maintenance: { reviewDigest: 'a'.repeat(64), review: {
      environmentId: 'fixture', planId: '00000000-0000-0000-0000-000000000000', reviewDigest: 'a'.repeat(64), kind: 'node-disable', state: 'reviewed',
      expiresAt: '2026-10-02T00:10:00.000Z', reviewComplete: true, targets: [{ id: 'fixture-node', installedVersion: null, latestVersion: null, installedRevision: null, latestRevision: null }],
      intent: { sourceChanges: true, dependencyChanges: false, runInstallScript: false, restartRequired: true, sourceRecoveryCount: 0,
        backupBytes: 0, backupFiles: 0, preservedRuntimeCount: 0, registryPackageId: null, registryVersion: null, archiveSha256: null,
        archiveBytes: 0, unpackedBytes: 0, dependencyCount: 0, requirementFileCount: 0, manifestCount: 0 },
      warnings: [], warningsTruncated: false, operation: { runtime: { state: 'stopped', owned: false }, blocker: null, canReview: true, canApply: true },
      job: null, receiptRetainedLimit: 100 } } };
  let canceled = false;
  const owner = createComfyMaintenanceOperations({ plans: new Map(), jobs: [job], cancel: async () => { canceled = true; } });
  await assert.rejects(owner.cancelMaintenanceJob({ id: 'fixture' }, { jobId: job.id }), rejected(409)); assert.equal(canceled, false);
  job.status = 'complete'; const result = await owner.cancelMaintenanceJob({ id: 'fixture' }, { jobId: job.id });
  assert.equal(result.job.status, 'complete'); assert.equal(result.cancelRequested, false); assert.equal(canceled, false);
});

for (const swapped of ['nested-environment', 'python-bin']) {
  test(`generic node dependency admission rejects ${swapped} parent redirection before any package command`, async t => {
    const f = await fixture(t), parent = join(f.root, 'pyvenvs'), venv = join(parent, 'fixture'), bin = join(venv, process.platform === 'win32' ? 'Scripts' : 'bin');
    await mkdir(bin, { recursive: true });
    const executable = join(bin, process.platform === 'win32' ? 'python.exe' : 'python');
    await writeFile(executable, '# This placeholder is never executed.'); await writeFile(join(venv, 'pyvenv.cfg'), 'home = isolated-fixture');
    await writeFile(join(f.root, 'custom_nodes', 'fixture-node', 'requirements.txt'), 'fixture-package==1.0'); f.env.python = executable;
    const review = (await f.direct('/review', { kind: 'node-dependencies', nodeId: 'fixture-node' })).data;
    const redirected = swapped === 'nested-environment' ? parent : bin, held = join(f.temp, 'outside-' + swapped);
    await rename(redirected, held); await symlink(held, redirected, process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(f.direct('/apply', token(review)), rejected(409));
    assert.equal(f.state.service.jobs().length, 0); assert.equal(await readFile(join(held, swapped === 'nested-environment' ? 'fixture/pyvenv.cfg' : process.platform === 'win32' ? 'python.exe' : 'python'), 'utf8'),
      swapped === 'nested-environment' ? 'home = isolated-fixture' : '# This placeholder is never executed.');
  });
}
