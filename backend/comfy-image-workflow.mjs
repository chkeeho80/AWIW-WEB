import { isObject as plain } from './plain-values.mjs';
import { buildRecipe, listRecipes, validateRecipeInputs } from '../resources/awiw-comfy-nodes/web/WorkflowTemplates/workflow_recipes.js';
import { patchWirelessInputs, WIRELESS_SELECTION_PROPERTY } from '../resources/awiw-comfy-nodes/web/_awiw_core/wireless_autolink.js';
import { validatePrompt } from './comfy-workflows.mjs';
import { withComposerHint } from './comfy-composer-hints.mjs';
import { fail as appFail } from './app-error.mjs';
import { blendChosen, blendRows, cellSize } from '../shared/model-blend.js';

const PREFIX = 'Anythingwhatiwant_';
const scalarTypes = new Set(['STRING', 'INT', 'FLOAT', 'BOOLEAN', 'COMBO']);
const settingKeys = new Set(['recipeId', 'prompt', 'negativePrompt', 'width', 'height', 'modelName', 'clipName1', 'clipName2', 'vaeName',
  'generation', 'loras', 'output', 'includeRefiner', 'refiner', 'includeUpscale', 'upscale', 'blend', 'fromCell']);
// Mirrors Upscale Studio's native capability gate. These are node
// dependencies, not an alternate upscale recipe; native execution still owns it.
const upscaleDependencies = ['UNETLoader', 'VAELoader', 'ImageScaleBy', 'ImageFromBatch', 'ImageBatch', 'SeedVR2Preprocess',
  'SeedVR2Conditioning', 'KSampler', 'SeedVR2PostProcessing'];
const fail = (code, message) => appFail(400, message, code);
const choicesOf = spec => Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options;
const definitionsOf = schema => ({ ...schema?.input?.required, ...schema?.input?.optional });

function inputEntries(schema) {
  const result = [];
  for (const group of ['required', 'optional']) {
    const definitions = schema?.input?.[group] ?? {};
    const order = schema?.input_order?.[group] ?? Object.keys(definitions);
    // A stale input_order must not silently drop newly required inputs.
    for (const name of [...new Set([...order, ...Object.keys(definitions)])]) {
      if (definitions[name]) result.push([name, definitions[name], group]);
    }
  }
  return result;
}

function isWidget(spec) {
  return !spec?.[1]?.forceInput && (Array.isArray(spec?.[0]) || scalarTypes.has(spec?.[0]));
}

function defaultValue(spec) {
  const [type, options = {}] = spec;
  if (Object.hasOwn(options, 'default')) return structuredClone(options.default);
  const choices = choicesOf(spec);
  if (Array.isArray(choices)) return choices[0];
  if (type === 'STRING') return '';
  if (type === 'BOOLEAN') return false;
  if (type === 'INT' || type === 'FLOAT') return options.min ?? 0;
  return undefined;
}

function schemaChoices(schemas, type, name) {
  const values = choicesOf(definitionsOf(schemas?.[`${PREFIX}${type}`])[name]);
  return Array.isArray(values) ? [...new Set(values.filter(value => typeof value === 'string' && value && !value.startsWith('__')))] : [];
}

// Only generation slots belong to this purpose gate. Native checkpoint/UNET
// menus also supply selection, controls and upscaling and must stay intact.
export function filterImageModelInputs({ schemas, snapshot }, allowed = {}) {
  let nextSchemas = schemas, nextSnapshot = snapshot;
  for (const [role, field] of [['checkpoints', 'checkpoint_name'], ['diffusion_models', 'diffusion_name']]) {
    if (!Array.isArray(allowed[role])) continue;
    const names = new Set(allowed[role]);
    if (Array.isArray(snapshot?.assets?.[role])) {
      nextSnapshot = { ...nextSnapshot, assets: { ...nextSnapshot.assets, [role]: snapshot.assets[role].filter(name => names.has(name)) } };
    }
    const schema = nextSchemas?.[`${PREFIX}ModelStudio`];
    if (!schema) continue;
    const updated = structuredClone(schema);
    for (const group of ['required', 'optional']) {
      const spec = updated.input?.[group]?.[field];
      const values = choicesOf(spec);
      if (!Array.isArray(values)) continue;
      const filtered = values.filter(name => names.has(name));
      if (Array.isArray(spec[0])) spec[0] = filtered;
      else spec[1].options = filtered;
    }
    nextSchemas = { ...nextSchemas, [`${PREFIX}ModelStudio`]: updated };
  }
  return { schemas: nextSchemas, snapshot: nextSnapshot };
}

