import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { mkdtemp, mkdir, readFile, writeFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createCivitaiService } from '../backend/civitai.mjs';
import { normalizeVersion } from '../backend/civitai-client.mjs';
import { createCivitaiStudioService } from '../backend/civitai-studio.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const secret = 'studio-resource-protocol-fixture-secret';
const reads = ['resources_list', 'resource_profile_read', 'resource_previews_read'];
const writes = ['resource_profile_update', 'resource_recent_record', 'resource_favorite_set'];
const otherFlags = ['--allow-workflow-write', '--allow-execution', '--allow-task-control', '--allow-runtime-control', '--allow-settings-write', '--allow-model-downloads', '--allow-civitai-downloads', '--allow-curate-write', '--allow-studio-submit'];
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const gate = () => ({ entered: deferred(), release: deferred(), finished: deferred() });
const rawVersion = id => ({ id, modelId: id + 1000, name: 'Version ' + id, baseModel: 'SDXL', files: [], apiKey: secret,
  images: [{ id: id * 10, url: `https://image.civitai.com/studio/${id}-mature.jpg?token=${secret}`, browsingLevel: 16 },
    { id: id * 10 + 1, url: `https://image.civitai.com/studio/${id}-pg.jpg?token=${secret}`, browsingLevel: 1 }] });
const rawModel = (id, creator = 'MyCreator') => ({ id: id + 1000, name: 'Model ' + id, type: 'LORA', creator: { username: creator, apiKey: secret }, modelVersions: [rawVersion(id)], apiKey: secret });

