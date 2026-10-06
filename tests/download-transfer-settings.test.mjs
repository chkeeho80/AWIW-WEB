import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DOWNLOAD_TRANSFER_DEFAULTS, normalizeDownloadTransfer } from '../backend/download-transfer-settings.mjs';
import { createCivitaiSettings } from '../backend/civitai-settings.mjs';
import { createCivitaiSettingsHttpHandler } from '../backend/civitai-settings-http.mjs';
import { createSettingsService } from '../backend/settings.mjs';
import { createSettingsTools } from '../mcp/settings-tools.mjs';
import { settingsSummary as mcpSummary } from '../mcp/projections.mjs';

async function fixture(t) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'awiw-transfer-settings-'));
  const db = new DatabaseSync(path.join(dataDir, 'settings.sqlite3'));
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const options = { db, dataDir, library: { listSources: () => [] }, checkCatalog: () => assert.fail('Saving settings must not contact Civitai.') };
  let owner = await createCivitaiSettings(options), service;
  const sections = () => createSettingsService({ civitai: { operations: owner.operations, closeSettings: owner.close },
    components: { operations: { readSettings: async () => ({ visibility: 'auto', visible: false, activated: false }) }, closeSettings: async () => {} } });
  service = sections();
  t.after(async () => {
    await service.close(); await owner.close(); db.close();
    assert.equal(path.dirname(dataDir), tmpdir()); assert.ok(path.basename(dataDir).startsWith('awiw-transfer-settings-'));
    await rm(dataDir, { recursive: true, force: true });
  });
  return { dataDir, db, get owner() { return owner; }, get service() { return service; },
    async reopen() { await service.close(); owner = await createCivitaiSettings(options); service = sections(); } };
}

test('canonical transfer policy defaults to automatic at 2 GiB and creates detached complete policies', () => {
  assert.deepEqual(normalizeDownloadTransfer(), { engine: 'auto', thresholdMiB: 2048, aria2Path: '', connections: 4 });
  assert.ok(Object.isFrozen(DOWNLOAD_TRANSFER_DEFAULTS));
  const input = { engine: 'aria2', aria2Path: '  C:/Tools/aria2c.exe  ', connections: 8 };
  const policy = normalizeDownloadTransfer(input); input.connections = 16; policy.thresholdMiB = 4096;
  assert.deepEqual(normalizeDownloadTransfer(input), { engine: 'aria2', thresholdMiB: 2048, aria2Path: 'C:/Tools/aria2c.exe', connections: 16 });
  assert.equal(DOWNLOAD_TRANSFER_DEFAULTS.thresholdMiB, 2048);
});

test('canonical validation rejects malformed policies and does not evaluate accessors or proxies', () => {
  for (const value of [null, [], '', true, new Date(), new Proxy({}, {}), { unexpected: true },
    { engine: 'python' }, { engine: null }, { thresholdMiB: '2048' }, { thresholdMiB: 0 }, { thresholdMiB: 1.5 },
    { thresholdMiB: Infinity }, { thresholdMiB: 1048577 }, { connections: 0 }, { connections: 17 }, { connections: 2.5 },
    { connections: '4' }, { aria2Path: null }, { aria2Path: 'aria2c.exe' }, { aria2Path: 'C:aria2c.exe' },
    { aria2Path: 'C:/Tools/aria2c.exe\n--header=secret' }, { aria2Path: 'a'.repeat(4097) }, { [Symbol('private')]: 'secret' }]) {
    assert.throws(() => normalizeDownloadTransfer(value), { statusCode: 400 });
  }
  let getterCalls = 0;
  assert.throws(() => normalizeDownloadTransfer({ get engine() { getterCalls++; return 'builtin'; } }), { statusCode: 400 });
  assert.equal(getterCalls, 0);
  assert.deepEqual(normalizeDownloadTransfer({ thresholdMiB: 1, connections: 1 }), { ...DOWNLOAD_TRANSFER_DEFAULTS, thresholdMiB: 1, connections: 1 });
});

