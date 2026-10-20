import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { createCivitaiCollections } from '../backend/civitai-collections.mjs';
import { ensureDevelopmentDirectory, assertUnlinkedPath, workspaceRoot } from '../tools/development-paths.mjs';

const image = (id, rating = 1) => ({ id, type: 'image', url: `https://image.civitai.com/image-${id}/width=800/image.jpeg`, nsfwLevel: rating, createdAt: '2026-10-20T00:00:00Z' });
async function fixture(t) {
  const directory = await ensureDevelopmentDirectory(workspaceRoot, 'test-data', 'collection-thumbnail-' + randomUUID());
  const state = { prefs: { configured: true, revision: 1, mask: 31 }, rows: [], cover: null, calls: 0, offline: false };
  const options = { dataDir: directory, getContentRatings: () => state.prefs, mediaURL: url => '/media?url=' + encodeURIComponent(url),
    normalizeImage: raw => ({ id: raw.id, previewUrl: raw.id === 5 ? null : '/image/' + raw.id }),
    client: { async request(path) {
      state.calls++; if (state.offline) throw Object.assign(Error('offline'), { statusCode: 503 });
      const id = /^\/api\/v1\/collections\/(\d+)$/.exec(path)?.[1];
      return id ? { id: Number(id), name: 'Collection ' + id, type: 'Image', read: 'Public', coverImageUrl: state.cover, coverImage: state.cover ? { nsfwLevel: 1 } : undefined }
        : { result: { data: { json: { items: state.rows, nextCursor: null } } } };
    } } };
  let service = await createCivitaiCollections(options);
  const f = { state, get service() { return service; },
    async reopen() { await service.close(); service = await createCivitaiCollections(options); },
    register: id => service.operations.register({ identity: id }),
    query: (id, input = {}) => service.operations.query({ collectionId: id, ...input }),
    get: id => service.operations.get({ collectionId: id }) };
  t.after(async () => { await service.close(); await assertUnlinkedPath(workspaceRoot, directory); await rm(directory, { recursive: true }); });
  return f;
}

test('missing provider cover uses an already-read image in list, get, query and reopen without changing registration', async t => {
  const f = await fixture(t), registration = await f.register(10);
  assert.equal(registration.previewUrl, null); f.state.rows = [image(7)];
  const page = await f.query(10);
  assert.equal(page.collection.previewUrl, '/image/7');
  const calls = f.state.calls;
  for (const value of [(await f.service.operations.list()).items[0], await f.get(10), (await f.query(10)).collection,
    (await f.service.operations.readCache({ collectionId: 10 })).result.collection]) {
    assert.equal(value.previewUrl, '/image/7'); assert.equal(value.previewStatus, 'available');
    assert.equal(value.revision, registration.revision); assert.equal(value.registeredAt, registration.registeredAt);
    assert.equal(value.updatedAt, registration.updatedAt);
  }
  assert.equal(f.state.calls, calls, 'thumbnail projection must not fetch or re-register');
  await f.reopen(); assert.equal((await f.get(10)).previewUrl, '/image/7'); assert.equal(f.state.calls, calls);
});

test('an official cover keeps priority over the collection image fallback', async t => {
  const f = await fixture(t); f.state.cover = 'https://image.civitai.com/cover/width=450/image.jpeg';
  const registration = await f.register(10); f.state.rows = [image(7)];
  assert.equal((await f.query(10)).collection.previewUrl, registration.previewUrl);
  assert.equal((await f.get(10)).previewUrl, registration.previewUrl);
});

test('fallback cannot cross collections, policy masks, policy revisions or an unconfigured policy', async t => {
  const f = await fixture(t); await f.register(10); await f.register(11); f.state.rows = [image(7)]; await f.query(10);
  assert.equal((await f.get(11)).previewUrl, null);
  f.state.prefs = { configured: true, revision: 1, mask: 1 }; assert.equal((await f.get(10)).previewUrl, null);
  f.state.prefs = { configured: true, revision: 2, mask: 31 }; assert.equal((await f.get(10)).previewUrl, null);
  f.state.prefs = { configured: false, revision: 1, mask: 31 }; assert.equal((await f.get(10)).previewUrl, null);
});

test('fallback uses only allowed usable images, including cached stale replies', async t => {
  const f = await fixture(t); f.state.prefs = { configured: true, revision: 1, mask: 1 };
  await f.register(10); f.state.rows = [image(1, 32), image(2, 16), image(3, 0), image(5, 1), image(7, 1)];
  assert.equal((await f.query(10)).collection.previewUrl, '/image/7');
  f.state.offline = true;
  const page = await f.query(10, { refresh: true }); assert.equal(page.stale, true); assert.equal(page.collection.previewUrl, '/image/7');
});

test('empty collections and failed reads retain a missing preview without extra requests', async t => {
  const f = await fixture(t); await f.register(10);
  const page = await f.query(10); assert.equal(page.collection.previewUrl, null); assert.equal(page.collection.previewStatus, 'unavailable');
  f.state.offline = true; const calls = f.state.calls;
  assert.equal((await f.get(10)).previewUrl, null); assert.equal(f.state.calls, calls);
});