// Both the Studio resource owner and Civitai catalog/cache are real. Provider
// responses and Gallery snapshots are isolated fixtures; no external request,
// model transfer or user settings can be reached through this server.
async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-mcp-studio-resources-'))), dataDir = join(base, 'state'), galleryDir = join(base, 'private-gallery');
  await mkdir(galleryDir); const galleryFile = join(galleryDir, 'image.png'); await writeFile(galleryFile, 'isolated Gallery image');
  const state = { calls: [], requests: [], galleryReads: [], models: [rawModel(11), rawModel(22, 'OtherCreator')], providerCursor: 'provider-resource-next', holdProvider: null,
    holdToken: null, poison: false, transform: null, providerStatus: 200, failWriteReply: false, holdWriteReply: false, accepted: deferred(), disconnected: deferred() };
  const library = { listSources: () => [], listResourceModels: () => [], listModels: () => ({ items: [], total: 0 }), getModel: () => null };
  const fetchImpl = async (value, options = {}) => {
    const url = new URL(String(value)); state.calls.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), signal: options.signal });
    if (state.holdProvider) { const wait = state.holdProvider; wait.entered.resolve(options); await wait.release.promise; wait.finished.resolve(); }
    if (state.providerStatus !== 200) return Response.json({ error: { message: secret, path: galleryDir } }, { status: state.providerStatus });
    if (url.pathname === '/api/v1/models') return Response.json({ items: state.models, metadata: { nextCursor: state.providerCursor } });
    const versionId = Number(url.pathname.match(/^\/api\/v1\/model-versions\/(\d+)$/)?.[1]);
    if (versionId) return Response.json(state.models.flatMap(model => model.modelVersions).find(version => version.id === versionId));
    const modelId = Number(url.pathname.match(/^\/api\/v1\/models\/(\d+)$/)?.[1]);
    if (modelId) return Response.json(state.models.find(model => model.id === modelId));
    throw new Error('Unexpected provider or payload request ' + url.pathname + ' ' + secret);
  };
  const civitaiOptions = { dataDir, library, fetchImpl };
  let civitai = await createCivitaiService(civitaiOptions);
  await civitai.operations.saveContentRatings({ levels: ['PG'] }); await civitai.operations.saveSettings({ apiKey: secret });
  for (const model of state.models) civitai.storeVersion(normalizeVersion(model.modelVersions[0], model));
  const gallery = { async detail(id) { state.galleryReads.push(id); assert.equal(id, 'image_one'); return { id, file: 'image.png', mediaType: 'image', width: 512, height: 768, size: (await readFile(galleryFile)).length,
    metadata: { positive: 'Fixture prompt', negative: '', parameters: [], references: [{ versionId: 11, type: 'LORA', name: 'Model 11' }] } }; } };
  const tokenProvider = async () => { if (state.holdToken) { const wait = state.holdToken; wait.entered.resolve(); await wait.release.promise; wait.finished.resolve(); } return secret; };
  const studioOptions = () => ({ dataDir, client: civitai.client, civitai, tokenProvider, galleryProvider: () => gallery,
    fetchImpl: async () => { throw new Error('Unexpected Studio media transfer ' + secret); } });
  let studio = await createCivitaiStudioService(studioOptions());
  const db = new DatabaseSync(join(dataDir, 'studio.sqlite3'));
  const poison = value => Array.isArray(value) ? value.map(poison) : value && typeof value === 'object'
    ? { ...Object.fromEntries(Object.entries(value).map(([key, item]) => [key, poison(item)])), apiKey: secret, path: galleryDir,
      thumbnailUrl: `https://signed.example/image?token=${secret}`, previewUrl: secret, raw: { secret }, error: secret }
    : value;
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://127.0.0.1'), body = raw ? JSON.parse(raw) : undefined;
    state.requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, marker: req.headers['x-awiw-request'] });
    const controller = new AbortController(); res.once('close', () => { if (!res.writableEnded) { controller.abort(); state.disconnected.resolve(); } });
    const json = (data, status = 200) => { if (res.destroyed) return; const bytes = JSON.stringify(data); res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bytes), ...(status >= 400 ? { Connection: 'close' } : {}) }); res.end(bytes); };
    try {
      const result = await studio.handle({ method: req.method, path: url.pathname, query: url.searchParams, body, signal: controller.signal });
      if (!result) return json({ error: secret }, 404); assert.equal(result.file, undefined, 'No resource tool may read media bytes');
      if (req.method !== 'GET' && state.failWriteReply) { state.failWriteReply = false; return json({ error: { message: secret, path: galleryDir } }, 502); }
      if (req.method !== 'GET' && state.holdWriteReply) { state.holdWriteReply = false; state.accepted.resolve(result.data); return; }
      const output = state.transform ? state.transform(result.data, state.requests.at(-1)) : result.data;
      json(state.poison ? poison(output) : output, result.status ?? 200);
    } catch (error) { json({ error: { message: error.message, apiKey: secret, path: galleryDir } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => {
    state.holdToken?.release.resolve(); state.holdProvider?.release.resolve(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    await studio.close(); await civitai.close(); db.close();
    const child = relative(await realpath(tmpdir()), base); assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(base, { recursive: true, force: true });
  });
  const rows = () => db.prepare('SELECT * FROM studio_resources ORDER BY version_id').all().map(row => ({ ...row }));
  const settings = () => db.prepare('SELECT * FROM settings ORDER BY key').all().map(row => ({ ...row }));
  return { base, dataDir, state, db, rows, settings, url: `http://127.0.0.1:${server.address().port}`, get studio() { return studio; }, get civitai() { return civitai; },
    async reopen() { await studio.close(); await civitai.close(); civitai = await createCivitaiService(civitaiOptions); studio = await createCivitaiStudioService(studioOptions()); } };
}

async function connect(t, url, flags = [], mode = 'legacy') {
  const client = new Client({ name: 'awiw-studio-resources-protocol-fixture', version: '1' }, { versionNegotiation: { mode } }), errors = [];
  client.onerror = error => errors.push(error);
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, '--timeout-ms', '10000', ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += chunk; }); t.after(async () => client.close()); await client.connect(transport);
  const call = (name, args = {}, options) => client.callTool({ name: 'awiw_civitai_studio_' + name, arguments: args }, options);
  const data = async (name, args) => { const result = await call(name, args); assert.notEqual(result.isError, true, JSON.stringify(result)); return result.structuredContent.data; };
  return { client, call, data, errors, stderr: () => stderr };
}
function assertPublic(value) { assert.doesNotMatch(JSON.stringify(value), /studio-resource-protocol-fixture-secret|signed\.example|private-gallery|"(?:apiKey|path|thumbnailUrl|previewUrl|posterUrl|images|files|raw|error|warning|url)":/); }
function assertError(result, status) { assert.equal(result.isError, true); assert.equal(result.structuredContent.error.status, status); assertPublic(result.structuredContent.data ?? result.content); }

