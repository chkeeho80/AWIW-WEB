import test from 'node:test';
import assert from 'node:assert/strict';
import { open } from 'node:fs/promises';
import { readImageMetadata } from '../backend/gallery-metadata.mjs';

// This checked-in 32x32 neutral WebP was generated on 2026-10-04 by the actual
// resources/awiw-comfy-nodes/features/GenerationArchive/__init__.py (pack 0.1.7,
// SHA256 fe60c86363745c171671c228b6108bf5cd2618fc2869d0b3c44c59106557f4a3).
// The existing canonical_features loader in test-generation-archive-provenance-
// behavior.py loaded _extract_generation_record, _build_parameters and
// _build_exif_metadata; Pillow 12.1.1 saved the returned EXIF bytes into WebP.
// Node tests read those bytes directly, with no Python/Pillow or GPU dependency.
const fixture = new URL('./fixtures/native-generation-archive.webp', import.meta.url);
const positive = '고요한 숲의 작은 호수 🌲\n부드러운 아침빛, 수채화';
const negative = '흐림, 잡음';

test('native Archive WebP retains Unicode prompt and matching sampling facts through the full AWIW image lineage', async () => {
  const handle = await open(fixture, 'r');
  let metadata;
  try { metadata = await readImageMetadata(handle, (await handle.stat()).size); }
  finally { await handle.close(); }

  assert.equal(metadata.status, 'available');
  assert.equal(metadata.format, 'WebP');
  assert.deepEqual([metadata.width, metadata.height], [32, 32]);
  assert.equal(metadata.positive, positive);
  assert.equal(metadata.negative, negative);
  const facts = new Map(metadata.parameters.map(({ label, value }) => [label, value]));
  assert.equal(String(facts.get('Seed')), '42');
  assert.equal(String(facts.get('Steps')), '8');

  // Native UserComment is nested in ExifIFD and stored as UNICODE/UTF-16BE,
  // unlike the synthetic ASCII/IFD0 UserComment used by older reader tests.
  assert.ok(metadata.raw.UserComment.startsWith(positive + '\nNegative prompt: ' + negative));
  assert.match(metadata.raw.UserComment, /Steps: 8, Sampler: euler/);
  const archive = JSON.parse(metadata.raw.anythingwhatiwant_generation_archive);
  assert.equal(archive.schema_version, 1);
  assert.equal(archive.status, 'complete');
  assert.equal(archive.fields.positive_prompt.value, positive);
  assert.equal(archive.fields.seed.value, 42);
  assert.equal(archive.fields.steps.value, 8);

  const graph = metadata.promptGraph;
  assert.equal(graph['2'].class_type, 'Anythingwhatiwant_PromptEncoder');
  assert.equal(graph['2'].inputs.positive_prompt, positive);
  assert.deepEqual(graph['4'].inputs.positive, ['2', 0]);
  assert.deepEqual(graph['5'].inputs.samples, ['4', 0]);
  assert.deepEqual(graph['6'].inputs.images, ['5', 0]);
  assert.deepEqual(graph['7'].inputs.image, ['6', 0]);
  assert.deepEqual(graph['8'].inputs.images, ['7', 0]);
  assert.ok(metadata.workflow.nodes.some(node => node.type === 'Anythingwhatiwant_GenerationArchive'));
});
