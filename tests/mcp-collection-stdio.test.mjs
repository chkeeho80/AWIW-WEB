import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { mkdtemp, readFile, writeFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createCivitaiCurate } from '../backend/civitai-curate.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const reads = ['collections_list', 'collection_get', 'collections_search', 'collection_query', 'collection_cache_get'];
const writes = ['collection_register', 'collection_unregister'];
const otherFlags = ['--allow-workflow-write', '--allow-execution', '--allow-task-control', '--allow-runtime-control', '--allow-settings-write', '--allow-model-downloads', '--allow-civitai-downloads'];
const secret = 'collection-protocol-fixture-secret';
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const gate = () => ({ entered: deferred(), release: deferred(), aborted: deferred() });
const trpc = page => ({ result: { data: { json: page } } });

async function fixture(t) {
  const dataDir = await realpath(await mkdtemp(join(tmpdir(), 'awiw-mcp-collection-')));
  const state = { calls: [], requests: [], prefs: { configured: true, mask: 1, revision: 1 }, hold: null,
    failProvider: false, failRegisterReply: false, holdRemoveReply: false, removed: deferred(), disconnected: deferred(),
    poison: false, overreturn: false, pageCount: null, prompt: 'fixture landscape', negativePrompt: 'fixture negative', name: 'Fixture collection' };
  const collection = (id, extra = {}) => ({ id, type: 'Image', read: 'Public', name: state.name + ' ' + id, description: '<p>Fixture collection description</p>',
    user: { username: 'artist', apiKey: secret }, itemCount: 50, apiKey: secret, path: dataDir,
    coverImageUrl: `https://image.civitai.com/cover-${id}/fixture.jpg?token=${secret}`, coverImage: { id: 101, nsfwLevel: 1 }, ...extra });
  const image = id => ({ id, type: 'image', nsfwLevel: 1, createdAt: '2026-09-30T12:00:00Z', width: 512, height: 768, username: 'artist', baseModel: 'Pony',
    url: `https://image.civitai.com/${id}/fixture.jpg?token=${secret}`, apiKey: secret, path: dataDir,
    meta: { prompt: state.prompt, negativePrompt: state.negativePrompt, seed: 123, steps: 20, cfgScale: 7, sampler: 'Euler', apiKey: secret,
      resources: Array.from({ length: 8 }, (_, i) => ({ modelId: 10 + i, modelVersionId: 20 + i, name: 'r'.repeat(110), type: 'LoRA', hash: 'A'.repeat(64), algorithm: 'SHA256' })) } });
  const client = { async request(path, options = {}) {
    state.calls.push({ path, signal: options.signal });
    const waiting = state.hold;
    if (waiting) { options.signal?.addEventListener('abort', () => waiting.aborted.resolve(), { once: true }); waiting.entered.resolve(); await waiting.release.promise; }
    if (state.failProvider) throw Object.assign(new Error(`authorization Bearer ${secret} at ${dataDir}`), { statusCode: 403 });
    const url = new URL(path, 'https://civitai.com');
    if (/^\/api\/v1\/collections\/\d+$/.test(url.pathname)) return collection(Number(url.pathname.split('/').at(-1)));
    if (url.pathname === '/api/v1/collections') return url.searchParams.has('cursor')
      ? { items: [collection(12)], metadata: {} }
      : { items: [collection(9), collection(10, { type: 'Model' }), collection(11, { read: 'Private' })], metadata: { nextCursor: 'search-provider-next' } };
    if (url.pathname === '/api/trpc/image.getInfinite') {
      const input = JSON.parse(url.searchParams.get('input')).json;
      const count = state.pageCount ?? (state.overreturn ? input.limit + 1 : input.limit === 1 ? 1 : Math.min(2, input.limit));
      const start = input.cursor ? 2 : 1;
      return trpc({ items: Array.from({ length: count }, (_, i) => image(start + i)), nextCursor: input.cursor || count > 1 ? null : 'images-provider-next' });
    }
    throw new Error('Unexpected fixture provider path: ' + path);
  } };
  const options = { dataDir, client, getContentRatings: () => state.prefs, mediaURL: url => '/fixture-media?url=' + encodeURIComponent(url) };
  let service = await createCivitaiCurate(options);
  const poison = value => Array.isArray(value) ? value.map(poison) : value && typeof value === 'object'
    ? { ...Object.fromEntries(Object.entries(value).map(([key, item]) => [key, poison(item)])), apiKey: secret, path: dataDir,
      previewUrl: `https://signed.example/image?token=${secret}`, coverImageUrl: secret, downloadUrl: secret, raw: { secret }, meta: { apiKey: secret }, error: secret }
    : value;
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://127.0.0.1'), body = raw ? JSON.parse(raw) : undefined;
    state.requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, marker: req.headers['x-awiw-request'] });
    const controller = new AbortController(); res.once('close', () => { if (!res.writableEnded) { controller.abort(); state.disconnected.resolve(); } });
    const json = (data, status = 200) => { if (res.destroyed) return; res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    try {
      const result = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body, signal: controller.signal });
      if (!result) return json({ error: secret }, 404);
      if (state.failRegisterReply && req.method === 'POST' && url.pathname.endsWith('/register')) {
        state.failRegisterReply = false; res.setHeader('Connection', 'close'); return json({ error: { message: secret, path: dataDir } }, 502);
      }
      if (state.holdRemoveReply && req.method === 'DELETE') { state.holdRemoveReply = false; state.removed.resolve(result.data); return; }
      json(state.poison ? poison(result.data) : result.data, result.status ?? 200);
    } catch (error) { json({ error: { message: error.message, apiKey: secret, path: dataDir } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => {
    state.hold?.release.resolve(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close();
    const child = relative(await realpath(tmpdir()), dataDir); assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(dataDir, { recursive: true, force: true });
  });
  return { state, dataDir, url: `http://127.0.0.1:${server.address().port}`, get service() { return service; },
    async reopen(change) { await service.close(); if (change) await change(join(dataDir, 'civitai-collections.json')); service = await createCivitaiCurate(options); } };
}

async function connect(t, url, flags = [], mode = 'legacy') {
  const client = new Client({ name: 'awiw-collection-protocol-fixture', version: '1' }, { versionNegotiation: { mode } });
  const errors = []; client.onerror = error => errors.push(error);
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, '--timeout-ms', '10000', ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += chunk; }); t.after(async () => client.close()); await client.connect(transport);
  const call = (name, args = {}, options) => client.callTool({ name: 'awiw_civitai_curate_' + name, arguments: args }, options);
  const data = async (name, args) => { const result = await call(name, args); assert.notEqual(result.isError, true, JSON.stringify(result)); return result.structuredContent.data; };
  return { client, call, data, errors, stderr: () => stderr };
}
function assertPublic(value) { assert.doesNotMatch(JSON.stringify(value), /collection-protocol-fixture-secret|signed\.example|awiw-mcp-collection-|"(?:path|previewUrl|coverImageUrl|downloadUrl|apiKey|raw|meta|error|warning)":/); }
function assertError(result, status) { assert.equal(result.isError, true); assert.equal(result.structuredContent.error.status, status); assert.doesNotMatch(JSON.stringify(result), /collection-protocol-fixture-secret|awiw-mcp-collection-/); }

