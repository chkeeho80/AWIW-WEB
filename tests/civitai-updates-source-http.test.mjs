import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { createApp } from '../server.mjs';
import { createCivitaiUpdatesService } from '../backend/civitai-updates.mjs';

const date = '2026-09-01T00:00:00Z';
const changelog = { id: 17, title: 'Verified release', content: '<p>Archived body</p>', effectiveAt: date, updatedAt: date,
  type: 'feature', tags: ['generation'], disabled: false, sticky: false };
const response = () => Response.json({ result: { data: { json: { items: [changelog] } } } });
async function fixture(t, fetchImpl = response) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-updates-source-http-')), dataDir = join(directory, 'data');
  const app = await createApp({ dataDir, civitaiOptions: { fetchImpl() { throw Error('Source HTTP fixture must stay offline.'); } },
    serviceFactories: { updates: options => createCivitaiUpdatesService({ ...options, fetchImpl }) },
    httpShutdownOptions: { graceMs: 100, onDiagnostic() {} } });
  t.after(async () => {
    await app.close(); const scope = relative(tmpdir(), directory); assert.ok(scope && !isAbsolute(scope) && !scope.startsWith('..'));
    await rm(directory, { recursive: true, force: true });
  });
  await listenForFetch(app.server);
  const base = 'http://127.0.0.1:' + app.server.address().port;
  const request = (route, method = 'GET', body) => fetch(base + route, { method,
    headers: body ? { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' } : {}, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { app, directory, dataDir, request };
}

test('real Updates and source HTTP routes use the same direct operations and HEAD read boundary', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/api/civitai/updates/refresh', 'POST', { source: 'changelog' })).status, 200);
  const list = await (await f.request('/api/civitai/updates')).json();
  assert.deepEqual(list, await f.app.updates.operations.listUpdates({}));
  const body = await (await f.request('/api/civitai/updates/changelog/17')).json();
  assert.deepEqual(body, await f.app.updates.operations.getUpdate({ source: 'changelog', id: 17 }));
  for (const route of ['/api/civitai/updates', '/api/civitai/updates/changelog/17', '/api/civitai/source-sync', '/api/civitai/source-sync/failures']) {
    const head = await f.request(route, 'HEAD'); assert.equal(head.status, 200); assert.equal(await head.text(), '');
  }
  const folder = join(f.directory, 'models'); await mkdir(folder);
  const source = await f.app.library.addSource(folder, { autoSync: false }); await f.app.library.waitForScan(source.id);
  const changed = await f.request('/api/civitai/source-sync/' + source.id, 'POST', { action: 'pause', sourceIds: ['body-must-not-override-path'] });
  assert.equal(changed.status, 202); assert.equal((await changed.json()).civitaiSync.status, 'disabled');
  assert.deepEqual(await (await f.request('/api/civitai/source-sync')).json(), await f.app.civitai.operations.listSourceSync({}));
  assert.deepEqual(await (await f.request('/api/civitai/source-sync/failures?sourceId=' + source.id)).json(),
    await f.app.civitai.operations.listSourceSyncFailures({ sourceId: source.id }));
  const direct = await f.app.civitai.operations.listSourceSync({}); direct.items[0].civitaiSync.enabled = true;
  assert.equal((await f.app.civitai.operations.listSourceSync({})).items[0].civitaiSync.enabled, false);
});

test('application stops Updates producers before HTTP drain and a late provider cannot change the closed archive', async t => {
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const f = await fixture(t, async () => { entered.resolve(); await release.promise; return response(); });
  t.after(() => release.resolve());
  const reading = f.request('/api/civitai/updates/refresh', 'POST', { source: 'changelog' });
  await entered.promise;
  let timer;
  try {
    await Promise.race([f.app.close(), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Updates blocked application drain.')), 2000); })]);
  } finally { clearTimeout(timer); release.resolve(); }
  const result = await reading; assert.equal(result.status, 499); assert.equal(f.app.server.listening, false);
  await new Promise(resolve => setImmediate(resolve));
  const db = new DatabaseSync(join(f.dataDir, 'civitai-updates.sqlite3'), { readOnly: true });
  try { assert.equal(db.prepare('SELECT count(*) AS n FROM items').get().n, 0); }
  finally { db.close(); }
  await assert.rejects(f.app.updates.operations.listUpdates({}), { statusCode: 503 });
});
