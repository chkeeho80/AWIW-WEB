import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPONENT_KINDS, COMPONENT_ROLES, classifyComponent } from '../backend/component-kinds.mjs';

test('native patches have a dedicated folder role independent of ControlNet and generic adapters', () => {
  assert.deepEqual(COMPONENT_KINDS.find(([id]) => id === 'model-patch'), ['model-patch', 'Model Patch']);
  assert.equal(COMPONENT_ROLES.model_patches, 'model-patch');
  assert.equal(classifyComponent({ path: 'C:/Comfy/models/model_patches/Qwen/Union.safetensors', kind: 'Other', group: 'other' }), 'model-patch');
  assert.equal(classifyComponent({ path: 'C:\\Comfy\\models\\MODEL_PATCHES\\Qwen\\weights.safetensors', kind: 'ControlNet', group: 'other' }), 'model-patch');
  assert.equal(classifyComponent({ path: 'C:/Comfy/models/controlnet/Union.safetensors' }), 'controlnet');
  assert.equal(classifyComponent({ path: 'C:/Comfy/models/adapters/weights.safetensors' }), 'adapter');
  for (const kind of ['Model Patch', 'model_patch', 'model-patch', 'model_patches']) {
    assert.equal(classifyComponent({ path: 'C:/External/weights.safetensors', kind }), 'model-patch');
  }
});

test('native patch support keeps generation folders and unknown files out of Components', () => {
  for (const group of ['checkpoints', 'diffusion', 'loras']) {
    assert.equal(classifyComponent({ path: `C:/Comfy/models/${group}/Qwen-Controlnet-Union.safetensors`, kind: 'Model Patch', group }), '');
  }
  assert.equal(classifyComponent({ path: 'C:/Comfy/models/unknown/Qwen-Image-Fun-Controlnet-Union.safetensors', kind: 'Other', group: 'other' }), '');
  assert.equal(classifyComponent({ path: 'C:/Comfy/models/unknown/model_patches.safetensors' }), '');
});

test('approximate VAE weights use the existing VAE component type', () => {
  assert.equal(COMPONENT_ROLES.vae_approx, 'vae');
  assert.equal(classifyComponent({ path: 'C:/Comfy/models/vae_approx/taesd_decoder.pth', group: 'other', kind: 'Other' }), 'vae');
  assert.equal(classifyComponent({ path: 'C:\\Comfy\\models\\VAE_APPROX\\family\\preview.pth' }), 'vae');
  assert.equal(classifyComponent({ path: 'C:/Comfy/models/vae_approx/lora.safetensors', group: 'loras' }), '');
});
