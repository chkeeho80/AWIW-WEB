import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCivitaiService } from '../backend/civitai.mjs';
import { normalizeVersion } from '../backend/civitai-client.mjs';
import { CONTENT_RATING_LEVELS, normalizeContentRatingLevels, normalizeMediaRating, mediaAllowed, filterVersionForBrowsing } from '../backend/civitai-content-ratings.mjs';

const prefs = levels => ({ configured: true, ...normalizeContentRatingLevels(levels), revision: 1 });
const sample = (id, rating = {}) => ({ id, url: `https://image.civitai.com/ratings/${id}.jpg`, ...rating });
const rawVersion = { id: 11, modelId: 10, name: 'v1', files: [{ id: 20, name: 'model.safetensors', hashes: {} }], images: [sample(1, { browsingLevel: 16 }), sample(2, { browsingLevel: 1 }), sample(3), sample(4, { browsingLevel: 32 }), sample(5, { nsfwLevel: 'X' }), sample(6, { nsfwLevel: 'None' }), sample(7, { browsingLevel: 8, nsfwLevel: 'X' })] };
const rawModel = { id: 10, name: 'A catalog model', type: 'LORA', nsfw: true, nsfwLevel: 16, creator: { username: 'artist' }, modelVersions: [rawVersion] };

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-ratings-')), calls = [];
  const remote = { models: [rawModel], wait: null, error: 0 };
  const library = { listSources: () => [], listModels: () => ({ items: [], total: 0 }), getModel: () => null };
  const options = { dataDir, library, fetchImpl: async (path, options) => {
    const url = new URL(path); calls.push({ url, options });
    if (remote.wait) await remote.wait;
    if (remote.error) return new Response('{}', { status: remote.error });
    if (url.pathname === '/api/v1/models') return Response.json({ items: remote.models, metadata: {} });
    if (url.pathname === '/api/v1/models/10') return Response.json(rawModel);
    if (url.pathname === '/api/v1/model-versions/11') return Response.json(rawVersion);
    if (url.pathname === '/api/v1/images') return Response.json({ items: rawVersion.images, metadata: {} });
    return new Response('{}', { status: 404 });
  } };
  let service = await createCivitaiService(options);
  t.after(async () => { await service.close(); await rm(dataDir, { recursive: true, force: true }); });
  return { calls, remote, get service() { return service; }, async reopen() { await service.close(); service = await createCivitaiService(options); },
    async call(path, body, params) { return (await service.handle({ method: body === undefined ? 'GET' : 'POST', path: '/api/civitai/' + path, body, query: new URLSearchParams(params) })).data; },
    select(levels) { return service.handle({ method: 'POST', path: '/api/civitai/content-ratings', body: { levels } }).then(result => result.data); },
  };
}

test('content preferences require an explicit nonempty allowlisted selection', () => {
  assert.deepEqual(normalizeContentRatingLevels(['XXX', 'PG', 'R']), { levels: ['PG', 'R', 'XXX'], mask: 21 });
  for (const value of [undefined, [], 'PG', ['pg'], ['Blocked'], ['PG', null], ['PG', '__proto__']]) assert.throws(() => normalizeContentRatingLevels(value), error => error.statusCode === 400);
  assert.deepEqual(normalizeContentRatingLevels(['PG', 'PG']), { levels: ['PG'], mask: 1 });
});

test('precise bits take precedence, legacy X remains ambiguous, and unknown never becomes PG', () => {
  assert.deepEqual(normalizeMediaRating({ browsingLevel: 16, nsfwLevel: 'X' }), { mask: 16, known: true, blocked: false, level: 'XXX' });
  assert.equal(normalizeMediaRating({ nsfwLevel: 'None' }).mask, 1); assert.equal(normalizeMediaRating({ nsfwLevel: 'Soft' }).mask, 2); assert.equal(normalizeMediaRating({ nsfwLevel: 'Mature' }).mask, 4);
  assert.deepEqual(normalizeMediaRating({ nsfwLevel: 'X' }), { mask: 24, known: true, blocked: false, level: null });
  for (const raw of [{}, { nsfwLevel: 0 }, { nsfw: false }, { nsfw: true }, { nsfwLevel: 'unrecognized' }, { browsingLevel: 64 }]) assert.equal(normalizeMediaRating(raw).known, false);
  assert.equal(normalizeMediaRating({ contentRating: { mask: 4, known: true, blocked: false } }).mask, 4);
  assert.equal(normalizeMediaRating({ browsingLevel: 1, nsfwLevel: 32, contentRating: { mask: 1, known: true } }).blocked, true);
});

