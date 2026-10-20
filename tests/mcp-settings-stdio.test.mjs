import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { mkdtemp, readFile, stat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createCivitaiService } from '../backend/civitai.mjs';
import { createComponentsService } from '../backend/components.mjs';
import { createSettingsService } from '../backend/settings.mjs';
import { parseMcpArgs } from '../mcp/cli.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const otherFlags = ['--allow-workflow-write', '--allow-execution', '--allow-task-control', '--allow-runtime-control'];
const settingsTools = ['settings_civitai_update', 'settings_downloads_update', 'settings_content_ratings_update',
  'settings_asset_navigation_update', 'settings_civitai_check'];
const privateValue = 'fixture-settings-secret-한글';
const defer = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

// Real Settings, Civitai encryption/storage and Components preferences sit
// behind their actual HTTP adapter. Only costly library work and provider I/O
// are replaced. No user state, downloads or external network are involved.
async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-mcp-settings-'));
  const previousKey = process.env.CIVITAI_API_KEY;
  process.env.CIVITAI_API_KEY = '';
  const requests = [], providerCalls = [], effects = [], work = { scans: 0, hashes: 0, registered: 0 };
  const behavior = { providerStatus: 200, failEffects: false, effectGate: null, failNextReply: false, poison: false };
  const disconnected = defer();
  const library = { listSources: () => [], listResourceModels: () => [], listComponentRoots: () => [],
    listModels: () => ({ items: [], total: 0 }), getModel: () => null,
    scanSource: () => { work.scans++; }, hashModel: () => { work.hashes++; }, addSource: () => { work.registered++; } };
  const options = { dataDir, library, fetchImpl: async (url, options) => {
    providerCalls.push({ url, options });
    return Response.json({ items: [], metadata: {} }, { status: behavior.providerStatus });
  } };
  let civitai, components, service;
  async function open() {
    civitai = await createCivitaiService(options);
    components = await createComponentsService({ dataDir, library, listEnvironments: () => [], pollMs: 3600000 });
    civitai.setSettingsEffects({ onCredentialsChanged: async () => {
      effects.push('credential');
      if (behavior.effectGate) { behavior.effectGate.entered.resolve(); await behavior.effectGate.release.promise; }
      if (behavior.failEffects) throw new Error(privateValue);
    }, onContentRatingsChanged: async () => { effects.push('ratings'); } });
    service = createSettingsService({ civitai, components });
  }
  await open();
  const db = new DatabaseSync(join(dataDir, 'civitai.sqlite3'));
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://127.0.0.1'), body = raw ? JSON.parse(raw) : undefined;
    requests.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method: req.method,
      marker: req.headers['x-awiw-request'], contentType: req.headers['content-type'], body });
    const controller = new AbortController();
    res.once('close', () => { if (!res.writableEnded) { controller.abort(); disconnected.resolve(); } });
    const json = (value, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
    try {
      const result = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body, signal: controller.signal });
      if (!result) return json({ error: privateValue }, 404);
      if (req.method === 'POST') {
        if (behavior.failNextReply) { behavior.failNextReply = false; return json({ error: privateValue }, 502); }
      }
      const poison = behavior.poison ? { apiKey: privateValue, token: privateValue, error: privateValue, raw: { privateValue } } : {};
      json({ ...result.data, ...poison }, result.status ?? 200);
    } catch (error) { json({ error: { message: error.message, committed: error.committed, privateValue } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => {
    behavior.effectGate?.release.resolve(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    await service.close(); await components.close(); await civitai.close(); db.close();
    if (previousKey === undefined) delete process.env.CIVITAI_API_KEY; else process.env.CIVITAI_API_KEY = previousKey;
    const child = relative(tmpdir(), dataDir); assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(dataDir, { recursive: true, force: true });
  });
  return { dataDir, db, requests, providerCalls, effects, work, behavior, disconnected,
    url: `http://127.0.0.1:${server.address().port}`, get civitai() { return civitai; }, get components() { return components; },
    get service() { return service; }, async reopen() { await service.close(); await components.close(); await civitai.close(); await open(); } };
}

async function connect(t, url, flags = [], mode = 'legacy') {
  const client = new Client({ name: 'awiw-settings-protocol-fixture', version: '1' }, { versionNegotiation: { mode } });
  const errors = []; client.onerror = error => errors.push(error);
  const transport = new StdioClientTransport({ command: process.execPath,
    args: [entry, '--url', url, '--timeout-ms', '10000', ...flags], cwd, env: { CIVITAI_API_KEY: '' }, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += chunk; });
  t.after(async () => client.close()); await client.connect(transport);
  const call = (name, args = {}, options) => client.callTool({ name: 'awiw_' + name, arguments: args }, options);
  const data = async (name, args) => { const result = await call(name, args); assert.notEqual(result.isError, true, JSON.stringify(result)); return result.structuredContent.data; };
  return { client, call, data, errors, stderr: () => stderr };
}

test('settings-write CLI scope is explicit, independent and rejects duplicate or valued flags', () => {
  assert.deepEqual(parseMcpArgs(['--allow-settings-write']), { allowSettingsWrite: true });
  assert.deepEqual(parseMcpArgs(['--allow-runtime-control', '--allow-settings-write']), { allowRuntimeControl: true, allowSettingsWrite: true });
  for (const args of [['--allow-settings-write', 'false'], ['--allow-settings-write=true'],
    ['--allow-settings-write', '--allow-settings-write'], ['--help', '--allow-settings-write']]) assert.throws(() => parseMcpArgs(args));
});

for (const flags of [[], otherFlags]) {
  test(`Settings mutations stay absent without their scope: ${flags.join(' ') || 'read-only'}`, { timeout: 25000 }, async t => {
    const f = await fixture(t), { client, call } = await connect(t, f.url, flags);
    const names = (await client.listTools()).tools.map(tool => tool.name);
    assert.equal(names.length, flags.length ? 90 : 81);
    for (const name of ['settings_read', 'settings_downloads_read', 'settings_content_ratings_read']) assert.ok(names.includes('awiw_' + name));
    const inputs = [{ apiKey: privateValue }, { showDownloadLocationNotice: false }, { levels: ['PG'] }, { visibility: 'show' }, {}];
    for (const [index, name] of settingsTools.entries()) {
      assert.equal(names.includes('awiw_' + name), false);
      await call(name, inputs[index]).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /tool|found|available/i));
    }
    assert.deepEqual(f.requests, []); assert.deepEqual(f.providerCalls, []);
    assert.equal(f.civitai.tokenProvider(), ''); assert.equal(f.components.settings().visibility, 'auto');
  });
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`Settings scope reads and persists real owner preferences through ${era} stdio SDK`, { timeout: 40000 }, async t => {
    const f = await fixture(t), { client, data, errors, stderr } = await connect(t, f.url, ['--allow-settings-write'], mode);
    assert.equal(client.getProtocolEra(), era);
    const catalog = (await client.listTools()).tools, names = catalog.map(tool => tool.name);
    assert.equal(catalog.length, 86);
    for (const name of ['settings_downloads_read', 'settings_content_ratings_read']) {
      const tool = catalog.find(item => item.name === 'awiw_' + name); assert.ok(tool);
      assert.equal(tool.inputSchema.additionalProperties, false); assert.equal(tool.annotations.readOnlyHint, true);
      assert.equal(tool.annotations.openWorldHint, false);
    }
    for (const name of settingsTools) {
      const tool = catalog.find(item => item.name === 'awiw_' + name); assert.ok(tool);
      assert.equal(tool.inputSchema.additionalProperties, false); assert.equal(tool.annotations.readOnlyHint, false);
      assert.equal(tool.annotations.destructiveHint, name === 'settings_civitai_update');
      assert.equal(tool.annotations.openWorldHint, name === 'settings_civitai_check');
      assert.equal(tool.annotations.idempotentHint, !['settings_civitai_update', 'settings_civitai_check'].includes(name));
    }
    for (const name of ['saved_workflow_save', 'workflow_submit', 'task_control', 'runtime_start']) assert.equal(names.includes('awiw_' + name), false);
    assert.deepEqual(f.requests, []); assert.deepEqual(f.providerCalls, []);
    const initial = await data('settings_read');
    assert.equal(initial.civitai.configured, false); assert.equal(initial.civitai.source, 'none');
    assert.equal(initial.civitai.preferredDomain, 'civitai.com');
    assert.deepEqual(initial.general, { scope: 'browser', serverReadable: false, fields: ['theme', 'locale', 'reducedMotion'] });
    const defaults = await data('settings_downloads_read');
    assert.equal(defaults.downloadDefaultPath, join(f.dataDir, 'downloads')); assert.equal(defaults.downloadFallbackPath, join(f.dataDir, 'downloads'));
    assert.deepEqual(await data('settings_content_ratings_read'), { configured: false, levels: [], mask: 0, revision: 0 });
    const connection = await data('settings_civitai_update', { apiKey: privateValue, mediaEnabled: false, preferredDomain: 'civitai.red' });
    assert.equal(connection.configured, true); assert.equal(connection.source, 'local'); assert.equal(connection.mediaEnabled, false);
    assert.equal(connection.preferredDomain, 'civitai.red');
    assert.equal(f.civitai.tokenProvider(), privateValue); assert.doesNotMatch(JSON.stringify(connection), /fixture-settings-secret|apiKey/);
    const encrypted = f.db.prepare("SELECT value FROM settings WHERE key='apiKey'").get().value;
    assert.doesNotMatch(encrypted, /fixture-settings-secret/); assert.ok(JSON.parse(encrypted).data);
    assert.equal((await readFile(join(f.dataDir, '.credentials-key'))).length, 32);
    for (const filename of ['civitai.sqlite3', 'civitai.sqlite3-wal']) {
      const bytes = await readFile(join(f.dataDir, filename)).catch(error => { if (error.code === 'ENOENT') return Buffer.alloc(0); throw error; });
      assert.equal(bytes.includes(Buffer.from(privateValue)), false);
    }
    const routing = { defaultPath: join(f.dataDir, 'new-downloads'), kinds: { diffusion: join(f.dataDir, 'diffusion') },
      categories: { 'loras:XL': join(f.dataDir, 'lora-xl'), 'diffusion:WAN': join(f.dataDir, 'wan') } };
    const savedDownloads = await data('settings_downloads_update', { downloadRouting: routing, showDownloadLocationNotice: false });
    assert.deepEqual(savedDownloads.downloadRouting, routing); assert.equal(savedDownloads.downloadDefaultPath, routing.defaultPath);
    assert.equal(savedDownloads.showDownloadLocationNotice, false); assert.deepEqual(await data('settings_downloads_read'), savedDownloads);
    await assert.rejects(stat(routing.defaultPath), { code: 'ENOENT' });
    const summary = await data('settings_read');
    assert.equal(summary.civitai.preferredDomain, 'civitai.red');
    assert.deepEqual(summary.downloads.routing, { hasDefaultPath: true, kindRules: 1, categoryRules: 2 });
    assert.equal(JSON.stringify(summary).includes(f.dataDir), false, 'the aggregate read remains a path-free summary');
    const ratings = await data('settings_content_ratings_update', { levels: ['PG13', 'PG', 'PG'] });
    assert.deepEqual(ratings, { configured: true, levels: ['PG', 'PG13'], mask: 3, revision: 1 });
    assert.deepEqual(await data('settings_content_ratings_update', { levels: ['PG', 'PG13'] }), ratings);
    assert.deepEqual(await data('settings_content_ratings_read'), ratings);
    assert.deepEqual(await data('settings_asset_navigation_update', { visibility: 'show' }), { visibility: 'show', activated: false, visible: true });
    assert.equal(f.components.settings().visible, true);
    assert.deepEqual(f.providerCalls, [], 'discovery, reads and local saves do not request the provider');
    const checked = await data('settings_civitai_check');
    assert.equal(checked.status, 'reachable'); assert.equal(checked.keyPresent, true); assert.ok(checked.at);
    assert.equal(f.providerCalls.length, 1); assert.match(f.providerCalls[0].url, /\/api\/v1\/models\?limit=1$/);
    assert.equal(f.providerCalls[0].options.headers.Authorization, 'Bearer ' + privateValue);
    assert.deepEqual((await data('settings_read')).civitai.lastCheck, checked);
    await f.reopen();
    assert.equal(f.civitai.tokenProvider(), privateValue); assert.deepEqual(await data('settings_downloads_read'), savedDownloads);
    assert.equal((await data('settings_read')).civitai.preferredDomain, 'civitai.red');
    assert.deepEqual(await data('settings_content_ratings_read'), ratings); assert.equal((await data('settings_read')).assetNavigation.visible, true);
    const cleared = await data('settings_civitai_update', { apiKey: '' });
    assert.equal(cleared.configured, false); assert.equal(cleared.source, 'none'); assert.equal(cleared.lastCheck, null);
    assert.equal(f.db.prepare("SELECT value FROM settings WHERE key='apiKey'").get(), undefined);
    const mutations = f.requests.filter(request => request.method === 'POST');
    assert.deepEqual(mutations.map(request => request.path), ['/api/settings/civitai', '/api/settings/downloads',
      '/api/settings/content-ratings', '/api/settings/content-ratings', '/api/settings/asset-navigation', '/api/settings/civitai/check', '/api/settings/civitai']);
    assert.deepEqual(mutations[0].body, { apiKey: privateValue, mediaEnabled: false, preferredDomain: 'civitai.red' }); assert.deepEqual(mutations[1].body, { downloadRouting: routing, showDownloadLocationNotice: false });
    assert.ok(f.requests.every(request => request.marker === '1' && request.query.view === 'summary'));
    assert.ok(mutations.every(request => request.contentType === 'application/json'));
    assert.deepEqual(f.work, { scans: 0, hashes: 0, registered: 0 }); assert.deepEqual(errors, []); assert.equal(stderr(), '');
  });
}

