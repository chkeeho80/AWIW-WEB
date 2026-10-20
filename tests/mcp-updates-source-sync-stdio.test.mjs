import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { mkdtemp, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createCivitaiUpdatesService } from '../backend/civitai-updates.mjs';
import { createCivitaiSourceSync } from '../backend/civitai-source-sync.mjs';
import { createSourceSyncHttpHandler } from '../backend/civitai-source-sync-http.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url)), cwd = fileURLToPath(new URL('../', import.meta.url));
const stamp = '2026-10-02T00:00:00.000Z', secret = 'updates-source-protocol-private-secret';
const reads = ['civitai_updates_list', 'civitai_update_get', 'civitai_update_text_read', 'civitai_source_sync_list', 'civitai_source_sync_failures_list'];
const writes = ['civitai_updates_refresh', 'civitai_update_refresh', 'civitai_source_sync_set'];
const olderFlags = ['--allow-workflow-write', '--allow-execution', '--allow-task-control', '--allow-runtime-control', '--allow-settings-write', '--allow-model-downloads', '--allow-civitai-downloads', '--allow-curate-write', '--allow-studio-write', '--allow-studio-submit'];
const newFlags = ['--allow-updates-refresh', '--allow-source-sync'];
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const body = 'a😀b' + '한국어 '.repeat(9000);
const change = id => ({ id, title: 'Saved release ' + id, effectiveAt: stamp, updatedAt: stamp,
  content: `<p>${id === 1 ? body.match(/[\s\S]{1,1000}/g).join('</p><p>') : 'Local body ' + id}</p>`,
  type: 'feature', tags: ['generation'], sticky: false, disabled: false, privatePath: secret });
const article = content => ({ id: 17, title: 'Saved article', publishedAt: stamp, updatedAt: stamp, tags: [{ name: 'announcement' }],
  user: { username: 'JustMaier', apiKey: secret }, ...(content === undefined ? {} : { content: `<p>${content}</p>` }),
  coverImage: { url: 'https://image.civitai.com/private-cover', nsfwLevel: 1 }, private: secret });

async function until(read, predicate) {
  for (let count = 0; count < 300; count++) { const value = await read(); if (predicate(value)) return value; await new Promise(resolve => setTimeout(resolve, 5)); }
  throw Error('Isolated owner did not reach the expected state.');
}

