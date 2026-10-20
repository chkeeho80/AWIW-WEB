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

function addBundleFiles(schemas, snapshot) {
  const selections = { modelName: 'custom\\named-model.safetensors', clipName1: 'custom/encoder.safetensors',
    clipName2: 'custom/encoder-2.safetensors', vaeName: 'custom/vae.safetensors' };
  const model = schemas[prefix + 'ModelStudio'];
  for (const [key, asset, slot] of [['modelName', 'diffusion_models', 'diffusion_name'],
    ['clipName1', 'text_encoders', 'clip_name1'], ['clipName2', 'text_encoders', 'clip_name2'], ['vaeName', 'vae', 'vae_name']]) {
    snapshot.assets[asset].push(selections[key]);
    const spec = model.input.required[slot] ?? model.input.optional[slot];
    (Array.isArray(spec[0]) ? spec[0] : spec[1].options).push(selections[key]);
  }
  return selections;
}

test('bundle catalog exposes exact installed slot files including custom names and recipe defaults', () => {
  const schemas = imageFixtureSchemas(), snapshot = imageFixtureSnapshot();
  const custom = addBundleFiles(schemas, snapshot), before = structuredClone(snapshot);
  snapshot.assets.diffusion_models.push('catalog-only.safetensors');
  const recipes = listImageRecipes(snapshot, schemas), qwen = recipes.find(recipe => recipe.id === 'qwen-image-2.1');
  assert.deepEqual(Object.keys(qwen.modelFields), ['modelName', 'clipName1', 'vaeName']);
  for (const key of Object.keys(qwen.modelFields)) assert.ok(qwen.modelFields[key].choices.includes(custom[key]));
  assert.equal(qwen.modelFields.modelName.selected, 'qwen21.safetensors');
  assert.equal(qwen.modelFields.clipName1.type, 'qwen_image');
  assert.equal(qwen.modelFields.vaeName.selected, 'vae-qwen21.safetensors');
  assert.equal(qwen.modelFields.modelName.choices.includes('catalog-only.safetensors'), false, 'live slot schema is also an allowlist');
  assert.equal(qwen.modelFields.modelName.choices.includes(custom.clipName1), false, 'other asset groups are not model files');
  assert.match(qwen.modelCompatibilityNote, /do not prove compatibility/);
  assert.deepEqual(Object.keys(recipes.find(recipe => recipe.id === 'flux1-dev').modelFields), ['modelName', 'clipName1', 'clipName2', 'vaeName']);
  assert.equal(recipes.find(recipe => recipe.id === 'sdxl-checkpoint').modelFields.vaeName.selected, '');
  qwen.modelFields.modelName.choices.push('mutated');
  assert.deepEqual(snapshot.profiles, before.profiles);
  assert.equal(snapshot.assets.diffusion_models.includes('mutated'), false);
});