test('Settings tools reject mixed ownership, browser preferences and arbitrary request injection before HTTP', { timeout: 35000 }, async t => {
  const f = await fixture(t), { client, call } = await connect(t, f.url, [...otherFlags, '--allow-settings-write']);
  assert.equal((await client.listTools()).tools.length, 95);
  const before = await f.service.operations.readSettings();
  for (const [name, args] of [
    ['settings_read', { theme: 'dark' }], ['settings_downloads_read', { path: f.dataDir }], ['settings_content_ratings_read', { levels: ['PG'] }],
    ['settings_civitai_update', {}], ['settings_civitai_update', { apiKey: 'bad\nkey' }], ['settings_civitai_update', { apiKey: 'x'.repeat(4097) }],
    ['settings_civitai_update', { mediaEnabled: false, downloadRouting: {} }], ['settings_civitai_update', { apiKey: privateValue, url: 'https://private.invalid' }],
    ['settings_civitai_update', { mediaEnabled: 1 }], ['settings_downloads_update', {}], ['settings_downloads_update', { apiKey: privateValue }],
    ['settings_downloads_update', { downloadSourceId: 'source-one' }], ['settings_downloads_update', { showDownloadLocationNotice: 1 }],
    ['settings_downloads_update', { downloadRouting: { defaultPath: f.dataDir, kinds: { unknown: f.dataDir }, categories: {} } }],
    ['settings_downloads_update', { downloadRouting: { defaultPath: f.dataDir, kinds: {}, categories: { 'diffusion:XL': f.dataDir } } }],
    ['settings_downloads_update', { downloadRouting: { defaultPath: f.dataDir, kinds: {}, categories: {}, force: true } }],
    ['settings_downloads_update', { downloadRouting: { defaultPath: 'x'.repeat(4097), kinds: {}, categories: {} } }],
    ['settings_content_ratings_update', { levels: [] }], ['settings_content_ratings_update', { levels: ['PG', 'PG13', 'R', 'X', 'XXX', 'PG'] }],
    ['settings_content_ratings_update', { levels: ['Blocked'] }], ['settings_content_ratings_update', { levels: ['PG'], mask: 31 }],
    ['settings_asset_navigation_update', { visibility: 'other' }], ['settings_asset_navigation_update', { visibility: 'show', activated: true }],
    ['settings_asset_navigation_update', { visibility: 'show', theme: 'dark' }], ['settings_civitai_check', { apiKey: privateValue }],
  ]) {
    const count = f.requests.length;
    await call(name, args).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /argument|validation|input|schema/i));
    assert.equal(f.requests.length, count, 'invalid tool input must not reach a settings owner');
  }
  assert.deepEqual(await f.service.operations.readSettings(), before); assert.deepEqual(f.providerCalls, []);
  assert.equal(f.requests.some(request => /components|civitai\/settings/.test(request.path)), false);
});

