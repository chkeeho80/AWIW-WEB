import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { createApp } from '../server.mjs';
import { createComfyService } from '../backend/comfy.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const post = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) });
const hash = buffer => createHash('sha256').update(buffer).digest('hex');

test('real server postprocessing routes preserve originals, serve image bytes, save/index/reopen Assets without Comfy execution', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-postprocess-http-')), appRoot = join(directory, 'application'), originals = join(directory, 'originals');
  await mkdir(appRoot); await mkdir(originals); let hdrCalls = 0;
  const app = await createApp({ appRoot, dataDir: join(directory, 'private-data'), nativeFolderPicker: { close() {} },
    civitaiOptions: { fetchImpl() { throw Error('This fixture stays offline.'); } },
    serviceFactories: { comfy: async options => { const service = await createComfyService(options); service.imageHdr.convert = async () => { hdrCalls++; throw Error('PNG editing must not contact Comfy.'); }; return service; } }
  });
  t.after(async () => { await app.close(); const child = relative(tmpdir(), directory); assert.ok(child.startsWith('awiw-postprocess-http-') && !child.includes(sep)); await rm(directory, { recursive: true, force: true }); });
  await listenForFetch(app.server); const base = `http://127.0.0.1:${app.server.address().port}`;
  const api = async (route, body) => { const response = await fetch(base + route, body === undefined ? {} : post(body)); return { status: response.status, data: await response.json() }; };
  assert.deepEqual((await api('/api/image-postprocessing/luts')).data.items, []);
  const sourcePixels = await sharp({ create: { width: 16, height: 12, channels: 3, background: '#336699' } }).png().toBuffer();
  await writeFile(join(originals, 'Original.png'), sourcePixels); const sourceHash = hash(sourcePixels);
  const registered = await app.gallery.addSource(originals); await app.gallery.waitForScans();
  const originalAsset = app.gallery.listImages({ sourceId: registered.id }).items[0]; assert.ok(originalAsset);
  const missingHeader = post({ assetId: originalAsset.id }); delete missingHeader.headers['X-AWIW-Request'];
  assert.equal((await fetch(base + '/api/image-postprocessing/sources', missingHeader)).status, 403);
  const imported = await api('/api/image-postprocessing/sources', { assetId: originalAsset.id }); assert.equal(imported.status, 201);
  const source = imported.data; assert.match(source.id, /^post_/); assert.equal(source.originalAssetId, originalAsset.id);
  const file = await fetch(base + source.url); assert.equal(file.status, 200); assert.equal(file.headers.get('content-type'), 'image/png');
  assert.equal((await sharp(Buffer.from(await file.arrayBuffer())).metadata()).width, 16);
  const head = await fetch(base + source.url, { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal((await head.arrayBuffer()).byteLength, 0);
  assert.equal((await api('/api/image-postprocessing/sources/' + source.id)).data.id, source.id);
  const oversized = 'data:image/png;base64,' + Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64');
  assert.equal((await api('/api/image-postprocessing/sources', { dataUrl: oversized })).status, 413);
  const edited = await sharp(sourcePixels).extract({ left: 3, top: 2, width: 8, height: 6 }).modulate({ brightness: 1.1 }).png().toBuffer();
  const saved = await api('/api/image-postprocessing/save', { sourceId: source.id, dataUrl: 'data:image/png;base64,' + edited.toString('base64'), designState: { crop: { width: 8, height: 6 } } });
  assert.equal(saved.status, 201); assert.notEqual(saved.data.assetId, originalAsset.id); assert.equal(saved.data.width, 8);
  const output = await fetch(base + saved.data.url); assert.equal(output.status, 200); assert.equal((await sharp(Buffer.from(await output.arrayBuffer())).metadata()).height, 6);
  const detail = await api('/api/gallery/images/' + saved.data.assetId); assert.equal(detail.status, 200); assert.equal(detail.data.postprocessing.originalAssetId, originalAsset.id);
  const reopened = await api('/api/image-postprocessing/sources', { assetId: saved.data.assetId }); assert.equal(reopened.status, 201);
  assert.equal(reopened.data.width, 8); assert.equal(reopened.data.originalAssetId, originalAsset.id); assert.equal(reopened.data.previousPostprocessing.sourceId, source.id);
  assert.equal(hash(await readFile(join(originals, 'Original.png'))), sourceHash); assert.equal(hdrCalls, 0);
});
