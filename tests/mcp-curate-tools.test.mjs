import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { parseMcpArgs, MCP_HELP } from '../mcp/cli.mjs';
import { normalizeCurateRules } from '../backend/civitai-curate-rules.mjs';
import { curateFeedDetail, curateCreatorsSummary } from '../backend/civitai-curate-mcp-projections.mjs';

const uuid = '11111111-1111-4111-8111-111111111111', feedId = `feed_${uuid}`, cursor = `curate_${uuid}`;
const privateValue = 'fixture-curate-private token=fixture-credential C:/fixture-private-path';
const emptyRules = { creators: [], resources: [], baseModels: [], includeTerms: [], excludeTerms: [], sort: 'Most Reactions', period: 'Week' };
const reads = ['feeds_list', 'feed_get', 'catalog_get', 'creators_search', 'resources_find', 'feed_query', 'feed_cache_get'];
const writes = ['feed_create', 'feed_update', 'feed_favorite_set', 'feed_creator_add', 'feed_remove'];
const liveReads = ['catalog_get', 'creators_search', 'resources_find', 'feed_query'];
const inputs = {
  feeds_list: {}, feed_get: { feedId }, catalog_get: {}, creators_search: { query: 'fixture' }, resources_find: { identity: 'model:10' },
  feed_query: { feedId }, feed_cache_get: { feedId }, feed_create: { name: 'Fixture', rules: {} },
  feed_update: { feedId, revision: 1, name: 'Fixture', rules: {} }, feed_favorite_set: { feedId, favorite: true },
  feed_creator_add: { feedId, username: 'fixture' }, feed_remove: { feedId, revision: 1 },
};
const find = (tools, name) => {
  const tool = tools.find(item => item.name === `awiw_civitai_curate_${name}`);
  assert.ok(tool, `Missing awiw_civitai_curate_${name}`); return tool;
};

test('Curate exposes read operations by default and five independent explicitly scoped feed mutations without HTTP', () => {
  const http = { request() { throw new Error('Discovery must not do HTTP work.'); } };
  const others = { allowWorkflowWrite: true, allowExecution: true, allowTaskControl: true, allowRuntimeControl: true,
    allowSettingsWrite: true, allowModelDownloads: true, allowCivitaiDownloads: true, allowStudioWrite: true, allowStudioSubmit: true };
  for (const options of [{}, others]) {
    const tools = createAwiwTools(http, options);
    for (const name of reads) {
      const tool = find(tools, name); assert.ok(tool.title); assert.ok(tool.description);
      assert.deepEqual(tool.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: name !== 'feed_query', openWorldHint: liveReads.includes(name) });
    }
    for (const name of writes) assert.equal(tools.some(tool => tool.name === `awiw_civitai_curate_${name}`), false);
  }
  const enabled = createAwiwTools(http, { allowCurateWrite: true }); assert.equal(enabled.length, 88);
  for (const name of writes) {
    const tool = find(enabled, name); assert.ok(tool.title); assert.ok(tool.description);
    assert.deepEqual(tool.annotations, { readOnlyHint: false, destructiveHint: name === 'feed_remove',
      idempotentHint: !['feed_create', 'feed_remove'].includes(name), openWorldHint: false });
  }
  assert.equal(enabled.some(tool => /curate.*(?:selection|upload|proxy|submit)/.test(tool.name)), false);
  for (const value of ['true', 'false', 1, 0, null, {}, []]) {
    assert.equal(createAwiwTools(http, { allowCurateWrite: value }).length, 81);
    assert.throws(() => createAwiwMcpServer({ http, allowCurateWrite: value }), /boolean/);
  }
});

