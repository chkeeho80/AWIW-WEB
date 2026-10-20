import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { crc32 } from 'node:zlib';
import { createComfyService } from '../backend/comfy.mjs';
import { createImageEditAssets, decodeEditMaskData } from '../backend/comfy-image-edit-assets.mjs';
import { imageEditFixture, flux3ImageEditFiles } from './helpers/comfy-image-edit-fixture.mjs';

async function png(width = 160, height = 120, background = { r: 40, g: 90, b: 150, alpha: .5 }) {
  return sharp({ create: { width, height, channels: 4, background } }).png().toBuffer();
}
async function selection(width = 160, height = 120) {
  const pixels = Buffer.alloc(width * height);
  for (let y = 45; y < Math.min(55, height); y++) for (let x = 65; x < Math.min(75, width); x++) pixels[y * width + x] = 255;
  return sharp(pixels, { raw: { width, height, channels: 1 } }).png().toBuffer();
}
const dataUrl = buffer => 'data:image/png;base64,' + buffer.toString('base64');
const pixels = buffer => sharp(buffer).raw().toBuffer();
function pngText(buffer, entries) {
  const chunks = Object.entries(entries).map(([key, value]) => {
    const data = Buffer.from(key + '\0' + value), chunk = Buffer.alloc(data.length + 12);
    chunk.writeUInt32BE(data.length, 0); chunk.write('tEXt', 4); data.copy(chunk, 8);
    chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4); return chunk;
  });
  return Buffer.concat([buffer.subarray(0, -12), ...chunks, buffer.subarray(-12)]);
}
async function removeTemp(directory) { assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); }
const temp = (t, prefix) => mkdtemp(join(tmpdir(), prefix));
async function fixture(t, engineOptions = {}) {
  const directory = await temp(t, 'awiw-edit-service-');
  const { schemas, snapshot } = imageEditFixture(engineOptions);
  const original = await png(), mask = await selection(), final = await png(160, 120, { r: 190, g: 30, b: 40, alpha: 1 });
  const posted = [], uploads = [], records = {}, outputs = new Map(), viewRequests = [], canceled = [], deletes = [];
  const removed = new Set();
  let offline = false, running = false, badUpload = false, uploadRedirect = false, targetedCancel = true, deleteRace = '', targetRace = false;
  const originalWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = class extends EventTarget { readyState = 1; close() { this.readyState = 3; } };
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost'), chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const raw = Buffer.concat(chunks);
      res.setHeader('Content-Type', 'application/json');
      const reply = value => res.end(JSON.stringify(value));
      if (offline) { res.statusCode = 503; return reply({ error: 'offline' }); }
      if (url.pathname === '/system_stats') return reply({ system: {}, devices: [] });
      if (url.pathname === '/object_info') return reply(schemas);
      if (url.pathname === '/anythingwhatiwant/model-studio') return reply(snapshot);
      if (url.pathname === '/upload/image') {
        assert.match(req.headers['content-type'], /^multipart\/form-data; boundary=/);
        const form = await new Request('http://localhost/upload/image', { method: 'POST', headers: { 'content-type': req.headers['content-type'] }, body: raw }).formData();
        const image = form.get('image');
        uploads.push({ name: image.name, buffer: Buffer.from(await image.arrayBuffer()), type: form.get('type'), subfolder: form.get('subfolder'), overwrite: form.get('overwrite') });
        if (uploadRedirect) { res.statusCode = 302; res.setHeader('location', 'http://127.0.0.1:9/leaked'); return reply({}); }
        return reply({ name: badUpload ? '../wrong.png' : image.name, subfolder: form.get('subfolder'), type: form.get('type') });
      }
      const body = raw.length ? JSON.parse(raw.toString()) : {};
      if (url.pathname === '/prompt') { posted.push(body); return reply({ prompt_id: `edit-job-${posted.length}` }); }
      if (url.pathname === '/queue') {
        if (req.method === 'POST') {
          deletes.push(body);
          if (deleteRace === 'running') running = true;
          else if (deleteRace === 'complete') for (const id of body.delete || []) finish(id, 'segment');
          else for (const id of body.delete || []) removed.add(id);
          return reply({});
        }
        const jobs = posted.map((_, i) => [i + 1, `edit-job-${i + 1}`]).filter(row => !records[row[1]] && !removed.has(row[1]));
        return reply({ queue_running: running ? jobs : [], queue_pending: [[0, 'not-owned'], ...running ? [] : jobs] });
      }
      if (/^\/api\/jobs\/[^/]+\/cancel$/.test(url.pathname)) {
        if (!targetedCancel) { res.statusCode = 404; return reply({}); }
        canceled.push(url.pathname); const id = url.pathname.split('/')[3];
        if (records[id]) return reply({ cancelled: false });
        if (targetRace) { targetRace = false; running = true; return reply({ cancelled: false }); }
        if (!running) removed.add(id);
        return reply({ cancelled: true });
      }
      if (url.pathname.startsWith('/history')) {
        const id = url.pathname.split('/')[2]; return reply(id ? records[id] ? { [id]: records[id] } : {} : records);
      }
      if (url.pathname === '/view') {
        const name = url.searchParams.get('filename'); viewRequests.push(name);
        const output = outputs.get(name); if (!output) { res.statusCode = 404; return reply({ error: 'missing output' }); }
        res.setHeader('Content-Type', 'image/png'); return res.end(output);
      }
      res.statusCode = 404; reply({});
    } catch (error) { res.statusCode = 500; res.end(JSON.stringify({ error: error.message })); }
  });
  await listenForFetch(server);
  const options = { dataDir: directory,
    // Recipe tests use stable hardware samples rather than the developer PC's
    // available RAM, which can be occupied by independent real-model testing.
    resourceMonitor: { snapshot: async () => ({ sampledAt: new Date().toISOString(), memory: { totalBytes: 64 * 1024 ** 3, usedBytes: 32 * 1024 ** 3 }, gpus: [] }), close() {} },
    readGalleryImage: async id => { assert.equal(id, 'gallery-image'); return { buffer: original, name: 'Source.png' }; } };
  let service = await createComfyService(options);
  const environment = (await service.handle({ method: 'POST', path: '/api/comfy/environments', body: { name: 'Editing fixture', url: `http://127.0.0.1:${server.address().port}` } })).data;
  const base = `/api/comfy/environments/${environment.id}`;
  const call = (suffix, body, method = body ? 'POST' : 'GET') => service.handle({ method, path: base + suffix, body });
  t.after(async () => { await service.close(); globalThis.WebSocket = originalWebSocket; server.closeAllConnections(); await new Promise(done => server.close(done)); await removeTemp(directory); });
  const open = async url => {
    const parsed = new URL(url, 'http://localhost');
    const result = await service.handle({ method: 'GET', path: parsed.pathname, query: parsed.searchParams });
    try { return await result.file.handle.readFile(); } finally { await result.file.handle.close(); }
  };
  function finish(id, purpose, buffer = purpose === 'segment' ? mask : final) {
    const filename = `${id}.png`; outputs.set(filename, buffer);
    records[id] = { status: { completed: true, status_str: 'success', messages: [] }, outputs: { '99': { images: [{ filename, subfolder: 'AWIW/Edits', type: purpose === 'segment' ? 'temp' : 'output' }] } } };
  }
  return { directory, call, open, environment, posted, uploads, viewRequests, canceled, deletes, records, outputs, original, mask, final, schemas, snapshot, finish,
    get service() { return service; }, async restart() { await service.close(); service = await createComfyService(options); },
    offline(value = true) { offline = value; }, running(value = true) { running = value; }, badUpload(value = true) { badUpload = value; }, uploadRedirect(value = true) { uploadRedirect = value; },
    targetedCancel(value) { targetedCancel = value; }, deleteRace(value) { deleteRace = value; }, targetRace() { targetRace = true; } };
}