for (const flags of [[], otherFlags]) {
  test(`collection registration mutations require Curate write with ${flags.join(' ') || 'default scopes'}`, { timeout: 20000 }, async t => {
    const f = await fixture(t), { client, call } = await connect(t, f.url, flags), tools = (await client.listTools()).tools;
    assert.equal(tools.length, flags.length ? 101 : 81); assert.equal(f.state.requests.length, 0); assert.equal(f.state.calls.length, 0);
    for (const name of reads) assert.ok(tools.some(tool => tool.name === 'awiw_civitai_curate_' + name));
    for (const name of writes) { assert.equal(tools.some(tool => tool.name === 'awiw_civitai_curate_' + name), false);
      await call(name, { collectionId: 9, revision: 1 }).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /tool|found|available/i)); }
    assert.equal(f.state.requests.length, 0); assert.equal(f.state.calls.length, 0); assert.deepEqual((await f.service.operations.listCollections()).items, []);
  });
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`collection registration, pagination, cache and atomic revisions persist through ${era} official SDK stdio`, { timeout: 30000 }, async t => {
    const f = await fixture(t), { client, call, data, errors, stderr } = await connect(t, f.url, ['--allow-curate-write'], mode);
    assert.equal(client.getProtocolEra(), era); const tools = (await client.listTools()).tools; assert.equal(tools.length, 88);
    for (const name of writes) { const tool = tools.find(tool => tool.name === 'awiw_civitai_curate_' + name); assert.ok(tool); assert.equal(tool.inputSchema.additionalProperties, false); assert.equal(tool.annotations.readOnlyHint, false); }
    assert.equal(tools.some(tool => tool.name === 'awiw_civitai_download_start'), false); assert.equal(f.state.requests.length, 0); assert.equal(f.state.calls.length, 0);
    const registered = await data('collection_register', { collectionId: 9 }); assert.equal(registered.collection.id, 9); assert.equal(registered.collection.revision, 1); assertPublic(registered);
    const listed = await data('collections_list', { q: 'Fixture', limit: 1 }); assert.equal(listed.total, 1); assert.equal(listed.items[0].id, 9); assertPublic(listed);
    const detail = await data('collection_get', { collectionId: 9 }); assert.equal(detail.collection.description, 'Fixture collection description'); assert.match(detail.collection.pageUrl, /^https:\/\/civitai\.com\/collections\/9$/); assertPublic(detail);
    const first = await data('collection_query', { collectionId: 9, limit: 1 }); assert.equal(first.items[0].id, 1); assert.equal(first.collectionId, 9); assert.ok(first.nextCursor); assert.equal(Object.hasOwn(first.items[0], 'prompt'), false); assertPublic(first);
    const calls = f.state.calls.length, cached = await data('collection_cache_get', { collectionId: 9, limit: 1 }); assert.equal(cached.result.items[0].id, 1); assert.equal(cached.result.cached, true); assert.equal(cached.result.nextCursor, null); assert.equal(f.state.calls.length, calls); assertPublic(cached);
    const automatic = await data('collection_query', { collectionId: 9, limit: 1 }); assert.equal(automatic.cached, true); assert.equal(f.state.calls.length, calls);
    const second = await data('collection_query', { collectionId: 9, limit: 1, cursor: first.nextCursor }); assert.equal(second.items[0].id, 2); assert.equal(second.nextCursor, null); assertPublic(second);
    assertError(await call('collection_query', { collectionId: 9, limit: 1, cursor: first.nextCursor }), 409);
    await f.reopen(); assert.equal((await data('collection_get', { collectionId: 9 })).collection.revision, 1); assert.equal((await data('collection_cache_get', { collectionId: 9 })).result.items[0].id, 1); assert.equal(f.state.calls.length, calls + 1);
    const refreshed = await data('collection_register', { collectionId: 9 }); assert.equal(refreshed.collection.revision, 2); assert.equal(refreshed.collection.registeredAt, registered.collection.registeredAt); assert.equal((await data('collections_list')).total, 1);
    assertError(await call('collection_unregister', { collectionId: 9, revision: 1 }), 409); assert.equal((await data('collection_get', { collectionId: 9 })).collection.revision, 2);
    const beforeRemove = f.state.calls.length; assert.deepEqual(await data('collection_unregister', { collectionId: 9, revision: 2 }), { removed: true, id: 9 }); assert.equal(f.state.calls.length, beforeRemove);
    assertError(await call('collection_get', { collectionId: 9 }), 404); await f.reopen(); assert.equal((await data('collections_list')).total, 0);
    assert.ok(f.state.requests.every(request => request.marker === '1' && request.query.view === 'summary')); assert.deepEqual(errors, []); assert.equal(stderr(), '');
  });
}

