import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyVideoService } from '../backend/comfy-video-service.mjs';
import { compileVideoWorkflow, filterVideoModelInputs, inspectVideoCatalog } from '../backend/comfy-video-workflow.mjs';
import { h3FixtureChoices } from './helpers/comfy-video-h3-fixture.mjs';
import { h3RefFixtureSchemas } from './helpers/comfy-video-h3-ref-fixture.mjs';

const choices = spec => Array.isArray(spec[0]) ? spec[0] : spec[1].options;
function inventory(legacyCombos = true) {
  const schemas = h3RefFixtureSchemas();
  const original = choices(schemas.UNETLoader.input.required.unet_name);
  const foreign = 'custom/renamed-verified-image.safetensors', unknown = 'custom/unclassified.safetensors';
  h3FixtureChoices(schemas, 'UNETLoader', 'unet_name', [...original, foreign, unknown]);
  if (!legacyCombos) schemas.UNETLoader.input.required.unet_name = ['COMBO', { options: [...original, foreign, unknown] }];
  return { schemas, foreign, unknown, original };
}
const settings = primary => ({ recipeId: 'ltx23', prompt: 'A paper boat follows the stream.', generateAudio: false, ...(primary ? { models: { primary } } : {}) });

for (const legacyCombos of [true, false]) test(`video generation excludes proven image files and preserves H3 and custom choices (${legacyCombos ? 'legacy' : 'V3'})`, () => {
  const data = inventory(legacyCombos), before = structuredClone(data);
  const result = filterVideoModelInputs(data, { diffusion_models: [...data.original, data.unknown] });
  const catalog = inspectVideoCatalog(result);
  for (const recipe of catalog.recipes.filter(item => item.family !== 'h3')) {
    assert.equal(recipe.models.primary.includes(data.foreign), false);
    assert.equal(recipe.models.primary.includes(data.unknown), true);
  }
  for (const recipe of catalog.recipes.filter(item => item.family === 'h3')) {
    const old = inspectVideoCatalog(data).recipes.find(item => item.id === recipe.id);
    assert.deepEqual(recipe, old, 'H3 base/reference defaults, acceleration and decoder readiness stay unchanged.');
  }
  assert.throws(() => compileVideoWorkflow({ ...result, settings: settings(data.foreign) }), { code: 'video_model_missing' });
  assert.doesNotThrow(() => compileVideoWorkflow({ ...result, settings: settings(data.unknown) }));
  assert.strictEqual(result.schemas.VAELoader, data.schemas.VAELoader);
  assert.strictEqual(result.schemas.CLIPLoader, data.schemas.CLIPLoader);
  assert.deepEqual(data, before);
});

test('video cannot remain ready with a removed generation list while other service schema stays intact', () => {
  const data = inventory(), filtered = filterVideoModelInputs(data, { diffusion_models: [] });
  assert.ok(inspectVideoCatalog(filtered).recipes.every(item => !item.available));
  assert.throws(() => compileVideoWorkflow({ ...filtered, settings: settings() }), { code: 'video_setup_required' });
  assert.ok(choices(data.schemas.UNETLoader.input.required.unet_name).length);
  assert.strictEqual(filterVideoModelInputs(data).schemas, data.schemas);
});

test('video catalog and preflight recheck common model evidence before source upload or submission', async () => {
  const data = inventory(), observed = [], submissions = [];
  let allowed = [...data.original, data.unknown];
  const service = createComfyVideoService({
    getEnvironment: id => ({ id, url: 'http://127.0.0.1:8189' }),
    check: async () => ({ connection: 'connected' }), request: async () => data.schemas,
    sources: { close: async () => {} },
    filterModelInputs: async (id, inputs) => { observed.push({ id, purpose: inputs.purpose }); return filterVideoModelInputs(inputs, { diffusion_models: allowed }); },
    submit: async (_environment, body) => { submissions.push(body); return { promptId: 'purpose-test' }; },
  });
  try {
    const catalog = await service.catalog('actual-environment');
    assert.equal(catalog.recipes.find(item => item.family === 'ltx23').models.primary.includes(data.foreign), false);
    await assert.rejects(service.preflight('actual-environment', { settings: settings(data.foreign) }), { code: 'video_model_missing' });
    const valid = await service.preflight('actual-environment', { settings: settings(data.unknown) });
    assert.equal(valid.settings.models.primary, data.unknown);
    allowed = data.original;
    await assert.rejects(service.generate('actual-environment', { settings: settings(data.unknown) }), { code: 'video_model_missing' });
    assert.equal(submissions.length, 0);
    assert.equal(observed.length, 4);
    assert.ok(observed.every(item => item.id === 'actual-environment' && item.purpose === 'video'));
  } finally { await service.close(); }
});