test('download routing uses the current full map and canonical owner validation without partial saves or folder creation', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, ['--allow-settings-write']);
  const first = { defaultPath: join(f.dataDir, 'default'), kinds: { diffusion: join(f.dataDir, 'diffusion') }, categories: { 'loras:XL': join(f.dataDir, 'xl') } };
  await data('settings_downloads_update', { downloadRouting: first });
  const current = await data('settings_downloads_read');
  const changed = { ...current.downloadRouting, categories: { ...current.downloadRouting.categories, 'diffusion:WAN': join(f.dataDir, 'wan') } };
  assert.deepEqual((await data('settings_downloads_update', { downloadRouting: changed })).downloadRouting, changed);
  for (const path of ['relative', join(f.dataDir, 'safe') + '\\..\\escape', join(f.dataDir, 'CON')]) {
    const result = await call('settings_downloads_update', { downloadRouting: { defaultPath: path, kinds: {}, categories: {} }, showDownloadLocationNotice: false });
    assert.equal(result.isError, true); assert.equal(result.structuredContent.error.status, 400);
    const still = await data('settings_downloads_read'); assert.deepEqual(still.downloadRouting, changed); assert.equal(still.showDownloadLocationNotice, true);
  }
  const cleared = await data('settings_downloads_update', { downloadRouting: { defaultPath: '', kinds: {}, categories: {} } });
  assert.deepEqual(cleared.downloadRouting, { defaultPath: '', kinds: {}, categories: {} }); assert.equal(cleared.downloadDefaultPath, cleared.downloadFallbackPath);
  await assert.rejects(stat(first.defaultPath), { code: 'ENOENT' }); assert.deepEqual(f.providerCalls, []); assert.deepEqual(f.work, { scans: 0, hashes: 0, registered: 0 });
});