export function imageWorkflowSnapshot(snapshot, schemas) {
  return { ...snapshot, workflowOptions: {
    loras: schemaChoices(schemas, 'LoRAStudio', 'lora_name'),
    samplers: schemaChoices(schemas, 'SamplerStudio', 'sampler_name'),
    schedulers: schemaChoices(schemas, 'SamplerStudio', 'scheduler'),
    vaes: [...(snapshot?.assets?.vae ?? [])],
    modelSlots: Object.fromEntries([['checkpoint', 'checkpoint_name'], ['diffusion', 'diffusion_name'],
      ['clip1', 'clip_name1'], ['clip2', 'clip_name2'], ['vae', 'vae_name']]
      .map(([slot, name]) => [slot, schemaChoices(schemas, 'ModelStudio', name)])),
    modelCapabilities: { sourceKinds: schemaChoices(schemas, 'ModelStudio', 'source_kind'),
      clipModes: schemaChoices(schemas, 'ModelStudio', 'clip_mode'), clipTypes: schemaChoices(schemas, 'ModelStudio', 'clip_type'),
      vaeModes: schemaChoices(schemas, 'ModelStudio', 'vae_mode') },
  } };
}

function processingAvailability(schemas, tileSize) {
  const refinerReady = [`${PREFIX}ImageRefiner`, `${PREFIX}ImageRefinerFinalize`].every(type => schemas[type]?.input);
  const upscaleSchema = schemas[`${PREFIX}UpscaleStudio`];
  const definitions = definitionsOf(upscaleSchema);
  const selectedTileSize = tileSize ?? (definitions.tile_size && defaultValue(definitions.tile_size));
  const fileReady = name => {
    const value = definitions[name] && defaultValue(definitions[name]);
    // Formats this workflow's loaders accept, not the general model-file list in metadata.mjs.
    return typeof value === 'string' && /\.(safetensors|sft|pt|pth|bin|gguf)$/i.test(value)
      && choicesOf(definitions[name])?.includes(value);
  };
  const coreReady = Boolean(upscaleSchema?.input
    && upscaleDependencies.every(type => schemas[type]?.input)
    && fileReady('core_model') && fileReady('core_vae'));
  const vaeModes = Object.fromEntries([['auto', ['VAEEncode', 'VAEDecode']], ['manual', ['VAEEncodeTiled', 'VAEDecodeTiled']]]
    .map(([mode, dependencies]) => {
      const available = coreReady && dependencies.every(type => schemas[type]?.input);
      return [mode, { available,
        reasonCode: available ? '' : coreReady ? mode === 'auto' ? 'imageVaeAuto' : 'imageVaeManual' : 'imageUpscale',
        reasonValues: coreReady ? { nodes: dependencies.filter(type => !schemas[type]?.input) } : {},
        reason: available ? '' : coreReady
        ? `Update ComfyUI to provide ${dependencies.filter(type => !schemas[type]?.input).join(', ')} for ${mode === 'auto' ? 'automatic' : 'manual tiled'} VAE processing.`
        : 'Install the native ComfyUI SeedVR2 nodes, model and VAE to use Upscale Studio.' }];
    }));
  const selectedMode = vaeModes[selectedTileSize === 0 ? 'auto' : 'manual'];
  return {
    refiner: { available: refinerReady, reason: refinerReady ? '' : 'Install or update the AWIW Image Refiner nodes.', reasonCode: refinerReady ? '' : 'imageRefiner', reasonValues: {} },
    upscale: { ...selectedMode, backend: selectedMode.available ? 'core' : '', vaeModes },
  };
}

