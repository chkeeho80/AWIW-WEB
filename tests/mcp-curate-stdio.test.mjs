import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { mkdtemp, readFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createCivitaiCurate } from '../backend/civitai-curate.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const reads = ['feeds_list', 'feed_get', 'catalog_get', 'creators_search', 'resources_find', 'feed_query', 'feed_cache_get'];
const writes = ['feed_create', 'feed_update', 'feed_favorite_set', 'feed_creator_add', 'feed_remove'];
const otherFlags = ['--allow-workflow-write', '--allow-execution', '--allow-task-control', '--allow-runtime-control', '--allow-settings-write', '--allow-model-downloads', '--allow-civitai-downloads'];
const secret = 'curate-protocol-fixture-secret';
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const gate = () => ({ entered: deferred(), release: deferred(), aborted: deferred() });
const rules = { creators: [{ username: 'artist', userId: 1 }], resources: [{ kind: 'version', modelId: 10, modelVersionId: 11 }],
  baseModels: ['Pony'], includeTerms: ['coast'], excludeTerms: ['blocked'], sort: 'Newest', period: 'AllTime' };

// Only this temporary Curate library and intercepted provider are used. The
// actual owner, HTTP adapter and official SDK stdio process remain in the loop.
async function fixture(t) {
  const dataDir = await realpath(await mkdtemp(join(tmpdir(), 'awiw-mcp-curate-')));
  const state = { calls: [], requests: [], prefs: { configured: true, mask: 1, revision: 1 }, hold: null,
    failProvider: false, failCreateReply: false, poison: false, prompt: 'fixture coast', resourceName: 'Fixture model', closedRequests: deferred() };
  const image = (id, level = 1) => ({ id, type: 'image', nsfwLevel: level, createdAt: `2026-09-30T12:00:0${3 - id}Z`,
    url: `https://image.civitai.com/${id}/fixture.jpg?token=${secret}`, username: 'artist', width: 512, height: 768, baseModel: 'Pony',
    apiKey: secret, path: dataDir, meta: { prompt: state.prompt, negativePrompt: 'fixture negative', seed: 123, steps: 20, cfgScale: 7,
      sampler: 'Euler', apiKey: secret, path: dataDir, resources: [{ modelId: 10, modelVersionId: 11, name: state.resourceName, type: 'LoRA', downloadUrl: secret }] } });
  const version = { id: 11, modelId: 10, modelName: 'Fixture model', name: 'v1', type: 'LoRA', baseModel: 'Pony', creator: 'artist',
    apiKey: secret, path: dataDir, downloadUrl: `https://signed.example/model?token=${secret}` };
  async function record(value, options = {}) {
    state.calls.push({ ...value, signal: options.signal });
    const waiting = state.hold;
    if (waiting) {
      options.signal?.addEventListener('abort', () => waiting.aborted.resolve(), { once: true });
      waiting.entered.resolve(); await waiting.release.promise;
    }
    if (state.failProvider) throw Object.assign(new Error(`authorization Bearer ${secret} at ${dataDir}`), { statusCode: 403 });
  }
  const client = {
    async request(path, options) {
      await record({ path }, options);
      if (path === '/api/v1/enums') return { BaseModel: ['Pony', 'SDXL 1.0'], apiKey: secret };
      if (path.startsWith('/api/v1/users?')) return { items: [{ id: 1, username: 'artist', apiKey: secret, path: dataDir }] };
      if (path.startsWith('/api/v1/images?')) return { items: [image(1), image(2), image(3, 8)], metadata: {}, apiKey: secret };
      throw new Error('Unexpected fixture provider path: ' + path);
    },
    async search(input, options) { await record({ input }, options); return { items: [{ id: 10, name: 'Fixture model', type: 'LoRA', creator: 'artist', versions: [version], apiKey: secret }] }; },
    async resolve(identity, options) { await record({ identity }, options); return { versions: [version], apiKey: secret }; },
  };
  const options = { dataDir, client, getContentRatings: () => state.prefs };
  let service = await createCivitaiCurate(options);
  const poison = value => Array.isArray(value) ? value.map(poison) : value && typeof value === 'object'
    ? { ...Object.fromEntries(Object.entries(value).map(([key, item]) => [key, poison(item)])), apiKey: secret, path: dataDir,
      previewUrl: `https://signed.example/image?token=${secret}`, downloadUrl: secret, raw: { secret }, meta: { apiKey: secret }, error: secret }
    : value;
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://127.0.0.1'), body = raw ? JSON.parse(raw) : undefined;
    state.requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, marker: req.headers['x-awiw-request'] });
    const controller = new AbortController();
    res.once('close', () => { if (!res.writableEnded) { controller.abort(); state.closedRequests.resolve(); } });
    const json = (data, status = 200) => { if (res.destroyed) return; res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    try {
      const result = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body, signal: controller.signal });
      if (!result) return json({ error: secret }, 404);
      if (state.failCreateReply && req.method === 'POST' && url.pathname.endsWith('/feeds') && !body.id) {
        // The committed-write failure is explicit. Close this error connection
        // so error-body cancellation cannot race the independent recovery read.
        state.failCreateReply = false; res.setHeader('Connection', 'close');
        return json({ error: { message: secret, path: dataDir } }, 502);
      }
      json(state.poison ? poison(result.data) : result.data, result.status ?? 200);
    } catch (error) { json({ error: { message: error.message, apiKey: secret, path: dataDir } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => {
    state.hold?.release.resolve(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close();
    const child = relative(await realpath(tmpdir()), dataDir); assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(dataDir, { recursive: true, force: true });
  });
  return { dataDir, state, url: `http://127.0.0.1:${server.address().port}`, get service() { return service; },
    async reopen() { await service.close(); service = await createCivitaiCurate(options); } };
}

async function connect(t, url, flags = [], mode = 'legacy') {
  const client = new Client({ name: 'awiw-curate-protocol-fixture', version: '1' }, { versionNegotiation: { mode } });
  const errors = []; client.onerror = error => errors.push(error);
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, '--timeout-ms', '10000', ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += chunk; });
  t.after(async () => client.close()); await client.connect(transport);
  const call = (name, args = {}, options) => client.callTool({ name: 'awiw_civitai_curate_' + name, arguments: args }, options);
  const data = async (name, args) => { const result = await call(name, args); assert.notEqual(result.isError, true, JSON.stringify(result)); return result.structuredContent.data; };
  return { client, call, data, errors, stderr: () => stderr };
}
function assertPublic(value) {
  assert.doesNotMatch(JSON.stringify(value), /curate-protocol-fixture-secret|signed\.example|awiw-mcp-curate-|"(?:path|previewUrl|downloadUrl|apiKey|raw|meta|error|warning)":/);
}
function assertError(result, status) { assert.equal(result.isError, true); assert.equal(result.structuredContent.error.status, status); assert.doesNotMatch(JSON.stringify(result), /curate-protocol-fixture-secret|awiw-mcp-curate-/); }