test('Curate tools use selected summary endpoints, canonical feed bodies and caller cancellation signals', async () => {
  const calls = [], signal = new AbortController().signal;
  const tools = createAwiwTools({ async request(request, options) { calls.push({ request, signal: options.signal }); return {}; } }, { allowCurateWrite: true });
  const base = '/api/civitai/curate', query = { view: 'summary' };
  const cases = [
    ['feeds_list', {}, { path: `${base}/feeds`, query: { ...query, offset: 0, limit: 30 } }],
    ['feeds_list', { offset: 1, limit: 2, q: 'Fixture', favorite: false },
      { path: `${base}/feeds`, query: { ...query, offset: 1, limit: 2, q: 'Fixture', favorite: false } }],
    ['feed_get', { feedId }, { path: `${base}/feeds/${feedId}`, query }],
    ['catalog_get', {}, { path: `${base}/catalog`, query }],
    ['creators_search', { query: 'fixture' }, { method: 'POST', path: `${base}/creators`, query, body: { query: 'fixture' } }],
    ['resources_find', { identity: 'model:10' }, { method: 'POST', path: `${base}/resource`, query, body: { identity: 'model:10' } }],
    ['feed_query', { feedId }, { method: 'POST', path: `${base}/query`, query, body: { feedId, limit: 24, refresh: false, includePrompts: false } }],
    ['feed_query', { feedId, cursor, limit: 2, refresh: true, includePrompts: true },
      { method: 'POST', path: `${base}/query`, query, body: { feedId, cursor, limit: 2, refresh: true, includePrompts: true } }],
    ['feed_cache_get', { feedId }, { path: `${base}/feeds/${feedId}/cache`, query: { ...query, offset: 0, limit: 24, includePrompts: false } }],
    ['feed_create', inputs.feed_create, { method: 'POST', path: `${base}/feeds`, query, body: { name: 'Fixture', rules: emptyRules } }],
    ['feed_update', inputs.feed_update, { method: 'POST', path: `${base}/feeds`, query, body: { id: feedId, revision: 1, name: 'Fixture', rules: emptyRules } }],
    ['feed_favorite_set', inputs.feed_favorite_set, { method: 'POST', path: `${base}/feeds/${feedId}/favorite`, query, body: { favorite: true } }],
    ['feed_creator_add', { feedId, username: 'fixture', userId: 7 },
      { method: 'POST', path: `${base}/feeds/${feedId}/creators`, query, body: { username: 'fixture', userId: 7 } }],
    ['feed_remove', inputs.feed_remove, { method: 'DELETE', path: `${base}/feeds/${feedId}`, query, body: { revision: 1 } }],
  ];
  for (const [name, input] of cases) await find(tools, name).execute(input, { signal });
  assert.deepEqual(calls.map(call => call.request), cases.map(([, , request]) => request));
  assert.ok(calls.every(call => call.signal === signal)); assert.ok(calls.every(call => !Object.hasOwn(call.request, 'headers')));
});

