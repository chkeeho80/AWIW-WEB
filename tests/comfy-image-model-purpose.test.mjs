import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyImageService } from '../backend/comfy-image-service.mjs';
import { compileImageWorkflow, filterImageModelInputs, listImageRecipes } from '../backend/comfy-image-workflow.mjs';
import { imageFixtureSchemas, imageFixtureSnapshot } from './helpers/comfy-image-fixture.mjs';

const options = spec => Array.isArray(spec[0]) ? spec[0] : spec[1].options;
const settings = modelName => ({ recipeId: 'sdxl-checkpoint', modelName, prompt: 'A sunlit garden' });

function inventory(legacyCombos) {
  const schemas = imageFixtureSchemas({ legacyCombos }), snapshot = imageFixtureSnapshot();
  const extras = ['music/renamed-verified-model.safetensors', 'selection/renamed-verified-model.safetensors', 'unknown/custom.safetensors'];
  snapshot.assets.checkpoints.push(...extras);
  options(schemas.Anythingwhatiwant_ModelStudio.input.required.checkpoint_name).push(...extras);
  schemas.CheckpointLoaderSimple = { input: { required: { ckpt_name: [[...snapshot.assets.checkpoints]] } }, output: ['MODEL', 'CLIP', 'VAE'] };
  schemas.UNETLoader.input.required.unet_name = [['seedvr2.safetensors']];
  return { schemas, snapshot, extras };
}

for (const legacyCombos of [false, true]) test(`image generation filters only proven foreign-purpose inputs (${legacyCombos ? 'legacy' : 'V3'})`, () => {
  const data = inventory(legacyCombos), before = structuredClone(data);
  // The common registry supplies exact resolved-file evidence. This adapter
  // neither guesses purposes from names nor removes unclassified user files.
  const allowed = { checkpoints: ['sd15.safetensors', 'sdxl.safetensors', data.extras[2]], diffusion_models: data.snapshot.assets.diffusion_models };
  const result = filterImageModelInputs(data, allowed);
  assert.deepEqual(result.snapshot.assets.checkpoints, allowed.checkpoints);
  const recipe = listImageRecipes(result.snapshot, result.schemas).find(item => item.id === 'sdxl-checkpoint');
  assert.deepEqual(recipe.modelChoices, allowed.checkpoints);
  for (const model of data.extras.slice(0, 2)) assert.throws(() => compileImageWorkflow({ ...result, settings: settings(model) }), { code: 'invalid_model' });
  assert.doesNotThrow(() => compileImageWorkflow({ ...result, settings: settings(data.extras[2]) }));
  assert.strictEqual(result.schemas.CheckpointLoaderSimple, data.schemas.CheckpointLoaderSimple);
  assert.strictEqual(result.schemas.UNETLoader, data.schemas.UNETLoader);
  assert.deepEqual(result.schemas.UNETLoader.input.required.unet_name[0], ['seedvr2.safetensors']);
  assert.equal(recipe.processing.upscale.available, true, 'Generation filtering does not erase upscaling dependencies.');
  assert.deepEqual(data, before, 'Live schema and catalog inputs stay unchanged for other consumers.');
});

test('an empty verified generation list cannot stay ready through stale native model slot choices', () => {
  const data = inventory(false);
  const result = filterImageModelInputs(data, { checkpoints: [], diffusion_models: [] });
  const recipes = listImageRecipes(result.snapshot, result.schemas);
  assert.ok(recipes.every(item => !item.available));
  assert.throws(() => compileImageWorkflow({ ...result, settings: settings('sdxl.safetensors') }), { code: 'missing_files' });
  assert.strictEqual(filterImageModelInputs(data).schemas, data.schemas);
  assert.strictEqual(filterImageModelInputs(data).snapshot, data.snapshot);
});

test('image catalog, preparation and generation recheck common model evidence before submission', async () => {
  const data = inventory(false), observed = [], submissions = [];
  let allowed = ['sd15.safetensors', 'sdxl.safetensors', data.extras[2]];
  const service = createComfyImageService({
    getEnvironment: id => ({ id, url: 'http://127.0.0.1:8189' }),
    check: async () => ({ connection: 'connected' }),
    request: async (_environment, operation) => operation === 'object_info' ? data.schemas : data.snapshot,
    filterModelInputs: async (id, inputs) => {
      observed.push({ id, purpose: inputs.purpose });
      return filterImageModelInputs(inputs, { checkpoints: allowed });
    },
    submit: async (_environment, body) => { submissions.push(body); return { promptId: 'purpose-test' }; },
  });
  const route = '/api/comfy/environments/actual-environment/image/';
  const catalog = (await service.handle({ method: 'GET', path: route + 'catalog' })).data;
  assert.deepEqual(catalog.recipes.find(item => item.id === 'sdxl-checkpoint').modelChoices, allowed);
  await assert.rejects(service.handle({ method: 'POST', path: route + 'prepare', body: { settings: settings(data.extras[0]) } }), { code: 'invalid_model' });
  const prepared = await service.handle({ method: 'POST', path: route + 'prepare', body: { settings: settings('sdxl.safetensors') } });
  assert.equal(prepared.data.settings.modelName, 'sdxl.safetensors');
  allowed = ['sd15.safetensors', data.extras[2]];
  await assert.rejects(service.handle({ method: 'POST', path: route + 'generate', body: { settings: settings('sdxl.safetensors') } }), { code: 'invalid_model' });
  assert.equal(submissions.length, 0, 'A previously ready model is rechecked before dispatch.');
  await service.handle({ method: 'POST', path: route + 'generate', body: { settings: settings(data.extras[2]) } });
  assert.equal(submissions.length, 1);
  assert.equal(submissions[0].image.settings.modelName, data.extras[2]);
  assert.equal(observed.length, 5);
  assert.ok(observed.every(item => item.id === 'actual-environment' && item.purpose === 'image'));
});
