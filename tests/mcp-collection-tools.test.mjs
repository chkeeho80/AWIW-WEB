import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { parseMcpArgs } from '../mcp/cli.mjs';

const collectionId = 12, revision = 2;
const uuid = '11111111-1111-4111-8111-111111111111', cursor = `collection_${uuid}`;
const privateValue = 'fixture-collection-private token=fixture-credential C:/fixture-private-path';
const reads = ['collections_list', 'collection_get', 'collections_search', 'collection_query', 'collection_cache_get'];
const writes = ['collection_register', 'collection_unregister'];
const inputs = { collections_list: {}, collection_get: { collectionId }, collections_search: {}, collection_query: { collectionId },
  collection_cache_get: { collectionId }, collection_register: { collectionId }, collection_unregister: { collectionId, revision } };
const find = (tools, name) => {
  const tool = tools.find(item => item.name === `awiw_civitai_curate_${name}`);
  assert.ok(tool, `Missing awiw_civitai_curate_${name}`); return tool;
};

test('collection reads are discoverable without HTTP and registration writes share only the explicit Curate-write scope', () => {
  const http = { request() { throw new Error('Discovery must not do HTTP work.'); } };
  const others = { allowWorkflowWrite: true, allowExecution: true, allowTaskControl: true, allowRuntimeControl: true,
    allowSettingsWrite: true, allowModelDownloads: true, allowCivitaiDownloads: true, allowStudioWrite: true, allowStudioSubmit: true };
  for (const options of [{}, others]) {
    const tools = createAwiwTools(http, options);
    for (const name of reads) {
      const tool = find(tools, name), live = ['collections_search', 'collection_query'].includes(name);
      assert.ok(tool.title); assert.ok(tool.description);
      assert.deepEqual(tool.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: !live, openWorldHint: live });
    }
    for (const name of writes) assert.equal(tools.some(tool => tool.name === `awiw_civitai_curate_${name}`), false);
  }
  const enabled = createAwiwTools(http, { allowCurateWrite: true }); assert.equal(enabled.length, 88);
  assert.deepEqual(find(enabled, 'collection_register').annotations,
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true });
  assert.deepEqual(find(enabled, 'collection_unregister').annotations,
    { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false });
  for (const value of ['true', 'false', 1, 0, null, {}, []]) {
    assert.equal(createAwiwTools(http, { allowCurateWrite: value }).length, 81);
    assert.throws(() => createAwiwMcpServer({ http, allowCurateWrite: value }), /boolean/);
  }
  assert.deepEqual(parseMcpArgs(['--allow-curate-write']), { allowCurateWrite: true });
  assert.throws(() => parseMcpArgs(['--allow-collection-write']));
  assert.throws(() => parseMcpArgs(['--allow-collection-downloads']));
});

test('collection tools use fixed summary routes, selected paging and revision bodies, and caller signals', async () => {
  const calls = [], signal = new AbortController().signal;
  const tools = createAwiwTools({ async request(request, options) { calls.push({ request, signal: options.signal }); return {}; } }, { allowCurateWrite: true });
  const base = '/api/civitai/curate/collections', query = { view: 'summary' };
  const cases = [
    ['collections_list', {}, { path: base, query: { ...query, offset: 0, limit: 30 } }],
    ['collections_list', { q: 'Fixture', offset: 1, limit: 2 }, { path: base, query: { ...query, offset: 1, limit: 2, q: 'Fixture' } }],
    ['collection_get', { collectionId }, { path: `${base}/${collectionId}`, query }],
    ['collections_search', {}, { method: 'POST', path: `${base}/search`, query, body: { query: '', sort: 'Most Followers' } }],
    ['collections_search', { query: 'Fixture', sort: 'Newest', cursor },
      { method: 'POST', path: `${base}/search`, query, body: { query: 'Fixture', sort: 'Newest', cursor } }],
    ['collection_query', { collectionId },
      { method: 'POST', path: `${base}/${collectionId}/query`, query, body: { limit: 24, refresh: false, includePrompts: false } }],
    ['collection_query', { collectionId, cursor, limit: 2, refresh: true, includePrompts: true },
      { method: 'POST', path: `${base}/${collectionId}/query`, query, body: { cursor, limit: 2, refresh: true, includePrompts: true } }],
    ['collection_cache_get', { collectionId },
      { path: `${base}/${collectionId}/cache`, query: { ...query, offset: 0, limit: 24, includePrompts: false } }],
    ['collection_cache_get', { collectionId, offset: 2, limit: 3, includePrompts: true },
      { path: `${base}/${collectionId}/cache`, query: { ...query, offset: 2, limit: 3, includePrompts: true } }],
    ['collection_register', { collectionId }, { method: 'POST', path: `${base}/register`, query, body: { collectionId } }],
    ['collection_unregister', { collectionId, revision }, { method: 'DELETE', path: `${base}/${collectionId}`, query, body: { revision } }],
  ];
  for (const [name, input] of cases) await find(tools, name).execute(input, { signal });
  assert.deepEqual(calls.map(call => call.request), cases.map(([, , request]) => request));
  assert.ok(calls.every(call => call.signal === signal)); assert.ok(calls.every(call => !Object.hasOwn(call.request, 'headers')));
});