for (const flags of [[], otherFlags]) {
  test(`Curate saved-feed mutations are absent with ${flags.join(' ') || 'default scopes'}`, { timeout: 20000 }, async t => {
    const f = await fixture(t), { client, call } = await connect(t, f.url, flags), tools = (await client.listTools()).tools;
    assert.equal(tools.length, flags.length ? 101 : 81); assert.equal(f.state.requests.length, 0); assert.equal(f.state.calls.length, 0);
    for (const name of reads) assert.ok(tools.some(tool => tool.name === 'awiw_civitai_curate_' + name));
    for (const name of writes) {
      assert.equal(tools.some(tool => tool.name === 'awiw_civitai_curate_' + name), false);
      await call(name, { feedId: 'feed_' + randomUUID(), revision: 1, name: 'No write', rules: {} })
        .then(result => assert.equal(result.isError, true), error => assert.match(error.message, /tool|found|available/i));
    }
    assert.equal(f.state.requests.length, 0); assert.equal(f.state.calls.length, 0); assert.deepEqual((await f.service.operations.listFeeds()).items, []);
  });
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`Curate rules, cache, revision guards and persistence use the actual owner through ${era} SDK stdio`, { timeout: 30000 }, async t => {
    const f = await fixture(t), { client, call, data, errors, stderr } = await connect(t, f.url, ['--allow-curate-write'], mode);
    assert.equal(client.getProtocolEra(), era);
    const tools = (await client.listTools()).tools; assert.equal(tools.length, 88);
    for (const name of writes) { const tool = tools.find(tool => tool.name === 'awiw_civitai_curate_' + name); assert.ok(tool); assert.equal(tool.inputSchema.additionalProperties, false); assert.equal(tool.annotations.readOnlyHint, false); }
    for (const name of ['awiw_workflow_submit', 'awiw_task_control', 'awiw_runtime_start', 'awiw_settings_civitai_update', 'awiw_model_hub_download_start', 'awiw_civitai_download_start']) assert.equal(tools.some(tool => tool.name === name), false);
    assert.equal(f.state.requests.length, 0); assert.equal(f.state.calls.length, 0);
    const created = await data('feed_create', { name: '해변 reference', rules }); const id = created.feed.id;
    assert.equal(created.feed.name, '해변 reference'); assert.equal(created.feed.revision, 1); assert.equal(created.feed.rules.creators[0].username, 'artist'); assertPublic(created);
    assert.equal(f.state.calls.length, 0); assert.equal((await data('feeds_list')).selectedId, null);
    const marked = await data('feed_favorite_set', { feedId: id, favorite: true }); assert.equal(marked.feed.favorite, true); assert.equal(marked.feed.revision, 1);
    const added = await data('feed_creator_add', { feedId: id, username: 'second', userId: 2 }); assert.equal(added.added, true); assert.equal(added.feed.revision, 2);
    const duplicate = await data('feed_creator_add', { feedId: id, username: 'SECOND', userId: 2 }); assert.equal(duplicate.added, false); assert.equal(duplicate.feed.revision, 2);
    const listed = await data('feeds_list', { q: 'reference', favorite: true, limit: 1 }); assert.equal(listed.total, 1); assert.equal(listed.items[0].id, id); assert.equal(Object.hasOwn(listed.items[0], 'rules'), false); assertPublic(listed);
    const first = await data('feed_query', { feedId: id, limit: 1 }); assert.equal(first.items.length, 1); assert.equal(first.items[0].id, 1); assert.equal(first.feedRevision, 2); assert.ok(first.nextCursor);
    assert.equal(Object.hasOwn(first.items[0], 'prompt'), false); assert.equal(first.items[0].hasPrompt, true); assertPublic(first);
    const beforeCache = f.state.calls.length, cached = await data('feed_cache_get', { feedId: id, limit: 1 });
    assert.equal(cached.result.items[0].id, 1); assert.equal(cached.result.nextCursor, null); assert.equal(cached.result.cached, true); assert.equal(f.state.calls.length, beforeCache); assertPublic(cached);
    const second = await data('feed_query', { feedId: id, cursor: first.nextCursor, limit: 1 }); assert.equal(second.items[0].id, 2); assertPublic(second);
    assertError(await call('feed_query', { feedId: id, cursor: first.nextCursor, limit: 1 }), 409);
    const current = await data('feed_get', { feedId: id }); assert.equal(current.feed.revision, 2); assert.equal(current.feed.rules.creators.length, 2); assertPublic(current);
    assertError(await call('feed_update', { feedId: id, revision: 1, name: 'Stale write', rules: {} }), 409);
    const updated = await data('feed_update', { feedId: id, revision: 2, name: 'Updated reference', rules: { ...rules, creators: [] } });
    assert.equal(updated.feed.revision, 3); assert.deepEqual(updated.feed.rules.creators, []); assert.equal(updated.feed.favorite, true);
    assert.equal((await data('feed_cache_get', { feedId: id })).result, null);
    if (second.nextCursor) assertError(await call('feed_query', { feedId: id, cursor: second.nextCursor, limit: 1 }), 409);
    await f.reopen(); const reopened = await data('feed_get', { feedId: id }); assert.equal(reopened.feed.name, 'Updated reference'); assert.equal(reopened.feed.revision, 3); assert.equal(reopened.feed.favorite, true);
    const disk = JSON.parse(await readFile(join(f.dataDir, 'civitai-curate.json'), 'utf8')); assert.equal(disk.feeds[0].revision, 3); assert.equal(disk.feeds[0].name, reopened.feed.name);
    await f.service.operations.selectFeed({ id });
    assertError(await call('feed_remove', { feedId: id, revision: 2 }), 409); assert.equal((await data('feed_get', { feedId: id })).feed.revision, 3);
    assert.equal((await data('feed_remove', { feedId: id, revision: 3 })).removed, true); assert.equal((await data('feeds_list')).selectedId, null);
    assertError(await call('feed_get', { feedId: id }), 404); await f.reopen(); assert.equal((await data('feeds_list')).total, 0);
    assert.ok(f.state.requests.every(request => request.marker === '1' && request.query.view === 'summary'));
    assert.equal(f.state.requests.some(request => /selection|collections|queries\//.test(request.path)), false);
    assert.ok(f.state.calls.some(call => /browsingLevel=1/.test(call.path || ''))); assert.deepEqual(errors, []); assert.equal(stderr(), '');
  });
}

test('Curate summaries bound metadata, omit prompts by default and strip hostile HTTP fields', { timeout: 20000 }, async t => {
  const f = await fixture(t), feed = await f.service.operations.saveFeed({ name: 'Read fixture', rules: {} }), { data } = await connect(t, f.url);
  f.state.poison = true; f.state.prompt = 'coast ' + 'p'.repeat(5000); f.state.resourceName = 'r'.repeat(104);
  for (const [name, args] of [['feeds_list', {}], ['feed_get', { feedId: feed.id }], ['catalog_get', {}], ['creators_search', { query: '@artist' }], ['resources_find', { identity: 'version:11' }]]) assertPublic(await data(name, args));
  const catalog = await data('catalog_get'); assert.deepEqual(catalog.baseModels, ['Pony', 'SDXL 1.0']); assert.equal(catalog.baseModelCount, 2);
  const resource = await data('resources_find', { identity: 'Fixture model' }); assert.equal(resource.items[0].modelId, 10); assert.equal(resource.items[0].versions[0].modelVersionId, 11);
  const page = await data('feed_query', { feedId: feed.id, limit: 50 }); assert.equal(page.items.length, 2); assertPublic(page);
  assert.ok(page.items.every(item => !Object.hasOwn(item, 'prompt') && !Object.hasOwn(item, 'negativePrompt')));
  assert.equal(page.items[0].hasPrompt, true); assert.equal(page.items[0].resources[0].versionId, 11); assert.match(page.items[0].pageUrl, /^https:\/\/civitai\.com\/images\/1$/);
  assert.ok(page.items[0].resources[0].name.length <= 96); assert.equal(page.items[0].resourcesTruncated, true);
  const before = f.state.calls.length, cached = await data('feed_cache_get', { feedId: feed.id, offset: 1, limit: 1, includePrompts: true });
  assert.equal(cached.total, 2); assert.equal(cached.result.items.length, 1); assert.equal(cached.result.items[0].id, 2); assert.equal(cached.result.nextCursor, null);
  assert.ok(cached.result.items[0].prompt.length <= 2048); assert.equal(cached.result.items[0].promptTruncated, true); assert.equal(cached.result.items[0].negativePrompt, 'fixture negative');
  assertPublic(cached); assert.equal(f.state.calls.length, before);
  const opted = await data('feed_query', { feedId: feed.id, limit: 1, includePrompts: true }); assert.match(opted.items[0].prompt, /^coast /); assert.equal(opted.items[0].promptTruncated, true); assertPublic(opted);
});

test('Curate strict schemas reject manual queries, raw state and unsafe rules before HTTP', { timeout: 20000 }, async t => {
  const f = await fixture(t), { client, call } = await connect(t, f.url, [...otherFlags, '--allow-curate-write']); assert.equal((await client.listTools()).tools.length, 108);
  const id = 'feed_' + randomUUID();
  for (const [name, args] of [
    ['feeds_list', { limit: 101 }], ['feeds_list', { offset: -1 }], ['feeds_list', { favorite: 'true' }], ['feed_get', { feedId: '../feeds' }],
    ['catalog_get', { url: 'https://example.com/provider' }], ['creators_search', { query: 'space user' }], ['resources_find', { identity: 'version:11', apiKey: secret }],
    ['feed_query', { rules: {} }], ['feed_query', { feedId: id, mature: true }], ['feed_query', { feedId: id, background: true }], ['feed_query', { feedId: id, limit: 51 }],
    ['feed_query', { feedId: id, cursor: 'provider-cursor' }], ['feed_cache_get', { feedId: id, includePrompts: 'true' }],
    ['feed_create', { name: 'Bad', rules: {}, favorite: true }], ['feed_create', { name: 'Bad', rules: { endpoint: 'https://example.com' } }],
    ['feed_create', { name: 'Bad', rules: { creators: [{ username: 'artist', token: secret }] } }],
    ['feed_create', { name: 'Bad', rules: { resources: [{ kind: 'version', modelVersionId: 0 }] } }],
    ['feed_create', { name: 'Bad', rules: { creators: Array.from({ length: 9 }, (_, i) => ({ username: 'artist' + i })) } }],
    ['feed_create', { name: 'Bad', rules: { includeTerms: ['a'.repeat(97)] } }], ['feed_create', { name: 'Bad', rules: { sort: 'Most Downloaded' } }],
    ['feed_update', { feedId: id, name: 'Missing revision', rules: {} }], ['feed_remove', { feedId: id }], ['feed_remove', { feedId: id, revision: 0 }],
    ['feed_favorite_set', { feedId: id, favorite: 1 }], ['feed_creator_add', { feedId: id, username: 'artist', userId: 0 }],
  ]) {
    const before = f.state.requests.length;
    await call(name, args).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /invalid|argument|schema|validation/i));
    assert.equal(f.state.requests.length, before, 'invalid input never reaches the Curate owner');
  }
  assert.equal(f.state.calls.length, 0); assert.deepEqual((await f.service.operations.listFeeds()).items, []);
});

