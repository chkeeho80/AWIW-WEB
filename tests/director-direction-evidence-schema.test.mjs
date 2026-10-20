import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { directorStoryDirectionSchema, normalizeDirectorStoryDirection } from '../backend/director-story.mjs';

const scope = { criteria: ['reference_grounding'] };
const verdict = (changes = {}) => ({ checks: [{ criterion: 'reference_grounding', passed: true,
  evidence: 'target.entity.appearance preserves the observed navy suit from reference-photo.', correction: '', ...changes }] });
const validate = value => validateLocalAiOutput(value, directorStoryDirectionSchema(scope));

test('direction evidence schema constrains the native JSON response to meaningful English characters', () => {
  const evidence = directorStoryDirectionSchema(scope).properties.checks.items.properties.evidence;
  const pattern = new RegExp(evidence.pattern, 'u');
  assert.ok(pattern.test('The observed navy suit is retained.'));
  assert.ok(pattern.test('A single actor matches the observed suit.'));
  assert.ok(pattern.test('I can identify the navy suit in the reference.'));
  assert.ok(!pattern.test('N/A'));
  assert.equal(evidence.maxLength, 240);
});

test('native evidence grammar cannot consume JSON delimiters or exceed its length limit', () => {
  const evidence = directorStoryDirectionSchema(scope).properties.checks.items.properties.evidence;
  const pattern = new RegExp(evidence.pattern, 'u');
  for (const text of ['The source "navy suit" is retained.', 'The path C:\\photo is retained.',
    'The source\ncontains a person.', 'The source\u0000 contains a person.', 'The source"},"correction":"hidden']) {
    assert.ok(!pattern.test(text), JSON.stringify(text));
    assert.throws(() => validate(verdict({ evidence: text })), error => error.code === 'invalid-ai-output');
  }
  const quoted = "The source's navy suit is retained.";
  assert.ok(pattern.test(quoted));
  assert.deepEqual(validate(verdict({ evidence: quoted })), verdict({ evidence: quoted }));
  assert.ok(pattern.test('The' + 'x'.repeat(237)));
  assert.ok(!pattern.test('The' + 'x'.repeat(238)));
});

test('the saved native N/A and whitespace evidence failures are rejected before normalization', () => {
  for (const evidence of ['N/A', ' ', '\t', '', '...']) {
    const value = verdict({ evidence });
    assert.throws(() => validate(value), error => error.code === 'invalid-ai-output', JSON.stringify(evidence));
    assert.throws(() => normalizeDirectorStoryDirection(value, scope), error => error.retryableOutput,
      'The semantic guard must also reject a bypassed schema result: ' + JSON.stringify(evidence));
  }
});

test('field-specific English evidence and empty passed correction remain valid', () => {
  const value = verdict();
  assert.deepEqual(validate(value), value);
  const result = normalizeDirectorStoryDirection(value, scope);
  assert.equal(result.passed, true);
  assert.deepEqual(result.issues, []);
  assert.equal(result.checks[0].evidence, value.checks[0].evidence);
});

test('application validation retains the evidence limit even when native grammar prioritizes pattern', () => {
  const value = verdict({ evidence: 'target.entity.appearance ' + 'x'.repeat(240) });
  assert.throws(() => validate(value), error => error.code === 'invalid-ai-output');
  assert.throws(() => normalizeDirectorStoryDirection(value, scope), error => error.retryableOutput);
});

test('valid negative evidence stays a failed direction check with its actionable correction', () => {
  const value = verdict({ passed: false,
    evidence: 'target.entity.referenceIds links dog-photo, but source dog-photo depicts a white cat.',
    correction: 'Assign a source that actually depicts this dog, or leave its referenceIds empty.' });
  assert.deepEqual(validate(value), value);
  const result = normalizeDirectorStoryDirection(value, scope);
  assert.equal(result.passed, false);
  assert.equal(result.checks[0].passed, false);
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0].criterion, 'reference_grounding');
  assert.equal(result.issues[0].correction, value.checks[0].correction);
});

test('failed checks still need corrections and passed checks cannot hide required repairs', () => {
  for (const correction of ['', ' ', 'N/A']) {
    assert.throws(() => normalizeDirectorStoryDirection(verdict({ passed: false, correction }), scope),
      error => error.retryableOutput, 'A failed verdict cannot be accepted with correction ' + JSON.stringify(correction));
  }
  const disguised = verdict({ correction: 'Remove the unrelated dog-photo reference.' });
  assert.deepEqual(validate(disguised), disguised, 'Correction semantics stay in the existing normalizer.');
  assert.throws(() => normalizeDirectorStoryDirection(disguised, scope), error => error.retryableOutput);
  assert.throws(() => validate(verdict({ passed: 'true' })), error => error.code === 'invalid-ai-output');
});

test('English syntax constraints do not replace semantic checks for language or fabricated evidence', () => {
  const mixed = verdict({ evidence: 'target.entity.appearance가 관찰과 다릅니다.' });
  assert.deepEqual(validate(mixed), mixed, 'The grammar pattern only requires English letters.');
  assert.throws(() => normalizeDirectorStoryDirection(mixed, scope), error => error.retryableOutput);
  const unsupported = verdict({ evidence: 'Everything is correct.' });
  assert.deepEqual(validate(unsupported), unsupported,
    'Well-formed JSON is not evidence that the cited source facts or the rendered film are correct.');
});