test('editing assets keep full resolution and alpha; masks are nonempty, dimension-checked and source-bound', async t => {
  const directory = await temp(t, 'awiw-edit-assets-'), store = await createImageEditAssets({ directory });
  t.after(async () => { store.close(); await removeTemp(directory); });
  const buffer = await png(), first = await store.source('one', buffer, { name: '../Source.png' });
  assert.deepEqual([first.width, first.height, first.name], [160, 120, 'Source.png']);
  assert.deepEqual(await pixels((await store.read('one', first.id)).buffer), await pixels(buffer));
  assert.throws(() => store.get('two', first.id), { statusCode: 404 });
  const second = await store.source('one', buffer);
  await assert.rejects(store.mask('one', first.id, await png(159, 120)), { statusCode: 400 });
  await assert.rejects(store.mask('one', first.id, await png(160, 120, { r: 0, g: 0, b: 0, alpha: 1 })), /Select an object/);
  assert.throws(() => decodeEditMaskData('data:image/jpeg;base64,AAAA'), { statusCode: 400 });
  const mask = await store.mask('one', first.id, await selection()), region = await store.region('one', first.id, mask.id);
  assert.deepEqual(region.crop, { x: 33, y: 13, width: 74, height: 74 });
  assert.deepEqual(region.selectionBounds, { x: 32, y: 32, width: 10, height: 10 },
    'selection geometry is crop-relative and comes from the original mask before feathering');
  assert.deepEqual((await sharp(region.cropBuffer).metadata()).width, 74);
  const blend = await pixels(region.maskBuffer); assert.ok(blend.some(x => x > 0 && x < 255), 'feather creates soft boundary pixels');
  await assert.rejects(store.region('one', second.id, mask.id), /another image/);
});

test('offline editing catalog is actionable and Gallery sources remain available without ComfyUI', async t => {
  const f = await fixture(t); f.offline();
  const catalog = (await f.call('/image/edit/catalog')).data;
  assert.equal(catalog.environment.connection, 'disconnected'); assert.equal(catalog.selection.available, false); assert.equal(catalog.editing.available, false);
  assert.equal(catalog.action, 'openLauncher'); assert.match(catalog.editing.reason, /Open Launcher/);
  const source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  assert.deepEqual(await pixels(await f.open(source.url)), await pixels(f.original));
  await assert.rejects(f.call('/image/edit/segment', { sourceId: source.id, points: [{ x: 70, y: 50, label: 1 }] }), { statusCode: 409 });
  assert.equal(f.uploads.length, 0); assert.equal(f.posted.length, 0);
});

test('uploaded PNG, JPEG, WebP and AVIF sources are immutable, normalized and available offline after restart', async t => {
  const f = await fixture(t); f.offline();
  const expected = new Map();
  for (const [format, mime] of [['png', 'png'], ['jpeg', 'jpeg'], ['webp', 'webp'], ['avif', 'avif']]) {
    const buffer = await sharp(f.original)[format]().toBuffer();
    const source = (await f.call('/image/edit/sources', { imageDataUrl: `data:image/${mime};base64,${buffer.toString('base64')}`,
      name: `../Reference.${format}` })).data;
    assert.deepEqual([source.width, source.height, source.name], [160, 120, `Reference.${format}`]);
    const stored = await f.open(source.url);
    assert.equal((await sharp(stored).metadata()).format, 'png');
    expected.set(source.id, { source, stored });
  }
  await f.restart();
  for (const { source, stored } of expected.values()) {
    assert.deepEqual((await f.call('/image/edit/sources', { sourceId: source.id })).data, source);
    assert.deepEqual(await f.open(source.url), stored);
  }
  const again = (await f.call('/image/edit/sources', { imageDataUrl: dataUrl(f.original), name: 'Source.png' })).data;
  assert.equal(expected.has(again.id), false, 'each upload receives its own immutable editing source');
  assert.equal(f.uploads.length, 0); assert.equal(f.posted.length, 0);
});

test('source uploads reject ambiguity, arbitrary paths, remote URLs, malformed bytes and raw-size overflow', async t => {
  const f = await fixture(t);
  for (const body of [
    { imageDataUrl: dataUrl(f.original), assetId: 'gallery-image' },
    { imageDataUrl: dataUrl(f.original), sourceId: 'edit_source' },
    { imageDataUrl: dataUrl(f.original), promptId: 'edit-job-1', fileIndex: 0 },
    { imageDataUrl: 'https://example.com/image.png' }, { imageDataUrl: 'C:/private.png' },
    { imageDataUrl: 'data:image/gif;base64,R0lGODlh' }, { imageDataUrl: 'data:image/png;base64,AAAA' },
    { imageDataUrl: 'data:image/png;base64,AA=A' }, { imageDataUrl: false },
    { imageDataUrl: 'data:image/png;base64,' + Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64') },
  ]) await assert.rejects(f.call('/image/edit/sources', body), error => [400, 413].includes(error.statusCode));
  assert.equal(f.uploads.length, 0); assert.equal(f.posted.length, 0);
});

test('source and mask IDs reject arrays and objects instead of coercing them into SQLite parameters', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const segmented = (await f.call('/image/edit/segment', { sourceId: source.id, points: [{ x: 70, y: 50, label: 1 }] })).data;
  f.finish(segmented.promptId, 'segment');
  const mask = (await f.call('/image/edit/jobs/' + segmented.promptId)).data.mask;
  const uploads = f.uploads.length, jobs = f.posted.length;
  for (const sourceId of [[source.id], { 0: source.id }, {}, 1, true]) {
    await assert.rejects(f.call('/image/edit/sources', { sourceId }), { statusCode: 404 });
    await assert.rejects(f.call('/image/edit/segment', { sourceId, points: [{ x: 70, y: 50, label: 1 }] }), { statusCode: 404 });
    await assert.rejects(f.call('/image/edit/generate', { sourceId, maskId: mask.id, operation: 'remove' }), { statusCode: 404 });
  }
  for (const maskId of [[mask.id], { 0: mask.id }, {}, 1, true]) {
    await assert.rejects(f.call('/image/edit/generate', { sourceId: source.id, maskId, operation: 'remove' }), { statusCode: 404 });
  }
  assert.equal(f.uploads.length, uploads); assert.equal(f.posted.length, jobs);
  assert.deepEqual((await f.call('/image/edit/sources', { sourceId: source.id })).data, source);
  assert.equal((await f.call('/image/edit/jobs/' + segmented.promptId)).data.mask.id, mask.id);
});

