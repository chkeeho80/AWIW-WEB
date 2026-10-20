import test from 'node:test';
import assert from 'node:assert/strict';
import { directorTakeSourceModalityInput, directorTakeSourceModalitySchema, normalizeDirectorTakeSourceModality, directorTakeSourceModalityCurrent } from '../backend/director-take-source-modality.mjs';

const model = { id: 'selected-writer' };
const inputFor = texts => directorTakeSourceModalityInput(texts.map((text, cueIndex) => ({ cueIndex, source: { index: cueIndex, text } })), { idea: 'Preserve this human direction.' });
const visual = input => ({ sourceModalities: input.cues.map(cue => ({ cueIndex: cue.cueIndex, modality: 'visual' })) });
test('source-only scope binds full literal input and keeps visual, mixed, audio and narrative receipts as unapproved interpretation', () => {
  const input = inputFor(['The light descends below the ridge. ', 'A bell rings. ', 'She remembers her childhood. ', 'She walks. A bell rings.']);
  const raw = visual(input); raw.sourceModalities[1].modality = 'audio'; raw.sourceModalities[2].modality = 'narrative-context';
  raw.sourceModalities[3].modality = 'visual'; // Mixed content is conservatively visual.
  const receipt = normalizeDirectorTakeSourceModality(raw, input, model);
  assert.deepEqual(receipt.sourceModalities.map(row => row.visualRequired), [true, false, false, true]);
  receipt.sourceModalities.forEach((row, index) => assert.equal(row.spans.map(span => span.text).join(''), input.cues[index].source.text));
  assert.equal(receipt.passed, false); assert.equal(receipt.scope, 'source-only-before-media');
  assert.equal(directorTakeSourceModalityCurrent(receipt, input), true);
  assert.equal(directorTakeSourceModalityCurrent(receipt, { ...input, humanDirections: { idea: 'Edited human direction.' } }), false);
  const tampered = structuredClone(receipt); tampered.sourceModalities[0].visualRequired = false;
  assert.equal(directorTakeSourceModalityCurrent(tampered, input), false);
  assert.equal(JSON.stringify(input).includes('observations'), false); assert.ok(directorTakeSourceModalitySchema(input.cues).properties.sourceModalities);
});
test('source modality cannot omit or duplicate cue IDs, and Unicode offsets come entirely from the app', () => {
  const input = inputFor(['A traveler walks 🌅 toward the shore.', 'The waves sound.']); const before = structuredClone(input);
  for (const defect of ['omission', 'duplicate', 'offset-fields']) {
    const raw = visual(input);
    if (defect === 'omission') raw.sourceModalities.pop();
    if (defect === 'duplicate') raw.sourceModalities[1].cueIndex = 0;
    if (defect === 'offset-fields') raw.sourceModalities[0].startOffset = 99;
    assert.throws(() => normalizeDirectorTakeSourceModality(raw, input, model), { code: 'director_take_source_modality_invalid' });
  }
  const receipt = normalizeDirectorTakeSourceModality(visual(input), input, model);
  assert.equal(receipt.version, 2);
  for (const [index, row] of receipt.sourceModalities.entries()) assert.deepEqual(row.spans, [{ startOffset: 0, endOffset: input.cues[index].source.text.length, modality: 'visual', text: input.cues[index].source.text }]);
  assert.deepEqual(input, before);
});