for (const flags of [[], otherFlags]) {
  test(`Studio resource mutations require the local Studio scope: ${flags.join(' ') || 'default'}`, { timeout: 20000 }, async t => {
    const f = await fixture(t), { client, call } = await connect(t, f.url, flags), tools = (await client.listTools()).tools;
    assert.equal(tools.length, flags.length ? 111 : 81); assert.equal(f.state.requests.length, 0); assert.equal(f.state.calls.length, 0);
    for (const name of reads) assert.ok(tools.some(tool => tool.name === 'awiw_civitai_studio_' + name));
    for (const [name, args] of [['resource_profile_update', { username: 'NewCreator' }], ['resource_recent_record', { versionId: 11 }], ['resource_favorite_set', { versionId: 11, favorite: true }]]) {
      assert.equal(tools.some(tool => tool.name === 'awiw_civitai_studio_' + name), false);
      await call(name, args).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /tool|found|available/i));
    }
    assert.equal(f.state.requests.length, 0); assert.equal(f.state.calls.length, 0); assert.deepEqual(f.rows(), []); assert.deepEqual(f.settings(), []);
  });
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`Studio resource profile, recent history and favorites persist through ${era} official SDK stdio`, { timeout: 30000 }, async t => {
    const f = await fixture(t), { client, call, data, errors, stderr } = await connect(t, f.url, ['--allow-studio-write'], mode);
    assert.equal(client.getProtocolEra(), era); assert.equal(client.getServerVersion().version, '0.23.0'); const tools = (await client.listTools()).tools; assert.equal(tools.length, 97);
    for (const name of writes) { const tool = tools.find(tool => tool.name === 'awiw_civitai_studio_' + name); assert.ok(tool); assert.equal(tool.inputSchema.additionalProperties, false);
      assert.deepEqual(tool.annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }); }
    for (const name of ['awiw_workflow_submit', 'awiw_civitai_download_start', 'awiw_civitai_studio_draft_submit', 'awiw_civitai_studio_draft_review', 'awiw_civitai_studio_draft_recover']) assert.equal(tools.some(tool => tool.name === name), false);
    assert.equal(f.state.requests.length, 0); const profile = await data('resource_profile_read'); assert.deepEqual(profile, { username: '', hasApiKey: true, accountVerified: false });
    assert.deepEqual(await data('resource_profile_update', { username: ' @MyCreator ' }), { username: 'MyCreator', hasApiKey: true, accountVerified: false });
    const draft = await f.studio.operations.createDraft({ kind: 'article', title: 'Unchanged draft' });
    const selected = await data('resource_recent_record', { versionId: 11 }); assert.equal(selected.resource.id, 11); assert.equal(selected.resource.favorite, false); assert.equal(selected.resource.previewAvailable, true); assertPublic(selected);
    const favorite = await data('resource_favorite_set', { versionId: 11, favorite: true }); assert.equal(favorite.resource.favorite, true); assert.equal(favorite.resource.modelId, 1011); assertPublic(favorite);
    await data('resource_recent_record', { versionId: 22 });
    const recent = await data('resources_list'); assert.equal(recent.source, 'recent'); assert.deepEqual(new Set(recent.items.map(item => item.id)), new Set([11, 22])); assertPublic(recent);
    const favorites = await data('resources_list', { source: 'favorites', q: 'Model 11' }); assert.deepEqual(favorites.items.map(item => item.id), [11]); assert.equal(favorites.items[0].favorite, true); assert.equal(favorites.accountVerified, false);
    const unchanged = await f.studio.operations.getDraft({ draftId: draft.id }); assert.equal(unchanged.revision, 1); assert.deepEqual(unchanged.images, []);
    assertError(await call('resource_recent_record', { versionId: 999 }), 404);
    await f.reopen(); assert.equal((await data('resource_profile_read')).username, 'MyCreator'); assert.deepEqual((await data('resources_list', { source: 'favorites' })).items.map(item => item.id), [11]);
    const catalogDb = new DatabaseSync(join(f.dataDir, 'civitai.sqlite3')); catalogDb.exec('DELETE FROM versions'); catalogDb.close();
    const fromStoredIdentity = await data('resource_recent_record', { versionId: 11 }); assert.equal(fromStoredIdentity.resource.modelName, 'Model 11'); assert.equal(fromStoredIdentity.resource.previewAvailable, false);
    assert.equal((await data('resource_favorite_set', { versionId: 11, favorite: false })).resource.favorite, false);
    await f.reopen(); assert.deepEqual((await data('resources_list', { source: 'favorites' })).items, []); assert.equal((await data('resources_list')).items.length, 2);
    assert.deepEqual(await data('resource_profile_update', { username: '@ ' }), { username: '', hasApiKey: true, accountVerified: false }); assert.equal((await data('resources_list', { source: 'mine' })).items.length, 0);
    const raw = await f.studio.handle({ method: 'GET', path: '/api/civitai/studio/resources', query: new URLSearchParams({ source: 'recent' }) }); assert.equal(raw.data.items.length, 2); assert.ok(Object.hasOwn(raw.data.items[0], 'thumbnailUrl'));
    const rawProfile = await f.studio.handle({ method: 'GET', path: '/api/civitai/studio/resource-profile' }); assert.deepEqual(rawProfile.data, { username: '', hasApiKey: true });
    assert.equal(f.state.calls.length, 0); assert.equal(f.state.galleryReads.length, 0); assert.ok(f.state.requests.every(request => request.marker === '1' && request.query.view === 'summary'));
    assert.equal(f.state.requests.some(request => /submit|review|recover|download|media/.test(request.path)), false); assert.deepEqual(errors, []); assert.equal(stderr(), '');
  });
}

