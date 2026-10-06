import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createCivitaiCurate} from '../backend/civitai-curate.mjs';
import {collectionQuerySummary} from '../backend/civitai-collection-mcp-projections.mjs';

const turn = () => new Promise(resolve => setImmediate(resolve));
const collection = (id, extra = {}) => ({id, name: 'Collection ' + id, type: 'Image', read: 'Public', description: '<p>Fixture reference collection</p>', user: {username: 'fixture'},
  coverImageUrl: 'https://image.civitai.com/fixture/cover.jpeg?token=private', coverImage: {id: 1, nsfwLevel: 1}, ...extra});
const image = (id, extra = {}) => ({id, type: 'image', url: 'https://image.civitai.com/fixture/image.jpeg?token=private', username: 'fixture', width: 640, height: 480, baseModel: 'Pony',
  nsfwLevel: 1, createdAt: '2026-10-02T00:00:00Z', resources: [{modelId: 10, modelVersionId: 11, name: 'Fixture model', type: 'LoRA'}],
  meta: {prompt: 'A fixture landscape', negativePrompt: 'bad fixtures', seed: 42, steps: 20, sampler: 'Euler', cfgScale: 7, clipSkip: 2, Model: 'C:\\private\\models', path: 'private'}, ...extra});
const page = (items, nextCursor = null) => ({result: {data: {json: {items, nextCursor}}}});

async function fixture(t, initial) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'awiw-collection-summary-'));
  if (initial) await writeFile(path.join(dataDir, 'civitai-collections.json'), JSON.stringify(initial));
  const state = {calls: [], prefs: {configured: true, mask: 1, revision: 1}, register: null, search: null, images: null, failure: null};
  const options = {dataDir, mediaURL: value => '/media?url=' + encodeURIComponent(value), getContentRatings: () => state.prefs,
    client: {request: async (route, options) => {
      const url = new URL(route, 'https://civitai.com'); state.calls.push({url, signal: options.signal});
      if (state.failure) throw Object.assign(new Error('C:\\private\\models?token=private'), {statusCode: state.failure});
      const id = url.pathname.match(/^\/api\/v1\/collections\/([1-9][0-9]*)$/)?.[1];
      if (id) return state.register ? state.register(Number(id), options) : collection(Number(id));
      if (url.pathname === '/api/v1/collections') return state.search ? state.search(url, options) : {items: [collection(1)], metadata: {}};
      assert.equal(url.pathname, '/api/trpc/image.getInfinite', 'Only isolated collection provider fixtures are allowed.');
      const input = JSON.parse(url.searchParams.get('input')).json;
      return state.images ? state.images(input, options) : page([image(1)]);
    }} };
  let service = await createCivitaiCurate(options);
  const server = http.createServer(async (req, res) => {
    const controller = new AbortController(); res.once('close', () => {if (!res.writableEnded) controller.abort();});
    let raw = ''; for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      const result = await service.handle({method: req.method, path: url.pathname, query: url.searchParams, body: raw ? JSON.parse(raw) : {}, signal: controller.signal});
      if (res.destroyed) return; res.writeHead(result?.status || 200, {'Content-Type': 'application/json'}); res.end(JSON.stringify(result?.data));
    } catch (error) {if (res.destroyed) return; res.writeHead(error.statusCode || 500, {'Content-Type': 'application/json'}); res.end(JSON.stringify({error: {message: error.message}}));}
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const send = (suffix = '', method = 'GET', body) => new Promise((resolve, reject) => {
    const serialized = body === undefined ? undefined : JSON.stringify(body), req = http.request({host: '127.0.0.1', port: server.address().port, path: '/api/civitai/curate/collections' + suffix,
      method, headers: {'Content-Type': 'application/json', ...(serialized === undefined ? {} : {'Content-Length': Buffer.byteLength(serialized)})}}, res => {
      let raw = ''; res.setEncoding('utf8'); res.on('data', chunk => raw += chunk); res.on('end', () => resolve({status: res.statusCode, body: JSON.parse(raw), bytes: Buffer.byteLength(raw)}));
    }); req.on('error', reject); req.end(serialized);
  });
  const summary = (suffix = '', body, query = {}, method = body === undefined ? 'GET' : 'POST') => send(suffix + '?' + new URLSearchParams({view: 'summary', ...query}), method, body);
  const register = async id => (await summary('/register', {collectionId: id})).body.collection;
  const file = path.join(dataDir, 'civitai-collections.json'), disk = async () => JSON.parse(await readFile(file, 'utf8'));
  t.after(async () => {server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close();
    const relative = path.relative(path.resolve(tmpdir()), path.resolve(dataDir)); assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative) && path.basename(dataDir).startsWith('awiw-collection-summary-')); await rm(dataDir, {recursive: true, force: true});});
  return {state, dataDir, file, disk, server, send, summary, register, service: () => service, reopen: async () => {await service.close(); service = await createCivitaiCurate(options);}};
}

