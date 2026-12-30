import { listRecipes } from '../resources/awiw-comfy-nodes/web/WorkflowTemplates/workflow_recipes.js';
import { validatePrompt } from './comfy-workflows.mjs';
import { inspectUnionInpaint, inspectStructureGuide, inspectDepthGuide, inspectAuxGuide, inspectStructureGuideModes, normalizeStructureGuide, QWEN_UNION_RECIPE, QWEN_UNION_GUIDED_RECIPE, unionSamplingSize, unionSamplingSchedule } from './comfy-image-edit-engine.mjs';
import { PLACE_WORDS } from './comfy-image-edit-places.mjs';
import { IMAGE_EDIT_OPERATIONS, imageEditInstruction, isPreparedReferenceRemoval } from './comfy-image-edit-prompts.mjs';
import { spokenInstruction } from '../shared/spoken-edit.js';
import { expandAutogrowInputs } from './comfy-autogrow-inputs.mjs';
import { imageEditGenerationOptions } from './comfy-image-edit-generation-options.mjs';
import { processingAvailability } from './comfy-image-workflow.mjs';
import { fail as appFail } from './app-error.mjs';

const EDIT_RECIPE = 'qwen-image-2.1-edit';
const FLUX3_EDIT_RECIPE = 'flux3-reference-edit';
const MOSS_EDIT_RECIPE = 'moss-image-edit';
export const MOSS_EDIT_ENGINE = 'moss-reference-edit';
export const IDEOGRAM_EDIT_ENGINE = 'ideogram-reference-edit';
const ideogramEditingNodes = ['LoadImage', 'LoadImageMask', 'UNETLoader', 'CLIPLoader', 'VAELoader', 'CLIPTextEncode', 'ReferenceMultiLatent', 'Ideogram4Scheduler',
  'KSamplerSelect', 'RandomNoise', 'BasicGuider', 'SamplerCustomAdvanced', 'VAEDecode', 'ImageScale', 'ImageCompositeMasked', 'JoinImageWithAlpha', 'SaveImage'];
const mossEditingNodes = ['LoadImage', 'UNETLoader', 'CLIPLoader', 'VAELoader', 'LoraLoaderModelOnly',
  'TextEncodeMOSSImageEdit', 'EmptyFlux2LatentImage', 'ModelSamplingAuraFlow', 'SkipLayerGuidanceDiTSimple', 'KSampler', 'VAEDecode', 'ImageScale', 'SaveImage'];
const SELECT_RECIPE = 'sam3-selection', PLACES_RECIPE = 'sam3-places';
const scalarTypes = new Set(['STRING', 'INT', 'FLOAT', 'BOOLEAN', 'COMBO']);
const selectionNodes = ['CheckpointLoaderSimple', 'LoadImage', 'PrimitiveString', 'SAM3_Detect', 'MaskToImage', 'PreviewImage'];
const editingNodes = ['LoadImage', 'LoadImageMask', 'MaskToImage', 'UNETLoader', 'CLIPLoader', 'VAELoader',
  'TextEncodeQwenImage21', 'KSampler', 'VAEDecode', 'ImageScale', 'ImageCompositeMasked', 'JoinImageWithAlpha', 'SaveImage'];
const flux3EditingNodes = ['LoadImage', 'LoadImageMask', 'UNETLoader', 'CLIPLoader', 'VAELoader',
  'CLIPTextEncode', 'ConditioningZeroOut', 'ReferenceMultiLatent', 'KSampler', 'VAEDecode', 'ImageScale', 'ImageCompositeMasked', 'JoinImageWithAlpha', 'SaveImage'];
const nativeEditingNodes = ['LoadImage', 'LoadImageMask', 'UNETLoader', 'CLIPLoader', 'VAELoader',
  'TextEncodeQwenImage21', 'VAEDecode', 'ImageScale', 'ImageCompositeMasked', 'JoinImageWithAlpha', 'SaveImage'];
const guidedGenerationNodes = ['LoadImage', 'UNETLoader', 'CLIPLoader', 'VAELoader', 'TextEncodeQwenImage21', 'VAEDecode', 'ImageScale', 'SaveImage'];
const fail = (code, message) => appFail(400, message, code);
const definitionsOf = schema => ({ ...schema?.input?.required, ...schema?.input?.optional });
const choicesOf = spec => Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options;
const typeOf = spec => Array.isArray(spec?.[0]) ? 'COMBO' : spec?.[0];
const choices = (schemas, type, name) => choicesOf(definitionsOf(schemas?.[type])[name]) ?? [];

function flux3GenerationSupport(schemas) {
  const latent = schemas?.EmptyFlux2LatentImage, loader = schemas?.LoraLoader;
  const inputs = definitionsOf(loader), latentInputs = definitionsOf(latent);
  const loraAvailable = loader?.output?.[0] === 'MODEL' && loader?.output?.[1] === 'CLIP'
    && inputs.model?.[0] === 'MODEL' && inputs.clip?.[0] === 'CLIP' && inputs.strength_model?.[0] === 'FLOAT' && inputs.strength_clip?.[0] === 'FLOAT'
    && Array.isArray(choicesOf(inputs.lora_name));
  return { outputSize: { available: Boolean(latent?.output?.[0] === 'LATENT' && latentInputs.width?.[0] === 'INT' && latentInputs.height?.[0] === 'INT' && latentInputs.batch_size?.[0] === 'INT'), min: 512, max: 2048, step: 64, fullFrameOnly: true },
    loraSupport: { available: Boolean(loraAvailable), maxCount: 64, model: true, clip: true, fullFrameOnly: true, choiceSource: 'native-image-catalog' } };
}

function schemaEntries(schema, inputs) {
  const entries = [];
  function visit(groups, prefix = '') {
    for (const group of ['required', 'optional']) {
      const definitions = groups?.[group] ?? {};
      const order = [...new Set([...(prefix ? [] : schema?.input_order?.[group] ?? []), ...Object.keys(definitions)])];
      for (const name of order) {
        const spec = definitions[name];
        if (!spec) continue;
        const key = prefix + name;
        if (spec[0] === 'COMFY_AUTOGROW_V3') {
          try { entries.push(...expandAutogrowInputs(key, spec, Object.keys(inputs))); }
          catch (error) { throw fail('incompatible_node', error.message); }
        } else if (spec[0] === 'COMFY_DYNAMICCOMBO_V3') {
          const options = spec[1]?.options ?? [], selected = inputs[key] ?? spec[1]?.default ?? options[0]?.key;
          const option = options.find(option => option.key === selected);
          if (!option) throw fail('incompatible_node', `Unsupported ${key} selection.`);
          entries.push([key, [options.map(option => option.key), spec[1]], group]);
          visit(option.inputs, key + '.');
        } else entries.push([key, spec, group]);
      }
    }
  }
  visit(schema?.input);
  return entries;
}

function defaultValue(spec) {
  const [type, options = {}] = spec;
  if (Object.hasOwn(options, 'default')) return structuredClone(options.default);
  const values = choicesOf(spec);
  if (Array.isArray(values)) return values[0];
  if (type === 'STRING') return '';
  if (type === 'BOOLEAN') return false;
  if (type === 'INT' || type === 'FLOAT') return options.min ?? 0;
}

function checkValue(type, name, spec, value) {
  const [kind, options = {}] = spec;
  const values = choicesOf(spec);
  // Uploaded files are new input files and need not be in a cached combo menu.
  const uploadedImage = ['LoadImage', 'LoadImageMask'].includes(type) && name === 'image';
  if (Array.isArray(values)) {
    if (!uploadedImage && !values.includes(value)) throw fail('incompatible_node', `${type}: ${name} is unavailable in this ComfyUI environment.`);
  } else if (kind === 'STRING' || kind === 'BOOLEAN') {
    if (typeof value !== (kind === 'STRING' ? 'string' : 'boolean')) throw fail('incompatible_node', `${type}: ${name} has an invalid value.`);
  } else if (kind === 'INT' || kind === 'FLOAT') {
    if (!Number.isFinite(value) || kind === 'INT' && !Number.isSafeInteger(value)
      || Number.isFinite(options.min) && value < options.min || Number.isFinite(options.max) && value > options.max) {
      throw fail('incompatible_node', `${type}: ${name} is outside the connected ComfyUI limits.`);
    }
  } else throw fail('incompatible_node', `${type}: ${name} requires a connected input.`);
}