test('default resource reads preserve unseeded Studio history and preview hydration remains local', { timeout: 20000 }, async t => {
  const f = await fixture(t); await f.studio.operations.createDraft({ kind: 'images', imageIds: ['image_one'] });
  const beforeRows = f.rows(), beforeSettings = f.settings(), beforeGallery = f.state.galleryReads.length;
  const { client, data } = await connect(t, f.url); const tools = (await client.listTools()).tools;
  for (const name of reads) { const hints = tools.find(tool => tool.name === 'awiw_civitai_studio_' + name).annotations; assert.equal(hints.readOnlyHint, true); assert.equal(hints.idempotentHint, true); assert.equal(hints.destructiveHint, false); }
  assert.equal(tools.find(tool => tool.name === 'awiw_civitai_studio_resources_list').annotations.openWorldHint, true);
  for (const source of ['recent', 'favorites', 'mine']) { const page = await data('resources_list', { source }); assert.deepEqual(page.items, []); assert.equal(page.nextCursor, null); assertPublic(page); }
  assert.deepEqual(await data('resource_profile_read'), { username: '', hasApiKey: true, accountVerified: false });
  assert.deepEqual(await data('resource_previews_read', { versionIds: [22, 999, 11] }), { items: [{ id: 22, previewAvailable: true }, { id: 999, previewAvailable: false }, { id: 11, previewAvailable: true }] });
  assert.deepEqual(await data('resource_previews_read', { versionIds: [] }), { items: [] });
  await f.civitai.operations.saveContentRatings({ levels: ['R'] }); assert.deepEqual(await data('resource_previews_read', { versionIds: [11] }), { items: [{ id: 11, previewAvailable: false }] });
  await f.civitai.operations.saveContentRatings({ levels: ['PG'] }); await f.civitai.operations.saveSettings({ mediaEnabled: false });
  assert.equal((await data('resource_previews_read', { versionIds: [11] })).items[0].previewAvailable, false);
  assert.deepEqual(f.rows(), beforeRows); assert.deepEqual(f.settings(), beforeSettings); assert.equal(f.state.calls.length, 0); assert.equal(f.state.galleryReads.length, beforeGallery);
  assert.equal(f.civitai.getCachedVersion(11).images.length, 2, 'Preview filtering never deletes canonical cached images');
  const raw = await f.studio.operations.listResources({ source: 'recent' }); assert.deepEqual(raw.items.map(item => item.id), [11]); assert.equal(f.rows().length, 1);
  assert.equal(JSON.parse(f.db.prepare("SELECT value FROM settings WHERE key='studioResourceHistorySeeded'").get().value), true, 'Raw UI retains its explicit legacy migration');
});