// Real cache/queue owners and real summary dispatchers; all provider, folder and
// model data belongs to this temporary fixture. No user store or remote service
// can be reached by these stdio processes.
async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'awiw-mcp-updates-sync-'))), dataDir = join(root, 'state');
  const state = { requests: [], providers: [], consent: [], syncCalls: [], poison: false, transform: null,
    articleContent: null, providerFailure: false, failWriteReply: false, holdWriteReply: false, accepted: deferred(), disconnected: deferred() };
  const fetchImpl = async (raw, request) => {
    const url = new URL(raw); state.providers.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), request });
    assert.equal(url.hostname, 'civitai.com'); assert.equal(request.headers.Authorization, undefined);
    if (state.providerFailure) return Response.json({ error: secret }, { status: 503 });
    if (url.pathname === '/api/trpc/changelog.getInfinite') return Response.json({ result: { data: { json: { items: [change(1), change(2), change(3)] } } } });
    if (url.pathname === '/api/v1/articles') return Response.json({ items: url.searchParams.get('username')==='CivitaiOfficial'?[]:[article()], metadata: {} });
    if (url.pathname === '/api/v1/articles/17') return state.articleContent === null ? Response.json({ error: secret }, { status: 503 }) : Response.json(article(state.articleContent));
    throw Error('Unexpected media or provider request ' + secret);
  };
  const sources = ['source_one', 'source_two'].map((id, index) => ({ id, name: 'Registered folder ' + index, path: join(root, 'private-models-' + index),
    status: 'ready', modelCount: index ? 0 : 1, lastScanAt: stamp, civitaiAutoSync: false, userPaused: false, error: secret }));
  const model = { id: 'model_one', sourceId: 'source_one', name: 'private-model.safetensors', file: join(root, 'private-model.safetensors'),
    path: join(root, 'private-model.safetensors'), availability: 'available', fileRevision: 'fixture-exact-revision' };
  const listeners = new Set(), library = { listSources: () => sources, getModel: id => id === model.id ? model : null,
    listModels: input => ({ items: input.sourceId === 'source_one' && input.offset === 0 ? [model] : [], total: input.sourceId === 'source_one' ? 1 : 0 }),
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); }, isSourceBusy: () => false,
    async setSourceAutoSync(id, enabled) { state.consent.push({ id, enabled }); const folder = sources.find(source => source.id === id); folder.civitaiAutoSync = enabled;
      for (const listener of listeners) listener({ type: 'auto-sync-changed', sourceId: id }); return folder; } };
  let db, sync, updates;
  const open = async () => { updates = await createCivitaiUpdatesService({ dataDir, fetchImpl, getContentRatings: () => ({ configured: true, mask: 1, revision: 7 }) });
    db = new DatabaseSync(join(root, 'source-sync.sqlite3')); sync = createCivitaiSourceSync({ db, library, retryBaseMs: 1,
      syncOne: async input => { state.syncCalls.push(input.id); throw Object.assign(Error(secret), { statusCode: 409, reasonCode: 'identity-mismatch' }); } });
    await sync.waitForIdle(); };
  await open(); await updates.operations.refreshUpdates({ source: 'all' });
  await until(() => updates.operations.listUpdates({}), result => result.sources.find(source => source.id === 'articles').archivePending === 0);
  const poison = value => Array.isArray(value) ? value.map(poison) : value && typeof value === 'object'
    ? { ...Object.fromEntries(Object.entries(value).map(([key, child]) => [key, poison(child)])), path: secret, file: secret, bodyHtml: secret,
      apiKey: secret, error: secret, warning: secret, previewUrl: 'https://signed.example/' + secret, raw: { secret } } : value;
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://127.0.0.1'), requestBody = raw ? JSON.parse(raw) : undefined;
    const request = { method: req.method, path: url.pathname, query: url.searchParams, body: requestBody };
    state.requests.push({ ...request, query: Object.fromEntries(url.searchParams), marker: req.headers['x-awiw-request'] });
    const controller = new AbortController(); res.once('close', () => { if (!res.writableEnded) { controller.abort(); state.disconnected.resolve(); } });
    const json = (value, status = 200) => { if (res.destroyed) return; const bytes = JSON.stringify(value); res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bytes) }); res.end(bytes); };
    try {
      const result = await updates.handle({ ...request, signal: controller.signal }) ?? await createSourceSyncHttpHandler(sync.operations)({ ...request, signal: controller.signal });
      if (!result) return json({ error: secret }, 404); assert.equal(result.file, undefined);
      if (req.method === 'POST' && state.failWriteReply) { state.failWriteReply = false; return json({ error: { message: secret } }, 502); }
      if (req.method === 'POST' && state.holdWriteReply) { state.holdWriteReply = false; state.accepted.resolve(result.data); return; }
      const output = state.transform ? state.transform(result.data, state.requests.at(-1)) : result.data;
      json(state.poison ? poison(output) : output, result.status ?? 200);
    } catch (error) { json({ error: { message: error.message, path: secret, apiKey: secret } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await updates.close(); await sync.close(); db.close();
    const child = relative(await realpath(tmpdir()), root); assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(root, { recursive: true, force: true }); });
  return { state, sources, url: `http://127.0.0.1:${server.address().port}`, get updates() { return updates; }, get sync() { return sync; },
    async reopen() { await updates.close(); await sync.close(); db.close(); await open(); } };
}

