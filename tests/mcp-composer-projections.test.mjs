import assert from 'node:assert/strict';
import test from 'node:test';
import { composerCatalog } from '../mcp/composer-projections.mjs';
import { createComposerTools } from '../mcp/composer-tools.mjs';
import { inspectVideoCatalog, normalizeVideoSettings } from '../backend/comfy-video-workflow.mjs';
import { h3RefFixtureSchemas } from './helpers/comfy-video-h3-ref-fixture.mjs';

const environmentId = '258f887e-2d2d-4fb7-be11-aa5634495804';
const context = { composer: 'video', environmentId };
const capabilityFields = ['supportsCfg', 'supportsNegativePrompt', 'supportsLastFrame', 'supportsReferenceImages', 'supportsGuideImage', 'maxReferenceImages'];

test('video catalog preserves native input capabilities for Wan, LTX and both H3 modes', () => {
  const native = inspectVideoCatalog({ schemas: h3RefFixtureSchemas() });
  const projected = composerCatalog(native, context);
  assert.deepEqual(projected.recipes.map(row => row.id), native.recipes.map(row => row.id));
  for (const source of native.recipes) {
    const row = projected.recipes.find(item => item.id === source.id);
    for (const key of capabilityFields) assert.equal(row[key], source[key], `${source.id}.${key}`);
    assert.deepEqual(row.limits.frames, source.limits.frames, `${source.id} retains its frame lattice`);
    assert.deepEqual(row.limits.fps, source.limits.fps);
    assert.deepEqual(row.loraSupport, { available: source.loraSupport.available, clip: source.loraSupport.clip, phases: source.loraSupport.phases });
    assert.deepEqual(row.guideImageSupport, { available: source.guideImageSupport.available });
    if (source.family === 'h3') {
      assert.equal(row.supportsNegativePrompt, false);
      assert.equal(row.supportsCfg, false);
      assert.equal(row.limits.cfg.min, 1);
      assert.equal(row.limits.cfg.max, 1);
    } else {
      assert.equal(row.supportsNegativePrompt, true);
      assert.equal(row.supportsCfg, true);
    }
  }
  assert.equal(projected.recipes.find(row => row.id === 'minimax-h3').supportsLastFrame, true);
  const ref = projected.recipes.find(row => row.id === 'minimax-h3-ref2va');
  assert.equal(ref.supportsReferenceImages, true);
  assert.equal(ref.maxReferenceImages, 9);
  assert.equal(ref.supportsLastFrame, false);
  assert.equal(ref.supportsGuideImage, true);
});

test('H3 243 frames are valid; advertised unsupported negative input is rejected by native normalization', () => {
  const schemas = h3RefFixtureSchemas();
  const projected = composerCatalog(inspectVideoCatalog({ schemas }), context);
  const recipe = projected.recipes.find(row => row.id === 'minimax-h3');
  const settings = { ...recipe.defaults, mode: 'image', sourceId: 'fixture_source', width: 768, height: 768, frames: 243, fps: 24,
    generateAudio: false, prompt: 'A resting cat blinks and turns toward the window.' };
  assert.equal(recipe.supportsNegativePrompt, false);
  assert.equal((settings.frames - recipe.limits.frames.offset) % recipe.limits.frames.step, 0);
  assert.equal(normalizeVideoSettings(settings, schemas).frames, 243);
  assert.throws(() => normalizeVideoSettings({ ...settings, negativePrompt: 'flicker, duplicate subject' }, schemas),
    error => error.code === 'invalid_video_prompt' && /single prompt; negative guidance is not supported/.test(error.message));
});

test('HTTP catalog tool retains native capabilities after owner and MCP projections', async () => {
  const native = inspectVideoCatalog({ schemas: h3RefFixtureSchemas() });
  const ownerCatalog = composerCatalog(native, context);
  const calls = [];
  const tools = createComposerTools({ request: async request => { calls.push(request); return ownerCatalog; } });
  const result = await tools.find(tool => tool.name === 'awiw_video_catalog').execute({ environmentId });
  assert.deepEqual(result, ownerCatalog);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, '/api/mcp-composers/video/catalog');
  assert.deepEqual(calls[0].query, { environmentId });
  assert.ok(!calls[0].method || calls[0].method === 'GET');
  assert.equal(result.recipes.find(row => row.id === 'minimax-h3').supportsNegativePrompt, false);
});

test('capability projection omits absent values and private provider fields without inventing support', () => {
  const native = { recipes: [{ id: 'future', available: true, supportsCfg: false, supportsNegativePrompt: 'false',
    supportsGuideImage: undefined, maxReferenceImages: Infinity, privatePath: 'C:\\PRIVATE',
    loraSupport: { available: true, clip: false, phases: ['both'], reason: 'C:\\PRIVATE', graph: { secret: true } },
    guideImageSupport: { available: false, reason: 'C:\\PRIVATE' } }] };
  const result = composerCatalog(native, context), row = result.recipes[0];
  assert.equal(row.supportsCfg, false);
  for (const key of ['supportsNegativePrompt', 'supportsGuideImage', 'supportsReferenceImages', 'maxReferenceImages']) assert.equal(key in row, false);
  assert.deepEqual(row.loraSupport, { available: true, clip: false, phases: ['both'] });
  assert.deepEqual(row.guideImageSupport, { available: false });
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  assert.equal(JSON.stringify(result).includes('secret'), false);
  assert.equal('loraSupport' in composerCatalog({ recipes: [{ id: 'basic' }] }, context).recipes[0], false);
});
