import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { directorTakeFramePairObservationSchema, directorTakeSourceExecutionSchema, normalizeDirectorTakeSourceExecution,
  inspectDirectorBlindFrames, preflightDirectorTakeFramePairs, preflightDirectorTakeSourceExecution,
  directorTakeFrameObservationReservation } from '../backend/director-take-boundary-inspector.mjs';

const cues = text => [{ cueIndex: 0, cueId: 'complete-source', visualRequired: true, source: { index: 0, text }, segmentIndices: [] }];
const frame = (scene, subjects, relations, index = 0) => ({ label: 'C' + (index + 1), time: index,
  facts: [scene, subjects, relations].join(' '), observedFacts: { scene, subjects, relations } });
const facts = (first, last) => ({ frames: [first, last], pairs: [{ labels: ['C1', 'C2'], evidence: 'The actual picture changes continuously between these frames.' }] });
const row = (requirementKind = 'event') => ({ cueIndex: 0, requirementKind, support: 'directly-observed',
  expectedVisualResult: 'The source-required visible action progresses to its stated result.',
  observedVisualResult: 'The earlier and later frozen relations directly establish this visible progression.',
  frameIndices: [0, 1], pairIndices: [0], evidenceRefs: [{ frameIndex: 0, factIndex: 1 }],
  beforeEvidence: requirementKind === 'condition' ? [] : [{ frameIndex: 0, factIndex: 2 }],
  afterEvidence: requirementKind === 'condition' ? [] : [{ frameIndex: 1, factIndex: 2 }], verdict: 'passed', correction: '' });

test('human, animal, empty-landscape and editorial transition all bind exact observed progression without scene rules', () => {
  const cases = [
    ['A person places a cup on a table.', 'event', 'A room and table are visible.', 'A person stands beside the table.', 'The person holds the cup.', 'The cup rests on the table.'],
    ['A cat jumps onto a ledge.', 'event', 'A wall and ledge are visible.', 'A cat is visible.', 'The cat stands on the floor.', 'The cat stands on the ledge.'],
    ['Cloud cover spreads across an empty valley.', 'event', 'An empty valley is visible.', 'No living subject is visible.', 'Blue sky is visible over the valley.', 'Clouds cover the valley sky.'],
    ['The picture fades in from black.', 'transition', 'The picture is dark.', 'No living subject is visible.', 'The picture is completely black.', 'The lit landscape is visible.'],
  ];
  for (const [source, kind, scene, subjects, before, after] of cases) {
    const observations = facts(frame(scene, subjects, before), frame(scene, subjects, after, 1));
    const raw = { cueExecutions: [row(kind)] }, original = structuredClone(raw);
    const result = normalizeDirectorTakeSourceExecution(raw, cues(source), observations)[0];
    assert.equal(result.verdict, 'passed'); assert.equal(result.boundBefore[0].text, before); assert.equal(result.boundAfter[0].text, after);
    assert.deepEqual(raw, original); assert.equal(result.source.text, source);
  }
});

test('inferred or absent support cannot become passed in either grammar or application validation', () => {
  const source = cues('A change occurs.'), schema = directorTakeSourceExecutionSchema(source);
  for (const support of ['inferred', 'absent', 'contradicted']) {
    const value = { cueExecutions: [{ ...row(), support }] };
    assert.throws(() => validateLocalAiOutput(value, schema), { code: 'invalid-ai-output' });
    assert.throws(() => normalizeDirectorTakeSourceExecution(value, source, facts()), { code: 'director_take_boundary_invalid' });
  }
});

test('unchanged conditions may pass but identical observations cannot prove an event or transition', () => {
  const first = frame('A valley is visible.', 'No living subject is visible.', 'The river remains visible.'), observations = facts(first, { ...structuredClone(first), label: 'C2', time: 1 });
  assert.equal(normalizeDirectorTakeSourceExecution({ cueExecutions: [row('condition')] }, cues('A river remains visible.'), observations)[0].verdict, 'passed');
  for (const kind of ['event', 'transition']) assert.throws(() => normalizeDirectorTakeSourceExecution({ cueExecutions: [row(kind)] }, cues('The depicted state changes.'), observations), /Identical before and after/);
});

