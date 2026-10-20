import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { createLibrary } from '../backend/library.mjs';
import { createModelActionsService } from '../backend/model-actions.mjs';
import { createApp } from '../server.mjs';

const status = expected => cause => cause.statusCode === expected;
async function waitSource(library, id) {
  for (let i = 0; i < 1000; i++) {
    const source = library.listSources().find(item => item.id === id);
    if (source.status !== 'scanning') return source;
    await delay(5);
  }
  assert.fail('Fixture scan did not complete.');
}
async function scan(library, id) {
  await library.scanSource(id);
  assert.equal((await waitSource(library, id)).status, 'ready');
}
async function fixture(t, { http = false } = {}) {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'awiw-missing-record-'));
  const folder = path.join(root, 'Arbitrary folder'), dataDir = path.join(root, 'data');
  await fs.mkdir(folder);
  const original = path.join(folder, 'Gone.ckpt'), companion = path.join(folder, 'Gone.metadata.json');
  await fs.writeFile(original, 'model fixture');
  await fs.writeFile(companion, '{"label":"retained companion"}');
  await fs.writeFile(path.join(folder, 'Kept.ckpt'), 'unrelated model');
  const app = http ? await createApp({ dataDir, civitaiOptions: { fetchImpl: () => { throw new Error('External requests are not allowed in this test.'); } } }) : null;
  const library = app?.library || await createLibrary({ dataDir });
  let actions, url;
  if (app) {
    await listenForFetch(app.server);
    url = `http://127.0.0.1:${app.server.address().port}`;
  }
  t.after(async () => {
    await actions?.close();
    if (app) await app.close(); else await library.close();
    const relative = path.relative(path.resolve(tmpdir()), path.resolve(root));
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative) && path.basename(root).startsWith('awiw-missing-record-'));
    await fs.rm(root, { recursive: true, force: true });
  });
  const source = await library.addSource(folder);
  if (app) await app.modelActions.handle({ method: 'PUT', path: '/api/model-actions/watch', body: { sourceId: source.id, enabled: false } });
  await scan(library, source.id);
  const model = library.listModels({ q: 'Gone' }).items[0];
  return {
    root, folder, dataDir, original, companion, library, model, source, app,
    async makeMissing() { await fs.unlink(original); await scan(library, source.id); assert.equal(library.getModel(model.id).availability, 'missing'); },
    async actions() {
      actions = await createModelActionsService({ dataDir, library });
      await actions.handle({ method: 'PUT', path: '/api/model-actions/watch', body: { sourceId: source.id, enabled: false } });
      return actions;
    },
    async request(route, method = 'GET', headers = {}) {
      const response = await fetch(url + route, { method, headers: { 'X-AWIW-Request': '1', 'Content-Type': 'application/json', ...headers }, ...(method === 'GET' ? {} : { body: '{}' }) });
      return { status: response.status, body: await response.json() };
    },
  };
}

test('removing a missing record updates counts and facets, preserves companions/caches and allows a fresh future scan', async t => {
  const f = await fixture(t), events = [];
  f.library.subscribe(event => events.push(event));
  const cache = path.join(f.dataDir, 'model-previews', 'retained.webp');
  await fs.writeFile(cache, 'shared cache fixture');
  await f.makeMissing();
  const companion = await fs.readFile(f.companion);
  assert.deepEqual(await f.library.removeModelRecord(f.model.id), { removed: true, id: f.model.id });
  assert.equal(f.library.getModel(f.model.id), null);
  assert.equal(f.library.listModels().total, 1);
  assert.equal(f.library.listModels({ q: 'Gone' }).total, 0);
  assert.equal(f.library.listModels().facets.statuses.find(item => item.id === 'missing').count, 0);
  assert.equal(f.library.listSources()[0].modelCount, 1);
  assert.deepEqual(events.filter(event => event.type === 'model-record-removed'), [{ type: 'model-record-removed', sourceId: f.source.id, modelId: f.model.id }]);
  assert.deepEqual(await fs.readFile(f.companion), companion);
  assert.equal(await fs.readFile(cache, 'utf8'), 'shared cache fixture');
  assert.equal(await fs.readFile(path.join(f.folder, 'Kept.ckpt'), 'utf8'), 'unrelated model');
  await assert.rejects(f.library.removeModelRecord(f.model.id), status(404));
  await fs.writeFile(f.original, 'new file at the former path');
  await scan(f.library, f.source.id);
  const returned = f.library.listModels({ q: 'Gone' }).items[0];
  assert.notEqual(returned.id, f.model.id);
  assert.equal(returned.availability, 'available');
  assert.equal(returned.hash, '');
});

