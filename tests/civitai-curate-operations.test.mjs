import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { createCivitaiCurate } from '../backend/civitai-curate.mjs';

function gate() {
  let release, entered;
  return { wait: new Promise(resolve => { release = resolve; }), release: () => release(),
    started: new Promise(resolve => { entered = resolve; }), enter: () => entered() };
}
const image = id => ({ id, type: 'image', nsfwLevel: 1, createdAt: '2026-09-30T12:00:00Z',
  url: `https://image.civitai.com/${id}/image.jpg`, meta: { prompt: 'fixture coast' } });
async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-curate-operations-'));
  const state = { calls: [], hold: null, prefs: { configured: true, mask: 1, revision: 1 } };
  const version = { id: 11, modelId: 10, modelName: 'Fixture model', name: 'v1', type: 'LoRA', baseModel: 'Pony' };
  const client = {
    async request(path, options = {}) {
      state.calls.push({ path, signal: options.signal });
      if (state.hold) { state.hold.enter(); await state.hold.wait; }
      if (path === '/api/v1/enums') return { BaseModel: ['Pony'] };
      if (path.startsWith('/api/v1/users?')) return { items: [{ id: 1, username: 'artist' }] };
      const collection = { id: 9, type: 'Image', read: 'Public', name: 'Fixture collection' };
      if (path === '/api/v1/collections/9') return collection;
      if (path.startsWith('/api/v1/collections?')) return { items: [collection], metadata: {} };
      if (path.startsWith('/api/trpc/image.getInfinite?')) return { result: { data: { json: { items: [image(1)], nextCursor: null } } } };
      return { items: [image(1), image(2)], metadata: {} };
    },
    async search(input, options) {
      state.calls.push({ input, signal: options?.signal });
      if (state.hold) { state.hold.enter(); await state.hold.wait; }
      return { items: [{ id: 10, name: 'Fixture model', versions: [version] }] };
    },
    async resolve(identity, options) { state.calls.push({ identity, signal: options?.signal }); return { versions: [version] }; },
  };
  const service = await createCivitaiCurate({ dataDir, client, getContentRatings: () => state.prefs,
    resolveResources: async references => references.map(reference => ({ reference, candidates: [], remote: { name: 'Fixture model', images: [] }, status: 'matched' })) });
  t.after(async () => {
    state.hold?.release(); await service.close();
    assert.equal(dirname(dataDir), tmpdir()); assert.ok(basename(dataDir).startsWith('awiw-curate-operations-'));
    await rm(dataDir, { recursive: true, force: true });
  });
  const http = (method, suffix, body = {}, query = {}) => service.handle({ method, path: '/api/civitai/curate/' + suffix,
    body, query: new URLSearchParams(query) });
  return { service, ops: service.operations, state, dataDir, http };
}

test('Curate HTTP and direct operations share durable feeds, selection, favorites and exact resources', async t => {
  const f = await fixture(t); assert.ok(Object.isFrozen(f.ops));
  const feed = await f.ops.saveFeed({ name: 'References', rules: { creators: ['artist'] } });
  assert.deepEqual((await f.http('HEAD', 'feeds')).data, await f.ops.listFeeds());
  await f.ops.selectFeed({ id: feed.id });
  const marked = (await f.http('POST', `feeds/${feed.id}/favorite`, { favorite: true })).data;
  assert.equal(marked.favorite, true); assert.equal(marked.revision, feed.revision);
  const added = await f.ops.addCreator({ feedId: feed.id, username: 'second' });
  assert.equal(added.added, true); assert.equal(added.feed.revision, 2);
  assert.equal((await f.ops.findResources({ identity: 'version:11' })).items[0].versions[0].modelVersionId, 11);
  assert.deepEqual((await f.http('GET', 'catalog')).data.baseModels, ['Pony']);
  assert.equal((await f.ops.searchCreators({ query: '@artist' })).items[0].userId, 1);
  assert.equal((await f.ops.listFeeds()).selectedId, feed.id);
  await f.ops.removeFeed({ feedId: feed.id });
  assert.deepEqual(await f.ops.listFeeds(), { items: [], selectedId: null });
});

