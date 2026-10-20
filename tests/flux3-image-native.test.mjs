import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { compileImageWorkflow, listImageRecipes } from '../backend/comfy-image-workflow.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { imageFixtureSchemas, imageFixtureSnapshot } from './helpers/comfy-image-fixture.mjs';

const find = (compiled, name) => Object.values(compiled.prompt).find(node => node.class_type === `Anythingwhatiwant_${name}`).inputs;

test('FLUX.3 distilled graph preserves the official caption, loader, Flux2 latent and complete sampling schedule', () => {
  const schemas = imageFixtureSchemas(), snapshot = imageFixtureSnapshot();
  const recipe = listImageRecipes(snapshot, schemas).find(item => item.id === 'flux3-image-klein');
  assert.equal(recipe.available, true);
  assert.equal(recipe.supportsNegativePrompt, false);
  assert.match(recipe.description, /complete scene caption/);
  assert.match(recipe.sourceUrl, /image_flux3_klein_distilled_t2i\.json$/);
  assert.deepEqual(recipe.dimensions, { min: 512, max: 2048, step: 64 });
  const caption = 'An editorial photograph of three adult musicians in a spacious rehearsal studio. Full-body eye-level framing keeps every performer visible. Warm window light falls across a wooden floor, with blue acoustic panels behind them.';
  const compiled = compileImageWorkflow({ settings: {
    recipeId: recipe.id, prompt: caption, width: 1536, height: 896, generation: { seed: 8127 },
  }, schemas, snapshot });
  assert.equal(find(compiled, 'ModelStudio').clip_type, 'flux3');
  assert.equal(find(compiled, 'ModelStudio').preset_id, 'builtin:flux3-image-klein');
  assert.equal(find(compiled, 'ModelStudio').clip_name2, '');
  assert.equal(find(compiled, 'ModelStudio').weight_dtype, 'default');
  assert.equal(find(compiled, 'PromptEncoder').positive_prompt, caption);
  assert.equal(find(compiled, 'PromptEncoder').negative_prompt, '');
  assert.equal(find(compiled, 'PromptEncoder').negative_mode, 'normal');
  const latent = find(compiled, 'EmptyLatentStudio');
  assert.equal(latent.mode, 'manual');
  assert.equal(latent.family, 'flux2');
  assert.equal(latent.manual_width, 1536); assert.equal(latent.manual_height, 896);
  const sampler = find(compiled, 'SamplerStudio');
  assert.equal(sampler.preset, 'builtin:comfyui-official-flux3-image-klein');
  assert.deepEqual(['steps', 'cfg', 'sampler_name', 'scheduler', 'denoise'].map(key => sampler[key]), [16, 1, 'euler', 'simple', 1]);
  assert.deepEqual(normalizeWorkflow(compiled.graph, schemas).prompt, compiled.prompt,
    'saved editable graph keeps the same native generation inputs');
  assert.equal(compiled.graph.extra.awiw_template.model_bundle.clip_type, 'flux3');
  assert.throws(() => compileImageWorkflow({ settings: { recipeId: recipe.id, prompt: caption, negativePrompt: 'blur' }, schemas, snapshot }), { code: 'unsupported_negative' });
  // Existing engines retain their latent-adaptation behavior and defaults.
  const old = compileImageWorkflow({ settings: { recipeId: 'flux1-dev', prompt: caption }, schemas, snapshot });
  assert.equal(find(old, 'EmptyLatentStudio').mode, 'sampler_auto');
  assert.equal(find(old, 'ModelStudio').clip_type, 'flux');
});

test('FLUX.3 native profile rejects base/unknown bundles and allocates the official CPU-verified latent shape', t => {
  const python = process.env.AWIW_TEST_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const result = spawnSync(python, ['-B', fileURLToPath(new URL('./test_flux3_image_native.py', import.meta.url))], {
    encoding: 'utf8', windowsHide: true, timeout: 30000,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  if (result.error?.code === 'ENOENT') return t.skip('Python is required for CPU native contract checks.');
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stderr, /Ran 5 tests/);
  assert.match(result.stderr, /OK/);
});
