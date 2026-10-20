import { directorTypedPairFixture, directorTypedBlindFrameFixture, directorFrozenTypedFrameFixture, directorSourceExecutionFixture } from './helpers/director-typed-take-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { directorTakeFrameObservationReservation, directorTakeRequestTransport,
  directorTakeBoundaryAuthority, inspectDirectorTakeBoundary } from '../backend/director-take-boundary-inspector.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';

test('independent maximum frame and pair facts cannot borrow compression savings from unrelated observations', () => {
  const frames = directorTakeFrameObservationReservation(), before = structuredClone(frames);
  assert.equal(frames.frames.length, 6); assert.equal(frames.pairs.length, 3);
  assert.deepEqual(frames.frames.map(row => row.facts.length), Array(6).fill(332));
  assert.deepEqual(frames.pairs.map(row => row.evidence.length), Array(3).fill(220));
  assert.equal(new Set(frames.frames.map(row => row.facts)).size, 6);
  assert.equal(new Set(frames.pairs.map(row => row.evidence)).size, 3);
  const field = row => Object.fromEntries(['subjectCount', 'framing', 'bodyRegions', 'facts'].map(key => [key, row[key]]));
  const source = '  Complete source: 별이 있는 하늘과 고요한 바다.\nNo written change is omitted.  ';
  const request = { currentAuthority: { approvedOpeningEvidence: { version: 2, sourceId: 'reserved-owned-image', sourceHash: 'reserved-hash' },
    source, humanDirections: { script: source } }, frameObservations: frames,
    observations: { first: field(frames.frames[0]), last: field(frames.frames[5]) } };
  const transport = directorTakeRequestTransport(request), encoded = JSON.stringify(transport);
  assert.deepEqual(unpackDirectorNarrativePlanFacts(transport), request);
  const exactTypedFacts = frames.frames.flatMap(row => Object.values(row.observedFacts));
  assert.equal(new Set(exactTypedFacts).size, 18, 'each maximum scene, subject and relation fact is independent');
  const unpacked = unpackDirectorNarrativePlanFacts(transport);
  for (const [index, row] of frames.frames.entries()) {
    assert.equal(unpacked.frameObservations.frames[index].facts, row.facts);
    assert.deepEqual(unpacked.frameObservations.frames[index].observedFacts, row.observedFacts);
    assert.equal(row.facts, Object.values(row.observedFacts).join(' '));
  }
  for (const row of frames.pairs) assert.equal(encoded.split(row.evidence).length - 1, 1);
  assert.deepEqual(frames, before);
});