test('mask growth keeps every selected edge and thin feature fully editable before feathering outward', async t => {
  const directory = await temp(t, 'awiw-edit-mask-growth-'), store = await createImageEditAssets({ directory });
  t.after(async () => { store.close(); await removeTemp(directory); });
  const width = 128, height = 96, selected = Buffer.alloc(width * height);
  for (let y = 35; y < 51; y++) for (let x = 46; x < 62; x++) selected[y * width + x] = 255;
  // A one-pixel feature models narrow handles and spouts that must not be
  // silently erased from the edit mask by a reversed morphology operation.
  for (let x = 62; x < 77; x++) selected[42 * width + x] = 255;
  const source = await store.source('one', await png(width, height));
  const maskPng = await sharp(selected, { raw: { width, height, channels: 1 } }).png().toBuffer();
  const mask = await store.mask('one', source.id, maskPng), region = await store.region('one', source.id, mask.id);
  const blend = await sharp(region.maskBuffer).extractChannel(0).raw().toBuffer();
  const at = (x, y) => blend[(y - region.crop.y) * region.crop.width + x - region.crop.x];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (selected[y * width + x]) assert.equal(at(x, y), 255, `selected pixel ${x},${y} must completely replace the old object`);
  }
  assert.ok(at(45, 40) > 0, 'the white selection grows beyond its original outline');
  assert.equal(at(region.crop.x, region.crop.y), 0, 'unrelated context remains protected');
  assert.ok(blend.some(value => value > 0 && value < 255), 'feathering softens only the grown outer boundary');
});

test('small-image removal uses the whole scene without widening the edit selection or filling its hole', async t => {
  const directory = await temp(t, 'awiw-edit-remove-context-'), store = await createImageEditAssets({ directory });
  t.after(async () => { store.close(); await removeTemp(directory); });
  const width = 512, height = 384, selected = Buffer.alloc(width * height);
  for (let y = 100; y < 260; y++) for (let x = 120; x < 340; x++) selected[y * width + x] = 255;
  for (let y = 140; y < 210; y++) for (let x = 230; x < 300; x++) selected[y * width + x] = 0;
  const source = await store.source('one', await png(width, height));
  const mask = await store.mask('one', source.id, await sharp(selected, { raw: { width, height, channels: 1 } }).png().toBuffer());
  const originalMask = (await store.read('one', mask.id)).buffer;
  const removal = await store.region('one', source.id, mask.id, { operation: 'remove' });
  const replacement = await store.region('one', source.id, mask.id, { operation: 'replace' });
  const defaultRegion = await store.region('one', source.id, mask.id);
  assert.deepEqual(removal.crop, { x: 0, y: 0, width, height });
  assert.deepEqual(replacement.crop, { x: 76, y: 56, width: 308, height: 248 });
  assert.deepEqual(defaultRegion.crop, replacement.crop, 'omitting operation keeps the existing replacement crop');
  assert.deepEqual(await pixels(removal.cropBuffer), await pixels((await store.read('one', source.id)).buffer));
  const removedMask = await sharp(removal.maskBuffer).extractChannel(0).raw().toBuffer();
  assert.equal(removedMask[175 * width + 265], 0, 'the handle-like hole remains protected');
  assert.equal(removedMask[0], 0, 'expanded context is not automatically selected');
  assert.equal(removedMask[120 * width + 150], 255);
  const { x, y, width: cropWidth, height: cropHeight } = replacement.crop;
  const sameArea = await sharp(removal.maskBuffer).extract({ left: x, top: y, width: cropWidth, height: cropHeight }).extractChannel(0).raw().toBuffer();
  assert.deepEqual(sameArea, await sharp(replacement.maskBuffer).extractChannel(0).raw().toBuffer(), 'context expansion never changes the grown/feathered mask');
  assert.deepEqual((await store.read('one', mask.id)).buffer, originalMask, 'the user selection remains immutable');
});

test('large-image removal expands bounded context while replacement keeps the original padding', async t => {
  const directory = await temp(t, 'awiw-edit-large-context-'), store = await createImageEditAssets({ directory });
  t.after(async () => { store.close(); await removeTemp(directory); });
  const width = 1800, height = 1200, selected = Buffer.alloc(width * height);
  for (let y = 50; y < 250; y++) for (let x = 20; x < 320; x++) selected[y * width + x] = 255;
  const source = await store.source('one', await png(width, height));
  const mask = await store.mask('one', source.id, await sharp(selected, { raw: { width, height, channels: 1 } }).png().toBuffer());
  const removal = await store.region('one', source.id, mask.id, { operation: 'remove' });
  const replacement = await store.region('one', source.id, mask.id, { operation: 'replace' });
  assert.deepEqual(removal.crop, { x: 0, y: 0, width: 470, height: 400 });
  assert.deepEqual(replacement.crop, { x: 0, y: 0, width: 380, height: 310 });
  assert.ok(removal.crop.width > replacement.crop.width && removal.crop.height > replacement.crop.height);
  assert.ok(removal.crop.x + removal.crop.width <= width && removal.crop.y + removal.crop.height <= height);
  const oldArea = await sharp(removal.maskBuffer).extract({ left: 0, top: 0, width: replacement.crop.width, height: replacement.crop.height }).extractChannel(0).raw().toBuffer();
  assert.deepEqual(oldArea, await sharp(replacement.maskBuffer).extractChannel(0).raw().toBuffer());
});

test('SAM selection queues a real owned workflow and materializes one persisted full-size mask', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const catalog = (await f.call('/image/edit/catalog')).data;
  assert.equal(catalog.selection.available, true); assert.equal(catalog.editing.available, true);
  const created = (await f.call('/image/edit/segment', { sourceId: source.id, points: [{ x: 70, y: 50, label: 1 }, { x: 120, y: 80, label: 0 }] })).data;
  assert.equal(created.promptId, 'edit-job-1'); assert.equal(created.job.purpose, 'segment');
  assert.equal(f.uploads.length, 1); assert.equal(f.uploads[0].overwrite, 'false'); assert.equal(f.uploads[0].type, 'input');
  const sam = Object.values(f.posted[0].prompt).find(n => n.class_type === 'SAM3_Detect'); assert.ok(sam.inputs.positive_coords);
  assert.equal((await f.call('/image/jobs')).data.items.length, 0, 'selection work must not appear among ordinary Image results');
  f.finish(created.promptId, 'segment');
  const [a, b] = await Promise.all([f.call('/image/edit/jobs/' + created.promptId), f.call('/image/edit/jobs/' + created.promptId)]);
  assert.equal(a.data.status, 'complete'); assert.deepEqual(a.data.mask, b.data.mask);
  assert.deepEqual([a.data.mask.width, a.data.mask.height], [160, 120]); assert.equal(f.viewRequests.length, 1);
  await f.restart(); f.offline();
  const recovered = (await f.call('/image/edit/jobs/' + created.promptId)).data;
  assert.equal(recovered.mask.id, a.data.mask.id); assert.ok((await f.open(recovered.mask.url)).length);
  assert.equal((await f.call('/image/edit/sources', { sourceId: source.id })).data.id, source.id);
  assert.equal(f.viewRequests.length, 1, 'saved mask is recovered without another Comfy fetch');
});

