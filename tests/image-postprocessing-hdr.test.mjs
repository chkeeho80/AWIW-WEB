import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import sharp from 'sharp';
import { imageHdrWorkflow, createComfyImageHdr } from '../backend/comfy-image-hdr.mjs';
import { createImagePostprocessingHdr } from '../backend/image-postprocessing-hdr.mjs';
import { createImagePostprocessingService } from '../backend/image-postprocessing.mjs';

const schemas = {
  ImageSDRToHDR: { ImageSDRToHDR: {} }, ImageColorSpace: { ImageColorSpace: {} },
  SaveImageAdvanced: { SaveImageAdvanced: { input: { required: { format: ['DYNAMICCOMBO', { options: [{ key: 'avif' }] }] } } } }
};
function transport(options = {}) {
  const calls = [], job = { workflow: null }, item = { id: 'environment-fixture' }; let polls = 0;
  const converter = createComfyImageHdr({ getEnvironment(id) { calls.push(['environment', id]); return item; },
    async request(environment, route, request = {}) {
      assert.equal(environment, item); calls.push([route, request]);
      if (route.startsWith('object_info/')) return options.noNodes ? {} : schemas[route.split('/')[1]];
      if (route === 'upload/image') {
        assert.equal(request.method, 'POST'); assert.equal(request.formData.get('overwrite'), 'false'); assert.equal(request.formData.get('subfolder'), 'awiw_postprocessing');
        return options.upload || { name: 'source.png', subfolder: 'awiw_postprocessing' };
      }
      if (route === 'history/prompt-fixture') {
        polls++; if (options.pendingFirst && polls === 1) return {};
        const prefix = job.workflow['3'].inputs.filename_prefix.replace(/\/HDR$/, '');
        const record = { status: { completed: true }, outputs: {
          '3': { images: [{ filename: 'HDR_00001_.avif', type: 'output', subfolder: prefix }] },
          '5': { images: [{ filename: 'SDR-preview_00001_.png', type: 'output', subfolder: prefix }] }
        } };
        options.mutateHistory?.(record); return { 'prompt-fixture': record };
      }
      if (route.startsWith('view?')) { assert.equal(request.binary, true); assert.equal(request.maxBytes, 64 * 1024 * 1024); return { buffer: Buffer.from(route.includes('.avif') ? 'HDR bytes' : 'SDR bytes') }; }
      throw Error('Unexpected request: ' + route);
    }, async submit(environment, value) { assert.equal(environment, item); calls.push(['submit', value]); job.workflow = value.workflow; return { prompt_id: 'prompt-fixture' }; },
    async refreshHistory(environment, promptId) { calls.push(['refresh', promptId]); },
    async wait() { calls.push(['wait']); }, isBusy: options.isBusy || (() => false), timeoutMs: 20
  });
  return { converter, calls, job };
}

test('HDR graph uses official Lottes conversion, explicit 10-bit HLG AVIF, and an SDR color-managed preview', () => {
  const graph = imageHdrWorkflow({ image: 'input.png', prefix: 'proof', targetNits: 800 });
  assert.equal(graph['2'].class_type, 'ImageSDRToHDR'); assert.equal(graph['2'].inputs.algorithm, 'lottes'); assert.equal(graph['2'].inputs['algorithm.target_luminance'], 800);
  assert.deepEqual(graph['3'].inputs, { images: ['2', 0], filename_prefix: 'proof/HDR', format: 'avif', 'format.bit_depth': '10-bit YUV420', 'format.input_color_space': 'HDR', 'format.crf': 18, 'format.save_mode': 'still images' });
  assert.deepEqual(graph['4'].inputs, { image: ['2', 0], source: 'HDR', destination: 'sRGB' }); assert.equal(graph['5'].class_type, 'SaveImage');
  for (const targetNits of [99, 2001, NaN, '650']) assert.throws(() => imageHdrWorkflow({ image: 'input.png', prefix: 'proof', targetNits }), error => error.statusCode === 400);
});

test('missing execution environment and unsupported HDR nodes give unavailable capabilities without submitting work', async () => {
  const f = transport({ noNodes: true });
  assert.equal((await f.converter.capabilities('')).available, false);
  assert.equal((await f.converter.capabilities('environment-fixture')).available, false);
  await assert.rejects(f.converter.convert('environment-fixture', { buffer: Buffer.from('PNG') }), error => error.statusCode === 503);
  assert.equal(f.calls.some(([route]) => route === 'submit' || route === 'upload/image'), false);
});