test('provider resource discovery preserves creator filters, exact cursor identity and content rating revision', { timeout: 25000 }, async t => {
  const f = await fixture(t), { data } = await connect(t, f.url, ['--allow-studio-write']);
  const page = await data('resources_list', { source: 'all', q: 'cloud style' }); assert.deepEqual(page.items.map(item => item.id), [11, 22]); assert.equal(page.nextCursor, 'provider-resource-next');
  assert.equal(page.contentRatingsRevision, f.civitai.contentRatings().revision); assertPublic(page);
  assert.equal(f.state.calls[0].query.query, 'cloud style'); assert.equal(f.state.calls[0].query.limit, '20'); assert.equal(f.state.calls[0].query.nsfw, 'false');
  await data('resources_list', { source: 'all', cursor: page.nextCursor }); assert.equal(f.state.calls.at(-1).query.cursor, page.nextCursor);
  f.state.providerCursor = ' opaque provider +/= cursor '; const opaque = await data('resources_list', { source: 'all', cursor: f.state.providerCursor });
  assert.equal(opaque.nextCursor, f.state.providerCursor); assert.equal(f.state.calls.at(-1).query.cursor, f.state.providerCursor, 'Provider cursor identity must survive surrounding spaces exactly'); f.state.providerCursor = 'provider-resource-next';
  await data('resource_profile_update', { username: '@mycreator' });
  const mine = await data('resources_list', { source: 'mine', q: 'version:11' }); assert.deepEqual(mine.items.map(item => item.id), [11]); assert.equal(mine.accountVerified, false);
  const excluded = await data('resources_list', { source: 'mine', q: 'version:22' }); assert.deepEqual(excluded.items, []);
  await data('resources_list', { source: 'mine', q: 'landscape' }); assert.equal(f.state.calls.at(-1).query.username, 'mycreator'); assert.equal(f.state.calls.at(-1).query.favorites, undefined);
  assert.deepEqual(f.rows(), []); assert.equal(f.state.calls.some(call => /download|image|user\.getSelfStatus/.test(call.path)), false);
});

test('resource discovery returns every accepted flattened version and rejects overreturned pages without advancing them', { timeout: 30000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  f.state.models = Array.from({ length: 20 }, (_, modelIndex) => { const model = { ...rawModel(modelIndex + 1), name: '한'.repeat(512), type: '타'.repeat(100) };
    model.modelVersions = Array.from({ length: 10 }, (_, index) => ({ ...rawVersion(modelIndex * 10 + index + 1), modelId: model.id, name: '나'.repeat(512), baseModel: '베'.repeat(200) })); return model; });
  const expected = f.state.models.flatMap(model => model.modelVersions.map(version => version.id));
  const page = await data('resources_list', { source: 'all' }); assert.deepEqual(page.items.map(item => item.id), expected); assert.equal(page.items.length, 200); assert.equal(page.nextCursor, 'provider-resource-next'); assertPublic(page);
  assert.ok(page.items.every(item => item.textTruncated)); assert.ok(Buffer.byteLength(JSON.stringify(page)) < 512000, 'The maximum complete Unicode source page fits the HTTP envelope without dropping version IDs');
  f.state.models[0].modelVersions.push({ ...rawVersion(201), modelId: f.state.models[0].id });
  assertError(await call('resources_list', { source: 'all' }), 502); assert.deepEqual(f.rows(), []);
  f.state.models[0].modelVersions.pop();
  f.state.models[0].modelVersions.push({ ...rawVersion(1), modelId: f.state.models[0].id });
  assertError(await call('resources_list', { source: 'all' }), 502); f.state.models[0].modelVersions.pop();
  const last = f.state.models.at(-1).modelVersions.at(-1); last.id = 1; assertError(await call('resources_list', { source: 'all' }), 502); last.id = 200;
  assert.deepEqual((await data('resources_list', { source: 'all' })).items.map(item => item.id), expected);
  assert.equal(f.state.calls.length, 5, 'A rejected page is not silently retried or partially published');
});