for (const [recipeId, clipType, clipMode] of [['krea2-turbo', 'krea2', 'single'], ['qwen-image-2.1', 'qwen_image', 'single'],
  ['flux1-dev', 'flux', 'dual'], ['qwen-image', 'qwen_image', 'single'], ['anima-base-v1', 'stable_diffusion', 'single'],
  ['z-image-base', 'lumina2', 'single'], ['z-image-turbo', 'lumina2', 'single']]) {
  test(`${recipeId} manual files reach native loader, portable graph and provenance without changing the recipe family`, () => {
    const schemas = imageFixtureSchemas(), snapshot = imageFixtureSnapshot(), custom = addBundleFiles(schemas, snapshot);
    const { clipName2, ...single } = custom, selections = clipMode === 'dual' ? custom : single;
    const baseline = build({ recipeId }, schemas, snapshot);
    const result = build({ recipeId, ...selections, loras: [{ name: 'watercolor.safetensors', strengthModel: 0.6 }] }, schemas, snapshot);
    const model = inputs(result, 'ModelStudio');
    assert.equal(model.preset_id, 'manual');
    assert.equal(model.diffusion_name, custom.modelName); assert.equal(model.clip_name1, custom.clipName1);
    assert.equal(model.clip_name2, clipMode === 'dual' ? clipName2 : ''); assert.equal(model.vae_name, custom.vaeName);
    assert.equal(model.source_kind, 'diffusion'); assert.equal(model.clip_type, clipType); assert.equal(model.clip_mode, clipMode);
    assert.equal(inputs(result, 'EmptyLatentStudio').family, inputs(baseline, 'EmptyLatentStudio').family);
    assert.equal(inputs(result, 'PromptEncoder').negative_mode, inputs(baseline, 'PromptEncoder').negative_mode);
    assert.equal(inputs(result, 'SamplerStudio').preset, inputs(baseline, 'SamplerStudio').preset);
    assert.equal(JSON.parse(inputs(result, 'LoRAStudio').lora_stack_json).rows[0].strength_model, 0.6);
    for (const [key, value] of Object.entries(selections)) {
      assert.equal(result.settings[key], value); assert.equal(result.graph.extra.awiw_template[key], value);
    }
    const provenance = result.graph.extra.awiw_composer;
    assert.equal(provenance.model_bundle.model_name, custom.modelName);
    assert.deepEqual(provenance.model_bundle.encoder_names, clipMode === 'dual' ? [custom.clipName1, clipName2] : [custom.clipName1]);
    assert.deepEqual(provenance.components.map(component => component.name), [custom.modelName, custom.clipName1,
      ...(clipMode === 'dual' ? [clipName2] : []), custom.vaeName]);
    assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
    assert.deepEqual(build(result.settings, schemas, snapshot).prompt, result.prompt, 'saved manual settings reuse the same files');
  });
}

test('legacy empty overrides still resolve exact defaults while one selected component makes a manual bundle', () => {
  const schemas = imageFixtureSchemas(), snapshot = imageFixtureSnapshot(), custom = addBundleFiles(schemas, snapshot);
  const defaultResult = build({ modelName: '', clipName1: '', clipName2: '', vaeName: '' }, schemas, snapshot);
  assert.equal(inputs(defaultResult, 'ModelStudio').preset_id, 'builtin:krea2');
  assert.deepEqual([defaultResult.settings.modelName, defaultResult.settings.clipName1, defaultResult.settings.vaeName],
    ['krea.safetensors', 'clip-krea.safetensors', 'vae-krea.safetensors']);
  const changed = build({ clipName1: custom.clipName1 }, schemas, snapshot);
  assert.equal(inputs(changed, 'ModelStudio').preset_id, 'manual');
  assert.equal(inputs(changed, 'ModelStudio').diffusion_name, 'krea.safetensors');
  assert.equal(inputs(changed, 'ModelStudio').vae_name, 'vae-krea.safetensors');
  assert.equal(changed.settings.clipName1, custom.clipName1);
});

test('a complete explicit manual bundle works with no preset files and never silently selects missing defaults', () => {
  const schemas = imageFixtureSchemas(), snapshot = imageFixtureSnapshot(), custom = addBundleFiles(schemas, snapshot);
  snapshot.profiles = snapshot.profiles.filter(profile => profile.id !== 'builtin:flux1-dev');
  const recipe = listImageRecipes(snapshot, schemas).find(recipe => recipe.id === 'flux1-dev');
  assert.equal(recipe.available, true); assert.equal(recipe.manualReady, true); assert.equal(recipe.defaultReady, false);
  assert.equal(recipe.setupRequired, true);
  assert.ok(Object.values(recipe.modelFields).every(field => field.selected === ''));
  assert.throws(() => build({ recipeId: 'flux1-dev' }, schemas, snapshot), { code: 'catalog_unavailable' });
  const { vaeName, ...incomplete } = custom;
  assert.throws(() => build({ recipeId: 'flux1-dev', ...incomplete }, schemas, snapshot), { code: 'catalog_unavailable' });
  const result = build({ recipeId: 'flux1-dev', ...custom }, schemas, snapshot);
  assert.equal(inputs(result, 'ModelStudio').preset_id, 'manual');
  assert.equal(inputs(result, 'ModelStudio').clip_type, 'flux');
  assert.equal(result.settings.vaeName, vaeName);
});

