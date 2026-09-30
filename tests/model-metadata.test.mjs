import test from 'node:test';
import assert from 'node:assert/strict';
import { readModelMetadata } from '../src/model-metadata.js';

const facts = result => Object.fromEntries(result.sections.flatMap(section => section.rows.map(row => [row.labelKey, row.value])));

test('metadata summary keeps recorded, planned and trainer epochs distinct; image counts are not multiplied', () => {
  const result = readModelMetadata({ metadata: {
    'modelspec.architecture': 'stable-diffusion-xl-v1-base/lora',
    'modelspec.precision': 'fp16', 'modelspec.resolution': '1024x1024',
    ss_mixed_precision: 'bf16', ss_epoch: '1', ss_num_epochs: '10', ss_steps: '1500', ss_max_train_steps: '2000',
    training_info: '{"step":1500,"epoch":4}',
    ss_num_train_images: '200', ss_dataset_dirs: '{"Style":{"n_repeats":10,"img_count":20}}',
    ss_network_module: 'networks.lora', ss_network_dim: '8', ss_network_alpha: '4.0',
    ss_optimizer: 'bitsandbytes.optim.adamw.AdamW8bit(weight_decay=0.0001)',
    software: '{"name":"ai-toolkit","version":"0.10.27","repo":"https://example.invalid"}',
  } });
  const rows = facts(result);
  assert.equal(rows.architecture, 'Stable Diffusion XL');
  assert.equal(rows.resolution, '1024 × 1024');
  assert.equal(rows.weightsPrecision, 'FP16');
  assert.equal(rows.trainingPrecision, 'BF16');
  assert.equal(rows.epoch, '1');
  assert.equal(rows.plannedEpochs, '10');
  assert.equal(rows.trainerEpoch, '4');
  assert.equal(rows.trainingSteps, '1,500');
  assert.equal(rows.plannedSteps, '2,000');
  assert.equal(rows.trainerSteps, undefined);
  assert.equal(rows.trainingSamples, '200');
  assert.deepEqual(result.datasets, [{ name: 'Style', images: 20, repeats: 10 }]);
  assert.equal(rows.optimizer, 'AdamW8bit');
  assert.equal(rows.software, 'ai-toolkit · 0.10.27');
  assert.equal(rows.networkModule, 'LoRA');
});

test('missing, malformed and truncated embedded fields produce no raw JSON or placeholders', () => {
  for (const item of [null, {}, { metadata: null }, { metadata: [] }]) {
    assert.deepEqual(readModelMetadata(item), { sections: [], tags: [], datasets: [], buckets: [], notes: [] });
  }
  const result = readModelMetadata({ metadata: {
    software: '{"name":"broken', training_info: '{', ss_network_args: '[]',
    ss_tag_frequency: '{"data":{"foo":10}', ss_dataset_dirs: 'null', ss_bucket_info: '{"buckets":',
    'modelspec.architecture': 'None', 'modelspec.precision': null, ss_network_alpha: 'NaN',
    ss_optimizer: '{}', notes: '{"truncated":',
  } });
  assert.deepEqual(result, { sections: [], tags: [], datasets: [], buckets: [], notes: [] });
});

test('zero and false values remain visible; numerical formatting preserves small rates', () => {
  const metadata = { ss_epoch: 0, ss_network_dropout: '0', ss_num_reg_images: '0', ss_gradient_checkpointing: 'False', ss_learning_rate: '1e-10' };
  const rows = facts(readModelMetadata({ metadata }));
  assert.equal(rows.epoch, '0');
  assert.equal(rows.networkDropout, '0');
  assert.equal(rows.regularizationSamples, '0');
  assert.equal(rows.gradientCheckpointing, 'No');
  assert.equal(rows.learningRate, '1e-10');
  assert.equal(facts(readModelMetadata({ metadata }, 'ko')).gradientCheckpointing, '아니요');
});

test('training tags aggregate across datasets while rejecting invalid counts and bounding results', () => {
  const tags = Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`tag${index}`, index + 1]));
  const result = readModelMetadata({ metadata: {
    ss_tag_frequency: JSON.stringify({ one: { portrait: 10, '': 8, invalid: -1, bool: true, decimal: 1.5 }, two: { portrait: 4, ...tags } }),
    ss_bucket_info: JSON.stringify({ buckets: { a: { resolution: [1024, 768], count: 20 }, b: { resolution: [0, 256], count: 3 }, c: { resolution: [512, 512], count: 0 } } }),
  } });
  assert.equal(result.tags.length, 40);
  assert.deepEqual(result.tags[0], { name: 'tag59', count: 60 });
  assert.equal(result.tags.some(tag => ['', 'invalid', 'bool', 'decimal'].includes(tag.name)), false);
  const summed = readModelMetadata({ metadata: { ss_tag_frequency: '{"one":{"portrait":10},"two":{"portrait":4}}' } });
  assert.deepEqual(summed.tags, [{ name: 'portrait', count: 14 }]);
  assert.deepEqual(result.buckets, [{ resolution: '1024 × 768', count: 20 }, { resolution: '512 × 512', count: 0 }]);
});

test('collections, strings and parsed JSON are bounded; dates and notes are readable', () => {
  const data = Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`dataset${index}`, { img_count: 2, n_repeats: 3 }]));
  const result = readModelMetadata({ metadata: {
    ss_dataset_dirs: JSON.stringify(data), ss_tag_frequency: ' '.repeat(140000),
    ss_bucket_info: JSON.stringify({ buckets: Object.fromEntries(Object.keys(data).map(key => [key, { resolution: [512, 512], count: 6 }])) }),
    'modelspec.date': '03/20/2025 07:10:06', ss_training_started_at: '1742423275.033916',
    notes: 'Recorded note', ss_training_comment: 'Recorded note',
  } });
  assert.equal(result.datasets.length, 32);
  assert.equal(result.buckets.length, 32);
  assert.deepEqual(result.tags, []);
  assert.deepEqual(result.notes, ['Recorded note']);
  const rows = facts(result);
  assert.equal(rows.modelDate, '03/20/2025 07:10:06');
  assert.match(rows.trainingStarted, /2025/);
  assert.doesNotMatch(rows.trainingStarted, /1742423275/);
});
