import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, open, rm } from 'node:fs/promises';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createStudioMedia } from '../backend/civitai-studio-media.mjs';
import { attachmentLocation, hash, safeMetadata } from '../backend/civitai-studio-validation.mjs';

const uploadId = '11111111-1111-1111-1111-111111111111';
const storage = 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com';
const signedImage = { id: uploadId, uploadURL: storage + '/civitai-prod/images/one?sig=a' };
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

async function fixture(t, overrides = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'awiw-studio-media-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const imagePath = path.join(dir, 'one.png');
  const bytes = Buffer.from('the complete reviewed image bytes');
  await writeFile(imagePath, bytes);
  const saves = [], puts = [], requests = [];
  const media = createStudioMedia({
    mediaDir: dir,
    galleryProvider: () => ({ handle: async () => ({ file: { handle: await open(imagePath), mime: 'image/png' } }) }),
    client: { request: async (route, options) => { requests.push({ route, options }); return signedImage; } },
    fetchImpl: async (url, options) => { puts.push({ url, options }); return new Response(null, { headers: { etag: '"one"' } }); },
    save: draft => { saves.push(structuredClone(draft)); },
    ...overrides,
  });
  return { media, dir, imagePath, bytes, saves, puts, requests };
}

test('cancelled Gallery handle acquisition still closes the returned file handle', async t => {
  const acquired = deferred(), opened = deferred(), controller = new AbortController();
  const x = await fixture(t, {
    galleryProvider: () => ({ handle: async () => { opened.resolve(); return acquired.promise; } }),
  });
  const handle = await open(x.imagePath);
  const pending = x.media.readGallery({ galleryId: 'image_one' }, { signal: controller.signal });
  const rejected = assert.rejects(pending, error => error.statusCode === 499);
  await opened.promise;
  controller.abort();
  acquired.resolve({ file: { handle, mime: 'image/png' } });
  await rejected;
  await assert.rejects(handle.stat(), error => error.code === 'EBADF');
});

test('Gallery readers accept complete unchanged bytes returned over several short reads', async t => {
  const bytes = Buffer.from('unchanged source image'), stat = { size: bytes.length, mtimeMs: 100, ctimeMs: 100 };
  let closed = 0, reads = 0;
  const x = await fixture(t, {
    galleryProvider: () => ({ handle: async () => ({ file: { mime: 'image/png', handle: {
      stat: async () => stat,
      read: async (target, offset, length, position) => { reads++; const count = Math.min(length, 3); bytes.copy(target, offset, position, position + count); return { bytesRead: count }; },
      close: async () => { closed++; },
    } } }) }),
  });
  const result = await x.media.readGallery({ galleryId: 'image_one' });
  assert.deepEqual(result.bytes, bytes);
  assert.equal(result.digest, hash(bytes));
  assert.ok(reads > 1);
  assert.equal(closed, 1);
});

test('pre-cancelled service uploads do not read local bytes or call either remote transport', async t => {
  const controller = new AbortController();
  controller.abort();
  let reads = 0;
  const x = await fixture(t, { signal: controller.signal, galleryProvider: () => { reads++; return null; } });
  await assert.rejects(x.media.uploadImage({}, { galleryId: 'image_one' }, hash(x.bytes)), error => error.statusCode === 499);
  assert.equal(reads, 0);
  assert.equal(x.requests.length, 0);
  assert.equal(x.puts.length, 0);
  assert.equal(x.saves.length, 0);
});

test('a presign response arriving after cancellation cannot start storage upload or publish a checkpoint', async t => {
  const arrived = deferred(), response = deferred(), controller = new AbortController();
  let requestSignal;
  const x = await fixture(t, { client: { request: async (_route, options) => { requestSignal = options.signal; arrived.resolve(); return response.promise; } } });
  const draft = { images: [] }, image = { galleryId: 'image_one', upload: null };
  const pending = x.media.uploadImage(draft, image, hash(x.bytes), { signal: controller.signal });
  const rejected = assert.rejects(pending, error => error.statusCode === 499);
  await arrived.promise;
  controller.abort();
  assert.equal(requestSignal.aborted, true);
  response.resolve(signedImage);
  await rejected;
  assert.equal(x.puts.length, 0);
  assert.equal(x.saves.length, 0);
  assert.equal(image.upload, null);
});

test('request cancellation aborts signed storage PUT and leaves the image checkpoint untouched', async t => {
  const started = deferred(), controller = new AbortController();
  let putSignal;
  const x = await fixture(t, { fetchImpl: async (_url, options) => {
    putSignal = options.signal;
    started.resolve();
    await new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }));
  } });
  const image = { galleryId: 'image_one', upload: null };
  const pending = x.media.uploadImage({}, image, hash(x.bytes), { signal: controller.signal });
  const rejected = assert.rejects(pending, error => error.statusCode === 499);
  await started.promise;
  controller.abort();
  await rejected;
  assert.equal(putSignal.aborted, true);
  assert.equal(x.saves.length, 0);
  assert.equal(image.upload, null);
});

