import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { parseMcpArgs, MCP_HELP } from '../mcp/cli.mjs';

const reads = ['civitai_updates_list', 'civitai_update_get', 'civitai_update_text_read', 'civitai_source_sync_list', 'civitai_source_sync_failures_list'];
const writes = ['civitai_updates_refresh', 'civitai_update_refresh', 'civitai_source_sync_set'];
const options = { allowUpdatesRefresh: true, allowSourceSync: true };
const stamp = '2026-10-02T00:00:00.000Z', revision = 'a'.repeat(64);
const secret = 'updates-sync-private-secret C:/private-folder token=fixture-private';
const inputs = { civitai_updates_list: {}, civitai_update_get: { source: 'announcement', updateId: 17 },
  civitai_update_text_read: { source: 'announcement', updateId: 17 }, civitai_source_sync_list: {},
  civitai_source_sync_failures_list: {}, civitai_updates_refresh: {},
  civitai_update_refresh: { source: 'announcement', updateId: 17 }, civitai_source_sync_set: { sourceIds: ['source_one'], enabled: true } };
const find = (tools, name) => { const tool = tools.find(item => item.name === `awiw_${name}`); assert.ok(tool, name); return tool; };
const header = patch => ({ source: 'announcement', id: 17, title: 'Saved announcement', author: 'JustMaier', publishedAt: stamp,
  updatedAt: stamp, type: 'article', tags: ['news'], tagCount: 1, tagsTruncated: false, sticky: false,
  pageUrl: 'https://civitai.com/articles/17', bodyCached: true, bodyStale: false, bodyTruncated: false,
  bodyLength: 5, revision, bodyUpdatedAt: stamp, bodyFetchedAt: stamp, previewAvailable: false, mediaHidden: false,
  contentRatingsRevision: 1, textTruncated: false, ...patch });
const feed = (id, patch) => ({ id, status: 'ready', stale: false, count: id === 'articles' ? 1 : 0,
  observedAt: stamp, attemptedAt: stamp, hasError: false,
  ...(id === 'articles' ? { archivePending: 0, archiveErrors: 0, archived: 1 } : {}), ...patch });
const updates = patch => ({ source: 'all', items: [header()], total: 1, offset: 0, limit: 30, hasMore: false,
  counts: { changelog: 0, announcement: 1, justmaier: 0, civitaiofficial: 0 }, sources: [feed('changelog'), feed('articles')],
  facets: { types: ['article'], typeCount: 1, typesTruncated: false, tags: ['news'], tagCount: 1, tagsTruncated: false },
  observedAt: stamp, ...patch });
const detail = patch => ({ item: header(), cached: true, hasWarning: false, ...patch });
const textPage = patch => ({ source: 'announcement', id: 17, revision, text: 'hello', offset: 0, limit: 16000,
  nextOffset: null, total: 5, hasMore: false, bodyStale: false, bodyTruncated: false,
  bodyUpdatedAt: stamp, bodyFetchedAt: stamp, contentRatingsRevision: 1, ...patch });
const source = patch => ({ sourceId: 'source_one', name: 'Registered folder', textTruncated: false, sourceStatus: 'ready',
  localPaused: false, modelCount: 2, lastScanAt: stamp, enabled: false, status: 'disabled', phase: 'waiting',
  updatedAt: stamp, total: 2, completed: 1, failed: 0, pending: 1, matched: 1, noMatch: 0, cached: 0,
  previewFailed: 0, failureRevision: null, bytesDone: null, bytesTotal: null, retryAt: null, hasError: false, ...patch });