test('Settings output projections omit raw credentials and errors, and deleting a local key retains an environment override', { timeout: 25000 }, async t => {
  const f = await fixture(t), { data } = await connect(t, f.url, ['--allow-settings-write']);
  await data('settings_civitai_update', { apiKey: privateValue });
  process.env.CIVITAI_API_KEY = 'fixture-environment-credential';
  const cleared = await data('settings_civitai_update', { apiKey: '' });
  assert.equal(cleared.configured, true); assert.equal(cleared.source, 'environment'); assert.equal(f.civitai.tokenProvider(), 'fixture-environment-credential');
  assert.equal(f.db.prepare("SELECT value FROM settings WHERE key='apiKey'").get(), undefined);
  f.db.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run('lastCheck', JSON.stringify({ at: '2026-10-01T00:00:00.000Z', status: 'error', keyPresent: true, error: privateValue, note: privateValue }));
  f.behavior.poison = true;
  for (const [name, args] of [['settings_read', {}], ['settings_downloads_read', {}], ['settings_content_ratings_read', {}],
    ['settings_civitai_update', { mediaEnabled: false }], ['settings_asset_navigation_update', { visibility: 'hide' }],
    ['settings_content_ratings_update', { levels: ['PG'] }], ['settings_civitai_check', {}]]) {
    const result = await data(name, args); assert.doesNotMatch(JSON.stringify(result), /fixture-settings-secret|fixture-environment-credential|apiKey|"error":|"raw":|"note":/);
  }
  assert.equal(f.providerCalls.length, 1); assert.equal(f.providerCalls[0].options.headers.Authorization, 'Bearer fixture-environment-credential');
});

