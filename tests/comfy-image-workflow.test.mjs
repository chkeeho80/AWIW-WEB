import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { compileImageWorkflow, imageWorkflowSnapshot, listImageRecipes } from '../backend/comfy-image-workflow.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { imageFixtureSchemas, imageFixtureSnapshot } from './helpers/comfy-image-fixture.mjs';

const prefix = 'Anythingwhatiwant_';
const find = (compiled, name) => Object.entries(compiled.prompt).find(([, node]) => node.class_type === prefix + name);
const inputs = (compiled, name) => find(compiled, name)[1].inputs;
const ref = (compiled, name, slot = 0) => [find(compiled, name)[0], slot];
const build = (settings = {}, schemas = imageFixtureSchemas(), snapshot = imageFixtureSnapshot()) =>
  compileImageWorkflow({ settings: { recipeId: 'krea2-turbo', prompt: 'A quiet forest', ...settings }, schemas, snapshot });

for (const legacyCombos of [false, true]) test(`catalog and recipes compile with ${legacyCombos ? 'legacy' : 'V3'} live combo schemas`, () => {
  const schemas = imageFixtureSchemas({ legacyCombos }), snapshot = imageFixtureSnapshot();
  const recipes = listImageRecipes(snapshot, schemas);
  assert.equal(recipes.length, 9);
  assert.ok(recipes.every(recipe => recipe.available));
  assert.equal(recipes[0].optionalMultilineText, false);
  assert.deepEqual(imageWorkflowSnapshot(snapshot, schemas).workflowOptions.loras, ['watercolor.safetensors']);
  for (const recipe of recipes) {
    const result = build({ recipeId: recipe.id, ...(recipe.modelSelection ? { modelName: recipe.modelChoices[0] } : {}) }, schemas, snapshot);
    assert.equal(result.graph.nodes.length, recipe.nodeCount);
    assert.equal(result.graph.links.length, recipe.nodeCount === 9 ? 15 : 16);
    assert.equal(result.settings.generation.steps, recipe.defaults.steps);
    assert.equal(inputs(result, 'GenerationArchive').filename_prefix, recipe.defaultOutputSubfolder + '/%time:HHmmss%_Generation');
    assert.equal(inputs(result, 'SamplerStudio').steps, recipe.defaults.steps);
    assert.equal(result.graph.extra.awiw_composer.kind, 'image');
    assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt,
      'opening and re-submitting the editable graph preserves the headless execution inputs');
  }
});

test('catalog default output directories preserve the native folder names rather than recipe IDs', () => {
  const recipes = listImageRecipes(imageFixtureSnapshot(), imageFixtureSchemas());
  assert.deepEqual(Object.fromEntries(recipes.map(recipe => [recipe.id, recipe.defaultOutputSubfolder])), {
    'krea2-turbo': 'AWIW/Krea2/%date:yyyy-MM-dd%',
    'qwen-image-2.1': 'AWIW/QwenImage21/%date:yyyy-MM-dd%',
    'sd15-checkpoint': 'AWIW/SD15/%date:yyyy-MM-dd%',
    'sdxl-checkpoint': 'AWIW/SDXL/%date:yyyy-MM-dd%',
    'flux1-dev': 'AWIW/Flux1Dev/%date:yyyy-MM-dd%',
    'qwen-image': 'AWIW/QwenImage/%date:yyyy-MM-dd%',
    'anima-base-v1': 'AWIW/Anima/%date:yyyy-MM-dd%',
    'z-image-base': 'AWIW/ZImageBase/%date:yyyy-MM-dd%',
    'z-image-turbo': 'AWIW/ZImageTurbo/%date:yyyy-MM-dd%',
  });
});

