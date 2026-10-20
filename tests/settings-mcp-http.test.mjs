import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server.mjs';
import { createSettingsService } from '../backend/settings.mjs';
import { createCivitaiService } from '../backend/civitai.mjs';
import { createComponentsService } from '../backend/components.mjs';
import { settingsSummary, settingsCivitaiSummary, settingsConnectionCheckSummary,
  settingsContentRatingsSummary, settingsAssetNavigationSummary } from '../backend/settings-projections.mjs';
import { FAMILY_ORDER } from '../src/model-families.js';
import { DOWNLOAD_GROUPS } from '../src/download-categories.js';

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-settings-mcp-'));
  const previousKey = process.env.CIVITAI_API_KEY; delete process.env.CIVITAI_API_KEY;
  const state = { requests: 0, scans: 0, registered: 0, failure: null, wait: null, release: null };
  const library = { listSources: () => [], listResourceModels: () => [], listComponentRoots: () => [],
    listModels: () => ({ items: [], total: 0 }), scanSource: () => { state.scans++; },
    addSource: () => { state.registered++; } };
  const civitai = await createCivitaiService({ dataDir, library, fetchImpl: async () => {
    state.requests++; if (state.wait) await state.wait;
    if (state.failure) throw state.failure;
    return Response.json({ items: [], metadata: {} });
  } });
  const components = await createComponentsService({ dataDir, library, listEnvironments: () => [], pollMs: 60000 });
  const service = createSettingsService({ civitai, components });
  const db = new DatabaseSync(join(dataDir, 'civitai.sqlite3'));
  t.after(async () => {
    state.release?.();
    await service.close(); await components.close(); await civitai.close(); db.close();
    if (previousKey === undefined) delete process.env.CIVITAI_API_KEY; else process.env.CIVITAI_API_KEY = previousKey;
    assert.equal(dirname(dataDir), tmpdir()); assert.ok(basename(dataDir).startsWith('awiw-settings-mcp-'));
    await rm(dataDir, { recursive: true, force: true });
  });
  const http = (section = '', { method = 'GET', body = {}, query = new URLSearchParams('view=summary'), signal } = {}) =>
    service.handle({ method, path: '/api/settings' + (section ? '/' + section : ''), body, query, signal });
  return { dataDir, state, civitai, components, service, db, http };
}

test('summary sections share existing stores, preserve browser reads and never create downloads or sources', async t => {
  const f = await fixture(t), root = join(f.dataDir, 'uncreated-downloads');
  const original = (await f.http('', { query: new URLSearchParams() })).data;
  assert.equal(original.downloads.downloadFallbackPath, join(f.dataDir, 'downloads'));
  const initial = (await f.http()).data;
  assert.deepEqual(initial, settingsSummary(original));
  assert.doesNotMatch(JSON.stringify(initial), /downloadDefaultPath|downloadFallbackPath|uncreated-downloads/);
  assert.deepEqual((await f.http('content-ratings')).data, { configured: false, levels: [], mask: 0, revision: 0 });
  assert.deepEqual((await f.http('asset-navigation')).data, { visibility: 'auto', activated: false, visible: false });

  const secret = 'fixture-private-api-key';
  const saved = (await f.http('civitai', { method: 'POST', body: { apiKey: secret, mediaEnabled: false } })).data;
  assert.deepEqual(saved, { configured: true, source: 'local', mediaEnabled: false, preferredDomain: 'civitai.com', lastCheck: null });
  const preferred = (await f.http('civitai', { method: 'POST', body: { preferredDomain: 'civitai.red' } })).data;
  assert.deepEqual(preferred, { ...saved, preferredDomain: 'civitai.red' });
  assert.equal((await f.http()).data.civitai.preferredDomain, 'civitai.red');
  assert.equal(f.civitai.tokenProvider(), secret);
  const encrypted = f.db.prepare("SELECT value FROM settings WHERE key='apiKey'").get().value;
  assert.doesNotMatch(encrypted, /fixture-private-api-key/);
  const bytes = await readFile(join(f.dataDir, 'civitai.sqlite3'));
  assert.equal(bytes.includes(Buffer.from(secret)), false);

  const routing = { defaultPath: root, kinds: { loras: root }, categories: { 'loras:KR2': root } };
  const downloads = (await f.http('downloads', { method: 'POST', body: { downloadRouting: routing, showDownloadLocationNotice: false } })).data;
  assert.deepEqual(downloads.downloadRouting, routing);
  assert.equal(downloads.downloadDefaultPath, root); assert.equal(downloads.showDownloadLocationNotice, false);
  downloads.downloadRouting.kinds.loras = 'caller mutation';
  assert.deepEqual((await f.http('downloads')).data.downloadRouting, routing);
  assert.deepEqual(f.civitai.settings().downloadRouting, routing);
  const summary = (await f.http()).data;
  assert.deepEqual(summary.downloads.routing, { hasDefaultPath: true, kindRules: 1, categoryRules: 1 });
  assert.doesNotMatch(JSON.stringify(summary), /fixture-private-api-key|uncreated-downloads/);
  await assert.rejects(stat(root), { code: 'ENOENT' });
  await assert.rejects(stat(join(f.dataDir, 'downloads')), { code: 'ENOENT' });
  assert.deepEqual({ requests: f.state.requests, scans: f.state.scans, registered: f.state.registered }, { requests: 0, scans: 0, registered: 0 });

  await f.http('civitai', { method: 'POST', body: { apiKey: '' } });
  assert.equal(f.civitai.tokenProvider(), '');
  assert.equal(f.db.prepare("SELECT value FROM settings WHERE key='apiKey'").get(), undefined);
  assert.equal((await f.http('civitai')).data.configured, false);
});