test('strict Curate schemas reject route injection, invalid identity/control text and unsupported feed mutations before HTTP', async () => {
  let calls = 0;
  const tools = createAwiwTools({ async request() { calls++; return {}; } }, { allowCurateWrite: true });
  for (const name of [...reads, ...writes]) {
    for (const extra of [{ url: 'https://private.invalid' }, { path: 'C:/arbitrary' }, { method: 'DELETE' },
      { body: {} }, { headers: { Authorization: privateValue } }, { scope: 'unfiltered' }, { allowCurateWrite: true },
      { command: 'run' }, { mature: true }, { nsfw: true }, { background: true }, { selectedId: feedId }])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], ...extra }), name);
  }
  for (const name of ['feed_get', 'feed_query', 'feed_cache_get', 'feed_update', 'feed_favorite_set', 'feed_creator_add', 'feed_remove'])
    for (const invalid of ['', uuid, 'feed-fixture', `feed_${'1'.repeat(36)}`, `${feedId}/other`, undefined])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], feedId: invalid }));
  for (const name of ['feed_update', 'feed_remove']) {
    for (const revision of [undefined, 0, -1, 1.5, '1', Number.MAX_SAFE_INTEGER + 1])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], revision }));
  }
  for (const name of ['feeds_list', 'feed_cache_get']) {
    for (const offset of [-1, 1.5, '0', Number.MAX_SAFE_INTEGER + 1])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], offset }));
  }
  for (const limit of [0, 51, 1.5, '24'])
    for (const name of ['feed_query', 'feed_cache_get']) await assert.rejects(find(tools, name).execute({ ...inputs[name], limit }));
  for (const limit of [0, 101, 1.5, '30']) await assert.rejects(find(tools, 'feeds_list').execute({ limit }));
  for (const cursor of ['https://private.invalid', '../route', feedId, `curate_${'1'.repeat(36)}`])
    await assert.rejects(find(tools, 'feed_query').execute({ feedId, cursor }));
  for (const extra of [{ refresh: 'true' }, { includePrompts: 'false' }, { offset: 1 }, { cursor, revision: 1 }])
    await assert.rejects(find(tools, 'feed_query').execute({ feedId, ...extra }));
  for (const favorite of [undefined, null, 'true', 1])
    await assert.rejects(find(tools, 'feed_favorite_set').execute({ feedId, favorite }));
  for (const name of ['feed_create', 'feed_update']) {
    for (const extra of [{ rules: undefined }, { rules: null }, { rules: [] }, { name: '' }, { name: 'n'.repeat(161) }, { name: 1 }])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], ...extra }));
  }
  for (const character of ['\n', '\u0000', '\u0085', '\u200e', '\u202e']) {
    for (const [name, key] of [['feed_create', 'name'], ['feed_creator_add', 'username'], ['creators_search', 'query'], ['resources_find', 'identity']])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], [key]: `bad${character}text` }));
  }
  for (const query of ['', 'q'.repeat(97), 1]) await assert.rejects(find(tools, 'creators_search').execute({ query }));
  for (const identity of ['', 'i'.repeat(1025), 1]) await assert.rejects(find(tools, 'resources_find').execute({ identity }));
  for (const input of [{ username: '' }, { username: 'u'.repeat(97) }, { userId: 0 }, { userId: '7' }, { userId: 1.5 }, { userId: null }])
    await assert.rejects(find(tools, 'feed_creator_add').execute({ feedId, username: 'fixture', ...input }));
  assert.equal(calls, 0, 'invalid requests cannot reach the feed store or a provider');
});

test('Curate feed rules require typed bounded selectors and cannot carry provider query fields', () => {
  const tools = createAwiwTools({}, { allowCurateWrite: true }), schema = find(tools, 'feed_create').inputSchema;
  const parse = rules => schema.safeParse({ name: 'Fixture', rules }).success;
  assert.equal(parse({}), true);
  assert.equal(parse({ creators: [{ username: 'fixture', userId: 7 }], resources: [{ kind: 'model', modelId: 10 },
    { kind: 'version', modelVersionId: 11, modelId: 10, name: 'Model', versionName: 'v1', type: 'LORA', creator: 'fixture' }],
    baseModels: ['SDXL'], includeTerms: ['portrait'], excludeTerms: ['noise'], sort: 'Most Collected', period: 'Day' }), true);
  for (const rules of [{ unknown: true }, { nsfw: true }, { cursor }, { sort: 'Most Downloaded' }, { period: 'Forever' },
    { creators: 'fixture' }, { creators: [{ username: 'fixture', token: privateValue }] },
    { creators: Array.from({ length: 9 }, () => ({ username: 'fixture' })) }, { resources: Array.from({ length: 9 }, () => ({ kind: 'model', modelId: 10 })) },
    { resources: ['model:10'] }, { resources: [{ kind: 'model' }] }, { resources: [{ kind: 'model', modelId: '10' }] },
    { resources: [{ kind: 'model', modelId: 10, modelVersionId: 11 }] }, { resources: [{ kind: 'version', modelId: 10 }] },
    { resources: [{ kind: 'version', modelVersionId: 11, path: privateValue }] }, { resources: [{ kind: 'unknown', modelId: 10 }] },
    { resources: [{ kind: 'model', modelId: 10, name: 'n'.repeat(193) }] }, { resources: [{ kind: 'model', modelId: 10, type: 't'.repeat(65) }] },
    { resources: [{ kind: 'model', modelId: 10, creator: 'c'.repeat(97) }] }, { baseModels: Array.from({ length: 9 }, () => 'SDXL') },
    { baseModels: ['b'.repeat(257)] }, { includeTerms: Array.from({ length: 13 }, () => 'portrait') },
    { excludeTerms: Array.from({ length: 13 }, () => 'noise') }, { includeTerms: ['t'.repeat(97)] }, { excludeTerms: ['bad\u202eterm'] }])
    assert.equal(parse(rules), false, JSON.stringify(rules));
});