test('headless compiler resolves native wireless lineage to explicit typed canvas links', () => {
  const result = build({ generation: { seed: 424242 }, width: 832, height: 1216 });
  assert.deepEqual(inputs(result, 'LoRAStudio').model, ref(result, 'ModelStudio'));
  assert.deepEqual(inputs(result, 'PromptEncoder').clip, ref(result, 'LoRAStudio', 1));
  assert.deepEqual(inputs(result, 'SamplerStudio').model, ref(result, 'LoRAStudio'));
  assert.deepEqual(inputs(result, 'SamplerStudio').positive, ref(result, 'PromptEncoder'));
  assert.deepEqual(inputs(result, 'SamplerStudio').negative, ref(result, 'PromptEncoder', 1));
  assert.deepEqual(inputs(result, 'SamplerStudio').latent_image, ref(result, 'EmptyLatentStudio'));
  assert.deepEqual(inputs(result, 'SamplerStudio').seed, ref(result, 'SeedMemory'));
  assert.deepEqual(inputs(result, 'GenerationArchive').images, ref(result, 'VAEDecodeStudio'));
  assert.deepEqual(inputs(result, 'GenerationArchive').positive_prompt, ref(result, 'PromptEncoder', 2));
  assert.equal(inputs(result, 'SeedMemory').seed, 424242);
  assert.equal(inputs(result, 'EmptyLatentStudio').manual_width, 832);
  for (const [linkId, sourceId, slot, targetId, inputSlot, type] of result.graph.links) {
    const source = result.graph.nodes.find(node => node.id === sourceId), target = result.graph.nodes.find(node => node.id === targetId);
    assert.ok(source.outputs[slot].links.includes(linkId));
    assert.equal(target.inputs[inputSlot].link, linkId);
    assert.equal(target.inputs[inputSlot].type, type);
    assert.ok(source.order < target.order);
  }
  const sampler = result.graph.nodes.find(node => node.type.endsWith('_SamplerStudio'));
  assert.deepEqual(sampler.widgets_values.slice(0, 3), [424242, 'fixed', 'preset']);
  assert.equal(inputs(result, 'SamplerStudio').control_after_generate, undefined);
});

test('checkpoint choice, VAE override, LoRA strengths and prompt text survive compilation exactly', () => {
  const prompt = 'A watercolor forest\n한글 🌳';
  const result = build({ recipeId: 'sdxl-checkpoint', modelName: 'sdxl.safetensors', vaeName: 'alternate-vae.safetensors',
    prompt, negativePrompt: 'blurry', generation: { seed: 9, steps: 27, cfg: 6.5, sampler: 'heun', scheduler: 'normal' },
    loras: [{ name: 'watercolor.safetensors', strengthModel: 0.7, strengthClip: 0.5 }] });
  assert.equal(inputs(result, 'ModelStudio').checkpoint_name, 'sdxl.safetensors');
  assert.equal(inputs(result, 'ModelStudio').vae_mode, 'external');
  assert.equal(inputs(result, 'ModelStudio').vae_name, 'alternate-vae.safetensors');
  const rows = JSON.parse(inputs(result, 'LoRAStudio').lora_stack_json).rows;
  assert.equal(rows[0].strength_model, 0.7); assert.equal(rows[0].strength_clip, 0.5);
  assert.equal(inputs(result, 'PromptEncoder').positive_prompt, prompt);
  assert.equal(inputs(result, 'PromptEncoder').negative_prompt, 'blurry');
  assert.equal(inputs(result, 'PromptEncoder').lora_prompt_enabled, false);
  assert.equal(inputs(result, 'PromptEncoder').lora_prompt, undefined, 'restored source text must not gain trigger words implicitly');
  assert.equal(inputs(result, 'SamplerStudio').sampler_name, 'heun');
  assert.equal(inputs(result, 'SamplerStudio').mode, 'custom');
});

test('Qwen 2.1 retains its encoder, VAE and negative conditioning independently of Krea2', () => {
  const result = build({ recipeId: 'qwen-image-2.1', negativePrompt: 'text' });
  assert.equal(inputs(result, 'ModelStudio').clip_type, 'qwen_image');
  assert.equal(inputs(result, 'ModelStudio').clip_name1, 'clip-qwen21.safetensors');
  assert.equal(inputs(result, 'ModelStudio').vae_name, 'vae-qwen21.safetensors');
  assert.equal(inputs(result, 'EmptyLatentStudio').family, 'qwen_image_21');
  assert.equal(inputs(result, 'PromptEncoder').negative_mode, 'normal');
  assert.equal(inputs(result, 'SamplerStudio').steps, 25);
});

