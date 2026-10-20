import test from 'node:test';
import assert from 'node:assert/strict';
import { videoJobStage } from '../backend/comfy-video-stage.mjs';

const job = (class_type, progress = {}) => ({ status: 'running', prompt: { '3': { class_type } }, progress: { node: { id: '3', value: null, max: null, ...progress } } });

test('video stage follows observed node types and does not invent a model-loading percentage', () => {
  for (const type of ['UNETLoader', 'CLIPLoader', 'DualCLIPLoader', 'VAELoader', 'LoraLoader', 'LoraLoaderModelOnly']) {
    assert.deepEqual(videoJobStage(job(type)), { id: 'loading', nodeId: '3', nodeType: type });
  }
  assert.equal(videoJobStage(job('CLIPTextEncode')).id, 'encoding');
  assert.equal(videoJobStage(job('MiniMaxH3ImageToVideo')).id, 'encoding');
  assert.equal(videoJobStage(job('MiniMaxH3ReferenceToVideo')).id, 'encoding');
  assert.equal(videoJobStage(job('MiniMaxH3AddGuide')).id, 'encoding');
  assert.equal(videoJobStage(job('AWIWH3RelayAcceptedVideoContext')).id, 'encoding');
  assert.equal(videoJobStage(job('H3RelayInternalChainContext')).id, 'encoding');
  assert.equal(videoJobStage(job('VAEDecodeTiled')).id, 'decoding');
  assert.equal(videoJobStage(job('LTXVAudioVAEDecode')).id, 'decoding');
  assert.equal(videoJobStage(job('VAEDecodeAudio')).id, 'decoding');
  assert.equal(videoJobStage(job('SaveVideo')).id, 'saving');
  assert.equal(videoJobStage(job('UnrecognizedCustomNode')).id, 'running');
  assert.deepEqual(videoJobStage({ status: 'running' }), { id: 'preparing', nodeId: null, nodeType: null });
});

test('sampler loading or initialization remains distinct until actual sampling progress', () => {
  for (const type of ['KSamplerAdvanced', 'SamplerCustomAdvanced', 'H3RelayGenerateShot']) {
    assert.equal(videoJobStage(job(type)).id, 'preparing-sampling');
    assert.equal(videoJobStage(job(type, { value: 0, max: 20 })).id, 'preparing-sampling');
    assert.equal(videoJobStage(job(type, { value: 1, max: 20 })).id, 'sampling');
    assert.equal(videoJobStage(job(type, { value: 1, max: null })).id, 'preparing-sampling');
  }
});

test('terminal, queued and disconnected states cannot retain a stale loader label', () => {
  for (const status of ['queued', 'complete', 'failed', 'canceled']) assert.deepEqual(videoJobStage({ ...job('UNETLoader'), status }), { id: status, nodeId: null, nodeType: null });
  const disconnected = job('UNETLoader'); disconnected.progress.status = 'disconnected';
  assert.deepEqual(videoJobStage(disconnected), { id: 'running', nodeId: null, nodeType: null });
});
