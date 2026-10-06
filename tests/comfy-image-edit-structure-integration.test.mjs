import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import sharp from 'sharp';
import { crc32 } from 'node:zlib';
import { createApp } from '../server.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { imageEditFixture } from './helpers/comfy-image-edit-fixture.mjs';
import { UNION_GUIDE_MODES } from '../backend/comfy-image-edit-engine.mjs';

const WIDTH = 384, HEIGHT = 256;
const dataUrl = buffer => 'data:image/png;base64,' + buffer.toString('base64');
const raw = buffer => sharp(buffer).ensureAlpha().raw().toBuffer();
const mono = buffer => sharp(buffer).extractChannel(0).raw().toBuffer();
const postHeaders = { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' };

function withTextChunks(buffer, entries) {
  const chunks = Object.entries(entries).map(([key, value]) => {
    const bytes = Buffer.from(key + '\0' + value), chunk = Buffer.alloc(bytes.length + 12);
    chunk.writeUInt32BE(bytes.length, 0); chunk.write('tEXt', 4); bytes.copy(chunk, 8);
    chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4); return chunk;
  });
  return Buffer.concat([buffer.subarray(0, -12), ...chunks, buffer.subarray(-12)]);
}

function textChunks(buffer) {
  const result = {};
  for (let offset = 8; offset + 12 <= buffer.length;) {
    const size = buffer.readUInt32BE(offset), type = buffer.toString('ascii', offset + 4, offset + 8);
    const bytes = buffer.subarray(offset + 8, offset + 8 + size);
    if (type === 'tEXt') { const split = bytes.indexOf(0); result[bytes.subarray(0, split).toString()] = bytes.subarray(split + 1).toString(); }
    offset += size + 12;
  }
  return result;
}

async function imageFixtures() {
  const original = Buffer.alloc(WIDTH * HEIGHT * 4), guide = Buffer.alloc(WIDTH * HEIGHT * 3), mask = Buffer.alloc(WIDTH * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    const p = y * WIDTH + x;
    original[p * 4] = x % 256; original[p * 4 + 1] = y % 256;
    original[p * 4 + 2] = (x * 7 + y * 3) % 256; original[p * 4 + 3] = 80 + (x + y) % 176;
    const edge = (x % 17 < 2 || y % 23 < 2) ? 255 : 0;
    guide.fill(edge, p * 3, p * 3 + 3);
    if (x >= 171 && x < 185 && y >= 111 && y < 129) mask[p] = 255;
  }
  return {
    original: await sharp(original, { raw: { width: WIDTH, height: HEIGHT, channels: 4 } }).png().toBuffer(),
    guide: await sharp(guide, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } }).png().toBuffer(),
    mask: await sharp(mask, { raw: { width: WIDTH, height: HEIGHT, channels: 1 } }).png().toBuffer(),
  };
}