test('Curate feed pages and mutation receipts preserve selectors and revisions without UI payloads or private fields', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowCurateWrite: true });
  const rawFeed = { id: feedId, name: 'n'.repeat(1100), revision: 2, favorite: true, createdAt: '2026-10-01T00:00:00Z',
    selectorCounts: { creators: 20, resources: 20, baseModels: 20, includeTerms: 20, excludeTerms: 20, raw: privateValue },
    rules: { sort: 'Most Reactions', period: 'Week', creators: Array.from({ length: 20 }, () => ({ username: 'fixture', userId: 7, token: privateValue })),
      resources: Array.from({ length: 20 }, () => ({ kind: 'version', modelId: 10, modelVersionId: 11, name: 'Fixture', versionName: 'v1', type: 'LORA', creator: 'fixture', path: privateValue })),
      baseModels: Array.from({ length: 20 }, () => 'SDXL'), includeTerms: Array.from({ length: 20 }, () => 'portrait'),
      excludeTerms: Array.from({ length: 20 }, () => 'noise'), providerQuery: { token: privateValue } },
    error: privateValue, path: privateValue, previewUrl: 'https://private.invalid', cache: { raw: privateValue }, queries: [privateValue] };
  response = { items: Array.from({ length: 110 }, () => rawFeed), total: 110, offset: 0, limit: 100, hasMore: true,
    selectedId: feedId, raw: privateValue };
  const page = await find(tools, 'feeds_list').execute({ limit: 100 });
  assert.equal(page.items.length, 100); assert.equal(page.total, 110); assert.equal(page.selectedId, feedId);
  assert.equal(page.items[0].name.length, 960); assert.equal(page.items[0].revision, 2);
  assert.equal(page.items[0].selectorCounts.creators, 20); assert.equal(Object.hasOwn(page.items[0], 'rules'), false);
  assert.doesNotMatch(JSON.stringify(page), /fixture-curate-private|fixture-credential|private\.invalid|"error"|"path"|previewUrl|"cache"|"queries"|"raw"/);
  response = { feed: rawFeed, added: false, raw: privateValue };
  for (const name of ['feed_get', 'feed_create', 'feed_update', 'feed_favorite_set', 'feed_creator_add']) {
    const receipt = await find(tools, name).execute(inputs[name]);
    assert.equal(receipt.feed.id, feedId); assert.equal(receipt.feed.revision, 2); assert.equal(receipt.feed.favorite, true);
    assert.equal(receipt.added, false); assert.equal(receipt.feed.rulesTruncated, true);
    assert.equal(receipt.feed.rules.creators.length, 8); assert.equal(receipt.feed.rules.resources.length, 8);
    assert.equal(receipt.feed.rules.baseModels.length, 8); assert.equal(receipt.feed.rules.includeTerms.length, 12);
    assert.equal(receipt.feed.rules.excludeTerms.length, 12); assert.equal(receipt.feed.rules.resources[0].modelVersionId, 11);
    assert.doesNotMatch(JSON.stringify(receipt), /fixture-curate-private|fixture-credential|private\.invalid|providerQuery|previewUrl|"token"|"error"|"path"|"cache"|"queries"|"raw"/);
    receipt.feed.rules.creators[0].username = 'caller mutation'; assert.equal(rawFeed.rules.creators[0].username, 'fixture');
  }
  response = { removed: true, feed: rawFeed, cache: privateValue };
  assert.deepEqual(await find(tools, 'feed_remove').execute(inputs.feed_remove), { removed: true });
});