test('editing uploads original/crop/mask and returns an immutable full-size alpha-preserving candidate', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const body = { sourceId: source.id, maskDataUrl: dataUrl(f.mask), operation: 'replace', replacementPrompt: 'A small ceramic vase', seed: 0, steps: 12, prompt: { injected: true } };
  const created = (await f.call('/image/edit/generate', body)).data;
  assert.equal(created.job.purpose, 'edit'); assert.equal(created.job.settings.seed, 0); assert.equal(created.job.settings.steps, 12);
  assert.equal(f.uploads.length, 3);
  assert.deepEqual(await pixels(f.uploads[0].buffer), await pixels(f.original));
  assert.deepEqual((await sharp(f.uploads[1].buffer).metadata()).width, 74);
  assert.equal(f.posted[0].prompt.injected, undefined);
  const composite = Object.values(f.posted[0].prompt).find(n => n.class_type === 'ImageCompositeMasked');
  assert.deepEqual([composite.inputs.x, composite.inputs.y], [33, 13]);
  assert.match(Object.values(f.posted[0].prompt).find(n => n.class_type === 'SaveImage').inputs.filename_prefix, /^AWIW\/Edits\/Edit-/);
  f.finish(created.promptId, 'edit');
  const job = (await f.call('/image/edit/jobs/' + created.promptId)).data;
  assert.equal(job.status, 'complete'); assert.notEqual(job.result.id, source.id);
  assert.deepEqual([job.result.width, job.result.height], [160, 120]);
  const result = await f.open(job.result.url);
  assert.equal((await sharp(result).metadata()).hasAlpha, true);
  assert.deepEqual(await sharp(result).extractChannel('alpha').raw().toBuffer(), await sharp(f.original).extractChannel('alpha').raw().toBuffer());
  assert.deepEqual(await pixels(await f.open(source.url)), await pixels(f.original), 'source bytes are unchanged after editing');
  assert.equal((await f.call('/image/edit/sources', { sourceId: job.result.id })).data.id, job.result.id, 'Apply reopens the immutable result');
  await f.restart(); assert.equal((await f.call('/image/edit/jobs/' + created.promptId)).data.result.id, job.result.id);
  const saved = JSON.parse(await readFile(join(f.directory, 'comfy', 'state.json'), 'utf8')).jobs[0];
  assert.deepEqual(saved.edit.crop, { x: 33, y: 13, width: 74, height: 74 }); assert.equal(saved.edit.sourceId, source.id);
});

test('FLUX.3-only editing persists exact engine, source, optional reference and official settings through save, reopen and regeneration', async t => {
  const f = await fixture(t, { flux3: true, qwen: false });
  const catalog = (await f.call('/image/edit/catalog')).data;
  assert.equal(catalog.editing.available, true); assert.equal(catalog.editing.referenceEdit.available, false);
  assert.equal(catalog.editing.nativeInpaint.available, false); assert.equal(catalog.editing.flux3ReferenceEdit.available, true);
  assert.equal(catalog.editing.preferredEngine, 'flux3-reference-edit');
  const source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const reference = (await f.call('/image/edit/sources', { imageDataUrl: dataUrl(await png(48, 64)), name: 'Vase appearance.png' })).data;
  const body = { sourceId: source.id, referenceSourceId: reference.id, maskDataUrl: dataUrl(f.mask), engine: 'flux3-reference-edit',
    operation: 'modify', replacementPrompt: 'A turquoise ceramic vase stands on the wooden table in a bright pottery studio.', seed: 31 };
  const created = (await f.call('/image/edit/generate', body)).data;
  assert.equal(created.job.recipeId, 'flux3-reference-edit'); assert.equal(created.settings.engine, body.engine);
  assert.equal(created.settings.steps, 16); assert.equal(created.settings.seed, 31);
  assert.equal(created.settings.sourceId, source.id); assert.match(created.settings.sourceDigest, /^[a-f0-9]{64}$/);
  assert.equal(created.settings.referenceSourceId, reference.id); assert.match(created.settings.referenceDigest, /^[a-f0-9]{64}$/);
  assert.equal(created.settings.modelName, flux3ImageEditFiles.model); assert.equal(created.settings.clipName, flux3ImageEditFiles.clip); assert.equal(created.settings.vaeName, flux3ImageEditFiles.vae);
  assert.deepEqual(created.settings.sampling, { cfg: 1, sampler: 'euler', scheduler: 'simple', denoise: 1, resolution: 'resize', megapixels: 1 });
  const workflow = f.posted[0].extra_data.extra_pnginfo.workflow;
  assert.deepEqual(workflow.extra.awiw_composer.settings, created.settings);
  assert.equal(workflow.extra.awiw_composer.kind, 'image-edit');
  assert.equal(f.uploads.length, 4);
  assert.equal(Object.values(f.posted[0].prompt).some(node => node.class_type === 'TextEncodeQwenImage21'), false);
  f.finish(created.promptId, 'edit', pngText(f.final, { workflow: JSON.stringify(workflow), prompt: JSON.stringify(f.posted[0].prompt) }));
  const completed = (await f.call('/image/edit/jobs/' + created.promptId)).data;
  assert.equal(completed.status, 'complete');
  assert.deepEqual(await sharp(await f.open(completed.result.url)).extractChannel('alpha').raw().toBuffer(), await sharp(f.original).extractChannel('alpha').raw().toBuffer());
  assert.ok((await f.open(completed.result.downloadUrl)).includes(Buffer.from('flux3-reference-edit')), 'the saved edited PNG preserves generation provenance');
  await f.restart();
  const restored = (await f.call('/image/edit/jobs/' + created.promptId)).data;
  assert.deepEqual(restored.settings, created.settings); assert.equal(restored.edit.sourceId, source.id);
  assert.equal(restored.result.id, completed.result.id);
  assert.equal((await f.call('/image/edit/sources', { sourceId: source.id })).data.id, source.id, 'the original edit source remains available');
  const repeated = (await f.call('/image/edit/generate', { ...body, maskDataUrl: undefined, maskId: restored.settings.maskId, steps: restored.settings.steps })).data;
  for (const field of ['engine', 'seed', 'steps', 'sourceId', 'sourceDigest', 'referenceSourceId', 'referenceDigest', 'modelName', 'clipName', 'vaeName', 'replacementPrompt'])
    assert.deepEqual(repeated.settings[field], restored.settings[field], `${field} is retained for the next submission`);
  assert.equal(repeated.job.recipeId, restored.recipeId);
});

test('FLUX.3 availability cannot route an unavailable Qwen or malformed FLUX.3 graph into generation', async t => {
  const f = await fixture(t, { flux3: true, qwen: false });
  const source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const body = { sourceId: source.id, maskDataUrl: dataUrl(f.mask), operation: 'modify', replacementPrompt: 'A bright pottery studio.' };
  await assert.rejects(f.call('/image/edit/generate', body), { statusCode: 409, code: 'editing_unavailable' });
  delete f.schemas.ReferenceMultiLatent.input.optional.vae;
  await assert.rejects(f.call('/image/edit/generate', { ...body, engine: 'flux3-reference-edit' }), { statusCode: 409 });
  assert.equal(f.uploads.length, 0); assert.equal(f.posted.length, 0);
});

test('editing validates points, masks and generation settings before upload; omitted seed gets a stored default', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  for (const points of [[{ x: 160, y: 0, label: 1 }], [{ x: .5, y: 1, label: 1 }], [{ x: 1, y: 1, label: 0 }]])
    await assert.rejects(f.call('/image/edit/segment', { sourceId: source.id, points }), { statusCode: 400 });
  const body = { sourceId: source.id, maskDataUrl: dataUrl(f.mask), operation: 'remove' };
  for (const extra of [{ seed: -1 }, { steps: 101 }, { seed: '1' }, { operation: 'replace', replacementPrompt: '' }, { maskDataUrl: dataUrl(await png(3, 3)) }])
    await assert.rejects(f.call('/image/edit/generate', { ...body, ...extra }), { statusCode: 400 });
  assert.equal(f.uploads.length, 0); assert.equal(f.posted.length, 0);
  const created = (await f.call('/image/edit/generate', body)).data;
  assert.ok(Number.isSafeInteger(created.settings.seed)); assert.ok(created.settings.seed >= 0); assert.equal(created.settings.steps, 40);
  assert.deepEqual(created.job.edit.crop, { x: 0, y: 0, width: 160, height: 120 }, 'Remove uses full-scene context for this small image');
});