test('manual slot choices reject stale files, wrong file groups, unsupported extra encoders and malformed selections', () => {
  const schemas = imageFixtureSchemas(), snapshot = imageFixtureSnapshot(), custom = addBundleFiles(schemas, snapshot);
  for (const patch of [{ modelName: custom.clipName1 }, { clipName1: custom.vaeName }, { vaeName: custom.modelName },
    { modelName: '../arbitrary.safetensors' }, { clipName2: custom.clipName2 }, { clipName1: null }, { clipName1: {} },
    { clipName1: 'x\0.safetensors' }, { clipName1: 'x'.repeat(1025) },
    { recipeId: 'sdxl-checkpoint', modelName: 'sdxl.safetensors', clipName1: custom.clipName1 }]) {
    assert.throws(() => build(patch, schemas, snapshot), { code: 'invalid_model' });
  }
  snapshot.assets.text_encoders = snapshot.assets.text_encoders.filter(name => name !== custom.clipName1);
  assert.throws(() => build({ clipName1: custom.clipName1 }, schemas, snapshot), { code: 'invalid_model' });
});

test('manual readiness cannot bypass missing nodes, unsupported loader types or unsupported Qwen runtime', () => {
  const schemas = imageFixtureSchemas(), snapshot = imageFixtureSnapshot(), custom = addBundleFiles(schemas, snapshot);
  const { clipName2, ...selections } = custom;
  schemas[prefix + 'ModelStudio'].input.required.clip_type[1].options = ['flux'];
  let recipe = listImageRecipes(snapshot, schemas).find(recipe => recipe.id === 'krea2-turbo');
  assert.equal(recipe.available, false); assert.equal(recipe.manualReady, false);
  assert.throws(() => build(selections, schemas, snapshot), { code: 'unsupported_runtime' });
  const current = imageFixtureSchemas(); addBundleFiles(current, imageFixtureSnapshot());
  delete current[prefix + 'ModelStudio'];
  assert.throws(() => build(selections, current, snapshot), { code: 'missing_nodes' });
  snapshot.profiles.find(profile => profile.id === 'builtin:qwen-image-2.1').runtime_supported = false;
  recipe = listImageRecipes(snapshot, imageFixtureSchemas()).find(recipe => recipe.id === 'qwen-image-2.1');
  assert.equal(recipe.manualReady, false); assert.equal(recipe.available, false);
  assert.throws(() => build({ recipeId: 'qwen-image-2.1', ...selections }, imageFixtureSchemas(), snapshot), { code: 'unsupported_runtime' });
});

for (const legacyCombos of [false, true]) test(`catalog and recipes compile with ${legacyCombos ? 'legacy' : 'V3'} live combo schemas`, () => {
  const schemas = imageFixtureSchemas({ legacyCombos }), snapshot = imageFixtureSnapshot();
  const recipes = listImageRecipes(snapshot, schemas);
  assert.equal(recipes.length, 10);
  assert.ok(recipes.every(recipe => recipe.available));
  assert.equal(recipes[0].optionalMultilineText, false);
  assert.deepEqual(imageWorkflowSnapshot(snapshot, schemas).workflowOptions.loras, ['watercolor.safetensors']);
  for (const recipe of recipes) {
    const result = build({ recipeId: recipe.id, ...(recipe.modelSelection ? { modelName: recipe.modelChoices[0] } : {}) }, schemas, snapshot);
    assert.equal(result.graph.nodes.length, recipe.nodeCount);
    assert.equal(result.graph.links.length, result.graph.nodes.some(node => node.type === 'ModelSamplingAuraFlow') ? 2 : 0,
      'AWIW wireless execution edges are not serialized as canvas wires');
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
    'flux3-image-klein': 'AWIW/Flux3Klein/%date:yyyy-MM-dd%',
    'qwen-image': 'AWIW/QwenImage/%date:yyyy-MM-dd%',
    'anima-base-v1': 'AWIW/Anima/%date:yyyy-MM-dd%',
    'z-image-base': 'AWIW/ZImageBase/%date:yyyy-MM-dd%',
    'z-image-turbo': 'AWIW/ZImageTurbo/%date:yyyy-MM-dd%',
  });
});

