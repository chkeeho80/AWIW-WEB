import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, dirname, basename} from 'node:path';
import {createCivitaiCurate} from '../backend/civitai-curate.mjs';
import {curateImageResourceSummary} from '../backend/civitai-curate-resource-projections.mjs';

const assetId = 'model_11111111-2222-4333-8444-555555555555';
const rawImage = {id: 7, type: 'image', nsfwLevel: 1, resources: [{versionId: 11, modelId: 10, name: 'Fixture style', type: 'LoRA'}]};
function gate() {let release, enter; return {wait: new Promise(resolve => {release = resolve;}), entered: new Promise(resolve => {enter = resolve;}), release, enter};}
async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-curate-resource-summary-'));
  const state = {prefs: {configured: true, mask: 1, revision: 1}, page: {items: [rawImage]}, requests: [], resolutions: [], hold: null, fail: null,
    candidates: [{id: assetId, name: 'Local style', confidence: 'resource', basis: 'Civitai version/file', path: 'C:\\private\\file.safetensors', provider: {modelId: 10, versionId: 11}}]};
  const service = await createCivitaiCurate({dataDir, getContentRatings: () => state.prefs,
    client: {async request(path, {signal}) {state.requests.push({path, signal}); if (state.hold) {state.hold.enter(); await state.hold.wait;} if (state.fail) throw state.fail; return structuredClone(state.page);}},
    resolveResources: async (references, {remote, signal}) => {
      state.resolutions.push({references: structuredClone(references), remote, signal});
      return references.map(reference => ({reference, candidates: structuredClone(state.candidates), status: 'matched',
        remote: remote ? {modelId: reference.modelId, versionId: reference.versionId, name: 'Online style', version: 'v1', type: 'LoRA', creator: 'Artist',
          previewUrl: 'https://private.example/?token=secret', raw: {meta: 'private'}, fileName: 'hidden.safetensors', error: 'C:\\private\\error'} : null}));
    }});
  t.after(async () => {state.hold?.release(); await service.close(); assert.equal(dirname(dataDir), tmpdir()); assert.ok(basename(dataDir).startsWith('awiw-curate-resource-summary-')); await rm(dataDir, {recursive: true, force: true});});
  const call = (body, options) => service.resourceOperations.resolveImageResources(body, options);
  const http = (body, extra = {}) => service.handle({method: 'POST', path: '/api/civitai/curate/resources', body, query: new URLSearchParams('view=summary'), ...extra});
  return {service, state, dataDir, call, http};
}

test('image resource summary verifies the exact image and reuses local lookup without changing saved feeds', async t => {
  const f = await fixture(t), before = await readFile(join(f.dataDir, 'civitai-curate.json'));
  assert.ok(Object.isFrozen(f.service.resourceOperations));
  assert.equal(Object.keys(f.service.operations).length, 26);
  const result = (await f.http({imageId: 7})).data;
  assert.equal(result.imageId, 7); assert.equal(result.references[0].versionId, 11);
  assert.equal(result.items[0].localCandidates[0].assetId, assetId);
  assert.equal(result.items[0].localCandidates[0].basis, 'Civitai resource');
  const url = new URL(f.state.requests[0].path, 'https://civitai.com');
  assert.equal(url.pathname, '/api/v1/images'); assert.deepEqual(Object.fromEntries(url.searchParams), {imageId: '7', limit: '1', withMeta: 'true', browsingLevel: '1'});
  assert.equal(f.state.resolutions.length, 1); assert.equal(f.state.resolutions[0].remote, false);
  assert.ok(!/private|safetensors|previewUrl|fileName|token|raw/.test(JSON.stringify(result)));
  result.references[0].name = 'Receipt mutation'; f.state.candidates = [];
  const again = await f.call({imageId: 7}); assert.equal(again.references[0].name, 'Fixture style');
  assert.equal(again.items[0].localCandidateCount, 0); assert.equal(f.state.requests.length, 1);
  assert.deepEqual(await readFile(join(f.dataDir, 'civitai-curate.json')), before);
});