test('download transfer saves share the owner store across section API, legacy API and reopen without creating paths', async t => {
  const f = await fixture(t), executable = path.join(f.dataDir, 'not-installed', 'aria2c.exe');
  assert.deepEqual((await f.service.operations.readDownloadSettings()).downloadTransfer, DOWNLOAD_TRANSFER_DEFAULTS);
  const policy = { engine: 'auto', thresholdMiB: 4096, aria2Path: executable, connections: 8 };
  const receipt = (await f.service.handle({ method: 'POST', path: '/api/settings/downloads', body: { downloadTransfer: policy } })).data;
  assert.deepEqual(receipt.downloadTransfer, policy);
  receipt.downloadTransfer.connections = 16;
  const legacy = createCivitaiSettingsHttpHandler(f.owner.operations);
  assert.deepEqual((await legacy({ method: 'GET', path: '/api/civitai/settings' })).data.downloadTransfer, policy);
  assert.deepEqual(JSON.parse(f.db.prepare("SELECT value FROM settings WHERE key='downloadTransfer'").get().value), policy);
  await assert.rejects(stat(path.dirname(executable)), { code: 'ENOENT' });
  await f.reopen(); assert.deepEqual((await f.service.operations.readDownloadSettings()).downloadTransfer, policy);
  await createCivitaiSettingsHttpHandler(f.owner.operations)({ method: 'POST', path: '/api/civitai/settings', body: { downloadTransfer: { engine: 'builtin' } } });
  assert.deepEqual((await f.service.operations.readDownloadSettings()).downloadTransfer, { ...DOWNLOAD_TRANSFER_DEFAULTS, engine: 'builtin' });
});

test('invalid transfer settings reject mixed saves before credential, routing or notice commits', async t => {
  const f = await fixture(t), before = await f.owner.operations.readSettings();
  await assert.rejects(f.owner.operations.saveSettings({ apiKey: 'must-not-persist', mediaEnabled: false, showDownloadLocationNotice: false,
    downloadRouting: { defaultPath: path.join(f.dataDir, 'future'), kinds: {}, categories: {} }, downloadTransfer: { connections: 99 } }), { statusCode: 400 });
  assert.deepEqual(await f.owner.operations.readSettings(), before);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM settings').get().n, 0);
  await f.owner.operations.saveSettings({ downloadTransfer: { engine: 'builtin' }, mediaEnabled: true });
  const saved = await f.owner.operations.readSettings();
  f.db.exec("CREATE TRIGGER transfer_failure BEFORE UPDATE ON settings WHEN NEW.key='downloadTransfer' BEGIN SELECT RAISE(ABORT,'fixture transfer write failure'); END");
  await assert.rejects(f.owner.operations.saveSettings({ apiKey: 'must-not-persist', mediaEnabled: false, downloadTransfer: { engine: 'aria2' } }), /fixture transfer write failure/);
  assert.deepEqual(await f.owner.operations.readSettings(), saved);
  assert.equal(f.owner.tokenProvider(), '');
});

test('dedicated downloads summaries expose transfer policy while aggregate API and MCP summaries omit the executable path', async t => {
  const f = await fixture(t), executable = path.join(f.dataDir, 'private-tools', 'aria2c.exe');
  await f.service.operations.saveDownloadSettings({ downloadTransfer: { engine: 'aria2', aria2Path: executable, connections: 6 } });
  const dedicated = (await f.service.handle({ method: 'GET', path: '/api/settings/downloads', query: new URLSearchParams('view=summary') })).data;
  assert.equal(dedicated.downloadTransfer.aria2Path, executable);
  const aggregate = await f.service.operations.readSettings({ view: 'summary' });
  assert.deepEqual(aggregate.downloads.transfer, { engine: 'aria2', thresholdMiB: 2048, connections: 6, hasAria2Path: true });
  assert.equal(JSON.stringify(aggregate).includes(executable), false);
  const mcp = mcpSummary(aggregate); assert.deepEqual(mcp.downloads.transfer, aggregate.downloads.transfer);
  assert.equal(JSON.stringify(mcp).includes(executable), false);
});

test('MCP download settings use the same validated API and reject invalid nested transfer fields before HTTP', async t => {
  const f = await fixture(t), calls = [];
  const tools = createSettingsTools({ async request(request) {
    calls.push(request); return (await f.service.handle({ method: request.method || 'GET', path: request.path, body: request.body,
      query: new URLSearchParams(request.query) })).data;
  } }, { allowSettingsWrite: true });
  const update = tools.find(tool => tool.name.endsWith('settings_downloads_update')), read = tools.find(tool => tool.name.endsWith('settings_downloads_read'));
  const policy = { engine: 'auto', thresholdMiB: 8192, aria2Path: path.join(f.dataDir, 'aria2c.exe'), connections: 8 };
  assert.deepEqual((await update.execute({ downloadTransfer: policy })).downloadTransfer, policy);
  assert.deepEqual((await read.execute({})).downloadTransfer, policy);
  assert.deepEqual((await f.owner.operations.readSettings()).downloadTransfer, policy);
  for (const transfer of [{ engine: 'python' }, { connections: 17 }, { thresholdMiB: '2048' }, { thresholdMiB: 0 }, { extra: true }, { aria2Path: 'C:/tool\n--secret' }])
    await assert.rejects(update.execute({ downloadTransfer: transfer }));
  assert.equal(calls.length, 2);
  await assert.rejects(update.execute({ downloadTransfer: { aria2Path: 'relative-executable' } }), { statusCode: 400 });
  assert.deepEqual((await f.owner.operations.readSettings()).downloadTransfer, policy);
});
