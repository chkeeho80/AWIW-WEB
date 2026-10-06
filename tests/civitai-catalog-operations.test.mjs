import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as pause } from 'node:timers/promises';
import { createCivitaiService } from '../backend/civitai.mjs';

const sha = 'A'.repeat(64);
const raw = { id: 11, modelId: 10, name: 'Version', files: [{ id: 12, name: 'fixture.safetensors',
  metadata: { format: 'SafeTensor' }, hashes: { SHA256: sha } }], images: [] };
const model = { id: 10, name: 'Fixture model', type: 'LoRA', modelVersions: [raw] };
function gate() {
  let release, entered;
  return { wait: new Promise(resolve => { release = resolve; }), release: () => release(),
    started: new Promise(resolve => { entered = resolve; }), enter: () => entered() };
}
async function fixture(t, { onActivity = () => {} } = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'awiw-catalog-ops-'));
  const state = { fetches: 0, block: null, error: 0, lastUrl: '' };
  const library = { listSources: () => [], listResourceModels: () => [], getModel: () => null };
  const fetchImpl = async (url, options) => {
    state.fetches++; state.lastUrl = url;
    if (state.block) { state.block.enter(); await state.block.wait; }
    if (state.error) return new Response('{}', { status: state.error });
    if (url.includes('/model-versions/11')) return Response.json(raw);
    if (url.endsWith('/models/10')) return Response.json(model);
    if (url.includes('/models?')) return Response.json({ items: [model], metadata: {} });
    return new Response('{}', { status: 404 });
  };
  const service = await createCivitaiService({ dataDir, library, fetchImpl, onActivity });
  const db = new DatabaseSync(path.join(dataDir, 'civitai.sqlite3'));
  t.after(async () => {
    state.block?.release(); await service.close(); db.close();
    assert.equal(path.dirname(dataDir), tmpdir());
    assert.ok(path.basename(dataDir).startsWith('awiw-catalog-ops-'));
    await rm(dataDir, { recursive: true, force: true });
  });
  const http = (method, suffix, body, query) => service.handle({ method, path: '/api/civitai' + suffix,
    body, query: new URLSearchParams(query) });
  return { dataDir, state, service, db, http };
}
async function finished(service, jobId) {
  for (let i = 0; i < 200; i++) {
    const job = await service.operations.getJob({ jobId });
    if (!['queued', 'running'].includes(job.status)) return job;
    await pause(5);
  }
  assert.fail('Fixture task did not finish.');
}

test('catalog actions are shared by HTTP and direct callers, preserving exact identity and cached detail', async t => {
  const f = await fixture(t), ops = f.service.operations;
  assert.ok(Object.isFrozen(ops));
  await assert.rejects(ops.search({ q: 'fixture' }), { statusCode: 428 });
  assert.equal(f.state.fetches, 0);
  await f.http('POST', '/content-ratings', { levels: ['PG'] });
  const result = await ops.search({ q: 'fixture', nsfw: true });
  assert.match(f.state.lastUrl, /nsfw=false/);
  assert.equal(result.items[0].versions[0].files[0].id, 12);
  const direct = await ops.getVersion({ versionId: 11, cached: true, scope: 'civitai' });
  const http = await f.http('HEAD', '/versions/11', {}, { cached: '1', scope: 'civitai' });
  assert.deepEqual(http.data, direct);
  direct.files[0].name = 'caller mutation';
  assert.equal((await ops.getVersion({ versionId: 11, cached: true })).files[0].name, 'fixture.safetensors');
  assert.equal((await ops.resolve({ identity: 'version:11' })).versions[0].id, 11);
});