test('selected ratings are a set, ambiguous levels require both choices, and Blocked never appears', () => {
  assert.equal(mediaAllowed({ browsingLevel: 1 }, 6), false); assert.equal(mediaAllowed({ browsingLevel: 2 }, 6), true); assert.equal(mediaAllowed({ browsingLevel: 4 }, 6), true);
  assert.equal(mediaAllowed({ nsfwLevel: 'X' }, 8), false); assert.equal(mediaAllowed({ nsfwLevel: 'X' }, 16), false); assert.equal(mediaAllowed({ nsfwLevel: 'X' }, 24), true);
  assert.equal(mediaAllowed({ browsingLevel: 8, nsfwLevel: 'X' }, 8), true);
  assert.equal(mediaAllowed({}, 1), false); assert.equal(mediaAllowed({}, 31), true); assert.equal(mediaAllowed({ browsingLevel: 32 }, 31), false);
  assert.equal(mediaAllowed({ browsingLevel: 33 }, 31), false); assert.equal(mediaAllowed({ browsingLevel: 97 }, 31), false); assert.equal(mediaAllowed({ contentRating: { mask: 32, known: false } }, 31), false); assert.equal(mediaAllowed({ browsingLevel: 1 }, 0), false);
});

test('version projection retains the model and canonical examples while explaining excluded covers', () => {
  const version = normalizeVersion(rawVersion, rawModel), before = structuredClone(version);
  assert.equal(version.images[4].nsfwLevel, 'X'); assert.equal(version.images[0].browsingLevel, 16); assert.equal(version.nsfw, true);
  const pg = filterVersionForBrowsing(version, prefs(['PG']));
  assert.deepEqual(pg.images.map(image => image.id), [2, 6]); assert.equal(pg.previewStatus, 'available'); assert.equal(pg.previewHiddenCount, 5);
  assert.deepEqual(version, before);
  assert.equal(filterVersionForBrowsing({ ...version, images: [sample(9)] }, prefs(['PG'])).previewStatus, 'unrated');
  assert.equal(filterVersionForBrowsing({ ...version, images: [sample(9, { browsingLevel: 16 })] }, prefs(['PG'])).previewStatus, 'filtered');
  assert.equal(filterVersionForBrowsing({ ...version, images: [] }, prefs(['PG'])).previewStatus, 'unavailable');
});

test('first-run Search and Civitai-scoped detail wait for explicit preferences without any remote calls', async t => {
  const f = await fixture(t);
  assert.deepEqual(f.service.contentRatings(), { configured: false, levels: [], mask: 0, revision: 0 });
  assert.deepEqual(await f.call('content-ratings'), f.service.contentRatings());
  await assert.rejects(f.call('search', undefined, { q: 'model' }), error => error.statusCode === 428);
  await assert.rejects(f.call('resolve', { identity: 'version:11', scope: 'civitai' }), error => error.statusCode === 428);
  await assert.rejects(f.call('versions/11', undefined, { scope: 'civitai', cached: '1' }), error => error.statusCode === 428);
  assert.equal(f.calls.length, 0);
  const local = await f.call('versions/11'); assert.equal(local.images.length, rawVersion.images.length, 'Local Assets keep their existing independent behavior.');
});

test('preferences persist with a revision and invalid writes cannot replace the last choice', async t => {
  const f = await fixture(t);
  const initial = await f.select(['PG13', 'PG']); assert.deepEqual(initial, { configured: true, levels: ['PG', 'PG13'], mask: 3, revision: 1 });
  initial.levels.push('XXX'); assert.equal(f.service.contentRatings().mask, 3); assert.deepEqual(f.service.contentRatings().levels, ['PG', 'PG13']);
  assert.equal((await f.select(['PG', 'PG13'])).revision, 1);
  await assert.rejects(f.select([]), error => error.statusCode === 400); assert.equal(f.service.contentRatings().revision, 1);
  await f.select(['X', 'XXX']); await f.reopen(); assert.deepEqual(await f.call('content-ratings'), { configured: true, levels: ['X', 'XXX'], mask: 24, revision: 2 });
});