test('a Settings save with failed refresh or lost reply is sanitized and recovered by reading current owner state', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, ['--allow-settings-write']);
  f.behavior.failEffects = true;
  const failedRefresh = await call('settings_civitai_update', { apiKey: privateValue, mediaEnabled: false });
  assert.equal(failedRefresh.isError, true); assert.equal(failedRefresh.structuredContent.error.status, 503);
  assert.match(failedRefresh.structuredContent.error.message, /read|settings/i);
  assert.doesNotMatch(JSON.stringify(failedRefresh), /fixture-settings-secret|committed/);
  const read = await data('settings_read'); assert.equal(read.civitai.configured, true); assert.equal(read.civitai.mediaEnabled, false);
  assert.equal(f.civitai.tokenProvider(), privateValue); assert.equal(f.effects.filter(value => value === 'credential').length, 1);
  f.behavior.failEffects = false; f.behavior.failNextReply = true;
  const lost = await call('settings_content_ratings_update', { levels: ['R'] });
  assert.equal(lost.isError, true); assert.equal(lost.structuredContent.error.status, 502);
  assert.match(lost.structuredContent.error.message, /read|settings/i); assert.doesNotMatch(JSON.stringify(lost), /fixture-settings-secret/);
  assert.deepEqual(await data('settings_content_ratings_read'), { configured: true, levels: ['R'], mask: 4, revision: 1 });
  assert.equal(f.requests.filter(request => request.method === 'POST').length, 2, 'read recovery never replays the save');
  assert.deepEqual(f.providerCalls, []);
});