test('strict image summary rejects identities, references, URLs, paths and accessors before lookup', async t => {
  const f = await fixture(t); let read = false;
  const accessor = {}; Object.defineProperty(accessor, 'imageId', {enumerable: true, get() {read = true; return 7;}});
  const symbol = {imageId: 7, [Symbol('extra')]: 1};
  for (const body of [null, [], {}, {imageId: '7'}, {imageId: false}, {imageId: 0}, {imageId: 1.2}, {imageId: Number.MAX_SAFE_INTEGER + 1},
    {imageId: 7, references: [{versionId: 999}]}, {imageId: 7, remote: false}, {imageId: 7, path: 'C:\\private'}, accessor, symbol, Object.create({imageId: 7})]) {
    await assert.rejects(f.call(body), {statusCode: 400});
  }
  assert.equal(read, false); assert.equal(f.state.requests.length, 0); assert.equal(f.state.resolutions.length, 0);
  for (const query of ['view=summary&view=summary', 'view=summary&remote=true', 'view=raw']) await assert.rejects(f.http({imageId: 7}, {query: new URLSearchParams(query)}), {statusCode: 400});
  await assert.rejects(f.http({imageId: 7}, {method: 'GET'}), {statusCode: 405});
});

test('unconfigured ratings and an already cancelled signal do not reach the provider', async t => {
  const f = await fixture(t); f.state.prefs = {configured: false, mask: 0, revision: 2};
  await assert.rejects(f.call({imageId: 7}), {statusCode: 428});
  f.state.prefs = {configured: true, mask: 1, revision: 3}; const controller = new AbortController(); controller.abort();
  await assert.rejects(f.call({imageId: 7}, {signal: controller.signal}), {statusCode: 499});
  assert.equal(f.state.requests.length, 0); assert.equal(f.state.resolutions.length, 0);
});

test('missing, mismatched, blocked, unrated and video images cannot authorize resource enrichment', async t => {
  const f = await fixture(t);
  for (const items of [[], [{...rawImage, id: 8}], [{...rawImage, nsfwLevel: 16}], [{...rawImage, nsfwLevel: 32}], [{...rawImage, nsfwLevel: undefined}], [{...rawImage, type: 'video'}]]) {
    f.state.page = {items}; await assert.rejects(f.http({imageId: 7}), {statusCode: 404});
  }
  assert.equal(f.state.resolutions.length, 0);
  f.state.page = {items: [{...rawImage, nsfwLevel: undefined}]}; f.state.prefs = {configured: true, mask: 31, revision: 2};
  assert.equal((await f.call({imageId: 7})).imageId, 7);
});

test('malformed selected-image pages and provider exceptions return stable private errors', async t => {
  const f = await fixture(t);
  for (const page of [null, {}, {items: 'bad'}, {items: [null]}, {items: [[]]}, {items: [{...rawImage, id: '7'}]}, {items: [rawImage, {...rawImage, id: 8}]}]) {
    f.state.page = page; await assert.rejects(f.http({imageId: 7}), {statusCode: 502});
  }
  f.state.fail = Object.assign(new Error('Bearer private-token C:\\private\\error'), {statusCode: 503});
  await assert.rejects(f.http({imageId: 7}), error => error.statusCode === 503 && !/Bearer|private|C:/.test(error.message));
  assert.equal(f.state.resolutions.length, 0);
});

test('only unknown identities use remote enrichment and no more than eight are requested', async t => {
  const f = await fixture(t); f.state.candidates = [];
  f.state.page = {items: [{...rawImage, resources: Array.from({length: 45}, (_, index) => ({versionId: index + 1, modelId: 10, name: 'Style ' + index}))}]};
  const result = await f.call({imageId: 7});
  assert.equal(result.referenceCount, 40); assert.equal(result.referenceLimitReached, true);
  assert.equal(result.references.length, 40); assert.equal(result.items.length, 40);
  assert.equal(f.state.resolutions.filter(item => item.remote).length, 8);
  assert.equal(result.items[0].remote.modelVersionId, 1); assert.equal(result.items[0].remote.versionName, 'v1');
  assert.ok(!/private|safetensors|token|previewUrl|fileName|raw/.test(JSON.stringify(result)));
});