// Native schemas supply widget order; autogrow sockets are expanded using the
// exact names submitted to Comfy, so the canvas and API share the same links.
function workflowBuilder(schemas, { name, recipeId, settings, kind }) {
  const prompt = {}, nodes = [], links = [];
  function add(type, supplied, title) {
    const schema = schemas?.[type];
    if (!schema?.input || !Array.isArray(schema.output)) throw fail('missing_node', `Update ComfyUI to provide ${type}.`);
    const inputs = structuredClone(supplied), entries = schemaEntries(schema, inputs);
    const definitions = Object.fromEntries(entries.map(([key, spec]) => [key, spec]));
    for (const key of Object.keys(inputs)) if (!definitions[key]) throw fail('incompatible_node', `${type}: required input ${key} is unavailable.`);
    const id = String(nodes.length + 1), graphInputs = [], widgets = [];
    for (const [key, spec, group] of entries) {
      const options = spec[1] ?? {}, isWidget = !options.forceInput && scalarTypes.has(typeOf(spec));
      if (isWidget) {
        if (inputs[key] === undefined) inputs[key] = defaultValue(spec);
        widgets.push(Array.isArray(inputs[key]) ? defaultValue(spec) : inputs[key]);
        if (options.control_after_generate) widgets.push('fixed');
      }
      if (inputs[key] === undefined && group === 'required') throw fail('incompatible_node', `${type}: required input ${key} has no source.`);
      if (!options.socketless || Array.isArray(inputs[key])) graphInputs.push({ name: key, type: typeOf(spec), link: null,
        ...(isWidget ? { widget: { name: key } } : {}) });
    }
    const node = { id: Number(id), type, pos: [(nodes.length % 4) * 380, Math.floor(nodes.length / 4) * 310], size: [340, 260],
      flags: {}, order: nodes.length, mode: 0, title: title ?? schema.display_name ?? type,
      properties: { 'Node name for S&R': type }, inputs: graphInputs,
      outputs: schema.output.map((type, slot) => ({ name: schema.output_name?.[slot] ?? type, type, links: [], slot_index: slot })),
      widgets_values: widgets };
    for (const [key, value] of Object.entries(inputs)) {
      if (!Array.isArray(value)) { checkValue(type, key, definitions[key], value); continue; }
      const [sourceId, slot] = value, source = nodes.find(node => String(node.id) === sourceId);
      const output = source?.outputs?.[slot], inputSlot = graphInputs.findIndex(input => input.name === key);
      if (value.length !== 2 || !Number.isInteger(slot) || !output || inputSlot < 0 || output.type !== graphInputs[inputSlot].type) {
        throw fail('incompatible_node', `${type}: ${key} has an incompatible connection.`);
      }
      const linkId = links.length + 1;
      graphInputs[inputSlot].link = linkId;
      output.links.push(linkId);
      links.push([linkId, source.id, slot, node.id, inputSlot, output.type]);
    }
    nodes.push(node);
    prompt[id] = { class_type: type, inputs, _meta: { title: node.title } };
    return slot => [id, slot ?? 0];
  }
  return { add, finish() {
    validatePrompt(prompt);
    const graph = { last_node_id: nodes.length, last_link_id: links.length, nodes, links, groups: [], config: {}, version: 0.4,
      extra: { awiw_composer: { version: 1, kind, recipeId, settings: structuredClone(settings) } } };
    return { prompt, graph, name, recipeId, settings: structuredClone(settings) };
  } };
}

function samModel(schemas) {
  const models = choices(schemas, 'CheckpointLoaderSimple', 'ckpt_name').filter(value => typeof value === 'string');
  for (const filename of ['sam3.1_multiplex_fp16.safetensors', 'sam3.pt']) {
    const candidates = models.filter(name => name.replaceAll('\\', '/').split('/').at(-1).toLowerCase() === filename);
    if (candidates.length) return candidates.find(name => name.toLowerCase() === filename) ?? candidates.sort()[0];
  }
  return '';
}

/** Ideogram 4.6 has no recipe of its own: its three files are known by name. */
function ideogramComponents(schemas) {
  const missing = ideogramEditingNodes.filter(type => !schemas[type]?.input || !Array.isArray(schemas[type]?.output));
  if (missing.length || !choices(schemas, 'CLIPLoader', 'type').includes('ideogram4')) throw fail('editing_unavailable', `Update ComfyUI to edit with Ideogram 4.6${missing.length ? ` (${missing.join(', ')})` : ''}.`);
  const names = { model: 'ideogram_4.6_int8_convrot.safetensors', clip: 'qwen3vl_8b_fp8_scaled.safetensors', vae: 'flux2-vae.safetensors' };
  // The usual file first, and another make of the same model when that one is not there.
  const file = (type, input, usual, pattern) => { const rows = choices(schemas, type, input).map(value => [value, String(value).replaceAll('\\', '/').split('/').at(-1).toLowerCase()]);
    return (rows.find(row => row[1] === usual) || rows.find(row => pattern.test(row[1])))?.[0]; };
  const found = { model: file('UNETLoader', 'unet_name', names.model, /^ideogram_4\.6.*\.safetensors$/), clip: file('CLIPLoader', 'clip_name', names.clip, /^qwen3vl_8b.*\.safetensors$/), vae: file('VAELoader', 'vae_name', names.vae, /^flux2-vae\.safetensors$/) };
  const absent = Object.keys(names).filter(key => !found[key]);
  if (absent.length) throw fail('editing_unavailable', `Add ${absent.map(key => names[key]).join(', ')} to ComfyUI to edit with Ideogram 4.6.`);
  return found;
}

function editComponents(schemas, snapshot, { engine = 'reference-edit' } = {}) {
  if (engine === IDEOGRAM_EDIT_ENGINE) return ideogramComponents(schemas);
  if (engine === MOSS_EDIT_ENGINE) return mossEditComponents(schemas, snapshot);
  const flux3 = engine === 'flux3-reference-edit';
  const recipe = listRecipes(snapshot).find(recipe => recipe.id === (flux3 ? 'flux3-image-klein' : 'qwen-image-2.1'));
  if (!recipe?.available) throw fail('editing_unavailable', recipe?.reason || `Refresh Model Studio to check the ${flux3 ? 'FLUX.3 Image Klein' : 'Qwen Image 2.1'} files.`);
  const byKind = Object.fromEntries(recipe.components.map(component => [component.kind, component.name]));
  for (const [type, input, value] of [['UNETLoader', 'unet_name', byKind.model], ['CLIPLoader', 'clip_name', byKind.clip], ['VAELoader', 'vae_name', byKind.vae],
    ['UNETLoader', 'weight_dtype', 'default'], ['CLIPLoader', 'type', flux3 ? 'flux3' : 'qwen_image']]) {
    if (!choices(schemas, type, input).includes(value)) throw fail('editing_unavailable', `${type}: ${input} is unavailable. Refresh the ComfyUI model catalog.`);
  }
  if (engine === 'reference-edit' || flux3) {
    for (const [input, value] of [['sampler_name', 'euler'], ['scheduler', 'simple']]) {
      if (!choices(schemas, 'KSampler', input).includes(value)) throw fail('editing_unavailable', `KSampler: ${input} is unavailable. Refresh the ComfyUI model catalog.`);
    }
    if (flux3) {
      const fields = definitionsOf(schemas.ReferenceMultiLatent), outputs = schemas.ReferenceMultiLatent?.output;
      const resize = fields.resolution?.[1]?.options?.find(option => option.key === 'resize');
      if (fields.resolution?.[0] !== 'COMFY_DYNAMICCOMBO_V3' || resize?.inputs?.required?.megapixels?.[0] !== 'FLOAT'
        || fields.positive?.[0] !== 'CONDITIONING' || fields.negative?.[0] !== 'CONDITIONING' || fields.vae?.[0] !== 'VAE'
        || outputs?.[0] !== 'CONDITIONING' || outputs?.[1] !== 'CONDITIONING' || outputs?.[2] !== 'LATENT') {
        throw fail('editing_unavailable', 'Update ComfyUI to support FLUX.3 reference-image conditioning.');
      }
      try { expandAutogrowInputs('images', fields.images, ['images.image0', 'images.image1']); }
      catch { throw fail('editing_unavailable', 'Update ComfyUI to support FLUX.3 reference images.'); }
      return byKind;
    }
    const imageInput = definitionsOf(schemas.TextEncodeQwenImage21).images;
    if (imageInput?.[0] !== 'COMFY_AUTOGROW_V3' || !['image_1', 'image_2'].every(name => imageInput[1]?.template?.names?.includes(name))) {
      throw fail('editing_unavailable', 'Update ComfyUI to support Qwen Image 2.1 reference images.');
    }
  }
  return byKind;
}