test('resource metadata is bounded and sanitized without losing identities or exposing private cache fields', { timeout: 30000 }, async t => {
  const f = await fixture(t), { data, call } = await connect(t, f.url, ['--allow-studio-write']);
  const huge = { ...normalizeVersion(rawVersion(11), rawModel(11)), modelName: '한'.repeat(500), name: '\ud800\u202e' + '나'.repeat(500), type: '타'.repeat(100), baseModel: '베'.repeat(200), path: f.base, apiKey: secret };
  f.civitai.storeVersion(huge); await data('resource_recent_record', { versionId: 11 }); f.state.poison = true;
  const page = await data('resources_list'), item = page.items[0]; assert.equal(item.id, 11); assert.equal(item.modelId, 1011); assert.equal(item.textTruncated, true); assertPublic(page);
  for (const [key, max] of [['modelName', 768], ['name', 768], ['type', 150], ['baseModel', 300]]) { assert.ok(Buffer.byteLength(JSON.stringify(item[key])) - 2 <= max, key); assert.equal(item[key].isWellFormed(), true); assert.doesNotMatch(item[key], /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u); }
  assertPublic(await data('resource_profile_read')); assertPublic(await data('resource_previews_read', { versionIds: [11, 999] })); assertPublic(await data('resource_favorite_set', { versionId: 11, favorite: true }));
  assert.ok(Buffer.byteLength(JSON.stringify(page)) < 512000);
  f.state.poison = false; f.state.providerStatus = 429; const error = await call('resources_list', { source: 'all' }); assertError(error, 429); assert.doesNotMatch(JSON.stringify(error), new RegExp(secret));
});

test('summary recent paging retains all hundred bounded-history identities and never changes ordering or seeds settings', { timeout: 25000 }, async t => {
  const f = await fixture(t), { data } = await connect(t, f.url);
  for (let id = 1; id <= 105; id++) {
    f.civitai.storeVersion(normalizeVersion(rawVersion(id), rawModel(id))); await f.studio.operations.selectResource({ versionId: id });
    if (id === 1) await f.studio.operations.setResourceFavorite({ versionId: id, favorite: true });
  }
  const beforeRows = f.rows(), beforeSettings = f.settings(), ids = []; let cursor = 'local:0';
  do {
    const page = await data('resources_list', { cursor }); assert.equal(page.source, 'recent'); assert.ok(page.items.length <= 24); assert.equal(Object.hasOwn(page, 'total'), false);
    ids.push(...page.items.map(item => item.id)); cursor = page.nextCursor;
  } while (cursor);
  assert.equal(ids.length, 100); assert.equal(new Set(ids).size, 100); assert.ok(!ids.includes(1));
  const favorite = await data('resources_list', { source: 'favorites' }); assert.deepEqual(favorite.items.map(item => item.id), [1]); assert.equal(favorite.nextCursor, null);
  assert.deepEqual(f.rows(), beforeRows); assert.deepEqual(f.settings(), beforeSettings); assert.equal(f.state.calls.length, 0);
});