test('collection schemas reject injected routes and IDs, provider scopes, malformed cursors and unsupported options before HTTP', async () => {
  let calls = 0;
  const tools = createAwiwTools({ async request() { calls++; return {}; } }, { allowCurateWrite: true });
  for (const name of [...reads, ...writes]) for (const extra of [{ url: 'https://private.invalid' }, { identity: 'https://civitai.com/collections/12' },
    { path: 'C:/arbitrary' }, { body: {} }, { method: 'DELETE' }, { headers: { Authorization: privateValue } },
    { nsfw: true }, { mature: true }, { browsingLevel: 31 }, { scope: 'all' }, { background: true },
    { feedId: `feed_${uuid}` }, { rules: {} }, { allowCurateWrite: true }])
    await assert.rejects(find(tools, name).execute({ ...inputs[name], ...extra }), name);
  for (const name of ['collection_get', 'collection_query', 'collection_cache_get', ...writes]) {
    for (const collectionId of [undefined, 0, -1, 1.5, '12', true, null, 2147483648, Number.MAX_SAFE_INTEGER, '../12', `${12}/cache`])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], collectionId }));
    assert.equal(find(tools, name).inputSchema.safeParse({ ...inputs[name], collectionId: 2147483647 }).success, true);
  }
  for (const revision of [undefined, 0, -1, 1.5, '2', true, Number.MAX_SAFE_INTEGER + 1])
    await assert.rejects(find(tools, 'collection_unregister').execute({ collectionId, revision }));
  for (const name of ['collections_list', 'collection_cache_get']) {
    for (const offset of [-1, 100001, 1.5, '0']) await assert.rejects(find(tools, name).execute({ ...inputs[name], offset }));
  }
  for (const limit of [0, 101, 1.5, '30']) await assert.rejects(find(tools, 'collections_list').execute({ limit }));
  for (const name of ['collection_query', 'collection_cache_get']) {
    for (const limit of [0, 51, 1.5, '24']) await assert.rejects(find(tools, name).execute({ ...inputs[name], limit }));
    for (const includePrompts of ['true', 1, null]) await assert.rejects(find(tools, name).execute({ ...inputs[name], includePrompts }));
  }
  for (const name of ['collections_list', 'collections_search']) {
    const key = name === 'collections_list' ? 'q' : 'query';
    for (const value of ['q'.repeat(101), 1, 'bad\ntext', 'bad\u0085text', 'bad\u202etext'])
      await assert.rejects(find(tools, name).execute({ [key]: value }));
  }
  for (const sort of ['Most Reactions', 'Oldest', 'newest', '', 1]) await assert.rejects(find(tools, 'collections_search').execute({ sort }));
  for (const name of ['collections_search', 'collection_query']) for (const badCursor of [`curate_${uuid}`, `collection_${'1'.repeat(36)}`,
    `${cursor}/other`, 'https://private.invalid', 1, null])
    await assert.rejects(find(tools, name).execute({ ...inputs[name], ...(name === 'collections_search' ? { sort: 'Newest' } : {}), cursor: badCursor }));
  for (const search of [{ cursor }, { sort: 'Most Followers', cursor }])
    await assert.rejects(find(tools, 'collections_search').execute(search), 'Most Followers has no second search page');
  for (const refresh of ['true', 1, null]) await assert.rejects(find(tools, 'collection_query').execute({ collectionId, refresh }));
  for (const extra of [{ cursor }, { query: 'override' }, { name: 'override' }, { revision }])
    await assert.rejects(find(tools, 'collection_register').execute({ collectionId, ...extra }));
  assert.equal(calls, 0, 'invalid requests cannot reach a collection registration or provider');
});