// Native MOSS Edit is a whole-image reference edit, not masked inpainting.
// Resolve the catalog's pinned SFT bundle and one explicitly identified edit
// adapter; a random adapter_model.safetensors is not an edit-model match.
function mossEditComponents(schemas, snapshot) {
  const unavailable = (reasonCode, message) => Object.assign(fail('editing_unavailable', message), { reasonCode });
  // A missing download cannot cure an old core. Inspect the actual native
  // input/output contracts before considering model-file readiness.
  for (const [type, input, value] of [['UNETLoader', 'weight_dtype', 'default'], ['CLIPLoader', 'type', 'moss_image'],
    ['KSampler', 'sampler_name', 'euler'], ['KSampler', 'scheduler', 'normal']]) {
    if (!choices(schemas, type, input).includes(value)) throw unavailable('moss_update_required', `Update ComfyUI: ${type}.${input} does not provide the native MOSS editing contract.`);
  }
  const fields = definitionsOf(schemas.TextEncodeMOSSImageEdit), output = schemas.TextEncodeMOSSImageEdit?.output;
  if (fields.clip?.[0] !== 'CLIP' || fields.prompt?.[0] !== 'STRING' || fields.vae?.[0] !== 'VAE'
    || fields.image_strength?.[0] !== 'FLOAT'
    || !choices(schemas, 'TextEncodeMOSSImageEdit', 'edit_format').includes('Moss-Image-Edit') || output?.[0] !== 'CONDITIONING')
    throw unavailable('moss_update_required', 'Update ComfyUI to provide the native MOSS-Image Edit instruction and reference-image inputs.');
  try { expandAutogrowInputs('images', fields.images, ['images.image_0']); }
  catch { throw unavailable('moss_update_required', 'Update ComfyUI to provide native MOSS-Image Edit reference-image conditioning.'); }
  for (const [type, expected, result] of [
    ['LoraLoaderModelOnly', { model: 'MODEL', strength_model: 'FLOAT' }, 'MODEL'],
    ['ModelSamplingAuraFlow', { model: 'MODEL', shift: 'FLOAT' }, 'MODEL'],
    ['SkipLayerGuidanceDiTSimple', { model: 'MODEL', single_layers: 'STRING', double_layers: 'STRING', start_percent: 'FLOAT', end_percent: 'FLOAT' }, 'MODEL'],
    ['EmptyFlux2LatentImage', { width: 'INT', height: 'INT', batch_size: 'INT' }, 'LATENT'],
  ]) {
    const definitions = definitionsOf(schemas[type]);
    if (schemas[type]?.output?.[0] !== result || Object.entries(expected).some(([name, kind]) => definitions[name]?.[0] !== kind))
      throw unavailable('moss_update_required', `Update ComfyUI to provide the native MOSS editing contract for ${type}.`);
  }
  const recipe = listRecipes(snapshot).find(recipe => recipe.id === 'moss-image-sft');
  if (!recipe?.available) {
    const reasonCode = recipe?.reasonCode === 'unsupported_runtime' ? 'moss_update_required'
      : recipe?.reasonCode === 'ambiguous_files' ? 'moss_components_ambiguous'
        : recipe?.reasonCode === 'incompatible_profile' ? 'moss_model_incompatible' : 'moss_components_missing';
    throw unavailable(reasonCode, recipe?.reason || 'Add the MOSS-Image-SFT model, Qwen3.5 encoder and Flux.2 VAE through Model Hub.');
  }
  const components = Object.fromEntries(recipe.components.map(component => [component.kind, component.name]));
  if (!recipe.defaultReady) throw unavailable('moss_model_incompatible', 'The selected MOSS files do not match the supported SFT, encoder and VAE formats. Refresh Model Studio and choose the supported bundle.');
  for (const [type, input, value] of [['UNETLoader', 'unet_name', components.model], ['CLIPLoader', 'clip_name', components.clip], ['VAELoader', 'vae_name', components.vae]]) {
    if (!choices(schemas, type, input).includes(value)) throw unavailable('moss_components_missing', `Refresh the ComfyUI model catalog: the recorded ${type}.${input} file is no longer available.`);
  }
  const loras = [...new Set(choices(schemas, 'LoraLoaderModelOnly', 'lora_name').filter(name => typeof name === 'string'
    && /(?:^|\/)(?:moss-image-edit\/adapter_model|moss_image_edit)\.safetensors$/i.test(name.replaceAll('\\', '/'))))];
  if (!loras.length) throw unavailable('moss_edit_lora_missing', 'Add the MOSS Image Edit LoRA through Model Hub (moss-image-edit/adapter_model.safetensors), then refresh.');
  if (loras.length !== 1) throw unavailable('moss_edit_lora_ambiguous', 'More than one MOSS Edit LoRA matches. Resolve the duplicate adapter files before editing.');
  return { ...components, lora: loras[0] };
}

function mossEditCapability(schemas, snapshot) {
  try {
    const missing = mossEditingNodes.filter(type => !schemas[type]?.input || !Array.isArray(schemas[type]?.output));
    if (missing.length) throw Object.assign(fail('editing_unavailable', `Update ComfyUI to provide ${missing.join(', ')}.`), { reasonCode: 'moss_update_required' });
    const components = mossEditComponents(schemas, snapshot);
    return { available: true, reason: '', recipeId: MOSS_EDIT_RECIPE, modelBundleId: 'moss-image-sft', editBundleId: 'moss-image-edit',
      defaultSteps: 30, generationMode: 'whole-image', maskSupported: false, multiReferenceSupported: true, maxReferences: 3, components };
  } catch (error) {
    return { available: false, reasonCode: error.reasonCode || 'moss_model_incompatible', reason: error.message, recipeId: MOSS_EDIT_RECIPE,
      modelBundleId: 'moss-image-sft', editBundleId: 'moss-image-edit', defaultSteps: 30, generationMode: 'whole-image', maskSupported: false, multiReferenceSupported: false };
  }
}

/** The schedule Ideogram 4.6 is made for (the node's own defaults are those of Ideogram 4). */
const IDEOGRAM_SCHEDULE = Object.freeze({ mu: 1.25, std: 2.25, alpha: 0.25 });

export function inspectEditCapabilities({ schemas = {}, snapshot } = {}) {
  const selectionMissing = selectionNodes.filter(type => !schemas[type]?.input || !Array.isArray(schemas[type]?.output));
  const model = samModel(schemas);
  const pointInputs = definitionsOf(schemas.SAM3_Detect);
  const selectionReason = selectionMissing.length ? `Update ComfyUI to provide ${selectionMissing.join(', ')}.`
    : !pointInputs.positive_coords || !pointInputs.negative_coords ? 'Update ComfyUI to support positive and negative SAM3 clicks.'
      : !model ? 'Add the SAM3.1 checkpoint to ComfyUI and refresh the model catalog.' : '';
  let editingReason = '';
  try {
    const missing = editingNodes.filter(type => !schemas[type]?.input || !Array.isArray(schemas[type]?.output));
    if (missing.length) throw fail('editing_unavailable', `Update ComfyUI to provide ${missing.join(', ')}.`);
    editComponents(schemas, snapshot);
  } catch (error) { editingReason = error.message; }
  let flux3Reason = '';
  try {
    const missing = flux3EditingNodes.filter(type => !schemas[type]?.input || !Array.isArray(schemas[type]?.output));
    if (missing.length) throw fail('editing_unavailable', `Update ComfyUI to provide ${missing.join(', ')}.`);
    editComponents(schemas, snapshot, { engine: 'flux3-reference-edit' });
  } catch (error) { flux3Reason = error.message; }
  function nativeCapability(patch, nodeTypes) {
    if (!patch.available) return patch;
    try {
      const missing = nodeTypes.filter(type => !schemas[type]?.input || !Array.isArray(schemas[type]?.output));
      if (missing.length) throw fail('editing_unavailable', `Update ComfyUI to provide ${missing.join(', ')}.`);
      editComponents(schemas, snapshot, { engine: 'native-inpaint' });
      return patch;
    } catch (error) {
      return { ...patch, available: false, reasonCode: error.code || 'editing_unavailable', reason: error.message };
    }
  }
  const nativeInpaint = nativeCapability(inspectUnionInpaint(schemas), nativeEditingNodes);
  const guided = nativeCapability(inspectUnionInpaint(schemas, { guided: true }), guidedGenerationNodes);
  const mossReferenceEdit = mossEditCapability(schemas, snapshot);
  let ideogramReason = '';
  try { ideogramComponents(schemas); } catch (error) { ideogramReason = error.message; }
  const keepRest = definitionsOf(schemas.Ideogram46Snapback).reference?.[0] === 'IMAGE' && Boolean(schemas.SplitImageWithAlpha?.input);
  // Made for changing a picture by saying it: the first of these that is ready is used unless the person chose another.
  const spokenEngines = [[IDEOGRAM_EDIT_ENGINE, !ideogramReason], ['reference-edit', !editingReason], ['flux3-reference-edit', !flux3Reason]].filter(row => row[1]).map(row => row[0]);
  return { selection: { available: !selectionReason, model, reason: selectionReason, places: !selectionReason && definitionsOf(schemas.SAM3_Detect).conditioning?.[0] === 'CONDITIONING' && Boolean(schemas.ImageBatch?.input) }, structureGuide: inspectStructureGuideModes(schemas),
    editing: { spokenEngines, keepRest, ideogramReferenceEdit: { available: !ideogramReason, reason: ideogramReason, defaultSteps: 12 }, available: !ideogramReason || !editingReason || nativeInpaint.available || !flux3Reason || mossReferenceEdit.available, recipeId: EDIT_RECIPE,
      engine: 'reference-edit', preferredEngine: nativeInpaint.available ? 'native-inpaint' : !editingReason ? 'reference-edit' : !flux3Reason ? 'flux3-reference-edit' : mossReferenceEdit.available ? MOSS_EDIT_ENGINE : 'reference-edit', nativeInpaint,
      referenceEdit: { available: !editingReason, reason: editingReason }, nativeGuidedGeneration: guided,
      flux3ReferenceEdit: { available: !flux3Reason, reason: flux3Reason, recipeId: FLUX3_EDIT_RECIPE, modelBundleId: 'flux3-image-klein', defaultSteps: 16, ...flux3GenerationSupport(schemas) },
      mossReferenceEdit, reason: !ideogramReason || nativeInpaint.available || !flux3Reason || mossReferenceEdit.available ? '' : editingReason } };
}