test('Flux Dev requires both resolved encoders and preserves the dual-CLIP loader contract', () => {
  const result = build({ recipeId: 'flux1-dev' });
  const model = inputs(result, 'ModelStudio');
  assert.equal(model.clip_mode, 'dual');
  assert.equal(model.clip_type, 'flux');
  assert.equal(model.clip_name1, 'clip-flux1.safetensors');
  assert.equal(model.clip_name2, 'clip-flux1-second.safetensors');
  assert.equal(inputs(result, 'PromptEncoder').negative_mode, 'zero_out');
  assert.equal(inputs(result, 'SamplerStudio').preset, 'builtin:comfyui-official-flux1-dev');
  assert.equal(inputs(result, 'SamplerStudio').cfg, 1);
  for (const status of ['missing', 'ambiguous']) {
    const snapshot = imageFixtureSnapshot();
    const profile = snapshot.profiles.find(profile => profile.id === 'builtin:flux1-dev');
    Object.assign(profile.components.encoders[1], { status, resolved: null });
    const recipe = listImageRecipes(snapshot, imageFixtureSchemas()).find(recipe => recipe.id === 'flux1-dev');
    assert.equal(recipe.available, false);
    assert.equal(recipe.reasonCode, status === 'missing' ? 'missing_files' : 'ambiguous_files');
    assert.throws(() => build({ recipeId: 'flux1-dev' }, imageFixtureSchemas(), snapshot), { code: recipe.reasonCode });
  }
});

test('Qwen and Z Image apply the official shift after LoRAs and retain archive processing lineage', () => {
  for (const [recipeId, shift, steps, cfg, sampler, negativeMode] of [
    ['qwen-image', 3.1, 20, 4, 'euler', 'normal'],
    ['z-image-base', 3, 25, 4, 'res_multistep', 'normal'],
    ['z-image-turbo', 3, 8, 1, 'res_multistep', 'zero_out'],
  ]) {
    const schemas = imageFixtureSchemas();
    const result = build({ recipeId, loras: [{ name: 'watercolor.safetensors' }], includeRefiner: true, includeUpscale: true }, schemas);
    const [modifierId, modifier] = Object.entries(result.prompt).find(([, node]) => node.class_type === 'ModelSamplingAuraFlow');
    assert.equal(modifier.inputs.shift, shift);
    assert.deepEqual(modifier.inputs.model, ref(result, 'LoRAStudio'));
    assert.deepEqual(inputs(result, 'SamplerStudio').model, [modifierId, 0]);
    assert.deepEqual(inputs(result, 'ImageRefiner').model, [modifierId, 0]);
    assert.deepEqual(inputs(result, 'GenerationArchive').images, ref(result, 'UpscaleStudio'));
    assert.deepEqual(inputs(result, 'GenerationArchive').positive_prompt, ref(result, 'PromptEncoder', 2));
    assert.equal(inputs(result, 'GenerationArchive').primary_sampler_id, 'auto');
    assert.equal(inputs(result, 'PromptEncoder').negative_mode, negativeMode);
    assert.deepEqual(['steps', 'cfg', 'sampler_name', 'scheduler'].map(name => inputs(result, 'SamplerStudio')[name]), [steps, cfg, sampler, 'simple']);
    assert.equal(new Set(result.graph.links.map(link => link[0])).size, result.graph.links.length);
    assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
  }
});

test('Anima uses its native encoder type and official sampling baseline without a model modifier', () => {
  const result = build({ recipeId: 'anima-base-v1', negativePrompt: 'blurry' });
  assert.equal(inputs(result, 'ModelStudio').clip_type, 'stable_diffusion');
  assert.equal(inputs(result, 'ModelStudio').clip_name1, 'clip-anima.safetensors');
  assert.equal(inputs(result, 'PromptEncoder').negative_mode, 'normal');
  assert.deepEqual(['steps', 'cfg', 'sampler_name', 'scheduler'].map(name => inputs(result, 'SamplerStudio')[name]), [30, 4, 'er_sde', 'simple']);
  assert.equal(Object.values(result.prompt).some(node => node.class_type === 'ModelSamplingAuraFlow'), false);
});

test('missing core model modifier and sampler support disable only affected recipes', () => {
  const schemas = imageFixtureSchemas();
  delete schemas.ModelSamplingAuraFlow;
  const catalog = listImageRecipes(imageFixtureSnapshot(), schemas);
  for (const recipeId of ['qwen-image', 'z-image-base', 'z-image-turbo']) {
    const recipe = catalog.find(recipe => recipe.id === recipeId);
    assert.equal(recipe.available, false);
    assert.deepEqual(recipe.missingNodes, ['ModelSamplingAuraFlow']);
    assert.throws(() => build({ recipeId }, schemas), { code: 'missing_nodes' });
  }
  for (const recipeId of ['krea2-turbo', 'flux1-dev', 'anima-base-v1']) {
    assert.equal(catalog.find(recipe => recipe.id === recipeId).available, true);
    assert.ok(build({ recipeId }, schemas).prompt);
  }
  const old = imageFixtureSchemas();
  old[prefix + 'SamplerStudio'].input.required.sampler_name[1].options = ['euler', 'heun'];
  for (const recipeId of ['anima-base-v1', 'z-image-base', 'z-image-turbo']) {
    const recipe = listImageRecipes(imageFixtureSnapshot(), old).find(recipe => recipe.id === recipeId);
    assert.equal(recipe.available, false);
    assert.equal(recipe.reasonCode, 'unsupported_runtime');
  }
});

