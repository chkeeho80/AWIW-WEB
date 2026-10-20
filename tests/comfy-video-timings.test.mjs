import test from 'node:test';
import assert from 'node:assert/strict';
import { recordVideoNodeTiming as event } from '../backend/comfy-video-timings.mjs';
const job = () => ({ origin: 'composer-video', prompt: { '1': { class_type: 'UNETLoader' }, '2': { class_type: 'MiniMaxH3ReferenceToVideo' },
  '3': { class_type: 'SamplerCustomAdvanced' }, '4': { class_type: 'VAEDecode' }, '5': { class_type: 'SaveVideo' } } });

test('native video timings separate cached input work from measured conditioning, sampling, decoding and output', () => {
  const value = job();
  event(value, 'execution_start', {}, 1000); event(value, 'execution_cached', { nodes: ['1', 'unknown'] }, 1010);
  event(value, 'executing', { node: '2' }, 1100); event(value, 'executing', { node: '3' }, 1300);
  event(value, 'progress', { value: 4, max: 4 }, 2500); event(value, 'executing', { node: '4' }, 3100);
  event(value, 'executed', { node: '4' }, 3500); event(value, 'executing', { node: '5' }, 3600);
  event(value, 'execution_success', {}, 3800);
  assert.deepEqual(value.timings.phaseDurationsMs, { load: 0, conditioning: 200, sampling: 1800, decode: 400, output: 200 });
  assert.equal(value.timings.complete, true); assert.equal(value.timings.nodes[0].cached, true);
  event(value, 'executing', { node: '5' }, 9000); assert.equal(value.timings.nodes.length, 5);
});

test('timing observations survive a store roundtrip without treating interruptions or absent events as completed measurements', () => {
  let value = job(); event(value, 'execution_start', {}, 1000); event(value, 'executing', { node: '3' }, 1300);
  value = JSON.parse(JSON.stringify(value)); event(value, 'execution_interrupted', {}, 1600);
  assert.equal(value.timings.complete, false); assert.equal(value.timings.phaseDurationsMs.sampling, 300);
  const unobserved = job(); event(unobserved, 'execution_success', {}, 2000); assert.equal(unobserved.timings, undefined);
  const unrelated = { ...job(), origin: 'comfy' }; event(unrelated, 'execution_start', {}, 1000); assert.equal(unrelated.timings, undefined);
});

test('partial native timestamps use the same observation clock even when the server clock is offset', () => {
  const value = job();
  event(value, 'execution_start', { timestamp: 301000 }, 1000);
  event(value, 'executing', { node: '3' }, 1100);
  event(value, 'execution_success', { timestamp: 302100 }, 2100);
  assert.equal(value.timings.phaseDurationsMs.sampling, 1000);
  assert.equal(value.timings.complete, true);
});
