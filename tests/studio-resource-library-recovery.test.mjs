import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createStudioResourceLibrary } from '../backend/studio-resource-library.mjs';

const version = id => ({ id, modelId: id + 100, name: `Version ${id}`, modelName: `Model ${id}`, type: 'LORA', baseModel: 'SDXL', images: [] });
const pause = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
function fixture(t, options = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
  const versions = new Map([1, 2, 3].map(id => [id, version(id)])), calls = [];
  const civitai = {
    getCachedVersion: id => { options.onCachedVersion?.(id); return versions.get(id); }, contentRatings: () => ({ configured: false }),
    async handle(request) { calls.push(request); return options.handle ? options.handle(request) : { data: { versions: [...versions.values()], nextCursor: null } }; }
  };
  const library = createStudioResourceLibrary({ db, civitai, tokenProvider: options.tokenProvider, draftResources: options.draftResources });
  t.after(async () => { await library.close(); db.close(); });
  const rows = () => db.prepare('SELECT * FROM studio_resources ORDER BY version_id').all().map(row => ({ ...row }));
  return { db, versions, library, calls, rows, operations: library.operations };
}

test('resource selection rolls back its insert if bounded history cleanup fails, then accepts a retry', async t => {
  const f = fixture(t);
  f.db.exec("CREATE TRIGGER reject_resource_cleanup BEFORE DELETE ON studio_resources BEGIN SELECT RAISE(ABORT,'cleanup failed'); END");
  // The trim pass deletes non-selected rows. Keep one to make the failure real.
  f.db.prepare('INSERT INTO studio_resources VALUES(?,?,?,?,?)').run(3, JSON.stringify(version(3)), 0, 0, 0);
  const before = f.rows();
  await assert.rejects(f.operations.selectResource({ versionId: 1 }), /cleanup failed/);
  assert.deepEqual(f.rows(), before, 'The failed selection must not publish its earlier UPSERT.');
  f.db.exec('DROP TRIGGER reject_resource_cleanup');
  assert.equal((await f.operations.selectResource({ versionId: 1 })).id, 1);
  assert.deepEqual(f.rows().map(row => row.version_id), [1]);
});

test('favorite removal rolls back if cleanup cannot delete the saved identity, then succeeds on retry', async t => {
  const f = fixture(t);
  await f.operations.setResourceFavorite({ versionId: 1, favorite: true });
  const before = f.rows();
  f.db.exec("CREATE TRIGGER reject_resource_cleanup BEFORE DELETE ON studio_resources BEGIN SELECT RAISE(ABORT,'cleanup failed'); END");
  await assert.rejects(f.operations.setResourceFavorite({ versionId: 1, favorite: false }), /cleanup failed/);
  assert.deepEqual(f.rows(), before, 'An error must not quietly persist the favorite toggle.');
  f.db.exec('DROP TRIGGER reject_resource_cleanup');
  assert.equal((await f.operations.setResourceFavorite({ versionId: 1, favorite: false })).favorite, false);
  assert.deepEqual(f.rows(), []);
});

test('draft history seeding and its completion marker commit together and a failed seed remains retryable', async t => {
  const f = fixture(t, { draftResources: () => [{ versionId: 1 }, { versionId: 2 }] });
  f.db.exec("CREATE TRIGGER reject_history_marker BEFORE INSERT ON settings WHEN NEW.key='studioResourceHistorySeeded' BEGIN SELECT RAISE(ABORT,'marker failed'); END");
  await assert.rejects(f.operations.listResources({ source: 'recent' }), /marker failed/);
  assert.deepEqual(f.rows(), []);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM settings').get().n, 0);
  f.db.exec('DROP TRIGGER reject_history_marker');
  assert.deepEqual((await f.operations.listResources({ source: 'recent' })).items.map(item => item.id), [1, 2]);
  assert.equal(JSON.parse(f.db.prepare("SELECT value FROM settings WHERE key='studioResourceHistorySeeded'").get().value), true);
});