// Both HTTP servers are isolated fixtures. No model is loaded or evaluated.
async function fixture(t, capabilities = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-edit-structure-http-'));
  const images = await imageFixtures(), { schemas, snapshot } = imageEditFixture({ nativeInpaint: true, ...capabilities });
  schemas.Canny = { input: { required: { image: ['IMAGE'], low_threshold: ['FLOAT', { default: .4, min: 0, max: 1 }],
    high_threshold: ['FLOAT', { default: .8, min: 0, max: 1 }] } }, output: ['IMAGE'] };
  const posted = [], uploads = [], records = new Map(), outputs = new Map(), removed = new Set(), canceled = [];
  const originalWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = class extends EventTarget { readyState = 1; close() { this.readyState = 3; } };
  let app;
  const comfy = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      res.setHeader('Content-Type', 'application/json');
      const reply = value => res.end(JSON.stringify(value));
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      const bytes = Buffer.concat(chunks);
      if (url.pathname === '/system_stats') return reply({ system: { ram_total: 64 * 1024 ** 3, ram_free: 48 * 1024 ** 3,
        argv: ['fixture-main.py', '--normalvram'] }, devices: [] });
      if (url.pathname === '/object_info') return reply(schemas);
      if (url.pathname === '/anythingwhatiwant/model-studio') return reply(snapshot);
      if (url.pathname === '/upload/image') {
        const form = await new Request('http://localhost/upload/image', { method: 'POST',
          headers: { 'Content-Type': req.headers['content-type'] }, body: bytes }).formData();
        const image = form.get('image');
        uploads.push({ name: image.name, subfolder: form.get('subfolder'), buffer: Buffer.from(await image.arrayBuffer()) });
        return reply({ name: image.name, subfolder: form.get('subfolder'), type: form.get('type') });
      }
      const body = bytes.length ? JSON.parse(bytes.toString()) : {};
      if (url.pathname === '/prompt') { posted.push(body); return reply({ prompt_id: `structure-${posted.length}` }); }
      if (url.pathname === '/queue') {
        if (req.method === 'POST') { for (const id of body.delete || []) removed.add(id); return reply({}); }
        return reply({ queue_running: [], queue_pending: posted.map((_, index) => [index + 1, `structure-${index + 1}`])
          .filter(([, id]) => !records.has(id) && !removed.has(id)) });
      }
      if (/^\/api\/jobs\/[^/]+\/cancel$/.test(url.pathname)) {
        const id = url.pathname.split('/')[3]; canceled.push(id); removed.add(id); return reply({ cancelled: true });
      }
      if (url.pathname.startsWith('/history')) {
        const id = url.pathname.split('/')[2]; return reply(id ? records.has(id) ? { [id]: records.get(id) } : {} : Object.fromEntries(records));
      }
      if (url.pathname === '/view') {
        const bytes = outputs.get(url.searchParams.get('filename'));
        if (!bytes) { res.statusCode = 404; return reply({ error: 'Unknown fixture image.' }); }
        res.setHeader('Content-Type', 'image/png'); return res.end(bytes);
      }
      res.statusCode = 404; reply({});
    } catch (error) { res.statusCode = 500; res.end(JSON.stringify({ error: error.message })); }
  });
  t.after(async () => {
    await app?.close(); globalThis.WebSocket = originalWebSocket;
    comfy.closeAllConnections(); await new Promise(done => comfy.close(done));
    const target = resolve(directory), allowed = resolve(tmpdir()) + sep;
    assert.ok(target.startsWith(allowed)); await rm(target, { recursive: true, force: true });
  });
  await listenForFetch(comfy);
  const options = { dataDir: directory, civitaiOptions: { fetchImpl: () => { throw Error('External requests are forbidden in this fixture.'); } },
    modelHubOptions: { fetchImpl: () => { throw Error('External requests are forbidden in this fixture.'); } } };
  async function start() { app = await createApp(options); await listenForFetch(app.server); }
  await start();
  const environment = (await app.comfy.environments.save({ name: 'Structure HTTP fixture', url: `http://127.0.0.1:${comfy.address().port}/` })).item;
  const second = (await app.comfy.environments.save({ name: 'Other isolated environment', url: `http://127.0.0.1:${comfy.address().port}/other/` })).item;
  const base = id => `http://127.0.0.1:${app.server.address().port}/api/comfy/environments/${id}`;
  async function call(suffix, body, { environmentId = environment.id, method = body === undefined ? 'GET' : 'POST' } = {}) {
    const response = await fetch(base(environmentId) + suffix, { method,
      ...(body === undefined ? {} : { headers: postHeaders, body: JSON.stringify(body) }) });
    const data = await response.json(); return { status: response.status, data };
  }
  async function file(url, expectedStatus = 200) {
    const response = await fetch(new URL(url, base(environment.id)));
    assert.equal(response.status, expectedStatus);
    return Buffer.from(await response.arrayBuffer());
  }
  async function source(name = 'Neutral fixture.png', buffer = images.original) {
    const response = await call('/image/edit/sources', { imageDataUrl: dataUrl(buffer), name });
    assert.equal(response.status, 201); return response.data;
  }
  function finish(id, purpose = 'guide', buffer = images.guide) {
    const filename = `${id}-${purpose}.png`; outputs.set(filename, buffer);
    records.set(id, { status: { completed: true, status_str: 'success', messages: [] },
      outputs: { '99': { images: [{ filename, subfolder: 'fixture', type: purpose === 'guide' ? 'temp' : 'output' }] } } });
  }
  async function createGuide(sourceId, thresholds = { lowThreshold: .15, highThreshold: .65 }) {
    const created = await call('/image/edit/guide', { sourceId, ...thresholds });
    assert.equal(created.status, 202); assert.equal(created.data.job.purpose, 'guide');
    finish(created.data.promptId);
    const completed = await call('/image/edit/jobs/' + created.data.promptId);
    assert.equal(completed.status, 200); assert.equal(completed.data.status, 'complete');
    assert.ok(completed.data.guide?.id); return { ...completed.data.guide, promptId: created.data.promptId };
  }
  return { images, schemas, snapshot, posted, uploads, canceled, environment, second, call, file, source, finish, createGuide,
    async restart() { await app.close(); await start(); } };
}