test('strict summary queries, methods and bodies reject unsupported operations before any commit', async t => {
  const f = await fixture(t), before = await f.service.operations.readSettings();
  for (const query of ['view=summary&view=summary', 'view=summary&extra=true', 'view=full', 'view=', 'view=summary&view=full'])
    await assert.rejects(f.http('', { query: new URLSearchParams(query) }), { statusCode: 400 });
  for (const query of [Object.create(URLSearchParams.prototype), new Proxy({}, {}),
    { get view() { throw new Error('private query'); } }])
    await assert.rejects(f.http('', { query }), error => error.statusCode === 400 && !error.message.includes('private'));
  for (const section of ['', 'civitai', 'downloads', 'content-ratings', 'asset-navigation']) {
    for (const method of ['PUT', 'DELETE', 'HEAD']) await assert.rejects(f.http(section, { method }), { statusCode: 405 });
    for (const body of [{ extra: true }, { view: 'summary' }, null, [], 'private input'])
      await assert.rejects(f.http(section, { body }), { statusCode: 400 });
  }
  await assert.rejects(f.http('', { method: 'POST' }), { statusCode: 405 });
  await assert.rejects(f.http('civitai/check'), { statusCode: 405 });
  for (const body of [{ apiKey: 'private input' }, { check: true }, { view: 'summary' }])
    await assert.rejects(f.http('civitai/check', { method: 'POST', body }), { statusCode: 400 });
  const invalid = {
    civitai: [{}, { downloadSourceId: 'legacy' }, { apiKey: 'x'.repeat(4097) }, { apiKey: 'private\nkey' }, { apiKey: false }, { mediaEnabled: 'false' }],
    downloads: [{}, { downloadSourceId: '' }, { apiKey: 'never-stored' }, { showDownloadLocationNotice: 'false' },
      { downloadRouting: { defaultPath: 'relative' } }, { downloadRouting: { kinds: { invalid: f.dataDir } } }],
    'content-ratings': [{}, { levels: [] }, { levels: ['UNSUPPORTED'] }, { levels: ['PG'], configured: true }],
    'asset-navigation': [{}, { visibility: 'invalid' }, { visibility: 'show', activated: true }],
  };
  for (const [section, bodies] of Object.entries(invalid)) for (const body of bodies)
    await assert.rejects(f.http(section, { method: 'POST', body }), { statusCode: 400 });
  await assert.rejects(f.service.operations.saveDownloadSettings({ view: 'summary', downloadSourceId: 'legacy' }), { statusCode: 400 });
  await assert.rejects(f.service.operations.saveCivitaiSettings({ view: 'summary', mediaEnabled: undefined }), { statusCode: 400 });
  await assert.rejects(f.service.operations.readSettings({ view: 'full' }), { statusCode: 400 });
  assert.deepEqual(await f.service.operations.readSettings(), before);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM settings').get().n, 0);
  assert.equal(f.state.requests, 0);
  assert.deepEqual((await f.http('', { method: 'HEAD', query: new URLSearchParams() })).data, before);
});