async function connect(t, url, flags = [], mode = 'legacy') {
  const client = new Client({ name: 'awiw-updates-sync-protocol-fixture', version: '1' }, { versionNegotiation: { mode } }), errors = [];
  client.onerror = error => errors.push(error);
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, '--timeout-ms', '10000', ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += chunk; }); t.after(async () => client.close()); await client.connect(transport);
  const call = (name, args = {}, options) => client.callTool({ name: 'awiw_' + name, arguments: args }, options);
  const data = async (name, args = {}) => { const result = await call(name, args); assert.notEqual(result.isError, true, JSON.stringify(result)); return result.structuredContent.data; };
  return { client, call, data, errors, stderr: () => stderr };
}
function assertPublic(value) { assert.doesNotMatch(JSON.stringify(value), /updates-source-protocol-private-secret|signed\.example|private-model|"(?:path|file|filename|bodyHtml|body|error|warning|previewUrl|apiKey|raw|current)":/); }
function assertError(result, status) { assert.equal(result.isError, true); assert.equal(result.structuredContent.error.status, status); assert.doesNotMatch(JSON.stringify(result), new RegExp(secret)); }

for (const flags of [[], olderFlags]) test(`new refresh and consent mutations stay absent under existing scopes: ${flags.length ? 'ten existing scopes' : 'default'}`, { timeout: 20000 }, async t => {
  const f = await fixture(t), { client, call } = await connect(t, f.url, flags), before = f.state.providers.length;
  const tools = (await client.listTools()).tools; assert.equal(tools.length, flags.length ? 127 : 81);
  for (const name of reads) assert.ok(tools.some(tool => tool.name === `awiw_${name}`));
  for (const name of writes) { assert.equal(tools.some(tool => tool.name === `awiw_${name}`), false);
    await call(name, {}).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /tool|found|available/i)); }
  assert.equal(f.state.requests.length, 0); assert.equal(f.state.providers.length, before); assert.deepEqual(f.state.consent, []);
});

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) test(`official ${era} SDK reads saved caches and invokes explicit refresh/consent through real owner summaries`, { timeout: 25000 }, async t => {
  const f = await fixture(t), { client, data, errors, stderr } = await connect(t, f.url, newFlags, mode);
  assert.equal(client.getProtocolEra(), era); assert.equal(client.getServerVersion().version, '0.23.0');
  const tools = (await client.listTools()).tools; assert.equal(tools.length, 84);
  for (const name of [...reads, ...writes]) { const tool = tools.find(tool => tool.name === `awiw_${name}`); assert.equal(tool.inputSchema.additionalProperties, false); }
  assert.equal(tools.some(tool => tool.name === 'awiw_task_control'), false);
  const before = f.state.providers.length; f.state.poison = true;
  const page = await data('civitai_updates_list', { source: 'changelog', limit: 2 }); assert.equal(page.total, 3); assert.equal(page.hasMore, true); assertPublic(page);
  const remainder = await data('civitai_updates_list', { source: 'changelog', offset: 2, limit: 2 }); assert.equal(remainder.items.length, 1); assert.equal(remainder.hasMore, false);
  const article = await data('civitai_update_get', { source: 'announcement', updateId: 17 }); assert.equal(article.item.bodyCached, false); assert.equal(article.item.revision, null); assertPublic(article);
  assert.equal(f.state.providers.length, before, 'Cached header reads must not fetch missing bodies');
  const folders = await data('civitai_source_sync_list', { limit: 1 }); assert.equal(folders.total, 2); assert.equal(folders.nextOffset, 1); assertPublic(folders);
  assert.equal((await data('civitai_source_sync_list', { offset: folders.nextOffset, limit: 1 })).items[0].sourceId, 'source_two');
  const enabled = await data('civitai_source_sync_set', { sourceIds: ['source_one'], enabled: true }); assert.equal(enabled.items[0].enabled, true); assertPublic(enabled);
  await f.sync.waitForIdle(); const failures = await data('civitai_source_sync_failures_list', { sourceId: 'source_one', limit: 1 });
  assert.equal(failures.items[0].assetId, 'model_one'); assert.equal(failures.items[0].reasonCode, 'identity-mismatch'); assertPublic(failures);
  assert.equal((await data('civitai_source_sync_set', { sourceIds: ['source_one'], enabled: false })).items[0].enabled, false);
  f.state.articleContent = 'Cached article full body';
  const refreshed = await data('civitai_update_refresh', { source: 'announcement', updateId: 17 }); assert.equal(refreshed.item.bodyCached, true); assertPublic(refreshed);
  assert.equal((await data('civitai_update_text_read', { source: 'announcement', updateId: 17 })).text.includes(f.state.articleContent), true);
  f.state.providerFailure = true; const retained = await data('civitai_updates_refresh', { source: 'changelog', force: true });
  assert.equal(retained.source, 'all'); assert.equal(retained.sources[0].hasError, true); assert.equal(retained.sources[0].status, 'cached'); assertPublic(retained);
  assert.ok(f.state.requests.filter(request => request.method === 'POST').every(request => request.marker === '1'));
  assert.deepEqual(errors, []); assert.doesNotMatch(stderr(), /updates-source-protocol-private-secret/);
});