test('guide HTTP artifacts stay bound to immutable original source, thresholds and environment across restart', async t => {
  const f = await fixture(t), source = await f.source(), otherSource = await f.source('Other source.png');
  const guide = await f.createGuide(source.id);
  assert.equal(guide.sourceId, source.id); assert.equal(guide.mode, 'canny');
  assert.equal(guide.lowThreshold, .15); assert.equal(guide.highThreshold, .65);
  assert.deepEqual([guide.width, guide.height], [WIDTH, HEIGHT]);
  assert.deepEqual(await raw(await f.file(guide.url)), await raw(f.images.guide));
  const sourceBytes = await f.file(source.url);
  assert.deepEqual(await raw(sourceBytes), await raw(f.images.original));
  const sourceFromGuide = await f.call('/image/edit/sources', { promptId: guide.promptId, fileIndex: 0 });
  assert.equal(sourceFromGuide.status, 400, 'edge guides must not become an editable image source');
  assert.equal((await f.call('/image/edit/sources', { sourceId: guide.id })).status, 404);
  await f.file(guide.url.replace(f.environment.id, f.second.id), 404);
  const body = { sourceId: otherSource.id, maskDataUrl: dataUrl(f.images.mask), operation: 'modify', replacementPrompt: 'A blue robot',
    engine: 'native-inpaint', structureGuide: { mode: 'canny', guideId: guide.id, lowThreshold: .15, highThreshold: .65 } };
  const before = [f.uploads.length, f.posted.length];
  assert.equal((await f.call('/image/edit/generate', body)).status, 409);
  assert.deepEqual([f.uploads.length, f.posted.length], before);
  assert.equal((await f.call('/image/edit/generate', { ...body, sourceId: source.id,
    structureGuide: { ...body.structureGuide, highThreshold: .75 } })).status, 409);
  assert.deepEqual([f.uploads.length, f.posted.length], before);
  await f.restart();
  const restored = await f.call('/image/edit/jobs/' + guide.promptId);
  assert.deepEqual(restored.data.guide, Object.fromEntries(Object.entries(guide).filter(([key]) => key !== 'promptId')));
  assert.deepEqual(await f.file(source.url), sourceBytes);
});

test('all eight prepared maps import without inference and remain bound to target, map provenance and environment', async t => {
  const f = await fixture(t), original = await f.source();
  const small = await sharp({ create: { width: 192, height: 128, channels: 3, background: '#547ba9' } }).png().toBuffer();
  const imported = await f.source('Prepared control map.png', small);
  for (const mode of UNION_GUIDE_MODES) {
    const response = await f.call('/image/edit/guide', { sourceId: original.id, mode, guideSourceId: imported.id });
    assert.equal(response.status, 201, mode);
    const guide = response.data.guide;
    assert.equal(guide.mode, mode); assert.equal(guide.sourceId, original.id);
    assert.equal(guide.importedGuideSourceId, imported.id); assert.match(guide.importedGuideDigest, /^[0-9a-f]{64}$/);
    assert.equal(guide.extractor, 'imported'); assert.deepEqual([guide.width, guide.height], [WIDTH, HEIGHT]);
    assert.deepEqual(await raw(await f.file(guide.url)), await raw(await sharp(small).resize(WIDTH, HEIGHT, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer()));
    assert.equal((await f.call('/image/edit/guide', { sourceId: original.id, mode, guideSourceId: imported.id }, { environmentId: f.second.id })).status, 404);
  }
  assert.equal(f.uploads.length, 0); assert.equal(f.posted.length, 0, 'prepared map import does not run a Comfy model or download anything');
  assert.deepEqual(await raw(await f.file(original.url)), await raw(f.images.original));
});

test('grayscale is a true CPU luminance guide rather than a disguised Canny extractor', async t => {
  const f = await fixture(t), original = await f.source();
  const created = await f.call('/image/edit/guide', { sourceId: original.id, mode: 'grayscale' });
  assert.equal(created.status, 201); assert.equal(created.data.promptId, undefined);
  const guide = created.data.guide, bytes = await f.file(guide.url);
  assert.equal(guide.mode, 'grayscale'); assert.equal(guide.extractor, 'cpu-grayscale'); assert.equal(guide.sourceId, original.id);
  const expected = await sharp(f.images.original).flatten({ background: '#ffffff' }).grayscale().toColourspace('srgb').png().toBuffer();
  assert.deepEqual(await raw(bytes), await raw(expected));
  const rgb = await sharp(bytes).removeAlpha().raw().toBuffer();
  for (let offset = 0; offset < rgb.length; offset += 3) { assert.equal(rgb[offset], rgb[offset + 1]); assert.equal(rgb[offset], rgb[offset + 2]); }
  assert.equal(f.uploads.length, 0); assert.equal(f.posted.length, 0);
});

test('independent guided generation owns a whole-image output and never crops, masks or restores the source', async t => {
  const f = await fixture(t), original = await f.source();
  const before = await f.file(original.url);
  const guide = (await f.call('/image/edit/guide', { sourceId: original.id, mode: 'grayscale' })).data.guide;
  const body = { generationMode: 'guided', sourceId: original.id, engine: 'native-inpaint', operation: 'modify',
    replacementPrompt: 'A blue ceramic teapot beside a violet lake at sunrise.', structureGuide: { mode: 'grayscale', guideId: guide.id }, controlStrength: .75, seed: 37, steps: 8 };
  const created = await f.call('/image/edit/generate', body);
  assert.equal(created.status, 202); assert.equal(created.data.job.purpose, 'guided');
  assert.equal(created.data.settings.generationMode, 'guided'); assert.equal(created.data.settings.structureGuide.guideId, guide.id);
  assert.equal(created.data.settings.structureGuide.extractor, 'cpu-grayscale');
  assert.equal(f.uploads.length, 1); assert.equal(f.posted.length, 1);
  assert.deepEqual(await raw(f.uploads[0].buffer), await raw(await f.file(guide.url)), 'only the prepared control map is uploaded');
  const nodes = Object.values(f.posted[0].prompt), union = nodes.find(node => node.class_type === 'ZImageFunControlnet').inputs;
  assert.ok(union.image); assert.equal(union.inpaint_image, undefined); assert.equal(union.mask, undefined);
  assert.equal(nodes.find(node => node.class_type === 'TextEncodeQwenImage21').inputs.prompt, body.replacementPrompt);
  for (const forbidden of ['LoadImageMask', 'ImageCompositeMasked', 'JoinImageWithAlpha']) assert.equal(nodes.some(node => node.class_type === forbidden), false);
  const whole = withTextChunks(await sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: '#407de0' } }).png().toBuffer(),
    { prompt: JSON.stringify(f.posted[0].prompt), workflow: JSON.stringify(f.posted[0].extra_data.extra_pnginfo.workflow) });
  f.finish(created.data.promptId, 'guided', whole);
  const completed = await f.call('/image/edit/jobs/' + created.data.promptId);
  assert.equal(completed.status, 200); assert.equal(completed.data.status, 'complete'); assert.ok(completed.data.result?.id);
  assert.equal(completed.data.result.downloadUrl, completed.data.result.url);
  const pixels = await raw(await f.file(completed.data.result.url)), expected = await raw(whole);
  assert.deepEqual(pixels, expected, 'the entire result changes, including originally protected corners and source alpha');
  assert.deepEqual(textChunks(await f.file(completed.data.result.downloadUrl)), textChunks(whole));
  assert.deepEqual(await f.file(original.url), before);
  await f.restart();
  const restored = await f.call('/image/edit/jobs/' + created.data.promptId);
  assert.equal(restored.data.result.id, completed.data.result.id);
  assert.equal(restored.data.recipeId, 'qwen-image-2.1-union-guided');
  assert.equal(restored.data.settings.structureGuide.guideId, guide.id);
  assert.deepEqual(await f.file(original.url), before);
});