test('collection search cursors bind query, sorting, ratings and provider continuation', { timeout: 20000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  const popular = await data('collections_search'); assert.equal(popular.items.length, 1); assert.equal(popular.scannedCount, 3); assert.equal(popular.limitedPagination, true); assert.equal(popular.nextCursor, null); assertPublic(popular);
  const first = await data('collections_search', { query: 'fixture', sort: 'Newest' }); assert.ok(first.nextCursor); assert.equal(first.limitedPagination, false);
  assertError(await call('collections_search', { query: 'changed', sort: 'Newest', cursor: first.nextCursor }), 409);
  await call('collections_search', { query: 'fixture', sort: 'Most Followers', cursor: first.nextCursor })
    .then(result => assert.equal(result.isError, true), error => assert.match(error.message, /invalid|argument|schema|validation/i));
  const second = await data('collections_search', { query: 'fixture', sort: 'Newest', cursor: first.nextCursor }); assert.equal(second.items[0].id, 12); assert.equal(second.nextCursor, null); assertPublic(second);
  assertError(await call('collections_search', { query: 'fixture', sort: 'Newest', cursor: first.nextCursor }), 409);
  const fresh = await data('collections_search', { sort: 'Newest' }); f.state.prefs = { configured: true, mask: 2, revision: 2 };
  assertError(await call('collections_search', { sort: 'Newest', cursor: fresh.nextCursor }), 409);
  assert.ok(f.state.calls.some(call => /cursor=search-provider-next/.test(call.path))); assert.equal((await data('collections_list')).total, 0);
});