test('Curate content ratings gate query/cache/resource calls and invalidate a previous cache', { timeout: 20000 }, async t => {
  const f = await fixture(t), feed = await f.service.operations.saveFeed({ name: 'Rating fixture', rules: {} }), { call, data } = await connect(t, f.url);
  await data('feed_query', { feedId: feed.id, limit: 1 }); const before = f.state.calls.length;
  f.state.prefs = { configured: true, mask: 2, revision: 2 }; assert.equal((await data('feed_cache_get', { feedId: feed.id })).result, null);
  f.state.prefs = { configured: false, mask: 0, revision: 3 };
  for (const [name, args] of [['feed_query', { feedId: feed.id }], ['feed_cache_get', { feedId: feed.id }], ['resources_find', { identity: 'version:11' }]]) assertError(await call(name, args), 428);
  assert.equal(f.state.calls.length, before); assert.equal((await data('feeds_list')).total, 1);
});

test('Curate provider fallback stays explicitly stale and never exposes raw provider errors', { timeout: 20000 }, async t => {
  const f = await fixture(t), feed = await f.service.operations.saveFeed({ name: 'Cached fixture', rules: {} }), { call, data } = await connect(t, f.url);
  await data('catalog_get'); await data('feed_query', { feedId: feed.id, limit: 1 }); f.state.failProvider = true;
  const stale = await data('feed_query', { feedId: feed.id, limit: 1, refresh: true }); assert.equal(stale.stale, true); assert.equal(stale.hasError, true); assert.equal(stale.nextCursor, null); assertPublic(stale);
  const catalog = await data('catalog_get'); assert.equal(catalog.stale, true); assert.equal(catalog.hasError, true); assert.deepEqual(catalog.baseModels, ['Pony', 'SDXL 1.0']); assertPublic(catalog);
  const fresh = await f.service.operations.saveFeed({ name: 'No cache', rules: {} }); assertError(await call('feed_query', { feedId: fresh.id, refresh: true }), 403);
});