test('only an explicit Civitai check calls the fake provider, and failure details stay outside MCP', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, ['--allow-settings-write']);
  await data('settings_civitai_update', { apiKey: privateValue });
  await data('settings_read'); await data('settings_downloads_read'); await data('settings_content_ratings_read');
  assert.deepEqual(f.providerCalls, []);
  f.behavior.providerStatus = 401;
  const failed = await call('settings_civitai_check');
  assert.equal(failed.isError, true); assert.equal(failed.structuredContent.error.status, 401);
  assert.doesNotMatch(JSON.stringify(failed), /fixture-settings-secret|apiKey|Bearer/);
  const current = await data('settings_read'); assert.equal(current.civitai.lastCheck.status, 'error');
  assert.ok(current.civitai.lastCheck.at); assert.equal(Object.hasOwn(current.civitai.lastCheck, 'error'), false);
  assert.equal(f.providerCalls.length, 1); assert.equal(f.providerCalls[0].options.headers.Authorization, 'Bearer ' + privateValue);
  assert.equal(f.requests.filter(request => request.path.endsWith('/check')).length, 1);
});

test('canceling a Settings MCP wait leaves the admitted local save and refresh effects recoverable', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data, errors } = await connect(t, f.url, ['--allow-settings-write']);
  f.behavior.effectGate = { entered: defer(), release: defer() };
  const controller = new AbortController();
  const pending = call('settings_civitai_update', { apiKey: privateValue }, { signal: controller.signal });
  const rejected = assert.rejects(pending, /stop waiting/);
  await f.behavior.effectGate.entered.promise; controller.abort('stop waiting'); await rejected; await f.disconnected.promise;
  assert.equal(f.civitai.tokenProvider(), privateValue); f.behavior.effectGate.release.resolve();
  const current = await data('settings_read'); assert.equal(current.civitai.configured, true); assert.equal(current.civitai.source, 'local');
  assert.equal(f.requests.filter(request => request.method === 'POST').length, 1); assert.equal(f.effects.length, 1);
  assert.deepEqual(f.providerCalls, []); assert.deepEqual(errors, []);
});