test('collection strict schemas reject raw URLs, policy overrides, job options and stale-free deletes before HTTP', { timeout: 20000 }, async t => {
  const f = await fixture(t), { client, call } = await connect(t, f.url, [...otherFlags, '--allow-curate-write']); assert.equal((await client.listTools()).tools.length, 108);
  for (const [name, args] of [
    ['collections_list', { limit: 101 }], ['collections_list', { q: 'q'.repeat(101) }], ['collection_get', { collectionId: '9' }], ['collection_get', { collectionId: 2147483648 }],
    ['collections_search', { query: '', limit: 1 }], ['collections_search', { sort: 'Oldest' }], ['collections_search', { cursor: 'provider-next' }], ['collections_search', { mature: true }],
    ['collection_query', { collectionId: 9, limit: 51 }], ['collection_query', { collectionId: 9, includePrompts: 'true' }], ['collection_query', { collectionId: 9, background: true }], ['collection_query', { collectionId: 9, cursor: 'curate_' + randomUUID() }],
    ['collection_cache_get', { collectionId: 9, offset: -1 }], ['collection_register', { collectionId: 0 }], ['collection_register', { identity: 'https://civitai.com/collections/9' }],
    ['collection_register', { collectionId: 9, apiKey: secret }], ['collection_unregister', { collectionId: 9 }], ['collection_unregister', { collectionId: 9, revision: 0 }], ['collection_unregister', { collectionId: 9, revision: 1, force: true }],
  ]) {
    const before = f.state.requests.length; await call(name, args).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /invalid|argument|schema|validation/i));
    assert.equal(f.state.requests.length, before, 'invalid input never reaches the collection owner');
  }
  assert.equal(f.state.calls.length, 0); assert.deepEqual((await f.service.operations.listCollections()).items, []);
});