test('Curate action inputs and receipts cannot mutate saved rules, caches or resource metadata', async t => {
  const f = await fixture(t), input = { name: 'Original', rules: { creators: ['artist'] } };
  const saving = f.ops.saveFeed(input); input.name = 'Mutated input'; input.rules.creators.push('leak');
  const saved = await saving; assert.equal(saved.name, 'Original');
  saved.rules.creators[0].username = 'receipt mutation';
  const feeds = await f.ops.listFeeds(); assert.equal(feeds.items[0].rules.creators[0].username, 'artist');
  feeds.items[0].name = 'list mutation';
  const result = await f.ops.queryFeed({ feedId: saved.id, limit: 1 }); result.items[0].prompt = 'cache mutation';
  const cached = await f.ops.readFeedCache({ feedId: saved.id }); assert.equal(cached.result.items[0].prompt, 'fixture coast');
  const refs = { references: [{ versionId: 11 }], remote: true };
  const details = await f.ops.resolveImageResources(refs); details.items[0].remote.name = 'resource mutation';
  assert.equal((await f.ops.resolveImageResources(refs)).items[0].remote.name, 'Fixture model');
  await f.ops.selectFeed({ id: saved.id });
  assert.equal(JSON.parse(await readFile(join(f.dataDir, 'civitai-curate.json'), 'utf8')).feeds[0].name, 'Original');
});

test('all collection actions share local registration, query, cache and removal through Curate operations', async t => {
  const f = await fixture(t);
  const registered = await f.ops.registerCollection({ identity: 'https://civitai.com/collections/9' });
  assert.equal(registered.id, 9);
  assert.deepEqual((await f.http('HEAD', 'collections')).data, await f.ops.listCollections());
  assert.equal((await f.ops.searchCollections({ query: 'Fixture' })).items[0].registered, true);
  const result = await f.ops.queryCollection({ collectionId: 9, limit: 1 });
  assert.equal(result.items[0].id, 1);
  assert.deepEqual((await f.http('HEAD', 'collections/9/cache')).data, await f.ops.readCollectionCache({ collectionId: 9 }));
  const calls = f.state.calls.length;
  await f.ops.unregisterCollection({ collectionId: 9 });
  assert.equal(f.state.calls.length, calls); assert.deepEqual(await f.ops.listCollections(), { items: [] });
});

test('Curate direct calls reject uncloneable inputs and unsupported HTTP methods', async t => {
  const f = await fixture(t);
  for (const input of [null, [], 'artist', { bad: () => {} }]) await assert.rejects(f.ops.searchCreators(input), { statusCode: 400 });
  for (const options of [null, [], { signal: 'abort' }]) await assert.rejects(f.ops.searchCreators({ query: 'artist' }, options), { statusCode: 400 });
  await assert.rejects(f.http('PUT', 'feeds'), { statusCode: 405 });
  await assert.rejects(f.http('GET', 'query'), { statusCode: 405 });
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/unrelated' }), null);
  assert.equal(f.state.calls.length, 0);
});

test('Curate query operations preserve background task state, cache contract and HTTP receipts', async t => {
  const f = await fixture(t), feed = await f.ops.saveFeed({ name: 'Background', rules: {} });
  const started = (await f.http('POST', 'query', { feedId: feed.id, background: true, limit: 1 })).data;
  let done;
  for (let index = 0; index < 200; index++) {
    done = await f.ops.getFeedQuery({ jobId: started.jobId });
    if (done.status !== 'running') break;
    await pause(5);
  }
  assert.equal(done.status, 'done'); assert.equal(done.result.items.length, 1);
  assert.deepEqual((await f.http('GET', 'queries/' + started.jobId)).data, done);
  assert.equal((await f.http('GET', `feeds/${feed.id}/cache`)).data.result.nextCursor, null);
  assert.equal((await f.ops.cancelFeedQuery({ jobId: started.jobId })).status, 'done');
});