test('cached text pages preserve surrogate pairs, pin the full body revision and retain cache across restart', { timeout: 25000 }, async t => {
  const f = await fixture(t), { data, call } = await connect(t, f.url), before = f.state.providers.length;
  const raw = (await f.updates.operations.getUpdate({ source: 'changelog', id: 1 })).item.body;
  const first = await data('civitai_update_text_read', { source: 'changelog', updateId: 1, limit: 2 });
  assert.equal(first.text, 'a😀'); assert.equal(first.nextOffset, 3); assert.match(first.revision, /^[a-f0-9]{64}$/);
  let text = first.text, cursor = first.nextOffset;
  while (cursor !== null) { const page = await data('civitai_update_text_read', { source: 'changelog', updateId: 1, offset: cursor, limit: 32000, revision: first.revision }); text += page.text; cursor = page.nextOffset; }
  assert.equal(text, raw); assert.equal(f.state.providers.length, before);
  assertError(await call('civitai_update_text_read', { source: 'announcement', updateId: 17 }), 409);
  assertError(await call('civitai_update_text_read', { source: 'changelog', updateId: 1, revision: 'b'.repeat(64) }), 409);
  await f.reopen(); assert.equal((await data('civitai_update_get', { source: 'changelog', updateId: 1 })).item.revision, first.revision);
  assert.equal(f.state.providers.length, before);
});

test('SDK schemas reject mutation shortcuts and unpinned pages before HTTP while unknown registered IDs reject before writes', { timeout: 25000 }, async t => {
  const f = await fixture(t), { client, call } = await connect(t, f.url, [...olderFlags, ...newFlags]); assert.equal((await client.listTools()).tools.length, 130);
  for (const [name, args] of [
    ['civitai_updates_list', { source: 'articles' }], ['civitai_updates_list', { q: 'bad\nfilter' }], ['civitai_updates_list', { q: '\ud800' }], ['civitai_updates_list', { cursor: 'guess' }],
    ['civitai_updates_list', { offset: 100001 }], ['civitai_update_get', { source: 'announcement', updateId: '17' }],
    ['civitai_update_get', { source: 'announcement', updateId: 2147483648 }], ['civitai_update_text_read', { source: 'changelog', updateId: 1, offset: 1 }],
    ['civitai_update_text_read', { source: 'changelog', updateId: 1, revision: 'A'.repeat(64) }], ['civitai_updates_refresh', { force: 'true' }],
    ['civitai_update_refresh', { source: 'announcement', updateId: 17, body: {} }], ['civitai_source_sync_set', { sourceIds: ['source_one', 'source_one'], enabled: true }],
    ['civitai_source_sync_set', { sourceIds: ['source_one'], enabled: true, action: 'resume' }], ['civitai_source_sync_set', { sourceIds: ['C:/private'], enabled: true }],
    ['civitai_source_sync_list', { sourceId: 'source_one\n' }], ['civitai_source_sync_failures_list', { failureRevision: stamp }],
  ]) { const count = f.state.requests.length; await call(name, args).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /argument|schema|invalid|validation/i)); assert.equal(f.state.requests.length, count); }
  assertError(await call('civitai_source_sync_set', { sourceIds: ['source_one', 'missing'], enabled: true }), 400);
  assert.deepEqual(f.state.consent, []); assert.equal(f.sources[0].civitaiAutoSync, false);
});

