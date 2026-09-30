import { listRecipes } from '../resources/awiw-comfy-nodes/web/WorkflowTemplates/workflow_recipes.js';
import { validatePrompt } from './comfy-workflows.mjs';

const EDIT_RECIPE = 'qwen-image-2.1-edit';
const SELECT_RECIPE = 'sam3-selection';
const scalarTypes = new Set(['STRING', 'INT', 'FLOAT', 'BOOLEAN', 'COMBO']);
const selectionNodes = ['CheckpointLoaderSimple', 'LoadImage', 'PrimitiveString', 'SAM3_Detect', 'MaskToImage', 'PreviewImage'];
const editingNodes = ['LoadImage', 'LoadImageMask', 'MaskToImage', 'UNETLoader', 'CLIPLoader', 'VAELoader',
  'TextEncodeQwenImage21', 'KSampler', 'VAEDecode', 'ImageScale', 'ImageCompositeMasked', 'JoinImageWithAlpha', 'SaveImage'];
const fail = (code, message) => Object.assign(new Error(message), { code, statusCode: 400 });
const definitionsOf = schema => ({ ...schema?.input?.required, ...schema?.input?.optional });
const choicesOf = spec => Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options;
const typeOf = spec => Array.isArray(spec?.[0]) ? 'COMBO' : spec?.[0];
const choices = (schemas, type, name) => choicesOf(definitionsOf(schemas?.[type])[name]) ?? [];

function schemaEntries(schema, inputs) {
  const entries = [];
  for (const group of ['required', 'optional']) {
    const definitions = schema?.input?.[group] ?? {};
    const order = [...new Set([...(schema?.input_order?.[group] ?? []), ...Object.keys(definitions)])];
    for (const name of order) {
      const spec = definitions[name];
      if (!spec) continue;
      if (spec[0] === 'COMFY_AUTOGROW_V3') {
        const template = spec[1]?.template;
        const child = Object.values(template?.input?.required ?? {})[0];
        if (!child || !Array.isArray(template?.names)) throw fail('incompatible_node', 'The reference-image input is incompatible. Update ComfyUI.');
        for (const childName of template.names) {
          const key = `${name}.${childName}`;
          if (Object.hasOwn(inputs, key)) entries.push([key, child, 'optional']);
        }
      } else entries.push([name, spec, group]);
    }
  }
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
  for (const filename of ['sam3.1_multiplex_fp16.safetensors', 'sam3.1_multiplex.pt', 'sam3.pt']) {
    const candidates = models.filter(name => name.replaceAll('\\', '/').split('/').at(-1).toLowerCase() === filename);
    if (candidates.length) return candidates.find(name => name.toLowerCase() === filename) ?? candidates.sort()[0];
  }
  return '';
}

