import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createCurateImagePreview } from '../backend/civitai-curate-image-preview.mjs';

const image = () => ({ id: 42, type: 'image', username: '<b>artist</b>\u0000', baseModel: 'FLUX.3', nsfwLevel: 1,
  url: 'https://image.civitai.com/allowed/selected.png', meta: { prompt: 'private source text', providerSecret: 'never return this' } });
const route = (extra = {}) => ({ method: 'GET', path: '/api/civitai/curate/images/42/preview', query: new URLSearchParams({ view: 'summary' }), ...extra });
const status = code => error => error.statusCode === code;
async function fixture(t, overrides = {}) {
  const bytes = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#40a080' } }).png().toBuffer();
  const state = { calls: [], enabled: true, prefs: { configured: true, revision: 1, mask: 1 }, page: { items: [image()] },
    input: bytes, mime: 'image/png', closed: 0, stats: 0, changes: {} };
  const stat = () => ({ isFile: () => true, size: BigInt(state.input.length), dev: 1n, ino: 2n, mtimeNs: 3n, ...state.changes });
  const owner = createCurateImagePreview({
    client: { async request(path, options) { state.calls.push(['provider', path, options]); return state.page; } },
    mediaURL(url) { state.calls.push(['mediaURL', url]); return '/api/civitai/media/' + 'a'.repeat(64); },
    async readMedia(path, options) {
      state.calls.push(['readMedia', path, options]);
      return { mime: state.mime, handle: {
        async stat() { state.stats++; return stat(); },
        async read(output, offset, length, position) { const count = state.input.copy(output, offset, position, position + length); return { bytesRead: count }; },
        async close() { state.closed++; },
      } };
    },
    getContentRatings: () => state.prefs, getMediaEnabled: () => state.enabled,
    ...overrides,
  });
  t.after(() => owner.close());
  return { state, owner };
}

test('exact provider image uses existing proxy and returns bounded stripped WebP without a Gallery import', async t => {
  const { owner, state } = await fixture(t);
  const result = (await owner.handle(route())).data;
  assert.deepEqual(Object.keys(result), ['imageId', 'username', 'baseModel', 'pageUrl', 'mimeType', 'data', 'width', 'height', 'bytes']);
  assert.equal(result.imageId, 42); assert.equal(result.username, 'artist'); assert.equal(result.baseModel, 'FLUX.3');
  assert.equal(result.pageUrl, 'https://civitai.com/images/42'); assert.equal(result.mimeType, 'image/webp');
  assert.equal(result.width, 768); assert.equal(result.height, 512); assert.ok(result.bytes <= 256 * 1024);
  assert.equal(Buffer.from(result.data, 'base64').length, result.bytes);
  const metadata = await sharp(Buffer.from(result.data, 'base64')).metadata();
  assert.equal(metadata.format, 'webp'); assert.equal(metadata.exif, undefined); assert.equal(metadata.xmp, undefined);
  assert.doesNotMatch(JSON.stringify(result), /private|providerSecret|never return|image\.civitai/);
  const url = new URL(state.calls[0][1], 'https://civitai.com');
  assert.equal(url.pathname, '/api/v1/images'); assert.equal(url.searchParams.get('imageId'), '42');
  assert.equal(url.searchParams.get('limit'), '1'); assert.equal(url.searchParams.get('browsingLevel'), '1');
  assert.equal(state.calls[0][2].limit, 2 * 1024 * 1024);
  assert.equal(state.calls[2][1], '/api/civitai/media/' + 'a'.repeat(64)); assert.equal(state.closed, 1);
});

test('route and query selectors reject paths, URLs, duplicate views and extra fields before provider access', async t => {
  const { owner, state } = await fixture(t);
  assert.equal(await owner.handle({ method: 'GET', path: '/api/other' }), null);
  for (const input of [
    route({ path: '/api/civitai/curate/images/0/preview' }),
    route({ path: '/api/civitai/curate/images/9007199254740992/preview' }),
    route({ path: '/api/civitai/curate/images/../preview' }),
    route({ query: new URLSearchParams('view=summary&view=summary') }),
    route({ query: new URLSearchParams({ view: 'summary', url: 'https://example.test' }) }),
    route({ query: new URLSearchParams() }), route({ body: { url: 'https://example.test' } }),
    route({ body: [] }), route({ body: new Date() }),
  ]) await assert.rejects(owner.handle(input), status(400));
  await assert.rejects(owner.handle(route({ method: 'POST' })), status(405));
  assert.equal(state.calls.length, 0);
});

test('missing ratings and disabled online previews fail before provider or cache access', async t => {
  const { owner, state } = await fixture(t);
  state.prefs = { configured: false, revision: 0, mask: 0 };
  await assert.rejects(owner.handle(route()), status(428));
  state.enabled = false;
  await assert.rejects(owner.handle(route()), status(403));
  assert.equal(state.calls.length, 0);
});