test('headless compiler keeps exact wireless providers in the UI while validating the full typed execution DAG', () => {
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
  assert.deepEqual(result.graph.links,[]);assert.equal(result.graph.last_link_id,0);
  for (const [targetId,entry] of Object.entries(result.prompt)) for(const [name,value] of Object.entries(entry.inputs)) {
    if(!Array.isArray(value))continue;
    const [sourceId,slot]=value,source=result.graph.nodes.find(node=>String(node.id)===sourceId),target=result.graph.nodes.find(node=>String(node.id)===targetId);
    const input=target.inputs.find(input=>input.name===name),selection=target.properties.awiw_wireless_sources[name];
    assert.equal(input.link,null);assert.deepEqual(source.outputs[slot].links,[]);assert.equal(input.type,source.outputs[slot].type);assert.ok(source.order<target.order);
    assert.deepEqual(selection,{source_id:sourceId,source_locator:sourceId,source_type:source.type,source_output_index:slot,source_output_name:source.outputs[slot].name});
  }
  const graphBefore=structuredClone(result.graph);assert.deepEqual(normalizeWorkflow(result.graph,imageFixtureSchemas()).prompt,result.prompt);assert.deepEqual(result.graph,graphBefore);
  const sampler = result.graph.nodes.find(node => node.type.endsWith('_SamplerStudio'));
  assert.deepEqual(sampler.widgets_values.slice(0, 3), [424242, 'fixed', 'preset']);
  assert.equal(inputs(result, 'SamplerStudio').control_after_generate, undefined);
});

test('saved wireless provider choices remain exact when another matching node is added and never fall back after removal',()=>{
  const schemas=imageFixtureSchemas(),result=build({},schemas),graph=structuredClone(result.graph);
  const model=graph.nodes.find(node=>node.type===prefix+'ModelStudio'),other={...structuredClone(model),id:100};
  graph.nodes.push(other);graph.last_node_id=100;
  const before=structuredClone(graph),normalized=normalizeWorkflow(graph,schemas);
  for(const [id,entry]of Object.entries(result.prompt))assert.deepEqual(normalized.prompt[id],entry);
  assert.equal(normalized.prompt['100'].class_type,prefix+'ModelStudio');assert.deepEqual(graph,before);
  graph.nodes=graph.nodes.filter(node=>node.id!==model.id);
  assert.throws(()=>normalizeWorkflow(graph,schemas),/saved (?:wireless provider|provider|source)|wireless auto-link paused/i,
    'a missing saved provider cannot redirect the generation to the new matching node');
  assert.equal(normalizeWorkflow(result.prompt,schemas).prompt,result.prompt,'raw API prompts remain unchanged');
});

test('normalizing an explicit AWIW model wire preserves the user connection instead of overriding it with a wireless choice',()=>{
  const schemas=imageFixtureSchemas(),result=build({},schemas),graph=structuredClone(result.graph);
  const original=graph.nodes.find(node=>node.type===prefix+'ModelStudio'),other={...structuredClone(original),id:100};
  const lora=graph.nodes.find(node=>node.type===prefix+'LoRAStudio'),slot=lora.inputs.findIndex(input=>input.name==='model');
  graph.nodes.push(other);graph.last_node_id=100;graph.links.push([1,100,0,lora.id,slot,'MODEL']);graph.last_link_id=1;lora.inputs[slot].link=1;other.outputs[0].links.push(1);
  const before=structuredClone(graph),normalized=normalizeWorkflow(graph,schemas).prompt;
  assert.deepEqual(normalized[String(lora.id)].inputs.model,['100',0]);
  assert.deepEqual(normalized[String(lora.id)].inputs.clip,['100',1],'the explicit MODEL/CLIP branch stays paired');
  assert.deepEqual(graph,before);
});

