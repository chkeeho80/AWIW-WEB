import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify as stringifyDevalue } from 'devalue';
import { createCivitaiCollections, parseCollectionIdentity, collectionImageSource } from '../backend/civitai-collections.mjs';

const collection = (id, extra = {}) => ({ id, name: `Collection ${id}`, description: '<p>A reference collection</p>', type: 'Image', read: 'Public', user: { username: 'artist' }, coverImageUrl: `https://image.civitai.com/cover-${id}/width=450/cover.jpeg`, ...extra });
const image = (id, extra = {}) => ({ id, type: 'image', url: `https://image.civitai.com/image-${id}/width=800/image.jpeg`, createdAt: '2026-09-24T00:00:00Z', meta: { prompt: 'A landscape' }, ...extra });
const trpc = value => ({ result: { data: { json: value } } });
const response = (items, nextCursor = null) => trpc({ items, nextCursor });

async function fixture(t, handler = () => response([])) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-collections-'));
  const state = { calls: [], fail: null, registrations: new Map() };
  const client = { async request(path, options) {
    const url = new URL(path, 'https://civitai.com'); state.calls.push({ url, options });
    if (state.fail) throw state.fail;
    if (/^\/api\/v1\/collections\/\d+$/.test(url.pathname)) {
      const id = Number(url.pathname.split('/').at(-1)); return state.registrations.get(id) || collection(id);
    }
    return handler(url, state, options);
  } };
  const options = { dataDir, client, mediaURL: url => '/media?url=' + encodeURIComponent(url), normalizeImage: raw => ({ id: raw.id, previewUrl: '/media?url=' + encodeURIComponent(raw.url), prompt: raw.meta?.prompt || '', createdAt: raw.createdAt }) };
  let service = await createCivitaiCollections(options);
  const call = (suffix = '', body, method = body === undefined ? 'GET' : 'POST', query) => service.handle({ method, path: '/api/civitai/curate/collections' + suffix, body, query });
  const register = id => call('/register', { identity: id });
  const requestInput = url => JSON.parse(url.searchParams.get('input')).json;
  t.after(async () => { await service.close(); await rm(dataDir, { recursive: true, force: true }); });
  return { state, call, register, requestInput, async reopen() { await service.close(); service = await createCivitaiCollections(options); } };
}

test('collection identities accept only exact Civitai collection IDs and URLs', () => {
  assert.equal(parseCollectionIdentity(' 123 '), 123);
  assert.equal(parseCollectionIdentity('https://civitai.com/collections/123/my-references?sort=Newest'), 123);
  assert.equal(parseCollectionIdentity('https://www.civitai.red/collections/123'), 123);
  for (const value of [true, 0, -1, 1.5, '2147483648', 'https://example.com/collections/123', 'https://civitai.com@evil.test/collections/123', 'http://civitai.com/collections/123', 'https://civitai.com:444/collections/123', 'https://civitai.com/models/123', 'https://civitai.com/hubs/test', 'https://civitai.com/collections/123/review/more']) assert.throws(() => parseCollectionIdentity(value), { statusCode: 400 });
});

test('registration verifies the returned identity, image type, visibility and preserves local registrations', async t => {
  const f = await fixture(t);
  for (const [id, value, status] of [[1, collection(2), 502], [2, collection(2, { type: 'Model' }), 400], [3, collection(3, { read: 'Private' }), 404]]) {
    f.state.registrations.set(id, value); await assert.rejects(f.register(id), { statusCode: status });
  }
  const saved = (await f.register(4)).data;
  assert.equal(saved.id, 4); assert.equal(saved.type, 'Image'); assert.equal(saved.creator, 'artist'); assert.equal(saved.description, 'A reference collection'); assert.equal(saved.itemCount, null);
  await f.reopen(); assert.equal((await f.call()).data.items[0].id, 4);
  await f.register(4); assert.equal((await f.call()).data.items.length, 1);
  const calls = f.state.calls.length; await f.call('/4', {}, 'DELETE');
  assert.equal(f.state.calls.length, calls, 'unregister must never mutate Civitai');
  await f.reopen(); assert.equal((await f.call()).data.items.length, 0);
});