test('late completed attachment response preserves resumable multipart identity after cancellation', async t => {
  const completion = deferred(), started = deferred(), controller = new AbortController();
  const bytes = Buffer.from('workflow attachment'), assetId = 'attachment_11111111-1111-1111-1111-111111111111';
  const asset = { id: assetId, filename: assetId, name: 'workflow.json', size: bytes.length, digest: hash(bytes), mime: 'application/json' };
  let sessions = 0, completions = 0;
  const location = storage + '/civitai-prod/default/123/workflow.json';
  const x = await fixture(t, { client: { request: async (route, options) => {
    if (route === '/api/upload') {
      sessions++;
      return { bucket: 'civitai-prod', backend: 'default', key: 'default/123/workflow.json', uploadId: 'multipart_one', chunkSize: 5 * 1024 * 1024, urls: [{ partNumber: 1, url: location + '?uploadId=multipart_one&partNumber=1&X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=' + 'a'.repeat(64) }] };
    }
    assert.equal(route, '/api/upload/complete');
    assert.ok(options.signal === undefined || options.signal instanceof AbortSignal);
    completions++;
    if (completions === 1) { started.resolve(); return completion.promise; }
    return location;
  } } });
  await writeFile(path.join(x.dir, assetId), bytes);
  const draft = { uploads: {} };
  const pending = x.media.uploadAttachment(draft, asset, { signal: controller.signal });
  const rejected = assert.rejects(pending, error => error.statusCode === 499);
  await started.promise;
  controller.abort();
  completion.resolve(location);
  await rejected;
  assert.equal(draft.uploads[assetId].completing, true);
  assert.equal(draft.uploads[assetId].session.uploadId, 'multipart_one');
  assert.equal(x.saves.length, 1);
  const result = await x.media.uploadAttachment(draft, asset);
  assert.equal(result.url, location);
  assert.equal(sessions, 1);
  assert.equal(completions, 2);
  assert.equal(x.puts.length, 1);
  assert.equal(draft.uploads[assetId].result.url, location);
});

test('attachment streaming returns the verified caller-owned handle positioned at byte zero', async t => {
  const x = await fixture(t), bytes = Buffer.from('verified attachment bytes');
  const assetId = 'attachment_22222222-2222-2222-2222-222222222222';
  await writeFile(path.join(x.dir, assetId), bytes);
  const file = await x.media.openAttachment({ id: assetId, filename: assetId, mime: 'text/plain', size: bytes.length, digest: hash(bytes) });
  assert.equal(file.mime, 'text/plain');
  assert.equal(file.size, bytes.length);
  assert.equal((await file.handle.stat()).size, bytes.length);
  const streamed = Buffer.alloc(bytes.length);
  // No explicit position: verification must not advance the stream offset.
  assert.equal((await file.handle.read(streamed, 0, bytes.length)).bytesRead, bytes.length);
  assert.deepEqual(streamed, bytes);
  await file.handle.close();
});

test('attachment bytes changed during verification reject streaming and close the acquired handle', async t => {
  const x = await fixture(t), bytes = Buffer.from('original attachment bytes');
  const assetId = 'attachment_33333333-3333-3333-3333-333333333333', full = path.join(x.dir, assetId);
  await writeFile(full, bytes);
  const originalOpen = fs.open;
  let acquired;
  fs.open = async (...args) => {
    const handle = await originalOpen(...args);
    if (args[0] !== full) return handle;
    acquired = handle;
    const originalRead = handle.read.bind(handle);
    handle.read = async (...readArgs) => {
      const result = await originalRead(...readArgs);
      await fs.writeFile(full, Buffer.alloc(bytes.length, 'x'));
      // Deterministic metadata change even on a coarse-timestamp filesystem.
      await fs.utimes(full, new Date(100000), new Date(100000));
      return result;
    };
    return handle;
  };
  try {
    await assert.rejects(x.media.openAttachment({ id: assetId, filename: assetId, mime: 'text/plain', size: bytes.length, digest: hash(bytes) }), error => error.statusCode === 409);
    await assert.rejects(acquired.stat(), error => error.code === 'EBADF');
  } finally { fs.open = originalOpen; }
});

test('malformed encoded storage pathname is a controlled provider error', () => {
  assert.throws(() => attachmentLocation(storage + '/civitai-prod/default/123/%ZZ.json'), error => error.statusCode === 502 && !(error instanceof URIError));
});

test('sanitizing JSON metadata removes prototype setters before ordinary metadata merges', () => {
  const input = JSON.parse('{"__proto__":{"injected":true},"prompt":"sample","apiKey":"remove"}');
  const result = safeMetadata(input);
  assert.equal(Object.getPrototypeOf(result), Object.prototype);
  assert.equal(Object.hasOwn(result, '__proto__'), false);
  const merged = Object.assign({}, result);
  assert.equal(Object.getPrototypeOf(merged), Object.prototype);
  assert.equal(merged.injected, undefined);
  assert.equal(result.injected, undefined);
  assert.equal(result.apiKey, undefined);
  assert.equal(result.prompt, 'sample');
});