test('collection headers, search results and registrations keep identities and revisions without private UI payloads', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowCurateWrite: true });
  const raw = { id: collectionId, name: 'n'.repeat(400), creator: 'c'.repeat(200), type: 'Image', read: 'Public', itemCount: 42,
    registeredAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z', revision: 3, registered: true,
    previewStatus: 'filtered', pageUrl: 'https://private.invalid', url: 'https://private.invalid', description: 'd'.repeat(5000), descriptionTruncated: false,
    previewUrl: 'https://private.invalid', coverImageUrl: 'https://private.invalid', coverRating: { raw: privateValue },
    error: privateValue, path: privateValue, user: { token: privateValue }, cache: { prompt: privateValue } };
  response = { items: Array.from({ length: 110 }, () => raw), offset: 1, limit: 100, total: 110, hasMore: true, raw: privateValue };
  const page = await find(tools, 'collections_list').execute({ limit: 100 });
  assert.equal(page.items.length, 100); assert.equal(page.total, 110); assert.equal(page.hasMore, true);
  assert.equal(page.items[0].id, collectionId); assert.equal(page.items[0].revision, 3); assert.equal(page.items[0].itemCount, 42);
  assert.equal(page.items[0].name.length, 256); assert.equal(page.items[0].creator.length, 100);
  assert.equal(page.items[0].pageUrl, `https://civitai.com/collections/${collectionId}`);
  assert.equal(Object.hasOwn(page.items[0], 'description'), false);
  assert.doesNotMatch(JSON.stringify(page), /fixture-collection-private|fixture-credential|private\.invalid|previewUrl|coverImageUrl|coverRating|"error"|"path"|"user"|"cache"|"raw"/);
  response = { collection: raw, raw: privateValue };
  for (const name of ['collection_get', 'collection_register']) {
    const receipt = await find(tools, name).execute(inputs[name]);
    assert.equal(receipt.collection.id, collectionId); assert.equal(receipt.collection.revision, 3);
    assert.equal(receipt.collection.description.length, 4000);
    assert.equal(receipt.collection.descriptionTruncated, true, 'older servers must disclose clipping at the MCP boundary');
    assert.equal(receipt.collection.pageUrl, `https://civitai.com/collections/${collectionId}`);
    assert.doesNotMatch(JSON.stringify(receipt), /fixture-collection-private|fixture-credential|private\.invalid|previewUrl|coverImageUrl|coverRating|"error"|"path"|"user"|"cache"|"raw"/);
    receipt.collection.name = 'caller mutation'; assert.equal(raw.name.length, 400);
  }
  response = { collection: { ...raw, description: 'bounded earlier by AWIW', descriptionTruncated: true } };
  assert.equal((await find(tools, 'collection_get').execute({ collectionId })).collection.descriptionTruncated, true);
  response = { items: [raw], nextCursor: cursor, sort: 'Newest', limitedPagination: false, scannedCount: 50,
    contentRatingsRevision: 7, browsingLevel: 1, raw: privateValue, mature: true };
  const search = await find(tools, 'collections_search').execute({ sort: 'Newest' });
  assert.equal(search.items[0].registered, true); assert.equal(search.items[0].revision, 3);
  assert.equal(search.nextCursor, cursor); assert.equal(search.scannedCount, 50); assert.equal(search.contentRatingsRevision, 7);
  assert.equal(Object.hasOwn(search.items[0], 'description'), false); assert.equal(Object.hasOwn(search, 'mature'), false);
  for (const nextCursor of [`curate_${uuid}`, `collection_${'1'.repeat(36)}`, 'https://private.invalid', { token: privateValue }]) {
    response = { ...response, nextCursor };
    assert.equal((await find(tools, 'collections_search').execute({ sort: 'Newest' })).nextCursor, null);
  }
  response = { removed: true, id: collectionId, collection: raw, error: privateValue, cache: privateValue };
  const removed = await find(tools, 'collection_unregister').execute(inputs.collection_unregister);
  assert.equal(removed.removed, true); assert.doesNotMatch(JSON.stringify(removed), /fixture-collection-private|"collection"|"error"|"cache"/);
});