function relativePath(value, label) {
  if (typeof value !== 'string' || !value || value.length > 512 || /[\x00-\x1f:]/.test(value)) throw fail('invalid_file', `${label} must be a ComfyUI relative filename.`);
  const path = value.replaceAll('\\', '/');
  if (path.startsWith('/') || path.split('/').some(part => !part || part === '.' || part === '..')) throw fail('invalid_file', `${label} must stay inside its ComfyUI folder.`);
  return path;
}

export function compileSelectionWorkflow({ schemas, model, sourceFile, points } = {}) {
  const capability = inspectEditCapabilities({ schemas }).selection;
  if (!capability.available) throw fail('selection_unavailable', capability.reason);
  if (!choices(schemas, 'CheckpointLoaderSimple', 'ckpt_name').includes(model)
    || !/^(sam3\.1_multiplex_fp16\.safetensors|sam3\.pt)$/i.test(String(model).replaceAll('\\', '/').split('/').at(-1))) {
    throw fail('invalid_model', 'Choose an installed SAM3 checkpoint.');
  }
  if (!Array.isArray(points) || !points.length || points.length > 64 || !points.some(point => point?.label === 1)
    || points.some(point => !point || ![0, 1].includes(point.label) || ['x', 'y'].some(key => !Number.isInteger(point[key]) || point[key] < 0 || point[key] > 32767))) {
    throw fail('invalid_points', 'Use 1–64 image-pixel clicks, including at least one positive selection.');
  }
  const cleanPoints = points.map(({ x, y, label }) => ({ x, y, label }));
  const settings = { model, sourceFile: relativePath(sourceFile, 'Source image'), points: cleanPoints };
  const workflow = workflowBuilder(schemas, { name: 'SAM3 selection', recipeId: SELECT_RECIPE, settings, kind: 'image-selection' });
  const image = workflow.add('LoadImage', { image: settings.sourceFile }, 'Source image');
  const checkpoint = workflow.add('CheckpointLoaderSimple', { ckpt_name: model });
  const pointNode = label => workflow.add('PrimitiveString', { value: JSON.stringify(cleanPoints.filter(point => point.label === label).map(({ x, y }) => ({ x, y }))) }, label ? 'Include clicks' : 'Exclude clicks');
  const positive = pointNode(1), negative = pointNode(0);
  const mask = workflow.add('SAM3_Detect', { model: checkpoint(), image: image(), threshold: 0.5, refine_iterations: 1,
    individual_masks: false, positive_coords: positive(), negative_coords: negative() });
  const preview = workflow.add('MaskToImage', { mask: mask() });
  workflow.add('PreviewImage', { images: preview() }, 'Selection mask');
  return workflow.finish();
}

/** One mask for each of PLACE_WORDS, in that order, as one row of pictures (backend/comfy-image-edit-places.mjs reads them). */
export function compilePlacesWorkflow({ schemas, model, sourceFile } = {}) {
  const capability = inspectEditCapabilities({ schemas }).selection;
  if (!capability.available || !capability.places) throw fail('selection_unavailable', capability.reason || 'Update ComfyUI to find parts of a picture by words.');
  const settings = { model, sourceFile: relativePath(sourceFile, 'Source image'), words: [...PLACE_WORDS] };
  const workflow = workflowBuilder(schemas, { name: 'Parts of the picture', recipeId: PLACES_RECIPE, settings, kind: 'image-selection' });
  const image = workflow.add('LoadImage', { image: settings.sourceFile }, 'Source image'), checkpoint = workflow.add('CheckpointLoaderSimple', { ckpt_name: model });
  const masks = PLACE_WORDS.map(word => {
    const said = workflow.add('CLIPTextEncode', { clip: checkpoint(1), text: word }, word);
    const mask = workflow.add('SAM3_Detect', { model: checkpoint(), image: image(), conditioning: said(), threshold: 0.5, refine_iterations: 1, individual_masks: false });
    return workflow.add('MaskToImage', { mask: mask() })();
  });
  const row = masks.reduce((before, next) => workflow.add('ImageBatch', { image1: before, image2: next })());
  workflow.add('PreviewImage', { images: row }, 'Parts');
  return workflow.finish();
}

// A picture made larger by the pack's Upscale Image: SeedVR2, or one of the upscale models on this PC. Models that only
// clean a picture (1x) are not offered.
const UPSCALE = 'Anythingwhatiwant_UpscaleStudio', CLEANERS = /^(?:x1|1x)[-_]|scunet/i;
export function enlargeWays(schemas) {
  const { available } = processingAvailability(schemas).upscale;
  const models = (choices(schemas, UPSCALE, 'engine').includes('upscale-model') ? choices(schemas, UPSCALE, 'upscale_model') : []).filter(name => /\.(safetensors|sft|pt|pth|bin)$/i.test(name));
  return [{ id: 'seedvr2', name: 'SeedVR2', available, ...(available ? {} : { reason: 'SeedVR2 is not on this PC yet. Get its model and VAE in ComfyUI › Model Hub.' }) },
    ...models.map(id => ({ id, name: id.replaceAll('\\', '/').split('/').at(-1).replace(/\.[a-z]+$/i, ''), available: true })).filter(({ name }) => !CLEANERS.test(name))];
}
/** Without `filenamePrefix` the picture is only handed back; with it the engine keeps the file. */
export function compileEnlargeWorkflow({ schemas, sourceFile, way, scale, maxEdge = 0, filenamePrefix } = {}) {
  const found = enlargeWays(schemas).find(item => item.id === way);
  if (!found?.available) throw Object.assign(fail('enlarge_way_unavailable', found?.reason || 'This way of enlarging is not on this PC.'), { statusCode: 409 });
  const settings = { sourceFile: relativePath(sourceFile, 'Source image'), way, scale, maxEdge };
  const workflow = workflowBuilder(schemas, { name: 'Larger picture', recipeId: 'enlarge', settings, kind: 'image-upscale' });
  const image = workflow.add('LoadImage', { image: settings.sourceFile }, 'Picture');
  // A little more than asked, held at the edge: the picture comes out at the size to the pixel.
  const large = workflow.add(UPSCALE, { image: image(), scale_mode: 'custom', custom_scale: Math.min(8, Math.ceil(scale * 100) / 100), max_edge: maxEdge,
    ...(way === 'seedvr2' ? { engine: 'seedvr2' } : { engine: 'upscale-model', upscale_model: way }) });
  if (filenamePrefix) workflow.add('SaveImage', { images: large(), filename_prefix: filenamePrefix }, 'Larger picture');
  else workflow.add('PreviewImage', { images: large() }, 'Larger picture');
  return workflow.finish();
}