test('provider identity, still-image type, exact rating and CDN family are authoritative', async t => {
  const { owner, state } = await fixture(t);
  for (const [items, expected] of [
    [[], 404], [[{ ...image(), id: 43 }], 404], [[image(), { ...image(), id: 43 }], 502],
    [[{ ...image(), id: true }], 502], [[{ ...image(), type: 'video' }], 404],
    [[{ ...image(), nsfwLevel: 2 }], 404], [[{ ...image(), nsfwLevel: 32 }], 404],
    [[{ ...image(), nsfwLevel: undefined }], 404], [[{ ...image(), url: 'https://example.test/secret.png' }], 502],
  ]) { state.page = { items }; await assert.rejects(owner.handle(route()), status(expected)); }
  assert.equal(state.calls.filter(item => item[0] === 'readMedia').length, 0);
});

test('ratings changing after exact provider lookup discard its image before media access', async t => {
  const state = { prefs: { configured: true, revision: 1, mask: 1 }, mediaCalls: 0 };
  const { owner } = await fixture(t, {
    getContentRatings: () => state.prefs,
    client: { async request() { state.prefs = { ...state.prefs, revision: 2 }; return { items: [image()] }; } },
    readMedia: async () => { state.mediaCalls++; throw new Error('not reached'); },
  });
  await assert.rejects(owner.handle(route()), status(409)); assert.equal(state.mediaCalls, 0);
});

test('ratings or preview preference changing during cached-byte read close and discard the handle', async t => {
  for (const change of ['ratings', 'enabled']) {
    const state = { prefs: { configured: true, revision: 1, mask: 1 }, enabled: true, closed: 0 };
    const { owner } = await fixture(t, {
      getContentRatings: () => state.prefs, getMediaEnabled: () => state.enabled,
      readMedia: async () => {
        if (change === 'ratings') state.prefs = { ...state.prefs, revision: 2 }; else state.enabled = false;
        return { handle: { close: async () => { state.closed++; } } };
      },
    });
    await assert.rejects(owner.handle(route()), status(change === 'ratings' ? 409 : 403)); assert.equal(state.closed, 1);
  }
});

test('cache size, actual MIME and cache file stability are checked while preserving handle closure', async t => {
  for (const mode of ['oversize', 'mime', 'changed', 'empty-read']) {
    const input = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]); let statCount = 0, closed = 0;
    const { owner } = await fixture(t, { readMedia: async () => ({ mime: mode === 'mime' ? 'image/jpeg' : 'image/png', handle: {
      stat: async () => ({ isFile: () => true, dev: 1n, ino: 2n, mtimeNs: mode === 'changed' && ++statCount > 1 ? 4n : 3n,
        size: mode === 'oversize' ? 33n * 1024n * 1024n : BigInt(input.length) }),
      read: async output => { input.copy(output); return { bytesRead: mode === 'empty-read' ? 0 : input.length }; },
      close: async () => { closed++; },
    } }) });
    await assert.rejects(owner.handle(route()), status(mode === 'oversize' ? 413 : mode === 'mime' ? 502 : 409));
    assert.equal(closed, 1);
  }
});

test('settings changing during sharp projection discard completed pixels', async t => {
  const prefs = { configured: true, revision: 1, mask: 1 };
  let current = prefs;
  const { owner } = await fixture(t, { getContentRatings: () => current, loadSharp: async () => (...args) => {
    const instance = sharp(...args), toBuffer = instance.toBuffer.bind(instance);
    instance.toBuffer = async (...values) => { const result = await toBuffer(...values); current = { ...prefs, revision: 2 }; return result; };
    return instance;
  } });
  await assert.rejects(owner.handle(route()), status(409));
});

test('provider and cache failures never disclose raw metadata, secrets or local paths', async t => {
  const { owner } = await fixture(t, { client: { request: async () => { throw Object.assign(new Error('C:/private sk-secret https://secret.test'), { statusCode: 503 }); } } });
  await assert.rejects(owner.handle(route()), error => error.statusCode === 503 && !/private|secret/.test(error.message));
});

test('caller cancellation and credential invalidation stop the exact provider request without output', async t => {
  for (const mode of ['caller', 'credentials']) {
    let arrived; const waiting = new Promise(resolve => { arrived = resolve; });
    const { owner } = await fixture(t, { client: { request: async (_path, { signal }) => {
      arrived(); return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    } } });
    const controller = new AbortController(), pending = owner.handle(route({ signal: controller.signal }));
    await waiting;
    if (mode === 'caller') controller.abort(); else owner.invalidate();
    await assert.rejects(pending, status(mode === 'caller' ? 499 : 409));
  }
});

test('shutdown cancels in-flight reads and prevents future provider requests', async t => {
  let arrived; const waiting = new Promise(resolve => { arrived = resolve; });
  const { owner } = await fixture(t, { client: { request: async (_path, { signal }) => {
    arrived(); return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  } } });
  const pending = owner.handle(route()); await waiting;
  const rejected = assert.rejects(pending, status(499)); await owner.close(); await rejected;
  await assert.rejects(owner.handle(route()), status(503));
});