for (const advanceMs of [1, 25]) test(`draft seed preserves newest-first input order when cache reads advance the clock by ${advanceMs}ms`, async t => {
  const seedTime = 1_700_000_000_000, ids = [1, 3, 2];
  let now = seedTime, seedReads = 0;
  t.mock.method(Date, 'now', () => now);
  const f = fixture(t, {
    draftResources: () => { seedReads++; return ids.map(versionId => ({ versionId })); },
    onCachedVersion: () => { now += advanceMs; },
  });
  assert.deepEqual((await f.operations.listResources({ source: 'recent' })).items.map(item => item.id), ids);
  const rows = f.rows();
  assert.deepEqual(ids.map(id => rows.find(row => row.version_id === id).selected_at), ids.map((_id, index) => seedTime - index - 1));
  assert.equal(JSON.parse(f.db.prepare("SELECT value FROM settings WHERE key='studioResourceHistorySeeded'").get().value), true);
  assert.deepEqual((await f.operations.listResources({ source: 'recent' })).items.map(item => item.id), ids);
  assert.deepEqual(f.rows(), rows, 'Reading an already seeded history cannot reseed or rewrite its ranks.');
  assert.equal(seedReads, 1);
});

test('invalid local cursor rejects before history is seeded', async t => {
  let seeds = 0;
  const f = fixture(t, { draftResources: () => { seeds++; return [{ versionId: 1 }]; } });
  await assert.rejects(f.operations.listResources({ source: 'recent', cursor: 'provider-cursor' }), error => error.statusCode === 400);
  assert.equal(seeds, 0); assert.deepEqual(f.rows(), []);
});

test('resource writes compose with the owning Studio transaction without committing it', async t => {
  const f = fixture(t);
  f.db.exec('BEGIN');
  await f.operations.selectResource({ versionId: 1 });
  assert.equal(f.rows().length, 1);
  f.db.exec('ROLLBACK');
  assert.deepEqual(f.rows(), []);
});

test('resource operations snapshot inputs and return detached results with HTTP and HEAD parity', async t => {
  const f = fixture(t);
  assert.ok(Object.isFrozen(f.operations));
  const input = { versionId: 1 }, pending = f.operations.selectResource(input);
  input.versionId = 2;
  const first = await pending;
  assert.equal(first.id, 1);
  first.modelName = 'changed by caller';
  const recent = await f.operations.listResources({ source: 'recent' });
  assert.equal(recent.items[0].modelName, 'Model 1');
  const options = { query: new URLSearchParams({ source: 'recent' }), path: '/api/civitai/studio/resources' };
  assert.deepEqual((await f.library.handle({ ...options, method: 'GET' })).data, recent);
  assert.deepEqual((await f.library.handle({ ...options, method: 'HEAD' })).data, recent);
  const profile = await f.operations.saveResourceProfile({ username: '@MyCreator' });
  assert.deepEqual(profile, { username: 'MyCreator', hasApiKey: false });
  assert.deepEqual((await f.library.handle({ method: 'POST', path: '/api/civitai/studio/resource-profile', body: { username: '@MyCreator' } })).data, profile);
  const previews = await f.operations.readResourcePreviews({ ids: [1, 1, 999] });
  assert.deepEqual(previews, { items: [{ id: 1, thumbnailUrl: null }, { id: 999, thumbnailUrl: null }] });
  assert.deepEqual((await f.library.handle({ method: 'HEAD', path: '/api/civitai/studio/resource-previews', query: { ids: '1,1,999' } })).data, previews);
  assert.equal((await f.library.handle({ method: 'POST', path: '/api/civitai/studio/resources/1/favorite', body: { versionId: 2, favorite: true } })).data.id, 1);
});