export function compileStructureGuideWorkflow({ schemas, sourceFile, mode = 'canny', width, height, lowThreshold, highThreshold } = {}) {
  const guide = normalizeStructureGuide({ mode, lowThreshold, highThreshold });
  const capability = mode === 'canny' ? inspectStructureGuide(schemas) : mode === 'depth' ? inspectDepthGuide(schemas) : inspectAuxGuide(schemas, mode);
  if (!capability) throw Object.assign(fail('structure_extractor_unavailable', 'Import a prepared guide for this method.'), { statusCode: 409 });
  if (!capability.available) throw Object.assign(fail('structure_guide_unavailable', capability.reason), { statusCode: 409 });
  if (mode !== 'canny' && [width, height].some(value => !Number.isSafeInteger(value) || value < 1 || value > 16384)) {
    throw fail('invalid_guide_dimensions', 'Provide the source image dimensions for guide extraction.');
  }
  // Lotus's SD1.5 VAE requires 8-pixel dimensions. Bound inference to its
  // blueprint's 1024px working scale, then restore the original map dimensions.
  const scale = mode === 'depth' ? Math.min(1, 1024 / Math.max(width, height)) : 1;
  const extractionSize = mode === 'depth' ? { width: Math.max(64, Math.round(width * scale / 8) * 8), height: Math.max(64, Math.round(height * scale / 8) * 8) } : null;
  const settings = { sourceFile: relativePath(sourceFile, 'Source image'), structureGuide: guide,
    extractor: mode === 'canny' ? 'native-canny' : capability.extractor,
    ...(capability.nodeType ? { extractorNode: capability.nodeType, extractorParameters: { ...capability.parameters }, requiredModels: [...capability.requiredModels] } : {}),
    ...(capability.model ? { extractorModel: capability.model } : {}), ...(capability.vae ? { extractorVae: capability.vae } : {}),
    ...(extractionSize ? { width, height, extractionSize } : {}) };
  const workflow = workflowBuilder(schemas, { name: `${mode} structure guide`, recipeId: `${mode}-structure-guide`, settings, kind: 'image-structure-guide' });
  const source = workflow.add('LoadImage', { image: settings.sourceFile }, 'Source image');
  let map;
  if (mode === 'canny') {
    map = workflow.add('Canny', { image: source(), low_threshold: guide.lowThreshold, high_threshold: guide.highThreshold }, 'Structure edges');
  } else if (mode === 'depth') {
    const image = workflow.add('ImageScale', { image: source(), upscale_method: 'lanczos', ...extractionSize, crop: 'disabled' }, 'Depth extraction size');
    const model = workflow.add('UNETLoader', { unet_name: capability.model, weight_dtype: 'default' }, 'Lotus Depth D');
    const vae = workflow.add('VAELoader', { vae_name: capability.vae }, 'Lotus SD1.5 VAE');
    const latent = workflow.add('VAEEncode', { pixels: image(), vae: vae() });
    const condition = workflow.add('LotusConditioning', {});
    const guider = workflow.add('BasicGuider', { model: model(), conditioning: condition() });
    const noise = workflow.add('DisableNoise', {});
    const sampler = workflow.add('KSamplerSelect', { sampler_name: 'euler' });
    const schedule = workflow.add('BasicScheduler', { model: model(), scheduler: 'normal', steps: 1, denoise: 1 });
    const sigmas = workflow.add('SetFirstSigma', { sigmas: schedule(), sigma: 999 });
    const sampled = workflow.add('SamplerCustomAdvanced', { noise: noise(), guider: guider(), sampler: sampler(), sigmas: sigmas(), latent_image: latent() });
    const decoded = workflow.add('VAEDecode', { samples: sampled(), vae: vae() });
    const inverted = workflow.add('ImageInvert', { image: decoded() }, 'Depth map');
    map = workflow.add('ImageScale', { image: inverted(), upscale_method: 'lanczos', width, height, crop: 'disabled' }, 'Source-sized depth guide');
  } else {
    const extracted = workflow.add(capability.nodeType, { image: source(), ...capability.parameters }, mode === 'pose' ? 'DWPose skeleton' : `${mode} map`);
    map = workflow.add('ImageScale', { image: extracted(), upscale_method: ['pose', 'scribble'].includes(mode) ? 'nearest-exact' : 'lanczos',
      width, height, crop: 'disabled' }, 'Source-sized structure guide');
  }
  workflow.add('PreviewImage', { images: map() }, 'Structure guide preview');
  return workflow.finish();
}