test('existing files and files restored after the missing scan cannot have their records removed', async t => {
  const f = await fixture(t);
  await assert.rejects(f.library.removeModelRecord(f.model.id), status(409));
  await f.makeMissing();
  await fs.writeFile(f.original, 'returned model');
  await assert.rejects(f.library.removeModelRecord(f.model.id), /exists again/);
  assert.ok(f.library.getModel(f.model.id));
  assert.equal(await fs.readFile(f.original, 'utf8'), 'returned model');
});

test('removing a model record after an external move preserves the unregistered backup', async t => {
  const f = await fixture(t), backupFolder = path.join(f.root, 'Unregistered backup');
  await fs.mkdir(backupFolder);
  const backup = path.join(backupFolder, path.basename(f.original));
  const bytes = await fs.readFile(f.original);
  await fs.rename(f.original, backup);
  await scan(f.library, f.source.id);
  assert.equal(f.library.getModel(f.model.id).availability, 'missing');
  assert.deepEqual(await f.library.removeModelRecord(f.model.id), { removed: true, id: f.model.id });
  assert.equal(f.library.getModel(f.model.id), null);
  assert.deepEqual(await fs.readFile(backup), bytes);
  assert.equal(await fs.readFile(f.companion, 'utf8'), '{"label":"retained companion"}');
  assert.equal(await fs.readFile(path.join(f.folder, 'Kept.ckpt'), 'utf8'), 'unrelated model');
  assert.equal(f.library.listSources().length, 1);
  assert.equal(f.library.listModels().total, 1);
});

test('the final absence check rejects a model that reappears during root verification', async t => {
  const f = await fixture(t);
  await f.makeMissing();
  const lstat = fs.lstat; let roots = 0;
  fs.lstat = async (file, ...args) => {
    if (file === f.folder && ++roots === 2) await fs.writeFile(f.original, 'returned during verification');
    return lstat(file, ...args);
  };
  try { await assert.rejects(f.library.removeModelRecord(f.model.id), /exists again/); }
  finally { fs.lstat = lstat; }
  assert.ok(f.library.getModel(f.model.id));
});

test('offline, replaced and unverified roots retain their missing records', async t => {
  const f = await fixture(t);
  await f.makeMissing();
  const moved = path.join(f.root, 'Offline folder');
  await fs.rename(f.folder, moved);
  await assert.rejects(f.library.removeModelRecord(f.model.id), /unavailable/);
  await fs.mkdir(f.folder);
  await assert.rejects(f.library.removeModelRecord(f.model.id), /registered folder changed/);
  await fs.rmdir(f.folder);
  await f.library.scanSource(f.source.id);
  assert.equal((await waitSource(f.library, f.source.id)).status, 'error');
  await fs.rename(moved, f.folder);
  await assert.rejects(f.library.removeModelRecord(f.model.id), /confirmed missing/);
  assert.ok(f.library.getModel(f.model.id));
});

test('inaccessible or redirected parent paths cannot be treated as confirmed absence', async t => {
  const f = await fixture(t);
  const nested = path.join(f.folder, 'nested'); await fs.mkdir(nested);
  const file = path.join(nested, 'Nested.ckpt'); await fs.writeFile(file, 'nested fixture');
  await scan(f.library, f.source.id);
  const id = f.library.listModels({ q: 'Nested' }).items[0].id;
  await fs.unlink(file); await scan(f.library, f.source.id);
  const lstat = fs.lstat;
  fs.lstat = async (target, ...args) => {
    if (target === nested) throw Object.assign(new Error('Permission denied'), { code: 'EACCES' });
    return lstat(target, ...args);
  };
  try { await assert.rejects(f.library.removeModelRecord(id), /cannot be verified/); }
  finally { fs.lstat = lstat; }
  assert.ok(f.library.getModel(id));
  // Removing a genuinely absent subfolder is different from an access failure.
  await fs.rmdir(nested);
  assert.deepEqual(await f.library.removeModelRecord(id), { removed: true, id });
});