test('collection query and cache summaries gate prompts, canonicalize cursors and expose bounded stale or error state', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } });
  const raw = { id: 123, username: 'fixture', pageUrl: 'https://private.invalid', width: 1024, height: 1024, baseModel: 'SDXL',
    contentRating: { mask: 1, level: 'PG', known: true, blocked: false, token: privateValue }, metadataStatus: 'present',
    hasPrompt: true, hasNegativePrompt: true, prompt: '"'.repeat(10000), negativePrompt: '🎨'.repeat(10000),
    resources: [{ modelId: 10, versionId: 11, hash: 'A'.repeat(64), name: 'Fixture', type: 'LORA', path: privateValue }],
    reasons: [{ kind: 'collection', label: 'Fixture', evidence: collectionId, raw: privateValue }],
    parameters: { seed: 7, cfgScale: 0.5, steps: 20, sampler: 'DPM++ 2M', token: privateValue },
    previewUrl: 'https://private.invalid', meta: { path: privateValue }, error: privateValue };
  response = { items: [raw], collectionId, nextCursor: cursor, stale: true, cached: true, hasError: true, errorStatus: 429,
    at: '2026-10-02T00:00:00Z', contentRatingsRevision: 7, browsingLevel: 1, error: privateValue, mature: true,
    feedId: privateValue, feedRevision: 9, providerCursor: privateValue };
  const page = await find(tools, 'collection_query').execute({ collectionId });
  assert.equal(page.collectionId, collectionId); assert.equal(page.nextCursor, cursor); assert.equal(page.stale, true);
  assert.equal(page.cached, true); assert.equal(page.hasError, true); assert.equal(page.errorStatus, 429);
  for (const key of ['scannedCount', 'requestCount', 'streamCount']) assert.equal(Object.hasOwn(page, key), false,
    'unavailable owner counters must not become zero observations');
  assert.equal(page.items[0].pageUrl, 'https://civitai.com/images/123');
  assert.equal(page.items[0].hasPrompt, true); assert.equal(Object.hasOwn(page.items[0], 'prompt'), false);
  assert.equal(Object.hasOwn(page.items[0], 'negativePrompt'), false);
  assert.deepEqual(page.items[0].parameters, { seed: 7, steps: 20, cfgScale: 0.5, sampler: 'DPM++ 2M' });
  assert.doesNotMatch(JSON.stringify(page), /fixture-collection-private|fixture-credential|private\.invalid|previewUrl|"meta"|"path"|"token"|"error"|mature|feedId|feedRevision|providerCursor/);
  const expanded = await find(tools, 'collection_query').execute({ collectionId, includePrompts: true });
  for (const key of ['prompt', 'negativePrompt']) {
    assert.ok(Buffer.byteLength(JSON.stringify(expanded.items[0][key])) - 2 <= 2048);
    assert.equal(expanded.items[0][`${key}Truncated`], true);
  }
  for (const nextCursor of [`curate_${uuid}`, `collection_${'1'.repeat(36)}`, 'https://private.invalid']) {
    response = { ...response, nextCursor };
    assert.equal((await find(tools, 'collection_query').execute({ collectionId })).nextCursor, null);
  }
  for (const errorStatus of [399, 600, '429', { token: privateValue }]) {
    response = { ...response, errorStatus };
    const invalid = await find(tools, 'collection_query').execute({ collectionId });
    assert.ok(invalid.errorStatus == null, 'provider status must be a valid typed HTTP failure or absent');
  }
  response = { result: { ...response, errorStatus: 429, nextCursor: cursor }, offset: 1, limit: 24, total: 50, hasMore: true, raw: privateValue };
  const cache = await find(tools, 'collection_cache_get').execute({ collectionId });
  assert.equal(cache.result.nextCursor, null); assert.equal(cache.result.cached, true); assert.equal(cache.total, 50);
  assert.equal(cache.hasMore, true); assert.equal(Object.hasOwn(cache.result.items[0], 'prompt'), false);
  response = { result: null, offset: 0, limit: 24, total: 0, hasMore: false };
  assert.deepEqual(await find(tools, 'collection_cache_get').execute({ collectionId }), response);
});