for (const operation of ['modify', 'add', 'replace']) test(`${operation} accepts text and scene context with an environment-scoped visual reference`, async t => {
  const f = await fixture(t, { nativeInpaint: true });
  const source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const referenceBuffer = await png(48, 64, { r: 12, g: 30, b: 180, alpha: 1 });
  const reference = (await f.call('/image/edit/sources', { imageDataUrl: dataUrl(referenceBuffer), name: 'Blue vase.png' })).data;
  const created = (await f.call('/image/edit/generate', { sourceId: source.id, maskDataUrl: dataUrl(f.mask), operation,
    replacementPrompt: 'Match the blue ceramic material', scenePrompt: 'A softly lit interior', referenceSourceId: reference.id,
    engine: 'reference-edit', seed: 9, referenceFile: 'C:/private.png', prompt: { injected: true },
    selectionBounds: { x: 0, y: 0, width: 160, height: 120 } })).data;
  assert.equal(created.settings.engine, 'reference-edit');
  assert.equal(created.settings.operation, operation);
  assert.equal(created.settings.scenePrompt, 'A softly lit interior');
  assert.deepEqual(created.settings.selectionBounds, { x: 32, y: 32, width: 10, height: 10 },
    'callers cannot replace mask-derived placement with an arbitrary rectangle');
  assert.equal(created.job.edit.referenceSourceId, reference.id);
  assert.equal(f.uploads.length, 4);
  assert.deepEqual(await pixels(f.uploads[3].buffer), await pixels(referenceBuffer));
  assert.equal(created.settings.referenceFile.endsWith(f.uploads[3].name), true);
  assert.notEqual(created.settings.referenceFile, 'C:/private.png', 'caller-provided paths cannot replace the opaque upload');
  const prompt = f.posted[0].prompt, encoded = Object.values(prompt).find(node => node.class_type === 'TextEncodeQwenImage21').inputs;
  assert.equal(prompt[encoded['images.image_1'][0]].inputs.image.endsWith(f.uploads[1].name), true);
  assert.equal(prompt[encoded['images.image_2'][0]].inputs.image, created.settings.referenceFile);
  assert.equal(encoded['images.image_3'], undefined);
  assert.equal(Object.values(prompt).some(node => node.class_type === 'MaskToImage'), false);
  const mask = Object.entries(prompt).find(([, node]) => node.class_type === 'LoadImageMask');
  assert.equal(mask[1].inputs.image.endsWith(f.uploads[2].name), true);
  assert.deepEqual(Object.values(prompt).filter(node => Object.values(node.inputs).some(value => Array.isArray(value) && value[0] === mask[0])).map(node => node.class_type),
    ['ImageCompositeMasked']);
  assert.match(encoded.prompt, /<image2>/); assert.doesNotMatch(encoded.prompt, /<image3>|selection mask/i);
  assert.match(encoded.prompt, /A softly lit interior/); assert.match(encoded.prompt, /Match the blue ceramic material/);
  f.finish(created.promptId, 'edit');
  const completed = (await f.call('/image/edit/jobs/' + created.promptId)).data;
  assert.equal(completed.status, 'complete');
  assert.deepEqual(await sharp(await f.open(completed.result.url)).extractChannel('alpha').raw().toBuffer(),
    await sharp(f.original).extractChannel('alpha').raw().toBuffer());
  await f.restart(); f.offline();
  const restored = (await f.call('/image/edit/jobs/' + created.promptId)).data;
  assert.equal(restored.edit.referenceSourceId, reference.id);
  assert.equal(restored.settings.referenceFile, created.settings.referenceFile);
  assert.equal(restored.settings.scenePrompt, 'A softly lit interior');
  assert.deepEqual(restored.settings.selectionBounds, created.settings.selectionBounds);
  assert.deepEqual(await pixels(await f.open(reference.url)), await pixels(referenceBuffer), 'the input reference remains reusable');
});

test('text-only modify and add edits stay available without an optional reference image', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  for (const operation of ['modify', 'add']) {
    const created = (await f.call('/image/edit/generate', { sourceId: source.id, maskDataUrl: dataUrl(f.mask), operation,
      replacementPrompt: 'Repair the selected area', seed: 1 })).data;
    assert.equal(created.settings.operation, operation); assert.equal(created.settings.scenePrompt, '');
    assert.equal(created.settings.referenceFile, undefined); assert.equal(created.job.edit.referenceSourceId, undefined);
    const encoded = Object.values(f.posted.at(-1).prompt).find(node => node.class_type === 'TextEncodeQwenImage21').inputs;
    assert.equal(encoded['images.image_3'], undefined);
  }
  assert.equal(f.uploads.length, 6);
});

test('modify and add reject empty or malformed instructions, scene context and references before Comfy uploads', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  for (const operation of ['modify', 'add', 'replace']) {
    const body = { sourceId: source.id, maskDataUrl: dataUrl(f.mask), operation, replacementPrompt: 'Make this area blue' };
    for (const extra of [{ replacementPrompt: '' }, { replacementPrompt: '  ' }, { replacementPrompt: null },
      { replacementPrompt: 12 }, { replacementPrompt: 'x'.repeat(8001) }, { scenePrompt: false },
      { scenePrompt: null }, { scenePrompt: {} }, { scenePrompt: 'x'.repeat(4001) }])
      await assert.rejects(f.call('/image/edit/generate', { ...body, ...extra }), { statusCode: 400 });
    for (const referenceSourceId of ['C:/private.png', 'https://example.com/ref.png', 'edit_not-owned'])
      await assert.rejects(f.call('/image/edit/generate', { ...body, referenceSourceId }), { statusCode: 404 });
    for (const referenceSourceId of [false, 0, null, {}, []])
      await assert.rejects(f.call('/image/edit/generate', { ...body, referenceSourceId }), { statusCode: 400 });
  }
  assert.equal(f.uploads.length, 0); assert.equal(f.posted.length, 0);
});

test('instruction and scene limits accept their exact boundary rather than silently truncating', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const replacementPrompt = 'x'.repeat(8000), scenePrompt = 'y'.repeat(4000);
  const created = (await f.call('/image/edit/generate', { sourceId: source.id, maskDataUrl: dataUrl(f.mask), operation: 'modify',
    replacementPrompt, scenePrompt })).data;
  assert.equal(created.settings.replacementPrompt, replacementPrompt); assert.equal(created.settings.scenePrompt, scenePrompt);
  const encoded = Object.values(f.posted[0].prompt).find(node => node.class_type === 'TextEncodeQwenImage21').inputs;
  assert.equal(encoded.prompt.includes(replacementPrompt), true); assert.equal(encoded.prompt.includes(scenePrompt), true);
});