test('chronology and exact item binding reject reversed, unavailable, uncited and duplicate anchors', () => {
  const observations = facts(frame('A room is visible.', 'A person stands.', 'The person holds a cup.'), frame('A room is visible.', 'A person stands.', 'The cup rests on the table.', 1));
  const controls = [
    value => { value.beforeEvidence[0].frameIndex = 1; value.afterEvidence[0].frameIndex = 0; },
    value => { value.afterEvidence[0].factIndex = 3; },
    value => { value.frameIndices = [0]; },
    value => { value.evidenceRefs.push({ ...value.evidenceRefs[0] }); },
  ];
  for (const change of controls) { const value = row(); change(value); assert.throws(() => normalizeDirectorTakeSourceExecution({ cueExecutions: [value] }, cues('The cup is placed on the table.'), observations), { code: 'director_take_boundary_invalid' }); }
});

const nativeFrame = () => ({ subjectCount: 0, framing: 'no-subject', bodyRegions: Object.fromEntries(['head', 'shoulders', 'torso', 'hands', 'hips', 'legs', 'feet'].map(key => [key, 'no-subject'])),
  facts: { scene: 'A dim room is visible.', subjects: 'No living subject is visible.', relations: 'A closed door stands beside the window.' } });

test('an incomplete raw blind fact is reobserved from identical pixels before evidence is frozen; no punctuation is appended', async () => {
  const pixels = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#222222' } }).png().toBuffer();
  const calls = [], malformed = { first: nativeFrame(), last: nativeFrame(), framingChange: 'unchanged', evidence: 'The pictured room remains unchanged.' };
  malformed.first.facts.relations = 'A closed door stands beside the';
  const valid = structuredClone(malformed); valid.first.facts.relations = 'A closed door stands beside the window.';
  const result = await inspectDirectorBlindFrames({ model: { id: 'mock-analyst', context: 8192 }, frames: [{ label: 'C1', time: 0, buffer: pixels }, { label: 'C2', time: 1, buffer: pixels }],
    runtime: { async generate(request) { calls.push(request); return calls.length === 1 ? malformed : valid; } } });
  assert.equal(calls.length, 2); assert.equal(calls[0].schema, directorTakeFramePairObservationSchema);
  const retry = JSON.parse(calls[1].messages[1].content[0].text);
  assert.equal(retry.frozenObservationFacts, undefined, 'A schema-invalid incomplete observation never supplies a frozen fact.');
  assert.deepEqual(calls[0].messages[1].content.slice(1), calls[1].messages[1].content.slice(1));
  assert.equal(malformed.first.facts.relations, 'A closed door stands beside the');
  assert.deepEqual(result.frames[0].observedFacts, valid.first.facts);
  assert.equal(result.frames[0].facts, Object.values(valid.first.facts).join(' '));
  assert.equal(Object.hasOwn(retry, 'source'), false); assert.equal(Object.hasOwn(retry, 'expected'), false);
});

test('the complete typed blind and source evidence requests reserve at both 8K and 16K without invoking a model', () => {
  const passages = ['A person places a cup on the table.', 'A cat jumps onto a ledge.', 'Cloud cover spreads over the valley.'];
  const source = passages.join(' ');
  const authority = { shot: { action: source, timedDirection: { duration: 10, segments: [{ startSeconds: 0, endSeconds: 10, sourceCues: passages.map((text, index) => ({ index, text })) }] } },
    physicalRequirementAuthority: { requirementPolicy: { mode: 'source-grounded-new-set' }, currentAction: source, humanDirections: {} } };
  for (const context of [8192, 16384]) {
    preflightDirectorTakeFramePairs({ context });
    preflightDirectorTakeSourceExecution({ context }, authority, directorTakeFrameObservationReservation());
  }
});