test('maximum collection search and image pages retain all requested items within the protocol byte limit', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } });
  for (const character of ['🎨', '"', '\u0000', '\ud800']) {
    const fill = character.repeat(10000), id = Number.MAX_SAFE_INTEGER;
    const header = { id: 2147483647, name: fill, creator: fill, type: fill, read: fill, itemCount: id, revision: id,
      registeredAt: fill, updatedAt: fill, previewStatus: fill, registered: true, description: fill };
    response = { items: Array.from({ length: 100 }, () => header), nextCursor: cursor, sort: fill, limitedPagination: false,
      scannedCount: id, contentRatingsRevision: id, browsingLevel: id };
    const search = await find(tools, 'collections_search').execute({ sort: 'Newest' });
    assert.equal(search.items.length, 100);
    assert.ok(Buffer.byteLength(JSON.stringify({ data: search })) <= 512000);
    const image = { id, username: fill, createdAt: fill, baseModel: fill, width: id, height: id, nsfwLevel: id, metadataStatus: fill,
      hasPrompt: true, hasNegativePrompt: true, prompt: fill, negativePrompt: fill, resourceCount: 8, reasonCount: 8,
      resources: Array.from({ length: 8 }, () => ({ modelId: id, versionId: id, hash: fill, algorithm: fill, name: fill, type: fill })),
      reasons: Array.from({ length: 8 }, () => ({ kind: fill, label: fill, evidence: fill })),
      contentRating: { mask: id, known: true, blocked: true, level: fill },
      parameters: { seed: id, steps: id, cfgScale: Number.MAX_VALUE, clipSkip: id, sampler: fill } };
    response = { items: Array.from({ length: 50 }, () => image), collectionId, nextCursor: cursor, errorStatus: 599,
      at: fill, stale: true, cached: true, hasError: true, contentRatingsRevision: id, browsingLevel: id };
    const data = await find(tools, 'collection_query').execute({ collectionId, limit: 50, includePrompts: true });
    assert.equal(data.items.length, 50); assert.ok(data.items.every(item => item.resources.length === 8 && item.reasons.length === 8));
    assert.ok(data.items.every(item => item.promptTruncated === true && item.negativePromptTruncated === true));
    const bytes = Buffer.byteLength(JSON.stringify({ data }));
    assert.ok(bytes <= 512000, `code point ${character.codePointAt(0)} produced ${bytes} bytes`);
  }
});

test('oversized collection replies reject without returning an advanced cursor or silently skipping records', async () => {
  let response = { items: [{ id: 1 }, { id: 2 }, { id: 3 }], collectionId, nextCursor: cursor };
  const tools = createAwiwTools({ async request() { return response; } });
  await assert.rejects(find(tools, 'collection_query').execute({ collectionId, limit: 2 }), error => {
    assert.equal(error.statusCode, 502); return true;
  });
  response = { result: response, offset: 0, limit: 2, total: 3, hasMore: true };
  await assert.rejects(find(tools, 'collection_cache_get').execute({ collectionId, limit: 2 }), error => {
    assert.equal(error.statusCode, 502); return true;
  });
  response = { result: { items: [{ id: 3 }], collectionId, nextCursor: cursor }, offset: 2, limit: 2, total: 3, hasMore: false };
  const lastPage = await find(tools, 'collection_cache_get').execute({ collectionId, offset: 2, limit: 2 });
  assert.equal(lastPage.result.items[0].id, 3); assert.equal(lastPage.result.nextCursor, null);
  assert.equal(lastPage.total, 3); assert.equal(lastPage.hasMore, false);
  response = { items: Array.from({ length: 101 }, (_, index) => ({ id: index + 1 })), nextCursor: cursor, sort: 'Newest' };
  await assert.rejects(find(tools, 'collections_search').execute({ sort: 'Newest' }), error => {
    assert.equal(error.statusCode, 502); return true;
  });
});

test('collection mutation errors remain sanitized and registration changes are recovered by reads without automatic replay', async t => {
  let status = 409;
  const requests = [];
  const http = createAwiwHttpClient({ fetchImpl: async (url, options) => {
    requests.push({ url, method: options.method });
    if (options.method !== 'GET') return Response.json({ error: privateValue, stack: privateValue, providerUrl: 'https://private.invalid' }, { status });
    return Response.json({ collection: { id: collectionId, revision: 3, name: 'Fixture', registered: true } });
  } });
  t.after(() => http.close());
  const tools = createAwiwTools(http, { allowCurateWrite: true });
  for (const name of writes) for (const code of [400, 404, 409, 428, 499, 500, 502, 504]) {
    status = code; const before = requests.length;
    await assert.rejects(find(tools, name).execute(inputs[name]), error => {
      assert.equal(error.statusCode, code); assert.equal(error.cause, undefined);
      assert.doesNotMatch(error.message + JSON.stringify(error), /fixture-collection-private|fixture-credential|private\.invalid|stack/); return true;
    });
    assert.equal(requests.length, before + 1, 'a registration change with unknown outcome cannot replay automatically');
  }
  const current = await find(tools, 'collection_get').execute({ collectionId });
  assert.equal(current.collection.id, collectionId); assert.equal(current.collection.revision, 3);
  assert.equal(requests.filter(request => request.method !== 'GET').length, writes.length * 8);
  assert.equal(requests.at(-1).method, 'GET');
});
