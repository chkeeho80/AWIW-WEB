import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCivitaiCurate } from '../backend/civitai-curate.mjs';

const image = (id, rating) => ({ id, type: 'image', url: `https://image.civitai.com/${id}/image.jpg`, createdAt: '2026-09-24T00:00:00Z', ...(rating === undefined ? {} : { nsfwLevel: rating }), meta: { prompt: 'Public metadata', seed: 0 } });
const rows = [image(1, 1), image(2, 2), image(3, 4), image(4, 8), image(5, 16), image(6, 32), image(7)];
const collection = (id, extra = {}) => ({ id, type: 'Image', read: 'Public', name: 'Collection ' + id, user: { username: 'artist' }, coverImageUrl: `https://image.civitai.com/cover-${id}/image.jpg`, ...extra });
const trpc = items => ({ result: { data: { json: { items, nextCursor: 'more' } } } });
const tick = () => new Promise(resolve => setTimeout(resolve, 2));
async function until(fn) { for (let i = 0; i < 500; i++) { const value = await fn(); if (value) return value; await tick(); } throw new Error('Timed out'); }
async function fixture(t, options = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-curate-ratings-'));
  const state = { prefs: { configured: true, levels: ['PG'], mask: 1, revision: 1 }, calls: [], fail: false, handler: null };
  const client = { async request(path, requestOptions) {
    const url = new URL(path, 'https://civitai.com'); state.calls.push(url);
    if (state.fail) throw Object.assign(new Error('offline'), { statusCode: 503 });
    if (state.handler) return state.handler(url, requestOptions);
    if (/\/collections\/\d+$/.test(url.pathname)) return collection(Number(url.pathname.split('/').at(-1)));
    if (url.pathname === '/api/v1/collections') return { items: [collection(1, { coverImage: { nsfwLevel: 1 } }), collection(2, { coverImage: { nsfwLevel: 16 } }), collection(3, { nsfwLevel: 1 })], metadata: { nextCursor: 4 } };
    if (url.pathname === '/api/trpc/image.getInfinite') return trpc(rows);
    return { items: rows, metadata: { nextCursor: 'more' } };
  } };
  const settings = { dataDir, client, mediaURL: url => '/preview?url=' + encodeURIComponent(url), getContentRatings: () => state.prefs, ...options };
  let service = await createCivitaiCurate(settings);
  const call = async (path, body, method = body === undefined ? 'GET' : 'POST') => (await service.handle({ method, path: '/api/civitai/curate/' + path, body })).data;
  t.after(async () => { await service.close(); await rm(dataDir, { recursive: true, force: true }); });
  return { state, call, async reopen() { await service.close(); service = await createCivitaiCurate(settings); }, async invalidate() { await service.invalidateContentRatings(); } };
}

test('first-run content choice gates queries, caches and remote resources without silently adopting saved mature flags', async t => {
  const f = await fixture(t); f.state.prefs = { configured: false, levels: [], mask: 0, revision: 0 };
  const feed = await f.call('feeds', { name: 'Legacy mature feed', mature: true, rules: {} });
  const registered = await f.call('collections/register', { identity: 9 }); assert.equal(registered.previewUrl, null);
  const before = f.state.calls.length;
  for (const [path, body] of [['query', { feedId: feed.id }], ['query', { rules: {}, background: true }], [`feeds/${feed.id}/cache`, undefined], ['collections/9/query', { mature: true }], ['collections/9/cache', undefined], ['resources', { imageId: 1, references: [], remote: true }]]) await assert.rejects(f.call(path, body), { statusCode: 428 });
  assert.equal(f.state.calls.length, before); assert.equal((await f.call('feeds')).items[0].mature, true); assert.equal((await f.call('collections')).items[0].previewUrl, null);
});

test('shared exact masks override old per-feed flags and filter feed and collection responses defensively', async t => {
  const f = await fixture(t); f.state.prefs = { configured: true, levels: ['PG13'], mask: 2, revision: 2 };
  const feed = await f.call('feeds', { name: 'Mature flag preserved', mature: true, rules: {} });
  const page = await f.call('query', { feedId: feed.id, limit: 1 }); assert.deepEqual(page.items.map(item => item.id), [2]);
  const request = f.state.calls.at(-1); assert.equal(request.searchParams.get('browsingLevel'), '2'); assert.equal(request.searchParams.has('nsfw'), false);
  await f.call('collections/register', { identity: 9 }); const items = await f.call('collections/9/query', { mature: true, limit: 1 }); assert.deepEqual(items.items.map(item => item.id), [2]);
  assert.equal(JSON.parse(f.state.calls.at(-1).searchParams.get('input')).json.browsingLevel, 2);
  f.state.prefs = { configured: true, levels: ['PG', 'PG13', 'R', 'X', 'XXX'], mask: 31, revision: 3 };
  const broad = await f.call('query', { rules: {}, limit: 6 }); assert.deepEqual(broad.items.map(item => item.id), [1, 2, 3, 4, 5, 7]);
  assert.equal(broad.items.find(item => item.id === 7).contentRating.known, false); assert.equal((await f.call('feeds')).items[0].mature, true);
});