test('resource schemas reject snapshots, credential injection, wrong cursors and invalid Unicode before HTTP', { timeout: 20000 }, async t => {
  const f = await fixture(t), { client, call } = await connect(t, f.url, [...otherFlags, '--allow-studio-write']); assert.equal((await client.listTools()).tools.length, 127);
  for (const [name, args] of [
    ['resources_list', { source: 'private' }], ['resources_list', { limit: 50 }], ['resources_list', { source: 'recent', cursor: 'provider-resource-next' }], ['resources_list', { source: 'favorites', cursor: 'local:01' }],
    ['resources_list', { source: 'all', cursor: 'local:1' }], ['resources_list', { source: 'mine', cursor: 'local:0' }], ['resources_list', { q: 'x'.repeat(513) }], ['resources_list', { cursor: 'x'.repeat(2049), source: 'all' }],
    ['resources_list', { q: '\ud800' }], ['resources_list', { q: '\u202ehidden' }], ['resources_list', { q: 'line\nsecret' }], ['resources_list', { source: 'all', cursor: '\ud800' }],
    ['resource_profile_read', { apiKey: secret }], ['resource_previews_read', { ids: [11] }], ['resource_previews_read', { versionIds: [11, 11] }], ['resource_previews_read', { versionIds: [true] }],
    ['resource_previews_read', { versionIds: [0] }], ['resource_previews_read', { versionIds: [Number.MAX_SAFE_INTEGER + 1] }], ['resource_previews_read', { versionIds: Array.from({ length: 51 }, (_, i) => i + 1) }],
    ['resource_profile_update', { username: 'Creator', apiKey: secret }], ['resource_profile_update', { username: 'x'.repeat(101) }], ['resource_profile_update', { username: '\ud800' }],
    ['resource_profile_update', { username: 'https://civitai.com/user/Creator' }], ['resource_profile_update', { username: '@ fixture' }], ['resource_profile_update', { username: 'Creator\u200b' }], ['resource_profile_update', { username: 'Creator\rname' }],
    ['resource_recent_record', { versionId: '../11' }], ['resource_recent_record', { versionId: 11, version: { id: 99 } }], ['resource_recent_record', { versionId: 11, thumbnailUrl: 'https://signed.example' }],
    ['resource_favorite_set', { versionId: 11, favorite: 'true' }], ['resource_favorite_set', { versionId: 11, favorite: true, source: 'private' }],
  ]) {
    const before = f.state.requests.length; await call(name, args).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /invalid|argument|schema|validation/i));
    assert.equal(f.state.requests.length, before, `${name} invalid input never reaches its owner`);
  }
  assert.equal(f.state.calls.length, 0); assert.deepEqual(f.rows(), []); assert.deepEqual(f.settings(), []);
});

test('resource MCP projections reject corrupt typed responses and mismatched identities instead of inventing availability', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, ['--allow-studio-write']); await data('resource_recent_record', { versionId: 11 });
  f.state.transform = value => ({ ...value, accountVerified: true }); assert.equal((await data('resource_profile_read')).accountVerified, false, 'Configured creator filters cannot be promoted into authenticated account claims');
  for (const [name, args, transform] of [
    ['resource_profile_read', {}, value => ({ ...value, hasApiKey: 'true' })],
    ['resource_profile_read', {}, value => ({ ...value, username: 'https://signed.example' })],
    ['resource_profile_update', { username: '@ExpectedCreator' }, value => ({ ...value, username: 'WrongCreator' })],
    ['resource_previews_read', { versionIds: [11, 999] }, value => ({ ...value, items: value.items.slice(0, 1) })],
    ['resource_previews_read', { versionIds: [11] }, value => ({ items: [{ ...value.items[0], id: 22 }] })],
    ['resource_previews_read', { versionIds: [11] }, value => ({ items: [{ ...value.items[0], previewAvailable: 'true' }] })],
    ['resources_list', {}, value => ({ ...value, source: 'all' })],
    ['resources_list', {}, value => ({ ...value, items: [...value.items, value.items[0]] })],
    ['resources_list', {}, value => ({ ...value, items: Array.from({ length: 25 }, (_, i) => ({ ...value.items[0], id: i + 1 })) })],
    ['resources_list', {}, value => ({ ...value, items: value.items.map(item => ({ ...item, id: null })) })],
    ['resources_list', {}, value => ({ ...value, nextCursor: 'provider-resource-next' })],
    ['resources_list', {}, value => ({ ...value, nextCursor: false })],
    ['resources_list', {}, value => ({ ...value, contentRatingsRevision: -1 })],
    ['resource_recent_record', { versionId: 11 }, value => ({ resource: { ...value.resource, id: 22 } })],
    ['resource_favorite_set', { versionId: 11, favorite: true }, value => ({ resource: { ...value.resource, favorite: false } })],
  ]) { f.state.transform = transform; const result = await call(name, args); assert.equal(result.isError, true, name + ' ' + JSON.stringify(args)); assertError(result, 502); }
  f.state.transform = null; assert.equal((await data('resources_list')).items[0].id, 11); assert.equal(f.state.calls.length, 0);
});