test('guided submission rejects mixed masked controls, stale guide method/source and foreign ownership before upload', async t => {
  const f = await fixture(t), original = await f.source(), other = await f.source('Another source.png');
  const guide = (await f.call('/image/edit/guide', { sourceId: original.id, mode: 'grayscale' })).data.guide;
  const body = { generationMode: 'guided', sourceId: original.id, engine: 'native-inpaint', operation: 'modify', replacementPrompt: 'A blue teapot.', structureGuide: { mode: 'grayscale', guideId: guide.id } };
  for (const patch of [{ maskId: 'unused-mask' }, { maskDataUrl: dataUrl(f.images.mask) }, { maskExpansion: 0 }, { feather: 0 },
    { contextPadding: null }, { referenceSourceId: other.id }, { scenePrompt: 'Local scene.' }, { operation: 'remove' }, { engine: 'reference-edit' },
    { replacementPrompt: '' }, { generationMode: 'unknown' }]) assert.equal((await f.call('/image/edit/generate', { ...body, ...patch })).status, 400);
  assert.equal((await f.call('/image/edit/generate', { ...body, sourceId: other.id })).status, 409);
  assert.equal((await f.call('/image/edit/generate', { ...body, structureGuide: { ...body.structureGuide, mode: 'depth' } })).status, 409);
  assert.equal((await f.call('/image/edit/generate', body, { environmentId: f.second.id })).status, 404);
  const maskedPreview = await f.call('/image/edit/prompt-assist/prepare', { engine: 'native-inpaint', operation: 'modify', replacementPrompt: body.replacementPrompt });
  assert.equal(maskedPreview.status, 200);
  assert.equal((await f.call('/image/edit/generate', { ...body, preparedId: maskedPreview.data.preparedId })).status, 409, 'a masked translation cannot authorize a whole-image prompt');
  assert.equal(f.uploads.length, 0); assert.equal(f.posted.length, 0);
});