test('collection summary registration, paged headers and local details persist revisions without preview URLs', async t => {
  const f = await fixture(t), first = await f.register(1), second = await f.register(2);
  assert.equal(first.revision, 1); assert.equal(first.itemCount, null); assert.equal(first.previewStatus, 'available'); assert.equal(first.description, 'Fixture reference collection');
  assert.equal(first.pageUrl, 'https://civitai.com/collections/1'); assert.ok(!JSON.stringify(first).includes('private')); assert.ok(!('previewUrl' in first));
  const calls = f.state.calls.length, listed = await f.summary('', undefined, {offset: '1', limit: '1', q: 'Collection'});
  assert.equal(listed.body.total, 2); assert.equal(listed.body.items[0].id, second.id); assert.ok(!('description' in listed.body.items[0])); assert.equal(listed.body.hasMore, false);
  const got = await f.summary('/1'); assert.deepEqual(got.body.collection, first); assert.equal(f.state.calls.length, calls);
  f.state.register = id => collection(id, {name: 'Renamed collection', itemCount: 7}); const refreshed = await f.register(1);
  assert.equal(refreshed.revision, 2); assert.equal(refreshed.registeredAt, first.registeredAt); assert.equal(refreshed.itemCount, 7);
  await f.reopen(); assert.equal((await f.summary('/1')).body.collection.revision, 2);
  assert.equal((await f.summary('/1', {revision: 1}, {}, 'DELETE')).status, 409);
  assert.equal((await f.summary('/1', {revision: 2}, {}, 'DELETE')).body.removed, true); assert.equal((await f.summary('/1')).status, 404);
  assert.equal((await f.send('/2', 'DELETE')).status, 200, 'Raw UI unregister still accepts no revision.');
  assert.equal((await f.send('/register', 'POST', {identity: 'https://civitai.com/collections/3'})).status, 200, 'Raw URL registration remains supported.');
});

test('legacy rows without revisions read as one without writes and refresh to durable revision two', async t => {
  const legacy = {id: 1, name: 'Legacy collection', creator: 'fixture', type: 'Image', read: 'Public', itemCount: null, registeredAt: '2026-09-01T00:00:00Z', updatedAt: '2026-09-01T00:00:00Z', description: 'Legacy description'};
  const f = await fixture(t, {version: 1, items: [legacy], cache: {}}), before = await readFile(f.file, 'utf8');
  assert.equal((await f.summary('/1')).body.collection.revision, 1); assert.equal((await f.summary()).body.items[0].revision, 1); assert.equal(await readFile(f.file, 'utf8'), before); assert.equal(f.state.calls.length, 0);
  const refreshed = await f.register(1); assert.equal(refreshed.revision, 2); assert.equal((await f.disk()).items[0].revision, 2);
  assert.equal((await f.summary('/1', {revision: 1}, {}, 'DELETE')).status, 409); assert.equal((await f.summary('/1', {revision: 2}, {}, 'DELETE')).status, 200);
});

test('strict summary inputs reject duplicates, controls, overrides and arbitrary identities before provider work', async t => {
  const f = await fixture(t);
  for (const suffix of ['?view=summary&view=summary', '?view=raw', '?view=summary&offset=01', '?view=summary&offset=100001', '?view=summary&limit=101', '?view=summary&mature=true', '/1/cache?view=summary&includePrompts=1', '/2147483648?view=summary']) assert.equal((await f.send(suffix)).status, 400);
  for (const body of [{identity: 'https://civitai.com/collections/1'}, {collectionId: '1'}, {collectionId: 0}, {collectionId: 2147483648}, {collectionId: 1, mature: true}]) assert.equal((await f.summary('/register', body)).status, 400);
  for (const body of [{query: '\u0000'}, {query: '\u0085'}, {query: '\u200b'}, {query: 'x'.repeat(101)}, {sort: 'Oldest'}, {sort: null}, {cursor: 'collection_private'}, {cursor: null}, {mature: true}]) assert.equal((await f.summary('/search', body)).status, 400);
  for (const body of [{limit: 51}, {limit: '24'}, {refresh: 'true'}, {includePrompts: 1}, {cursor: 'curate_00000000-0000-0000-0000-000000000000'}, {collectionId: 2}, {mature: true}]) assert.equal((await f.summary('/1/query', body)).status, 400);
  for (const body of [{}, {revision: 0}, {revision: '1'}, {revision: 1, collectionId: 2}]) assert.equal((await f.summary('/1', body, {}, 'DELETE')).status, 400);
  assert.equal((await f.summary('/1', {}, {}, 'POST')).status, 405); assert.equal(f.state.calls.length, 0); await assert.rejects(readFile(f.file), {code: 'ENOENT'});
});

