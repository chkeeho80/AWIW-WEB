import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import sharp from 'sharp';
import { createImagePostprocessingService, embedPostprocessingMetadata, decodePostprocessingImage } from '../backend/image-postprocessing.mjs';
import { parseCubeLut } from '../backend/image-postprocessing-lut.mjs';
import { readImageMetadata } from '../backend/gallery-metadata.mjs';

const dataUrl = buffer => 'data:image/png;base64,' + buffer.toString('base64');
const hash = buffer => createHash('sha256').update(buffer).digest('hex');
const cube = (invert = false) => `TITLE "${invert ? 'Negative' : 'Identity'}"\nLUT_3D_SIZE 2\n${Array.from({ length: 8 }, (_, index) => [index & 1, index >> 1 & 1, index >> 2 & 1].map(n => invert ? 1 - n : n).join(' ')).join('\n')}\n`;
const metadata = buffer => readImageMetadata({ async read(target, offset, length, position) { return { bytesRead: buffer.copy(target, offset, position, position + length) }; } }, buffer.length);
async function fixture(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-postprocess-')), originals = new Map(), outputs = new Map();
  const service = await createImagePostprocessingService({ directory: join(directory, 'store'), outputDirectory: join(directory, 'outputs'),
    readGalleryImage: async id => { const value = originals.get(id) || outputs.get(id); if (!value) throw Object.assign(Error('Missing image'), { statusCode: 404 }); return value; },
    indexImageAsset: async filename => { const assetId = 'image_' + randomUUID(); outputs.set(assetId, { name: filename.split(/[\\/]/).at(-1), buffer: await readFile(filename) }); return { assetId, path: filename }; }, ...options });
  t.after(async () => { await service.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  return { service, directory, originals, outputs };
}

test('CUBE parser accepts real 3D tables and rewrites only validated numeric content', () => {
  const result = parseCubeLut(cube(), 'My look.cube');
  assert.equal(result.size, 2); assert.equal(result.title, 'Identity'); assert.match(result.digest, /^[a-f0-9]{64}$/);
  assert.match(result.content, /^LUT_3D_SIZE 2\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n/);
  assert.equal(parseCubeLut(cube().replace('0 0 0', '0e0 .0 -0.0')).digest, result.digest);
});

test('CUBE parser rejects incomplete tables, 1D tables, invalid domains and filter/code injection', () => {
  for (const value of [cube().replace('LUT_3D_SIZE 2', 'LUT_3D_SIZE 1'), cube().replace('LUT_3D_SIZE 2', 'LUT_3D_SIZE 66'), cube().replace('LUT_3D_SIZE 2', 'LUT_1D_SIZE 2'), cube().replace('0 0 0', 'NaN 0 0'), cube().replace('0 0 0', "0 0 0;movie=http://bad/"), cube().trim().split('\n').slice(0, -1).join('\n'), cube() + '1 1 1', cube().replace('LUT_3D_SIZE 2', 'LUT_3D_SIZE 2\nDOMAIN_MIN 1 1 1\nDOMAIN_MAX 0 0 0')]) assert.throws(() => parseCubeLut(value), error => error.statusCode === 400);
});

test('data URL decoder rejects non-images, paths and noncanonical base64', () => {
  for (const value of ['http://example/image.png', 'file:///image.png', 'data:text/html;base64,PHNjcmlwdD4=', 'data:image/png;base64,YR==', 'data:image/png;base64,']) assert.throws(() => decodePostprocessingImage(value));
  assert.throws(() => decodePostprocessingImage('data:image/png;base64,' + Buffer.alloc(20).toString('base64'), 10), error => error.statusCode === 413);
});

test('original source remains unchanged; cropped/color-adjusted result saves as a new Asset and can be reopened', async t => {
  const { service, originals, outputs } = await fixture(t), assetId = 'image_' + randomUUID();
  const pixels = await sharp({ create: { width: 12, height: 8, channels: 4, background: { r: 48, g: 96, b: 160, alpha: .5 } } }).png().toBuffer();
  const nativeArchive = { schema_version: 1, fields: { positive: 'Original generation prompt', seed: 12 } };
  const original = embedPostprocessingMetadata(pixels, { parameters: 'Original generation prompt\nSteps: 4, Seed: 12', anythingwhatiwant_generation_archive: nativeArchive });
  originals.set(assetId, { buffer: original, name: 'Original.png' }); const originalHash = hash(original);
  const source = await service.createSource({ assetId });
  assert.equal(source.originalAssetId, assetId); assert.equal(source.width, 12); assert.equal(source.height, 8);
  assert.equal(service.getSource(source.id).url, source.url);
  const edited = await sharp(pixels).extract({ left: 2, top: 2, width: 6, height: 4 }).modulate({ brightness: 1.2 }).png().toBuffer();
  const designState = { crop: { x: 2, y: 2, width: 6, height: 4 }, adjustments: { brightness: 1.2 } };
  const saved = await service.save({ sourceId: source.id, dataUrl: dataUrl(edited), designState });
  assert.notEqual(saved.assetId, assetId); assert.equal(saved.width, 6); assert.equal(saved.height, 4);
  assert.equal(hash(originals.get(assetId).buffer), originalHash); assert.match(saved.path, /edited-[a-f0-9-]+\.png$/);
  const savedMetadata = await metadata(outputs.get(saved.assetId).buffer);
  assert.equal(savedMetadata.raw.anythingwhatiwant_generation_archive, JSON.stringify(nativeArchive));
  const provenance = JSON.parse(savedMetadata.raw.awiw_postprocessing);
  assert.equal(provenance.originalAssetId, assetId); assert.deepEqual(provenance.designState, designState);
  const reopened = await service.createSource({ assetId: saved.assetId });
  assert.equal(reopened.originalAssetId, assetId); assert.equal(reopened.sourceAssetId, saved.assetId);
  assert.equal(reopened.width, 6); assert.equal(reopened.previousPostprocessing.sourceId, source.id);
  assert.equal(hash((await service.readSource(reopened.id)).buffer), hash((await sharp(edited).toColourspace('srgb').png().toBuffer())));
});

test('FFmpeg LUT preview and saved pixels match exactly and preserve alpha and selected strength', async t => {
  const { service, outputs } = await fixture(t);
  const image = await sharp({ create: { width: 3, height: 2, channels: 4, background: { r: 48, g: 96, b: 160, alpha: .5 } } }).png().toBuffer();
  const source = await service.createSource({ dataUrl: dataUrl(image), name: 'Alpha.png' });
  const lut = await service.addLut({ name: 'Invert.cube', content: cube(true) });
  assert.equal((await service.addLut({ name: 'Duplicate.cube', content: cube(true) })).id, lut.id);
  const request = { sourceId: source.id, dataUrl: dataUrl(image), lutId: lut.id, lutStrength: .5 };
  const preview = await service.preview(request), saved = await service.save(request);
  const previewPixels = await sharp(decodePostprocessingImage(preview.dataUrl)).ensureAlpha().raw().toBuffer();
  const savedPixels = await sharp(outputs.get(saved.assetId).buffer).ensureAlpha().raw().toBuffer();
  assert.deepEqual(previewPixels, savedPixels);
  assert.ok([...savedPixels.subarray(0, 3)].every(value => value >= 127 && value <= 128), '8-bit FFmpeg interpolation differs from ideal float values by at most one level');
  assert.equal(savedPixels[3], 128);
  assert.equal(saved.postprocessing.lut.digest, lut.digest); assert.equal(saved.postprocessing.lut.strength, .5);
  const sourcePixels = await sharp(image).ensureAlpha().raw().toBuffer();
  const bypassed = await service.preview({ ...request, lutStrength: 0 });
  assert.deepEqual(await sharp(decodePostprocessingImage(bypassed.dataUrl)).ensureAlpha().raw().toBuffer(), sourcePixels);
});

const unchangedDesign = source => ({
  imgSrc: source.url, finetunes: [], finetunesProps: {}, filter: null,
  adjustments: { crop: { ratio: null, ratioTitleKey: null, width: 759.64253, height: 427.47944, x: 0, y: 0 }, rotation: 0, isFlippedX: false, isFlippedY: false },
  annotations: {}, resize: {}, shownImageDimensions: { width: 759.6425253378379, height: 427.47944391634985, scaledBy: .6343585996146947 },
});
const rgbaPixels = buffer => sharp(buffer).ensureAlpha().raw().toBuffer();

test('reopening a cropped, color-adjusted and LUT-baked Asset preserves its exact pixels on an unchanged save', async t => {
  const { service, originals, outputs } = await fixture(t), originalId = 'image_' + randomUUID();
  const pixels = Buffer.from(Array.from({ length: 16 * 12 * 4 }, (_, n) => n % 4 === 3 ? 80 + n % 176 : (n * 37) % 256));
  const original = await sharp(pixels, { raw: { width: 16, height: 12, channels: 4 } }).png().toBuffer();
  originals.set(originalId, { buffer: original, name: 'Pattern.png' });
  const source = await service.createSource({ assetId: originalId });
  const edited = await sharp(original).extract({ left: 3, top: 2, width: 8, height: 6 }).modulate({ brightness: 1.12 }).png().toBuffer();
  const lut = await service.addLut({ content: cube(true) });
  const first = await service.save({ sourceId: source.id, dataUrl: dataUrl(edited), designState: { adjustments: { crop: { x: 3, y: 2, width: 8, height: 6 } }, finetunes: ['Brighten'] }, lutId: lut.id, lutStrength: .35 });
  const baked = outputs.get(first.assetId).buffer, bakedPixels = await rgbaPixels(baked);
  const reopened = await service.createSource({ assetId: first.assetId });
  assert.deepEqual(await rgbaPixels((await service.readSource(reopened.id)).buffer), bakedPixels);
  // Simulate a different browser/preview-canvas export without changing any
  // authored operation. It must not become the next saved source of truth.
  const canvasExport = await sharp({ create: { width: 8, height: 6, channels: 4, background: '#173b5d' } }).png().toBuffer();
  const second = await service.save({ sourceId: reopened.id, dataUrl: dataUrl(canvasExport), designState: unchangedDesign(reopened) });
  assert.equal(second.width, 8); assert.equal(second.height, 6);
  assert.deepEqual(await rgbaPixels(outputs.get(second.assetId).buffer), bakedPixels);
  assert.equal(second.postprocessing.lut, null);
  assert.equal(second.postprocessing.sourceAssetId, first.assetId);
  assert.equal(second.postprocessing.originalAssetId, originalId);
  const again = await service.createSource({ assetId: second.assetId });
  const third = await service.save({ sourceId: again.id, dataUrl: dataUrl(canvasExport), designState: unchangedDesign(again) });
  assert.deepEqual(await rgbaPixels(outputs.get(third.assetId).buffer), bakedPixels);
  assert.equal(hash(originals.get(originalId).buffer), hash(original));
  // A newly selected LUT remains an explicit new operation, applied once to
  // the baked source rather than once to the already re-rendered canvas.
  const expected = await service.preview({ sourceId: reopened.id, lutId: lut.id, lutStrength: .2 });
  const looked = await service.save({ sourceId: reopened.id, dataUrl: dataUrl(canvasExport), designState: unchangedDesign(reopened), lutId: lut.id, lutStrength: .2 });
  assert.deepEqual(await rgbaPixels(outputs.get(looked.assetId).buffer), await rgbaPixels(decodePostprocessingImage(expected.dataUrl)));
});

test('only a known empty design can bypass the rendered PNG; authored edits and unknown operations keep their pixels', async t => {
  const { service } = await fixture(t);
  const original = await sharp({ create: { width: 8, height: 6, channels: 4, background: '#123456' } }).png().toBuffer();
  const rendered = await sharp({ create: { width: 8, height: 6, channels: 4, background: '#cba987' } }).png().toBuffer();
  const source = await service.createSource({ dataUrl: dataUrl(original) }), expected = await rgbaPixels(rendered);
  const changes = [
    state => { state.adjustments.crop.x = .01; },
    state => { state.adjustments.crop.width -= .01; },
    state => { state.adjustments.crop.ratio = 'ellipse'; },
    state => { state.adjustments.rotation = 90; },
    state => { state.adjustments.isFlippedX = true; },
    state => { state.resize = { width: 8, height: 6 }; },
    state => { state.finetunes = ['Brighten']; state.finetunesProps = { brightness: .12 }; },
    state => { state.filter = 'Clarendon'; },
    state => { state.annotations = { text: { text: 'Caption' } }; },
    state => { state.adjustments.crop.futureMask = true; },
    state => { state.futureEffect = true; },
    state => { state.imgSrc = '/api/image-postprocessing/sources/post_other/file'; },
  ];
  for (const change of changes) {
    const state = unchangedDesign(source); change(state);
    const result = await service.render({ sourceId: source.id, dataUrl: dataUrl(rendered), designState: state });
    assert.deepEqual(await rgbaPixels(result.buffer), expected);
  }
  const empty = unchangedDesign(source); empty.adjustments.crop.width = null; empty.adjustments.crop.height = null;
  const result = await service.render({ sourceId: source.id, dataUrl: dataUrl(rendered), designState: empty });
  assert.deepEqual(await rgbaPixels(result.buffer), await rgbaPixels(original));
});

test('persisted source and LUT remain available after restarting the service', async t => {
  const { service, directory } = await fixture(t);
  const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#369' } }).png().toBuffer();
  const source = await service.createSource({ dataUrl: dataUrl(image) }), lut = await service.addLut({ content: cube() });
  await service.close();
  const resumed = await createImagePostprocessingService({ directory: join(directory, 'store'), outputDirectory: join(directory, 'outputs') });
  try {
    assert.equal(resumed.getSource(source.id).width, 2);
    assert.equal((await resumed.handle({ pathname: '/api/image-postprocessing/luts', method: 'GET' })).data.items[0].id, lut.id);
    assert.equal((await resumed.openSource(source.id)).mime, 'image/png');
  } finally { await resumed.close(); }
});

test('sources and LUTs use opaque identities and changed source files are never consumed', async t => {
  const { service, directory } = await fixture(t);
  const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#369' } }).png().toBuffer();
  await assert.rejects(service.createSource({ assetId: '../../secret' }), error => error.statusCode === 400);
  await assert.rejects(service.createSource({ dataUrl: dataUrl(Buffer.from('<svg/>')) }), error => error.statusCode === 400);
  const source = await service.createSource({ dataUrl: dataUrl(image) });
  await assert.rejects(service.preview({ sourceId: source.id, lutId: '../Look.cube' }), error => error.statusCode === 404);
  await writeFile(join(directory, 'store', source.id + '.png'), Buffer.alloc(image.length, 3));
  await assert.rejects(service.openSource(source.id), error => error.statusCode === 409);
});

test('trusted Gallery HDR provenance keeps the first original identity while arbitrary embedded claims do not', async t => {
  const { service, originals } = await fixture(t), firstId = 'image_' + randomUUID(), hdrId = 'image_' + randomUUID(), untrustedId = 'image_' + randomUUID();
  const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#369' } }).png().toBuffer();
  const provenance = { originalAssetId: firstId, sourceId: 'post_' + randomUUID(), operation: 'sdr-to-hdr' };
  originals.set(hdrId, { buffer: image, name: 'Hdr.avif', postprocessing: provenance });
  const trusted = await service.createSource({ assetId: hdrId });
  assert.equal(trusted.originalAssetId, firstId); assert.equal(trusted.sourceAssetId, hdrId);
  originals.set(untrustedId, { buffer: embedPostprocessingMetadata(image, { awiw_postprocessing: provenance }), name: 'Untrusted.png' });
  const untrusted = await service.createSource({ assetId: untrustedId });
  assert.equal(untrusted.originalAssetId, untrustedId); assert.equal(untrusted.sourceAssetId, untrustedId);
});