test('saved owner selectors round-trip from feed_get into strict feed_update without zero ID sentinels or lost rules', async () => {
  const value = (maximum, pattern = '🎨"\\\ud800') => pattern.repeat(maximum).slice(0, maximum);
  const original = { creators: [{ username: 'usernameOnly' }, { username: 'identifiedCreator', userId: 7 }],
    resources: [{ kind: 'model', modelId: 10, name: value(192), type: value(64), creator: 'usernameOnly' },
      { kind: 'version', modelVersionId: 11, versionName: value(192) },
      { kind: 'version', modelVersionId: 12, modelId: 10, name: 'Known model' }],
    baseModels: [value(256)], includeTerms: [value(96)], excludeTerms: ['noise'], sort: 'Most Collected', period: 'Day' };
  const ownerFeed = { id: feedId, name: value(160), revision: 2, rules: normalizeCurateRules(original) };
  assert.equal(ownerFeed.rules.creators[0].userId, 0, 'owner uses a zero sentinel for username-only selectors');
  assert.equal(ownerFeed.rules.resources[0].modelVersionId, 0, 'owner normalizes model selectors with a zero version sentinel');
  assert.equal(ownerFeed.rules.resources[1].modelId, 0, 'exact versions need not specify a model');
  let response;
  const requests = [];
  const tools = createAwiwTools({ async request(request) { requests.push(request); return response; } }, { allowCurateWrite: true });
  for (const boundary of [curateFeedDetail(ownerFeed), ownerFeed]) {
    response = { feed: boundary };
    const { feed: received } = await find(tools, 'feed_get').execute({ feedId });
    assert.equal(received.rulesTruncated, false);
    assert.equal(Object.hasOwn(received.rules.creators[0], 'userId'), false);
    assert.equal(received.rules.creators[1].userId, 7);
    assert.equal(Object.hasOwn(received.rules.resources[0], 'modelVersionId'), false);
    assert.equal(Object.hasOwn(received.rules.resources[1], 'modelId'), false);
    assert.equal(received.rules.resources[2].modelId, 10);
    const update = { feedId: received.id, revision: received.revision, name: received.name, rules: received.rules };
    const parsed = find(tools, 'feed_update').inputSchema.safeParse(update);
    assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
    assert.deepEqual(normalizeCurateRules(parsed.data.rules), ownerFeed.rules, 'replace all rules preserves every saved selector and term');
    assert.equal(parsed.data.name, ownerFeed.name);
    await find(tools, 'feed_update').execute(update);
    assert.deepEqual(normalizeCurateRules(requests.at(-1).body.rules), ownerFeed.rules);
  }
});