test('search returns all one hundred accepted rows and binds canonical cursors to search scope', async t => {
  const f = await fixture(t); await f.register(1);
  f.state.search = url => ({items: url.searchParams.has('cursor') ? [collection(101)] : Array.from({length: 100}, (_, index) => collection(index + 1)), metadata: url.searchParams.has('cursor') ? {} : {nextCursor: 'provider-page'}});
  const first = await f.summary('/search', {query: '', sort: 'Newest'}); assert.equal(first.status, 200); assert.equal(first.body.items.length, 100); assert.equal(first.body.items[99].id, 100);
  assert.equal(first.body.items[0].registered, true); assert.equal(first.body.items[0].revision, 1); assert.equal(first.body.items[1].revision, null); assert.ok(!('description' in first.body.items[0]));
  assert.equal(first.body.scannedCount, 100); assert.match(first.body.nextCursor, /^collection_[a-f0-9-]{36}$/); assert.ok(!JSON.stringify(first.body).includes('private')); assert.ok(!('mature' in first.body));
  assert.equal((await f.summary('/search', {query: 'changed', sort: 'Newest', cursor: first.body.nextCursor})).status, 409);
  const next = await f.summary('/search', {sort: 'Newest', cursor: first.body.nextCursor}); assert.equal(next.body.items[0].id, 101);
  const popular = await f.summary('/search', {}); assert.equal(popular.body.sort, 'Most Followers'); assert.equal(popular.body.nextCursor, null); assert.equal(popular.body.limitedPagination, true);
  f.state.search = () => ({items: Array.from({length: 101}, (_, index) => collection(index + 1)), metadata: {nextCursor: 'too-large'}});
  assert.equal((await f.summary('/search', {sort: 'Newest'})).status, 502);
});

test('image summary preserves collection scope and cursor pages, with prompt opt-in and local cache paging', async t => {
  const f = await fixture(t); await f.register(1); await f.register(2);
  f.state.images = input => {assert.equal(input.withMeta, false); assert.deepEqual(input.include, ['metaSelect']); assert.equal(input.browsingLevel, 1); return input.cursor ? page([image(3)]) : page([image(1), image(2)], 'next-images');};
  const first = await f.summary('/1/query', {limit: 2}); assert.equal(first.status, 200); assert.deepEqual(first.body.items.map(value => value.id), [1, 2]); assert.equal(first.body.collectionId, 1);
  for (const key of ['scannedCount', 'requestCount', 'streamCount']) assert.ok(!(key in first.body), 'Missing owner counters must remain unknown: ' + key);
  assert.ok(!('feedId' in first.body)); assert.ok(!('feedRevision' in first.body)); assert.ok(!('mature' in first.body)); assert.ok(!('prompt' in first.body.items[0])); assert.ok(!JSON.stringify(first.body).includes('private'));
  assert.equal(first.body.items[0].contentRating.mask, 1); assert.equal(first.body.items[0].parameters.seed, 42); assert.equal(first.body.items[0].resources[0].versionId, 11);
  assert.equal((await f.summary('/2/query', {limit: 2, cursor: first.body.nextCursor})).status, 409); assert.equal((await f.summary('/1/query', {limit: 3, cursor: first.body.nextCursor})).status, 409);
  assert.equal((await f.register(1)).revision, 2);
  const next = await f.summary('/1/query', {limit: 2, cursor: first.body.nextCursor, includePrompts: true}); assert.deepEqual(next.body.items.map(value => value.id), [3]); assert.equal(next.body.items[0].prompt, 'A fixture landscape');
  const calls = f.state.calls.length, cache = await f.summary('/1/cache', undefined, {offset: '1', limit: '1', includePrompts: 'true'});
  assert.equal(cache.body.total, 2); assert.equal(cache.body.result.items[0].id, 2); assert.equal(cache.body.result.cached, true); assert.equal(cache.body.result.nextCursor, null); assert.equal(f.state.calls.length, calls);
  await f.reopen(); assert.equal((await f.summary('/1/cache')).body.result.items.length, 2); assert.equal(f.state.calls.length, calls);
});

