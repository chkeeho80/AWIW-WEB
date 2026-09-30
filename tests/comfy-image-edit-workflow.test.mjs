import assert from 'node:assert/strict';
import test from 'node:test';
import { compileEditWorkflow, compileSelectionWorkflow, inspectEditCapabilities } from '../backend/comfy-image-edit-workflow.mjs';
import { validatePrompt } from '../backend/comfy-workflows.mjs';

import { imageEditFixture as fixture, imageEditFiles as files } from './helpers/comfy-image-edit-fixture.mjs';

const selectionArgs = () => ({ ...fixture(), model: files.sam, sourceFile: 'awiw-edits/source.png',
  points: [{ x: 351, y: 603, label: 1 }, { x: 400, y: 601, label: 0 }] });
const editArgs = () => ({ ...fixture(), sourceFile: 'awiw-edits/source.png', cropFile: 'awiw-edits/crop.png', maskFile: 'awiw-edits/mask.png',
  crop: { x: 237, y: 119, width: 387, height: 529 }, operation: 'replace', replacementPrompt: 'A natural open hand',
  seed: 47, steps: 20, filenamePrefix: 'AWIW/Edits/edit-unique' });
const find = (result, type) => Object.entries(result.prompt).find(([, node]) => node.class_type === type);
const get = (result, type) => find(result, type)[1].inputs;
const from = (result, link) => result.prompt[link[0]];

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
  assert.deepEqual(capabilities.editing, { available: true, recipeId: 'qwen-image-2.1-edit', reason: '' });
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
