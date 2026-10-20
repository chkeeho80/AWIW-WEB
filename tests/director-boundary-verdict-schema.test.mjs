import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { directorTakeBoundaryJudgmentSchema, directorTakeSemanticJudgmentSchema,
  normalizeDirectorTakeBoundaryJudgment, normalizeDirectorTakeSemanticJudgment, inspectDirectorTakeBoundary } from '../backend/director-take-boundary-inspector.mjs';

const evidence = 'The isolated mocked endpoint evidence describes this current check; it does not approve a native film.';
const verdict = (value = 'passed') => ({ verdict: value, evidence, correction: value === 'passed' ? '' : 'Show the required current-shot result clearly in the final image.' });
const boundary = () => ({ camera: verdict(), requiredEndVisibility: { ...verdict(), requiredBodyRegions: [] }, endState: verdict() });
const semantic = final => ({ ...boundary(), sourceSemantics: { causal_action: verdict(), transition: verdict(), ...(final ? { ending: verdict() } : {}) } });
const outputError = cause => cause.code === 'invalid-ai-output' && cause.statusCode === 422;
const rows = value => [value.camera, value.requiredEndVisibility, value.endState, ...Object.values(value.sourceSemantics || {})];

test('boundary and semantic native grammars use shared one-hop definitions with complete disjoint correction records', () => {
  for (const schema of [directorTakeBoundaryJudgmentSchema, directorTakeSemanticJudgmentSchema(false), directorTakeSemanticJudgmentSchema(true)]) {
    const before = structuredClone(schema);
    for (const definition of Object.values(schema.$defs)) {
      assert.deepEqual(Object.keys(definition), ['oneOf']);
      assert.equal(definition.oneOf.length, 2);
      for (const branch of definition.oneOf) {
        assert.equal(branch.type, 'object'); assert.equal(branch.additionalProperties, false);
        assert.deepEqual(branch.required, Object.keys(branch.properties));
        assert.equal(JSON.stringify(branch).includes('$ref'), false, 'referenced definitions have no reference chains');
      }
      assert.deepEqual(definition.oneOf[0].properties.verdict.enum, ['passed']);
      assert.deepEqual(definition.oneOf[0].properties.correction.enum, ['']);
      assert.deepEqual(definition.oneOf[1].properties.verdict.enum, ['failed', 'uncertain']);
      assert.equal(definition.oneOf[1].properties.correction.minLength, 1);
    }
    const value = schema === directorTakeBoundaryJudgmentSchema ? boundary() : semantic(Boolean(schema.properties.sourceSemantics.properties.ending));
    assert.equal(validateLocalAiOutput(value, schema), value);
    assert.deepEqual(schema, before, 'grammar validation does not alter the full native schema');
  }
});

test('every boundary and source verdict rejects prose passed corrections and empty or whitespace negative corrections at native validation', () => {
  for (const final of [false, true]) {
    const schema = directorTakeSemanticJudgmentSchema(final);
    for (let index = 0; index < rows(semantic(final)).length; index++) {
      for (const [status, correction] of [['passed', 'No correction needed.'], ['passed', ' '], ['failed', ''], ['uncertain', ' '], ['uncertain', '\t']]) {
        const value = semantic(final), row = rows(value)[index]; row.verdict = status; row.correction = correction;
        assert.throws(() => validateLocalAiOutput(value, schema), outputError);
        assert.equal(row.verdict, status); assert.equal(row.correction, correction, 'invalid metadata is rejected, never rewritten');
      }
      for (const status of ['failed', 'uncertain']) {
        const value = semantic(final), row = rows(value)[index]; Object.assign(row, verdict(status));
        assert.equal(validateLocalAiOutput(value, schema), value);
      }
    }
  }
});