test('HDR conversion tracks upload, admission, history completion, guarded outputs and final history refresh', async () => {
  const f = transport({ pendingFirst: true }), signal = new AbortController().signal, executionBinding = { environmentId: 'environment-fixture', revision: 'v1' };
  const result = await f.converter.convert('environment-fixture', { buffer: Buffer.from('PNG bytes'), targetNits: 700, executionBinding, signal });
  assert.equal(result.buffer.toString(), 'HDR bytes'); assert.equal(result.preview.toString(), 'SDR bytes'); assert.equal(result.promptId, 'prompt-fixture');
  assert.equal(result.targetNits, 700); assert.equal(result.environmentId, 'environment-fixture');
  assert.equal(f.job.workflow['1'].inputs.image, 'awiw_postprocessing/source.png');
  const submitted = f.calls.find(([route]) => route === 'submit')[1]; assert.deepEqual(submitted.executionBinding, executionBinding);
  assert.equal(f.calls.filter(([route]) => route === 'history/prompt-fixture').length, 2);
  assert.equal(f.calls.at(-1)[0], 'refresh'); assert.equal(f.converter.busy('environment-fixture'), false);
});

test('HDR conversion rejects unsafe uploads, mismatched outputs and busy operations', async () => {
  for (const upload of [{ name: '../source.png', subfolder: 'safe' }, { name: 'nested/source.png', subfolder: 'safe' }, { name: 'source.png', subfolder: '../elsewhere' }, { name: 'source.png', subfolder: 'a/../b' }]) {
    const f = transport({ upload }); await assert.rejects(f.converter.convert('environment-fixture', { buffer: Buffer.from('PNG') }), error => error.statusCode === 502); assert.equal(f.calls.some(([route]) => route === 'submit'), false);
  }
  for (const mutateHistory of [record => { record.outputs['3'].images[0].subfolder = 'unrelated'; }, record => { record.outputs['5'].images[0].filename = '../preview.png'; }, record => { record.outputs['3'].images[0].type = 'input'; }]) {
    const f = transport({ mutateHistory }); await assert.rejects(f.converter.convert('environment-fixture', { buffer: Buffer.from('PNG') }), error => error.statusCode === 502); assert.equal(f.calls.at(-1)[0], 'refresh');
  }
  const busy = transport({ isBusy: () => true }); await assert.rejects(busy.converter.convert('environment-fixture', { buffer: Buffer.from('PNG') }), error => error.statusCode === 409);
  assert.equal(busy.calls.length, 0);
});