test('facade rejects accessors, symbols, proxies and forged signals without evaluating private caller data', async () => {
  let calls = 0, getters = 0;
  const owner = { operations: { readSettings: async () => { calls++; return {}; } }, closeSettings: async () => {} };
  const service = createSettingsService({ civitai: owner, components: owner });
  const accessor = { get signal() { getters++; throw new Error('private accessor'); } };
  const hidden = Object.defineProperty({}, 'mediaEnabled', { value: true });
  const revoked = Proxy.revocable({}, {}); revoked.revoke();
  for (const options of [accessor, { signal: Object.create(AbortSignal.prototype) }, { signal: new Proxy(new AbortController().signal, {}) },
    Object.defineProperty({}, 'signal', { value: new AbortController().signal }), { [Symbol('private')]: true }])
    await assert.rejects(service.operations.readSettings({ view: 'summary' }, options), error => error.statusCode === 400 && !/private/.test(error.message));
  for (const [operation, value] of [
    ...[hidden, { [Symbol('private')]: true }, revoked.proxy, new Proxy({}, {}),
      { get mediaEnabled() { getters++; throw new Error('private accessor'); } }].map(value => ['saveCivitaiSettings', value]),
    ['saveDownloadSettings', { downloadRouting: { get defaultPath() { getters++; throw new Error('private accessor'); } } }],
  ]) {
    await assert.rejects(service.operations[operation](value), error => error.statusCode === 400 && !/private/.test(error.message));
  }
  assert.equal(getters, 0); assert.equal(calls, 0); await service.close();
});