test('policy revisions isolate persisted caches and old cursors, including an unchanged mask with a new revision', async t => {
  const f = await fixture(t), feed = await f.call('feeds', { name: 'Cached', mature: true, rules: {} });
  const page = await f.call('query', { feedId: feed.id, limit: 1 });
  await f.call('collections/register', { identity: 9 }); const collectionPage = await f.call('collections/9/query', { limit: 1 });
  await f.reopen(); assert.equal((await f.call(`feeds/${feed.id}/cache`)).result.items[0].id, 1); assert.equal((await f.call('collections/9/cache')).result.items[0].id, 1);
  f.state.prefs = { ...f.state.prefs, revision: 2 };
  assert.equal((await f.call(`feeds/${feed.id}/cache`)).result, null); assert.equal((await f.call('collections/9/cache')).result, null);
  await assert.rejects(f.call('query', { feedId: feed.id, limit: 1, cursor: page.nextCursor }), { statusCode: 409 });
  await assert.rejects(f.call('collections/9/query', { limit: 1, cursor: collectionPage.nextCursor }), { statusCode: 409 });
  f.state.fail = true; await assert.rejects(f.call('query', { feedId: feed.id, limit: 1 }), { statusCode: 503 });
  await assert.rejects(f.call('collections/9/query', { limit: 1 }), { statusCode: 503 });
});

test('collection covers use exact cover evidence, not collection aggregate ratings, including offline registrations', async t => {
  const f = await fixture(t);
  const search = await f.call('collections/search', { query: '', sort: 'Newest', mature: true });
  assert.ok(search.items[0].previewUrl); assert.equal(search.items[1].previewUrl, null); assert.equal(search.items[2].previewUrl, null); assert.equal(search.items[2].previewStatus, 'unrated');
  const saved = await f.call('collections/register', { identity: 9 }); assert.equal(saved.previewUrl, null); assert.equal(saved.coverRating.known, false);
  await f.reopen(); f.state.fail = true; assert.equal((await f.call('collections')).items[0].previewUrl, null);
  f.state.prefs = { configured: true, levels: ['PG', 'PG13', 'R', 'X', 'XXX'], mask: 31, revision: 2 };
  assert.ok((await f.call('collections')).items[0].previewUrl);
});

test('late collection and background feed results cannot cross a rating preference change', async t => {
  const f = await fixture(t); await f.call('collections/register', { identity: 9 });
  let release;
  f.state.handler = () => new Promise(resolve => { release = resolve; });
  const pending = f.call('collections/9/query', {}), rejected = assert.rejects(pending, { statusCode: 409 });
  await until(() => release); f.state.prefs = { configured: true, levels: ['XXX'], mask: 16, revision: 2 }; release(trpc(rows)); await rejected;
  assert.equal((await f.call('collections/9/cache')).result, null);
  release = null;
  const job = await f.call('query', { rules: {}, background: true }); await until(() => release);
  f.state.prefs = { configured: true, levels: ['PG'], mask: 1, revision: 3 };
  await assert.rejects(f.call('queries/' + job.jobId), { statusCode: 409 }); release({ items: rows, metadata: {} });
  await f.invalidate(); await assert.rejects(f.call('queries/' + job.jobId), { statusCode: 404 });
});

test('remote resource previews follow shared ratings while local asset candidates remain intact', async t => {
  const f = await fixture(t, { resolveResources: async refs => refs.map(reference => ({ reference, status: 'matched', candidates: [{ id: 'local-file', confidence: 'resource', previewUrl: '/local-original' }], remote: { versionId: reference.versionId, name: 'Remote model', previewUrl: '/remote-hidden', contentRating: { known: true, blocked: false, mask: 16, level: 'XXX' } } })) });
  const result = await f.call('resources', { references: [{ versionId: 11 }], remote: false });
  assert.equal(result.items[0].remote.previewUrl, null); assert.equal(result.items[0].remote.previewStatus, 'filtered'); assert.equal(result.items[0].candidates[0].previewUrl, '/local-original');
  f.state.prefs = { configured: true, levels: ['XXX'], mask: 16, revision: 2 };
  assert.equal((await f.call('resources', { references: [{ versionId: 11 }], remote: false })).items[0].remote.previewUrl, '/remote-hidden');
});

test('canonical remote versions cannot retain a disallowed shortcut preview outside their filtered images', async t => {
  const f = await fixture(t, { resolveResources: async refs => refs.map(reference => ({ reference, candidates: [], remote: { versionId: reference.versionId, previewUrl: '/hidden-cover', images: [{ nsfwLevel: 16, previewUrl: '/hidden-cover' }, { nsfwLevel: 1, previewUrl: '/allowed-cover' }] } })) });
  const result = await f.call('resources', { references: [{ versionId: 11 }] });
  assert.equal(result.items[0].remote.previewUrl, '/allowed-cover'); assert.deepEqual(result.items[0].remote.images.map(item => item.previewUrl), ['/allowed-cover']);
});

test('model selector search uses shared mature discovery settings and gates an unconfigured choice', async t => {
  const searches = [];
  const f = await fixture(t, { client: { search: async params => { searches.push(params); return { items: [] }; } } });
  await f.call('resource', { identity: 'landscape style' }); assert.equal(searches.at(-1).nsfw, false);
  f.state.prefs = { configured: true, levels: ['R'], mask: 4, revision: 2 };
  await f.call('resource', { identity: 'landscape style' }); assert.equal(searches.at(-1).nsfw, true);
  f.state.prefs = { configured: true, levels: ['PG13'], mask: 2, revision: 3 };
  await f.call('resource', { identity: 'landscape style' }); assert.equal(searches.at(-1).nsfw, true);
  f.state.prefs = { configured: false, mask: 0, revision: 4 };
  await assert.rejects(f.call('resource', { identity: 'landscape style' }), { statusCode: 428 }); assert.equal(searches.length, 3);
});