test('wireless normalization does not expand missing-input validation to unrelated native or custom graph nodes',()=>{
  const schemas={ExternalConsumer:{input:{required:{image:['IMAGE']}},output:[]}},graph={version:.4,nodes:[{id:1,type:'ExternalConsumer',inputs:[{name:'image',type:'IMAGE',link:null}],widgets_values:[]}],links:[]};
  const before=structuredClone(graph),normalized=normalizeWorkflow(graph,schemas);
  assert.deepEqual(normalized.prompt['1'].inputs,{});assert.deepEqual(graph,before);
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
    assert.equal(recipe.available, true, 'all installed loader slots still allow an explicit manual bundle');
    assert.equal(recipe.manualReady, true);
    assert.equal(recipe.setupRequired, true);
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
    assert.equal(result.graph.links.length,3,'only the model modifier input, sampler and refiner connections remain visible');
    for(const [linkId,sourceId,slot,targetId,inputSlot,type]of result.graph.links){
      const source=result.graph.nodes.find(node=>node.id===sourceId),target=result.graph.nodes.find(node=>node.id===targetId);
      assert.ok(source.type==='ModelSamplingAuraFlow'||target.type==='ModelSamplingAuraFlow');assert.equal(type,'MODEL');
      assert.equal(target.inputs[inputSlot].link,linkId);assert.ok(source.outputs[slot].links.includes(linkId));assert.ok(source.order<target.order);
    }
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
  const externalOnly = imageFixtureSchemas();
  delete externalOnly.SeedVR2Conditioning;
  for (const type of ['SeedVR2LoadDiTModel', 'SeedVR2LoadVAEModel', 'SeedVR2VideoUpscaler']) externalOnly[type] = { input: {} };
  externalOnly[prefix + 'UpscaleStudio'].input.required.external_model = ['COMBO', { options: ['external.safetensors'], default: 'external.safetensors' }];
  externalOnly[prefix + 'UpscaleStudio'].input.required.external_vae = ['COMBO', { options: ['external-vae.safetensors'], default: 'external-vae.safetensors' }];
  assert.equal(listImageRecipes(imageFixtureSnapshot(), externalOnly)[0].optionalUpscale, false);
  assert.throws(() => build({ includeUpscale: true }, externalOnly), { code: 'processing_unavailable' });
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

test('native automatic VAE defaults are preserved and preflight checks the matching dependencies', () => {
  const schemas = imageFixtureSchemas();
  schemas[prefix + 'UpscaleStudio'].input.required.tile_size[1].default = 0;
  schemas.VAEEncode = { input: { required: {} } };
  schemas.VAEDecode = { input: { required: {} } };
  delete schemas.VAEEncodeTiled;
  delete schemas.VAEDecodeTiled;
  assert.equal(listImageRecipes(imageFixtureSnapshot(), schemas)[0].optionalUpscale, true);
  assert.equal(inputs(build({ includeUpscale: true }, schemas), 'UpscaleStudio').tile_size, 0);
  for (const type of ['VAEEncode', 'VAEDecode']) {
    const absent = structuredClone(schemas); delete absent[type];
    assert.throws(() => build({ includeUpscale: true }, absent), { code: 'processing_unavailable' });
  }
  const manual = imageFixtureSchemas();
  assert.equal(listImageRecipes(imageFixtureSnapshot(), manual)[0].optionalUpscale, true);
  delete manual.VAEDecodeTiled;
  assert.equal(listImageRecipes(imageFixtureSnapshot(), manual)[0].optionalUpscale, false);
});

test('Composer VAE choices override installed defaults and stay exact across editable workflow and result reuse', () => {
  const schemas = imageFixtureSchemas();
  schemas.VAEEncode = { input: { required: {} } };
  schemas.VAEDecode = { input: { required: {} } };
  schemas[prefix + 'UpscaleStudio'].input.required.tile_overlap[1].default = 128;
  for (const [tileSize, tileOverlap] of [[0, 128], [64, 0], [2048, 256], [4096, 1024]]) {
    const result = build({ includeUpscale: true, upscale: { target: '4k', tileSize, tileOverlap } }, schemas);
    assert.equal(inputs(result, 'UpscaleStudio').tile_size, tileSize);
    assert.equal(inputs(result, 'UpscaleStudio').tile_overlap, tileOverlap);
    assert.deepEqual(result.settings.upscale, { target: '4k', tileSize, tileOverlap });
    assert.deepEqual(result.graph.extra.awiw_composer.settings.upscale, result.settings.upscale);
    assert.equal(result.graph.extra.awiw_template.upscale.tileSize, tileSize);
    assert.equal(result.graph.extra.awiw_template.upscale.tileOverlap, tileOverlap);
    assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
    assert.deepEqual(build(result.settings, schemas).settings.upscale, result.settings.upscale);
  }
  const inherited = build({ includeUpscale: true, upscale: { target: '2k' } }, schemas);
  assert.deepEqual(inherited.settings.upscale, { target: '2k', tileSize: 1024, tileOverlap: 128 },
    'requests without an override retain and record the connected node defaults');
});

test('upscale preflight uses the requested VAE mode even when it differs from installed defaults', () => {
  const tiledOnly = imageFixtureSchemas();
  const modes = listImageRecipes(imageFixtureSnapshot(), tiledOnly)[0].processing.upscale.vaeModes;
  assert.equal(modes.auto.available, false);
  assert.equal(modes.manual.available, true);
  assert.throws(() => build({ includeUpscale: true, upscale: { tileSize: 0 } }, tiledOnly),
    error => error.code === 'processing_unavailable' && /VAEEncode.*VAEDecode/.test(error.message));
  assert.equal(inputs(build({ includeUpscale: true, upscale: { tileSize: 2048, tileOverlap: 128 } }, tiledOnly), 'UpscaleStudio').tile_size, 2048);
  const autoOnly = structuredClone(tiledOnly);
  autoOnly.VAEEncode = { input: { required: {} } }; autoOnly.VAEDecode = { input: { required: {} } };
  delete autoOnly.VAEEncodeTiled; delete autoOnly.VAEDecodeTiled;
  assert.equal(inputs(build({ includeUpscale: true, upscale: { tileSize: 0 } }, autoOnly), 'UpscaleStudio').tile_size, 0);
  assert.throws(() => build({ includeUpscale: true, upscale: { tileSize: 2048 } }, autoOnly),
    error => error.code === 'processing_unavailable' && /VAEEncodeTiled.*VAEDecodeTiled/.test(error.message));
});

test('invalid VAE tile and overlap settings fail before upscale submission', () => {
  for (const upscale of [
    { tileSize: null }, { tileSize: '0' }, { tileSize: -64 }, { tileSize: 1 }, { tileSize: 65 }, { tileSize: 4160 },
    { tileOverlap: null }, { tileOverlap: '128' }, { tileOverlap: -8 }, { tileOverlap: 7 }, { tileOverlap: 1032 },
    { tileSize: 64, tileOverlap: 64 }, { tileSize: 128, tileOverlap: 256 }, { tile_size: 512 },
  ]) assert.throws(() => build({ includeUpscale: true, upscale }), { code: 'invalid_upscale' }, JSON.stringify(upscale));
  const schemas = imageFixtureSchemas();
  schemas[prefix + 'UpscaleStudio'].input.required.tile_overlap[1].default = 128;
  assert.throws(() => build({ includeUpscale: true, upscale: { tileSize: 64 } }, schemas), { code: 'invalid_upscale' },
    'the inherited overlap must also fit the requested manual tile');
});