test('Curate catalog, creator and resource suggestions expose bounded selector metadata and fallback status only', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowCurateWrite: true });
  response = { baseModels: Array.from({ length: 520 }, () => 'b'.repeat(300)), baseModelCount: 520, baseModelsTruncated: true,
    sorts: Array.from({ length: 10 }, () => 'Newest'), periods: Array.from({ length: 10 }, () => 'Day'),
    at: '2026-10-01T00:00:00Z', stale: true, hasError: true, error: privateValue, provider: { token: privateValue } };
  const catalog = await find(tools, 'catalog_get').execute({});
  assert.equal(catalog.baseModels.length, 512); assert.equal(catalog.baseModels[0].length, 256);
  assert.equal(catalog.baseModelCount, 520); assert.equal(catalog.baseModelsTruncated, true); assert.equal(catalog.stale, true);
  assert.equal(catalog.hasError, true); assert.equal(catalog.sorts.length, 6); assert.equal(catalog.periods.length, 5);
  assert.doesNotMatch(JSON.stringify(catalog), /fixture-curate-private|fixture-credential|"error"|"provider"|"token"/);
  response = { items: Array.from({ length: 20 }, () => ({ username: 'u'.repeat(800), userId: 7, profileUrl: 'https://private.invalid', token: privateValue })),
    total: 20, hasMore: true, raw: privateValue };
  const creators = await find(tools, 'creators_search').execute({ query: 'fixture' });
  assert.equal(creators.items.length, 8); assert.equal(creators.items[0].username.length, 576); assert.equal(creators.items[0].userId, 7);
  assert.equal(creators.total, 20); assert.equal(creators.hasMore, true);
  assert.doesNotMatch(JSON.stringify(creators), /fixture-curate-private|fixture-credential|private\.invalid|profileUrl|"token"|"raw"/);
  const ownerSuggestions = { items: normalizeCurateRules({ creators: [{ username: 'usernameOnly' }, { username: 'identifiedCreator', userId: 7 }] }).creators };
  for (const boundary of [ownerSuggestions, curateCreatorsSummary(ownerSuggestions)]) {
    response = boundary;
    const suggestions = await find(tools, 'creators_search').execute({ query: 'fixture' });
    assert.equal(Object.hasOwn(suggestions.items[0], 'userId'), false);
    assert.equal(suggestions.items[1].userId, 7);
    for (const suggestion of suggestions.items)
      assert.equal(find(tools, 'feed_creator_add').inputSchema.safeParse({ feedId, ...suggestion }).success, true,
        'an exact returned creator suggestion can be added without zero ID cleanup');
  }
  const rawResource = { modelId: 10, name: 'Fixture', type: 'LORA', creator: 'fixture', versionCount: 20, versionsTruncated: true,
    versions: Array.from({ length: 20 }, () => ({ modelVersionId: 11, versionName: 'v1', baseModel: 'SDXL', raw: privateValue, path: privateValue })),
    previewUrl: 'https://private.invalid', raw: privateValue };
  response = { items: Array.from({ length: 20 }, () => rawResource), total: 20, hasMore: true, raw: privateValue };
  const resources = await find(tools, 'resources_find').execute({ identity: 'model:10' });
  assert.equal(resources.items.length, 10); assert.equal(resources.items[0].versions.length, 8);
  assert.equal(resources.items[0].versionCount, 20); assert.equal(resources.items[0].versionsTruncated, true);
  assert.equal(resources.items[0].versions[0].modelVersionId, 11);
  assert.doesNotMatch(JSON.stringify(resources), /fixture-curate-private|private\.invalid|previewUrl|"path"|"raw"/);
  resources.items[0].versions[0].versionName = 'caller mutation'; assert.equal(rawResource.versions[0].versionName, 'v1');
});