test('receipt projections fail closed for wrong metadata identities, corrupt text paging or consent for an unselected source', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, newFlags);
  for (const [name, args, transform] of [
    ['civitai_update_get', { source: 'changelog', updateId: 1 }, value => ({ ...value, item: { ...value.item, id: 2 } })],
    ['civitai_updates_list', {}, value => ({ ...value, items: [value.items[0], value.items[0], ...value.items.slice(2)] })],
    ['civitai_update_text_read', { source: 'changelog', updateId: 1 }, value => ({ ...value, nextOffset: value.nextOffset + 1 })],
    ['civitai_update_text_read', { source: 'changelog', updateId: 1, limit: 1 }, value => ({ ...value, text: 'aX', total: 2, nextOffset: null, hasMore: false })],
    ['civitai_source_sync_list', {}, value => ({ ...value, items: value.items.map(item => ({ ...item, enabled: 'false' })) })],
    ['civitai_source_sync_set', { sourceIds: ['source_one'], enabled: false }, value => ({ items: value.items.map(item => ({ ...item, sourceId: 'source_two' })) })],
  ]) { f.state.transform = transform; assertError(await call(name, args), 502); }
  f.state.transform = null; assert.equal((await data('civitai_source_sync_list', { sourceId: 'source_one' })).items[0].sourceId, 'source_one');
});

test('lost and cancelled accepted consent replies are recovered by reading state without replaying mutations', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data, errors } = await connect(t, f.url, newFlags);
  f.state.failWriteReply = true; assertError(await call('civitai_source_sync_set', { sourceIds: ['source_one'], enabled: true }), 502);
  assert.equal((await data('civitai_source_sync_list', { sourceId: 'source_one' })).items[0].enabled, true);
  assert.equal(f.state.consent.length, 1); assert.equal(f.state.requests.filter(request => request.method === 'POST').length, 1);
  f.state.holdWriteReply = true; const controller = new AbortController();
  const pending = call('civitai_source_sync_set', { sourceIds: ['source_one'], enabled: false }, { signal: controller.signal });
  const rejected = assert.rejects(pending, /cancel|abort|stop waiting/i); const accepted = await f.state.accepted.promise; assert.equal(accepted.items[0].enabled, false);
  controller.abort('stop waiting'); await rejected; await f.state.disconnected.promise;
  assert.equal((await data('civitai_source_sync_list', { sourceId: 'source_one' })).items[0].enabled, false);
  assert.equal(f.state.consent.length, 2); assert.equal(f.state.requests.filter(request => request.method === 'POST').length, 2);
  await f.reopen(); assert.equal((await data('civitai_source_sync_list', { sourceId: 'source_one' })).items[0].enabled, false); assert.deepEqual(errors, []);
});

test('an article refresh changes the cached text revision even when the upstream timestamp is unchanged', { timeout: 20000 }, async t => {
  const f = await fixture(t), { data, call } = await connect(t, f.url, ['--allow-updates-refresh']);
  f.state.articleContent = 'First cached article'; await data('civitai_update_refresh', { source: 'announcement', updateId: 17 });
  const first = await data('civitai_update_text_read', { source: 'announcement', updateId: 17 });
  f.state.articleContent = 'Second cached article'; await data('civitai_update_refresh', { source: 'announcement', updateId: 17 });
  const second = await data('civitai_update_text_read', { source: 'announcement', updateId: 17 }); assert.notEqual(second.revision, first.revision);
  assertError(await call('civitai_update_text_read', { source: 'announcement', updateId: 17, revision: first.revision }), 409);
});