test('ratings, navigation and connection checks expose only selected fields from the shared owners', async t => {
  const f = await fixture(t);
  const ratings = (await f.http('content-ratings', { method: 'POST', body: { levels: ['R', 'PG', 'PG'] } })).data;
  assert.deepEqual(ratings, { configured: true, levels: ['PG', 'R'], mask: 5, revision: 1 });
  assert.deepEqual((await f.http('content-ratings', { method: 'POST', body: { levels: ['PG', 'R'] } })).data, ratings);
  f.components.activate();
  assert.deepEqual((await f.http('asset-navigation', { method: 'POST', body: { visibility: 'hide' } })).data,
    { visibility: 'hide', activated: true, visible: false });
  assert.deepEqual((await f.service.operations.saveAssetNavigationSettings({ view: 'summary', visibility: 'auto' })),
    { visibility: 'auto', activated: true, visible: true });
  const checked = (await f.http('civitai/check', { method: 'POST' })).data;
  assert.deepEqual(Object.keys(checked).sort(), ['at', 'keyPresent', 'status']);
  assert.equal(checked.status, 'reachable'); assert.equal(checked.keyPresent, false);
  assert.deepEqual((await f.http('civitai')).data.lastCheck, checked);
  assert.match((await f.http('civitai', { query: new URLSearchParams() })).data.lastCheck.note, /individual resources/);
  f.state.failure = new Error('Bearer fixture-private-token provider-private-details');
  await assert.rejects(f.http('civitai/check', { method: 'POST' }), { statusCode: 503 });
  const failed = (await f.http('civitai')).data.lastCheck;
  assert.equal(failed.status, 'error'); assert.deepEqual(Object.keys(failed).sort(), ['at', 'status']);
  assert.doesNotMatch(JSON.stringify(failed), /fixture-private|provider-private|error"\s*:/);
});

test('bounded projections omit arbitrary nested private values and cap selected text', () => {
  const privateText = 'private-token-value';
  const value = { configured: true, source: 'local', mediaEnabled: true, apiKey: privateText,
    lastCheck: { at: 'a'.repeat(1000), status: 'reachable', keyPresent: true, note: privateText, error: privateText } };
  const connection = settingsCivitaiSummary(value);
  assert.equal(connection.lastCheck.at.length, 100);
  assert.doesNotMatch(JSON.stringify(connection), /private-token-value|apiKey|note|error/);
  assert.deepEqual(settingsConnectionCheckSummary({ status: {}, at: { apiKey: privateText }, keyPresent: true }), { keyPresent: true });
  assert.deepEqual(settingsContentRatingsSummary({ configured: true, levels: ['PG', privateText], mask: 1, revision: 4, key: privateText }),
    { configured: true, levels: ['PG'], mask: 1, revision: 4 });
  assert.deepEqual(settingsAssetNavigationSummary({ visibility: 'show', activated: true, visible: true, config: { apiKey: privateText } }),
    { visibility: 'show', activated: true, visible: true });
});

test('committed refresh failures recover through summaries and admitted writes survive cancellation and close', async t => {
  const f = await fixture(t), effects = [];
  f.civitai.setSettingsEffects({ onCredentialsChanged: () => { effects.push('credentials'); throw new Error('fixture-private-refresh'); } });
  await assert.rejects(f.http('civitai', { method: 'POST', body: { apiKey: 'committed-fixture-key' } }), error => {
    assert.equal(error.statusCode, 503); assert.equal(error.committed, true); assert.doesNotMatch(error.message, /fixture-private/); return true;
  });
  assert.equal((await f.http('civitai')).data.configured, true); assert.equal(f.civitai.tokenProvider(), 'committed-fixture-key');
  let enter, release;
  const entered = new Promise(resolve => { enter = resolve; }), hold = new Promise(resolve => { release = resolve; });
  f.state.release = release;
  f.civitai.setSettingsEffects({ onCredentialsChanged: async () => { enter(); await hold; } });
  const controller = new AbortController(); controller.abort(new Error('fixture-private-cancel'));
  await assert.rejects(f.http('civitai', { method: 'POST', body: { apiKey: 'not-admitted-key' }, signal: controller.signal }), { statusCode: 499 });
  assert.equal(f.civitai.tokenProvider(), 'committed-fixture-key');
  const accepted = new AbortController();
  const saving = f.http('civitai', { method: 'POST', body: { apiKey: 'accepted-fixture-key' }, signal: accepted.signal });
  await entered; accepted.abort(new Error('fixture-private-cancel'));
  let closed = false; const closing = f.service.close().then(() => { closed = true; });
  await new Promise(resolve => setImmediate(resolve)); assert.equal(closed, false);
  await assert.rejects(f.service.operations.readSettings({ view: 'summary' }), { statusCode: 503 });
  release(); assert.equal((await saving).data.configured, true); await closing;
  assert.equal(f.civitai.tokenProvider(), 'accepted-fixture-key'); assert.deepEqual(effects, ['credentials']);
});

test('real Settings HTTP body caps accommodate bounded Unicode routing and escaped keys without enlarging other routes', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-settings-mcp-bytes-'));
  const app = await createApp({ dataDir, civitaiOptions: { fetchImpl: async () => Response.json({ items: [], metadata: {} }) } });
  await listenForFetch(app.server);
  t.after(async () => { await app.close(); assert.equal(dirname(dataDir), tmpdir());
    assert.ok(basename(dataDir).startsWith('awiw-settings-mcp-bytes-')); await rm(dataDir, { recursive: true, force: true }); });
  const base = 'http://127.0.0.1:' + app.server.address().port;
  const request = async (section, body, { marked = true } = {}) => {
    const response = await fetch(base + '/api/settings/' + section + '?view=summary', { method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(marked ? { 'X-AWIW-Request': '1' } : {}) }, body: JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  };
  const root = join(dataDir, 'uncreated-routing', ...Array.from({ length: 10 }, () => '한'.repeat(100)));
  const routing = { defaultPath: root,
    kinds: Object.fromEntries(DOWNLOAD_GROUPS.map(group => [group.id, root])),
    categories: Object.fromEntries(Object.entries(FAMILY_ORDER).flatMap(([group, families]) =>
      families.filter(family => family !== 'OTHER').map(family => [`${group}:${family}`, root]))) };
  const body = { downloadRouting: routing, showDownloadLocationNotice: false };
  assert.ok(JSON.stringify(routing).length < 60 * 1024); assert.ok(Buffer.byteLength(JSON.stringify(body)) > 64 * 1024);
  const saved = await request('downloads', body); assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.downloadRouting, routing); assert.equal(saved.data.downloadDefaultPath, root);
  await assert.rejects(stat(join(dataDir, 'uncreated-routing')), { code: 'ENOENT' });
  const key = '\u0001'.repeat(4096); assert.ok(Buffer.byteLength(JSON.stringify({ apiKey: key })) > 24 * 1024);
  const keyed = await request('civitai', { apiKey: key }); assert.equal(keyed.status, 200);
  assert.equal(keyed.data.configured, true); assert.ok(!Object.hasOwn(keyed.data, 'apiKey'));
  const denied = await request('civitai', { apiKey: 'not-admitted' }, { marked: false }); assert.equal(denied.status, 403);
  assert.equal((await request('asset-navigation', { visibility: 'show', padding: 'x'.repeat(9000) })).status, 413);
  assert.equal((await request('civitai', { apiKey: 'x'.repeat(33 * 1024) })).status, 413);
  assert.equal((await request('downloads', { downloadRouting: { defaultPath: 'x'.repeat(257 * 1024) } })).status, 413);
});