test('a desired-photo reference requires only the two existing image sockets', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const reference = (await f.call('/image/edit/sources', { imageDataUrl: dataUrl(await png(48, 64)) })).data;
  f.schemas.TextEncodeQwenImage21.input.required.images[1].template.names = ['image_1', 'image_2'];
  assert.equal((await f.call('/image/edit/catalog')).data.editing.available, true);
  const created = (await f.call('/image/edit/generate', { sourceId: source.id, maskDataUrl: dataUrl(f.mask), operation: 'add',
    replacementPrompt: 'Place a vase here', referenceSourceId: reference.id })).data;
  const prompt = f.posted[0].prompt, encoded = Object.values(prompt).find(node => node.class_type === 'TextEncodeQwenImage21').inputs;
  assert.equal(prompt[encoded['images.image_2'][0]].inputs.image, created.settings.referenceFile);
  assert.equal(encoded['images.image_3'], undefined);
  assert.equal(f.uploads.length, 4); assert.equal(f.posted.length, 1);
});

test('references cannot cross environments or make native Union silently fall back', async t => {
  const f = await fixture(t, { nativeInpaint: true }), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const reference = (await f.call('/image/edit/sources', { imageDataUrl: dataUrl(await png(48, 64)), name: 'Reference.png' })).data;
  const other = (await f.service.handle({ method: 'POST', path: '/api/comfy/environments', body: { name: 'Other', url: 'http://127.0.0.1:19' } })).data;
  const foreign = (await f.service.handle({ method: 'POST', path: `/api/comfy/environments/${other.id}/image/edit/sources`,
    body: { imageDataUrl: dataUrl(f.original) } })).data;
  const body = { sourceId: source.id, maskDataUrl: dataUrl(f.mask), operation: 'add', replacementPrompt: 'Place a vase here' };
  await assert.rejects(f.call('/image/edit/generate', { ...body, referenceSourceId: foreign.id }), { statusCode: 404 });
  await assert.rejects(f.call('/image/edit/generate', { ...body, engine: 'native-inpaint', referenceSourceId: reference.id }),
    { statusCode: 409, code: 'reference_unsupported' });
  await assert.rejects(f.call('/image/edit/generate', { ...body, operation: 'remove', referenceSourceId: reference.id }),
    { statusCode: 409, code: 'reference_unsupported' });
  assert.equal(f.uploads.length, 0); assert.equal(f.posted.length, 0);
});

for (const operation of ['modify', 'add', 'remove', 'replace']) test(`native ${operation} conditioning, recipe and patch persist after restart`, async t => {
  const f = await fixture(t, { nativeInpaint: true });
  const catalog = (await f.call('/image/edit/catalog')).data;
  assert.equal(catalog.editing.engine, 'reference-edit');
  assert.equal(catalog.editing.recipeId, 'qwen-image-2.1-edit');
  assert.equal(catalog.editing.nativeInpaint.available, true);
  assert.equal(catalog.editing.preferredEngine, 'native-inpaint');
  const source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const created = (await f.call('/image/edit/generate', { sourceId: source.id, maskDataUrl: dataUrl(f.mask), operation, seed: 41,
    replacementPrompt: 'A small ceramic vase', engine: 'native-inpaint', modelPatch: 'wrong.safetensors', conditioning: 'caller-chosen' })).data;
  assert.equal(created.settings.engine, 'native-inpaint');
  assert.equal(created.settings.conditioning, 'text-only');
  assert.equal(created.settings.steps, 40);
  assert.equal(created.settings.modelPatch, 'Qwen/Qwen-Image-2.1-Fun-Controlnet-Union.safetensors');
  assert.equal(created.job.recipeId, 'qwen-image-2.1-union-inpaint');
  assert.equal(f.uploads.length, 3);
  const branch = Object.values(f.posted[0].prompt).find(node => node.class_type === 'ZImageFunControlnet');
  const maskNode = f.posted[0].prompt[branch.inputs.mask[0]];
  assert.equal(maskNode.class_type, 'LoadImageMask');assert.equal(maskNode.inputs.channel, 'red');
  const cropNode = f.posted[0].prompt[branch.inputs.inpaint_image[0]];
  assert.equal(cropNode.class_type, 'LoadImage');
  assert.equal(cropNode.inputs.image.endsWith(f.uploads[1].name), true);
  const encoded = Object.values(f.posted[0].prompt).find(node => node.class_type === 'TextEncodeQwenImage21').inputs;
  assert.deepEqual(Object.keys(encoded).filter(key => key.startsWith('images.')), []);
  assert.equal(encoded.vae, undefined);
  assert.doesNotMatch(encoded.prompt, /<image\d+>/);
  const sampled = Object.values(f.posted[0].prompt).find(node => node.class_type === 'SamplerCustom').inputs;
  assert.equal(sampled.add_noise, true); assert.equal(sampled.noise_seed, 41); assert.equal(sampled.cfg, 1);
  assert.equal(f.posted[0].prompt[sampled.sigmas[0]].class_type, 'ManualSigmas');
  assert.equal(Object.values(f.posted[0].prompt).some(node => node.class_type === 'KSampler'), false);
  assert.equal(Object.values(f.posted[0].prompt).some(node => node.class_type === 'MaskToImage'), false);
  f.finish(created.promptId, 'edit');
  const result = (await f.call('/image/edit/jobs/' + created.promptId)).data;
  assert.equal(result.status, 'complete');
  assert.deepEqual(await sharp(await f.open(result.result.url)).extractChannel('alpha').raw().toBuffer(),
    await sharp(f.original).extractChannel('alpha').raw().toBuffer());
  delete f.schemas.ModelPatchLoader;
  await f.restart();
  const unavailable = (await f.call('/image/edit/catalog')).data;
  assert.equal(unavailable.editing.nativeInpaint.available, false,
    'removing optional native support changes readiness, not the engine recorded on an existing result');
  assert.equal(unavailable.editing.preferredEngine, 'reference-edit');
  const restored = (await f.call('/image/edit/jobs/' + created.promptId)).data;
  assert.equal(restored.settings.engine, 'native-inpaint');
  assert.equal(restored.settings.conditioning, created.settings.conditioning);
  assert.equal(restored.settings.modelPatch, created.settings.modelPatch);
  assert.equal(restored.recipeId, created.job.recipeId);
});

test('installed Union keeps omitted and explicit reference choices on the same editor after restart', async t => {
  const f = await fixture(t, { nativeInpaint: true });
  const source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const catalog = (await f.call('/image/edit/catalog')).data;
  assert.equal(catalog.editing.nativeInpaint.available, true);
  assert.equal(catalog.editing.engine, 'reference-edit');
  assert.equal(catalog.editing.preferredEngine, 'native-inpaint', 'UI preference does not change the existing API default');
  for (const choice of [{}, { engine: 'reference-edit' }]) {
    const created = (await f.call('/image/edit/generate', { sourceId: source.id, maskDataUrl: dataUrl(f.mask),
      operation: 'remove', seed: 41, ...choice, modelPatch: 'caller-patch.safetensors', conditioning: 'text-only' })).data;
    assert.equal(created.settings.engine, 'reference-edit');
    assert.equal(created.settings.modelPatch, '');
    assert.equal(created.settings.conditioning, undefined, 'native-only settings are not accepted from the caller');
    assert.equal(created.job.recipeId, 'qwen-image-2.1-edit');
    const prompt = f.posted.at(-1).prompt, nodes = Object.values(prompt);
    assert.equal(nodes.some(node => ['ModelPatchLoader', 'ZImageFunControlnet'].includes(node.class_type)), false);
    const encoded = nodes.find(node => node.class_type === 'TextEncodeQwenImage21').inputs;
    assert.deepEqual(Object.keys(encoded).filter(key => key.startsWith('images.')), ['images.image_1', 'images.image_2']);
    assert.equal(prompt[encoded['images.image_2'][0]].class_type, 'MaskToImage');
    f.finish(created.promptId, 'edit');
    await f.call('/image/edit/jobs/' + created.promptId);
    await f.restart();
    const restored = (await f.call('/image/edit/jobs/' + created.promptId)).data;
    assert.equal(restored.settings.engine, 'reference-edit');
    assert.equal(restored.settings.modelPatch, '');
    assert.equal(restored.recipeId, created.job.recipeId);
  }
});

