import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectModelStructure, validModelStructure } from '../backend/model-structure.mjs';
import { lotusHeader, upsamplerHeader, samHeader } from './helpers/model-structure-fixtures.mjs';

test('complete task-conditioned U-Net structure identifies image processing without claiming a depth release', () => {
  for (const channels of [4, 8]) {
    const result = inspectModelStructure(lotusHeader(channels));
    assert.deepEqual(result.purposes, ['image']); assert.equal(result.role, 'image-processing');
    assert.equal(result.architecture, 'lotus-task-unet'); assert.equal(result.evidence.length, 8);
    assert.deepEqual(validModelStructure(result), result);
    assert.equal(result.family, undefined); assert.equal(result.task, undefined);
  }
});

test('similar or incomplete tensors and declared free-form metadata do not establish structure', () => {
  assert.equal(inspectModelStructure({ __metadata__: { architecture: 'lotus-task-unet', purpose: 'image' }, 'class_embedding.linear_1.weight': { shape: [1280, 4] } }), null);
  for (const key of Object.keys(lotusHeader())) {
    const header = lotusHeader(); delete header[key]; assert.equal(inspectModelStructure(header), null, key);
    const wrong = lotusHeader(); wrong[key].shape[0]++; assert.equal(inspectModelStructure(wrong), null, key);
  }
  assert.equal(inspectModelStructure(lotusHeader(9)), null);
});

test('cached structure proof requires its supported source, version, role, purpose and complete evidence', () => {
  const proof = inspectModelStructure(lotusHeader());
  for (const patch of [{ version: 2 }, { source: 'filename' }, { architecture: 'unknown-net' }, { role: 'generation' }, { purposes: ['video'] }, { purposes: ['image', 'video'] }, { evidence: proof.evidence.slice(1) }, { evidence: [...proof.evidence.slice(1), proof.evidence[1]] }]) assert.equal(validModelStructure({ ...proof, ...patch }), null);
  assert.deepEqual(validModelStructure({ ...proof, rawMetadata: 'never browse this', evidence: proof.evidence.map(entry => ({ ...entry, tensorData: 'not evidence' })) }), proof);
});

test('video latent upsampler needs both its explicit configuration and matching 5D/4D tensors', () => {
  const header = upsamplerHeader(), result = inspectModelStructure(header);
  assert.equal(result.architecture, 'video-latent-upsampler'); assert.equal(result.source, 'metadata+tensor');
  assert.deepEqual(result.purposes, ['video']); assert.equal(result.role, 'upscale');
  assert.deepEqual(validModelStructure(result), result);
  assert.equal(inspectModelStructure({ __metadata__: header.__metadata__ }), null);
  const noMetadata = upsamplerHeader(); delete noMetadata.__metadata__; assert.equal(inspectModelStructure(noMetadata), null);
  const wrong = upsamplerHeader(); wrong['initial_conv.weight'].shape = [1024, 128, 3, 3]; assert.equal(inspectModelStructure(wrong), null);
  for (const config of ['not JSON', JSON.stringify({ _class_name: 'LatentUpsampler' }), JSON.stringify({ ...result.configuration, dims: 2 })]) assert.equal(inspectModelStructure({ ...header, __metadata__: { config } }), null);
  assert.equal(validModelStructure({ ...result, configuration: { ...result.configuration, spatial_upsample: false } }), null);
});

test('segmentation needs detector heads, geometry and tracker mask-decoder structures together', () => {
  for (const prefix of ['tracker.model.sam_mask_decoder', 'tracker.sam_mask_decoder']) {
    const header = samHeader(prefix), result = inspectModelStructure(header);
    assert.equal(result.architecture, 'sam3-detector-tracker'); assert.equal(result.role, 'selection');
    assert.deepEqual(result.purposes, ['image']); assert.deepEqual(validModelStructure(result), result);
    for (const key of Object.keys(header)) {
      const partial = structuredClone(header); delete partial[key]; assert.equal(inspectModelStructure(partial), null, key);
    }
  }
  assert.equal(inspectModelStructure({ 'detector.segmentation_head.instance_seg_head.weight': { shape: [256, 256, 1, 1] } }), null);
});