test('collection summaries retain fifty images within the byte cap and prompts require explicit opt-in', { timeout: 25000 }, async t => {
  const f = await fixture(t); await f.service.operations.registerCollection({ identity: 9 }); const { call, data } = await connect(t, f.url);
  f.state.poison = true; f.state.pageCount = 50; f.state.prompt = 'p'.repeat(5000); f.state.negativePrompt = 'n'.repeat(5000);
  assertPublic(await data('collections_list')); assertPublic(await data('collection_get', { collectionId: 9 })); assertPublic(await data('collections_search'));
  const omitted = await data('collection_query', { collectionId: 9, limit: 50, refresh: true }); assert.equal(omitted.items.length, 50); assert.equal(Object.hasOwn(omitted.items[0], 'prompt'), false); assertPublic(omitted);
  const result = await call('collection_query', { collectionId: 9, limit: 50, includePrompts: true }); assert.notEqual(result.isError, true, JSON.stringify(result));
  const page = result.structuredContent.data; assert.equal(page.items.length, 50); assert.ok(Buffer.byteLength(JSON.stringify(result.structuredContent)) < 512000);
  assert.equal(page.items[0].promptTruncated, true); assert.equal(page.items[0].negativePromptTruncated, true); assert.ok(page.items[0].prompt.length <= 2048); assert.equal(page.items[0].resourcesTruncated, true); assertPublic(page);
  const before = f.state.calls.length, cache = await data('collection_cache_get', { collectionId: 9, offset: 49, limit: 1, includePrompts: true });
  assert.equal(cache.total, 50); assert.equal(cache.result.items[0].id, 50); assert.equal(cache.result.nextCursor, null); assert.equal(cache.hasMore, false); assertPublic(cache); assert.equal(f.state.calls.length, before);
});

test('collection source overreturns reject summary publication while legacy pages remain explicitly cache-pageable', { timeout: 20000 }, async t => {
  const f = await fixture(t); await f.service.operations.registerCollection({ identity: 9 }); const { call, data } = await connect(t, f.url);
  f.state.overreturn = true; assertError(await call('collection_query', { collectionId: 9, limit: 1, refresh: true }), 502); assert.equal((await data('collection_cache_get', { collectionId: 9 })).result, null);
  f.state.overreturn = false; f.state.pageCount = 200;
  const raw = await f.service.operations.queryCollection({ collectionId: 9, limit: 50, refresh: true }); assert.equal(raw.items.length, 200);
  const before = f.state.calls.length, page = await data('collection_cache_get', { collectionId: 9, offset: 150, limit: 50 });
  assert.equal(page.total, 200); assert.equal(page.result.items.length, 50); assert.equal(page.result.items[0].id, 151); assert.equal(page.result.items.at(-1).id, 200); assert.equal(page.hasMore, false); assert.equal(page.result.nextCursor, null); assertPublic(page); assert.equal(f.state.calls.length, before);
  assertError(await call('collection_query', { collectionId: 9, limit: 50 }), 502);
});

test('collection legacy rows read revision one and can be refreshed and guarded without changing raw UI deletes', { timeout: 20000 }, async t => {
  const f = await fixture(t); await f.service.operations.registerCollection({ identity: 9 }); const { data } = await connect(t, f.url, ['--allow-curate-write']);
  await f.reopen(async file => { const saved = JSON.parse(await readFile(file, 'utf8')); delete saved.items[0].revision; await writeFile(file, JSON.stringify(saved)); });
  assert.equal((await data('collection_get', { collectionId: 9 })).collection.revision, 1);
  assert.equal((await data('collection_register', { collectionId: 9 })).collection.revision, 2);
  await f.service.operations.unregisterCollection({ collectionId: 9 }); assert.equal((await data('collections_list')).total, 0);
});

