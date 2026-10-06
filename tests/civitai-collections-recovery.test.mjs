import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createCivitaiCollections } from '../backend/civitai-collections.mjs';

const turn = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const collection = (id, name = `Collection ${id}`) => ({ id, name, type: 'Image', read: 'Public', user: { username: 'fixture' } });
const image = id => ({ id, type: 'image', url: `https://image.civitai.com/fixture-${id}/image.jpg`, createdAt: '2026-09-24T00:00:00Z', meta: { prompt: `Prompt ${id}` } });
const page = (ids, nextCursor = null) => ({ result: { data: { json: { items: ids.map(image), nextCursor } } } });

async function fixture(t) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'awiw-collections-recovery-'));
  const state = { calls: [], register: null, images: null, search: null };
  const options = { dataDir,
    client: { async request(raw, options) {
      const url = new URL(raw, 'https://civitai.com'); state.calls.push({ url, signal: options.signal });
      const id = url.pathname.match(/^\/api\/v1\/collections\/(\d+)$/)?.[1];
      if (id) return state.register ? state.register(Number(id), options) : collection(Number(id));
      if (url.pathname === '/api/v1/collections') return state.search ? state.search(options) : { items: [], metadata: {} };
      const input = JSON.parse(url.searchParams.get('input')).json;
      return state.images ? state.images(input, options) : page([input.collectionId]);
    } },
    normalizeImage: raw => ({ id: raw.id, prompt: raw.meta?.prompt || '', createdAt: raw.createdAt }),
  };
  let service = await createCivitaiCollections(options);
  const file = path.join(dataDir, 'civitai-collections.json'), obstacle = file + '.tmp';
  const disk = async () => JSON.parse(await readFile(file, 'utf8'));
  const blockWrites = () => mkdir(obstacle);
  const unblockWrites = async () => { assert.equal(path.dirname(obstacle), dataDir); await rm(obstacle, { recursive: true, force: true }); };
  const reopen = async () => { await service.close(); service = await createCivitaiCollections(options); };
  t.after(async () => {
    await service.close();
    assert.equal(path.dirname(dataDir), path.resolve(tmpdir()));
    assert.ok(path.basename(dataDir).startsWith('awiw-collections-recovery-'));
    await rm(dataDir, { recursive: true, force: true });
  });
  return { state, file, disk, blockWrites, unblockWrites, reopen, get service() { return service; }, get ops() { return service.operations; } };
}

test('failed registration stays unpublished and the mutation queue accepts a later successful registration', async t => {
  const f = await fixture(t); await f.blockWrites();
  await assert.rejects(f.ops.register({ identity: 1 }), error => Boolean(error.code));
  assert.deepEqual(await f.ops.list(), { items: [] });
  await assert.rejects(readFile(f.file), { code: 'ENOENT' });
  await f.unblockWrites();
  const saved = await f.ops.register({ identity: 2 });
  saved.name = 'caller mutation';
  assert.deepEqual((await f.ops.list()).items.map(item => [item.id, item.name]), [[2, 'Collection 2']]);
  assert.deepEqual((await f.disk()).items.map(item => item.id), [2]);
  await f.reopen(); assert.deepEqual((await f.ops.list()).items.map(item => item.id), [2]);
});

test('failed refresh and cache storage keep their last published values', async t => {
  const f = await fixture(t);
  await f.ops.register({ identity: 1 });
  await f.ops.query({ collectionId: 1 });
  const before = await f.disk();
  f.state.register = id => collection(id, 'Changed remotely');
  f.state.images = () => page([99]);
  await f.blockWrites();
  await assert.rejects(f.ops.register({ identity: 1 }), error => Boolean(error.code));
  await assert.rejects(f.ops.query({ collectionId: 1, refresh: true }), error => Boolean(error.code));
  assert.equal((await f.ops.list()).items[0].name, 'Collection 1');
  assert.equal((await f.ops.readCache({ collectionId: 1 })).result.items[0].id, 1);
  assert.deepEqual(await f.disk(), before);
  await f.unblockWrites();
  await f.ops.register({ identity: 1 });
  const current = await f.ops.query({ collectionId: 1, refresh: true });
  current.items[0].prompt = 'caller mutation';
  const cached = await f.ops.readCache({ collectionId: 1 });
  assert.equal(cached.result.items[0].prompt, 'Prompt 99');
  cached.result.items[0].prompt = 'another caller';
  assert.equal((await f.ops.readCache({ collectionId: 1 })).result.items[0].prompt, 'Prompt 99');
});

