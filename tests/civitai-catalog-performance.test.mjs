import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createCivitaiService } from '../backend/civitai.mjs';

const sha = 'A'.repeat(64);
const bytes = Buffer.from('small catalog transfer fixture');
const downloadedSha = createHash('sha256').update(bytes).digest('hex').toUpperCase();
const rawVersion = (id, modelId, digest = sha) => ({
  id, modelId, name: `Version ${id}`, trainedWords: ['original'], images: [],
  files: [{ id: id + 10000, name: `model-${id}.safetensors`, sizeKB: bytes.length / 1024,
    metadata: { format: 'SafeTensor' }, hashes: { SHA256: digest } }],
});
const remoteModel = (id, versions) => ({ id, name: `Model ${id}`, type: 'LoRA', modelVersions: versions });

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'awiw-catalog-perf-'));
  const destination = path.join(root, 'models');
  await mkdir(destination);
  const state = { reads: 0, fetches: 0, scans: 0, remote: [], locals: [] };
  const terminalJobs = new Map(), terminalWaiters = new Map();
  const onActivity = event => {
    const job = event.kind === 'civitai' && event.data;
    if (!job || !['complete', 'failed', 'cancelled', 'interrupted'].includes(job.status)) return;
    const snapshot = structuredClone(job);
    terminalJobs.set(job.id, snapshot);
    for (const resolve of terminalWaiters.get(job.id) || []) resolve(snapshot);
    terminalWaiters.delete(job.id);
  };
  const source = { id: 'source-fixture', path: destination };
  const library = {
    listResourceModels() { state.reads++; return structuredClone(state.locals); },
    listModels() { assert.fail('Catalog ownership must use compact identity evidence.'); },
    listSources: () => [source],
    scanSource: async () => { state.scans++; },
  };
  const fetchImpl = async raw => {
    state.fetches++;
    const url = new URL(raw);
    if (url.pathname === '/api/v1/models') return Response.json({ items: state.remote, metadata: {} });
    const modelId = url.pathname.match(/^\/api\/v1\/models\/(\d+)$/)?.[1];
    if (modelId) return Response.json(state.remote.find(model => model.id === Number(modelId)) || {});
    const versionId = url.pathname.match(/^\/api\/v1\/model-versions\/(\d+)$/)?.[1];
    if (versionId) return Response.json(state.remote.flatMap(model => model.modelVersions).find(version => version.id === Number(versionId)) || {});
    if (url.pathname.startsWith('/api/download/models/')) return new Response(bytes, { headers: { 'content-length': String(bytes.length) } });
    assert.fail(`Unexpected fixture request: ${url.pathname}`);
  };
  const service = await createCivitaiService({ dataDir: path.join(root, 'data'), library, fetchImpl, onActivity });
  const call = (method, endpoint, body = {}, query = {}) => service.handle({
    method, path: '/api/civitai' + endpoint, body, query: new URLSearchParams(query),
  });
  await call('POST', '/content-ratings', { levels: ['PG'] });
  t.after(async () => {
    await service.close();
    assert.equal(path.dirname(root), tmpdir());
    assert.ok(path.basename(root).startsWith('awiw-catalog-perf-'));
    await rm(root, { recursive: true, force: true });
  });
  const waitForJob = id => terminalJobs.has(id) ? Promise.resolve(terminalJobs.get(id)) : new Promise(resolve => {
    const waiters = terminalWaiters.get(id) || []; waiters.push(resolve); terminalWaiters.set(id, waiters);
  });
  return { root, destination, service, state, call, waitForJob };
}

function local(id, fields = {}) {
  return { id, path: `/models/${id}.safetensors`, availability: 'available',
    hashStatus: 'ready', hashes: [{ algorithm: 'SHA256', digest: sha, status: 'ready' }], ...fields };
}

test('a search batch reads local inventory once for all model versions and retains duplicate copies', async t => {
  const f = await fixture(t);
  f.state.locals = [local('first'), local('second'),
    ...Array.from({ length: 580 }, (_, i) => local(`other-${i}`, { hashes: [{ algorithm: 'SHA256', digest: i.toString(16).padStart(64, '0') }] }))];
  f.state.remote = Array.from({ length: 20 }, (_, i) => remoteModel(i + 1,
    Array.from({ length: 3 }, (_, j) => rawVersion(i * 3 + j + 1, i + 1))));
  const result = (await f.call('GET', '/search', {}, { q: 'fixture' })).data;
  assert.equal(result.items.length, 20);
  assert.equal(f.state.reads, 1, 'A 60-version search must not read the full local inventory 60 times.');
  for (const version of result.items.flatMap(model => model.versions)) {
    assert.deepEqual(version.files[0].ownedIds, ['first', 'second']);
    assert.deepEqual(version.files[0].ownedCopies, f.state.locals.slice(0, 2).map(({ id, path }) => ({ id, path })));
  }
  result.items[0].versions[0].files[0].ownedCopies[0].path = '/caller';
  assert.equal(result.items[1].versions[0].files[0].ownedCopies[0].path, '/models/first.safetensors');
  assert.equal(f.state.locals[0].path, '/models/first.safetensors');
});

