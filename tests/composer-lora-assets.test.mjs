import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeComposerLoraTriggerWords, presentationFromAsset, resolveComposerLoraAsset, safeComposerLoraPreviewUrl } from '../src/composer-lora-assets.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
const asset = (id, extra = {}) => ({ id, fileRevision: 'revision-' + id, file: 'paper.safetensors', name: 'paper', displayName: 'Handmade paper ' + id, availability: 'available', hasPreview: true, previewRevision: 'preview-2', base: 'SDXL', metadataSummary: { version: 'Paper v2' }, ...extra });
const mapping = (item, name = 'styles/paper.safetensors', extra = {}) => ({ verified: true, environmentId: 'env-a', modelId: item.id, fileRevision: item.fileRevision, lora: { name }, ...extra });
function api(items, transfer = item => mapping(item)) {
  const calls = [];
  return { calls, fetcher: async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : undefined; calls.push({ url, body, signal: options.signal });
    if (url.startsWith('/api/models?')) {
      const query = new URL(url, 'http://localhost').searchParams, offset = Number(query.get('offset')), limit = Number(query.get('limit'));
      return json({ items: items.slice(offset, offset + limit), total: items.length });
    }
    assert.equal(url, '/api/comfy/environments/env-a/lora-transfer');
    const item = items.find(row => row.id === body.modelId); assert.ok(item); assert.equal(body.fileRevision, item.fileRevision);
    const result = transfer(item); return result instanceof Response ? result : json(result);
  } };
}

test('LoRA presentation retains asset titles and permits only local preview endpoints', () => {
  assert.deepEqual(presentationFromAsset(asset('local')), { modelId: 'local', displayName: 'Handmade paper local', previewUrl: '/api/models/local/preview?v=preview-2', version: 'Paper v2', base: 'SDXL', triggerWords: [] });
  const proxy = '/api/civitai/media/be63ac861112c38822fc1ad44b9ccdb11d5af219a16000de2cad10c3a37733a9';
  assert.equal(presentationFromAsset(asset('remote', { hasPreview: false, remoteMedia: { posterUrl: proxy } })).previewUrl, proxy);
  const archive = '/api/asset-provenance/media/1234567890abcdef';
  assert.equal(presentationFromAsset(asset('archive', { hasPreview: false, remotePreview: archive })).previewUrl, archive);
  for (const value of ['https://example.com/image.png', '//example.com/image.png', 'data:image/png,abc', '/api/civitai/media/../settings', '/api/models/id/preview?redirect=https://example.com', '/api/civitai/media/id" onerror="alert(1)']) {
    assert.equal(safeComposerLoraPreviewUrl(value), '');
    assert.equal(presentationFromAsset(asset('unsafe', { hasPreview: false, remotePreview: value })).previewUrl, '');
  }
});

test('reverse lookup attaches metadata only to the verified full execution path, never another basename match', async () => {
  const wrong = asset('wrong'), right = asset('right'), f = api([wrong, right], item => mapping(item, item.id === 'right' ? 'styles/paper.safetensors' : 'other/paper.safetensors'));
  const result = await resolveComposerLoraAsset({ name: 'styles\\paper.safetensors', environmentId: 'env-a', fetcher: f.fetcher });
  assert.deepEqual(result, presentationFromAsset(right));
  const query = new URL(f.calls[0].url, 'http://localhost').searchParams;
  assert.equal(query.get('q'), 'paper.safetensors'); assert.equal(query.get('status'), 'available'); assert.equal(query.get('scope'), 'models'); assert.equal(query.get('group'), 'loras');
  assert.equal(f.calls.filter(call => call.body).length, 2);
});

test('two distinct assets verified to one execution name remain ambiguous', async () => {
  const f = api([asset('first'), asset('second')]);
  assert.equal(await resolveComposerLoraAsset({ name: 'styles/paper.safetensors', environmentId: 'env-a', fetcher: f.fetcher }), null);
});

test('unverified, stale, wrong-environment and wrong-asset mappings cannot supply a title or thumbnail', async t => {
  for (const override of [{ verified: false }, { environmentId: 'env-b' }, { modelId: 'different' }, { fileRevision: '' }, { fileRevision: 'changed-revision' }, { lora: { name: '../paper.safetensors' } }, { lora: { name: 'styles/PAPER.safetensors' } }]) {
    await t.test(JSON.stringify(override), async () => {
      const f = api([asset('chosen')], item => mapping(item, undefined, override));
      assert.equal(await resolveComposerLoraAsset({ name: 'styles/paper.safetensors', environmentId: 'env-a', fetcher: f.fetcher }), null);
    });
  }
});

test('bounded pagination can find a later exact candidate without verifying unrelated search hits', async () => {
  const unrelated = Array.from({ length: 24 }, (_, index) => asset('other-' + index, { file: `different-${index}.safetensors`, displayName: 'Mention of paper.safetensors' }));
  const right = asset('page-two'), f = api([...unrelated, right]);
  assert.equal((await resolveComposerLoraAsset({ name: 'styles/paper.safetensors', environmentId: 'env-a', fetcher: f.fetcher })).modelId, right.id);
  assert.deepEqual(f.calls.filter(call => !call.body).map(call => new URL(call.url, 'http://localhost').searchParams.get('offset')), ['0', '24']);
  assert.equal(f.calls.filter(call => call.body).length, 1);
});