test('failed unregister preserves its registration, cache and continuation until a successful commit', async t => {
  const f = await fixture(t);
  f.state.images = input => input.cursor ? page([2]) : page([1], 'next');
  await f.ops.register({ identity: 1 });
  const first = await f.ops.query({ collectionId: 1 });
  const before = await f.disk(); await f.blockWrites();
  await assert.rejects(f.ops.unregister({ collectionId: 1 }), error => Boolean(error.code));
  assert.equal((await f.ops.list()).items.length, 1);
  assert.equal((await f.ops.readCache({ collectionId: 1 })).result.items[0].id, 1);
  assert.deepEqual(await f.disk(), before);
  await f.unblockWrites();
  assert.deepEqual((await f.ops.query({ collectionId: 1, cursor: first.nextCursor })).items.map(item => item.id), [2]);
  assert.deepEqual(await f.ops.unregister({ collectionId: 1 }), { removed: true, id: 1 });
  assert.deepEqual((await f.disk()).items, []);
});

test('parallel registrations and cache commits preserve unrelated collection identities', async t => {
  const f = await fixture(t);
  await Promise.all([f.ops.register({ identity: 1 }), f.ops.register({ identity: 2 })]);
  assert.deepEqual((await f.ops.list()).items.map(item => item.id), [1, 2]);
  const gates = new Map();
  f.state.images = input => { const gate = deferred(); gates.set(input.collectionId, gate); return gate.promise; };
  const queries = [f.ops.query({ collectionId: 1 }), f.ops.query({ collectionId: 2 })];
  await turn(); assert.equal(gates.size, 2);
  gates.get(1).resolve(page([11])); gates.get(2).resolve(page([22]));
  const results = await Promise.all(queries);
  assert.deepEqual(results.map(result => result.items[0].id), [11, 22]);
  assert.equal((await f.ops.readCache({ collectionId: 1 })).result.items[0].id, 11);
  assert.equal((await f.ops.readCache({ collectionId: 2 })).result.items[0].id, 22);
  await f.reopen(); assert.equal((await f.ops.readCache({ collectionId: 2 })).result.items[0].id, 22);
});

test('a delayed refresh cannot restore an unregistered collection', async t => {
  const f = await fixture(t), gate = deferred();
  await f.ops.register({ identity: 1 });
  f.state.register = () => gate.promise;
  const refresh = f.ops.register({ identity: 1 }), rejected = assert.rejects(refresh, { statusCode: 409 });
  await turn(); await f.ops.unregister({ collectionId: 1 });
  gate.resolve(collection(1, 'Late refresh')); await rejected;
  assert.deepEqual((await f.ops.list()).items, []);
  assert.deepEqual((await f.disk()).items, []);
});

test('external cancellation propagates to ignored-abort registration and query without late writes or stale fallback', async t => {
  const f = await fixture(t), registerGate = deferred();
  f.state.register = () => registerGate.promise;
  const controller = new AbortController();
  const registering = f.ops.register({ identity: 1 }, { signal: controller.signal });
  const rejected = assert.rejects(registering, { statusCode: 499 });
  await turn(); controller.abort(); await rejected;
  assert.equal(f.state.calls[0].signal.aborted, true);
  registerGate.resolve(collection(1)); await turn();
  assert.deepEqual((await f.ops.list()).items, []);
  await assert.rejects(readFile(f.file), { code: 'ENOENT' });
  f.state.register = null; await f.ops.register({ identity: 1 }); await f.ops.query({ collectionId: 1 });
  const before = await f.disk(), imageGate = deferred();
  f.state.images = () => imageGate.promise;
  const queryController = new AbortController();
  const querying = f.ops.query({ collectionId: 1, refresh: true }, { signal: queryController.signal });
  const queryRejected = assert.rejects(querying, { statusCode: 499 });
  await turn(); queryController.abort(); await queryRejected;
  imageGate.resolve(page([99])); await turn();
  assert.deepEqual(await f.disk(), before);
  assert.equal((await f.ops.readCache({ collectionId: 1 })).result.items[0].id, 1);
});