test('Curate query summaries hide previews and prompts by default and keep opt-in prompts, references and cache state bounded', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } });
  const rawImage = { id: 123, pageUrl: 'https://private.invalid', username: 'fixture', createdAt: '2026-10-01T00:00:00Z', width: 1024, height: 1024,
    baseModel: 'SDXL', nsfwLevel: 1, metadataStatus: 'present', contentRating: { mask: 1, known: true, blocked: false, level: 'PG', raw: privateValue },
    hasPrompt: true, hasNegativePrompt: true, prompt: '"'.repeat(10000), negativePrompt: '🎨'.repeat(10000),
    promptTruncated: false, negativePromptTruncated: false, resourceCount: 20, reasonCount: 20, resourcesTruncated: false, reasonsTruncated: false,
    resources: Array.from({ length: 20 }, () => ({ modelId: 10, versionId: 11, hash: 'A'.repeat(64), algorithm: 'SHA256', name: 'Fixture', type: 'LORA', path: privateValue })),
    reasons: Array.from({ length: 20 }, () => ({ kind: 'model', label: 'Fixture', evidence: 10, raw: privateValue })),
    parameters: { seed: 7, steps: 20, cfgScale: 0.5, clipSkip: 2, sampler: 'DPM++ 2M', token: privateValue, path: privateValue },
    previewUrl: 'https://private.invalid', meta: { token: privateValue, path: privateValue }, error: privateValue, raw: privateValue };
  response = { items: [rawImage], nextCursor: cursor, feedId, feedRevision: 2, scannedCount: 40, requestCount: 2, streamCount: 4,
    partial: true, stale: true, cached: false, hasError: true, filteredLocally: true, ordering: 'provider', at: '2026-10-01T00:00:00Z',
    contentRatingsRevision: 7, browsingLevel: 1, error: privateValue, providerCursor: 'https://private.invalid' };
  const page = await find(tools, 'feed_query').execute({ feedId });
  assert.equal(page.nextCursor, cursor); assert.equal(page.partial, true); assert.equal(page.stale, true); assert.equal(page.hasError, true);
  assert.equal(page.feedRevision, 2); assert.equal(page.scannedCount, 40); assert.equal(page.requestCount, 2); assert.equal(page.streamCount, 4);
  const item = page.items[0]; assert.equal(item.pageUrl, 'https://civitai.com/images/123');
  assert.equal(item.hasPrompt, true); assert.equal(Object.hasOwn(item, 'prompt'), false); assert.equal(Object.hasOwn(item, 'negativePrompt'), false);
  assert.equal(item.resources.length, 8); assert.equal(item.reasons.length, 8);
  assert.equal(item.resourcesTruncated, true); assert.equal(item.reasonsTruncated, true);
  assert.deepEqual(item.parameters, { seed: 7, steps: 20, cfgScale: 0.5, clipSkip: 2, sampler: 'DPM++ 2M' });
  assert.doesNotMatch(JSON.stringify(page), /fixture-curate-private|fixture-credential|private\.invalid|previewUrl|"meta"|"token"|"path"|"error"|"raw"|providerCursor/);
  const expanded = await find(tools, 'feed_query').execute({ feedId, includePrompts: true });
  for (const key of ['prompt', 'negativePrompt']) {
    assert.ok(Buffer.byteLength(JSON.stringify(expanded.items[0][key])) - 2 <= 2048);
    assert.equal(expanded.items[0][`${key}Truncated`], true);
  }
  expanded.items[0].parameters.seed = 999; assert.equal(rawImage.parameters.seed, 7);
  response = { result: { ...response, cached: true }, offset: 1, limit: 24, total: 50, hasMore: true, raw: privateValue };
  const cache = await find(tools, 'feed_cache_get').execute({ feedId });
  assert.equal(cache.result.nextCursor, null); assert.equal(cache.result.cached, true); assert.equal(cache.total, 50); assert.equal(cache.hasMore, true);
  assert.equal(Object.hasOwn(cache.result.items[0], 'prompt'), false);
  response = { result: null, offset: 0, limit: 24, total: 0, hasMore: false };
  assert.deepEqual(await find(tools, 'feed_cache_get').execute({ feedId }), response);
  response = { items: [{ ...rawImage, resourcesTruncated: false, reasonsTruncated: false,
    resources: [{ modelId: 10, versionId: 11, name: '🎨'.repeat(100), hash: 'a'.repeat(64), type: 'LORA' }],
    reasons: [{ kind: 'model', label: '"'.repeat(100), evidence: 10 }] }] };
  const clippedText = (await find(tools, 'feed_query').execute({ feedId })).items[0];
  assert.equal(clippedText.resources.length, 1); assert.equal(clippedText.reasons.length, 1);
  assert.equal(clippedText.resourcesTruncated, true, 'a clipped reference must not appear complete just because its array fits');
  assert.equal(clippedText.reasonsTruncated, true, 'a clipped reason must not appear complete just because its array fits');
  for (const nextCursor of ['https://private.invalid', `curate_${'1'.repeat(36)}`, { token: privateValue }]) {
    response = { items: [{ id: { token: privateValue }, parameters: { sampler: 'C:/private-model' }, contentRating: { level: { token: privateValue } } }], nextCursor };
    const malformed = await find(tools, 'feed_query').execute({ feedId });
    assert.equal(malformed.nextCursor, null); assert.equal(Object.hasOwn(malformed.items[0], 'pageUrl'), false);
    assert.deepEqual(malformed.items[0].parameters, {}); assert.doesNotMatch(JSON.stringify(malformed), /fixture-curate-private|"token"|private-model/);
  }
});