test('collection ratings gate provider reads and bind cached pages and image cursors', { timeout: 20000 }, async t => {
  const f = await fixture(t); await f.service.operations.registerCollection({ identity: 9 }); await f.service.operations.registerCollection({ identity: 12 }); const { call, data } = await connect(t, f.url);
  const first = await data('collection_query', { collectionId: 9, limit: 1 }); assertError(await call('collection_query', { collectionId: 12, limit: 1, cursor: first.nextCursor }), 409);
  const before = f.state.calls.length; f.state.prefs = { configured: true, mask: 2, revision: 2 };
  assert.equal((await data('collection_cache_get', { collectionId: 9 })).result, null); assertError(await call('collection_query', { collectionId: 9, limit: 1, cursor: first.nextCursor }), 409);
  f.state.prefs = { configured: false, mask: 0, revision: 3 };
  for (const [name, args] of [['collections_search', {}], ['collection_query', { collectionId: 9 }], ['collection_cache_get', { collectionId: 9 }]]) assertError(await call(name, args), 428);
  assert.equal(f.state.calls.length, before); assert.equal((await data('collections_list')).total, 2); assert.equal((await data('collection_get', { collectionId: 9 })).collection.id, 9);
});

test('collection provider fallback remains stale and foreground cancellation stops late publication', { timeout: 25000 }, async t => {
  const f = await fixture(t); await f.service.operations.registerCollection({ identity: 9 }); const { call, data, errors } = await connect(t, f.url);
  await data('collection_query', { collectionId: 9, limit: 1 }); f.state.failProvider = true;
  const stale = await data('collection_query', { collectionId: 9, limit: 1, refresh: true }); assert.equal(stale.stale, true); assert.equal(stale.cached, true); assert.equal(stale.errorStatus, 403); assert.equal(stale.hasError, true); assertPublic(stale);
  f.state.failProvider = false; const waiting = gate(); f.state.hold = waiting;
  const controller = new AbortController(), pending = call('collection_query', { collectionId: 9, limit: 1, refresh: true }, { signal: controller.signal });
  const rejected = assert.rejects(pending, /cancel|abort|stop waiting/i); await waiting.entered.promise; controller.abort('stop waiting'); await rejected; await waiting.aborted.promise; waiting.release.resolve(); f.state.hold = null; await f.state.disconnected.promise;
  const cache = await data('collection_cache_get', { collectionId: 9 }); assert.equal(cache.result.stale, false); assert.equal(cache.result.items[0].id, 1); assert.deepEqual(errors, []);
});

test('collection unregister during a foreground query cannot publish late images or restore registration', { timeout: 25000 }, async t => {
  const f = await fixture(t), { data, call } = await connect(t, f.url, ['--allow-curate-write']); await data('collection_register', { collectionId: 9 });
  const waiting = gate(); f.state.hold = waiting; const pending = call('collection_query', { collectionId: 9, limit: 1 }); await waiting.entered.promise;
  assert.equal((await data('collection_unregister', { collectionId: 9, revision: 1 })).removed, true); waiting.release.resolve(); f.state.hold = null; assertError(await pending, 409);
  await f.reopen(); assert.equal((await data('collections_list')).total, 0); await data('collection_register', { collectionId: 9 }); assert.equal((await data('collection_cache_get', { collectionId: 9 })).result, null);
});

test('collection lost registration replies and canceled remove waits recover durable state without write replay', { timeout: 25000 }, async t => {
  const f = await fixture(t), { data, call } = await connect(t, f.url, ['--allow-curate-write']); f.state.failRegisterReply = true;
  assertError(await call('collection_register', { collectionId: 9 }), 502); const recovered = await data('collection_get', { collectionId: 9 }); assert.equal(recovered.collection.revision, 1);
  assert.equal(f.state.requests.filter(request => request.path.endsWith('/register')).length, 1); assert.equal(f.state.calls.length, 1);
  f.state.holdRemoveReply = true; const controller = new AbortController(), pending = call('collection_unregister', { collectionId: 9, revision: 1 }, { signal: controller.signal });
  const rejected = assert.rejects(pending, /cancel|abort|stop waiting/i); assert.equal((await f.state.removed.promise).removed, true); controller.abort('stop waiting'); await rejected; await f.state.disconnected.promise;
  assertError(await call('collection_get', { collectionId: 9 }), 404); await f.reopen(); assert.equal((await data('collections_list')).total, 0);
  assert.equal(f.state.requests.filter(request => request.method === 'DELETE').length, 1); assert.equal(f.state.calls.length, 1);
});
