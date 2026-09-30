import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCivitaiCurate, normalizeCurateRules, compileCurateStreams, matchesCuratePrompt, curateImageReferences, curateImageMetadata, curateImageMetadataStatus } from '../backend/civitai-curate.mjs';
const image = (id, date, prompt = 'soft light, quiet coast') => ({ id, createdAt: `2026-09-${String(date).padStart(2, '0')}T12:00:00Z`, url: `https://image.civitai.com/${id}/preview.jpg`, username: 'creator', width: 512, height: 768, type: 'image', meta: { prompt, negativePrompt: 'blur', seed: 42, resources: [{ modelId: 10, modelVersionId: 11, name: 'Actual model' }] } });
async function fixture(t, handler, legacyFeeds, extra = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-curate-')), state = { calls: [], fail: false };
  const client = { async request(path) { state.calls.push(path); if (state.fail) throw new Error('fixture provider unavailable'); if (path === '/api/v1/enums') return { BaseModel: ['Pony', 'Illustrious', 'Flux.1 D'] }; return handler(new URL(path, 'https://civitai.com'), state); }, async search() { return { items: [{ id: 10, name: 'Actual model', creator: 'artist', type: 'LORA', versions: [{ id: 11, name: 'v1', baseModel: 'Pony' }] }] }; }, async resolve() { return { versions: [{ modelId: 10, id: 11, modelName: 'Actual model', name: 'v1', baseModel: 'Pony' }] }; } };
  const options = { dataDir, client, mediaURL: url => '/api/media/' + url.match(/\/([0-9]+)\//)?.[1], legacyFeeds, ...extra };
  let service = await createCivitaiCurate(options);
  const call = (path, body, method = body ? 'POST' : 'GET') => service.handle({ method, path: '/api/civitai/curate/' + path, body });
  t.after(async () => { await service.close(); await rm(dataDir, { recursive: true, force: true }); });
  return { state, call, async reopen() { await service.close(); service = await createCivitaiCurate(options); } };
}
test('Curate rules preserve OR-in-group / AND-between-groups and prompt term semantics', () => {
  const rules = normalizeCurateRules({ creators: ['@alice', 'bob', 'ALICE'], resources: ['model:10', 'version:11'], baseModels: ['Pony', 'Illustrious'], includeTerms: 'SOFT light, coast, SOFT light', excludeTerms: ['night'], sort: 'Most Reactions', period: 'Week' });
  assert.equal(rules.creators.length, 2); assert.equal(compileCurateStreams(rules).length, 8); assert.equal(rules.includeTerms.length, 2);
  assert.equal(matchesCuratePrompt(rules, 'ＳＯＦＴ   light by a coast'), true); assert.equal(matchesCuratePrompt(rules, 'soft light without the other term'), false); assert.equal(matchesCuratePrompt(rules, 'soft light, coast, night'), false); assert.equal(matchesCuratePrompt(rules, 'soft light, coast', true), false);
  assert.equal(matchesCuratePrompt(normalizeCurateRules({ includeTerms: ['STRASSE'] }), 'Straße'), true);
  const wide = normalizeCurateRules({ creators: Array.from({ length: 40 }, (_, i) => 'creator' + i), resources: ['model:1', 'model:2', 'model:3'], baseModels: ['a', 'b', 'c'] });
  assert.equal(wide.creators.length, 40); assert.equal(compileCurateStreams(wide).length, 360);
  assert.throws(() => normalizeCurateRules({ resources: Array.from({ length: 9 }, (_, i) => 'model:' + (i + 1)) }), /8 model/);
  assert.throws(() => normalizeCurateRules({ baseModels: Array.from({ length: 9 }, (_, i) => 'base' + i) }), /8 base/);
  assert.throws(() => normalizeCurateRules({ creators: ['name with spaces'] }), /without spaces/);
  assert.throws(() => normalizeCurateRules({ resources: ['a model name without a stable selector'] }), /exact model or version/);
});
test('chronological merge deduplicates creators and continues with feed-bound opaque cursors', async t => {
  const f = await fixture(t, url => {
    const creator = url.searchParams.get('username'), cursor = url.searchParams.get('cursor');
    if (creator === 'alice') return cursor ? { items: [image(4, 5)], metadata: {} } : { items: [image(1, 20), image(2, 10)], metadata: { nextCursor: 'alice-next' } };
    return { items: [image(1, 20), image(3, 15)], metadata: {} };
  });
  const feed = (await f.call('feeds', { name: 'Dates', rules: { creators: ['alice', 'bob'], resources: ['model:10'], baseModels: ['Pony'], sort: 'Newest' } })).data;
  const first = (await f.call('query', { feedId: feed.id, limit: 2 })).data; assert.deepEqual(first.items.map(item => item.id), [1, 3]); assert.equal(first.ordering, 'chronological'); assert.match(first.nextCursor, /^curate_/); assert.equal(first.items[0].reasons.filter(reason => reason.kind === 'creator').length, 2);
  assert.ok(f.state.calls.every(path => !path.includes('/images?') || path.includes('modelId=10') && path.includes('baseModels=Pony') && path.includes('withMeta=true')));
  const next = (await f.call('query', { feedId: feed.id, limit: 2, cursor: first.nextCursor })).data; assert.deepEqual(next.items.map(item => item.id), [2, 4]);
  await assert.rejects(f.call('query', { feedId: feed.id, cursor: first.nextCursor }), /page session changed/);
});
test('ranked source feeds are balanced instead of claiming a global popularity order', async t => {
  const f = await fixture(t, url => ({ items: url.searchParams.get('username') === 'alice' ? [image(1, 20), image(2, 19), image(3, 18)] : [image(4, 17), image(5, 16), image(6, 15)], metadata: {} }));
  const result = (await f.call('query', { rules: { creators: ['alice', 'bob'], sort: 'Most Reactions' }, limit: 4 })).data;
  assert.deepEqual(result.items.map(item => item.id), [1, 4, 2, 5]); assert.equal(result.ordering, 'balanced'); assert.equal(result.streamCount, 2);
});
test('prompt filtering is bounded, can yield an empty page with continuation, and rejects repeated provider cursors', async t => {
  let count = 0;
  const f = await fixture(t, () => ({ items: [image(++count, 10, 'no matching term')], metadata: { nextCursor: 'page-' + count } }));
  const result = (await f.call('query', { rules: { includeTerms: ['required value'], sort: 'Newest' }, limit: 3 })).data;
  assert.equal(result.items.length, 0); assert.equal(result.scannedCount, 4); assert.equal(result.requestCount, 4); assert.ok(result.nextCursor); assert.equal(result.filteredLocally, true);
  count = 0;
  await assert.rejects(f.call('query', { rules: { includeTerms: ['required value'], sort: 'Newest' }, limit: 3, cursor: result.nextCursor }), /repeated/);
});
test('saved feed/cache/catalog survive restart and stale results are explicit on failure', async t => {
  const f = await fixture(t, () => ({ items: [image(1, 20)], metadata: {} }));
  const feed = (await f.call('feeds', { name: 'Persistent', rules: { includeTerms: ['coast'], excludeTerms: ['night'] } })).data;
  const initial = (await f.call('query', { feedId: feed.id })).data; assert.equal(initial.stale, false); await f.call('catalog'); await f.reopen();
  assert.equal((await f.call('feeds')).data.items[0].name, 'Persistent'); f.state.fail = true;
  const cached = (await f.call('query', { feedId: feed.id })).data; assert.equal(cached.stale, true); assert.match(cached.error, /unavailable/); assert.equal(cached.items[0].id, 1); assert.equal(cached.nextCursor, null);
  const catalog = (await f.call('catalog')).data; assert.equal(catalog.stale, true); assert.deepEqual(catalog.baseModels, ['Pony', 'Illustrious', 'Flux.1 D']);
});
test('edited feeds invalidate cursors and optimistic save conflicts preserve the newer rules', async t => {
  const f = await fixture(t, () => ({ items: [image(1, 20)], metadata: { nextCursor: 'more' } }));
  const feed = (await f.call('feeds', { name: 'Versioned', rules: { creators: ['alice'] } })).data;
  const result = (await f.call('query', { feedId: feed.id, limit: 1 })).data;
  const updated = (await f.call('feeds', { ...feed, rules: { creators: ['bob'] } })).data; assert.equal(updated.revision, 2);
  await assert.rejects(f.call('feeds', { ...feed, name: 'Old edit' }), /changed/);
  await assert.rejects(f.call('query', { feedId: feed.id, cursor: result.nextCursor }), /page session changed/);
  assert.equal((await f.call('feeds')).data.items[0].rules.creators[0].username, 'bob');
});
test('failed continuation leaves its original cursor retryable; resource resolution returns exact choices', async t => {
  const f = await fixture(t, url => url.searchParams.has('cursor') ? { items: [image(2, 10)], metadata: {} } : { items: [image(1, 20)], metadata: { nextCursor: 'more' } });
  const rules = { sort: 'Newest' }, first = (await f.call('query', { rules, limit: 1 })).data;
  f.state.fail = true; await assert.rejects(f.call('query', { rules, limit: 1, cursor: first.nextCursor }), /unavailable/); f.state.fail = false;
  assert.equal((await f.call('query', { rules, limit: 1, cursor: first.nextCursor })).data.items[0].id, 2);
  const choices = (await f.call('resource', { identity: 'Actual model' })).data.items; assert.equal(choices[0].modelId, 10); assert.equal(choices[0].versions[0].modelVersionId, 11);
  const exact = (await f.call('resource', { identity: 'version:11' })).data.items; assert.equal(exact[0].versions[0].modelVersionId, 11);
});

test('image references combine every provider metadata projection without empty-array masking', () => {
  const refs = curateImageReferences({ modelVersionIds: [11, 12, true, -1, 11], resources: [{ modelVersionId: 11, name: 'Model name', modelId: 10 }], meta: { resources: [], civitaiResources: [{ modelVersionId: 11, type: 'checkpoint' }, { modelVersionId: 13, type: 'lora' }] } });
  assert.deepEqual(refs.map(item => item.versionId), [11, 13, 12]);
  assert.equal(refs[0].name, 'Model name'); assert.equal(refs[0].type, 'checkpoint'); assert.equal(refs[0].modelId, 10);
});
test('creator search uses the public prefix lookup and preserves selected provider user IDs', async t => {
  const f = await fixture(t, url => { assert.equal(url.pathname, '/api/v1/users'); assert.equal(url.searchParams.get('query'), 'artist'); return { items: [{ id: 19, username: 'artist' }, { id: 20, username: 'artist_two' }] }; });
  assert.deepEqual((await f.call('creators', { query: '@artist' })).data.items, [{ userId: 19, username: 'artist' }, { userId: 20, username: 'artist_two' }]);
  await assert.rejects(f.call('creators', { query: 'bad name' }), /without spaces/);
});
test('the selected saved feed survives service restart and deleted feeds are not restored', async t => {
  const f = await fixture(t, () => ({ items: [], metadata: {} }));
  const feed = (await f.call('feeds', { name: 'My references', rules: {} })).data;
  await f.call('selection', { id: feed.id }); await f.reopen();
  assert.equal((await f.call('feeds')).data.selectedId, feed.id);
  await f.call('feeds/' + feed.id, {}, 'DELETE'); assert.equal((await f.call('feeds')).data.selectedId, null);
});
test('selected-image resolution uses bounded remote checks and refreshes local presence from cache', async t => {
  const remoteCalls = []; let owns = false;
  const resolver = async (references, { remote }) => references.map(reference => {
    if (remote) remoteCalls.push(reference.versionId);
    return { reference, candidates: owns ? [{ id: 'owned', confidence: 'resource', name: 'Local model' }] : [], remote: remote ? { versionId: reference.versionId, name: 'Resolved model', previewUrl: '/media/model' } : null, status: 'matched' };
  });
  const f = await fixture(t, () => { throw new Error('No image lookup required.'); }, undefined, { resolveResources: resolver });
  const references = Array.from({ length: 10 }, (_, i) => ({ versionId: i + 1 }));
  const first = (await f.call('resources', { imageId: 42, references, remote: true })).data;
  assert.equal(first.references.length, 10); assert.equal(first.items.filter(item => item.remote).length, 8); assert.equal(remoteCalls.length, 8);
  owns = true;
  const again = (await f.call('resources', { imageId: 42, references, remote: true })).data;
  assert.ok(again.items.every(item => item.candidates[0].id === 'owned')); assert.equal(remoteCalls.length, 8);
});
test('missing list resource identities are looked up only for the selected public image', async t => {
  const f = await fixture(t, url => {
    assert.equal(url.pathname, '/api/v1/images'); assert.equal(url.searchParams.get('imageId'), '42'); assert.equal(url.searchParams.get('withMeta'), 'true');
    return { items: [{ id: 42, modelVersionIds: [900], meta: { resources: [] } }] };
  });
  const result = (await f.call('resources', { imageId: 42, references: [], remote: true })).data;
  assert.equal(result.references[0].versionId, 900);
  await f.call('resources', { imageId: 42, references: [], remote: true });
  assert.equal(f.state.calls.length, 1);
});

test('nested public metadata preserves prompts and facts without exposing wrapper IDs as generation settings', async t => {
  const raw = { ...image(143157529, 20), meta: { id: 143157529, resources: [{ modelVersionId: 2 }], meta: { prompt: 'soft light', seed: 123, resources: [], civitaiResources: [{ modelVersionId: 3 }] } } };
  assert.equal(curateImageMetadata(raw).prompt, 'soft light'); assert.equal(curateImageMetadata(raw).seed, 123); assert.equal(curateImageMetadata(raw).id, undefined);
  assert.deepEqual(curateImageReferences(raw).map(ref => ref.versionId), [2, 3]);
  const f = await fixture(t, () => ({ items: [raw], metadata: {} }));
  const result = (await f.call('query', { rules: { includeTerms: ['soft light'] } })).data;
  assert.equal(result.items.length, 1); assert.equal(result.items[0].prompt, 'soft light'); assert.equal(result.items[0].meta.seed, 123); assert.equal(result.items[0].meta.id, undefined);
});

test('metadata presence distinguishes public generation values from missing projections and resource links', () => {
  for (const raw of [{}, { meta: undefined }, { resources: [{ versionId: 11 }], modelVersionIds: [11] }, { meta: [] }, { meta: 'unparsed' }, { meta: { id: 42, meta: undefined } }]) assert.equal(curateImageMetadataStatus(raw), 'unknown');
  for (const raw of [{ meta: null }, { meta: {} }, { meta: { id: 42, meta: null } }, { meta: { id: 42, meta: {} } }, { meta: { prompt: '  ', negativePrompt: '', seed: null } }, { meta: { resources: [{ versionId: 11 }], civitaiResources: [{ modelId: 10 }], modelVersionIds: [11] } }, { meta: { id: 42, resources: [{ modelId: 10 }], meta: {} } }]) assert.equal(curateImageMetadataStatus(raw), 'none');
  for (const meta of [{ prompt: 'only a prompt' }, { negativePrompt: 'blur' }, { seed: 0 }, { denoising: false }, { id: 42, meta: { seed: 0 } }, { workflow: { nodes: [{ type: 'KSampler' }] } }]) assert.equal(curateImageMetadataStatus({ meta }), 'present');
});

test('feed and collection lists share metadata status without per-image requests and retain it in cache', async t => {
  const raw = [image(1, 20), { ...image(2, 20), meta: null }, { ...image(3, 20), meta: { id: 3, meta: { seed: 0, denoising: false } } }, { ...image(4, 20), meta: { resources: [{ modelVersionId: 11 }] } }, image(5, 20)];
  delete raw[4].meta;
  const f = await fixture(t, url => {
    if (url.pathname === '/api/v1/collections/9') return { id: 9, name: 'Test images', type: 'Image', read: 'Public', user: { username: 'artist' } };
    if (url.pathname === '/api/trpc/image.getInfinite') return { result: { data: { json: { items: raw } } } };
    assert.equal(url.pathname, '/api/v1/images'); assert.equal(url.searchParams.get('withMeta'), 'true'); assert.equal(url.searchParams.has('imageId'), false);
    return { items: raw, metadata: {} };
  });
  const feed = (await f.call('feeds', { name: 'Metadata feed', rules: {} })).data;
  const page = (await f.call('query', { feedId: feed.id })).data;
  const expected = ['present', 'none', 'present', 'none', 'unknown'];
  assert.deepEqual(page.items.map(item => item.metadataStatus), expected); assert.equal(f.state.calls.length, 1);
  assert.equal(page.items[2].meta.seed, 0); assert.equal(page.items[2].meta.denoising, false); assert.equal(page.items[3].resources[0].versionId, 11);
  await f.call('collections/register', { identity: 9 });
  const collection = (await f.call('collections/9/query', {})).data;
  assert.deepEqual(collection.items.map(item => item.metadataStatus), expected); assert.equal(f.state.calls.length, 3);
  await f.reopen(); const calls = f.state.calls.length;
  assert.deepEqual((await f.call(`feeds/${feed.id}/cache`)).data.result.items.map(item => item.metadataStatus), expected);
  assert.deepEqual((await f.call('collections/9/cache')).data.result.items.map(item => item.metadataStatus), expected);
  assert.equal(f.state.calls.length, calls);
});
test('HTML fallback supplements only an explicitly selected image with missing JSON identities and stays retryable', async t => {
  let htmlCalls = 0, fails = true;
  const client = { request: async () => ({ items: [{ id: 42, modelVersionIds: [], meta: { id: 42, meta: { prompt: 'only a prompt' } } }] }), imageResources: async id => { assert.equal(id, 42); htmlCalls++; if (fails) throw new Error('offline'); return [{ modelId: 10, versionId: 11 }]; } };
  const f = await fixture(t, () => ({}), undefined, { client });
  const failed = (await f.call('resources', { imageId: 42, references: [], remote: true })).data; assert.equal(failed.warnings.length, 1);
  fails = false; const success = (await f.call('resources', { imageId: 42, references: [], remote: true })).data; assert.equal(success.references[0].versionId, 11); assert.equal(htmlCalls, 2);
  await f.call('resources', { imageId: 42, references: [], remote: true }); assert.equal(htmlCalls, 2);
  await f.call('resources', { imageId: 43, references: [{ versionId: 12 }], remote: true }); assert.equal(htmlCalls, 2);
  await f.call('resources', { imageId: 44, references: [], remote: false }); assert.equal(htmlCalls, 2);
});

test('feed favorites persist independently of rule revisions and survive an older editor save', async t => {
  const f = await fixture(t, () => ({ items: [image(1, 20)], metadata: {} }));
  const feed = (await f.call('feeds', { name: 'Favorite feed', rules: { creators: ['alice'] } })).data;
  const editorCopy = structuredClone(feed);
  await f.call('query', { feedId: feed.id });
  const favorite = (await f.call(`feeds/${feed.id}/favorite`, { favorite: true })).data;
  assert.equal(favorite.favorite, true); assert.equal(favorite.revision, feed.revision);
  const saved = (await f.call('feeds', { ...editorCopy, name: 'Renamed favorite' })).data;
  assert.equal(saved.favorite, true); assert.equal(saved.name, 'Renamed favorite');
  await f.reopen();
  assert.equal((await f.call('feeds')).data.items[0].favorite, true);
  await assert.rejects(f.call(`feeds/${feed.id}/favorite`, { favorite: 'false' }), /boolean/);
  await f.call(`feeds/${feed.id}/favorite`, { favorite: false }); await f.reopen();
  assert.equal((await f.call('feeds')).data.items[0].favorite, false);
});

test('feed cache reads immediately without provider requests and cannot return a different revision', async t => {
  const f = await fixture(t, url => url.searchParams.has('cursor') ? { items: [image(2, 19)], metadata: {} } : { items: [image(1, 20)], metadata: { nextCursor: 'next' } });
  const feed = (await f.call('feeds', { name: 'Cached feed', rules: { creators: ['alice'] } })).data;
  assert.equal((await f.call(`feeds/${feed.id}/cache`)).data.result, null);
  await f.call('query', { feedId: feed.id }); await f.reopen();
  f.state.fail = true; const calls = f.state.calls.length;
  const cached = (await f.call(`feeds/${feed.id}/cache`)).data.result;
  assert.equal(cached.items[0].id, 1); assert.equal(cached.cached, true); assert.equal(cached.nextCursor, null);
  assert.equal(f.state.calls.length, calls);
  await f.call(`feeds/${feed.id}/favorite`, { favorite: true });
  assert.equal((await f.call(`feeds/${feed.id}/cache`)).data.result.items[0].id, 1);
  await f.call('feeds', { ...feed, rules: { creators: ['bob'] } });
  assert.equal((await f.call(`feeds/${feed.id}/cache`)).data.result, null);
});

test('adding a creator preserves saved rules and invalidates cache only for a genuinely new identity', async t => {
  const f = await fixture(t, () => ({ items: [image(1, 20)], metadata: { nextCursor: 'next' } }));
  const initial = (await f.call('feeds', { name: 'My landscapes', mature: true, rules: { creators: [{ username: 'Alice', userId: 10 }], resources: ['model:10'], baseModels: ['Pony'], includeTerms: ['coast'], excludeTerms: ['night'], sort: 'Newest', period: 'Year' } })).data;
  await f.call(`feeds/${initial.id}/favorite`, { favorite: true });
  const original = structuredClone((await f.call('feeds')).data.items[0]);
  const page = (await f.call('query', { feedId: initial.id, limit: 1 })).data;
  const calls = f.state.calls.length;
  for (const identity of [{ username: '@ALICE' }, { username: 'RenamedAlice', userId: 10 }]) {
    const duplicate = (await f.call(`feeds/${initial.id}/creators`, identity)).data;
    assert.equal(duplicate.added, false); assert.deepEqual(duplicate.feed, original);
    assert.ok((await f.call(`feeds/${initial.id}/cache`)).data.result);
  }
  const added = (await f.call(`feeds/${initial.id}/creators`, { username: '@Bob', userId: 20 })).data;
  assert.equal(added.added, true); assert.equal(added.feed.revision, original.revision + 1);
  assert.deepEqual(added.feed.rules.creators, [...original.rules.creators, { username: 'Bob', userId: 20 }]);
  assert.deepEqual({ ...added.feed.rules, creators: [] }, { ...original.rules, creators: [] });
  for (const key of ['id', 'name', 'mature', 'favorite', 'createdAt']) assert.deepEqual(added.feed[key], original[key]);
  assert.equal((await f.call(`feeds/${initial.id}/cache`)).data.result, null);
  await assert.rejects(f.call('query', { feedId: initial.id, limit: 1, cursor: page.nextCursor }), /page session changed/);
  assert.equal(f.state.calls.length, calls, 'creator additions must not perform provider lookups');
  await f.reopen(); assert.deepEqual((await f.call('feeds')).data.items[0], added.feed);
});

test('creator append rejects invalid identities but permits more than eight creators', async t => {
  const f = await fixture(t, () => ({ items: [], metadata: {} }));
  const feed = (await f.call('feeds', { name: 'Full feed', rules: { creators: Array.from({ length: 8 }, (_, index) => ({ username: 'artist' + index, userId: index + 1 })) } })).data;
  const original = structuredClone(feed);
  for (const identity of [{ username: '' }, { username: 'bad name' }, { username: 'artist9', userId: true }]) await assert.rejects(f.call(`feeds/${feed.id}/creators`, identity), { statusCode: 400 });
  assert.equal((await f.call(`feeds/${feed.id}/creators`, { username: 'ARTIST0' })).data.added, false);
  assert.deepEqual((await f.call('feeds')).data.items[0], original);
  const added = (await f.call(`feeds/${feed.id}/creators`, { username: 'artist9' })).data;
  assert.equal(added.added, true); assert.equal(added.feed.rules.creators.length, 9);
  await f.reopen(); assert.deepEqual((await f.call('feeds')).data.items[0], added.feed);
});

test('concurrent creator appends merge into the latest saved feed without replacing unrelated edits', async t => {
  const f = await fixture(t, () => ({ items: [], metadata: {} }));
  const feed = (await f.call('feeds', { name: 'Original name', rules: { creators: ['alice'] } })).data;
  const edited = (await f.call('feeds', { ...feed, name: 'Edited before adding', mature: true, rules: { ...feed.rules, includeTerms: ['mountain'] } })).data;
  const results = await Promise.all(['bob', 'carol'].map(username => f.call(`feeds/${feed.id}/creators`, { username })));
  assert.ok(results.every(result => result.data.added));
  const saved = (await f.call('feeds')).data.items[0];
  assert.deepEqual(saved.rules.creators.map(item => item.username), ['alice', 'bob', 'carol']);
  assert.equal(saved.revision, edited.revision + 2); assert.equal(saved.name, edited.name); assert.equal(saved.mature, true); assert.deepEqual(saved.rules.includeTerms, ['mountain']);
  await assert.rejects(f.call('feeds', { ...edited, name: 'Stale edit' }), { statusCode: 409 });
  await f.reopen(); assert.deepEqual((await f.call('feeds')).data.items[0], saved);
});
