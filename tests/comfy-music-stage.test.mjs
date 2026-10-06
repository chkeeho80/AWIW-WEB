import test from 'node:test';
import assert from 'node:assert/strict';
import { musicJobStage } from '../backend/comfy-music-stage.mjs';

const job = (class_type, node = {}) => ({ status: 'running', prompt: { '3': { class_type } },
  progress: { node: { id: '3', label: 'Current node', value: null, max: null, ...node } } });

test('Music stage follows the current native node without guessing percentages', () => {
  for (const [type, id] of [
    ['CheckpointLoaderSimple', 'loading'], ['CLIPLoader', 'loading'],
    ['YuE2GenerateABC', 'planning'], ['YuE2GenerateMusic', 'music-tokens'],
    ['TextEncodeAceStepAudio1.5', 'encoding'],
    ['VAEDecodeAudioTiled', 'decoding'], ['VAEDecodeAudio', 'decoding'],
    ['SaveAudioAdvanced', 'saving'], ['SaveAudio', 'saving'], ['SaveAudioMP3', 'saving'], ['SaveAudioWAV', 'saving'],
  ]) assert.deepEqual(musicJobStage(job(type)), { id, nodeId: '3', nodeType: type });
  assert.equal(musicJobStage(job('ConditioningZeroOut')).id, 'running');
  assert.deepEqual(musicJobStage({ status: 'running' }), { id: 'preparing', nodeId: null, nodeType: null });
});

test('Music sampling begins only with an observed positive sampling step', () => {
  for (const type of ['KSampler', 'KSamplerAdvanced', 'SamplerCustomAdvanced']) {
    for (const progress of [{}, { value: 0, max: 32 }, { value: 1, max: null }, { value: NaN, max: 32 }]) {
      assert.equal(musicJobStage(job(type, progress)).id, 'preparing-sampling');
    }
    assert.equal(musicJobStage(job(type, { value: 1, max: 32 })).id, 'sampling');
  }
  const cached = job('YuE2GenerateMusic'); cached.progress.completed = 5; cached.progress.total = 8;
  assert.equal(musicJobStage(cached).id, 'music-tokens', 'cached nodes do not imply a later execution stage');
});

test('exact node labels support snapshots without prompts, while known prompt types remain authoritative', () => {
  for (const [label, id] of [['YuE2GenerateABC', 'planning'], ['Generate music tokens', 'music-tokens'], ['Decode audio in tiles', 'decoding'],
    ['TextEncodeAceStepAudio1.5', 'encoding'], ['Encode ACE-Step style, lyrics and audio codes', 'encoding'], ['ACE-Step 1.5 Turbo checkpoint', 'loading']]) {
    assert.equal(musicJobStage({ status: 'running', progress: { node: { id: 3, label } } }).id, id);
  }
  assert.equal(musicJobStage(job('UnrecognizedNode', { label: 'YuE2GenerateABC' })).id, 'running');
  assert.equal(musicJobStage({ status: 'running', progress: { node: { id: '3', label: 'Unknown loading progress' } } }).id, 'running');
});

test('queued, terminal and disconnected Music snapshots discard stale node stages', () => {
  for (const status of ['queued', 'complete', 'failed', 'canceled']) {
    assert.deepEqual(musicJobStage({ ...job('YuE2GenerateABC'), status }), { id: status, nodeId: null, nodeType: null });
  }
  const disconnected = job('CheckpointLoaderSimple'); disconnected.progress.status = 'disconnected';
  assert.deepEqual(musicJobStage(disconnected), { id: 'running', nodeId: null, nodeType: null });
});
