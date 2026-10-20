import assert from 'node:assert/strict';
import test from 'node:test';
import { compileEditWorkflow, compileSelectionWorkflow, compileStructureGuideWorkflow, inspectEditCapabilities } from '../backend/comfy-image-edit-workflow.mjs';
import { validatePrompt, normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { markDirectorOpeningCompositionRequest, isDirectorOpeningCompositionRequest } from '../backend/comfy-image-edit-prompts.mjs';

import { imageEditFixture as fixture, imageEditFiles as files, flux3ImageEditFiles } from './helpers/comfy-image-edit-fixture.mjs';

const selectionArgs = () => ({ ...fixture(), model: files.sam, sourceFile: 'awiw-edits/source.png',
  points: [{ x: 351, y: 603, label: 1 }, { x: 400, y: 601, label: 0 }] });
const editArgs = () => ({ ...fixture(), sourceFile: 'awiw-edits/source.png', cropFile: 'awiw-edits/crop.png', maskFile: 'awiw-edits/mask.png',
  crop: { x: 237, y: 119, width: 387, height: 529 }, operation: 'replace', replacementPrompt: 'A natural open hand',
  seed: 47, steps: 20, filenamePrefix: 'AWIW/Edits/edit-unique' });
const find = (result, type) => Object.entries(result.prompt).find(([, node]) => node.class_type === type);
const get = (result, type) => find(result, type)[1].inputs;
const from = (result, link) => result.prompt[link[0]];

for (const legacyCombos of [true, false]) test(`FLUX.3-only reference editing uses the official distilled graph with ${legacyCombos ? 'legacy' : 'V3'} model menus`, () => {
  const inventory = fixture({ flux3: true, qwen: false, legacyCombos });
  const capability = inspectEditCapabilities(inventory).editing;
  assert.equal(capability.available, true); assert.equal(capability.referenceEdit.available, false); assert.equal(capability.nativeInpaint.available, false);
  assert.equal(capability.flux3ReferenceEdit.available, true); assert.equal(capability.preferredEngine, 'flux3-reference-edit');
  assert.equal(capability.flux3ReferenceEdit.modelBundleId, 'flux3-image-klein');
  const args = { ...editArgs(), ...inventory, engine: 'flux3-reference-edit', operation: 'modify', steps: undefined,
    replacementPrompt: 'The same ceramic studio with a turquoise vase on the table.', scenePrompt: 'Warm daylight enters the studio.' };
  const result = compileEditWorkflow(args), encoded = get(result, 'CLIPTextEncode'), refs = get(result, 'ReferenceMultiLatent'), sampler = get(result, 'KSampler');
  assert.equal(result.recipeId, 'flux3-reference-edit'); assert.equal(result.settings.steps, 16); assert.equal(result.settings.engine, 'flux3-reference-edit');
  assert.equal(result.settings.modelName, flux3ImageEditFiles.model); assert.equal(result.settings.clipName, flux3ImageEditFiles.clip); assert.equal(result.settings.vaeName, flux3ImageEditFiles.vae);
  assert.equal(encoded.text, args.scenePrompt + '\n' + args.replacementPrompt);
  assert.equal(get(result, 'CLIPLoader').type, 'flux3');
  assert.equal(from(result, refs.positive).class_type, 'CLIPTextEncode'); assert.equal(from(result, refs.negative).class_type, 'ConditioningZeroOut');
  assert.equal(from(result, refs.vae).inputs.vae_name, flux3ImageEditFiles.vae);
  assert.equal(refs.resolution, 'resize'); assert.equal(refs['resolution.megapixels'], 1);
  assert.equal(from(result, refs['images.image0']).inputs.image, args.cropFile);
  assert.equal(refs['images.image1'], undefined);
  assert.deepEqual([sampler.positive, sampler.negative, sampler.latent_image].map(link => [from(result, link).class_type, link[1]]),
    [['ReferenceMultiLatent', 0], ['ReferenceMultiLatent', 1], ['ReferenceMultiLatent', 2]]);
  assert.deepEqual([sampler.steps, sampler.cfg, sampler.sampler_name, sampler.scheduler, sampler.denoise], [16, 1, 'euler', 'simple', 1]);
  assert.equal(find(result, 'TextEncodeQwenImage21'), undefined); assert.equal(find(result, 'MaskToImage'), undefined);
  assertGraphLinks(result);
  assert.deepEqual(normalizeWorkflow(result.graph, inventory.schemas).prompt, result.prompt, 'DynamicCombo and zero-based autogrow survive the saved UI workflow');
  assert.deepEqual(result.graph.extra.awiw_composer.settings, result.settings);
});

test('FLUX.3 reference edit keeps original and desired appearance references separate from the compositing mask', () => {
  const args = { ...editArgs(), ...fixture({ flux3: true }), engine: 'flux3-reference-edit', operation: 'add', referenceFile: 'awiw-edits/desired-vase.png' };
  const result = compileEditWorkflow(args), refs = get(result, 'ReferenceMultiLatent');
  assert.equal(from(result, refs['images.image0']).inputs.image, args.cropFile);
  assert.equal(from(result, refs['images.image1']).inputs.image, args.referenceFile);
  assert.equal(from(result, get(result, 'ImageCompositeMasked').mask).class_type, 'LoadImageMask');
  assert.equal(from(result, get(result, 'JoinImageWithAlpha').alpha).inputs.image, args.sourceFile);
  assert.equal(result.settings.referenceFile, args.referenceFile); assertGraphLinks(result);
});

test('FLUX.3 availability does not authorize Qwen editing and no selected engine silently falls back', () => {
  const args = { ...editArgs(), ...fixture({ flux3: true, qwen: false }) };
  assert.throws(() => compileEditWorkflow(args), { code: 'editing_unavailable' });
  assert.throws(() => compileEditWorkflow({ ...editArgs(), engine: 'flux3-reference-edit' }), { code: 'editing_unavailable' });
  const all = fixture({ flux3: true, nativeInpaint: true });
  assert.equal(inspectEditCapabilities(all).editing.preferredEngine, 'native-inpaint', 'existing Qwen preference is unchanged');
});

test('FLUX.3 requires native resize and reference conditioning contracts before compiling', () => {
  for (const mutate of [s => { delete s.ReferenceMultiLatent; }, s => { delete s.ReferenceMultiLatent.input.optional.vae; },
    s => { s.ReferenceMultiLatent.output[2] = 'IMAGE'; }, s => { s.ReferenceMultiLatent.input.required.resolution[1].options = []; },
    s => { s.ReferenceMultiLatent.input.optional.images[1].template.prefix = 'ref'; }]) {
    const inventory = fixture({ flux3: true }); mutate(inventory.schemas);
    assert.equal(inspectEditCapabilities(inventory).editing.flux3ReferenceEdit.available, false);
    assert.throws(() => compileEditWorkflow({ ...editArgs(), ...inventory, engine: 'flux3-reference-edit' }), { code: 'editing_unavailable' });
  }
  const inventory = fixture({ flux3: true });
  inventory.schemas.ReferenceMultiLatent.input.required.resolution[1].options[1].inputs.required.megapixels[1].min = 2;
  assert.throws(() => compileEditWorkflow({ ...editArgs(), ...inventory, engine: 'flux3-reference-edit' }), { code: 'incompatible_node' });
});

test('FLUX.3 removal encodes the supplied completed scene and never invents a Qwen mask instruction', () => {
  const args = { ...editArgs(), ...fixture({ flux3: true }), engine: 'flux3-reference-edit', operation: 'remove', replacementPrompt: '', scenePrompt: 'An empty oak table in the same bright ceramic studio.' };
  assert.equal(get(compileEditWorkflow(args), 'CLIPTextEncode').text, args.scenePrompt);
  assert.throws(() => compileEditWorkflow({ ...args, scenePrompt: '' }), { code: 'invalid_prompt' });
});

test('full-scene compilation changes only the owned instruction and provenance while ordinary edits and JSON markers stay exact', () => {
  const body = markDirectorOpeningCompositionRequest({ engine: 'reference-edit', operation: 'modify' });
  const args = { ...editArgs(), operation: 'modify', referenceFile: 'awiw-edits/identity.png', crop: { x: 0, y: 0, width: 128, height: 96 },
    selectionBounds: { x: 0, y: 0, width: 128, height: 96 }, replacementPrompt: 'Render one complete scene with its exact requested camera and posture.' };
  const ordinary = compileEditWorkflow(args), owned = compileEditWorkflow({ ...args, directorOpeningCompositionRequest: body });
  const original = get(ordinary, 'TextEncodeQwenImage21').prompt, full = get(owned, 'TextEncodeQwenImage21').prompt;
  assert.match(original, /Preserve the original scene elsewhere/); assert.doesNotMatch(full, /Preserve the original scene elsewhere|middle central area/);
  assert.ok(full.includes(args.replacementPrompt)); assertGraphLinks(owned);
  const equivalent = structuredClone(owned);
  get(equivalent, 'TextEncodeQwenImage21').prompt = original;
  equivalent.graph.nodes.find(n => n.type === 'TextEncodeQwenImage21').widgets_values[0] = original;
  delete equivalent.settings.sceneComposition; delete equivalent.graph.extra.awiw_composer.settings.sceneComposition;
  assert.deepEqual(equivalent, ordinary, 'Models, image bindings, latent, sampler, mask, output and every existing setting remain identical.');
  for (const copied of [JSON.parse(JSON.stringify(body)), { engine: 'reference-edit', operation: 'modify', directorOpeningComposition: true }]) {
    assert.equal(isDirectorOpeningCompositionRequest(copied), false);
    assert.deepEqual(compileEditWorkflow({ ...args, directorOpeningCompositionRequest: copied }), ordinary);
  }
});

test('an actorless full-scene opening keeps the native mask slot explicitly separate from its one location reference', () => {
  const body = markDirectorOpeningCompositionRequest({ engine: 'reference-edit', operation: 'modify' });
  const args = { ...editArgs(), operation: 'modify', crop: { x: 0, y: 0, width: 128, height: 96 },
    replacementPrompt: 'One empty scene in the current viewpoint and light.', directorOpeningCompositionRequest: body };
  const result = compileEditWorkflow(args), encoded = get(result, 'TextEncodeQwenImage21');
  assert.equal(from(result, encoded['images.image_1']).inputs.image, args.cropFile);
  assert.equal(from(result, encoded['images.image_2']).class_type, 'MaskToImage');
  assert.equal(encoded['images.image_3'], undefined);
  assert.match(encoded.prompt, /<image2> is the whole-frame white selection mask/);
  assert.match(encoded.prompt, /not a scene or appearance reference/);
  assert.ok(encoded.prompt.includes(args.replacementPrompt)); assert.doesNotMatch(encoded.prompt, /Preserve the original scene elsewhere/);
  assert.equal(get(result, 'KSampler').denoise, 1); assertGraphLinks(result);
});

function assertGraphLinks(result) {
  assert.equal(validatePrompt(result.prompt), result.prompt);
  const allNodes = new Map(result.graph.nodes.map(node => [String(node.id), node]));
  let count = 0;
  for (const [id, entry] of Object.entries(result.prompt)) {
    const target = allNodes.get(id);
    assert.equal(target.type, entry.class_type);
    for (const [inputName, value] of Object.entries(entry.inputs)) {
      if (!Array.isArray(value)) continue;
      count++;
      const source = allNodes.get(value[0]), targetSlot = target.inputs.findIndex(input => input.name === inputName);
      const link = result.graph.links.find(link => link[0] === target.inputs[targetSlot].link);
      assert.deepEqual(link.slice(1, 5), [source.id, value[1], target.id, targetSlot]);
      assert.equal(link[5], source.outputs[value[1]].type);
      assert.equal(link[5], target.inputs[targetSlot].type);
      assert.ok(source.outputs[value[1]].links.includes(link[0]));
      assert.ok(source.order < target.order, 'every dependency precedes its consumer');
    }
  }
  assert.equal(result.graph.links.length, count);
  assert.equal(new Set(result.graph.links.map(link => link[0])).size, count);
}

for (const legacyCombos of [true, false]) test(`installed capabilities and workflows support ${legacyCombos ? 'legacy' : 'V3'} combos`, () => {
  const inventory = fixture({ legacyCombos });
  const capabilities = inspectEditCapabilities(inventory);
  assert.deepEqual(capabilities.selection, { available: true, model: files.sam, reason: '' });
  assert.equal(capabilities.editing.available, true);
  assert.equal(capabilities.editing.recipeId, 'qwen-image-2.1-edit');
  assert.equal(capabilities.editing.engine, 'reference-edit');
  assert.equal(capabilities.editing.reason, '');
  assert.equal(capabilities.editing.nativeInpaint.available, false);
  assertGraphLinks(compileSelectionWorkflow({ ...selectionArgs(), ...inventory }));
  assertGraphLinks(compileEditWorkflow({ ...editArgs(), ...inventory }));
});

test('selection preserves original pixel clicks and uses point-only SAM with one inference pass', () => {
  const args = selectionArgs(), before = structuredClone(args);
  const result = compileSelectionWorkflow(args), sam = get(result, 'SAM3_Detect');
  assert.deepEqual(args, before, 'compilation does not mutate the caller inventory or selection');
  assert.equal(sam.refine_iterations, 1);
  assert.equal(sam.individual_masks, false);
  assert.equal(sam.conditioning, undefined);
  assert.equal(sam.bboxes, undefined, 'the default box must never add a separate unwanted mask');
  assert.deepEqual(JSON.parse(from(result, sam.positive_coords).inputs.value), [{ x: 351, y: 603 }]);
  assert.deepEqual(JSON.parse(from(result, sam.negative_coords).inputs.value), [{ x: 400, y: 601 }]);
  assert.equal(from(result, get(result, 'PreviewImage').images).class_type, 'MaskToImage');
  assert.equal(Object.values(result.prompt).filter(node => node.class_type === 'PreviewImage').length, 1);
  assert.equal(Object.values(result.prompt).some(node => node.class_type === 'SaveImage'), false);
  assert.equal(result.settings.sourceFile, args.sourceFile, 'new uploads may be absent from cached LoadImage options');
});

test('edit uses both scene and mask references and the exact Qwen 2.1 latent', () => {
  const args = editArgs(), before = structuredClone(args), result = compileEditWorkflow(args);
  assert.deepEqual(args, before);
  const encoded = get(result, 'TextEncodeQwenImage21'), sampler = get(result, 'KSampler');
  assert.equal(from(result, encoded['images.image_1']).inputs.image, args.cropFile);
  assert.equal(from(result, encoded['images.image_2']).class_type, 'MaskToImage');
  assert.deepEqual(from(result, encoded['images.image_2']).inputs.mask, [find(result, 'LoadImageMask')[0], 0]);
  assert.equal(encoded.images, undefined, 'Comfy autogrow uses dotted API input names');
  assert.equal(encoded.resolution, 1024);
  assert.match(encoded.prompt, /<image2> is a selection mask/);
  assert.match(encoded.prompt, /never draw the mask/);
  assert.match(encoded.prompt, /A natural open hand/);
  assert.deepEqual(sampler.latent_image, [find(result, 'TextEncodeQwenImage21')[0], 2]);
  assert.equal(sampler.cfg, 1);
  assert.equal(sampler.denoise, 1, 'removal/replacement must not reuse low-denoise detail refinement');
  assert.equal(sampler.seed, args.seed);
  assert.equal(sampler.steps, args.steps);
  assert.deepEqual(sampler.model, [find(result, 'UNETLoader')[0], 0], 'Qwen 2.1 keeps its native sampling shift instead of the older Qwen override');
  assert.equal(get(result, 'UNETLoader').unet_name, files.model);
  assert.equal(get(result, 'CLIPLoader').clip_name, files.clip);
  assert.equal(get(result, 'VAELoader').vae_name, files.vae);
  const encodedGraph = result.graph.nodes.find(node => node.type === 'TextEncodeQwenImage21');
  assert.ok(encodedGraph.inputs.find(input => input.name === 'images.image_2')?.link);
});

test('final save composites only the masked crop onto the original at exact pixel coordinates', () => {
  const args = editArgs(), result = compileEditWorkflow(args), composite = get(result, 'ImageCompositeMasked');
  assert.equal(from(result, composite.destination).inputs.image, args.sourceFile);
  assert.equal(from(result, composite.source).class_type, 'ImageScale');
  assert.deepEqual(Object.fromEntries(['width', 'height', 'crop'].map(key => [key, get(result, 'ImageScale')[key]])), { width: 387, height: 529, crop: 'disabled' });
  assert.equal(composite.resize_source, false);
  assert.deepEqual([composite.x, composite.y], [237, 119]);
  assert.equal(from(result, composite.mask).class_type, 'LoadImageMask');
  assert.deepEqual(get(result, 'LoadImageMask'), { image: args.maskFile, channel: 'red' });
  assert.equal(from(result, get(result, 'SaveImage').images).class_type, 'JoinImageWithAlpha');
  assert.equal(get(result, 'SaveImage').filename_prefix, args.filenamePrefix);
  const outputNodes = Object.values(result.prompt).filter(node => args.schemas[node.class_type].output_node);
  assert.deepEqual(outputNodes.map(node => node.class_type), ['SaveImage'], 'no intermediate image may appear as the edit result');
});

test('the saved Comfy PNG receives the full original alpha rather than generated or selection alpha', () => {
  const result = compileEditWorkflow(editArgs()), joined = get(result, 'JoinImageWithAlpha');
  const original = Object.entries(result.prompt).find(([, node]) => node.class_type === 'LoadImage' && node.inputs.image === 'awiw-edits/source.png');
  assert.deepEqual(joined.alpha, [original[0], 1], 'LoadImage inverted alpha directly matches the native join contract, including opaque images');
  assert.deepEqual(joined.image, [find(result, 'ImageCompositeMasked')[0], 0]);
  assert.deepEqual(get(result, 'SaveImage').images, [find(result, 'JoinImageWithAlpha')[0], 0]);
  const unavailable = fixture(); delete unavailable.schemas.JoinImageWithAlpha;
  assert.equal(inspectEditCapabilities(unavailable).editing.available, false);
  assert.equal(inspectEditCapabilities(unavailable).selection.available, true);
  assert.throws(() => compileEditWorkflow({ ...editArgs(), ...unavailable }), { code: 'editing_unavailable' });
});

test('remove instructions reconstruct the background without leaking a stale replacement instruction', () => {
  const result = compileEditWorkflow({ ...editArgs(), operation: 'remove', replacementPrompt: 'UNUSED REPLACEMENT' });
  const text = get(result, 'TextEncodeQwenImage21').prompt;
  assert.match(text, /Remove the masked object and its shadow/);
  assert.match(text, /Reconstruct the empty background naturally/);
  assert.match(text, /surfaces, texture, perspective and lighting/);
  assert.match(text, /Keep the scene unchanged elsewhere/);
  assert.doesNotMatch(text, /wood|teapot|table/i, 'removal guidance is not tailored to the regression scene');
  assert.doesNotMatch(text, /UNUSED REPLACEMENT/);
  assert.equal(result.settings.replacementPrompt, '');
});

test('remove receives a full 40-step edit by default while replacement and explicit step choices stay unchanged', () => {
  const args = editArgs(); delete args.steps;
  assert.equal(get(compileEditWorkflow({ ...args, operation: 'remove' }), 'KSampler').steps, 40);
  assert.equal(get(compileEditWorkflow(args), 'KSampler').steps, 20);
  assert.equal(get(compileEditWorkflow({ ...args, operation: 'remove', steps: 28 }), 'KSampler').steps, 28);
});

for (const operation of ['modify', 'add', 'replace']) test(`${operation} uses the requested change and optional scene context in the reference editor`, () => {
  const result = compileEditWorkflow({ ...editArgs(), operation, replacementPrompt: 'Make this area blue ceramic',
    scenePrompt: 'A softly lit interior', referenceFile: 'awiw-edits/reference.png' });
  assertGraphLinks(result);
  assert.equal(result.settings.operation, operation);
  assert.equal(result.settings.replacementPrompt, 'Make this area blue ceramic');
  assert.equal(result.settings.scenePrompt, 'A softly lit interior');
  assert.equal(result.settings.referenceFile, 'awiw-edits/reference.png');
  const encoded = get(result, 'TextEncodeQwenImage21');
  assert.equal(from(result, encoded['images.image_1']).inputs.image, editArgs().cropFile);
  assert.equal(from(result, encoded['images.image_2']).inputs.image, 'awiw-edits/reference.png');
  assert.equal(encoded['images.image_3'], undefined);
  assert.equal(Object.values(result.prompt).some(node => node.class_type === 'MaskToImage'), false,
    'the binary selection must not become a second VAE/vision reference');
  const mask = find(result, 'LoadImageMask');
  assert.deepEqual(get(result, 'ImageCompositeMasked').mask, [mask[0], 0]);
  assert.deepEqual(Object.values(result.prompt).filter(node => Object.values(node.inputs).some(value => Array.isArray(value) && value[0] === mask[0])).map(node => node.class_type),
    ['ImageCompositeMasked'], 'the physical selection mask only controls final compositing');
  assert.match(encoded.prompt, /Make this area blue ceramic/);
  assert.match(encoded.prompt, /A softly lit interior/);
  assert.match(encoded.prompt, /<image2>/, 'the target photo has an explicit role in the instruction');
  assert.doesNotMatch(encoded.prompt, /<image3>|selection mask|selected white area/i);
  assert.match(encoded.prompt, /lighting|perspective|style/);
  if (operation === 'modify') assert.doesNotMatch(encoded.prompt, /Replace the selected white area/,
    'changing color, material or repairing an object must not always request replacing that object');
});

test('optional references are absent from ordinary reference edits and cannot enter a native Union graph', () => {
  const ordinary = compileEditWorkflow({ ...editArgs(), operation: 'modify', replacementPrompt: 'Repair the fingers' });
  assert.equal(ordinary.settings.referenceFile, undefined);
  assert.equal(get(ordinary, 'TextEncodeQwenImage21')['images.image_3'], undefined);
  assert.throws(() => compileEditWorkflow({ ...editArgs(), ...fixture({ nativeInpaint: true }),
    operation: 'add', engine: 'native-inpaint', referenceFile: 'awiw-edits/reference.png' }),
    { statusCode: 409, code: 'reference_unsupported' });
  for (const referenceFile of ['../outside.png', 'C:/outside.png', 'https://example.com/ref.png'])
    assert.throws(() => compileEditWorkflow({ ...editArgs(), referenceFile }), { code: 'invalid_file' });
});

test('desired-photo instructions locate a lower-right selection using crop-relative bounds', () => {
  const selectionBounds = { x: 327, y: 429, width: 40, height: 30 }, args = { ...editArgs(), operation: 'add',
    replacementPrompt: 'A blue ceramic vase', referenceFile: 'awiw-edits/reference.png', selectionBounds };
  const before = structuredClone(args), result = compileEditWorkflow(args);
  assert.match(get(result, 'TextEncodeQwenImage21').prompt, /lower right area of <image1>/);
  assert.deepEqual(result.settings.selectionBounds, selectionBounds);
  assert.notEqual(result.settings.selectionBounds, selectionBounds, 'the saved recipe owns its geometry');
  assert.deepEqual(args, before);
  assert.deepEqual([get(result, 'ImageCompositeMasked').x, get(result, 'ImageCompositeMasked').y], [237, 119],
    'instruction localization cannot move the crop when compositing it onto the full original');
  for (const invalid of [null, {}, { ...selectionBounds, width: 0 }, { ...selectionBounds, x: -1 },
    { ...selectionBounds, y: 529 }, { ...selectionBounds, x: 380 }, { ...selectionBounds, width: '40' },
    { ...selectionBounds, y: 429.5 }]) {
    assert.throws(() => compileEditWorkflow({ ...args, selectionBounds: invalid }), { code: 'invalid_selection' });
  }
});

for (const operation of ['modify', 'add', 'remove', 'replace']) test(`native ${operation} uses only target text, explicit mask control and a full default schedule`, () => {
  const args = { ...editArgs(), ...fixture({ nativeInpaint: true }), engine: 'native-inpaint', operation,
    replacementPrompt: 'A small ceramic vase', scenePrompt: 'Sunlit tabletop next to a window' };
  delete args.steps;
  const result = compileEditWorkflow(args);
  assertGraphLinks(result);
  const encoded = get(result, 'TextEncodeQwenImage21'), sampled = get(result, 'SamplerCustom');
  assert.equal(result.settings.steps, 40);
  assert.equal(result.settings.conditioning, 'text-only');
  assert.equal(result.settings.scenePrompt, args.scenePrompt);
  assert.match(encoded.prompt, /Sunlit tabletop next to a window/);
  if (operation !== 'remove') assert.match(encoded.prompt, /A small ceramic vase/);
  else assert.doesNotMatch(encoded.prompt, /A small ceramic vase/);
  assert.doesNotMatch(encoded.prompt, /<image\d+>/);
  assert.equal(encoded.vae, undefined);
  assert.deepEqual(Object.keys(encoded).filter(key => key.startsWith('images.')), []);
  assert.deepEqual(sampled.positive, [find(result, 'TextEncodeQwenImage21')[0], 0]);
  assert.deepEqual(sampled.negative, [find(result, 'TextEncodeQwenImage21')[0], 1]);
  assert.equal(get(result, 'ManualSigmas').sigmas.split(',').length, 41);
});

test('missing selection and editing dependencies disable only their respective capabilities', () => {
  const inventory = fixture();
  delete inventory.schemas.SAM3_Detect;
  assert.equal(inspectEditCapabilities(inventory).selection.available, false);
  assert.equal(inspectEditCapabilities(inventory).editing.available, true);
  assert.throws(() => compileSelectionWorkflow({ ...selectionArgs(), ...inventory }), { code: 'selection_unavailable' });
  const other = fixture();
  delete other.schemas.TextEncodeQwenImage21;
  assert.equal(inspectEditCapabilities(other).selection.available, true);
  assert.equal(inspectEditCapabilities(other).editing.available, false);
  assert.throws(() => compileEditWorkflow({ ...editArgs(), ...other }), { code: 'editing_unavailable' });
});

test('Qwen readiness refuses old profiles, ambiguous files, stale exact paths and missing second references', () => {
  for (const mutate of [
    ({ snapshot }) => { snapshot.profiles[0].id = 'builtin:qwen-image'; },
    ({ snapshot }) => { snapshot.profiles[0].components.model.status = 'ambiguous'; },
    ({ snapshot }) => { snapshot.profiles[0].runtime_supported = false; },
    ({ schemas }) => { schemas.UNETLoader.input.required.unet_name = [[files.model.split('/').at(-1)]]; },
    ({ schemas }) => { schemas.TextEncodeQwenImage21.input.required.images[1].template.names = ['image_1']; },
    ({ schemas }) => { schemas.KSampler.input.required.sampler_name = [['heun']]; },
  ]) {
    const inventory = fixture(); mutate(inventory);
    assert.equal(inspectEditCapabilities(inventory).editing.available, false);
    assert.throws(() => compileEditWorkflow({ ...editArgs(), ...inventory }), { code: 'editing_unavailable' });
  }
});

test('malformed inputs fail before producing a workflow', () => {
  for (const points of [[], [{ x: 1, y: 2, label: 0 }], [{ x: -1, y: 2, label: 1 }], [{ x: 1.5, y: 2, label: 1 }],
    [{ x: 1, y: 32768, label: 1 }], Array.from({ length: 65 }, () => ({ x: 1, y: 2, label: 1 }))]) {
    assert.throws(() => compileSelectionWorkflow({ ...selectionArgs(), points }), { code: 'invalid_points' });
  }
  for (const sourceFile of ['../outside.png', 'C:/outside.png', '/outside.png', 'dir/../outside.png', 'https://example.com/image.png']) {
    assert.throws(() => compileSelectionWorkflow({ ...selectionArgs(), sourceFile }), { code: 'invalid_file' });
  }
  for (const [patch, code] of [[{ operation: 'polish' }, 'invalid_operation'], [{ replacementPrompt: '   ' }, 'invalid_prompt'],
    [{ seed: -1 }, 'invalid_generation'], [{ steps: 0 }, 'invalid_generation'], [{ seed: Number.MAX_SAFE_INTEGER + 1 }, 'invalid_generation'],
    [{ crop: { x: 0, y: 0, width: 0, height: 500 } }, 'invalid_crop'], [{ filenamePrefix: '../overwrite' }, 'invalid_file']]) {
    assert.throws(() => compileEditWorkflow({ ...editArgs(), ...patch }), { code });
  }
});

test('incompatible live schemas cannot silently create invalid links or exceed runtime limits', () => {
  const wrongOutput = fixture(); wrongOutput.schemas.TextEncodeQwenImage21.output[2] = 'IMAGE';
  assert.throws(() => compileEditWorkflow({ ...editArgs(), ...wrongOutput }), { code: 'incompatible_node' });
  const missingInput = fixture(); missingInput.schemas.KSampler.input.required.extra_model = ['MODEL'];
  assert.throws(() => compileEditWorkflow({ ...editArgs(), ...missingInput }), { code: 'incompatible_node' });
  assert.throws(() => compileEditWorkflow({ ...editArgs(), crop: { x: 0, y: 0, width: 16385, height: 400 } }), { code: 'incompatible_node' });
});

for (const legacyCombos of [false, true]) test(`native Union inpaint connects the real mask branch with ${legacyCombos ? 'legacy' : 'V3'} combos`, () => {
  const inventory = fixture({ nativeInpaint: true, legacyCombos }), result = compileEditWorkflow({ ...editArgs(), ...inventory, engine: 'native-inpaint' });
  assertGraphLinks(result);
  const capability = inspectEditCapabilities(inventory).editing;
  assert.equal(capability.engine, 'reference-edit', 'installed optional weights must not change the default editor');
  assert.equal(capability.recipeId, 'qwen-image-2.1-edit');
  assert.equal(capability.nativeInpaint.available, true);
  assert.equal(result.recipeId, 'qwen-image-2.1-union-inpaint');
  assert.equal(result.settings.engine, 'native-inpaint');
  assert.equal(result.settings.conditioning, 'text-only');
  assert.equal(result.settings.modelPatch, 'Qwen/Qwen-Image-2.1-Fun-Controlnet-Union.safetensors');
  assert.equal(get(result, 'ModelPatchLoader').name, result.settings.modelPatch);
  const branch = get(result, 'ZImageFunControlnet'), encoded = get(result, 'TextEncodeQwenImage21');
  assert.equal(from(result, branch.model_patch).class_type, 'ModelPatchLoader');
  assert.equal(from(result, branch.model).class_type, 'UNETLoader');
  assert.equal(from(result, branch.vae).class_type, 'VAELoader');
  assert.equal(from(result, branch.inpaint_image).inputs.image, 'awiw-edits/crop.png');
  assert.equal(from(result, branch.mask).class_type, 'LoadImageMask');
  assert.equal(from(result, branch.mask).inputs.channel, 'red', 'white-change mask is passed directly without inversion');
  assert.equal(branch.image, undefined, 'an RGB source is not a structural control map');
  assert.deepEqual([branch.strength, branch.start_percent, branch.end_percent], [1, 0, 1]);
  const sampled = get(result, 'SamplerCustom');
  assert.equal(from(result, sampled.model).class_type, 'ZImageFunControlnet');
  assert.equal(sampled.cfg, 1);
  assert.equal(sampled.add_noise, true);
  assert.equal(sampled.noise_seed, editArgs().seed);
  assert.equal(from(result, sampled.sampler).class_type, 'KSamplerSelect');
  assert.equal(get(result, 'KSamplerSelect').sampler_name, 'euler');
  assert.equal(from(result, sampled.sigmas).class_type, 'ManualSigmas');
  const sigmas = get(result, 'ManualSigmas').sigmas.split(',').map(Number);
  assert.equal(sigmas.length, editArgs().steps + 1);
  assert.ok(sigmas.every(Number.isFinite));
  assert.ok(sigmas.every((value, index) => index === 0 || value < sigmas[index - 1]));
  assert.equal(sigmas[0], 1); assert.equal(sigmas.at(-2), .02); assert.equal(sigmas.at(-1), 0);
  assert.equal(Object.values(result.prompt).some(node => node.class_type === 'KSampler'), false,
    'Union uses its explicit dynamic-shift schedule rather than the base model simple schedule');
  assert.equal(Object.keys(encoded).some(key => key.startsWith('images.')), false, 'native replacement retains text-only target conditioning');
  assert.equal(encoded.vae, undefined, 'reference latents must not be added to the text conditioning');
  assert.doesNotMatch(encoded.prompt, /<image\d+>/, 'there is no vision slot for an image-reference instruction');
  assert.equal(Object.values(result.prompt).some(node => node.class_type === 'EmptyImage'), false);
  const latent = get(result, 'LatentUpscale');
  assert.deepEqual(latent.samples, [find(result, 'TextEncodeQwenImage21')[0], 2], 'resize the exact empty 64-channel Qwen latent');
  assert.deepEqual(result.settings.samplingSize, { width: 864, height: 1184 });
  assert.deepEqual([latent.width, latent.height], [432, 592], 'core eight-pixel resize widgets must account for the Qwen sixteen-pixel VAE');
  assert.deepEqual(sampled.latent_image, [find(result, 'LatentUpscale')[0], 0]);
  const composites = Object.values(result.prompt).filter(node => node.class_type === 'ImageCompositeMasked');
  assert.deepEqual(composites.at(-1).inputs.mask, branch.mask, 'final composite uses the same feathered mask');
  assert.deepEqual([composites.at(-1).inputs.x, composites.at(-1).inputs.y], [237, 119]);
  assert.equal(from(result, get(result, 'JoinImageWithAlpha').alpha).inputs.image, 'awiw-edits/source.png');
  assert.equal(from(result, get(result, 'SaveImage').images).class_type, 'JoinImageWithAlpha');
});

test('installing Union does not silently change the default graph or a requested reference edit', () => {
  const args = editArgs(), original = compileEditWorkflow(args), installed = fixture({ nativeInpaint: true });
  const capability = inspectEditCapabilities(installed).editing;
  assert.equal(capability.nativeInpaint.available, true);
  assert.equal(capability.engine, 'reference-edit');
  assert.equal(capability.recipeId, original.recipeId);
  for (const choice of [{}, { engine: 'reference-edit' }]) {
    const edited = compileEditWorkflow({ ...args, ...installed, ...choice });
    assert.deepEqual(edited.prompt, original.prompt, 'adding the optional patch cannot alter source-and-mask reference conditioning');
    assert.deepEqual(edited.settings, original.settings);
    assert.equal(edited.recipeId, 'qwen-image-2.1-edit');
  }
});

test('invalid engine choices fail instead of being treated as automatic fallback', () => {
  for (const engine of [null, '', 'auto', 'unknown', 0, false, {}, []]) {
    assert.throws(() => compileEditWorkflow({ ...editArgs(), ...fixture({ nativeInpaint: true }), engine }),
      { statusCode: 400, code: 'invalid_engine' });
  }
});

test('native branch is never advertised by an old node, ambiguous or unrelated patch filename', () => {
  const situations = [
    ['missing_node', value => { value.schemas.ZImageFunControlnet.description = 'Applies Z-Image ControlNet.'; value.schemas.ZImageFunControlnet.search_aliases = ['z-image controlnet']; }],
    ['incompatible_node', value => { value.schemas.ZImageFunControlnet.input.optional.mask = ['IMAGE']; }],
    ['incompatible_node', value => { value.schemas.ModelPatchLoader.output = ['MODEL']; }],
    ['incompatible_node', value => { value.schemas.LatentUpscale.input.required.samples = ['IMAGE']; }],
    ['incompatible_node', value => { value.schemas.LatentUpscale.input.required.upscale_method = [['bilinear']]; }],
    ['incompatible_node', value => { delete value.schemas.ManualSigmas; }],
    ['incompatible_node', value => { value.schemas.ManualSigmas.output = ['LATENT']; }],
    ['incompatible_node', value => { value.schemas.SamplerCustom.input.required.sigmas = ['LATENT']; }],
    ['incompatible_node', value => { value.schemas.KSamplerSelect.input.required.sampler_name = [['heun']]; }],
    ['incompatible_node', value => { value.schemas.ZImageFunControlnet.input.required.new_socket = ['CONDITIONING']; }],
    ['missing_model', value => { value.schemas.ModelPatchLoader.input.required.name = [['qwen_image_controlnet.safetensors', 'custom_Qwen-Image-2.1-Fun-Controlnet-Union.safetensors']]; }],
    ['ambiguous_model', value => { value.schemas.ModelPatchLoader.input.required.name = [['a/Qwen-Image-2.1-Fun-Controlnet-Union.safetensors', 'b/Qwen-Image-2.1-Fun-Controlnet-Union.safetensors']]; }],
  ];
  for (const [code, change] of situations) {
    const inventory = fixture({ nativeInpaint: true }); change(inventory);
    const capability = inspectEditCapabilities(inventory).editing;
    assert.equal(capability.available, true, 'the existing reference editor remains available');
    assert.equal(capability.nativeInpaint.available, false);
    assert.equal(capability.nativeInpaint.reasonCode, code);
    assert.ok(capability.nativeInpaint.reason);
    assert.equal(capability.engine, 'reference-edit');
    assert.equal(compileEditWorkflow({ ...editArgs(), ...inventory }).recipeId, 'qwen-image-2.1-edit');
    assert.throws(() => compileEditWorkflow({ ...editArgs(), ...inventory, engine: 'native-inpaint' }),
      { statusCode: 409, code: 'native_inpaint_unavailable' }, 'an explicit native choice must never silently use the reference engine');
  }
  assert.throws(() => compileEditWorkflow({ ...editArgs(), engine: 'native-inpaint' }),
    { statusCode: 409, code: 'native_inpaint_unavailable' });
});

test('native removal sends the masked source only to Union and keeps text conditioning free of the object reference', () => {
  const inventory = fixture({ nativeInpaint: true });
  const result = compileEditWorkflow({ ...editArgs(), ...inventory, engine: 'native-inpaint', operation: 'remove', replacementPrompt: 'OLD TEXT' });
  assertGraphLinks(result);
  const encoded = get(result, 'TextEncodeQwenImage21'), branch = get(result, 'ZImageFunControlnet');
  assert.doesNotMatch(encoded.prompt, /OLD TEXT|<image\d+>|wood|teapot|table/i, 'native default instructions must not leak old replacement text or a regression-specific scene');
  assert.equal(result.settings.conditioning, 'text-only');
  assert.deepEqual(Object.keys(encoded).filter(key => key.startsWith('images.')), []);
  assert.equal(encoded.vae, undefined, 'an unmasked reference must not reintroduce the selected object through reference latents');
  assert.equal(from(result, branch.inpaint_image).inputs.image, editArgs().cropFile);
  assert.equal(from(result, branch.mask).class_type, 'LoadImageMask');
  assert.equal(from(result, branch.mask).inputs.channel, 'red');
  assert.equal(Object.values(result.prompt).some(node => node.class_type === 'MaskToImage'), false, 'native masks are never additional vision references');
  assert.deepEqual(get(result, 'LatentUpscale').samples, [find(result, 'TextEncodeQwenImage21')[0], 2]);
  assert.equal(result.settings.replacementPrompt, '');
  inventory.schemas.ZImageFunControlnet.input.required.strength[1].max = 0.5;
  assert.throws(() => compileEditWorkflow({ ...editArgs(), ...inventory, engine: 'native-inpaint' }), { code: 'incompatible_node' });
});

test('native latent dimensions preserve portrait and landscape context and bound extreme crop ratios', () => {
  const inventory = fixture({ nativeInpaint: true });
  for (const [width, height] of [[512, 768], [768, 512], [1, 32767], [32767, 1]]) {
    // Source/crop dimensions in this compiler must also fit the ImageScale
    // schema, so use a schema limit matching the accepted source range.
    inventory.schemas.ImageScale.input.required.width[1].max = 32767;
    inventory.schemas.ImageScale.input.required.height[1].max = 32767;
    const result = compileEditWorkflow({ ...editArgs(), ...inventory, engine: 'native-inpaint', crop: { x: 0, y: 0, width, height } });
    const size = result.settings.samplingSize, resized = get(result, 'LatentUpscale');
    assert.ok(size.width >= 128 && size.width <= 4096 && size.height >= 128 && size.height <= 4096);
    assert.equal(size.width % 32, 0); assert.equal(size.height % 32, 0);
    assert.equal(resized.width / 8, size.width / 16); assert.equal(resized.height / 8, size.height / 16);
    if (Math.max(width / height, height / width) < 2) assert.ok(Math.abs(size.width / size.height - width / height) < 0.03);
  }
});

test('structure guide preview compiles a model-free native Canny workflow with recorded thresholds', () => {
  const { schemas } = fixture();
  for (const node of ['UNETLoader', 'CLIPLoader', 'VAELoader', 'SAM3_Detect']) delete schemas[node];
  schemas.PreviewImage.output = [];
  const args = { schemas, sourceFile: 'awiw-edits/source.png', lowThreshold: 0.15, highThreshold: 0.35 }, before = structuredClone(args);
  const result = compileStructureGuideWorkflow(args);
  assert.deepEqual(args, before);
  assertGraphLinks(result);
  assert.deepEqual(Object.values(result.prompt).map(node => node.class_type), ['LoadImage', 'Canny', 'PreviewImage']);
  assert.deepEqual(get(result, 'Canny'), { image: [find(result, 'LoadImage')[0], 0], low_threshold: 0.15, high_threshold: 0.35 });
  assert.equal(from(result, get(result, 'PreviewImage').images).class_type, 'Canny');
  assert.equal(result.recipeId, 'canny-structure-guide');
  assert.equal(result.graph.extra.awiw_composer.kind, 'image-structure-guide');
  assert.deepEqual(result.settings, { sourceFile: args.sourceFile, structureGuide: { mode: 'canny', lowThreshold: 0.15, highThreshold: 0.35 }, extractor: 'native-canny' });
  assert.deepEqual(result.graph.extra.awiw_composer.settings, result.settings);
});

test('structure preview rejects malformed ordering and live threshold limits before producing a workflow', () => {
  const { schemas } = fixture();
  const args = { schemas, sourceFile: 'awiw-edits/source.png' };
  assert.throws(() => compileStructureGuideWorkflow({ ...args, lowThreshold: 0.5, highThreshold: 0.2 }), { code: 'invalid_structure_guide' });
  assert.throws(() => compileStructureGuideWorkflow({ ...args, lowThreshold: '0.1' }), { code: 'invalid_structure_guide' });
  assert.throws(() => compileStructureGuideWorkflow({ ...args, lowThreshold: 0, highThreshold: 1 }), { code: 'incompatible_node' });
  for (const sourceFile of ['../outside.png', 'C:/outside.png', 'https://example.com/source.png']) {
    assert.throws(() => compileStructureGuideWorkflow({ ...args, sourceFile }), { code: 'invalid_file' });
  }
  delete schemas.Canny;
  assert.throws(() => compileStructureGuideWorkflow(args), { statusCode: 409, code: 'structure_guide_unavailable' });
});

for (const legacyCombos of [false, true]) test(`prepared structure controls use the separate Union image socket with ${legacyCombos ? 'legacy' : 'V3'} graph contracts`, () => {
  const inventory = fixture({ nativeInpaint: true, legacyCombos });
  const args = { ...editArgs(), ...inventory, engine: 'native-inpaint', guideFile: 'awiw-edits/cropped-guide.png',
    structureGuide: { mode: 'canny', lowThreshold: 0.12, highThreshold: 0.3 }, controlStrength: 0.65,
    maskExpansion: 12, feather: 4, contextPadding: 192 };
  const before = structuredClone(args), result = compileEditWorkflow(args), branch = get(result, 'ZImageFunControlnet');
  assert.deepEqual(args, before);
  assertGraphLinks(result);
  assert.equal(from(result, branch.image).inputs.image, args.guideFile);
  assert.equal(from(result, branch.inpaint_image).inputs.image, args.cropFile);
  assert.equal(from(result, branch.mask).class_type, 'LoadImageMask');
  assert.equal(branch.strength, 0.65);
  assert.deepEqual([branch.start_percent, branch.end_percent], [0, 1]);
  const encoded = get(result, 'TextEncodeQwenImage21');
  assert.equal(encoded.vae, undefined);
  assert.equal(Object.keys(encoded).some(key => key.startsWith('images.')), false);
  assert.equal(Object.values(result.prompt).some(node => node.class_type === 'Canny'), false, 'generation uses the exact prepared map rather than re-detecting a possibly changed source');
  assert.deepEqual(result.settings.structureGuide, args.structureGuide);
  assert.equal(result.settings.guideFile, args.guideFile);
  assert.equal(result.settings.controlStrength, args.controlStrength);
  assert.deepEqual(Object.fromEntries(['maskExpansion', 'feather', 'contextPadding'].map(key => [key, result.settings[key]])), { maskExpansion: 12, feather: 4, contextPadding: 192 });
  assert.deepEqual(result.graph.extra.awiw_composer.settings, result.settings);
});

test('guide and control changes are explicit and cannot silently enter reference editing or lose native validation', () => {
  const args = { ...editArgs(), ...fixture({ nativeInpaint: true }), engine: 'native-inpaint' };
  const guide = { mode: 'canny', lowThreshold: 0.1, highThreshold: 0.2 };
  for (const values of [{ structureGuide: guide }, { guideFile: 'awiw-edits/guide.png' }]) {
    assert.throws(() => compileEditWorkflow({ ...args, ...values }), { code: 'invalid_structure_guide' });
  }
  for (const values of [{ structureGuide: guide, guideFile: 'awiw-edits/guide.png' }, { guideFile: 'awiw-edits/guide.png' }, { controlStrength: 0.5 }]) {
    assert.throws(() => compileEditWorkflow({ ...args, ...values, engine: 'reference-edit' }), { code: 'structure_guide_unsupported', statusCode: 409 });
  }
  for (const controlStrength of ['1', null, false, NaN, Infinity]) {
    assert.throws(() => compileEditWorkflow({ ...args, controlStrength }), { code: 'invalid_control_strength' });
  }
  assert.throws(() => compileEditWorkflow({ ...args, controlStrength: 10.1 }), { code: 'incompatible_node' });
  const limited = structuredClone(args); limited.schemas.ZImageFunControlnet.input.required.strength[1].max = 0.5;
  assert.throws(() => compileEditWorkflow({ ...limited, controlStrength: 0.6 }), { code: 'incompatible_node' });
  assert.equal(get(compileEditWorkflow({ ...limited, controlStrength: 0.4 }), 'ZImageFunControlnet').strength, 0.4);
  const noSocket = structuredClone(args); delete noSocket.schemas.ZImageFunControlnet.input.optional.image;
  assert.equal(inspectEditCapabilities(noSocket).editing.nativeInpaint.available, true, 'ordinary inpainting does not require the extra guide socket');
  assert.throws(() => compileEditWorkflow({ ...noSocket, structureGuide: guide, guideFile: 'awiw-edits/guide.png' }), { code: 'structure_guide_unavailable', statusCode: 409 });
});

test('ordinary editing keeps the previous graph defaults and records actual mask processing separately from the crop', () => {
  const args = { ...editArgs(), ...fixture({ nativeInpaint: true }), engine: 'native-inpaint' }, result = compileEditWorkflow(args);
  assert.equal(get(result, 'ZImageFunControlnet').image, undefined);
  assert.equal(get(result, 'ZImageFunControlnet').strength, 1);
  assert.equal(result.settings.structureGuide, null);
  assert.equal(result.settings.guideFile, undefined);
  assert.equal(result.settings.maskExpansion, 3);
  assert.equal(result.settings.feather, 1);
  assert.equal(result.settings.contextPadding, null);
  assert.deepEqual(result.settings.crop, args.crop);
  for (const values of [{ maskExpansion: '3' }, { maskExpansion: 33 }, { maskExpansion: -1 }, { feather: 17 }, { feather: 0.5 }, { contextPadding: 0 }, { contextPadding: 1024 }, { contextPadding: '192' }]) {
    assert.throws(() => compileEditWorkflow({ ...args, ...values }), { code: 'invalid_region_options' });
  }
});

test('native editing rejects disabling its source branch and removal rejects preserving the removed outlines', () => {
  const args = { ...editArgs(), ...fixture({ nativeInpaint: true }), engine: 'native-inpaint' };
  for (const operation of ['modify', 'add', 'remove']) {
    for (const controlStrength of [0, -0.1]) {
      assert.throws(() => compileEditWorkflow({ ...args, operation, controlStrength }), { code: 'invalid_control_strength' });
    }
    assert.equal(get(compileEditWorkflow({ ...args, operation, controlStrength: .01 }), 'ZImageFunControlnet').strength, .01);
  }
  assert.throws(() => compileEditWorkflow({ ...args, operation: 'remove',
    structureGuide: { mode: 'canny', lowThreshold: .1, highThreshold: .2 }, guideFile: 'awiw-edits/guide.png' }),
  { code: 'structure_guide_remove_conflict', statusCode: 409 });
});