test('pre-cancelled direct actions do not reach provider or consume a saved feed revision', async t => {
  const f = await fixture(t), controller = new AbortController(); controller.abort();
  await assert.rejects(f.ops.searchCreators({ query: 'artist' }, { signal: controller.signal }), { statusCode: 499 });
  await assert.rejects(f.ops.saveFeed({ name: 'Cancelled', rules: {} }, { signal: controller.signal }), { statusCode: 499 });
  assert.equal(f.state.calls.length, 0); assert.equal((await f.ops.listFeeds()).items.length, 0);
});

test('resource search cannot return results from a previous content rating selection', async t => {
  const f = await fixture(t); f.state.hold = gate();
  const pending = f.ops.findResources({ identity: 'Fixture model' });
  const rejected = assert.rejects(pending, { statusCode: 409 });
  await f.state.hold.started; f.state.prefs = { configured: true, mask: 2, revision: 2 };
  f.state.hold.release(); await rejected;
});

test('close aborts foreground catalog requests and drains late responses without saving them', async t => {
  const f = await fixture(t); f.state.hold = gate();
  const pending = f.ops.getCatalog(), rejected = assert.rejects(pending, { statusCode: 499 });
  await f.state.hold.started;
  let closed = false;
  const closing = f.service.close(); assert.equal(closing, f.service.close());
  void closing.then(() => { closed = true; });
  await pause(10); assert.equal(closed, false); assert.equal(f.state.calls.at(-1).signal.aborted, true);
  await assert.rejects(f.ops.saveFeed({ name: 'After close', rules: {} }), { statusCode: 503 });
  f.state.hold.release(); await rejected; await closing;
  const saved = JSON.parse(await readFile(join(f.dataDir, 'civitai-curate.json'), 'utf8'));
  assert.equal(saved.catalog, null); assert.equal(saved.feeds.length, 0);
});

test('image resource fallback forwards cancellation and does not publish late remote metadata', async t => {
  const f = await fixture(t); f.state.hold = gate();
  const controller = new AbortController();
  const pending = f.ops.resolveImageResources({ imageId: 1, references: [], remote: true }, { signal: controller.signal });
  const rejected = assert.rejects(pending, { statusCode: 499 });
  await f.state.hold.started; controller.abort(); assert.equal(f.state.calls.at(-1).signal.aborted, true);
  f.state.hold.release(); await rejected;
});

test('credential cache reset prevents a pending image lookup from repopulating the previous context', async t => {
  const f = await fixture(t); f.state.hold = gate();
  const pending = f.ops.resolveImageResources({ imageId: 1, references: [], remote: true });
  const rejected = assert.rejects(pending, { statusCode: 409 });
  await f.state.hold.started; await f.service.resetProviderCache();
  f.state.hold.release(); await rejected;
});

test('failed credential cache reset blocks old feed caches until a successful retry', async t => {
  const f = await fixture(t), feed = await f.ops.saveFeed({ name: 'Cached', rules: {} });
  await f.ops.queryFeed({ feedId: feed.id, limit: 1 });
  assert.equal((await f.ops.readFeedCache({ feedId: feed.id })).result.items.length, 1);
  const blocked = join(f.dataDir, 'civitai-curate.json.tmp');
  await mkdir(blocked);
  try {
    await assert.rejects(f.service.resetProviderCache(), { code: 'EISDIR' });
    const before = f.state.calls.length;
    await assert.rejects(f.ops.readFeedCache({ feedId: feed.id }), { statusCode: 503 });
    await assert.rejects(f.ops.queryFeed({ feedId: feed.id, limit: 1 }), { statusCode: 503 });
    await assert.rejects(f.ops.startFeedQuery({ feedId: feed.id }), { statusCode: 503 });
    await assert.rejects(f.ops.getFeedQuery({ jobId: 'query_missing' }), { statusCode: 503 });
    assert.equal(f.state.calls.length, before);
    assert.equal((await f.ops.listFeeds()).items[0].id, feed.id);
  } finally { assert.equal(dirname(blocked), f.dataDir); await rm(blocked, { recursive: true, force: true }); }
  await f.service.resetProviderCache();
  assert.equal((await f.ops.readFeedCache({ feedId: feed.id })).result, null);
  assert.equal((await f.ops.queryFeed({ feedId: feed.id, limit: 1 })).items.length, 1);
});