test('optional processors consume the initial preview before archive and share the fixed seed', () => {
  const schemas = imageFixtureSchemas();
  const result = build({ includeRefiner: true, refiner: { strength: 0.8 }, includeUpscale: true, upscale: { target: '4k' },
    width: 1024, height: 1536 }, schemas);
  assert.equal(result.graph.nodes.length, 11);
  assert.deepEqual(inputs(result, 'ImagePreview').images, ref(result, 'VAEDecodeStudio'));
  assert.deepEqual(inputs(result, 'ImageRefiner').image, ref(result, 'ImagePreview'));
  assert.deepEqual(inputs(result, 'ImageRefiner').model, ref(result, 'LoRAStudio'));
  assert.deepEqual(inputs(result, 'ImageRefiner').seed, ref(result, 'SeedMemory'));
  assert.equal(inputs(result, 'ImageRefiner').polish_strength, 0.8);
  assert.deepEqual(inputs(result, 'UpscaleStudio').image, ref(result, 'ImageRefiner'));
  assert.deepEqual(inputs(result, 'UpscaleStudio').seed, ref(result, 'SeedMemory'));
  assert.deepEqual(inputs(result, 'GenerationArchive').images, ref(result, 'UpscaleStudio'));
  assert.equal(inputs(result, 'UpscaleStudio').custom_scale, 4096 / 1536);
  assert.equal(inputs(result, 'UpscaleStudio').tile_size, 1024, 'unselected runtime defaults remain intact');
  assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
  assert.equal(result.graph.nodes.filter(node => node.type.endsWith('_ImagePreview')).length, 1);
});

test('archive settings describe the selected format, quality and embedded workflow', () => {
  for (const format of ['png', 'jpeg', 'webp']) {
    const result = build({ output: { format, quality: 83, pngCompression: 7, embedWorkflow: false } });
    const archive = inputs(result, 'GenerationArchive');
    assert.equal(archive.image_format, format); assert.equal(archive.jpeg_quality, 83); assert.equal(archive.webp_quality, 83);
    assert.equal(archive.png_compress_level, 7); assert.equal(archive.save_workflow, false); assert.equal(archive.save_parameters, true);
    assert.deepEqual(result.graph.extra.awiw_composer.settings.output, result.settings.output);
  }
});

test('output folder selection is relative, normalized and preserved in both recipe and composer snapshots', () => {
  for (const [subfolder, normalized, prefix] of [
    ['', '', 'AWIW/Krea2/%date:yyyy-MM-dd%/'],
    ['.', '.', ''],
    ['Portraits/Study 01', 'Portraits/Study 01', 'Portraits/Study 01/'],
    [' 여행\\바다//', '여행/바다', '여행/바다/'],
  ]) {
    const schemas = imageFixtureSchemas();
    const result = build({ output: { subfolder } }, schemas);
    assert.equal(inputs(result, 'GenerationArchive').filename_prefix, prefix + '%time:HHmmss%_Generation');
    assert.equal(result.settings.output.subfolder, normalized);
    assert.equal(result.graph.extra.awiw_template.output.subfolder, normalized);
    assert.equal(result.graph.extra.awiw_composer.settings.output.subfolder, normalized);
    assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
    assert.deepEqual(build(result.settings, schemas).settings.output, result.settings.output, 'reusing saved settings preserves the directory');
  }
});

test('output folders reject cross-platform absolute paths, traversal, tokens and names the native saver would change', () => {
  for (const subfolder of [null, 4, [], '../outside', '..\\outside', 'a/../b', 'a/./b', './a',
    'C:\\Images', 'C:/Images', 'C:Images', '/tmp/images', '\\Images', '\\\\server\\share',
    '%date:yyyy-MM-dd%', 'a%seed%', 'a\u0000b', 'a\nb', 'a:b', 'a?b', 'a|b', 'a<b',
    'CON', 'nul.txt', 'COM1/images', 'LPT¹', 'folder./child', 'folder /child', 'a/ b', 'a'.repeat(181)]) {
    assert.throws(() => build({ output: { subfolder } }), { code: 'invalid_output' }, String(subfolder));
  }
});