test('extraction catalog distinguishes installed Lotus depth from a missing documented DWPose adapter', async t => {
  const f = await fixture(t, { depthGuide: true, poseGuide: true }), original = await f.source();
  const catalog = await f.call('/image/edit/catalog');
  assert.equal(catalog.status, 200); assert.equal(catalog.data.editing.nativeGuidedGeneration.available, true);
  const modes = catalog.data.structureGuide.modes;
  assert.equal(modes.find(item => item.mode === 'depth').available, true);
  assert.equal(modes.find(item => item.mode === 'pose').available, false);
  assert.equal(modes.find(item => item.mode === 'pose').reasonCode, 'missing_node');
  assert.ok(modes.every(item => item.importAvailable));
  for (const mode of ['pose', 'hed', 'lineart', 'mlsd', 'scribble']) {
    const response = await f.call('/image/edit/guide', { sourceId: original.id, mode });
    assert.equal(response.status, 409); assert.equal(response.data.error.code, 'structure_extractor_unavailable');
  }
  assert.equal(f.uploads.length, 0); assert.equal(f.posted.length, 0);
  const depth = await f.call('/image/edit/guide', { sourceId: original.id, mode: 'depth' });
  assert.equal(depth.status, 202); assert.equal(depth.data.job.purpose, 'guide');
  assert.equal(depth.data.settings.extractorModel, 'Lotus/lotus-depth-d-v1-1.safetensors');
  const types = Object.values(f.posted[0].prompt).map(node => node.class_type);
  assert.ok(types.includes('LotusConditioning')); assert.ok(types.includes('SamplerCustomAdvanced')); assert.ok(types.includes('ImageInvert'));
  assert.equal(types.includes('Canny'), false);
  f.finish(depth.data.promptId);
  const result = await f.call('/image/edit/jobs/' + depth.data.promptId);
  assert.equal(result.data.status, 'complete'); assert.equal(result.data.guide.mode, 'depth');
  assert.equal(result.data.guide.extractor, 'native-lotus-depth'); assert.equal(result.data.guide.extractorModel, depth.data.settings.extractorModel);
  f.schemas.CheckpointLoaderSimple.input.required.ckpt_name = ['COMBO', { options: ['SAM3/sam3.1_multiplex_fp16.safetensors', 'SDPose/sdpose_wholebody_fp16.safetensors'] }];
  const oldPose = await f.call('/image/edit/guide', { sourceId: original.id, mode: 'pose' });
  assert.equal(oldPose.status, 409, 'SDPose weights do not silently select a different map extractor');
  f.schemas.DWPreprocessor = imageEditFixture({ dwposeGuide: true }).schemas.DWPreprocessor;
  const pose = await f.call('/image/edit/guide', { sourceId: original.id, mode: 'pose' });
  assert.equal(pose.status, 202); assert.equal(pose.data.settings.extractor, 'aux-dwpose');
  assert.deepEqual(pose.data.settings.requiredModels, ['yolox_l.onnx', 'dw-ll_ucoco_384.onnx']);
  const extraction = Object.values(f.posted[1].prompt).find(node => node.class_type === 'DWPreprocessor');
  assert.equal(extraction.inputs.bbox_detector, 'yolox_l.onnx'); assert.equal(extraction.inputs.pose_estimator, 'dw-ll_ucoco_384.onnx');
  assert.equal(extraction.inputs.scale_stick_for_xinsr_cn, 'disable');
});

test('all five auxiliary HTTP guide jobs keep their actual map identity and source ownership', async t => {
  const f = await fixture(t, { dwposeGuide: true, auxGuides: true }), original = await f.source(), other = await f.source('Other immutable image.png');
  const catalog = (await f.call('/image/edit/catalog')).data.structureGuide.modes;
  for (const [mode, nodeType, extractor] of [['pose', 'DWPreprocessor', 'aux-dwpose'], ['hed', 'HEDPreprocessor', 'aux-hed'],
    ['lineart', 'LineArtPreprocessor', 'aux-lineart'], ['mlsd', 'M-LSDPreprocessor', 'aux-mlsd'], ['scribble', 'FakeScribblePreprocessor', 'aux-scribble-hed']]) {
    const capability = catalog.find(item => item.mode === mode);
    assert.equal(capability.available, true); assert.equal(capability.importAvailable, true);
    assert.equal(capability.modelProvisioning, 'extractor-managed'); assert.equal(capability.nodeType, nodeType);
    const created = await f.call('/image/edit/guide', { sourceId: original.id, mode });
    assert.equal(created.status, 202); assert.equal(created.data.job.purpose, 'guide');
    assert.equal(created.data.settings.extractor, extractor); assert.equal(created.data.settings.extractorNode, nodeType);
    const prompt = f.posted.at(-1).prompt, extraction = Object.values(prompt).find(node => node.class_type === nodeType);
    assert.equal(extraction.inputs.resolution, 512);
    const scale = Object.values(prompt).find(node => node.class_type === 'ImageScale');
    assert.deepEqual([scale.inputs.width, scale.inputs.height], [WIDTH, HEIGHT]);
    assert.equal(scale.inputs.upscale_method, ['pose', 'scribble'].includes(mode) ? 'nearest-exact' : 'lanczos');
    f.finish(created.data.promptId);
    const completed = await f.call('/image/edit/jobs/' + created.data.promptId);
    assert.equal(completed.data.status, 'complete');
    const guide = completed.data.guide;
    assert.equal(guide.mode, mode); assert.equal(guide.extractor, extractor); assert.equal(guide.sourceId, original.id);
    assert.deepEqual([guide.width, guide.height], [WIDTH, HEIGHT]);
    await f.file(guide.url.replace(f.environment.id, f.second.id), 404);
    const before = [f.uploads.length, f.posted.length];
    const mismatched = await f.call('/image/edit/generate', { generationMode: 'guided', sourceId: other.id, engine: 'native-inpaint', operation: 'modify',
      replacementPrompt: 'A blue kettle beside a stone wall.', structureGuide: { mode, guideId: guide.id } });
    assert.equal(mismatched.status, 409); assert.deepEqual([f.uploads.length, f.posted.length], before);
  }
});