test('Search sends the configured model catalog scope and filters image covers without dropping model rows', async t => {
  const f = await fixture(t); await f.select(['PG']);
  f.remote.models.push({ ...rawModel, id: 12, name: 'No eligible preview', modelVersions: [{ ...rawVersion, id: 13, modelId: 12, images: [sample(99, { browsingLevel: 16 })] }] });
  const safe = await f.call('search', undefined, { q: 'model', nsfw: 'true' });
  assert.equal(f.calls.at(-1).url.searchParams.get('nsfw'), 'false', 'Request-specific flags cannot override the common preference.');
  assert.equal(safe.items.length, 2); assert.equal(safe.items[0].nsfw, true); assert.equal(safe.items[0].nsfwLevel, 16);
  assert.deepEqual(safe.items[0].versions[0].images.map(image => image.id), [2, 6]); assert.equal(safe.items[1].previewStatus, 'filtered'); assert.equal(safe.items[1].versions[0].images.length, 0);
  await f.select(['XXX']); const adult = await f.call('search', undefined, { q: 'model', nsfw: 'false' });
  assert.equal(f.calls.at(-1).url.searchParams.get('nsfw'), 'true'); assert.deepEqual(adult.items[0].versions[0].images.map(image => image.id), [1]);
  await f.select(['PG13']); await f.call('search', undefined, { q: 'model' }); assert.equal(f.calls.at(-1).url.searchParams.get('nsfw'), 'true', 'The provider false scope contains only PG, so PG13 needs the expanded catalog.');
});

test('identity Search, scoped resolve, live detail and cached detail share the same image projection', async t => {
  const f = await fixture(t); await f.select(['PG']);
  assert.deepEqual((await f.call('search', undefined, { q: 'version:11' })).versions[0].images.map(image => image.id), [2, 6]);
  assert.deepEqual((await f.call('resolve', { identity: 'version:11', scope: 'civitai' })).versions[0].images.map(image => image.id), [2, 6]);
  assert.deepEqual((await f.call('versions/11', undefined, { scope: 'civitai' })).images.map(image => image.id), [2, 6]);
  const requests = f.calls.length; f.remote.error = 503;
  await f.select(['XXX']); const cached = await f.call('versions/11', undefined, { scope: 'civitai', cached: '1' });
  assert.deepEqual(cached.images.map(image => image.id), [1]); assert.equal(cached.contentRatingsRevision, 2); assert.equal(f.calls.length, requests);
  const local = await f.call('versions/11', undefined, { cached: '1' }); assert.equal(local.images.length, rawVersion.images.length);
  assert.equal(f.service.getCachedVersion(11).images.length, rawVersion.images.length, 'Filtering must not overwrite the canonical version cache.');
  await f.reopen(); assert.deepEqual((await f.call('versions/11', undefined, { scope: 'civitai', cached: '1' })).images.map(image => image.id), [1]);
});

test('all choices allow unknown previews but always exclude explicitly blocked media', async t => {
  const f = await fixture(t); await f.select(CONTENT_RATING_LEVELS);
  const result = await f.call('search', undefined, { q: 'model' });
  assert.deepEqual(result.items[0].versions[0].images.map(image => image.id), [1, 2, 3, 5, 6, 7]);
  assert.equal(result.items[0].versions[0].images.find(image => image.id === 3).contentRating.known, false);
});

test('a rating change during a request rejects the old response while retaining canonical metadata', async t => {
  const f = await fixture(t); await f.select(['XXX']);
  let release; f.remote.wait = new Promise(resolve => { release = resolve; });
  const request = f.call('search', undefined, { q: 'model' }), rejected = assert.rejects(request, error => error.statusCode === 409);
  await new Promise(resolve => setImmediate(resolve)); await f.select(['PG']); release(); await rejected;
  assert.equal(f.service.getCachedVersion(11).images.length, rawVersion.images.length);
  assert.deepEqual((await f.call('versions/11', undefined, { scope: 'civitai', cached: '1' })).images.map(image => image.id), [2, 6]);
});

test('Civitai-scoped image endpoint and resource summaries preserve rating evidence', async t => {
  const f = await fixture(t); await f.select(['PG']);
  const images = await f.call('images', undefined, { scope: 'civitai', nsfw: 'true', browsingLevel: '31' });
  assert.equal(f.calls.at(-1).url.searchParams.get('browsingLevel'), '1'); assert.equal(f.calls.at(-1).url.searchParams.has('nsfw'), false);
  assert.deepEqual(images.items.map(image => image.id), [2, 6]);
  f.service.storeVersion(normalizeVersion(rawVersion, rawModel));
  const [summary] = await f.service.resolveResources([{ versionId: 11 }]);
  assert.equal(summary.remote.contentRating.mask, 16, 'Resource summaries retain the cover evidence through their compact cache.');
});