test('compiler snapshots do not mutate source settings or runtime catalogs', () => {
  const schemas = imageFixtureSchemas(), snapshot = imageFixtureSnapshot(), settings = { recipeId: 'krea2-turbo', prompt: 'forest' };
  const before = structuredClone({ schemas, snapshot, settings });
  const result = compileImageWorkflow({ settings, schemas, snapshot });
  result.settings.prompt = 'changed'; result.graph.nodes[0].widgets_values[0] = 'changed';
  assert.deepEqual({ schemas, snapshot, settings }, before);
});

test('missing nodes, stale asset choices, unsupported controls and invalid settings fail before submission', () => {
  const schemas = imageFixtureSchemas(); delete schemas[prefix + 'PromptEncoder'];
  assert.equal(listImageRecipes(imageFixtureSnapshot(), schemas)[0].available, false);
  assert.throws(() => build({}, schemas), { code: 'missing_nodes' });
  for (const [settings, code] of [
    [{ recipeId: 'invented' }, 'unknown_recipe'], [{ negativePrompt: 'blur' }, 'unsupported_negative'],
    [{ width: 1000 }, 'invalid_dimensions'], [{ generation: { seed: -1 } }, 'invalid_generation'],
    [{ generation: { sampler: 'missing' } }, 'invalid_generation'], [{ generation: null }, 'invalid_generation'],
    [{ output: { format: 'gif' } }, 'invalid_output'], [{ loras: [{ name: 'gone.safetensors' }] }, 'invalid_loras'],
    [{ recipeId: 'sd15-checkpoint', modelName: 'gone.safetensors' }, 'invalid_model'],
    [{ arbitraryGraph: {} }, 'invalid_settings'], [{ includeUpscale: 'yes' }, 'invalid_option'],
  ]) assert.throws(() => build(settings), { code });
  const old = imageFixtureSchemas(); delete old[prefix + 'GenerationArchive'].input.required.image_format;
  assert.throws(() => build({}, old), { code: 'incompatible_node' });
  const mismatched = imageFixtureSchemas(); mismatched[prefix + 'ModelStudio'].output[2] = 'IMAGE';
  assert.throws(() => build({}, mismatched), { code: 'incompatible_node' });
});

test('runtime scalar limits and newly required sockets are enforced', () => {
  const schemas = imageFixtureSchemas();
  schemas[prefix + 'SamplerStudio'].input.required.steps[1].max = 7;
  assert.throws(() => build({}, schemas), { code: 'incompatible_node' });
  const updated = imageFixtureSchemas();
  updated[prefix + 'SamplerStudio'].input.required.new_required_model = ['MODEL'];
  assert.throws(() => build({}, updated), /new_required_model has no source/);
});

test('optional processing is blocked when its runtime or model dependencies are missing', () => {
  const schemas = imageFixtureSchemas();
  delete schemas.SeedVR2Conditioning;
  const recipe = listImageRecipes(imageFixtureSnapshot(), schemas)[0];
  assert.equal(recipe.available, true, 'a basic generation remains available');
  assert.equal(recipe.optionalUpscale, false);
  assert.throws(() => build({ includeUpscale: true }, schemas), { code: 'processing_unavailable' });
  const absentModel = imageFixtureSchemas();
  absentModel[prefix + 'UpscaleStudio'].input.required.core_model = ['COMBO', { options: ['No native SeedVR2 diffusion model installed'], default: 'No native SeedVR2 diffusion model installed' }];
  assert.throws(() => build({ includeUpscale: true }, absentModel), { code: 'processing_unavailable' });
  const absentFinalizer = imageFixtureSchemas(); delete absentFinalizer[prefix + 'ImageRefinerFinalize'];
  assert.throws(() => build({ includeRefiner: true }, absentFinalizer), { code: 'processing_unavailable' });
});

test('preflight tracks the native Upscale Studio dependency contract', () => {
  const native = fs.readFileSync(new URL('../resources/awiw-comfy-nodes/features/UpscaleStudio/__init__.py', import.meta.url), 'utf8');
  const block = native.match(/CORE_NODE_IDS\s*=\s*\(([\s\S]*?)\n\)/)?.[1];
  assert.ok(block, 'the native installed-backend contract is available');
  const dependencies = [...block.matchAll(/"([^"\n]+)"/g)].map(match => match[1]);
  for (const type of dependencies) {
    const schemas = imageFixtureSchemas(); delete schemas[type];
    assert.equal(listImageRecipes(imageFixtureSnapshot(), schemas)[0].processing.upscale.available, false,
      `${type} is required by the native upscale backend`);
  }
});