test('pre-aborted resource operations reject before provider or local mutations', async t => {
  const f = fixture(t), controller = new AbortController(); controller.abort();
  for (const [name, input] of [
    ['listResources', {}], ['saveResourceProfile', { username: 'NewName' }], ['readResourcePreviews', { ids: [1] }],
    ['selectResource', { versionId: 1 }], ['setResourceFavorite', { versionId: 1, favorite: true }]
  ]) await assert.rejects(f.operations[name](input, { signal: controller.signal }), error => error.statusCode === 499);
  assert.equal(f.calls.length, 0); assert.deepEqual(f.rows(), []);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM settings').get().n, 0);
});

test('resource request abort forwards its signal and ignores a late provider result without database access', async t => {
  const response = pause(), started = pause();
  const f = fixture(t, { handle: request => { started.resolve(request); return response.promise; } });
  const controller = new AbortController(), pending = f.operations.listResources({}, { signal: controller.signal });
  const request = await started.promise;
  assert.equal(request.signal.aborted, false);
  controller.abort();
  await assert.rejects(pending, error => error.statusCode === 499);
  assert.equal(request.signal.aborted, true);
  // If the provider ignores cancellation and replies after close, no item()
  // lookup may touch the already-closed database.
  response.resolve({ data: { versions: [version(1)] } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.rows(), []);
  assert.equal((await f.operations.listResources({ source: 'mine' })).items.length, 0);
});

test('closing resources cancels remote work and keeps the parent database open', async t => {
  const response = pause(), started = pause();
  const f = fixture(t, { handle: request => { started.resolve(request); return response.promise; } });
  const pending = f.operations.listResources({}); await started.promise;
  const close = f.library.close();
  assert.equal(f.library.close(), close);
  await assert.rejects(pending, error => error.statusCode === 499);
  let drained=false;close.then(()=>{drained=true;});await new Promise(resolve=>setImmediate(resolve));assert.equal(drained,false,'Close must drain the underlying ignored-abort provider work.');
  response.resolve({ data: { versions: [version(1)] } });await close;
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM studio_resources').get().n, 0);
  await assert.rejects(f.operations.listResources({}), error => error.statusCode === 503);
  await new Promise(resolve => setImmediate(resolve));
});

test('resource input and signal contracts reject malformed values without work', async t => {
  const f = fixture(t);
  for (const input of [null, [], 'bad', new Date()]) await assert.rejects(f.operations.selectResource(input), error => error.statusCode === 400);
  for (const options of [null, [], { signal: {} }, { signal: true }]) await assert.rejects(f.operations.selectResource({ versionId: 1 }, options), error => error.statusCode === 400);
  await assert.rejects(f.operations.selectResource({ versionId: true }), error => error.statusCode === 400);
  await assert.rejects(f.operations.readResourcePreviews({ ids: [true] }), error => error.statusCode === 400);
  await assert.rejects(f.operations.readResourcePreviews({ ids: Array.from({ length: 51 }, (_, i) => i + 1) }), error => error.statusCode === 400);
  assert.equal(f.calls.length, 0); assert.deepEqual(f.rows(), []);
});

test('an asynchronous API key provider yields its actual key availability without a phantom true profile', async t => {
  const f = fixture(t, { tokenProvider: async () => '' });
  assert.deepEqual(await f.operations.saveResourceProfile({ username: 'MyCreator' }), { username: 'MyCreator', hasApiKey: false });
  const gate = pause(), started = pause();
  const blocked = fixture(t, { tokenProvider: () => { started.resolve(); return gate.promise; } });
  const controller = new AbortController(), pending = blocked.operations.saveResourceProfile({ username: 'Other' }, { signal: controller.signal });
  await started.promise; controller.abort();
  await assert.rejects(pending, error => error.statusCode === 499);
  gate.resolve('secret'); await new Promise(resolve => setImmediate(resolve));
  assert.equal(blocked.db.prepare('SELECT COUNT(*) AS n FROM settings').get().n, 0);
});