test('scans, hashes and file-operation leases block record removal', async t => {
  const f = await fixture(t);
  await f.makeMissing();
  const release = f.library.acquireSourceLease([f.source.id]);
  try { await assert.rejects(f.library.removeModelRecord(f.model.id), status(409)); }
  finally { release(); }
  await f.library.scanSource(f.source.id);
  await assert.rejects(f.library.removeModelRecord(f.model.id), status(409));
  await waitSource(f.library, f.source.id);
  const kept = f.library.listModels({ q: 'Kept' }).items[0];
  await f.library.hashModel(kept.id);
  await assert.rejects(f.library.removeModelRecord(f.model.id), status(409));
  await f.library.waitForHash(kept.id);
  assert.ok(f.library.getModel(f.model.id));
});

test('quarantine and interrupted file recovery protect the record and remain restorable', async t => {
  const f = await fixture(t), actions = await f.actions();
  const call = async (route, body) => (await actions.handle({ method: 'POST', path: '/api/model-actions/' + route, body })).data;
  const { review } = await call('review', { action: 'quarantine', modelId: f.model.id });
  await call('apply', { reviewId: review.id, nonce: review.nonce });
  assert.equal(f.library.getModel(f.model.id).availability, 'missing');
  await assert.rejects(f.library.removeModelRecord(f.model.id, { assertRemovable: actions.assertModelRecordRemovable }), /Recovery/);
  await assert.rejects(f.library.removeModelRecord(f.model.id), /quarantined/);
  const { review: restore } = await call('restore/review', { operationId: review.id });
  await call('apply', { reviewId: restore.id, nonce: restore.nonce });
  assert.equal(await fs.readFile(f.original, 'utf8'), 'model fixture');
  await f.makeMissing();
  const db = new DatabaseSync(path.join(f.dataDir, 'model-actions.sqlite3'));
  try {
    for (const state of ['interrupted', 'recovery_required', 'applying']) {
      const operation = { modelId: f.model.id, action: 'move', status: state };
      db.prepare('INSERT OR REPLACE INTO model_operations VALUES(?,?,?)').run('recovery-fixture', state, JSON.stringify(operation));
      await assert.rejects(f.library.removeModelRecord(f.model.id, { assertRemovable: actions.assertModelRecordRemovable }), /Recovery/);
    }
    db.prepare('DELETE FROM model_operations WHERE id=?').run('recovery-fixture');
  } finally { db.close(); }
  assert.equal((await f.library.removeModelRecord(f.model.id, { assertRemovable: actions.assertModelRecordRemovable })).removed, true);
});

test('HTTP record removal requires a protected DELETE, leaves originals alone and invalidates detail/list results', async t => {
  const f = await fixture(t, { http: true }), route = `/api/models/${f.model.id}/record`;
  assert.equal((await f.request(route)).status, 405);
  assert.equal((await f.request(route, 'POST')).status, 405);
  assert.equal((await f.request(route, 'DELETE')).status, 409);
  await f.makeMissing();
  assert.equal((await f.request(route, 'DELETE', { Origin: 'https://foreign.example' })).status, 403);
  const response = await f.request(route, 'DELETE');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { removed: true, id: f.model.id });
  assert.equal((await f.request(`/api/models/${f.model.id}`)).status, 404);
  assert.equal((await f.request('/api/models')).body.total, 1);
  assert.equal((await f.request('/api/model-sources')).body.items[0].modelCount, 1);
  assert.equal((await f.request(route, 'DELETE')).status, 404);
  assert.equal(await fs.readFile(f.companion, 'utf8'), '{"label":"retained companion"}');
});
