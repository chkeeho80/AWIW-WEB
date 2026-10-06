import test from 'node:test';
import assert from 'node:assert/strict';
import { imageJobStage } from '../backend/comfy-image-stage.mjs';

const job = (class_type, node = {}) => ({ status: 'running', prompt: { '9': { class_type } },
  progress: { node: { id: '9', label: 'Current node', value: null, max: null, ...node } } });

test('Image stages follow observed workflow nodes through base generation and optional processing', () => {
  for (const [name, id] of [
    ['ModelStudio', 'loading'], ['LoRAStudio', 'loading'], ['PromptEncoder', 'encoding'],
    ['VAEDecodeStudio', 'decoding'], ['ImageRefiner', 'polishing'], ['ImageRefinerFinalize', 'polishing'],
    ['UpscaleStudio', 'upscaling'], ['GenerationArchive', 'saving'],
  ]) {
    const type = `Anythingwhatiwant_${name}`;
    assert.deepEqual(imageJobStage(job(type)), { id, nodeId: '9', nodeType: type });
  }
  assert.equal(imageJobStage(job('Anythingwhatiwant_ImagePreview')).id, 'running');
  assert.deepEqual(imageJobStage({ status: 'running', settings: { includeUpscale: true } }), { id: 'preparing', nodeId: null, nodeType: null });
});

test('base sampler steps never imply upscale execution, even when the base sampler reaches its maximum', () => {
  const type = 'Anythingwhatiwant_SamplerStudio';
  for (const progress of [{}, { value: 0, max: 32 }, { value: 1, max: null }, { value: NaN, max: 32 }]) {
    assert.equal(imageJobStage(job(type, progress)).id, 'preparing-sampling');
  }
  for (const value of [1, 32]) assert.equal(imageJobStage({ ...job(type, { value, max: 32 }),
    settings: { includeUpscale: true }, progress: { ...job(type, { value, max: 32 }).progress, completed: 8, total: 10 } }).id, 'sampling');
});

test('native expanded children resolve to a known optional processor, without guessing from labels or a matching prefix', () => {
  for (const name of ['core_model_loader', 'core_encode', 'core_sampler', 'core_decode', 'core_batch_1_core_sampler']) {
    assert.deepEqual(imageJobStage(job('Anythingwhatiwant_UpscaleStudio', { id: `9.0.0.${name}` })),
      { id: 'upscaling', nodeId: '9', nodeType: 'Anythingwhatiwant_UpscaleStudio' });
  }
  assert.equal(imageJobStage(job('Anythingwhatiwant_ImageRefiner', { id: '9.0.0.finalize' })).id, 'polishing');
  for (const nodeId of ['90.0.0.core_sampler', '9.anything', '9.0.core_sampler']) {
    assert.equal(imageJobStage(job('Anythingwhatiwant_UpscaleStudio', { id: nodeId })).id, 'running');
  }
  assert.equal(imageJobStage(job('UnknownNode', { id: '9.0.0.core_sampler', label: 'Anythingwhatiwant_UpscaleStudio' })).id, 'running');
  const exact = job('Anythingwhatiwant_UpscaleStudio', { id: '9.0.0.core_sampler' });
  exact.prompt['9.0.0.core_sampler'] = { class_type: 'UnknownNode' };
  assert.deepEqual(imageJobStage(exact), { id: 'running', nodeId: '9.0.0.core_sampler', nodeType: 'UnknownNode' });
});

test('queued, terminal and disconnected Image jobs discard stale processing stages', () => {
  for (const status of ['queued', 'complete', 'failed', 'canceled']) {
    assert.deepEqual(imageJobStage({ ...job('Anythingwhatiwant_UpscaleStudio'), status }), { id: status, nodeId: null, nodeType: null });
  }
  const disconnected = job('Anythingwhatiwant_UpscaleStudio'); disconnected.progress.status = 'disconnected';
  assert.deepEqual(imageJobStage(disconnected), { id: 'running', nodeId: null, nodeType: null });
});