test('HDR admission remains exclusive while checking busy state asynchronously, and execution failures refresh tracked history', async () => {
  let release; const gate = new Promise(done => { release = done; }), f = transport({ isBusy: () => gate });
  const first = f.converter.convert('environment-fixture', { buffer: Buffer.from('PNG') });
  const second = f.converter.convert('environment-fixture', { buffer: Buffer.from('PNG') });
  release(false); const outcomes = await Promise.allSettled([first, second]);
  assert.equal(outcomes.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(outcomes.find(row => row.status === 'rejected').reason.statusCode, 409);
  const failed = transport({ mutateHistory(record) { record.status = { status_str: 'error', messages: [['execution_error', { exception_message: 'Fixture export failure' }]] }; } });
  await assert.rejects(failed.converter.convert('environment-fixture', { buffer: Buffer.from('PNG') }), error => error.statusCode === 422 && /Fixture export failure/.test(error.message));
  assert.equal(failed.calls.at(-1)[0], 'refresh'); assert.equal(failed.converter.busy('environment-fixture'), false);
});

async function hdrServiceFixture(t, { wrongDimensions = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-hdr-post-')), calls = [], width = 4, height = 4;
  const sourceBuffer = await sharp({ create: { width, height, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  const source = { name: 'Edited.png', generationText: { parameters: 'Original prompt\nSeed: 25' } };
  const looked = { buffer: sourceBuffer, width, height, source, postprocessing: { schemaVersion: 1, lut: { id: 'look', digest: 'test-digest', strength: .7 }, sourceAssetId: 'original' } };
  const service = await createImagePostprocessingHdr({ outputDirectory: join(directory, 'output'),
    postprocessing: { async render(body) { calls.push(['render', body]); return looked; } },
    hdr: { async capabilities() { return { available: true }; }, async convert(environmentId, value) {
      calls.push(['convert', environmentId, value]); const size = wrongDimensions ? 2 : width;
      const buffer = await sharp({ create: { width: size, height, channels: 3, background: '#338899' } }).avif({ bitdepth: 10 }).toBuffer();
      const preview = await sharp({ create: { width, height, channels: 3, background: '#338899' } }).png().toBuffer();
      return { buffer, preview, targetNits: value.targetNits, environmentId, promptId: 'hdr-job' };
    } },
    async indexImageAsset(filename, options) { calls.push(['index', filename, options]); return { assetId: 'image_hdr-test', path: filename }; }
  });
  t.after(async () => { await service.close(); const child = relative(tmpdir(), resolve(directory)); assert.ok(child.startsWith('awiw-hdr-post-') && !child.includes(sep)); await rm(directory, { recursive: true, force: true }); });
  return { service, calls, looked };
}

test('HDR saving uses the same rendered LUT pixels, explicitly flattens the chosen background, and indexes a private SDR preview', async t => {
  const f = await hdrServiceFixture(t), executionBinding = { revision: 'selection-v1' };
  const body = { sourceId: 'source-fixture', lutId: 'look', lutStrength: .7, environmentId: 'environment-fixture', hdrBackground: '#123456', targetNits: 700, executionBinding };
  const result = await f.service.handle({ path: '/api/image-postprocessing/hdr', method: 'POST', body });
  assert.equal(result.status, 201); assert.deepEqual(f.calls[0], ['render', body]);
  const convertedInput = f.calls.find(([action]) => action === 'convert')[2];
  assert.equal((await sharp(convertedInput.buffer).metadata()).hasAlpha, false);
  assert.deepEqual([...await sharp(convertedInput.buffer).raw().toBuffer()].slice(0, 3), [18, 52, 86]);
  assert.deepEqual(convertedInput.executionBinding, executionBinding);
  const indexed = f.calls.find(([action]) => action === 'index'), options = indexed[2];
  assert.equal(options.postprocessing.lut.digest, 'test-digest'); assert.equal(options.postprocessing.targetNits, 700);
  assert.equal(options.postprocessing.hdrBackground, '#123456'); assert.equal(options.postprocessing.bitDepth, 10);
  assert.equal(relative(options.outputRoot, options.previewPath).split(sep)[0], '.awiw-image-previews');
  assert.equal((await sharp(await readFile(indexed[1])).metadata()).bitsPerSample, 10);
  assert.equal((await sharp(await readFile(options.previewPath)).metadata()).format, 'png');
  assert.equal(result.data.url, '/api/gallery/images/image_hdr-test/file');
});

test('HDR save rejects a different-size output or invalid background before gallery registration', async t => {
  const mismatch = await hdrServiceFixture(t, { wrongDimensions: true });
  await assert.rejects(mismatch.service.handle({ path: '/api/image-postprocessing/hdr', method: 'POST', body: { environmentId: 'environment-fixture' } }), error => error.statusCode === 502);
  assert.equal(mismatch.calls.some(([action]) => action === 'index'), false);
  const invalid = await hdrServiceFixture(t);
  await assert.rejects(invalid.service.handle({ path: '/api/image-postprocessing/hdr', method: 'POST', body: { environmentId: 'environment-fixture', hdrBackground: 'url(http://example)' } }), error => error.statusCode === 400);
  assert.equal(invalid.calls.some(([action]) => action === 'convert'), false);
});

test('ordinary PNG preview and saving use no Comfy execution or HDR conversion', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-png-no-comfy-')); let indexed = 0;
  const service = await createImagePostprocessingService({ directory: join(directory, 'store'), outputDirectory: join(directory, 'output'), indexImageAsset: async filename => { indexed++; return { assetId: 'image_plain', path: filename }; } });
  t.after(async () => { await service.close(); assert.ok(relative(tmpdir(), directory).startsWith('awiw-png-no-comfy-')); await rm(directory, { recursive: true, force: true }); });
  const image = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#369' } }).png().toBuffer();
  const source = await service.createSource({ dataUrl: 'data:image/png;base64,' + image.toString('base64') });
  const preview = await service.preview({ sourceId: source.id }); assert.match(preview.dataUrl, /^data:image\/png;base64,/);
  assert.equal((await service.save({ sourceId: source.id })).postprocessing.colorSpace, 'srgb'); assert.equal(indexed, 1);
});