test('resource profile cancellation before its asynchronous token check cannot persist a late username', { timeout: 20000 }, async t => {
  const f = await fixture(t), { call, data, errors } = await connect(t, f.url, ['--allow-studio-write']), waiting = gate(); f.state.holdToken = waiting;
  const controller = new AbortController(), pending = call('resource_profile_update', { username: 'CancelledCreator' }, { signal: controller.signal });
  const rejected = assert.rejects(pending, /cancel|abort|stop waiting/i); await waiting.entered.promise; controller.abort('stop waiting'); await rejected; await f.state.disconnected.promise;
  waiting.release.resolve(); await waiting.finished.promise; f.state.holdToken = null; await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(await data('resource_profile_read'), { username: '', hasApiKey: true, accountVerified: false }); assert.deepEqual(f.settings(), []); assert.deepEqual(f.rows(), []); assert.equal(f.state.calls.length, 0); assert.deepEqual(errors, []);
});

test('resource lifecycle close drains ignored provider cancellation before SQLite closes', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data, errors } = await connect(t, f.url), waiting = gate(); f.state.holdProvider = waiting;
  const pending = call('resources_list', { source: 'all' }); await waiting.entered.promise;
  let closed = false; const closing = f.studio.close().then(() => { closed = true; });
  assertError(await pending, 499); await new Promise(resolve => setImmediate(resolve)); assert.equal(closed, false, 'Owner close waits for the actual provider work after the caller has received cancellation');
  assert.equal(f.state.calls[0].signal.aborted, true); assert.deepEqual(f.rows(), []);
  waiting.release.resolve(); await closing; f.state.holdProvider = null; await f.reopen();
  assert.deepEqual((await data('resources_list')).items, []); assert.deepEqual(f.rows(), []); assert.equal(f.state.calls.length, 1); assert.deepEqual(errors, []);
});

test('uncertain resource write replies are recovered by local reads without automatic repeat', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data, errors } = await connect(t, f.url, ['--allow-studio-write']);
  f.state.failWriteReply = true; assertError(await call('resource_favorite_set', { versionId: 11, favorite: true }), 502);
  const favorites = await data('resources_list', { source: 'favorites' }); assert.deepEqual(favorites.items.map(item => item.id), [11]); assert.equal(favorites.items[0].favorite, true);
  assert.equal(f.state.requests.filter(request => request.path.endsWith('/favorite')).length, 1);
  f.state.holdWriteReply = true; const controller = new AbortController(), pending = call('resource_recent_record', { versionId: 22 }, { signal: controller.signal });
  const rejected = assert.rejects(pending, /cancel|abort|stop waiting/i); const accepted = await f.state.accepted.promise; assert.equal(accepted.resource.id, 22); controller.abort('stop waiting'); await rejected; await f.state.disconnected.promise;
  const recent = await data('resources_list'); assert.deepEqual(recent.items.map(item => item.id), [22]); assert.equal(f.state.requests.filter(request => request.path.endsWith('/selected')).length, 1);
  await f.reopen(); assert.deepEqual((await data('resources_list', { source: 'favorites' })).items.map(item => item.id), [11]); assert.deepEqual((await data('resources_list')).items.map(item => item.id), [22]);
  assert.equal(f.state.calls.length, 0); assert.deepEqual(errors, []);
});