function imageRecipeHint(recipe) {
  if (!recipe.reason) return { reasonTextCode: '', reasonValues: {} };
  if (recipe.reasonCode === 'catalog_unavailable') return { reasonTextCode: 'imageCatalogProfile', reasonValues: { model: recipe.name } };
  if (recipe.modelSelection) return { reasonTextCode: 'imageCheckpoint', reasonValues: {} };
  if (recipe.id === 'krea2-turbo') {
    const fields = (recipe.components || []).filter(item => item.status === (recipe.reasonCode === 'ambiguous_files' ? 'ambiguous' : 'missing'))
      .map(item => ({ model: 'primary', clip: 'encoder', clip2: 'encoder2', vae: 'vae' })[item.kind] || item.label);
    return { reasonTextCode: { catalog_unavailable: 'imageKreaCatalog', missing_files: 'imageKreaMissing', ambiguous_files: 'imageDuplicate', incompatible_profile: 'imageKreaProfile' }[recipe.reasonCode] || '', reasonValues: { fields } };
  }
  if (recipe.id === 'qwen-image-2.1') return { reasonTextCode: recipe.reasonCode === 'unsupported_runtime' ? 'imageQwenRuntime' : 'imageQwenFiles', reasonValues: {} };
  return { reasonTextCode: recipe.reasonCode === 'unsupported_runtime' ? 'imageModelRuntime' : 'imageModelBundle', reasonValues: { model: recipe.name } };
}

export function listImageRecipes(snapshot, schemas = {}) {
  const processing = processingAvailability(schemas);
  return listRecipes(imageWorkflowSnapshot(snapshot, schemas)).map(entry => {
    // An older running node pack can provide a valid catalog without a newer
    // recipe's profile. Its placeholder components are not evidence that model
    // files are absent. Keep this distinction in the shared UI/API catalog.
    const profileMissing = !entry.modelSelection && !snapshot?.profiles?.some(profile => profile?.id === entry.profileId);
    const recipe = profileMissing ? { ...entry,
      reasonCode: 'catalog_unavailable',
      reason: `This ComfyUI environment does not provide the ${entry.name} model profile. File availability is unverified. Check another registered environment, or review its AWIW node pack and refresh the live catalog.`,
      components: entry.components.map(component => ({ ...component, status: 'unknown' })),
    } : entry;
    const missingNodes = recipe.nodeTypes.filter(type => !schemas[type]?.input);
    const modelReady = recipe.defaultReady || recipe.manualReady;
    const unsupportedLoader = !modelReady && recipe.available;
    const filesStatus = profileMissing ? 'unverified'
      : recipe.components.some(component => component.status === 'ambiguous') ? 'ambiguous'
        : recipe.components.some(component => component.status === 'missing') || recipe.modelSelection && !recipe.modelChoices.length ? 'missing'
          : recipe.components.length && recipe.components.every(component => component.status === 'ready' && component.name) ? 'ready' : 'selection-required';
    const recoveryActions = recipe.defaultReady && !missingNodes.length ? [] : missingNodes.length || unsupportedLoader
      ? ['check-other-environments', 'review-runtime-nodes', 'refresh-catalog']
      : recipe.manualReady ? ['select-model-files', 'check-other-environments']
        : profileMissing ? ['check-other-environments', 'review-node-pack', 'refresh-catalog']
        : filesStatus === 'ambiguous' ? ['check-other-environments', 'resolve-duplicate-files', 'refresh-catalog']
          : ['check-other-environments', 'review-model-files', 'refresh-catalog'];
    return { ...recipe, optionalMultilineText: false,
      readiness: { profileStatus: recipe.modelSelection ? 'not-required' : profileMissing ? 'unavailable' : 'available', filesStatus },
      recoveryActions,
      optionalRefiner: processing.refiner.available, optionalUpscale: processing.upscale.available,
      processing: structuredClone(processing),
      missingNodes, manualReady: recipe.manualReady && !missingNodes.length,
      available: modelReady && !missingNodes.length,
      reasonCode: missingNodes.length ? 'missing_nodes' : unsupportedLoader ? 'unsupported_runtime' : recipe.reasonCode,
      // Keep the existing machine-readable failure codes. The more specific
      // presentation code is additive so native/API consumers remain compatible.
      ...(missingNodes.length ? { reasonTextCode: missingNodes.some(type => !type.startsWith(PREFIX)) ? 'imageNativeNodes' : 'imageAwiwNodes',
        reasonValues: { nodes: missingNodes.filter(type => !type.startsWith(PREFIX)) } }
        : unsupportedLoader ? { reasonTextCode: 'imageLoader', reasonValues: {} } : imageRecipeHint(recipe)),
      setupReasonTextCode: recipe.setupReason ? 'imageManualBundle' : '', setupReasonValues: {},
      reason: missingNodes.length ? missingNodes.some(type => !type.startsWith(PREFIX))
        ? `Update ComfyUI to provide the required ${missingNodes.filter(type => !type.startsWith(PREFIX)).join(', ')} node.`
        : 'Install or update the AWIW nodes in this ComfyUI environment.' : unsupportedLoader
          ? 'The connected Model Studio does not support the loader slots and types required by this recipe.' : recipe.reason,
    };
  });
}