test('invalid engine values are rejected before uploading source data or submitting a job', async t => {
  const f = await fixture(t, { nativeInpaint: true });
  const source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  for (const engine of [null, '', 'auto', 'untrusted-caller-engine', 0, false, {}, []]) {
    await assert.rejects(f.call('/image/edit/generate', { sourceId: source.id, maskDataUrl: dataUrl(f.mask),
      operation: 'remove', engine }), { statusCode: 400, code: 'invalid_engine' });
  }
  assert.equal(f.uploads.length, 0);
  assert.equal(f.posted.length, 0);
});

test('an explicit unavailable Union engine never uploads, submits or falls back', async t => {
  const cases = [
    ['missing node', {}, () => {}],
    ['missing weights', { nativeInpaint: true, patchModels: ['unrelated.safetensors'] }, () => {}],
    ['ambiguous weights', { nativeInpaint: true, patchModels: ['a/Qwen-Image-2.1-Fun-Controlnet-Union.safetensors',
      'b/Qwen-Image-2.1-Fun-Controlnet-Union.safetensors'] }, () => {}],
    ['incompatible node', { nativeInpaint: true }, f => { f.schemas.ZImageFunControlnet.input.optional.mask = ['IMAGE']; }],
  ];
  for (const [name, options, change] of cases) await t.test(name, async subtest => {
    const f = await fixture(subtest, options); change(f);
    const source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
    const catalog = (await f.call('/image/edit/catalog')).data;
    assert.equal(catalog.editing.available, true, 'reference editing remains usable');
    assert.equal(catalog.editing.nativeInpaint.available, false);
    assert.equal(catalog.editing.preferredEngine, 'reference-edit');
    await assert.rejects(f.call('/image/edit/generate', { sourceId: source.id, maskDataUrl: dataUrl(f.mask),
      operation: 'remove', engine: 'native-inpaint' }), { statusCode: 409, code: 'native_inpaint_unavailable' });
    assert.equal(f.uploads.length, 0);
    assert.equal(f.posted.length, 0);
  });
});

test('missing native weights do not prevent a reference edit or falsely advertise native readiness', async t => {
  const f = await fixture(t, { nativeInpaint: true, patchModels: ['unrelated.safetensors'] });
  const catalog = (await f.call('/image/edit/catalog')).data;
  assert.equal(catalog.editing.available, true);assert.equal(catalog.editing.engine, 'reference-edit');
  assert.equal(catalog.editing.nativeInpaint.available, false);assert.equal(catalog.editing.nativeInpaint.reasonCode, 'missing_model');
  assert.equal(catalog.editing.preferredEngine, 'reference-edit');
  const source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const created = (await f.call('/image/edit/generate', { sourceId: source.id, maskDataUrl: dataUrl(f.mask), operation: 'remove' })).data;
  assert.equal(created.settings.engine, 'reference-edit');assert.equal(created.settings.modelPatch, '');
  assert.equal(Object.values(f.posted[0].prompt).some(node => node.class_type === 'ModelPatchLoader'), false);
});

test('editing sources and jobs cannot cross environments or select arbitrary paths or mask output as source', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const other = (await f.service.handle({ method: 'POST', path: '/api/comfy/environments', body: { name: 'Other', url: 'http://127.0.0.1:19' } })).data;
  await assert.rejects(f.service.handle({ method: 'GET', path: source.url.replace(f.environment.id, other.id) }), { statusCode: 404 });
  await assert.rejects(f.call('/image/edit/sources', { path: 'C:/secret.png' }), { statusCode: 400 });
  const created = (await f.call('/image/edit/segment', { sourceId: source.id, points: [{ x: 70, y: 50, label: 1 }] })).data;
  await assert.rejects(f.service.handle({ method: 'GET', path: `/api/comfy/environments/${other.id}/image/edit/jobs/${created.promptId}` }), { statusCode: 404 });
  f.finish(created.promptId, 'segment');
  await assert.rejects(f.call('/image/edit/sources', { promptId: created.promptId, fileIndex: 0 }), { statusCode: 400 });
});

test('explicit editor reuse copies verified cached images and selections to another engine while originals stay unchanged and offline',async t=>{
  const f=await fixture(t,{nativeInpaint:true}),source=(await f.call('/image/edit/sources',{assetId:'gallery-image'})).data;
  const reference=(await f.call('/image/edit/sources',{imageDataUrl:dataUrl(f.final),name:'Reference.png'})).data;
  const selected=(await f.call('/image/edit/segment',{sourceId:source.id,points:[{x:70,y:50,label:1}]})).data;f.finish(selected.promptId,'segment');
  const mask=(await f.call('/image/edit/jobs/'+selected.promptId)).data.mask;
  const guide=(await f.call('/image/edit/guide',{sourceId:source.id,mode:'grayscale'})).data.guide;
  const other=(await f.service.handle({method:'POST',path:'/api/comfy/environments',body:{name:'New engine',url:'http://127.0.0.1:19'}})).data;
  const target=`/api/comfy/environments/${other.id}/image/edit`,before={uploads:f.uploads.length,posted:f.posted.length};f.offline();
  const body={sourceEnvironmentId:f.environment.id,sourceId:source.id,referenceSourceId:reference.id,maskId:mask.id,guideId:guide.id};
  const copied=(await f.service.handle({method:'POST',path:target+'/transfer',body})).data;
  assert.notEqual(copied.source.id,source.id);assert.equal(copied.mask.width,source.width);assert.equal(copied.guide.sourceId,copied.source.id);assert.equal(copied.guide.mode,'grayscale');
  for(const [key,original] of Object.entries({source,reference,mask,guide})){assert.deepEqual(await f.open(copied[key].url),await f.open(original.url));assert.ok(copied[key].url.startsWith(target+'/'));}
  assert.deepEqual((await f.service.handle({method:'POST',path:target+'/transfer',body})).data,copied,'Repeated checks reuse immutable cached copies');
  assert.deepEqual({uploads:f.uploads.length,posted:f.posted.length},before,'Retargeting neither contacts the previous Comfy nor submits generation');
  const adopted=(await f.service.handle({method:'POST',path:target+'/sources',body:{sourceId:source.id,sourceEnvironmentId:f.environment.id}})).data;assert.equal(adopted.id,copied.source.id);
  await assert.rejects(f.service.handle({method:'POST',path:target+'/transfer',body:{...body,sourceId:reference.id}}),{statusCode:409});
  await assert.rejects(f.service.handle({method:'POST',path:target+'/transfer',body:{sourceId:source.id}}),{statusCode:404});
  await assert.rejects(f.service.handle({method:'POST',path:target+'/transfer',body:{sourceEnvironmentId:f.environment.id,path:'C:/secret.png'}}),{statusCode:404});
  assert.deepEqual((await f.call('/image/edit/sources',{sourceId:source.id})).data,source);
});