test('region preview is source-bound, preserves exact zero controls and covers the effective mask halo', async t => {
  const f = await fixture(t), source = await f.source();
  const body = { sourceId: source.id, maskDataUrl: dataUrl(f.images.mask), operation: 'modify' };
  const zero = await f.call('/image/edit/region-preview', { ...body, maskExpansion: 0, feather: 0, contextPadding: 32 });
  assert.equal(zero.status, 200); assert.equal(zero.data.sourceId, source.id);
  assert.deepEqual(zero.data.controls, { maskExpansion: 0, feather: 0, contextPadding: 32 });
  assert.deepEqual(await mono(await f.file(zero.data.mask.url)), await mono(f.images.mask));
  assert.deepEqual([zero.data.mask.width, zero.data.mask.height], [WIDTH, HEIGHT]);
  const originalMask = await mono(f.images.mask);
  const expanded = await f.call('/image/edit/region-preview', { ...body, maskExpansion: 32, feather: 16, contextPadding: 32 });
  assert.equal(expanded.status, 200);
  const pixels = await mono(await f.file(expanded.data.mask.url)), crop = expanded.data.crop;
  assert.equal(pixels.length, originalMask.length);
  assert.ok(pixels.some((value, index) => originalMask[index] === 0 && value > 0), 'explicit expansion and feather grow the original selection');
  assert.ok(pixels.some(value => value > 0 && value < 255), 'feather produces a visible soft boundary');
  const grownRectangle = Buffer.alloc(WIDTH * HEIGHT);
  for (let y = 79; y < 161; y++) for (let x = 139; x < 217; x++) grownRectangle[y * WIDTH + x] = 255;
  const expected = await sharp(grownRectangle, { raw: { width: WIDTH, height: HEIGHT, channels: 1 } }).blur(16).extractChannel(0).raw().toBuffer();
  for (let index = 0; index < expected.length; index++) expected[index] = Math.max(expected[index], originalMask[index]);
  assert.ok(pixels.equals(expected), 'the effective mask grows by exactly 32px and is not truncated by smaller requested context padding');
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) if (pixels[y * WIDTH + x] !== 0) {
    assert.ok(x >= crop.x && x < crop.x + crop.width && y >= crop.y && y < crop.y + crop.height,
      'every affected pixel belongs to the generation crop');
  }
  assert.deepEqual(expanded.data.controls, { maskExpansion: 32, feather: 16, contextPadding: 32 });
  assert.ok(expanded.data.effectiveBounds.width > zero.data.effectiveBounds.width);
  const auto = await f.call('/image/edit/region-preview', body);
  assert.equal(auto.status, 200); assert.deepEqual(auto.data.controls, { maskExpansion: 3, feather: 1, contextPadding: null });
  assert.equal(f.uploads.length, 0); assert.equal(f.posted.length, 0, 'preview never runs a Comfy workflow');
});