// The installed schema supplies the same widget order/defaults as Comfy's
// frontend. The recipe and wireless compiler remain shared with the canvas.
function createSchemaNode(type, schemas) {
  const schema = schemas[type];
  if (!schema?.input || !Array.isArray(schema.output)) throw fail('missing_node', `${type} is unavailable. Install or update the AWIW nodes.`);
  const widgets = [], inputs = [];
  for (const [name, spec] of inputEntries(schema)) {
    const [inputType, options = {}] = spec;
    const widget = isWidget(spec);
    if (widget) {
      const choices = choicesOf(spec);
      widgets.push({ name, value: defaultValue(spec), options: Array.isArray(choices) ? { values: choices } : {} });
      if (options.control_after_generate === true) widgets.push({ name: 'control_after_generate', value: 'fixed', controlOnly: true, options: {} });
    }
    if (!widget || !options.socketless) inputs.push({ name, type: Array.isArray(inputType) ? 'COMBO' : inputType, link: null,
      ...(widget ? { widget: { name } } : {}) });
  }
  return {
    type, comfyClass: type, id: -1, mode: 0, order: 0, pos: [0, 0], size: [300, 200],
    properties: { 'Node name for S&R': type }, widgets, inputs,
    outputs: schema.output.map((type, index) => ({ name: schema.output_name?.[index] ?? type, type, links: [], slot_index: index })),
    setSize(size) { this.size = size; },
    serialize() { return structuredClone({ id: this.id, type: this.type, pos: this.pos, size: this.size,
      flags: {}, order: this.order, mode: this.mode, properties: this.properties, inputs: this.inputs,
      outputs: this.outputs, widgets_values: this.widgets.map(widget => widget.value) }); },
  };
}

function checkValue(type, name, spec, value) {
  const [kind, options = {}] = spec;
  const choices = choicesOf(spec);
  if (Array.isArray(choices)) {
    // Model Studio deliberately serializes unused component selectors empty;
    // its native mode-aware validator accepts these even if not in the menu,
    // and its preset_id only remembers where the files came from.
    const free = type === `${PREFIX}ModelStudio` && (name === 'preset_id' || value === '' &&
      ['checkpoint_name', 'diffusion_name', 'clip_name1', 'clip_name2', 'vae_name', 'secondary_diffusion_name'].includes(name));
    if (!free && !choices.includes(value)) throw fail('incompatible_node', `${type}: ${name} is not supported by the connected ComfyUI.`);
  } else if (kind === 'STRING' && typeof value !== 'string' || kind === 'BOOLEAN' && typeof value !== 'boolean') {
    throw fail('incompatible_node', `${type}: ${name} has an invalid value.`);
  } else if (kind === 'INT' || kind === 'FLOAT') {
    if (typeof value !== 'number' || !Number.isFinite(value) || (kind === 'INT' && !Number.isSafeInteger(value))
      || Number.isFinite(options.min) && value < options.min || Number.isFinite(options.max) && value > options.max) {
      throw fail('incompatible_node', `${type}: ${name} is outside the connected ComfyUI limits.`);
    }
  }
}