test('Curate foreground cancellation reaches the provider and does not publish a late cache', { timeout: 25000 }, async t => {
  const f = await fixture(t), feed = await f.service.operations.saveFeed({ name: 'Cancel fixture', rules: {} }), { call, data, errors } = await connect(t, f.url);
  const waiting = gate(); f.state.hold = waiting;
  const controller = new AbortController(), pending = call('feed_query', { feedId: feed.id, limit: 1 }, { signal: controller.signal });
  const rejected = assert.rejects(pending, /cancel|abort|stop waiting/i); await waiting.entered.promise; controller.abort('stop waiting'); await rejected;
  await waiting.aborted.promise; waiting.release.resolve(); f.state.hold = null; await f.state.closedRequests.promise;
  assert.equal((await data('feed_cache_get', { feedId: feed.id })).result, null); assert.equal((await data('feed_get', { feedId: feed.id })).feed.revision, 1);
  assert.equal(f.state.calls.length, 1); assert.deepEqual(errors, []); assert.equal(f.state.requests.some(request => /queries\//.test(request.path)), false);
});

for (const change of ['rules', 'ratings']) {
  test(`Curate ${change} changes reject an in-flight foreground page rather than returning its old cache`, { timeout: 25000 }, async t => {
    const f = await fixture(t), feed = await f.service.operations.saveFeed({ name: 'Changing fixture', rules: {} }), { call, data } = await connect(t, f.url, ['--allow-curate-write']);
    await data('feed_query', { feedId: feed.id, limit: 1 }); const waiting = gate(); f.state.hold = waiting;
    const pending = call('feed_query', { feedId: feed.id, limit: 1, refresh: true }); await waiting.entered.promise;
    if (change === 'rules') await data('feed_update', { feedId: feed.id, revision: 1, name: 'Changed fixture', rules: { includeTerms: ['coast'] } });
    else f.state.prefs = { configured: true, mask: 2, revision: 2 };
    waiting.release.resolve(); f.state.hold = null; assertError(await pending, 409); assert.equal((await data('feed_cache_get', { feedId: feed.id })).result, null);
  });
}

test('Curate an uncertain create is recoverable without automatic creation replay', { timeout: 20000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, ['--allow-curate-write']); f.state.failCreateReply = true;
  assertError(await call('feed_create', { name: 'Committed fixture', rules: {} }), 502);
  const recovered = await data('feeds_list', { q: 'Committed fixture' }); assert.equal(recovered.total, 1);
  const detail = await data('feed_get', { feedId: recovered.items[0].id }); assert.equal(detail.feed.revision, 1); assert.equal(detail.feed.name, 'Committed fixture');
  assert.equal(f.state.requests.filter(request => request.method === 'POST' && request.path.endsWith('/feeds')).length, 1); assert.equal(f.state.calls.length, 0);
  await f.reopen(); assert.equal((await data('feed_get', { feedId: detail.feed.id })).feed.id, detail.feed.id);
});