export function compileEditWorkflow({ schemas, snapshot, sourceFile, cropFile, maskFile, crop, operation,
  replacementPrompt = '', scenePrompt = '', referenceFile = '', moreReferenceFiles = [], selectionBounds, promptPreparation, engine = 'reference-edit', seed,
  generationMode, width, height, mossSettings, outputSize, loras, wholeFrame = false, spoken = null, keepRest = false, coveredFile = '',
  structureGuide = null, guideFile = '', controlStrength = 1,
  maskExpansion = 3, feather = 1, contextPadding = null,
  steps = engine === MOSS_EDIT_ENGINE ? 30 : engine === IDEOGRAM_EDIT_ENGINE ? 12 : engine === 'flux3-reference-edit' ? 16 : engine === 'native-inpaint' || operation === 'remove' ? 40 : 20, filenamePrefix } = {}) {
  const generationOptions = imageEditGenerationOptions({ engine, operation, generationMode, outputSize, loras, referenceFile, structureGuide });
  if (engine === MOSS_EDIT_ENGINE) {
    if (cropFile || maskFile || crop || selectionBounds || structureGuide || guideFile || promptPreparation)
      throw Object.assign(fail('moss_edit_scope_unsupported', 'MOSS editing supports one whole source image and up to three reference images, without masks, crop regions or structure guides.'), { statusCode: 409 });
    return compileMossEditWorkflow({ schemas, snapshot, sourceFile, referenceFiles: [referenceFile, ...moreReferenceFiles].filter(Boolean), operation, replacementPrompt, scenePrompt, generationMode,
      width, height, mossSettings, seed, steps, filenamePrefix });
  }
  if (!['reference-edit', 'native-inpaint', 'flux3-reference-edit', IDEOGRAM_EDIT_ENGINE].includes(engine)) throw fail('invalid_engine', 'Choose Ideogram 4.6, Reference edit, Fun Union or FLUX.3 reference edit.');
  const guide = normalizeStructureGuide(structureGuide);
  if (typeof controlStrength !== 'number' || !Number.isFinite(controlStrength) || engine === 'native-inpaint' && controlStrength <= 0) throw fail('invalid_control_strength', 'Use a positive Union control strength to retain the source context.');
  if (operation === 'remove' && (guide || guideFile)) {
    throw Object.assign(fail('structure_guide_remove_conflict', 'Disable outline guidance when removing content; it preserves the shapes being removed.'), { statusCode: 409 });
  }
  if (engine !== 'native-inpaint' && (guide || guideFile || controlStrength !== 1)) {
    throw Object.assign(fail('structure_guide_unsupported', 'Use Fun Union for structure guidance and control-strength settings.'), { statusCode: 409 });
  }
  if (Boolean(guide) !== Boolean(guideFile)) throw fail('invalid_structure_guide', 'Prepare the selected structure guide before creating an edit.');
  if (!Number.isInteger(maskExpansion) || maskExpansion < 0 || maskExpansion > 32
      || !Number.isInteger(feather) || feather < 0 || feather > 16
      || contextPadding !== null && (!Number.isInteger(contextPadding) || contextPadding < 32 || contextPadding > 512)) {
    throw fail('invalid_region_options', 'Use mask expansion 0–32, feather 0–16 and automatic or 32–512 pixels of context.');
  }
  const capability = inspectEditCapabilities({ schemas, snapshot }).editing;
  if (!capability.available) throw fail('editing_unavailable', capability.reason);
  if (engine === 'reference-edit' && !capability.referenceEdit.available) throw fail('editing_unavailable', capability.referenceEdit.reason);
  if (engine === IDEOGRAM_EDIT_ENGINE && !capability.ideogramReferenceEdit.available) throw fail('editing_unavailable', capability.ideogramReferenceEdit.reason);
  if (keepRest && !capability.keepRest) throw fail('keep_rest_unavailable', 'Update ComfyUI to keep the rest of the picture as it was.');
  if (keepRest && engine === 'native-inpaint') throw fail('keep_rest_unsupported', 'Fun Union changes only its selection already.');
  if (engine === 'flux3-reference-edit' && !capability.flux3ReferenceEdit.available) throw fail('editing_unavailable', capability.flux3ReferenceEdit.reason);
  if (engine === 'native-inpaint' && !capability.nativeInpaint.available) {
    throw Object.assign(fail('native_inpaint_unavailable', capability.nativeInpaint.reason), { statusCode: 409 });
  }
  if (guide) {
    if (guide.mode === 'canny' && schemas.Canny) {
      const thresholdSpecs = definitionsOf(schemas.Canny);
      checkValue('Canny', 'low_threshold', thresholdSpecs.low_threshold, guide.lowThreshold);
      checkValue('Canny', 'high_threshold', thresholdSpecs.high_threshold, guide.highThreshold);
    }
    if (definitionsOf(schemas.ZImageFunControlnet).image?.[0] !== 'IMAGE') {
      throw Object.assign(fail('structure_guide_unavailable', 'Update ComfyUI to provide the native Union structure-image input.'), { statusCode: 409 });
    }
  }
  if (engine === 'native-inpaint') checkValue('ZImageFunControlnet', 'strength', definitionsOf(schemas.ZImageFunControlnet).strength, controlStrength);
  if (!IMAGE_EDIT_OPERATIONS.includes(operation)) throw fail('invalid_operation', 'Choose Modify, Add or Remove.');
  if (typeof replacementPrompt !== 'string' || replacementPrompt.length > 8000 || operation !== 'remove' && !replacementPrompt.trim() && !(spoken?.place && referenceFile)
    || typeof scenePrompt !== 'string' || scenePrompt.length > 4000) {
    throw fail('invalid_prompt', 'Describe the desired change and, optionally, its scene.');
  }
  if (['flux3-reference-edit', IDEOGRAM_EDIT_ENGINE].includes(engine) && operation === 'remove' && !scenePrompt.trim() && !replacementPrompt.trim())
    throw fail('invalid_prompt', 'Prepare a removal instruction or describe the edited scene for FLUX.3.');
  if (referenceFile && (engine === 'native-inpaint' || operation === 'remove')) throw Object.assign(fail('reference_unsupported', 'Use Reference edit to make a change with a reference image.'), { statusCode: 409 });
  if (!Number.isSafeInteger(seed) || seed < 0 || !Number.isInteger(steps) || steps < 1 || steps > 100) throw fail('invalid_generation', 'Use a valid seed and between 1 and 100 editing steps.');
  if (!crop || ['x', 'y', 'width', 'height'].some(key => !Number.isInteger(crop[key]) || crop[key] < (['width', 'height'].includes(key) ? 1 : 0) || crop[key] > 32767)) {
    throw fail('invalid_crop', 'The edit crop must have positive dimensions inside the source image.');
  }
  if (selectionBounds !== undefined && (!selectionBounds || ['x', 'y', 'width', 'height'].some(key => !Number.isInteger(selectionBounds[key]) || selectionBounds[key] < (['width', 'height'].includes(key) ? 1 : 0))
    || selectionBounds.x + selectionBounds.width > crop.width || selectionBounds.y + selectionBounds.height > crop.height)) throw fail('invalid_selection', 'The edit selection must fit inside its source crop.');
  if (generationOptions && (wholeFrame !== true || crop.x !== 0 || crop.y !== 0 || !selectionBounds || selectionBounds.x !== 0 || selectionBounds.y !== 0 || selectionBounds.width !== crop.width || selectionBounds.height !== crop.height || maskExpansion !== 0 || feather !== 0)) throw fail('image_edit_generation_region', 'Output size and user LoRAs require an unfeathered complete white source selection.');
  if (generationOptions?.outputSize && !capability.flux3ReferenceEdit.outputSize.available) throw fail('image_edit_output_size_unavailable', 'Update the selected runtime to provide EmptyFlux2LatentImage before choosing an output size.');
  if (generationOptions?.loras.length) {
    if (!capability.flux3ReferenceEdit.loraSupport.available) throw fail('image_edit_loras_unavailable', 'The selected runtime does not provide the native model and text LoRA loader.');
    const installed = choices(schemas, 'LoraLoader', 'lora_name');
    if (generationOptions.loras.some(row => !installed.includes(row.name))) throw fail('image_edit_lora_unavailable', 'A selected LoRA is no longer in the native loader catalog. Refresh before generating.');
  }
  // Keep the API default stable for existing callers. The UI opens with the
  // catalog's preferred engine and always submits its explicit selection.
  const native = engine === 'native-inpaint', ideogram = engine === IDEOGRAM_EDIT_ENGINE, flux3 = engine === 'flux3-reference-edit', samplingSize = native ? unionSamplingSize(crop) : null;
  // Drawn at the size of the part being changed, between one megapixel and 2.4: drawn at one megapixel a face 120 pixels tall
  // came out with smeared, uneven eyes; at 2.4 the same shot had clear eyes, lids and irises.
  const drawMegapixels = Math.round(Math.min(2.4, Math.max(1, crop.width * crop.height / 1e6)) * 100) / 100;
  // Ideogram 4.6 is given the picture as it is where that is a size it draws well at, so that what it leaves alone stays sharp.
  const asItIs = ideogram && crop.width * crop.height >= 6e5 && crop.width * crop.height <= 2.6e6;
  const schedule = native ? unionSamplingSchedule({ ...samplingSize, steps }) : null;
  const preparedReferenceRemoval = isPreparedReferenceRemoval({ engine, operation, replacementPrompt, promptPreparation });
  const components = editComponents(schemas, snapshot, { engine });
  const said = spoken ? spoken.english && !referenceFile ? spoken.english : spokenInstruction({ place: spoken.place || (wholeFrame ? '' : 'mark'), words: spoken.english || replacementPrompt, borrowed: Boolean(referenceFile) }) : '';
  const settings = { engine, modelPatch: native ? capability.nativeInpaint.model : '',
    ...(generationOptions ? { ...generationOptions, wholeFrame: true } : {}),
    ...(flux3 ? { modelName: components.model, clipName: components.clip, vaeName: components.vae,
      modelBundleId: 'flux3-image-klein', conditioning: 'reference-multi-latent', sampling: { cfg: 1, sampler: 'euler', scheduler: 'simple', denoise: 1, resolution: 'resize', megapixels: drawMegapixels } } : {}),
    ...(ideogram ? { modelName: components.model, clipName: components.clip, vaeName: components.vae, sampling: { ...IDEOGRAM_SCHEDULE, sampler: 'euler', ...(asItIs ? {} : { megapixels: drawMegapixels }) } } : {}),
    ...(spoken ? { spoken, said } : {}), ...(keepRest ? { keepRest: true } : {}),
    ...(!native && !flux3 && !ideogram ? { qwenResolution: Math.max(1024, Math.round(Math.sqrt(drawMegapixels * 1e6) / 32) * 32) } : {}),
    maskExpansion, feather, contextPadding,
    ...(native ? { controlStrength, structureGuide: guide, ...(guide ? { guideFile: relativePath(guideFile, 'Structure guide') } : {}) } : {}),
    ...(native ? { samplingSize, conditioning: 'text-only', sampling: { method: 'qwen-union-flow', mu: schedule.mu, terminal: schedule.terminal } } : {}),
    sourceFile: relativePath(sourceFile, 'Source image'), cropFile: relativePath(cropFile, 'Crop image'),
    maskFile: relativePath(maskFile, 'Selection mask'), crop: Object.fromEntries(['x', 'y', 'width', 'height'].map(key => [key, crop[key]])),
    operation, replacementPrompt: operation !== 'remove' || flux3 || ideogram || spoken || preparedReferenceRemoval ? replacementPrompt.trim() : '', scenePrompt: scenePrompt.trim(),
    ...(promptPreparation ? { promptPreparation: structuredClone(promptPreparation) } : {}),
    ...(coveredFile ? { coveredFile: relativePath(coveredFile, 'Covered image') } : {}),
    ...(referenceFile ? { referenceFile: relativePath(referenceFile, 'Reference image') } : {}),
    // FLUX.3 takes more than one picture to take from: the same person from the side as well as from the front.
    ...((flux3 || ideogram || engine === 'reference-edit') && referenceFile && moreReferenceFiles.length ? { moreReferenceFiles: moreReferenceFiles.slice(0, 3).map((file, index) => relativePath(file, `Reference image ${index + 2}`)) } : {}),
    ...(selectionBounds ? { selectionBounds: Object.fromEntries(['x', 'y', 'width', 'height'].map(key => [key, selectionBounds[key]])) } : {}), seed, steps,
    filenamePrefix: relativePath(filenamePrefix, 'Output prefix') };
  const workflow = workflowBuilder(schemas, { name: spoken ? 'Change by words' : operation === 'remove' ? 'Remove selected area' : operation === 'add' ? 'Add content to selected area' : 'Modify selected area', recipeId: native ? QWEN_UNION_RECIPE : flux3 ? FLUX3_EDIT_RECIPE : ideogram ? 'ideogram-4.6-edit' : EDIT_RECIPE, settings, kind: 'image-edit' });
  const source = workflow.add('LoadImage', { image: settings.sourceFile }, 'Original image');
  const reference = workflow.add('LoadImage', { image: settings.cropFile }, 'Selected region with context');
  const shown = coveredFile ? workflow.add('LoadImage', { image: settings.coveredFile }, 'With the old clothes covered up') : reference;
  const mask = workflow.add('LoadImageMask', { image: settings.maskFile, channel: 'red' }, 'Selection mask');
  const maskReference = native || flux3 || ideogram || spoken || referenceFile ? null : workflow.add('MaskToImage', { mask: mask() }, 'Selection reference');
  const targetReference = referenceFile ? workflow.add('LoadImage', { image: settings.referenceFile }, 'Desired content reference') : null;
  const controlGuide = guide ? workflow.add('LoadImage', { image: settings.guideFile }, 'Prepared structure guide') : null;
  const model = workflow.add('UNETLoader', { unet_name: components.model, weight_dtype: 'default' });
  const clip = workflow.add('CLIPLoader', { clip_name: components.clip, type: ideogram ? 'ideogram4' : flux3 ? 'flux3' : 'qwen_image', device: 'default' });
  const vae = workflow.add('VAELoader', { vae_name: components.vae });
  let samplingModel = model(), textClip = clip();
  for (const row of generationOptions?.loras || []) {
    const applied = workflow.add('LoraLoader', { model: samplingModel, clip: textClip, lora_name: row.name, strength_model: row.strengthModel, strength_clip: row.strengthClip }, 'Reference generation LoRA');
    samplingModel = applied(); textClip = applied(1);
  }
  if (native) {
    const patch = workflow.add('ModelPatchLoader', { name: settings.modelPatch }, 'Qwen 2.1 Fun Union');
    samplingModel = workflow.add('ZImageFunControlnet', { model: model(), model_patch: patch(), vae: vae(),
      strength: controlStrength, ...(controlGuide ? { image: controlGuide() } : {}),
      inpaint_image: reference(), mask: mask(), start_percent: 0, end_percent: 1 }, 'Native masked inpainting')();
  }
  let encoded;
  if (flux3 || ideogram) {
    const instruction = said || [settings.scenePrompt, settings.replacementPrompt].filter(Boolean).join('\n');
    const positive = workflow.add('CLIPTextEncode', { clip: textClip, text: instruction }, 'Describe the edited scene');
    const negative = flux3 ? workflow.add('ConditioningZeroOut', { conditioning: positive() }) : null;
    encoded = workflow.add('ReferenceMultiLatent', { positive: positive(), ...(negative ? { negative: negative() } : {}), vae: vae(),
      ...(asItIs ? { resolution: 'keep resolution' } : { resolution: 'resize', 'resolution.megapixels': settings.sampling.megapixels }), 'images.image0': shown(), ...(targetReference ? { 'images.image1': targetReference() } : {}),
      ...Object.fromEntries((settings.moreReferenceFiles || []).map((file, index) => [`images.image${index + 2}`, workflow.add('LoadImage', { image: file }, `Desired content reference ${index + 2}`)()])) });
  } else {
    const instruction = said || imageEditInstruction(settings);
    encoded = workflow.add('TextEncodeQwenImage21', { clip: clip(), prompt: instruction, negative_prompt: '', resolution: settings.qwenResolution || 1024,
      ...(!native ? { 'images.image_1': reference(), ...(targetReference || maskReference ? { 'images.image_2': (targetReference || maskReference)() } : {}), vae: vae(),
        // The Qwen 2.1 encoder takes up to sixteen pictures: further references (a face beside a body) follow as image_3 and on.
        ...(targetReference ? Object.fromEntries((settings.moreReferenceFiles || []).map((file, index) => [`images.image_${index + 3}`, workflow.add('LoadImage', { image: file }, `Desired content reference ${index + 2}`)()])) : {}) } : {}) });
  }
  // Core LatentUpscale assumes eight pixels per latent. Qwen Union uses
  // sixteen, so half the target pixel dimensions produce its exact grid.
  // FLUX.3 uses the native reference node's empty latent without resizing it.
  const latent = generationOptions?.outputSize ? workflow.add('EmptyFlux2LatentImage', { width: generationOptions.outputSize.width, height: generationOptions.outputSize.height, batch_size: 1 }, 'Explicit reference generation canvas')()
    : native ? workflow.add('LatentUpscale', { samples: encoded(2), upscale_method: 'nearest-exact',
    width: settings.samplingSize.width / 2, height: settings.samplingSize.height / 2, crop: 'disabled' }, 'Qwen 2.1 empty latent size')() : encoded(2);
  let sampled;
  if (native) {
    const sigmas = workflow.add('ManualSigmas', { sigmas: schedule.sigmas.map(value => value.toFixed(9)).join(', ') }, 'Qwen Union flow schedule');
    const sampler = workflow.add('KSamplerSelect', { sampler_name: 'euler' });
    sampled = workflow.add('SamplerCustom', { model: samplingModel, add_noise: true, noise_seed: seed, cfg: 1,
      positive: encoded(), negative: encoded(1), sampler: sampler(), sigmas: sigmas(), latent_image: latent });
  } else if (ideogram) {
    const drawn = asItIs ? 1 : Math.sqrt(drawMegapixels * 1024 * 1024 / (crop.width * crop.height)), side = value => Math.max(256, Math.round(value * drawn / 16) * 16), size = generationOptions?.outputSize || { width: side(crop.width), height: side(crop.height) };
    const { mu, std, alpha } = IDEOGRAM_SCHEDULE;
    const sigmas = workflow.add('Ideogram4Scheduler', { steps, width: size.width, height: size.height, mu, std, ...(definitionsOf(schemas.Ideogram4Scheduler).alpha ? { alpha } : {}) });
    const sampler = workflow.add('KSamplerSelect', { sampler_name: 'euler' }), noise = workflow.add('RandomNoise', { noise_seed: seed });
    const guider = workflow.add('BasicGuider', { model: samplingModel, conditioning: encoded() });
    sampled = workflow.add('SamplerCustomAdvanced', { noise: noise(), guider: guider(), sampler: sampler(), sigmas: sigmas(), latent_image: latent });
  } else {
    sampled = workflow.add('KSampler', { model: samplingModel, seed, steps, cfg: 1, sampler_name: 'euler', scheduler: 'simple',
      positive: encoded(), negative: encoded(1), latent_image: latent, denoise: 1 });
  }
  const decoded = workflow.add('VAEDecode', { samples: sampled(), vae: vae() });
  if (generationOptions?.outputSize) {
    workflow.add('SaveImage', { images: decoded(), filename_prefix: settings.filenamePrefix }, 'Save reference at requested dimensions');
    return workflow.finish();
  }
  const resized = workflow.add('ImageScale', { image: decoded(), upscale_method: 'lanczos', width: crop.width, height: crop.height, crop: 'disabled' });
  // What the words did not touch comes back from the picture itself, so nothing drifts over many edits. (Qwen draws a fourth, transparent layer.)
  const kept = keepRest ? workflow.add('Ideogram46Snapback', { image: workflow.add('SplitImageWithAlpha', { image: resized() })(), reference: reference(), change_threshold: 15, blur: 8, feather: 60, shade_match: true }, 'Keep the rest as it was') : resized;
  const composite = workflow.add('ImageCompositeMasked', { destination: source(), source: kept(), x: crop.x, y: crop.y, resize_source: false, mask: mask() });
  // LoadImage and JoinImageWithAlpha both use inverted alpha masks; preserve
  // the full original alpha, independently of the crop and generated pixels.
  const withAlpha = workflow.add('JoinImageWithAlpha', { image: composite(), alpha: source(1) }, 'Preserve original transparency');
  workflow.add('SaveImage', { images: withAlpha(), filename_prefix: settings.filenamePrefix }, 'Save edited image');
  return workflow.finish();
}