function validateExecutionGraph(graph, prompt, schemas) {
  const nodes = new Map(graph.nodes.map(node => [String(node.id), node]));
  for (const [id, entry] of Object.entries(prompt)) {
    const target = nodes.get(id), schema = schemas[entry.class_type], definitions = definitionsOf(schema);
    for (const name of Object.keys(schema.input.required ?? {})) {
      if (entry.inputs[name] === undefined) throw fail('incompatible_node', `${entry.class_type}: required input ${name} has no source.`);
    }
    for (const [name, value] of Object.entries(entry.inputs)) {
      const spec = definitions[name];
      if (!spec) throw fail('incompatible_node', `${entry.class_type}: unknown input ${name}.`);
      if (!Array.isArray(value)) { checkValue(entry.class_type, name, spec, value); continue; }
      const [sourceId, sourceSlot] = value, source = nodes.get(sourceId), output = source?.outputs?.[sourceSlot];
      const inputSlot = target.inputs.findIndex(input => input.name === name), input = target.inputs[inputSlot];
      if (!output || !input || input.type !== output.type) throw fail('incompatible_node', `${entry.class_type}: ${name} has an incompatible connection.`);
    }
  }
  // All executable edges, including invisible wireless inputs, participate in
  // cycle/type/order checks. Keep the recipe's actual UI wires unchanged.
  const visiting = new Set(), visited = new Set();
  function visit(id) {
    if (visiting.has(id)) throw fail('invalid_graph', 'The generated workflow contains a cycle.');
    if (visited.has(id)) return;
    visiting.add(id);
    for (const value of Object.values(prompt[id].inputs)) if (Array.isArray(value)) visit(value[0]);
    visiting.delete(id); visited.add(id);
    nodes.get(id).order = visited.size - 1;
  }
  for (const id of Object.keys(prompt)) visit(id);
}

function rememberWirelessSources(graph, patched) {
  const nodes = new Map(graph.nodes.map(node => [String(node.id), node]));
  for (const link of patched.links) {
    const source = nodes.get(link.source), target = nodes.get(link.target);
    if (!source?.type.startsWith(PREFIX) || !target?.type.startsWith(PREFIX)) continue;
    const input = target.inputs.find(input => input.name === link.input);
    if (!input || input.link != null) continue;
    target.properties[WIRELESS_SELECTION_PROPERTY] ??= {};
    target.properties[WIRELESS_SELECTION_PROPERTY][link.input] = {
      source_id: String(source.id), source_locator: String(source.id), source_type: source.type,
      source_output_index: link.output, source_output_name: source.outputs[link.output].name,
    };
  }
}