test('complete failed and uncertain source decisions retain their exact evidence and corrections without an approval rewrite', () => {
  const value = semantic(true);
  value.requiredEndVisibility = { ...verdict('uncertain'), requiredBodyRegions: ['hands'] };
  value.endState = verdict('failed'); value.sourceSemantics.causal_action = verdict('failed');
  value.sourceSemantics.transition = { ...verdict('uncertain'), evidence: 'The exact authored line 안녕 remains unchanged; the observed landmark change is unresolved.' };
  const before = structuredClone(value), normalized = normalizeDirectorTakeSemanticJudgment(value, undefined, { finalShot: true });
  assert.deepEqual(normalized, before); assert.deepEqual(value, before);
  const recordedConflict = boundary(); recordedConflict.requiredEndVisibility.correction = 'No correction needed as no required end visibility was specified.';
  const conflictBefore = structuredClone(recordedConflict);
  assert.throws(() => normalizeDirectorTakeBoundaryJudgment(recordedConflict), { code: 'director_take_boundary_invalid' });
  assert.deepEqual(recordedConflict, conflictBefore, 'the recorded contradiction is not silently normalized into approval');
});

test('existing same-pixel metadata repair preserves a negative boundary decision under the new constrained grammar', async () => {
  const regions = ['head', 'shoulders', 'torso', 'hands', 'hips', 'legs', 'feet'];
  const frame = { subjectCount: 0, framing: 'no-subject', bodyRegions: Object.fromEntries(regions.map(key => [key, 'no-subject'])), facts: 'The mocked frame is an empty landscape with no visible living subjects.' };
  const observations = { first: frame, last: frame, framingChange: 'unchanged', evidence: 'The two isolated mocked landscape frames have the same crop.' };
  const negative = { verdict: 'failed', evidence: 'The mocked final image omits the required visible result.', correction: 'Show the required source result in the last image.' };
  const calls = []; let judgments = 0;
  const runtime = { async generate(request) {
    calls.push(request);
    if (!request.schema.$defs) return structuredClone(observations);
    const value = { ...boundary(), endState: structuredClone(negative) };
    if (++judgments === 1) value.requiredEndVisibility.correction = 'No correction needed.';
    else {
      const data = unpackDirectorNarrativePlanFacts(JSON.parse(request.messages[1].content));
      assert.match(data.correction, /preserve.*endState=failed/i);
    }
    return value;
  } };
  const buffer = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#101820' } }).png().toBuffer();
  const shot = { id: 'current-shot', characterIds: [], locationId: 'lake', startState: 'A lake at night.', action: 'Show the required visible source result.', endState: 'The required result is visible.', camera: 'A static wide view.' };
  const project = { story: { characters: [], locations: [{ id: 'lake', name: 'Lake', description: 'A lake at night.' }] }, plan: { shots: [shot] } };
  const before = structuredClone(project);
  const result = await inspectDirectorTakeBoundary({ runtime, model: { id: 'selected-reviewer', context: 16384 }, project, shot,
    firstImage: { time: 0, buffer }, lastImage: { time: 9, buffer } });
  assert.equal(calls.length, 3); assert.equal(judgments, 2, 'one observation and at most two metadata judgments, never another video');
  assert.equal(result.passed, false); assert.deepEqual(result.verdicts.endState, negative);
  assert.equal(result.judgmentAttempts[0].raw.requiredEndVisibility.correction, 'No correction needed.');
  assert.equal(result.judgmentAttempts[0].raw.endState.verdict, 'failed');
  assert.deepEqual(calls[1].schema, calls[2].schema); assert.equal(calls[1].modelId, calls[2].modelId);
  const original = unpackDirectorNarrativePlanFacts(JSON.parse(calls[1].messages[1].content));
  const retry = unpackDirectorNarrativePlanFacts(JSON.parse(calls[2].messages[1].content)); delete retry.correction;
  assert.deepEqual(retry, original, 'same complete source, human authority and frozen pixel facts');
  assert.deepEqual(project, before); assert.match(result.repairPrompt, /required source result/);
});