test('common catalog actions reject malformed inputs before reaching provider or database', async t => {
  const f = await fixture(t);
  for (const value of [null, [], 'version:11', { uncloneable: () => {} }]) {
    await assert.rejects(f.service.operations.resolve(value), { statusCode: 400 });
  }
  for (const versionId of [0, -1, 'bad', Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(f.service.operations.getVersion({ versionId }), { statusCode: 400 });
  }
  for (const jobId of ['', 1, 'x'.repeat(201)]) await assert.rejects(f.service.operations.getJob({ jobId }), { statusCode: 400 });
  await assert.rejects(f.service.operations.getJob({ jobId: 'absent' }), { statusCode: 404 });
  assert.equal(f.state.fetches, 0);
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/elsewhere' }), null);
  await assert.rejects(f.http('POST', '/search'), { statusCode: 405 });
});

for (const route of ['direct', 'HTTP']) {
  test(`${route} version fetch is cancelled and drained before idempotent close releases SQLite`, async t => {
    const f = await fixture(t); f.state.block = gate();
    const call = route === 'direct' ? f.service.operations.getVersion({ versionId: 11 }) : f.http('GET', '/versions/11');
    const rejected = assert.rejects(call, { statusCode: 499 });
    await f.state.block.started;
    let stopped = false;
    const closing = f.service.close(); assert.equal(f.service.close(), closing);
    void closing.then(() => { stopped = true; });
    await pause(5); assert.equal(stopped, false, 'Shutdown must retain SQLite while admitted work settles.');
    await assert.rejects(f.service.operations.getVersion({ versionId: 11 }), { statusCode: 503 });
    await assert.rejects(f.http('GET', '/settings'), { statusCode: 503 });
    f.state.block.release(); await rejected; await closing; await f.service.close();
    assert.equal(f.db.prepare('SELECT count(*) AS n FROM versions').get().n, 0, 'Cancelled response must not be cached.');
  });
}

test('HTTP query and direct action input are captured before callers change them', async t => {
  const f = await fixture(t);
  await f.http('POST', '/content-ratings', { levels: ['PG'] });
  const query = new URLSearchParams({ q: 'original' });
  const call = f.service.handle({ method: 'GET', path: '/api/civitai/search', query });
  query.set('q', 'mutated'); await call;
  assert.match(f.state.lastUrl, /query=original/);
  const input = { identity: 'version:11' };
  const lookup = f.service.operations.resolve(input); input.identity = 'version:99';
  assert.equal((await lookup).versions[0].id, 11);
});

test('an already cancelled caller cannot start a provider lookup or detached download', async t => {
  const f = await fixture(t), controller = new AbortController(); controller.abort(new Error('private caller reason'));
  for (const [name, input] of [['getVersion', { versionId: 11 }], ['startDownload', { versionId: 11, fileId: 12 }]]) {
    await assert.rejects(f.service.operations[name](input, { signal: controller.signal }), error => error.statusCode === 499 && !error.message.includes('private'));
  }
  assert.equal(f.state.fetches, 0); assert.equal(f.service.jobs().length, 0);
});

test('download receipts and activity events cannot change the accepted request or claim a false commit', async t => {
  const events = [];
  const f = await fixture(t, { onActivity: event => {
    events.push(event); event.data.committed = true; event.data.payload.versionId = 99;
  } });
  f.state.error = 404; f.state.block = gate();
  const input = { versionId: 11, fileId: 12 };
  const call = f.service.operations.startDownload(input); input.versionId = 99;
  const receipt = await call;
  receipt.committed = true; receipt.payload.versionId = 99; receipt.results.push('mutated');
  f.state.block.release();
  const job = await finished(f.service, receipt.id);
  assert.equal(job.status, 'failed'); assert.notEqual(job.committed, true);
  assert.equal(job.payload.versionId, 11); assert.deepEqual(job.results, []);
  assert.ok(events.length > 1); assert.match(f.state.lastUrl, /model-versions\/11$/);
  job.payload.fileId = 99;
  assert.equal((await f.service.operations.listJobs()).items[0].payload.fileId, 12);
});

for (const stage of ['running', 'failed']) {
  test(`a ${stage} job persistence failure releases its running lock and permits an explicit retry`, async t => {
    let fixtureDb;
    const f = await fixture(t, { onActivity: event => {
      if (event.data.status === 'queued' && fixtureDb) {
        fixtureDb.exec(`CREATE TRIGGER IF NOT EXISTS fixture_write_failure BEFORE UPDATE ON jobs
          WHEN json_extract(NEW.data, '$.status')='${stage}' BEGIN SELECT RAISE(FAIL, 'fixture job write failed'); END;`);
      }
    } });
    fixtureDb = f.db; f.state.error = 404;
    const receipt = await f.service.operations.startDownload({ versionId: 11, fileId: 12 });
    await pause(25);
    f.db.exec('DROP TRIGGER fixture_write_failure'); fixtureDb = null;
    const retried = await f.service.operations.retryJob({ jobId: receipt.id });
    assert.notEqual(retried.id, receipt.id);
    assert.equal((await finished(f.service, retried.id)).status, 'failed');
  });
}

test('plan HTTP and direct actions share exact file membership and reviewed destination rules', async t => {
  const f = await fixture(t);
  const plan = await f.service.operations.planDownload({ versionId: 11, fileId: 12 });
  assert.deepEqual((await f.http('POST', '/download/plan', { versionId: 11, fileId: 12 })).data, plan);
  assert.equal(f.service.jobs().length, 0);
  await assert.rejects(f.service.operations.planDownload({ versionId: 11, fileId: 99 }), { statusCode: 404 });
  assert.equal((await f.service.operations.listJobs()).items.length, 0);
});

test('cancel and retry use persisted task identity and shutdown settles accepted jobs', async t => {
  const f = await fixture(t); f.state.block = gate(); f.state.error = 404;
  const receipt = await f.service.operations.startDownload({ versionId: 11, fileId: 12 });
  await f.state.block.started;
  await assert.rejects(f.service.operations.retryJob({ jobId: receipt.id }), { statusCode: 409 });
  assert.equal((await f.http('POST', `/jobs/${receipt.id}/cancel`)).data.id, receipt.id);
  f.state.block.release(); assert.equal((await finished(f.service, receipt.id)).status, 'cancelled');
  f.state.block = null;
  const retried = await f.http('POST', `/jobs/${receipt.id}/retry`);
  assert.equal(retried.status, 202); assert.equal((await finished(f.service, retried.data.id)).status, 'failed');
  await f.service.close();
  assert.equal(f.db.prepare("SELECT count(*) AS n FROM jobs WHERE json_extract(data,'$.status') IN ('queued','running')").get().n, 0);
});