/** Compile an immutable executable recipe without a browser or active canvas. */
export function compileImageWorkflow({ settings, schemas, snapshot } = {}) {
  if (!plain(settings) || Object.keys(settings).some(key => !settingKeys.has(key))) throw fail('invalid_settings', 'Use the supported Image generation settings.');
  if (!plain(schemas)) throw withComposerHint(fail('catalog_unavailable', 'Refresh the connected ComfyUI node catalog.'), { reasonCode: 'refreshCatalog' });
  const source = imageWorkflowSnapshot(snapshot, schemas);
  const recipe = listImageRecipes(source, schemas).find(recipe => recipe.id === settings.recipeId);
  if (!recipe) throw fail('unknown_recipe', 'Choose an available Image recipe.');
  if (!recipe.available) throw withComposerHint(fail(recipe.reasonCode || 'recipe_unavailable', recipe.reason), recipe);
  if (recipe.setupRequired && Object.entries(recipe.modelFields).some(([key, field]) => !settings[key] || !field.choices.includes(settings[key]))) {
    throw withComposerHint(fail(recipe.reasonCode || 'invalid_model', recipe.setupReason), recipe, 'setupReason');
  }
  if (settings.blend !== undefined && !blendChosen(blendRows(settings.blend)))
    throw fail('invalid_blend', 'Mix two or three different models of one family, with whole shares that make ten.');
  if (settings.fromCell !== undefined && (typeof settings.fromCell !== 'boolean' || settings.fromCell && !settings.blend))
    throw fail('invalid_blend', 'Only a picture of mixed models can grow from the small one of its ratio.');
  try { validateRecipeInputs(settings); }
  catch (error) { error.statusCode ??= 400; throw error; }
  const upscaleDefinitions = definitionsOf(schemas[`${PREFIX}UpscaleStudio`]);
  const selectedUpscale = settings.includeUpscale === true ? { ...settings.upscale,
    tileSize: settings.upscale?.tileSize ?? (upscaleDefinitions.tile_size && defaultValue(upscaleDefinitions.tile_size)),
    tileOverlap: settings.upscale?.tileOverlap ?? (upscaleDefinitions.tile_overlap && defaultValue(upscaleDefinitions.tile_overlap)),
  } : settings.upscale;
  try { if (settings.includeUpscale === true) validateRecipeInputs({ ...settings, upscale: selectedUpscale }); }
  catch (error) { error.statusCode ??= 400; throw error; }
  const processing = processingAvailability(schemas, selectedUpscale?.tileSize);
  for (const [flag, name] of [['includeRefiner', 'refiner'], ['includeUpscale', 'upscale']]) {
    if (settings[flag] === true && !processing[name].available) throw withComposerHint(fail('processing_unavailable', processing[name].reason), processing[name]);
  }
  const prepared = {
    recipeId: settings.recipeId, prompt: '', negativePrompt: '', width: recipe.defaults.width, height: recipe.defaults.height,
    modelName: '', clipName1: '', clipName2: '', vaeName: '', loras: [], includeRefiner: false, includeUpscale: false, ...structuredClone(settings),
    ...(selectedUpscale ? { upscale: structuredClone(selectedUpscale) } : {}),
    generation: { seed: recipe.defaults.seed, steps: recipe.defaults.steps, cfg: recipe.defaults.cfg,
      sampler: recipe.defaults.sampler, scheduler: recipe.defaults.scheduler, ...settings.generation },
  };
  let built;
  try {
    built = buildRecipe({ ...prepared, snapshot: source, useRefiner: prepared.includeRefiner, useUpscale: prepared.includeUpscale,
      ...(prepared.fromCell ? { cell: cellSize(prepared) } : {}),
      createNode: type => createSchemaNode(type, schemas) });
    const prompt = Object.fromEntries(built.nodes.map(node => [String(node.id), {
      class_type: node.type,
      inputs: Object.fromEntries(node.widgets.filter(widget => !widget.controlOnly).map(widget => [widget.name, widget.value])),
      _meta: { title: schemas[node.type].display_name ?? node.type },
    }]));
    const graph = built.workflow;
    // Family-specific core modifiers already have explicit MODEL connections.
    // Preserve them before native wireless resolution fills the remaining pins.
    for (const [, source, slot, target, inputIndex] of graph.links) {
      const node = graph.nodes.find(node => node.id === target);
      prompt[String(target)].inputs[node.inputs[inputIndex].name] = [String(source), slot];
    }
    const patched = patchWirelessInputs({ output: prompt, workflow: graph });
    validatePrompt(prompt);
    validateExecutionGraph(graph, prompt, schemas);
    rememberWirelessSources(graph, patched);
    const normalized = { ...prepared, modelName: built.settings.modelName, clipName1: built.settings.clipName1,
      clipName2: built.settings.clipName2, vaeName: built.settings.vaeName, output: built.settings.output,
      loras: structuredClone(built.settings.loras), ...(built.settings.blend ? { blend: built.settings.blend } : {}),
      refiner: built.settings.refiner ?? undefined,
      upscale: built.settings.upscale ? { target: built.settings.upscale.target,
        tileSize: built.settings.upscale.tileSize, tileOverlap: built.settings.upscale.tileOverlap } : undefined };
    graph.extra.awiw_composer = { version: 1, kind: 'image', settings: structuredClone(normalized),
      model_bundle: structuredClone(graph.extra.awiw_template.model_bundle),
      components: structuredClone(graph.extra.awiw_template.components) };
    return { prompt, graph, settings: normalized, recipeId: recipe.id, name: built.name };
  } catch (error) {
    error.statusCode ??= 400;
    throw error;
  } finally { built?.dispose(); }
}