test('consolidated source chronology keeps every authority and required check while preserving a negative judgment', async () => {
  // Synthetic pixels and explicit negative provider replies exercise the
  // contract; they are not a native quality approval or inferred scene proof.
  const source = 'An empty hall remains under steady blue light beside a closed door. The exact source requires that condition throughout.';
  const human = '  원문과 닫힌 문을 그대로 보존해 주세요.\nNever replace authored source with an inferred ledger.  ';
  const shot = { id: 'current', characterIds: [], locationId: 'hall', action: source, startState: source, endState: source,
    camera: 'A continuous pan across the same hall.' };
  const project = { story: { characters: [], locations: [{ id: 'hall', name: 'Hall', description: source }] }, plan: { shots: [shot] } };
  const authority = directorTakeBoundaryAuthority(project, shot);
  authority.finalShot = true;
  authority.physicalRequirementAuthority = { ...authority.physicalRequirementAuthority,
    requirementPolicy: { version: 1, mode: 'source-grounded-new-set', reason: 'Explicit transport fixture, not an approval receipt.' },
    sourcePassage: { sourceText: source }, currentAction: source, humanDirections: { script: human } };
  const regions = ['head', 'shoulders', 'torso', 'hands', 'hips', 'legs', 'feet'];
  const buffer = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#112233' } }).png().toBuffer();
  const hash = createHash('sha256').update(buffer).digest('hex');
  const frameObservations = { frames: Array.from({ length: 6 }, (_, index) => ({ label: 'C' + (index + 1), time: index,
    subjectCount: 0, framing: 'no-subject', bodyRegions: Object.fromEntries(regions.map(key => [key, 'no-subject'])),
    facts: 'Mock frame ' + (index + 1) + ' has a blue empty surface; the required closed door cannot be established.' })).map(directorFrozenTypedFrameFixture),
  pairs: Array.from({ length: 3 }, (_, index) => ({ labels: ['C' + (index * 2 + 1), 'C' + (index * 2 + 2)], framingChange: 'unchanged',
    evidence: 'Mock pair ' + (index + 1) + ' cannot establish the required source door.' })),
  sourceHashes: Array.from({ length: 6 }, (_, index) => ({ label: 'C' + (index + 1), sha256: hash })) };
  const negative = { verdict: 'uncertain', evidence: 'The required closed door is unproved in the frozen empty mock samples.',
    correction: 'Visibly preserve the complete written closed-door condition throughout the current shot.' };
  const reply = { camera: { verdict: 'passed', evidence: 'Explicit mocked camera metadata only.', correction: '' },
    requiredEndVisibility: { ...negative, requiredBodyRegions: [] }, endState: { ...negative },
    sourceSemantics: { causal_action: { ...negative }, transition: { ...negative }, ending: { ...negative } } };
  const before = structuredClone({ project, authority, frameObservations }), calls = [];
  const result = await inspectDirectorTakeBoundary({ runtime: { async generate(args) { calls.push(args);
      if (args.schema.properties.cueExecutions) return { cueExecutions: args.schema.properties.cueExecutions.items.oneOf[0].properties.cueIndex.enum.map(cueIndex => directorSourceExecutionFixture({ cueIndex, verdict: 'uncertain', correction: negative.correction, expectedVisualResult: 'The complete source requires a closed door under steady blue light.', observedVisualResult: negative.evidence, frameIndices: [0, 5], pairIndices: [0, 1, 2] })) };
      return structuredClone(reply); } },
    model: { id: 'selected-analyst', context: 16384 }, comparisonModel: { id: 'selected-reviewer', context: 16384 }, project, shot,
    firstImage: { time: 0, buffer }, lastImage: { time: 5, buffer }, frameObservations, semanticAuthority: authority });
  assert.equal(calls.length, 2, 'the existing aggregate judgment and independent source proof both reuse all six observations');
  const system = calls[0].messages[0].content, data = unpackDirectorNarrativePlanFacts(JSON.parse(calls[0].messages[1].content));
  for (const phrase of ['physicalRequirementAuthority.sourcePassage/currentAction', 'Role: selected screenplay reviewer.',
    'No physical quality category is advisory.', 'Source-defined scene conditions remain required with zero figures and no action.',
    'front/side/back views alone establish a view change', 'timedCamera.ending.endPicture=black',
    'packing="director-exact-strings-v1"']) assert.equal(system.split(phrase).length - 1, 1, phrase + ' is retained once');
  for (const phrase of ['identity/cast decisions as hard gates', 'custody, movement and object results', 'humanDirections',
    'actual preceding END', 'ending only for finalShot', 'source-faithful', 'Still', 'local-pair', 'failed/uncertain requiredEndVisibility'])
    assert.ok(system.toLowerCase().includes(phrase.toLowerCase()), phrase + ' remains a duty');
  assert.equal(data.currentAuthority.physicalRequirementAuthority.sourcePassage.sourceText, source);
  assert.equal(data.currentAuthority.physicalRequirementAuthority.humanDirections.script, human);
  assert.deepEqual(data.frameObservations, { frames: frameObservations.frames, pairs: frameObservations.pairs });
  assert.equal(calls[0].maxTokens, 1700); assert.equal(result.passed, false);
  assert.deepEqual(result.rawJudgment, reply); assert.deepEqual(result.verdicts.causal_action, negative);
  assert.deepEqual({ project, authority, frameObservations }, before);
});
