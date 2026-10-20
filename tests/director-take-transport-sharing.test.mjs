import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { packDirectorNarrativePlanFacts, unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { directorTakeRequestTransport, directorTakeUsesScopedReviewedPlan,
  directorTakeSourceSemanticRequest, directorTakeOpeningEvidenceLanguageProjection,
  preflightDirectorTakeBoundary, inspectDirectorTakeBoundary } from '../backend/director-take-boundary-inspector.mjs';
import { directorFrozenTypedFrameFixture } from './helpers/director-typed-take-fixture.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
const passed = evidence => ({ verdict: 'passed', evidence, correction: '' });
const common = 'The visible light crosses the fixed frame while the water settles. ';
const exact = `  ${common}밤의 빛과 水面 🌌 stay exact.\n${common}\tFinal whitespace remains.  `;
function reviewedPacket({ opening = false } = {}) {
  const timeline = { duration: 10, firstPicture: { version: 1, text: 'A quiet blue-lit space with a still water surface.' },
    segments: [0, 1].map(index => ({ startSeconds: index * 5, endSeconds: (index + 1) * 5,
      start: { actors: [], props: [{ id: 'surface', exists: true, location: 'center', ownerId: null, visibility: 'visible' }] },
      actors: [], sourceCues: [{ id: `cue-${index}`, text: exact }], dialogue: [],
      camera: { movement: 'static', direction: `${common}Observe change ${index}.` },
      end: { actors: [], props: [{ id: 'surface', exists: true, location: 'center', ownerId: null, visibility: 'visible' }] } })) };
  const current = { id: 'current', beatId: 'closing', duration: 10, connection: 'continue', characterIds: [], locationId: 'place',
    action: `Current event. ${exact}`, startState: 'Water is still.', endState: 'The required light change is complete.',
    camera: { movement: 'static' }, dialogue: [], sound: { ambience: 'Quiet water', effects: '', music: '' },
    continuity: { start: timeline.segments[0].start, end: timeline.segments.at(-1).end }, timeline };
  const coverage = { version: 1, scope: 'whole-story-plan-coverage', inputFingerprint: hash('complete coverage'), passed: true,
    canonicalEnding: { version: 1, source: 'reviewed-story-plan', finalShotId: 'current', sourceEndingPrompt: exact,
      requiredMeaning: 'The original visible closing light change remains required.',
      planEvidence: Array.from({ length: 12 }, (_, index) => ({ ref: `P${index}`, path: `/plan/shots/${index % 3}/timedEventRealization/0/cameraDirection`,
        shotId: index % 3 === 2 ? 'current' : `earlier-${index % 3}`, value: `Distinct witness ${index}: ${common}Exact trailing detail ${index}.` })) } };
  const physical = { requirementPolicy: { version: 1, mode: 'reviewed-production-plan' }, currentAction: current.action,
    sourcePassage: { sourceText: exact, startOffset: 0, endOffset: exact.length },
    humanDirections: { idea: `Keep the original visible event. ${exact}`, style: 'Quiet blue and gold', comments: [{ text: '保留 exact instructions.\n' }] },
    reviewedPlan: { version: 1, source: 'expanded-shot-plan', provenanceDigest: hash('expanded source'), reviewFingerprint: hash('reviewed full Plan'),
      sourceRange: { sourceText: exact, startOffset: 0, endOffset: exact.length }, event: { id: 'closing', description: current.action },
      shot: structuredClone(current), sourceCoverage: coverage } };
  const plan = physical.reviewedPlan;
  const { reviewedPlan, ...requirements } = physical;
  plan.scopeCertificate = { version: 1, scope: 'current-reviewed-shot', shotId: 'current', reviewFingerprint: plan.reviewFingerprint,
    sourceCoverageFingerprint: coverage.inputFingerprint, inputFingerprint: hash(JSON.stringify({ plan: structuredClone(plan), requirements })) };
  const expected = { shot: { ...current, timedDirection: structuredClone(timeline) }, cast: [], requiredCastCount: 0,
    location: { id: 'place', name: 'Water chamber', description: 'An enclosed water surface with fixed stone walls.' },
    physicalRequirementAuthority: physical, cameraReviewPolicy: { version: 1, camera: 'required' },
    boundaryRequirements: { castTiming: { startIds: [], endIds: [] } }, finalShot: true, endingScope: 'final-film-ending', endingPrompt: exact };
  if (opening) expected.approvedOpeningEvidence = { version: 3, sourceId: 'owned-opening', sourceHash: hash('opening pixels'),
    observation: { facts: `Independent still observation. ${common}No visible figures.` }, actorStates: [], propStates: [], sceneStates: [],
    intentReview: { version: 1, status: 'complete', passed: true, receiptDigest: hash('independent opening proof'), model: { id: 'reviewer' },
      attempts: [{ raw: 'Retained archive, not additional pixel facts.' }] } };
  return { expected, originalHumanArchive: { script: exact },
    blindFrameObservations: { frames: [{ label: 'C1', facts: `Observed before. ${common}` }, { label: 'C6', facts: `Observed after. ${common}` }] },
    correction: 'Retain the failed observation exactly when requesting a format correction.' };
}

function repeatedStatePacket() {
  const data = reviewedPacket({ opening: true });
  const state = { actors: [], props: Array.from({ length: 6 }, (_, index) => ({ id: `prop-${index}`, exists: true,
    location: `distinct position ${index}`, ownerId: null, visibility: 'visible',
    unknownHumanInstruction: ` preserve exactly ${index}\n🌙 水面\t ` })) };
  data.expected.unknownCurrentState = state;
  data.originalHumanArchive.detailedState = structuredClone(state);
  data.chronologicalSamples = Array.from({ length: 4 }, (_, index) => ({ at: index * 3, state: structuredClone(state) }));
  data.negativeJudgment = { verdict: 'failed', evidence: 'Unknown required material is not visible in the sample.',
    correction: 'Show the original required material.' };
  return data;
}

test('sharing whole repeated states before their rows preserves all literal fields and the legacy default wire bytes', () => {
  const data = repeatedStatePacket(), before = structuredClone(data);
  const options = { shareExactSegments: true, minimumStringLength: 24, shareRecordRows: true };
  const legacy = packDirectorNarrativePlanFacts(data, options);
  assert.equal(hash(JSON.stringify(legacy)), '74183ce02ba209f291544abbe2c8e7fac3ec26644a51a7852c4055d7ec240ea1',
    'The captured row-first envelope remains byte-identical when the optional candidate is absent.');
  const sharedFirst = packDirectorNarrativePlanFacts(data, { ...options, recordRowsAfterSharing: true });
  assert.deepEqual(unpackDirectorNarrativePlanFacts(sharedFirst), before);
  assert.deepEqual(unpackDirectorNarrativePlanFacts(legacy), before);
  assert.deepEqual(data, before);
  assert.ok(JSON.stringify(sharedFirst).length + 2000 < JSON.stringify(legacy).length,
    'Nested row conversion must not lose the large exact repeated state aliases.');
});

test('only overflowing certified take requests choose shorter exact sharing while small and unrelated requests keep their bytes', () => {
  const data = repeatedStatePacket(), before = structuredClone(data);
  assert.equal(directorTakeUsesScopedReviewedPlan(data.expected), true);
  const normal = directorTakeRequestTransport(data), scoped = unpackDirectorNarrativePlanFacts(normal);
  const rows = packDirectorNarrativePlanFacts(scoped, { shareExactSegments: true, minimumStringLength: 24, shareRecordRows: true });
  const sharedFirst = packDirectorNarrativePlanFacts(scoped, { shareExactSegments: true, minimumStringLength: 24,
    shareRecordRows: true, recordRowsAfterSharing: true });
  assert.ok(JSON.stringify(sharedFirst).length < JSON.stringify(rows).length);
  assert.ok(JSON.stringify(sharedFirst).length < JSON.stringify(normal).length);
  const selected = directorTakeRequestTransport(data, { inputTokenBudget: 1 });
  assert.deepEqual(unpackDirectorNarrativePlanFacts(selected), scoped);
  assert.equal(JSON.stringify(selected), JSON.stringify(sharedFirst));
  assert.deepEqual(unpackDirectorNarrativePlanFacts(selected).negativeJudgment, before.negativeJudgment);
  assert.equal(JSON.stringify(directorTakeRequestTransport(data, { inputTokenBudget: 100000 })), JSON.stringify(normal));
  const strict = { expected: { physicalRequirementAuthority: { requirementPolicy: { mode: 'planned-contract-required' } } },
    human: before.originalHumanArchive };
  assert.strictEqual(directorTakeRequestTransport(strict, { inputTokenBudget: 1 }), strict);
  assert.deepEqual(data, before, 'Selection must leave the complete original source and receipt untouched.');
});

test('optional sharing order never reinterprets literal source objects that resemble transport controls', () => {
  const data = { human: [{ factRef: 'authored literal' }, { textParts: ['literal ', 'words'] },
    { factRows: { columns: ['human'], rows: [['literal table']] } }], repeatedSource: [exact, exact] };
  const packed = packDirectorNarrativePlanFacts(data, { shareExactSegments: true, shareRecordRows: true, recordRowsAfterSharing: true });
  assert.deepEqual(packed, data);
  assert.deepEqual(unpackDirectorNarrativePlanFacts(packed), data);
});

test('ending and timed request segment sharing restores all original source, witness, human and pixel facts exactly', () => {
  const data = reviewedPacket(), before = structuredClone(data);
  assert.equal(directorTakeUsesScopedReviewedPlan(data.expected), true);
  const packet = directorTakeRequestTransport(data), restored = unpackDirectorNarrativePlanFacts(packet);
  assert.equal(packet.packing, 'director-exact-strings-v1');
  assert.deepEqual(restored, before);
  assert.deepEqual(data, before, 'transport does not mutate original authorities or observations');
  assert.deepEqual(restored.expected.physicalRequirementAuthority.reviewedPlan.sourceCoverage.canonicalEnding,
    before.expected.physicalRequirementAuthority.reviewedPlan.sourceCoverage.canonicalEnding);
  assert.equal(restored.originalHumanArchive.script, exact, 'Unicode, tabs, leading/trailing whitespace survive');
  assert.ok(JSON.stringify(packet).length < JSON.stringify(packDirectorNarrativePlanFacts(before)).length,
    'shared clauses inside distinct witness strings save more than whole-string-only packing');
});

test('initial and prepared-opening transport keep the same complete current target with only the existing opening archive projection', () => {
  const initial = reviewedPacket(), prepared = reviewedPacket({ opening: true });
  const before = structuredClone(prepared), initialRestored = unpackDirectorNarrativePlanFacts(directorTakeRequestTransport(initial));
  const restored = unpackDirectorNarrativePlanFacts(directorTakeRequestTransport(prepared));
  const expected = structuredClone(before);
  expected.expected.approvedOpeningEvidence = directorTakeOpeningEvidenceLanguageProjection(before.expected.approvedOpeningEvidence);
  assert.deepEqual(restored, expected);
  const { approvedOpeningEvidence, ...target } = restored.expected;
  assert.deepEqual(target, initialRestored.expected, 'adding actual opening observations does not replace production authority');
  assert.equal(approvedOpeningEvidence.sourceHash, before.expected.approvedOpeningEvidence.sourceHash);
  assert.deepEqual(prepared, before, 'the recursive receipt archive remains on the original proof');
  const strict = { expected: { shot: { action: exact }, physicalRequirementAuthority: { requirementPolicy: { mode: 'planned-contract-required' } } } };
  assert.strictEqual(directorTakeRequestTransport(strict), strict, 'unrelated strict requests keep their existing transport');
});

test('boundary preflight and runtime transport preserve the complete final target, opening facts and negative verdicts', async () => {
  const buffer = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#304060' } }).png().toBuffer();
  const frames = Array.from({ length: 6 }, (_, index) => directorFrozenTypedFrameFixture({ label: `C${index + 1}`, time: index * 2,
    subjectCount: 0, framing: 'no-subject', bodyRegions: Object.fromEntries(['head', 'shoulders', 'torso', 'hands', 'hips', 'legs', 'feet'].map(k => [k, 'no-subject'])),
    facts: `The water surface is visible in current sample ${index + 1}.` }));
  const facts = { frames, pairs: [0, 1, 2].map(index => ({ labels: [`C${index * 2 + 1}`, `C${index * 2 + 2}`], framingChange: 'unchanged', evidence: `The fixed view remains visible in pair ${index}.` })),
    sourceHashes: frames.map(row => ({ label: row.label, sha256: hash(buffer) })), scope: 'blind-current-samples' };
  const negative = { verdict: 'failed', evidence: 'The frozen mock frames do not establish the required visible closing change.', correction: 'Show the complete originally required light change.' };
  for (const opening of [false, true]) {
    const packet = reviewedPacket({ opening }), authority = packet.expected, before = structuredClone(authority), calls = [];
    const model = { id: 'reviewer', context: 16384 }, project = { plan: { shots: [{ id: 'current' }] } }, shot = { id: 'current' };
    const visualInspection = { model: { id: 'analyst' }, verdicts: { identity: passed('No change in the canonical visible scene.'), cast: passed('No living figure is visible.') } };
    assert.doesNotThrow(() => preflightDirectorTakeBoundary(model, project, shot, { semanticAuthority: authority, visualInspection, frameObservations: facts }));
    assert.equal(calls.length, 0, 'preflight never calls the model');
    const result = await inspectDirectorTakeBoundary({ runtime: { async generate(args) {
      calls.push(args);
      const decoded = unpackDirectorNarrativePlanFacts(JSON.parse(args.messages[1].content));
      const originalRequest = directorTakeSourceSemanticRequest({ currentAuthority: authority, visualInspection, frameObservations: { frames: facts.frames, pairs: facts.pairs } });
      const expectedRequest = unpackDirectorNarrativePlanFacts(directorTakeRequestTransport(originalRequest));
      assert.deepEqual(decoded.currentAuthority, expectedRequest.currentAuthority);
      if (args.schema.properties.requirementExecutions) {
        assert.deepEqual(decoded.frames.map(row => ({ label: row.label, time: row.time })), frames.map(row => ({ label: row.label, time: row.time })));
        return { requirementExecutions: Object.fromEntries(decoded.requirements.map(item => [`requirement_${item.requirementIndex}`, {
          requirementKind: 'condition', expectedVisualResult: 'The complete originally required visible change must be established.',
          observedVisualResult: 'These synthetic unchanged observations do not establish that required change.',
          pairIndices: [], verdict: 'uncertain', support: 'absent', correction: negative.correction,
          evidenceRefs: [], beforeEvidence: [], afterEvidence: [], contextEvidenceRefs: [], contextPairIndices: [],
        }])) };
      }
      assert.deepEqual(decoded.frameObservations, expectedRequest.frameObservations);
      const evidenceRefs = [{ frameIndex: 5, factIndex: 0 }];
      return { camera: passed('The mock view matches the fixed requested camera.'), requiredEndVisibility: { ...passed('The empty-cast scene has no anatomical duty.'), requiredBodyRegions: [], evidenceRefs },
        endState: { ...passed('The mock endpoint remains in the original scene.'), evidenceRefs }, sourceSemantics: { causal_action: passed('The mocked current action remains visible.'), transition: passed('The mock sequence stays continuous.'), ending: negative } };
    } }, model, project, shot, semanticAuthority: authority, visualInspection, frameObservations: facts,
      firstImage: { buffer, time: 0 }, lastImage: { buffer, time: 10 } });
    assert.ok(calls.length > 1, 'The independent complete timed execution comparison also retains its actual frozen facts.'); assert.equal(result.passed, false);
    assert.deepEqual(result.verdicts.ending, negative); assert.deepEqual(result.reviewInputDiagnostics.currentAuthority, before);
    assert.deepEqual(authority, before);
  }
});

test('unique over-capacity current source is still refused before any runtime call without truncation or analyst substitution', () => {
  const data = reviewedPacket(), authority = data.expected;
  const original = Array.from({ length: 1700 }, (_, index) => hash(`Independent authored requirement ${index}`)).join('\n');
  authority.physicalRequirementAuthority.sourcePassage.sourceText = original;
  authority.physicalRequirementAuthority.sourcePassage.endOffset = original.length;
  const before = structuredClone(authority);
  assert.throws(() => preflightDirectorTakeBoundary({ id: 'reviewer', context: 16384 }, { plan: { shots: [{ id: 'current' }] } }, { id: 'current' }, { semanticAuthority: authority }),
    { code: 'director_take_inspection_context_too_large', statusCode: 413 });
  assert.deepEqual(authority, before);
  assert.equal(unpackDirectorNarrativePlanFacts(directorTakeRequestTransport({ expected: authority })).expected.physicalRequirementAuthority.sourcePassage.sourceText, original);
});