// MOSS takes one to four pictures (its own README): the source is image 1, each reference after it is image 2, 3, 4,
// and the instruction names them by that order ("the person in image 2").
export function compileMossEditWorkflow({ schemas, snapshot, sourceFile, referenceFiles = [], operation = 'modify', replacementPrompt,
  scenePrompt = '', generationMode = 'whole-image', width, height, mossSettings, seed, steps = 30, filenamePrefix } = {}) {
  if (generationMode !== 'whole-image') throw fail('invalid_generation_mode', 'MOSS editing requires whole-image mode. Masked editing is not supported.');
  if (!IMAGE_EDIT_OPERATIONS.includes(operation)) throw fail('invalid_operation', 'Choose Modify, Add, Remove or Replace.');
  if (typeof replacementPrompt !== 'string' || !replacementPrompt.trim() || replacementPrompt.length > 8000 || scenePrompt !== '')
    throw fail('invalid_prompt', 'Provide the complete MOSS editing instruction without a separate scene prompt.');
  if (![width, height].every(value => Number.isInteger(value) && value >= 16 && value <= 16384) || width * height > 40000000)
    throw fail('invalid_generation_size', 'Choose a source image between 16 pixels and 40 megapixels.');
  if (!Number.isSafeInteger(seed) || seed < 0 || !Number.isInteger(steps) || steps < 1 || steps > 100)
    throw fail('invalid_generation', 'Use a valid seed and between 1 and 100 editing steps.');
  const capability = mossEditCapability(schemas, snapshot);
  if (!capability.available) throw Object.assign(fail('editing_unavailable', capability.reason), { statusCode: 409 });
  if (!Array.isArray(referenceFiles) || referenceFiles.length > 3) throw Object.assign(fail('moss_edit_scope_unsupported', 'MOSS editing takes up to three reference images after the source.'), { statusCode: 409 });
  if (referenceFiles.length) { try { expandAutogrowInputs('images', definitionsOf(schemas.TextEncodeMOSSImageEdit).images, referenceFiles.map((_, index) => `images.image_${index + 1}`).concat('images.image_0')); }
    catch { throw Object.assign(fail('editing_unavailable', 'Update ComfyUI to give MOSS-Image Edit more than one picture.'), { statusCode: 409 }); } }
  const components = capability.components;
  const pins = { modelName: components.model, clipName: components.clip, vaeName: components.vae,
    editLora: components.lora, loraStrength: 1, cfg: 4, shift: 5 };
  if (mossSettings !== undefined && (!mossSettings || typeof mossSettings !== 'object' || Array.isArray(mossSettings)
    || Object.keys(mossSettings).some(key => !Object.hasOwn(pins, key))
    || Object.entries(pins).some(([key, value]) => mossSettings[key] !== value)))
    throw Object.assign(fail('moss_settings_stale', 'The saved MOSS model or edit settings do not match the current supported bundle. Refresh the catalog and choose the intended bundle again.'), { statusCode: 409 });
  const aligned = (scale, round = Math.round) => ({ width: Math.max(16, round(width * scale / 16) * 16), height: Math.max(16, round(height * scale / 16) * 16) });
  // The edit LoRA keeps the source only when the source it is given is exactly the size it draws at. Given at 512 while drawing
  // at about a megapixel, it ignored the source altogether ("make the sofa red" gave a red sofa on white, the room gone; a person
  // put in from a reference came out a stranger). Same size, it kept the room at 512, 768, 1024 and 1360 alike.
  const samplingSize = aligned(Math.sqrt(1024 * 1024 / (width * height)));
  const referenceSize = samplingSize;
  const settings = { generationMode: 'whole-image', engine: MOSS_EDIT_ENGINE, modelBundleId: 'moss-image-sft', editBundleId: 'moss-image-edit',
    ...pins, mossSettings: pins, sourceFile: relativePath(sourceFile, 'Source image'), operation, replacementPrompt, scenePrompt: '',
    width, height, referenceSize, samplingSize, conditioning: referenceFiles.length ? 'moss-image-edit-multi-reference' : 'moss-image-edit-single-reference',
    ...(referenceFiles.length ? { referenceFiles: referenceFiles.map((file, index) => relativePath(file, `Reference image ${index + 2}`)) } : {}),
    sampling: { cfg: 4, shift: 5, sampler: 'euler', scheduler: 'normal', denoise: 1, editFormat: 'Moss-Image-Edit',
      referenceMaxEdge: Math.max(samplingSize.width, samplingSize.height), outputMegapixels: 1, slg: { singleLayers: '22', doubleLayers: '', startPercent: 0, endPercent: 1 } },
    maskSupported: false, multiReferenceSupported: true, seed, steps, filenamePrefix: relativePath(filenamePrefix, 'Output prefix') };
  const workflow = workflowBuilder(schemas, { name: 'MOSS whole-image instruction edit', recipeId: MOSS_EDIT_RECIPE, settings, kind: 'image-edit' });
  const source = workflow.add('LoadImage', { image: settings.sourceFile }, 'Original image');
  const reference = workflow.add('ImageScale', { image: source(), upscale_method: 'lanczos', ...referenceSize, crop: 'disabled' }, 'MOSS source at the size it is drawn');
  const model = workflow.add('UNETLoader', { unet_name: components.model, weight_dtype: 'default' });
  const clip = workflow.add('CLIPLoader', { clip_name: components.clip, type: 'moss_image', device: 'default' });
  const vae = workflow.add('VAELoader', { vae_name: components.vae });
  const adapted = workflow.add('LoraLoaderModelOnly', { model: model(), lora_name: components.lora, strength_model: 1 }, 'MOSS Image Edit LoRA');
  const shifted = workflow.add('ModelSamplingAuraFlow', { model: adapted(), shift: 5 });
  const guided = workflow.add('SkipLayerGuidanceDiTSimple', { model: shifted(), single_layers: '22', double_layers: '', start_percent: 0, end_percent: 1 });
  // Each reference picture comes already at most 512 on its long edge (made so before upload), its own shape kept: at 1024 two
  // references stalled the run for minutes with the graphics memory full.
  const others = (settings.referenceFiles || []).map((file, index) => workflow.add('LoadImage', { image: file }, `Reference image ${index + 2} (up to 512px)`));
  const condition = prompt => workflow.add('TextEncodeMOSSImageEdit', { clip: clip(), prompt, vae: vae(), edit_format: 'Moss-Image-Edit',
    'images.image_0': reference(), ...Object.fromEntries(others.map((node, index) => [`images.image_${index + 1}`, node()])), image_strength: 1 });
  const positive = condition(replacementPrompt), negative = condition('');
  const latent = workflow.add('EmptyFlux2LatentImage', { ...samplingSize, batch_size: 1 });
  const sampled = workflow.add('KSampler', { model: guided(), seed, steps, cfg: 4, sampler_name: 'euler', scheduler: 'normal',
    positive: positive(), negative: negative(), latent_image: latent(), denoise: 1 });
  const decoded = workflow.add('VAEDecode', { samples: sampled(), vae: vae() });
  const restored = workflow.add('ImageScale', { image: decoded(), upscale_method: 'lanczos', width, height, crop: 'disabled' }, 'Restore source image dimensions');
  workflow.add('SaveImage', { images: restored(), filename_prefix: settings.filenamePrefix }, 'Save a new edited image');
  return workflow.finish();
}

