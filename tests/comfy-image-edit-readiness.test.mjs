import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectEditCapabilities, compileEditWorkflow, compileGuidedGenerationWorkflow } from '../backend/comfy-image-edit-workflow.mjs';
import { imageEditFixture } from './helpers/comfy-image-edit-fixture.mjs';

const masked = inventory => ({ ...inventory, engine: 'native-inpaint', operation: 'modify',
  sourceFile: 'edits/source.png', cropFile: 'edits/crop.png', maskFile: 'edits/mask.png',
  crop: { x: 0, y: 0, width: 384, height: 256 }, replacementPrompt: 'A turquoise teapot on a stone counter.',
  seed: 17, steps: 40, filenamePrefix: 'Edits/readiness' });
const guided = inventory => ({ ...inventory, guideFile: 'edits/guide.png', structureGuide: { mode: 'grayscale' },
  width: 384, height: 256, replacementPrompt: 'A copper kettle on a white marble counter.',
  seed: 17, steps: 40, filenamePrefix: 'Edits/guided-readiness' });

for (const legacyCombos of [false, true]) {
  for (const [name, removeReferenceDependency] of [
    ['ordinary KSampler', schemas => { delete schemas.KSampler; }],
    ['reference image sockets', schemas => { delete schemas.TextEncodeQwenImage21.input.required.images; }],
    ['mask reference conversion', schemas => { delete schemas.MaskToImage; }],
  ]) test(`native masked and guided generation remain ready without unused ${name} (${legacyCombos ? 'legacy' : 'V3'})`, () => {
    const inventory = imageEditFixture({ nativeInpaint: true, legacyCombos });
    removeReferenceDependency(inventory.schemas);
    const before = structuredClone(inventory), capabilities = inspectEditCapabilities(inventory).editing;
    assert.equal(capabilities.referenceEdit.available, false);
    assert.ok(capabilities.referenceEdit.reason);
    assert.equal(capabilities.available, true, 'native masked editing still satisfies overall masked readiness');
    assert.equal(capabilities.reason, '');
    assert.equal(capabilities.preferredEngine, 'native-inpaint');
    assert.equal(capabilities.nativeInpaint.available, true);
    assert.equal(capabilities.nativeGuidedGeneration.available, true);
    const edit = compileEditWorkflow(masked(inventory));
    const rendering = compileGuidedGenerationWorkflow(guided(inventory));
    for (const result of [edit, rendering]) {
      assert.equal(result.settings.conditioning, 'text-only');
      assert.ok(Object.values(result.prompt).some(node => node.class_type === 'SamplerCustom'));
      assert.equal(Object.values(result.prompt).some(node => node.class_type === 'KSampler' || node.class_type === 'MaskToImage'), false);
    }
    assert.throws(() => compileEditWorkflow({ ...masked(inventory), engine: 'reference-edit' }), { code: 'editing_unavailable' });
    assert.deepEqual(inventory, before, 'capability inspection and compilation do not mutate runtime schemas');
  });
}

test('native readiness ignores ordinary sampler menus and a missing second image reference', () => {
  const inventory = imageEditFixture({ nativeInpaint: true });
  inventory.schemas.KSampler.input.required.sampler_name = [['heun']];
  inventory.schemas.KSampler.input.required.scheduler = [['normal']];
  inventory.schemas.TextEncodeQwenImage21.input.required.images[1].template.names = ['image_1'];
  const capability = inspectEditCapabilities(inventory).editing;
  assert.equal(capability.referenceEdit.available, false);
  assert.equal(capability.nativeInpaint.available, true);
  assert.equal(capability.nativeGuidedGeneration.available, true);
  assert.doesNotThrow(() => compileEditWorkflow(masked(inventory)));
  assert.doesNotThrow(() => compileGuidedGenerationWorkflow(guided(inventory)));
});

test('native availability includes shared base components instead of only the Union patch', () => {
  for (const mutate of [
    inventory => { inventory.snapshot.profiles[0].components.model.status = 'missing'; },
    inventory => { inventory.schemas.CLIPLoader.input.required.clip_name = [['unrelated.safetensors']]; },
    inventory => { delete inventory.schemas.VAELoader; },
    inventory => { delete inventory.schemas.TextEncodeQwenImage21; },
  ]) {
    const inventory = imageEditFixture({ nativeInpaint: true }); mutate(inventory);
    const capability = inspectEditCapabilities(inventory).editing;
    assert.equal(capability.available, false);
    assert.equal(capability.referenceEdit.available, false);
    for (const native of [capability.nativeInpaint, capability.nativeGuidedGeneration]) {
      assert.equal(native.available, false);
      assert.ok(native.reason); assert.equal(native.reasonCode, 'editing_unavailable');
    }
    assert.throws(() => compileGuidedGenerationWorkflow(guided(inventory)), { code: 'native_guided_unavailable' });
  }
});

test('reference editing remains available when native-only sampling nodes are absent', () => {
  const inventory = imageEditFixture({ nativeInpaint: true });
  delete inventory.schemas.ManualSigmas;
  const capability = inspectEditCapabilities(inventory).editing;
  assert.equal(capability.referenceEdit.available, true);
  assert.equal(capability.available, true);
  assert.equal(capability.preferredEngine, 'reference-edit');
  assert.equal(capability.nativeInpaint.available, false);
  assert.equal(capability.nativeGuidedGeneration.available, false);
  const result = compileEditWorkflow({ ...masked(inventory), engine: 'reference-edit' });
  assert.ok(Object.values(result.prompt).some(node => node.class_type === 'KSampler'));
});