test('search returns only image collections and binds paging to query, sort and mature selection', async t => {
  const f = await fixture(t, url => {
    assert.equal(url.pathname, '/api/v1/collections');
    if (url.searchParams.has('cursor')) { assert.equal(url.searchParams.get('cursor'), '10'); return { items: [collection(11)], metadata: {} }; }
    return { items: [collection(1), collection(2, { type: 'Model' }), collection(3, { read: 'Private' })], metadata: { nextCursor: 10 } };
  });
  const first = (await f.call('/search', { query: 'landscape', sort: 'Newest' })).data;
  assert.deepEqual(first.items.map(item => item.id), [1]); assert.equal(first.scannedCount, 3); assert.ok(first.nextCursor);
  await assert.rejects(f.call('/search', { query: 'portrait', sort: 'Newest', cursor: first.nextCursor }), { statusCode: 409 });
  await assert.rejects(f.call('/search', { query: 'landscape', sort: 'Newest', mature: true, cursor: first.nextCursor }), { statusCode: 409 });
  assert.equal((await f.call('/search', { query: 'landscape', sort: 'Newest', cursor: first.nextCursor })).data.items[0].id, 11);
  const popular = (await f.call('/search', { query: '', sort: 'Most Followers', mature: true })).data;
  assert.equal(popular.nextCursor, null); assert.equal(popular.limitedPagination, true); assert.equal(popular.mature, true);
  assert.equal(f.state.calls.at(-1).url.searchParams.get('nsfw'), 'true');
});