test('malformed guide and region controls are rejected over HTTP before uploading or enqueueing', async t => {
  const f = await fixture(t), source = await f.source();
  for (const patch of [{ lowThreshold: -.1, highThreshold: .5 }, { lowThreshold: .8, highThreshold: .8 },
    { lowThreshold: .9, highThreshold: .2 }, { lowThreshold: .2, highThreshold: 1.1 },
    { lowThreshold: '.1', highThreshold: .5 }, { lowThreshold: null, highThreshold: .5 }]) {
    assert.equal((await f.call('/image/edit/guide', { sourceId: source.id, ...patch })).status, 400);
  }
  const body = { sourceId: source.id, maskDataUrl: dataUrl(f.images.mask), operation: 'modify' };
  for (const patch of [{ maskExpansion: -1 }, { maskExpansion: 33 }, { maskExpansion: 1.5 }, { maskExpansion: '3' },
    { feather: -1 }, { feather: 17 }, { feather: 1.5 }, { feather: null }, { contextPadding: 31 }, { contextPadding: 513 },
    { contextPadding: 32.5 }, { contextPadding: '32' }, { operation: 'unknown' }]) {
    assert.equal((await f.call('/image/edit/region-preview', { ...body, ...patch })).status, 400);
  }
  const wrongSize = await sharp({ create: { width: WIDTH - 1, height: HEIGHT, channels: 3, background: '#ffffff' } }).png().toBuffer();
  assert.equal((await f.call('/image/edit/region-preview', { ...body, maskDataUrl: dataUrl(wrongSize) })).status, 400);
  assert.equal((await f.call('/image/edit/region-preview', body, { environmentId: f.second.id })).status, 404);
  assert.equal(f.uploads.length, 0); assert.equal(f.posted.length, 0);
});

test('removal conflicts fail before upstream uploads or submissions and ordinary removal has an explicit empty target', async t => {
  const f = await fixture(t), source = await f.source();
  const body = { sourceId: source.id, maskDataUrl: dataUrl(f.images.mask), operation: 'remove', engine: 'native-inpaint' };
  const guide = await f.call('/image/edit/generate', { ...body,
    structureGuide: { mode: 'canny', guideId: 'stale-guide-not-even-looked-up', lowThreshold: .1, highThreshold: .2 } });
  assert.equal(guide.status, 409); assert.equal(guide.data.error.code, 'structure_guide_remove_conflict');
  for (const controlStrength of [0, -.1]) {
    const response = await f.call('/image/edit/generate', { ...body, controlStrength });
    assert.equal(response.status, 400); assert.equal(response.data.error.code, 'invalid_control_strength');
  }
  const fullMask = await sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: '#ffffff' } }).png().toBuffer();
  const full = await f.call('/image/edit/generate', { ...body, maskDataUrl: dataUrl(fullMask) });
  assert.equal(full.status, 409); assert.equal(full.data.error.code, 'removal_context_required');
  assert.equal(f.uploads.length, 0); assert.equal(f.posted.length, 0);
  const created = await f.call('/image/edit/generate', body);
  assert.equal(created.status, 202);
  const prompt = f.posted[0].prompt;
  assert.match(Object.values(prompt).find(node => node.class_type === 'TextEncodeQwenImage21').inputs.prompt, /empty, unoccupied/);
  const union = Object.values(prompt).find(node => node.class_type === 'ZImageFunControlnet');
  assert.equal(union.inputs.strength, 1); assert.equal(union.inputs.image, undefined);
  assert.ok(union.inputs.inpaint_image); assert.ok(union.inputs.mask);
});

