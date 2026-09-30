import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { createComfyVideoSources, decodeVideoSource } from '../backend/comfy-video-sources.mjs';

async function fixture(t, overrides = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-video-source-'));
  const uploads = [];
  const options = { directory, getEnvironment: id => ({ id }), request: async (environment, path, { formData }) => {
    uploads.push({ environment, path, formData });
    return { name: formData.get('image').name, subfolder: formData.get('subfolder'), type: formData.get('type') };
  }, ...overrides };
  const sources = await createComfyVideoSources(options);
  t.after(async () => { await sources.close(); await rm(directory, { recursive: true, force: true }); });
  const png = await sharp({ create: { width: 48, height: 32, channels: 3, background: '#445566' } }).png().toBuffer();
  return { sources, uploads, directory, options, png, dataUrl: 'data:image/png;base64,' + png.toString('base64') };
}

test('Video starting images are persisted, environment-scoped and uploaded with an acknowledged opaque path', async t => {
  const { sources, uploads, dataUrl } = await fixture(t);
  const image = await sources.source('env-a', { dataUrl, name: 'portrait.png' });
  assert.equal(image.width, 48); assert.equal(image.height, 32);
  assert.match(image.url, /^\/api\/comfy\/environments\/env-a\/video\/sources\/edit_[a-f0-9-]+\/file$/);
  assert.throws(() => sources.get('env-b', image.id), { statusCode: 404 });
  await assert.rejects(sources.upload('env-b', image.id), { statusCode: 404 });
  assert.equal(uploads.length, 0);
  const filename = await sources.upload('env-a', image.id);
  assert.match(filename, /^awiw_video_inputs\/awiw-video-[a-f0-9-]+\.png$/);
  assert.equal(uploads[0].formData.get('overwrite'), 'false');
  const { file } = await sources.handle({ method: 'GET', path: image.url });
  try { assert.equal((await sharp(await file.handle.readFile()).metadata()).width, 48); } finally { await file.handle.close(); }
  assert.deepEqual(await sources.source('env-a', { sourceId: image.id }), image);
});

test('Video source normalization rejects non-images, SVG URLs, arbitrary paths and malformed base64', async t => {
  const { sources } = await fixture(t);
  for (const dataUrl of ['file:///D:/private.png', 'https://example.test/x.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,AAAA=', 'data:image/png;base64,']) {
    assert.throws(() => decodeVideoSource(dataUrl));
  }
  await assert.rejects(sources.source('e', { dataUrl: 'data:image/png;base64,' + Buffer.from('not an image').toString('base64') }), { statusCode: 400 });
  await assert.rejects(sources.source('e', { path: 'D:/private.png' }), { statusCode: 400 });
});

test('Comfy cannot acknowledge a different starting-image location', async t => {
  const { sources, dataUrl } = await fixture(t, { request: async () => ({ name: '../secret', subfolder: 'elsewhere', type: 'output' }) });
  const image = await sources.source('e', { dataUrl });
  await assert.rejects(sources.upload('e', image.id), { statusCode: 502 });
});

test('Gallery and generated results pass through the same image validation and source scope', async t => {
  let png;
  const { sources, png: buffer } = await fixture(t, {
    readGalleryImage: async id => { assert.equal(id, 'gallery-1'); return { buffer: png, name: 'gallery.png' }; },
    readJobFile: async (env, id, index) => { assert.equal(env, 'a'); assert.equal(id, 'job-1'); assert.equal(index, 0); return { buffer: png, name: 'result.png' }; },
  }); png = buffer;
  assert.equal((await sources.source('a', { assetId: 'gallery-1' })).name, 'gallery.png');
  assert.equal((await sources.source('a', { promptId: 'job-1', fileIndex: 0 })).name, 'result.png');
  await assert.rejects(sources.source('a', { promptId: 'job-1', fileIndex: -1 }), { statusCode: 400 });
  await assert.rejects(sources.source('a', { assetId: 'gallery-1', sourceId: 'other' }), { statusCode: 400 });
});

test('Video sources survive service restart with the same identity and verified bytes', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-video-source-restart-'));
  const options = { directory, getEnvironment: id => ({ id }), request: async (_, __, { formData }) => ({ name: formData.get('image').name, subfolder: formData.get('subfolder'), type: 'input' }) };
  let sources = await createComfyVideoSources(options);
  t.after(async () => { await sources.close(); await rm(directory, { recursive: true, force: true }); });
  const png = await sharp({ create: { width: 24, height: 32, channels: 3, background: '#668899' } }).png().toBuffer();
  const saved = await sources.source('env', { dataUrl: 'data:image/png;base64,' + png.toString('base64'), name: 'source.png' });
  await sources.close(); sources = await createComfyVideoSources(options);
  assert.deepEqual(await sources.source('env', { sourceId: saved.id }), saved);
  assert.match(await sources.upload('env', saved.id), /^awiw_video_inputs\//);
});

test('Video source byte tampering cannot reach Comfy upload', async t => {
  const { sources, uploads, directory, dataUrl } = await fixture(t);
  const source = await sources.source('env', { dataUrl });
  const file = join(directory, source.id + '.png'), bytes = await readFile(file);
  bytes[bytes.length - 1] ^= 1; await writeFile(file, bytes);
  await assert.rejects(sources.upload('env', source.id), { statusCode: 409 });
  assert.equal(uploads.length, 0);
});

test('Video source shutdown waits for an active upload and rejects new work', async t => {
  let release, entered;
  const started = new Promise(done => { entered = done; });
  const { sources, dataUrl } = await fixture(t, { request: async (_, __, { formData }) => {
    entered(); await new Promise(done => { release = done; });
    return { name: formData.get('image').name, subfolder: formData.get('subfolder'), type: 'input' };
  } });
  const image = await sources.source('env', { dataUrl });
  const uploading = sources.upload('env', image.id); await started;
  let finished = false; const closing = sources.close().then(() => { finished = true; });
  await assert.rejects(sources.source('env', { dataUrl }), { statusCode: 503 });
  assert.equal(finished, false); release();
  assert.match(await uploading, /^awiw_video_inputs\//); await closing; assert.equal(finished, true);
});