test('historical AWIW editing files remain readable after their origin registration is removed',async t=>{
  const f=await fixture(t,{nativeInpaint:true}),source=(await f.call('/image/edit/sources',{assetId:'gallery-image'})).data;
  const selected=(await f.call('/image/edit/segment',{sourceId:source.id,points:[{x:70,y:50,label:1}]})).data;f.finish(selected.promptId,'segment');
  const mask=(await f.call('/image/edit/jobs/'+selected.promptId)).data.mask;
  const guide=(await f.call('/image/edit/guide',{sourceId:source.id,mode:'grayscale'})).data.guide;
  const before=new Map(await Promise.all([source,mask,guide].map(async row=>[row.url,await f.open(row.url)])));
  const target=(await f.service.environments.save({name:'Replacement',url:'http://127.0.0.1:19'})).item;
  await f.service.environments.remove(f.environment.id);
  for(const row of [source,mask,guide])assert.deepEqual(await f.open(row.url),before.get(row.url));
  assert.deepEqual((await f.service.imageEdits.readSourceImage(f.environment.id,source.id)).buffer,before.get(source.url));
  await assert.rejects(f.service.handle({method:'GET',path:source.url.replace(source.id,'edit_00000000-0000-0000-0000-000000000000')}),{statusCode:404});
  await assert.rejects(f.call('/image/edit/catalog'),{statusCode:404});
  await assert.rejects(f.call('/image/edit/segment',{sourceId:source.id,points:[{x:70,y:50,label:1}]}),{statusCode:404});
  const copied=(await f.service.handle({method:'POST',path:`/api/comfy/environments/${target.id}/image/edit/transfer`,body:{sourceEnvironmentId:f.environment.id,sourceId:source.id,maskId:mask.id,guideId:guide.id}})).data;
  assert.deepEqual(await f.open(copied.source.url),before.get(source.url));assert.equal(copied.guide.sourceId,copied.source.id);
});

test('editing failed output validation cannot silently become a wrong-size candidate', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const created = (await f.call('/image/edit/generate', { sourceId: source.id, maskDataUrl: dataUrl(f.mask), operation: 'remove' })).data;
  f.finish(created.promptId, 'edit', await png(16, 12));
  for (let i = 0; i < 2; i++) {
    const job = (await f.call('/image/edit/jobs/' + created.promptId)).data;
    assert.equal(job.status, 'failed'); assert.equal(job.result, undefined); assert.match(job.error, /source dimensions/);
  }
  assert.equal(f.viewRequests.length, 1);
});

test('editing upload acknowledgments and redirects are checked before execution', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const body = { sourceId: source.id, points: [{ x: 70, y: 50, label: 1 }] };
  f.badUpload(); await assert.rejects(f.call('/image/edit/segment', body), /did not confirm/);
  f.badUpload(false); f.uploadRedirect(); await assert.rejects(f.call('/image/edit/segment', body), /redirected/);
  assert.equal(f.posted.length, 0);
});

test('selection cancellation stays scoped to its owned queue entry and running prompt', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const body = { sourceId: source.id, points: [{ x: 70, y: 50, label: 1 }] };
  const first = (await f.call('/image/edit/segment', body)).data;
  await f.call('/cancel', { promptId: first.promptId });
  assert.deepEqual(f.deletes, []); assert.deepEqual(f.canceled, [`/api/jobs/${first.promptId}/cancel`]);
  assert.equal((await f.call('/image/edit/jobs/' + first.promptId)).data.status, 'canceled');
  const next = (await f.call('/image/edit/segment', body)).data; f.running();
  await f.call('/cancel', { promptId: next.promptId });
  assert.deepEqual(f.canceled, [`/api/jobs/${first.promptId}/cancel`, `/api/jobs/${next.promptId}/cancel`]);
  await assert.rejects(f.call('/cancel', { promptId: 'not-owned' }), { statusCode: 403 });
});

test('editing download and Apply share protected pixels and native PNG workflow chunks after restart', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const created = (await f.call('/image/edit/generate', { sourceId: source.id, maskDataUrl: dataUrl(f.mask), operation: 'remove' })).data;
  const final = pngText(f.final, { prompt: JSON.stringify(f.posted[0].prompt), workflow: JSON.stringify(f.posted[0].extra_data.extra_pnginfo.workflow) });
  f.finish(created.promptId, 'edit', final);
  const result = (await f.call('/image/edit/jobs/' + created.promptId)).data.result;
  assert.equal(result.downloadUrl, result.url);
  const downloaded = await f.open(result.downloadUrl);
  assert.deepEqual(downloaded, await f.open(result.url), 'download and Apply read the exact same protected PNG');
  for (const key of ['prompt', 'workflow']) assert.ok(downloaded.includes(Buffer.from(`tEXt${key}\0`)), `${key} survives protection and normalization`);
  assert.deepEqual(await sharp(downloaded).extractChannel('alpha').raw().toBuffer(), await sharp(f.original).extractChannel('alpha').raw().toBuffer());
  assert.deepEqual((await pixels(downloaded)).subarray(0, 4), (await pixels(f.original)).subarray(0, 4), 'unselected pixels retain the original RGB and alpha');
  await f.restart(); f.offline();
  const recovered = (await f.call('/image/edit/jobs/' + created.promptId)).data.result;
  assert.equal(recovered.downloadUrl, result.downloadUrl); assert.deepEqual(await f.open(recovered.downloadUrl), downloaded);
});

test('legacy queued cancellation cannot falsely mark a job canceled after it begins or completes', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const body = { sourceId: source.id, points: [{ x: 70, y: 50, label: 1 }] };
  f.targetedCancel(false); f.deleteRace('running');
  const first = (await f.call('/image/edit/segment', body)).data;
  await assert.rejects(f.call('/cancel', { promptId: first.promptId }), error => error.statusCode === 409 && /still running/.test(error.message));
  const running = (await f.call('/image/edit/jobs/' + first.promptId)).data;
  assert.equal(running.status, 'running'); assert.equal(running.outputsFinalized, undefined);
  assert.equal(running.finishedAt, undefined); assert.deepEqual(f.canceled, []);
  f.running(false); f.deleteRace('complete');
  const second = (await f.call('/image/edit/segment', body)).data;
  const completed = (await f.call('/cancel', { promptId: second.promptId })).data;
  assert.equal(completed.job.status, 'complete'); assert.equal(completed.requested, false);
  assert.ok((await f.call('/image/edit/jobs/' + second.promptId)).data.mask);
});

test('targeted cancellation retries the exact ID once when a queued job starts during its snapshot', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const created = (await f.call('/image/edit/segment', { sourceId: source.id, points: [{ x: 70, y: 50, label: 1 }] })).data;
  f.targetRace(); const response = (await f.call('/cancel', { promptId: created.promptId })).data;
  assert.equal(response.requested, true); assert.equal(response.job.status, 'running', 'running interruption waits for an actual terminal event');
  assert.deepEqual(f.canceled, [`/api/jobs/${created.promptId}/cancel`, `/api/jobs/${created.promptId}/cancel`]); assert.deepEqual(f.deletes, []);
  f.finish(created.promptId, 'segment');
  const already = (await f.call('/cancel', { promptId: created.promptId })).data;
  assert.equal(already.requested, false); assert.equal(already.job.status, 'complete');
});