test('real tRPC response formats, UUID image URLs and cache-first reopen preserve actual images only', async t => {
  const uuid = '3febbb56-cd86-4d79-9d24-317458926944';
  const f = await fixture(t, url => {
    const input = f.requestInput(url); assert.equal(input.collectionId, 1); assert.deepEqual(input.types, ['image']); assert.equal(input.withMeta, false); assert.deepEqual(input.include, ['metaSelect']); assert.equal(input.browsingLevel, 1);
    return { result: { data: stringifyDevalue({ items: [image(1, { url: uuid, createdAt: new Date('2026-09-24T00:00:00Z') }), image(1), image(2, { type: 'video' }), image(3, { url: 'https://evil.test/image.jpg' })], nextCursor: 5 }) } };
  });
  await f.register(1);
  const page = (await f.call('/1/query', {})).data;
  assert.deepEqual(page.items.map(item => item.id), [1]); assert.match(decodeURIComponent(page.items[0].previewUrl), /xG1nkqKTMzGDvpLrqFT7WA\/3febbb56.*\/width=800\//);
  assert.equal(page.items[0].createdAt, '2026-09-24T00:00:00.000Z'); assert.ok(page.nextCursor); assert.equal(page.stale, false);
  assert.equal(page.items[0].reasons[0].kind, 'collection'); assert.equal(page.items[0].reasons[0].evidence, 1);
  const calls = f.state.calls.length;
  assert.equal((await f.call('/1/query', {})).data.cached, true); assert.equal(f.state.calls.length, calls);
  await f.reopen(); const cached = (await f.call('/1/cache')).data.result;
  assert.equal(cached.items[0].id, 1); assert.equal(cached.nextCursor, null); assert.equal(cached.cached, true); assert.equal(f.state.calls.length, calls);
  assert.equal(collectionImageSource(image(4, { url: '../private' })), null);
});

test('metadata projection preserves prompts without excluding collection images lacking metadata', async t => {
  const source = [image(1, { meta: { prompt: 'A misty mountain lake', seed: 7 } }), image(2, { meta: null })];
  const f = await fixture(t, url => {
    const input = f.requestInput(url);
    // Mirror Civitai's internal distinction: `meta` is a presence filter,
    // while `metaSelect` enriches whatever images the collection contains.
    const filtered = source.filter(item => !(input.withMeta || input.include?.includes('meta')) || item.meta);
    return response(filtered.map(item => ({ ...item, meta: input.include?.includes('metaSelect') ? item.meta : null })));
  });
  await f.register(1);
  const page = (await f.call('/1/query', {})).data;
  assert.deepEqual(page.items.map(item => item.id), [1, 2]);
  assert.equal(page.items[0].prompt, 'A misty mountain lake');
  assert.equal(page.items[1].prompt, '');
  await f.reopen();
  const cached = (await f.call('/1/cache')).data.result;
  assert.equal(cached.items.length, 2); assert.equal(cached.items[0].prompt, 'A misty mountain lake');
});

test('continuation cannot cross a collection or maturity level and remains retryable on provider failure', async t => {
  const f = await fixture(t, url => { const input = f.requestInput(url); return input.cursor ? response([image(1), image(2)]) : response([image(1)], 'next-page'); });
  await f.register(1); await f.register(2);
  const first = (await f.call('/1/query', { limit: 1 })).data;
  await assert.rejects(f.call('/2/query', { limit: 1, cursor: first.nextCursor }), { statusCode: 409 });
  await assert.rejects(f.call('/1/query', { limit: 1, mature: true, cursor: first.nextCursor }), { statusCode: 409 });
  f.state.fail = Object.assign(new Error('private provider details'), { statusCode: 503 });
  await assert.rejects(f.call('/1/query', { limit: 1, cursor: first.nextCursor }), error => error.statusCode === 503 && !error.message.includes('private provider'));
  f.state.fail = null;
  const next = (await f.call('/1/query', { limit: 1, cursor: first.nextCursor })).data;
  assert.deepEqual(next.items.map(item => item.id), [2]); assert.equal(next.nextCursor, null);
  await assert.rejects(f.call('/1/query', { limit: 1, cursor: first.nextCursor }), { statusCode: 409 });
});

test('cached fallback is limited to the same collection, maturity and page size, with actionable auth status', async t => {
  const f = await fixture(t, url => response([image(f.requestInput(url).browsingLevel === 31 ? 31 : 1)]));
  await f.register(1); await f.register(2);
  await f.call('/1/query', {}); await f.call('/1/query', { mature: true });
  assert.equal((await f.call('/1/cache')).data.result.items[0].id, 1);
  assert.equal((await f.call('/1/cache', undefined, 'GET', new URLSearchParams({ mature: 'true' }))).data.result.items[0].id, 31);
  f.state.fail = Object.assign(new Error('secret=must-not-leak'), { statusCode: 403 });
  const stale = (await f.call('/1/query', { mature: true, refresh: true })).data;
  assert.equal(stale.stale, true); assert.equal(stale.errorStatus, 403); assert.equal(stale.items[0].id, 31); assert.match(stale.error, /API key/); assert.ok(!stale.error.includes('secret'));
  await assert.rejects(f.call('/2/query', {}), { statusCode: 403 });
  await assert.rejects(f.call('/1/query', { limit: 10, refresh: true }), { statusCode: 403 });
  f.state.fail = Object.assign(new Error('no longer public'), { statusCode: 404 });
  await assert.rejects(f.call('/1/query', { refresh: true }), { statusCode: 404 });
});

test('provider cursor loops and serialized tRPC auth errors are not shown as an empty collection', async t => {
  let mode = 'loop';
  const f = await fixture(t, () => mode === 'loop' ? response([image(1)], 'repeat') : { error: stringifyDevalue({ message: 'Private details', data: { httpStatus: 401 } }) });
  await f.register(1);
  const first = (await f.call('/1/query', {})).data;
  await assert.rejects(f.call('/1/query', { cursor: first.nextCursor }), /repeated/);
  mode = 'auth';
  const fallback = (await f.call('/1/query', { refresh: true })).data;
  assert.equal(fallback.errorStatus, 401); assert.equal(fallback.stale, true); assert.match(fallback.error, /Settings/); assert.ok(!fallback.error.includes('Private details'));
});

test('unregister during loading prevents late results from restoring the cache or registration', async t => {
  let release;
  const f = await fixture(t, () => new Promise(resolve => { release = resolve; }));
  await f.register(1);
  const pending = f.call('/1/query', {});
  await new Promise(resolve => setImmediate(resolve));
  await f.call('/1', {}, 'DELETE'); release(response([image(1)]));
  await assert.rejects(pending, { statusCode: 409 });
  await f.reopen(); assert.deepEqual((await f.call()).data.items, []);
  await f.register(1); assert.equal((await f.call('/1/cache')).data.result, null);
});

test('persisted image page caches are bounded while every registered collection stays available', async t => {
  const f = await fixture(t, url => response([image(f.requestInput(url).collectionId)]));
  for (let id = 1; id <= 17; id++) { await f.register(id); await f.call(`/${id}/query`, {}); }
  assert.equal((await f.call()).data.items.length, 17); assert.equal((await f.call('/1/cache')).data.result, null);
  assert.equal((await f.call('/17/cache')).data.result.items[0].id, 17);
  await f.reopen(); assert.equal((await f.call('/17/cache')).data.result.items[0].id, 17);
});