test('oversized live source pages do not publish cache or consume a retryable image cursor', async t => {
  const f = await fixture(t); await f.register(1); f.state.images = () => page([image(1), image(2)], 'provider-overreturn');
  assert.equal((await f.summary('/1/query', {limit: 1})).status, 502); assert.equal((await f.summary('/1/cache')).body.result, null); assert.deepEqual((await f.disk()).cache, {});
  f.state.images = input => input.cursor ? page([image(2), image(3)]) : page([image(1)], 'provider-next');
  const first = await f.summary('/1/query', {limit: 1}); assert.equal((await f.summary('/1/query', {limit: 1, cursor: first.body.nextCursor})).status, 502);
  f.state.images = () => page([image(2)]); const retried = await f.summary('/1/query', {limit: 1, cursor: first.body.nextCursor}); assert.equal(retried.status, 200); assert.deepEqual(retried.body.items.map(value => value.id), [2]);
});

test('oversized raw caches are rejected by summary query but remain completely readable by local cache pages', async t => {
  const f = await fixture(t); await f.register(1); f.state.images = () => page(Array.from({length: 200}, (_, index) => image(index + 1)), 'legacy-next');
  const raw = await f.send('/1/query', 'POST', {limit: 24}); assert.equal(raw.status, 200); assert.equal(raw.body.items.length, 200);
  const calls = f.state.calls.length; assert.equal((await f.summary('/1/query', {})).status, 502); assert.equal(f.state.calls.length, calls);
  const ids = []; for (let offset = 0; offset < 200; offset += 50) {const cached = await f.summary('/1/cache', undefined, {offset: String(offset), limit: '50'}); assert.equal(cached.body.total, 200); ids.push(...cached.body.result.items.map(value => value.id));}
  assert.deepEqual(ids, Array.from({length: 200}, (_, index) => index + 1)); assert.equal(f.state.calls.length, calls);
  f.state.failure = 503; assert.equal((await f.summary('/1/query', {refresh: true})).status, 503, 'Oversized legacy cache is never returned as a truncated stale fallback.');
  f.state.failure = null; f.state.images = () => page([image(999)]); assert.equal((await f.summary('/1/query', {refresh: true})).body.items[0].id, 999);
});

test('bounded stale cache fallback records provider status without provider details or cursor advancement', async t => {
  const f = await fixture(t); await f.register(1); await f.summary('/1/query', {limit: 1});
  f.state.images = () => page([image(2), image(3)], 'overreturned-next');
  const oversized = await f.summary('/1/query', {limit: 1, refresh: true}); assert.equal(oversized.status, 200); assert.equal(oversized.body.stale, true); assert.equal(oversized.body.hasError, true); assert.equal(oversized.body.errorStatus, 502); assert.equal(oversized.body.nextCursor, null); assert.deepEqual(oversized.body.items.map(value => value.id), [1]);
  f.state.failure = 403; const denied = await f.summary('/1/query', {limit: 1, refresh: true}); assert.equal(denied.body.errorStatus, 403); assert.equal(denied.body.cached, true); assert.ok(!JSON.stringify(denied.body).includes('private')); assert.ok(!('error' in denied.body));
});

test('registration refresh and unregister race cannot restore a removed collection', async t => {
  const f = await fixture(t); await f.register(1); const entered = Promise.withResolvers(), release = Promise.withResolvers();
  f.state.register = async id => {entered.resolve(); await release.promise; return collection(id, {name: 'Delayed refresh'});};
  const refreshing = f.summary('/register', {collectionId: 1}); await entered.promise;
  const removed = await f.summary('/1', {revision: 1}, {}, 'DELETE'); assert.equal(removed.status, 200); release.resolve(); assert.equal((await refreshing).status, 409);
  assert.equal((await f.summary()).body.total, 0); assert.equal((await f.disk()).items.length, 0);
  f.state.register = null; const fresh = await f.register(1); assert.equal(fresh.revision, 1);
  const ops = f.service().operations, update = ops.registerCollection({identity: 1}); await turn();
  const remove = ops.unregisterCollection({collectionId: 1, expectedRevision: 1}), rejected = assert.rejects(remove, {statusCode: 409}); assert.equal((await update).revision, 2); await rejected;
  assert.equal((await f.summary('/1')).body.collection.revision, 2);
});