test('guided native edit uploads the exact same source region, preserves guide provenance and restores outside pixels in Apply and Download', async t => {
  const f = await fixture(t), source = await f.source(), guide = await f.createGuide(source.id);
  const controls = { maskExpansion: 6, feather: 2, contextPadding: 48 };
  const preview = await f.call('/image/edit/region-preview', { sourceId: source.id, maskDataUrl: dataUrl(f.images.mask), operation: 'modify', ...controls });
  assert.equal(preview.status, 200);
  const uploadedBefore = f.uploads.length, postedBefore = f.posted.length;
  const created = await f.call('/image/edit/generate', { sourceId: source.id, maskDataUrl: dataUrl(f.images.mask), operation: 'modify',
    replacementPrompt: 'A blue ceramic robot', engine: 'native-inpaint', seed: 0, steps: 12, controlStrength: .7, ...controls,
    structureGuide: { mode: 'canny', guideId: guide.id, lowThreshold: guide.lowThreshold, highThreshold: guide.highThreshold } });
  assert.equal(created.status, 202); assert.equal(created.data.job.purpose, 'edit');
  const editJob = created.data.job, graph = f.posted[postedBefore].extra_data.extra_pnginfo.workflow;
  assert.equal(editJob.edit.sourceId, source.id); assert.ok(editJob.edit.effectiveMaskId);
  assert.equal(editJob.edit.guideId ?? editJob.edit.structureGuide?.guideId, guide.id);
  assert.deepEqual(editJob.edit.crop, preview.data.crop);
  assert.equal(created.data.settings.seed, 0); assert.equal(created.data.settings.steps, 12); assert.equal(created.data.settings.controlStrength, .7);
  for (const [key, value] of Object.entries(controls)) assert.equal(created.data.settings[key], value);
  assert.deepEqual(editJob.edit.controls, controls);
  assert.equal(created.data.settings.structureGuide.guideId, guide.id);
  assert.equal(created.data.settings.structureGuide.sourceId, source.id);
  assert.equal(graph.extra.awiw_composer.settings.structureGuide.guideId, guide.id);
  assert.equal(graph.extra.awiw_composer.settings.structureGuide.sourceId, source.id);
  assert.equal(graph.extra.awiw_composer.settings.structureGuide.mode, 'canny');
  assert.equal(graph.extra.awiw_composer.settings.structureGuide.lowThreshold, .15);
  assert.equal(graph.extra.awiw_composer.settings.structureGuide.highThreshold, .65);
  const prompt = f.posted[postedBefore].prompt, union = Object.values(prompt).find(node => node.class_type === 'ZImageFunControlnet');
  assert.equal(union.inputs.strength, .7); assert.ok(union.inputs.image); assert.ok(union.inputs.inpaint_image); assert.ok(union.inputs.mask);
  const guideNode = prompt[union.inputs.image[0]], guideName = guideNode.inputs.image.split('/').at(-1);
  const uploaded = f.uploads.slice(uploadedBefore), uploadedGuide = uploaded.find(image => image.name === guideName);
  assert.equal(uploaded.length, 4); assert.ok(uploadedGuide, 'the native guide socket points at a verified uploaded crop');
  const crop = preview.data.crop;
  assert.deepEqual(await raw(uploadedGuide.buffer), await raw(await sharp(f.images.guide)
    .extract({ left: crop.x, top: crop.y, width: crop.width, height: crop.height }).png().toBuffer()));
  const encoded = Object.values(prompt).find(node => node.class_type === 'TextEncodeQwenImage21');
  assert.deepEqual(Object.keys(encoded.inputs).filter(key => key.startsWith('images.')), [], 'structure guidance never becomes a vision reference');
  const candidateImage = await sharp({ create: { width: WIDTH, height: HEIGHT, channels: 4,
    background: { r: 240, g: 30, b: 60, alpha: 1 } } }).png().toBuffer();
  const provenance = { workflow: JSON.stringify(graph), prompt: JSON.stringify(prompt) };
  const candidate = withTextChunks(candidateImage, provenance);
  f.finish(created.data.promptId, 'edit', candidate);
  const completed = await f.call('/image/edit/jobs/' + created.data.promptId);
  assert.equal(completed.status, 200); assert.equal(completed.data.status, 'complete');
  const result = completed.data.result;
  assert.equal(result.downloadUrl, result.url, 'Apply and Download serve the same preserved image');
  const resultBytes = await f.file(result.url), downloaded = await f.file(result.downloadUrl);
  assert.deepEqual(downloaded, resultBytes);
  assert.deepEqual(textChunks(resultBytes), provenance, 'pixel restoration keeps the submitted native workflow and prompt metadata');
  const originalPixels = await raw(await f.file(source.url)), resultPixels = await raw(resultBytes);
  const effective = await mono(await f.file(preview.data.mask.url));
  let changed = false;
  for (let index = 0; index < effective.length; index++) {
    assert.equal(resultPixels[index * 4 + 3], originalPixels[index * 4 + 3], 'original alpha is retained at every pixel');
    if (effective[index] === 0) assert.deepEqual(resultPixels.subarray(index * 4, index * 4 + 3), originalPixels.subarray(index * 4, index * 4 + 3));
    else {
      assert.deepEqual(Array.from(resultPixels.subarray(index * 4, index * 4 + 3)), [240, 30, 60],
        'nonzero effective boundary pixels retain the generated color without a second feather blend');
      if (resultPixels[index * 4] !== originalPixels[index * 4]) changed = true;
    }
  }
  assert.ok(changed, 'selected generated pixels survive materialization without blending the boundary twice');
  await f.restart();
  const restored = await f.call('/image/edit/jobs/' + created.data.promptId);
  assert.equal(restored.data.result.id, result.id); assert.deepEqual(await f.file(restored.data.result.url), resultBytes);
  assert.equal(restored.data.edit.effectiveMaskId, editJob.edit.effectiveMaskId);
});

test('a canceled guide job cannot publish a stale guide artifact even if native history completes later', async t => {
  const f = await fixture(t), source = await f.source();
  const created = await f.call('/image/edit/guide', { sourceId: source.id, lowThreshold: .15, highThreshold: .65 });
  assert.equal(created.status, 202); assert.equal(created.data.job.purpose, 'guide');
  const stopped = await f.call('/cancel', { promptId: created.data.promptId });
  assert.ok([200, 202].includes(stopped.status));
  f.finish(created.data.promptId);
  const job = await f.call('/image/edit/jobs/' + created.data.promptId);
  assert.equal(job.status, 200); assert.equal(job.data.status, 'canceled');
  assert.equal(job.data.guide, undefined);
  assert.deepEqual(await raw(await f.file(source.url)), await raw(f.images.original));
});