test('overly broad searches return no match instead of scanning or choosing a partial candidate set', async () => {
  for (const count of [13, 73]) {
    const f = api(Array.from({ length: count }, (_, index) => asset('copy-' + index)));
    assert.equal(await resolveComposerLoraAsset({ name: 'styles/paper.safetensors', environmentId: 'env-a', fetcher: f.fetcher }), null);
    assert.equal(f.calls.length, 1); assert.equal(f.calls[0].body, undefined);
  }
});

test('unavailable candidates are skipped while connection failures remain actionable', async () => {
  const f = api([asset('unavailable'), asset('present')], item => item.id === 'unavailable' ? json({ error: { message: 'ComfyUI does not resolve this exact LoRA file.' } }, 409) : mapping(item));
  assert.equal((await resolveComposerLoraAsset({ name: 'styles/paper.safetensors', environmentId: 'env-a', fetcher: f.fetcher })).modelId, 'present');
  const offline = api([asset('chosen')], () => json({ error: { message: 'ComfyUI is offline.' } }, 503));
  await assert.rejects(resolveComposerLoraAsset({ name: 'styles/paper.safetensors', environmentId: 'env-a', fetcher: offline.fetcher }), { statusCode: 503, message: 'ComfyUI is offline.' });
});

test('a canceled response cannot start verification or return stale asset details', async () => {
  const controller = new AbortController(), calls = []; let release;
  const pending = resolveComposerLoraAsset({ name: 'styles/paper.safetensors', environmentId: 'env-a', signal: controller.signal, fetcher: (url, options) => { calls.push({ url, signal: options.signal }); return new Promise(resolve => { release = resolve; }); } });
  controller.abort(); release(json({ items: [asset('stale')], total: 1 }));
  await assert.rejects(pending, { name: 'AbortError' }); assert.equal(calls.length, 1); assert.equal(calls[0].signal.aborted, true);
});

test('trigger words preserve complete phrases, normalize duplicates and remain bounded', () => {
  assert.deepEqual(normalizeComposerLoraTriggerWords([' paper texture ', 'PAPER TEXTURE', 'ink, on paper', '', 2, null, 'bad\u0000word', 'x'.repeat(513)]), ['paper texture', 'ink, on paper']);
  const many = normalizeComposerLoraTriggerWords(Array.from({ length: 100 }, (_, index) => 'trigger-' + index));
  assert.equal(many.length, 64);
  const long = normalizeComposerLoraTriggerWords(Array.from({ length: 20 }, (_, index) => String(index).padEnd(512, 'x')));
  assert.equal(long.reduce((length, word) => length + word.length, 0), 4096);
  assert.deepEqual(normalizeComposerLoraTriggerWords('Do not guess a list from raw text'), []);
});

test('verified restoration uses the selected cached version words over old local words without an extra fetch', async () => {
  const item = asset('cached', { triggerWords: ['old local phrase'], metadataSummary: { version: 'Cached v3', source: 'civitai', triggerWords: [' cached phrase ', 'CACHED PHRASE', 'paint, brush'] }, civitai: { status: 'matched', version: { triggerWords: ['unselected version'] } } });
  const f = api([item], row => mapping(row, undefined, { lora: { name: 'styles/paper.safetensors', trainedWords: [] } }));
  const result = await resolveComposerLoraAsset({ name: 'styles/paper.safetensors', environmentId: 'env-a', fetcher: f.fetcher });
  assert.equal(result.version, 'Cached v3'); assert.deepEqual(result.triggerWords, ['cached phrase', 'paint, brush']);
  assert.equal(f.calls.length, 2); assert.deepEqual(f.calls[1].body, { modelId: item.id, fileRevision: item.fileRevision });
});

test('trigger source selection keeps explicit version emptiness and falls back only to verified local words', async () => {
  for (const [extra, expected] of [
    [{ metadataSummary: { triggerWords: [] }, triggerWords: ['old words'] }, []],
    [{ triggerWords: ['embedded phrase'] }, ['embedded phrase']],
    [{ triggerWords: [], civitai: { status: 'stale', version: { triggerWords: ['stale remote phrase'] } } }, []],
    [{}, ['transfer phrase']],
  ]) {
    const item = asset('local', extra), f = api([item], row => mapping(row, undefined, { lora: { name: 'styles/paper.safetensors', trainedWords: ['transfer phrase'] } }));
    const result = await resolveComposerLoraAsset({ name: 'styles/paper.safetensors', environmentId: 'env-a', fetcher: f.fetcher });
    assert.deepEqual(result.triggerWords, expected);
  }
});

test('same-basename and changed-revision candidates cannot attach their trigger words to a selected LoRA', async () => {
  const items = ['other-folder', 'changed-version', 'exact'].map(id => asset(id, { metadataSummary: { version: id, triggerWords: ['trigger-' + id] } }));
  const f = api(items, item => mapping(item, item.id === 'other-folder' ? 'other/paper.safetensors' : 'styles/paper.safetensors', item.id === 'changed-version' ? { fileRevision: 'new-file-revision' } : {}));
  const result = await resolveComposerLoraAsset({ name: 'styles/paper.safetensors', environmentId: 'env-a', fetcher: f.fetcher });
  assert.equal(result.modelId, 'exact'); assert.deepEqual(result.triggerWords, ['trigger-exact']);
});