test('ratings gate remote collection browsing and cache policy without blocking local registrations reads', async t => {
  const f = await fixture(t); await f.register(1); f.state.prefs = {configured: false, mask: 0, revision: 0}; const calls = f.state.calls.length;
  assert.equal((await f.summary()).status, 200); assert.equal((await f.summary('/1')).status, 200);
  assert.equal((await f.summary('/search', {})).status, 428); assert.equal((await f.summary('/1/query', {})).status, 428); assert.equal((await f.summary('/1/cache')).status, 428); assert.equal(f.state.calls.length, calls);
  f.state.prefs = {configured: true, mask: 1, revision: 1}; f.state.images = () => page([image(1)], 'next'); const first = await f.summary('/1/query', {limit: 1});
  f.state.prefs = {configured: true, mask: 1, revision: 2}; assert.equal((await f.summary('/1/cache')).body.result, null); assert.equal((await f.summary('/1/query', {limit: 1, cursor: first.body.nextCursor})).status, 409);
});

test('HTTP disconnect and facade cancellation prevent registration, image and unregister side effects', async t => {
  const f = await fixture(t); await f.register(1); const entered = Promise.withResolvers(), release = Promise.withResolvers(); let observed;
  f.state.images = async (_input, options) => {observed = options.signal; entered.resolve(); await release.promise; return page([image(99)]);};
  const serialized = JSON.stringify({refresh: true}), req = http.request({host: '127.0.0.1', port: f.server.address().port, path: '/api/civitai/curate/collections/1/query?view=summary', method: 'POST', headers: {'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(serialized)}});
  req.on('error', () => {}); req.end(serialized); await entered.promise; req.destroy();
  for (let n = 0; !observed.aborted && n < 100; n++) await new Promise(resolve => setTimeout(resolve, 5)); assert.equal(observed.aborted, true); release.resolve(); await turn();
  assert.equal((await f.summary('/1/cache')).body.result, null);
  const controller = new AbortController(); controller.abort();
  for (const [name, input] of [['listCollections', {}], ['getCollection', {collectionId: 1}], ['readCollectionCache', {collectionId: 1}], ['unregisterCollection', {collectionId: 1, expectedRevision: 1}], ['registerCollection', {identity: 2}]]) await assert.rejects(f.service().operations[name](input, {signal: controller.signal}), {statusCode: 499});
  assert.equal((await f.summary()).body.total, 1); assert.equal((await f.disk()).items.length, 1);
});

test('fifty worst-case collection images preserve all identities and bounded Unicode prompt evidence', async t => {
  const f = await fixture(t); await f.register(1); const hostile = '\u0000\ud800한글🙂"\\'.repeat(1000), refs = Array.from({length: 12}, (_, index) => ({modelId: index + 1, modelVersionId: index + 1, name: hostile, type: hostile, hash: 'a'.repeat(128), algorithm: hostile}));
  f.state.images = () => page(Array.from({length: 50}, (_, index) => image(index + 1, {username: hostile, baseModel: hostile, resources: refs, meta: {prompt: hostile, negativePrompt: hostile, sampler: hostile, seed: Number.MAX_SAFE_INTEGER, steps: Number.MAX_SAFE_INTEGER, cfgScale: Number.MAX_SAFE_INTEGER, clipSkip: Number.MAX_SAFE_INTEGER}})));
  const result = await f.summary('/1/query', {limit: 50, includePrompts: true}); assert.equal(result.status, 200); assert.equal(result.body.items.length, 50); assert.deepEqual(result.body.items.map(value => value.id), Array.from({length: 50}, (_, index) => index + 1));
  assert.ok(result.bytes <= 512000); assert.equal(result.body.items[0].promptTruncated, true); assert.equal(result.body.items[0].negativePromptTruncated, true); assert.equal(result.body.items[0].resources.length, 8); assert.equal(result.body.items[0].resourcesTruncated, true);
  const maximized = collectionQuerySummary({collectionId: 1, items: Array.from({length: 50}, (_, index) => ({...result.body.items[index], prompt: hostile, negativePrompt: hostile, meta: {sampler: hostile}, reasons: Array(8).fill({kind: hostile, label: hostile, evidence: hostile})}))}, {limit: 50, includePrompts: true});
  assert.equal(maximized.items.length, 50); assert.ok(Buffer.byteLength(JSON.stringify(maximized)) <= 512000);
});