const sourcePage = patch => ({ items: [source()], total: 1, offset: 0, limit: 30, nextOffset: null, hasMore: false, sourceId: null, ...patch });
const failure = patch => ({ assetId: 'model_one', sourceId: 'source_one', phase: 'metadata', reasonCode: 'identity-mismatch', updatedAt: stamp, ...patch });
const failures = patch => sourcePage({ items: [failure()], ...patch });
const bytes = value => Buffer.byteLength(JSON.stringify(value));
const maximumLabel = maximum => { let value = ''; for (const character of ('😀"\\'.repeat(maximum))) {
  if (Buffer.byteLength(JSON.stringify(value + character)) - 2 > maximum) break; value += character;
} return value; };
const publicOutput = value => assert.doesNotMatch(JSON.stringify(value), /updates-sync-private-secret|private-folder|"(?:path|file|filename|bodyHtml|body|previewUrl|mediaUrl|error|warning|apiKey|raw|current|url)":/);
const rejected = error => error.statusCode === 502;

test('Updates refresh and registered-source consent are independent scopes with no duplicate Tasks lifecycle tools', () => {
  const http = { request() { throw Error('Discovery must stay local.'); } };
  const older = { allowWorkflowWrite: true, allowExecution: true, allowTaskControl: true, allowRuntimeControl: true,
    allowSettingsWrite: true, allowModelDownloads: true, allowCivitaiDownloads: true, allowCurateWrite: true,
    allowStudioWrite: true, allowStudioSubmit: true };
  for (const flags of [{}, older]) {
    const tools = createAwiwTools(http, flags);
    for (const name of reads) assert.deepEqual(find(tools, name).annotations,
      { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    for (const name of writes) assert.equal(tools.some(tool => tool.name === `awiw_${name}`), false);
  }
  assert.equal(createAwiwTools(http).length, 81);
  assert.equal(createAwiwTools(http, { allowUpdatesRefresh: true }).length, 83);
  assert.equal(createAwiwTools(http, { allowSourceSync: true }).length, 82);
  assert.equal(createAwiwTools(http, { ...older, ...options }).length, 130);
  const enabled = createAwiwTools(http, options);
  for (const name of writes) assert.deepEqual(find(enabled, name).annotations,
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true });
  assert.equal(enabled.some(tool => /civitai_source_sync_(?:pause|resume|retry|cancel)$/.test(tool.name)), false);
  assert.equal(enabled.some(tool => tool.name === 'awiw_task_control'), false);
  assert.ok(find(createAwiwTools(http, { allowTaskControl: true }), 'task_control'));
  for (const flag of Object.keys(options)) for (const value of ['true', 1, null, {}, []]) {
    assert.equal(createAwiwTools(http, { [flag]: value }).length, 81);
    assert.throws(() => createAwiwMcpServer({ http, [flag]: value }), /boolean/);
  }
  for (const [flag, key] of [['--allow-updates-refresh', 'allowUpdatesRefresh'], ['--allow-source-sync', 'allowSourceSync']]) {
    assert.deepEqual(parseMcpArgs([flag]), { [key]: true }); assert.ok(MCP_HELP.includes(flag));
    for (const args of [[flag, 'true'], [flag, flag], [flag + '=true'], ['--help', flag]]) assert.throws(() => parseMcpArgs(args));
  }
});

test('Updates and source requests use fixed summary routes and exact owner bodies with the caller signal', async () => {
  const calls = [], signal = new AbortController().signal, summary = { view: 'summary' };
  const tools = createAwiwTools({ async request(request, requestOptions) {
    calls.push({ request, signal: requestOptions.signal });
    if (request.path.includes('/source-sync/failures')) return failures({ sourceId: request.query.sourceId ?? null, offset: request.query.offset, limit: request.query.limit });
    if (request.path.endsWith('/source-sync')) return request.body
      ? { items: request.body.sourceIds.map(sourceId => source({ sourceId, enabled: request.body.action === 'enable', status: request.body.action === 'enable' ? 'queued' : 'disabled' })) }
      : sourcePage({ sourceId: request.query.sourceId ?? null, offset: request.query.offset, limit: request.query.limit });
    if (request.path.endsWith('/text')) return textPage({ offset: request.query.offset, limit: request.query.limit });
    if (request.path === '/api/civitai/updates' || request.path === '/api/civitai/updates/refresh') return updates({ source: request.query.source ?? 'all', offset: request.query.offset ?? 0, limit: request.query.limit ?? 30 });
    return detail();
  } }, options);
  const cases = [
    ['civitai_updates_list', {}, { path: '/api/civitai/updates', query: { ...summary, source: 'all', offset: 0, limit: 30 } }],
    ['civitai_updates_list', { source: 'announcement', q: '한국어', type: 'article', tag: 'news', limit: 100 },
      { path: '/api/civitai/updates', query: { ...summary, source: 'announcement', q: '한국어', type: 'article', tag: 'news', offset: 0, limit: 100 } }],
    ['civitai_update_get', inputs.civitai_update_get, { path: '/api/civitai/updates/announcement/17', query: summary }],
    ['civitai_update_text_read', inputs.civitai_update_text_read, { path: '/api/civitai/updates/announcement/17/text', query: { ...summary, offset: 0, limit: 16000 } }],
    ['civitai_source_sync_list', {}, { path: '/api/civitai/source-sync', query: { ...summary, offset: 0, limit: 30 } }],
    ['civitai_source_sync_failures_list', { sourceId: 'source_one', limit: 1 }, { path: '/api/civitai/source-sync/failures', query: { ...summary, sourceId: 'source_one', offset: 0, limit: 1 } }],
    ['civitai_updates_refresh', {}, { method: 'POST', path: '/api/civitai/updates/refresh', query: summary, body: { source: 'all', force: false } }],
    ['civitai_updates_refresh', { source: 'articles', force: true }, { method: 'POST', path: '/api/civitai/updates/refresh', query: summary, body: { source: 'articles', force: true } }],
    ['civitai_update_refresh', inputs.civitai_update_refresh, { method: 'POST', path: '/api/civitai/updates/announcement/17/refresh', query: summary, body: {} }],
    ['civitai_source_sync_set', inputs.civitai_source_sync_set, { method: 'POST', path: '/api/civitai/source-sync', query: summary, body: { sourceIds: ['source_one'], action: 'enable' } }],
    ['civitai_source_sync_set', { sourceIds: ['source_one'], enabled: false }, { method: 'POST', path: '/api/civitai/source-sync', query: summary, body: { sourceIds: ['source_one'], action: 'disable' } }],
  ];
  for (const [name, input] of cases) await find(tools, name).execute(input, { signal });
  assert.deepEqual(calls.map(call => call.request), cases.map(([, , request]) => request));
  assert.ok(calls.every(call => call.signal === signal && !Object.hasOwn(call.request, 'headers')));
});

test('CivitaiOfficial is supported by list, detail, text and explicit refresh MCP contracts',async()=>{
  const calls=[],officialHeader=header({source:'civitaiofficial',author:'CivitaiOfficial'});
  const tools=createAwiwTools({async request(request){calls.push(request);
    if(request.path.endsWith('/text'))return textPage({source:'civitaiofficial'});
    if(request.path==='/api/civitai/updates'||request.path.endsWith('/updates/refresh'))return updates({source:request.query.source||'all',items:[officialHeader],counts:{changelog:0,announcement:0,justmaier:0,civitaiofficial:1}});
    return detail({item:officialHeader});
  }},{allowUpdatesRefresh:true});
  for(const [name,input] of [
    ['civitai_updates_list',{source:'civitaiofficial'}],
    ['civitai_update_get',{source:'civitaiofficial',updateId:17}],
    ['civitai_update_text_read',{source:'civitaiofficial',updateId:17}],
    ['civitai_updates_refresh',{source:'civitaiofficial',force:true}],
    ['civitai_update_refresh',{source:'civitaiofficial',updateId:17}],
  ])await find(tools,name).execute(input,{});
  assert.equal(calls.length,5);assert.equal(calls[0].query.source,'civitaiofficial');assert.equal(calls[1].path,'/api/civitai/updates/civitaiofficial/17');assert.equal(calls[3].body.source,'civitaiofficial');
});

test('strict inputs reject hidden routes, refresh shortcuts, malformed text, unpinned pages and duplicate folder consent before HTTP', async () => {
  let calls = 0; const tools = createAwiwTools({ async request() { calls++; return {}; } }, options);
  for (const name of [...reads, ...writes]) for (const extra of [{ url: secret }, { path: '../private' }, { cursor: 'guessed' },
    { view: 'raw' }, { apiKey: secret }, { headers: {} }, { body: {} }, { method: 'DELETE' }, { retry: true }, { publish: true }])
    await assert.rejects(find(tools, name).execute({ ...inputs[name], ...extra }));
  for (const source of ['all', 'articles', '', '../announcement', 'announcement\n']) for (const name of ['civitai_update_get', 'civitai_update_refresh', 'civitai_update_text_read'])
    await assert.rejects(find(tools, name).execute({ ...inputs[name], source }));
  for (const updateId of [0, -1, 1.5, 2147483648, '17', null]) await assert.rejects(find(tools, 'civitai_update_get').execute({ source: 'announcement', updateId }));
  for (const value of ['x\n', 'x\r', 'x\u0000', 'x\u0085', 'x\u200b', 'x\ud800']) {
    for (const key of ['q', 'type', 'tag']) await assert.rejects(find(tools, 'civitai_updates_list').execute({ [key]: value }));
    await assert.rejects(find(tools, 'civitai_source_sync_list').execute({ sourceId: value }));
  }
  for (const input of [{ q: 'q'.repeat(513) }, { type: 't'.repeat(129) }, { tag: 't'.repeat(129) }, { limit: 101 }, { offset: 100001 }])
    await assert.rejects(find(tools, 'civitai_updates_list').execute(input));
  for (const input of [{ offset: 1 }, { offset: 131073, revision }, { revision: 'A'.repeat(64) }, { revision: revision + '\n' }, { limit: 32001 }])
    await assert.rejects(find(tools, 'civitai_update_text_read').execute({ ...inputs.civitai_update_text_read, ...input }));
  for (const input of [{ sourceIds: [] }, { sourceIds: ['source_one', 'source_one'] }, { sourceIds: Array.from({ length: 101 }, (_, i) => 'source_' + i) },
    { sourceIds: ['all'], enabled: 'true' }, { sourceIds: ['../source'] }, { action: 'pause' }, { enabled: null }])
    await assert.rejects(find(tools, 'civitai_source_sync_set').execute({ ...inputs.civitai_source_sync_set, ...input }));
  await assert.rejects(find(tools, 'civitai_source_sync_list').execute({ offset: 100001 }));
  await assert.rejects(find(tools, 'civitai_updates_refresh').execute({ force: 'true' }));
  assert.equal(calls, 0);
});

test('saved Updates and source summaries strip private fields while retaining stale cache, archive and failure semantics', async () => {
  const poison = value => Array.isArray(value) ? value.map(poison) : value && typeof value === 'object'
    ? { ...Object.fromEntries(Object.entries(value).map(([key, child]) => [key, poison(child)])), path: secret, file: secret, bodyHtml: secret, error: secret, warning: secret, apiKey: secret, previewUrl: secret, raw: secret } : value;
  let response; const tools = createAwiwTools({ async request() { return poison(response); } }, options);
  response = updates({ items: [header({ bodyStale: true, bodyTruncated: true })], sources: [feed('changelog', { status: 'cached', hasError: true }), feed('articles', { archivePending: 2, archiveErrors: 1 })] });
  const saved = await find(tools, 'civitai_updates_list').execute({}); publicOutput(saved);
  assert.equal(saved.items[0].bodyStale, true); assert.equal(saved.items[0].bodyTruncated, true);
  assert.equal(saved.sources[0].hasError, true); assert.equal(saved.sources[1].archivePending, 2);
  response = detail({ item: header({ bodyStale: true }), cached: true, hasWarning: true });
  const retained = await find(tools, 'civitai_update_refresh').execute(inputs.civitai_update_refresh); publicOutput(retained); assert.equal(retained.hasWarning, true);
  response = sourcePage({ items: [source({ localPaused: true, enabled: true, status: 'paused', hasError: true })] });
  const paused = await find(tools, 'civitai_source_sync_list').execute({}); publicOutput(paused);
  assert.equal(paused.items[0].enabled, true); assert.equal(paused.items[0].localPaused, true);
  response = failures(); const failed = await find(tools, 'civitai_source_sync_failures_list').execute({}); publicOutput(failed);
  assert.equal(failed.items[0].reasonCode, 'identity-mismatch'); assert.equal(failed.items[0].assetId, 'model_one');
});

test('maximum complete Unicode metadata pages and escaped text fit the protocol without losing rows or text', async () => {
  let response; const tools = createAwiwTools({ async request() { return response; } }, options);
  const hostile = maximumLabel(1200);
  response = updates({ items: Array.from({ length: 100 }, (_, i) => header({ id: i + 1, pageUrl: `https://civitai.com/articles/${i + 1}`,
    title: hostile, author: maximumLabel(192), type: maximumLabel(192), tags: Array(12).fill(maximumLabel(128)), tagCount: 12,
    textTruncated: true })), total: 100, limit: 100, counts: { changelog: 0, announcement: 100, justmaier: 0, civitaiofficial: 0 },
    sources: [feed('changelog'), feed('articles', { count: 100, archived: 100 })] });
  const page = await find(tools, 'civitai_updates_list').execute({ limit: 100 });
  assert.equal(page.items.length, 100); assert.deepEqual(page.items.map(item => item.id), Array.from({ length: 100 }, (_, i) => i + 1));
  assert.ok(bytes({ data: page }) < 512000); assert.ok(page.items.every(item => item.textTruncated)); publicOutput(page);
  response = sourcePage({ items: Array.from({ length: 100 }, (_, i) => source({ sourceId: 'source_' + i, name: maximumLabel(512), textTruncated: true })), total: 100, limit: 100 });
  const folders = await find(tools, 'civitai_source_sync_list').execute({ limit: 100 }); assert.equal(folders.items.length, 100); assert.ok(bytes({ data: folders }) < 512000);
  response = textPage({ text: '\ud800'.repeat(32000), total: 32000, limit: 32000, nextOffset: null, bodyTruncated: true });
  const text = await find(tools, 'civitai_update_text_read').execute({ ...inputs.civitai_update_text_read, limit: 32000 });
  assert.equal(text.text, response.text); assert.equal(text.bodyTruncated, true); assert.equal(text.hasMore, false); assert.ok(bytes({ data: text }) < 195000);
});

test('text response validation preserves revision-pinned surrogate boundaries and rejects guessed or conflicting pages', async () => {
  let response = textPage({ text: 'a😀', total: 4, limit: 2, nextOffset: 3, hasMore: true });
  const tools = createAwiwTools({ async request() { return response; } });
  const first = await find(tools, 'civitai_update_text_read').execute({ ...inputs.civitai_update_text_read, limit: 2 });
  assert.equal(first.text, 'a😀'); assert.equal(first.nextOffset, 3);
  response = textPage({ text: 'b', total: 4, offset: 3, limit: 2, nextOffset: null });
  const last = await find(tools, 'civitai_update_text_read').execute({ ...inputs.civitai_update_text_read, offset: first.nextOffset, limit: 2, revision: first.revision });
  assert.equal(first.text + last.text, 'a😀b'); assert.equal(last.hasMore, false);
  response = textPage({ text: 'aX', limit: 1, total: 2 });
  await assert.rejects(find(tools, 'civitai_update_text_read').execute({ ...inputs.civitai_update_text_read, limit: 1 }), rejected);
  for (const patch of [{ source: 'justmaier' }, { id: 18 }, { revision: 'b'.repeat(64) }, { nextOffset: 3 }, { total: 2 },
    { hasMore: true }, { offset: 2 }, { limit: 3 }, { bodyStale: 'false' }]) {
    response = textPage({ text: 'b', total: 4, offset: 3, limit: 2, nextOffset: null, ...patch });
    await assert.rejects(find(tools, 'civitai_update_text_read').execute({ ...inputs.civitai_update_text_read, offset: 3, limit: 2, revision }), rejected);
  }
});

test('summary responses fail closed on conflicting identities, dishonest paging or an accepted consent result for the wrong source', async () => {
  let response; const tools = createAwiwTools({ async request() { return response; } }, options);
  for (const patch of [{ item: header({ id: 18 }) }, { item: header({ source: 'justmaier' }) }, { cached: 'true' }, { hasWarning: 'false' }]) {
    response = detail(patch); await assert.rejects(find(tools, 'civitai_update_get').execute(inputs.civitai_update_get), rejected);
  }
  for (const patch of [{ offset: 1 }, { limit: 31 }, { hasMore: true }, { total: 0 }, { items: Array(101).fill(header()) }]) {
    response = updates(patch); await assert.rejects(find(tools, 'civitai_updates_list').execute({}), rejected);
  }
  for (const patch of [{ sourceId: 'other' }, { items: [source({ sourceId: 'other' })] }, { items: [source({ status: 'made-up' })] },
    { items: [source({ total: -1 })] }, { items: [source({ completed: 3 })] }, { items: [source({ failed: 2 })] },
    { items: [source({ pending: 2 })] }, { items: [source({ matched: 3 })] }, { items: [source({ bytesDone: 3, bytesTotal: 2 })] },
    { hasMore: true }, { nextOffset: 1 }]) {
    response = sourcePage({ sourceId: 'source_one', ...patch });
    await assert.rejects(find(tools, 'civitai_source_sync_list').execute({ sourceId: 'source_one' }), rejected);
  }
  for (const items of [[source({ sourceId: 'other', enabled: true })], [source({ enabled: false })], [], [source({ enabled: true }), source({ enabled: true })]]) {
    response = { items }; await assert.rejects(find(tools, 'civitai_source_sync_set').execute(inputs.civitai_source_sync_set), rejected);
  }
  response = { items: [source({ sourceId: 'source_two', enabled: true }), source({ enabled: true })] };
  const changed = await find(tools, 'civitai_source_sync_set').execute({ sourceIds: ['source_one', 'source_two'], enabled: true });
  assert.deepEqual(new Set(changed.items.map(item => item.sourceId)), new Set(['source_one', 'source_two']));
});

test('uncertain refresh or consent replies are sanitized and never trigger automatic mutation replay', async t => {
  const calls = []; let status = 504;
  const http = createAwiwHttpClient({ url: 'http://127.0.0.1:4173', fetchImpl: async (url, request) => {
    calls.push({ url: String(url), method: request.method }); return Response.json({ error: { message: secret } }, { status });
  } }); t.after(() => http.close());
  const tools = createAwiwTools(http, options);
  for (const code of [400, 409, 499, 500, 502, 504]) for (const name of writes) {
    status = code; const before = calls.length;
    await assert.rejects(find(tools, name).execute(inputs[name]), error => error.statusCode === code && !error.message.includes(secret));
    assert.equal(calls.length, before + 1);
  }
  const requests = [], recovery = createAwiwTools({ async request(request) {
    requests.push(request); if (request.method === 'POST') throw Object.assign(Error(secret), { statusCode: 504 });
    return sourcePage({ sourceId: 'source_one', items: [source({ enabled: true, status: 'queued' })] });
  } }, options);
  await assert.rejects(find(recovery, 'civitai_source_sync_set').execute(inputs.civitai_source_sync_set));
  assert.equal((await find(recovery, 'civitai_source_sync_list').execute({ sourceId: 'source_one' })).items[0].enabled, true);
  assert.equal(requests.length, 2); assert.equal(requests.filter(request => request.method === 'POST').length, 1);
});