test('a full Curate image page with prompts fits the protocol byte limit even with hostile Unicode and JSON escapes', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } });
  for (const character of ['🎨', '"', '\u0000', '\ud800']) {
    const fill = character.repeat(10000), id = Number.MAX_SAFE_INTEGER;
    const raw = { id, username: fill, createdAt: fill, baseModel: fill, width: id, height: id, nsfwLevel: id, metadataStatus: fill,
      hasPrompt: true, hasNegativePrompt: true, prompt: fill, negativePrompt: fill, resourceCount: 8, reasonCount: 8,
      resources: Array.from({ length: 8 }, () => ({ modelId: id, versionId: id, hash: fill, algorithm: fill, name: fill, type: fill })),
      reasons: Array.from({ length: 8 }, () => ({ kind: fill, label: fill, evidence: fill })),
      contentRating: { mask: id, known: true, blocked: false, level: fill },
      parameters: { seed: id, steps: id, cfgScale: Number.MAX_VALUE, clipSkip: id, sampler: fill },
      previewUrl: 'https://private.invalid', meta: { path: privateValue } };
    response = { items: Array.from({ length: 50 }, () => raw), nextCursor: cursor, feedId, feedRevision: id, scannedCount: id,
      requestCount: id, streamCount: id, contentRatingsRevision: id, browsingLevel: id, at: fill, ordering: fill };
    const data = await find(tools, 'feed_query').execute({ feedId, limit: 50, includePrompts: true });
    assert.equal(data.items.length, 50); assert.ok(data.items.every(item => item.resources.length === 8 && item.reasons.length === 8));
    assert.ok(data.items.every(item => item.promptTruncated === true && item.negativePromptTruncated === true));
    const bytes = Buffer.byteLength(JSON.stringify({ data }));
    assert.ok(bytes <= 512000, `code point ${character.codePointAt(0)} produced ${bytes} bytes`);
    assert.doesNotMatch(JSON.stringify(data), /private\.invalid|fixture-curate-private|previewUrl|"meta"|"path"/);
  }
});

test('Curate mutation failures remain sanitized and recover by reading saved feeds without automatic writes', async t => {
  let status = 409;
  const requests = [];
  const http = createAwiwHttpClient({ fetchImpl: async (url, options) => {
    requests.push({ url, method: options.method });
    if (options.method !== 'GET') return Response.json({ error: privateValue, stack: privateValue, providerUrl: 'https://private.invalid' }, { status });
    return Response.json({ feed: { id: feedId, name: 'Fixture', revision: 2, favorite: true, rules: emptyRules } });
  } });
  t.after(() => http.close());
  const tools = createAwiwTools(http, { allowCurateWrite: true });
  for (const name of writes) for (const code of [400, 404, 409, 500, 502, 504]) {
    status = code; const before = requests.length;
    await assert.rejects(find(tools, name).execute(inputs[name]), error => {
      assert.equal(error.statusCode, code); assert.equal(error.cause, undefined);
      assert.doesNotMatch(error.message + JSON.stringify(error), /fixture-curate-private|fixture-credential|private\.invalid|stack/); return true;
    });
    assert.equal(requests.length, before + 1, 'an uncertain local mutation is never repeated automatically');
  }
  const current = await find(tools, 'feed_get').execute({ feedId });
  assert.equal(current.feed.id, feedId); assert.equal(current.feed.revision, 2);
  assert.equal(requests.filter(request => request.method !== 'GET').length, writes.length * 6);
  assert.equal(requests.at(-1).method, 'GET');
});

test('Curate-write CLI scope is independent, valueless, documented and cannot be supplied accidentally', () => {
  assert.deepEqual(parseMcpArgs(['--allow-curate-write']), { allowCurateWrite: true });
  assert.deepEqual(parseMcpArgs(['--allow-civitai-downloads', '--allow-curate-write']),
    { allowCivitaiDownloads: true, allowCurateWrite: true });
  for (const args of [['--allow-curate-write', 'true'], ['--allow-curate-write', 'false'], ['--allow-curate-write', '1'],
    ['--allow-curate-write', '--allow-curate-write'], ['--allow-curate-write=true'], ['--allow-curate-write=false'],
    ['--help', '--allow-curate-write'], ['--allow-curate-write', '--help'], ['allowCurateWrite', 'true']])
    assert.throws(() => parseMcpArgs(args));
  assert.match(MCP_HELP, /--allow-curate-write/);
});