test('model resolution shares one current ownership snapshot across versions and does not cache local state across requests', async t => {
  const f = await fixture(t);
  f.state.locals = [local('first'), local('second', { hashStatus: 'pending' })];
  f.state.remote = [remoteModel(10, [rawVersion(11, 10), rawVersion(12, 10), rawVersion(13, 10)])];
  const first = (await f.call('POST', '/resolve', { identity: 'model:10' })).data;
  assert.equal(f.state.reads, 1);
  assert.deepEqual(first.versions.map(version => version.files[0].ownedIds), [['first'], ['first'], ['first']]);
  f.state.locals[0].availability = 'missing';
  f.state.locals[1].hashStatus = 'ready';
  f.state.locals[1].path = '/moved/second.safetensors';
  const second = (await f.call('POST', '/resolve', { identity: 'model:10' })).data;
  assert.equal(f.state.reads, 2);
  for (const version of second.versions) assert.deepEqual(version.files[0].ownedCopies, [{ id: 'second', path: '/moved/second.safetensors' }]);
});

test('empty catalog results skip local inventory and cached detail refreshes ownership without network access', async t => {
  const f = await fixture(t);
  assert.deepEqual((await f.call('GET', '/search', {}, { q: 'empty' })).data.items, []);
  assert.equal(f.state.reads, 0);
  f.state.locals = [local('first')];
  f.state.remote = [remoteModel(10, [rawVersion(11, 10)])];
  const remote = (await f.call('GET', '/versions/11')).data;
  assert.deepEqual(remote.files[0].ownedIds, ['first']);
  assert.equal(f.state.reads, 1);
  const fetched = f.state.fetches;
  f.state.locals[0].hashStatus = 'pending';
  const cached = (await f.call('GET', '/versions/11', {}, { cached: '1' })).data;
  assert.deepEqual(cached.files[0].ownedIds, []);
  assert.equal(f.state.reads, 2);
  assert.equal(f.state.fetches, fetched);
  cached.triggerWords.push('caller');
  f.state.locals[0].hashStatus = 'ready';
  const next = (await f.call('GET', '/versions/11', {}, { cached: '1' })).data;
  assert.deepEqual(next.files[0].ownedIds, ['first']);
  assert.deepEqual(next.triggerWords, ['original']);
  assert.equal(f.state.reads, 3);
});

test('download planning and transfer cache provider versions without unused local ownership scans', { timeout: 30000 }, async t => {
  const f = await fixture(t);
  f.state.locals = [local('unrelated')];
  f.state.remote = [remoteModel(10, [rawVersion(11, 10, downloadedSha)])];
  const request = { versionId: 11, fileId: 10011, sourceId: 'source-fixture' };
  const plan = (await f.call('POST', '/download/plan', request)).data;
  assert.equal(f.state.reads, 0);
  const started = (await f.call('POST', '/download', { ...request, expectedDestination: plan.path })).data;
  // Completion follows verified publication, indexing and final cleanup. A
  // fixed number of timer polls measures host I/O speed instead of that owner.
  const terminal = await f.waitForJob(started.id);
  const job = f.service.jobs().find(value => value.id === started.id);
  assert.deepEqual(job, terminal, 'The terminal activity observes the exact persisted download job.');
  assert.equal(job?.status, 'complete', job?.error || 'The download must complete successfully.');
  assert.equal(job.result.sha256, downloadedSha);
  assert.deepEqual(await readFile(plan.path), bytes);
  assert.equal(f.state.scans, 1);
  assert.equal(f.state.reads, 0, 'The transfer never consumes ownedIds or ownedCopies.');
  const detail = (await f.call('GET', '/versions/11', {}, { cached: '1' })).data;
  assert.deepEqual(detail.files[0].ownedIds, []);
  assert.equal(f.state.reads, 1, 'Ownership is refreshed only when a browsing caller needs it.');
});

test('a failed transfer terminates the exact download wait without publishing or scanning an invalid file', { timeout: 30000 }, async t => {
  const f = await fixture(t);
  f.state.remote = [remoteModel(10, [rawVersion(11, 10, sha)])];
  const request = { versionId: 11, fileId: 10011, sourceId: 'source-fixture' };
  const plan = (await f.call('POST', '/download/plan', request)).data;
  const started = (await f.call('POST', '/download', { ...request, expectedDestination: plan.path })).data;
  const terminal = await f.waitForJob(started.id);
  assert.equal(terminal.id, started.id); assert.equal(terminal.status, 'failed');
  assert.match(terminal.error, /SHA256/);
  assert.deepEqual(f.service.jobs().find(value => value.id === started.id), terminal);
  await assert.rejects(readFile(plan.path), error => error.code === 'ENOENT');
  assert.equal(f.state.scans, 0); assert.equal(f.state.reads, 0);
});