function editComponents(schemas, snapshot) {
  const recipe = listRecipes(snapshot).find(recipe => recipe.id === 'qwen-image-2.1');
  if (!recipe?.available) throw fail('editing_unavailable', recipe?.reason || 'Refresh Model Studio to check the Qwen Image 2.1 files.');
  const byKind = Object.fromEntries(recipe.components.map(component => [component.kind, component.name]));
  for (const [type, input, value] of [['UNETLoader', 'unet_name', byKind.model], ['CLIPLoader', 'clip_name', byKind.clip], ['VAELoader', 'vae_name', byKind.vae],
    ['UNETLoader', 'weight_dtype', 'default'], ['CLIPLoader', 'type', 'qwen_image'], ['KSampler', 'sampler_name', 'euler'], ['KSampler', 'scheduler', 'simple']]) {
    if (!choices(schemas, type, input).includes(value)) throw fail('editing_unavailable', `${type}: ${input} is unavailable. Refresh the ComfyUI model catalog.`);
  }
  const imageInput = definitionsOf(schemas.TextEncodeQwenImage21).images;
  if (imageInput?.[0] !== 'COMFY_AUTOGROW_V3' || !['image_1', 'image_2'].every(name => imageInput[1]?.template?.names?.includes(name))) {
    throw fail('editing_unavailable', 'Update ComfyUI to support Qwen Image 2.1 reference images.');
  }
  return byKind;
}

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
  return { selection: { available: !selectionReason, model, reason: selectionReason },
    editing: { available: !editingReason, recipeId: EDIT_RECIPE, reason: editingReason } };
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
    || !/^(sam3\.1_multiplex_fp16\.safetensors|sam3\.1_multiplex\.pt|sam3\.pt)$/i.test(String(model).replaceAll('\\', '/').split('/').at(-1))) {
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

export function compileEditWorkflow({ schemas, snapshot, sourceFile, cropFile, maskFile, crop, operation,
  replacementPrompt = '', seed, steps = operation === 'remove' ? 40 : 20, filenamePrefix } = {}) {
  const capability = inspectEditCapabilities({ schemas, snapshot }).editing;
  if (!capability.available) throw fail('editing_unavailable', capability.reason);
  if (!['remove', 'replace'].includes(operation)) throw fail('invalid_operation', 'Choose Remove or Replace.');
  if (typeof replacementPrompt !== 'string' || replacementPrompt.length > 16384 || operation === 'replace' && !replacementPrompt.trim()) {
    throw fail('invalid_prompt', 'Describe what should replace the selected area.');
  }
  if (!Number.isSafeInteger(seed) || seed < 0 || !Number.isInteger(steps) || steps < 1 || steps > 100) throw fail('invalid_generation', 'Use a valid seed and between 1 and 100 editing steps.');
  if (!crop || ['x', 'y', 'width', 'height'].some(key => !Number.isInteger(crop[key]) || crop[key] < (['width', 'height'].includes(key) ? 1 : 0) || crop[key] > 32767)) {
    throw fail('invalid_crop', 'The edit crop must have positive dimensions inside the source image.');
  }
  const settings = { sourceFile: relativePath(sourceFile, 'Source image'), cropFile: relativePath(cropFile, 'Crop image'),
    maskFile: relativePath(maskFile, 'Selection mask'), crop: Object.fromEntries(['x', 'y', 'width', 'height'].map(key => [key, crop[key]])),
    operation, replacementPrompt: operation === 'replace' ? replacementPrompt.trim() : '', seed, steps,
    filenamePrefix: relativePath(filenamePrefix, 'Output prefix') };
  const components = editComponents(schemas, snapshot);
  const workflow = workflowBuilder(schemas, { name: operation === 'remove' ? 'Remove selected area' : 'Replace selected area', recipeId: EDIT_RECIPE, settings, kind: 'image-edit' });
  const source = workflow.add('LoadImage', { image: settings.sourceFile }, 'Original image');
  const reference = workflow.add('LoadImage', { image: settings.cropFile }, 'Selected region with context');
  const mask = workflow.add('LoadImageMask', { image: settings.maskFile, channel: 'red' }, 'Selection mask');
  const maskReference = workflow.add('MaskToImage', { mask: mask() }, 'Selection reference');
  const model = workflow.add('UNETLoader', { unet_name: components.model, weight_dtype: 'default' });
  const clip = workflow.add('CLIPLoader', { clip_name: components.clip, type: 'qwen_image', device: 'default' });
  const vae = workflow.add('VAELoader', { vae_name: components.vae });
  // Removal needs a coherent empty scene, not an object-shaped patch of a
  // surface. Pixel-level protection happens in the final composite below;
  // repeatedly asking the model to obey that boundary produced silhouettes.
  const instruction = operation === 'remove'
    ? 'Remove the masked object and its shadow from <image1>. <image2> marks what to remove. '
      + 'Reconstruct the empty background naturally, continuing the surrounding surfaces, texture, perspective and lighting. Keep the scene unchanged elsewhere.'
    : 'Edit <image1>. <image2> is a selection mask: white marks the area to edit and black marks the area to preserve. '
      + 'Use the mask only to locate the edit; never draw the mask or its colors into the result. '
      + `Replace the selected white area as follows: ${settings.replacementPrompt}\nMatch the surrounding lighting, perspective and style. Preserve the rest of the image.`;
  const encoded = workflow.add('TextEncodeQwenImage21', { clip: clip(), prompt: instruction, negative_prompt: '', resolution: 1024,
    'images.image_1': reference(), 'images.image_2': maskReference(), vae: vae() });
  const sampled = workflow.add('KSampler', { model: model(), seed, steps, cfg: 1, sampler_name: 'euler', scheduler: 'simple',
    positive: encoded(), negative: encoded(1), latent_image: encoded(2), denoise: 1 });
  const decoded = workflow.add('VAEDecode', { samples: sampled(), vae: vae() });
  const resized = workflow.add('ImageScale', { image: decoded(), upscale_method: 'lanczos', width: crop.width, height: crop.height, crop: 'disabled' });
  const composite = workflow.add('ImageCompositeMasked', { destination: source(), source: resized(), x: crop.x, y: crop.y, resize_source: false, mask: mask() });
  // LoadImage and JoinImageWithAlpha both use inverted alpha masks; preserve
  // the full original alpha, independently of the crop and generated pixels.
  const withAlpha = workflow.add('JoinImageWithAlpha', { image: composite(), alpha: source(1) }, 'Preserve original transparency');
  workflow.add('SaveImage', { images: withAlpha(), filename_prefix: settings.filenamePrefix }, 'Save edited image');
  return workflow.finish();
}