test('close settles owned operations before returning and ignores late transport responses', async t => {
  const f = await fixture(t); await f.ops.register({ identity: 1 });
  const before = await f.disk(), registerGate = deferred(), queryGate = deferred(), searchGate = deferred();
  f.state.register = () => registerGate.promise;
  f.state.images = () => queryGate.promise;
  f.state.search = () => searchGate.promise;
  const pending = [f.ops.register({ identity: 2 }), f.ops.query({ collectionId: 1 }), f.ops.search({ query: 'fixture', sort: 'Newest' })];
  const rejected = pending.map(promise => assert.rejects(promise, { statusCode: 499 }));
  await turn(); await f.service.close(); await Promise.all(rejected);
  assert.ok(f.state.calls.slice(-3).every(call => call.signal.aborted));
  await assert.rejects(f.ops.list(), { statusCode: 503 });
  await assert.rejects(f.ops.unregister({ collectionId: 1 }), { statusCode: 503 });
  registerGate.resolve(collection(2)); queryGate.resolve(page([99])); searchGate.resolve({ items: [collection(3)], metadata: { nextCursor: 'late' } });
  await turn(); assert.deepEqual(await f.disk(), before);
});

test('credential reset drains and invalidates prior work, cached pages and cursors before admitting new requests', async t => {
  const f = await fixture(t); await f.ops.register({ identity: 1 });
  f.state.images = () => page([1], 'next');
  const first = await f.ops.query({ collectionId: 1 });
  const gate = deferred(); f.state.images = () => gate.promise;
  const old = f.ops.query({ collectionId: 1, refresh: true }), rejected = assert.rejects(old, { statusCode: 409 });
  await turn();
  const resetting = f.service.resetProviderCache();
  await assert.rejects(f.ops.list(), { statusCode: 503 });
  await rejected; await resetting;
  assert.equal(f.state.calls.at(-1).signal.aborted, true);
  gate.resolve(page([99])); await turn();
  assert.equal((await f.ops.readCache({ collectionId: 1 })).result, null);
  assert.deepEqual((await f.disk()).cache, {});
  await assert.rejects(f.ops.query({ collectionId: 1, cursor: first.nextCursor }), { statusCode: 409 });
  f.state.images = () => page([2]);
  assert.equal((await f.ops.query({ collectionId: 1 })).items[0].id, 2);
  await f.service.invalidateContentRatings();
  assert.equal((await f.ops.readCache({ collectionId: 1 })).result, null);
});

test('failed reset never exposes a prior settings cache and can be retried after storage recovers', async t => {
  const f = await fixture(t); await f.ops.register({ identity: 1 }); await f.ops.query({ collectionId: 1 });
  const before = await f.disk(); await f.blockWrites();
  await assert.rejects(f.service.resetProviderCache(), error => Boolean(error.code));
  assert.deepEqual(await f.disk(), before);
  await assert.rejects(f.ops.readCache({ collectionId: 1 }), { statusCode: 503 });
  await f.unblockWrites(); await f.service.resetProviderCache();
  assert.equal((await f.ops.readCache({ collectionId: 1 })).result, null);
  assert.equal((await f.ops.list()).items.length, 1);
});

test('direct operations and the HTTP adapter validate exact IDs and keep route identity authoritative', async t => {
  const f = await fixture(t);
  for (const input of [null, [], { collectionId: true }, { collectionId: 0 }, { collectionId: '01' }]) await assert.rejects(f.ops.query(input), { statusCode: 400 });
  await assert.rejects(f.ops.register({ identity: 1 }, { signal: {} }), { statusCode: 400 });
  const canceled = new AbortController(); canceled.abort();
  await assert.rejects(f.ops.register({ identity: 1 }, { signal: canceled.signal }), { statusCode: 499 });
  assert.equal(f.state.calls.length, 0);
  await f.ops.register({ identity: 1 });
  const result = await f.service.handle({ method: 'POST', path: '/api/civitai/curate/collections/1/query', body: { collectionId: 999 } });
  assert.equal(result.data.collectionId, 1);
  result.data.items[0].prompt = 'caller';
  assert.equal((await f.ops.readCache({ collectionId: 1 })).result.items[0].prompt, 'Prompt 1');
});
