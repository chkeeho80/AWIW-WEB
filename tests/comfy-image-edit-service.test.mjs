import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { crc32 } from 'node:zlib';
import { createComfyService } from '../backend/comfy.mjs';
import { createImageEditAssets, decodeEditMaskData } from '../backend/comfy-image-edit-assets.mjs';
import { imageEditFixture } from './helpers/comfy-image-edit-fixture.mjs';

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
async function fixture(t) {
  const directory = await temp(t, 'awiw-edit-service-');
  const { schemas, snapshot } = imageEditFixture();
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
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const options = { dataDir: directory, readGalleryImage: async id => { assert.equal(id, 'gallery-image'); return { buffer: original, name: 'Source.png' }; } };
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

test('verified editing download preserves raw PNG workflow chunks after result normalization and restart', async t => {
  const f = await fixture(t), source = (await f.call('/image/edit/sources', { assetId: 'gallery-image' })).data;
  const created = (await f.call('/image/edit/generate', { sourceId: source.id, maskDataUrl: dataUrl(f.mask), operation: 'remove' })).data;
  const final = pngText(f.final, { prompt: JSON.stringify(f.posted[0].prompt), workflow: JSON.stringify(f.posted[0].extra_data.extra_pnginfo.workflow) });
  f.finish(created.promptId, 'edit', final);
  const result = (await f.call('/image/edit/jobs/' + created.promptId)).data.result;
  assert.equal(result.downloadUrl, `/api/comfy/environments/${f.environment.id}/output?promptId=${created.promptId}&index=0`);
  assert.notEqual(result.url, result.downloadUrl);
  assert.deepEqual(await f.open(result.downloadUrl), final, 'download keeps every original PNG byte including generation text');
  assert.ok(final.includes(Buffer.from('tEXtworkflow\0')));
  await f.restart(); f.offline();
  const recovered = (await f.call('/image/edit/jobs/' + created.promptId)).data.result;
  assert.equal(recovered.downloadUrl, result.downloadUrl); assert.deepEqual(await f.open(recovered.downloadUrl), final);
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