// Pure control-image generation is independent of inpainting. No source image
// is passed to Qwen's vision encoder or its masked-image branch, and no mask
// or pixel-protection composite can restrict the newly rendered result.
export function compileGuidedGenerationWorkflow({ schemas, snapshot, guideFile, structureGuide, width, height,
  replacementPrompt, promptPreparation, controlStrength = 1, seed, steps = 40, filenamePrefix } = {}) {
  const guide = normalizeStructureGuide(structureGuide), capability = inspectEditCapabilities({ schemas, snapshot }).editing.nativeGuidedGeneration;
  if (!capability.available) throw Object.assign(fail('native_guided_unavailable', capability.reason), { statusCode: 409 });
  if (!guide || typeof replacementPrompt !== 'string' || !replacementPrompt.trim() || replacementPrompt.length > 8000) throw fail('invalid_prompt', 'Describe the entire new image and prepare a structure guide.');
  if (![width, height].every(value => Number.isInteger(value) && value > 0 && value <= 32767)) throw fail('invalid_generation_size', 'Use the original image dimensions.');
  if (!Number.isSafeInteger(seed) || seed < 0 || !Number.isInteger(steps) || steps < 1 || steps > 100) throw fail('invalid_generation', 'Use a valid seed and between 1 and 100 generation steps.');
  if (typeof controlStrength !== 'number' || !Number.isFinite(controlStrength) || controlStrength <= 0) throw fail('invalid_control_strength', 'Use a positive Union guide strength.');
  checkValue('ZImageFunControlnet', 'strength', definitionsOf(schemas.ZImageFunControlnet).strength, controlStrength);
  const samplingSize = unionSamplingSize({ width, height }), schedule = unionSamplingSchedule({ ...samplingSize, steps });
  const settings = { generationMode: 'guided', engine: 'native-inpaint', operation: 'modify', modelPatch: capability.model,
    structureGuide: guide, guideFile: relativePath(guideFile, 'Structure guide'), width, height, replacementPrompt: replacementPrompt.trim(),
    conditioning: 'text-only', controlStrength, samplingSize, sampling: { method: 'qwen-union-flow', mu: schedule.mu, terminal: schedule.terminal },
    ...(promptPreparation ? { promptPreparation: structuredClone(promptPreparation) } : {}), seed, steps, filenamePrefix: relativePath(filenamePrefix, 'Output prefix') };
  const components = editComponents(schemas, snapshot, { engine: 'native-inpaint' });
  const workflow = workflowBuilder(schemas, { name: 'Generate from structure guide', recipeId: QWEN_UNION_GUIDED_RECIPE, settings, kind: 'image-guided-generation' });
  const control = workflow.add('LoadImage', { image: settings.guideFile }, 'Prepared structure guide');
  const model = workflow.add('UNETLoader', { unet_name: components.model, weight_dtype: 'default' });
  const clip = workflow.add('CLIPLoader', { clip_name: components.clip, type: 'qwen_image', device: 'default' });
  const vae = workflow.add('VAELoader', { vae_name: components.vae });
  const patch = workflow.add('ModelPatchLoader', { name: settings.modelPatch }, 'Qwen 2.1 Fun Union');
  const controlled = workflow.add('ZImageFunControlnet', { model: model(), model_patch: patch(), vae: vae(), image: control(),
    strength: controlStrength, start_percent: 0, end_percent: 1 }, 'Independent structure guidance');
  const encoded = workflow.add('TextEncodeQwenImage21', { clip: clip(), prompt: settings.replacementPrompt, negative_prompt: '', resolution: 1024 }, 'Describe the whole new image');
  const latent = workflow.add('LatentUpscale', { samples: encoded(2), upscale_method: 'nearest-exact', width: samplingSize.width / 2, height: samplingSize.height / 2, crop: 'disabled' }, 'Qwen empty latent size');
  const sigmas = workflow.add('ManualSigmas', { sigmas: schedule.sigmas.map(value => value.toFixed(9)).join(', ') }, 'Qwen Union flow schedule');
  const sampler = workflow.add('KSamplerSelect', { sampler_name: 'euler' });
  const sampled = workflow.add('SamplerCustom', { model: controlled(), add_noise: true, noise_seed: seed, cfg: 1,
    positive: encoded(), negative: encoded(1), sampler: sampler(), sigmas: sigmas(), latent_image: latent() });
  const decoded = workflow.add('VAEDecode', { samples: sampled(), vae: vae() });
  const resized = workflow.add('ImageScale', { image: decoded(), upscale_method: 'lanczos', width, height, crop: 'disabled' }, 'Whole-image result');
  workflow.add('SaveImage', { images: resized(), filename_prefix: settings.filenamePrefix }, 'Save guided rendering');
  return workflow.finish();
}