test('candidate counts and labels are bounded with explicit truncation', async t => {
  const f = await fixture(t); f.state.candidates = Array.from({length: 20}, (_, index) => ({id: index ? 'C:\\private\\id' : assetId,
    name: index ? 'Bearer private-token' : '한'.repeat(300), confidence: 'resource', basis: index ? 'C:\\private' : 'filename', provider: {modelId: 10, versionId: 11}, fileName: 'hidden.ckpt'}));
  const result = await f.call({imageId: 7}), row = result.items[0];
  assert.equal(row.localCandidateCount, 20); assert.equal(row.localCandidates.length, 8); assert.equal(row.localCandidatesTruncated, true);
  assert.ok(Buffer.byteLength(JSON.stringify(row.localCandidates[0].name)) - 2 <= 192);
  assert.equal(row.localCandidates[1].assetId, null); assert.equal(row.localCandidates[1].name, ''); assert.equal(row.localCandidates[1].basis, '');
  assert.ok(!/private|token|fileName|hidden/.test(JSON.stringify(result)));
});

test('resource API labels redact credential expressions while keeping ordinary titles', () => {
  for (const name of ['token=fixture-private', 'access_token:fixture-private', 'apiKey=fixture-private', 'Bearer fixture-private', 'password=fixture-private']) {
    const result = curateImageResourceSummary({references: [{name}], items: [{reference: {name}, candidates: [{name, confidence: 'candidate'}], remote: {name}, status: 'candidate'}]}, 7);
    assert.equal(result.references[0].name, ''); assert.equal(result.items[0].localCandidates[0].name, ''); assert.equal(result.items[0].remote.name, '');
    assert.ok(!JSON.stringify(result).includes('fixture-private'));
  }
  assert.equal(curateImageResourceSummary({references: [{name: 'Secret Garden'}]}, 7).references[0].name, 'Secret Garden');
  const malformed = curateImageResourceSummary({references: [{hash: '12345678\n'}], items: [{reference: {}, candidates: [{id: assetId + '\n'}]}]}, 7);
  assert.equal(malformed.references[0].hash, ''); assert.equal(malformed.items[0].localCandidates[0].assetId, null);
});

test('ratings changed during image lookup prevent any local or remote resource lookup', async t => {
  const f = await fixture(t); f.state.hold = gate();
  const pending = f.call({imageId: 7}), rejected = assert.rejects(pending, {statusCode: 409});
  await f.state.hold.entered; f.state.prefs = {...f.state.prefs, revision: 2}; f.state.hold.release(); await rejected;
  assert.equal(f.state.resolutions.length, 0);
});

test('credential reset invalidates a pending resource lookup and its late cache', async t => {
  const f = await fixture(t); f.state.hold = gate();
  const pending = f.call({imageId: 7}), rejected = assert.rejects(pending, {statusCode: 409});
  await f.state.hold.entered; await f.service.resetProviderCache(); f.state.hold.release(); await rejected;
  assert.equal(f.state.resolutions.length, 0);
  f.state.hold = null; await f.call({imageId: 7}); assert.equal(f.state.requests.length, 2);
});

test('caller cancellation and service close discard late resource responses and drain owner work', async t => {
  const f = await fixture(t); f.state.hold = gate(); const controller = new AbortController();
  const pending = f.call({imageId: 7}, {signal: controller.signal}), rejected = assert.rejects(pending, {statusCode: 499});
  await f.state.hold.entered; controller.abort(); assert.equal(f.state.requests.at(-1).signal.aborted, true);
  let closed = false; const closing = f.service.close().then(() => {closed = true;});
  await assert.rejects(f.call({imageId: 7}), {statusCode: 503}); assert.equal(closed, false);
  f.state.hold.release(); await rejected; await closing; assert.equal(f.state.resolutions.length, 0);
});
