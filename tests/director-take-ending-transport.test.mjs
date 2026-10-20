import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { directorTakeRequestTransport, directorTakeUsesScopedReviewedPlan,
  directorTakeReviewedEndingInstruction } from '../backend/director-take-boundary-inspector.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';

const copy = value => structuredClone(value);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const decode = value => unpackDirectorNarrativePlanFacts(directorTakeRequestTransport(value));
function bind(authority) {
  const physical = authority.physicalRequirementAuthority, { reviewedPlan, ...requirements } = physical;
  const { scopeCertificate, ...plan } = reviewedPlan;
  reviewedPlan.scopeCertificate = { version: 1, scope: 'current-reviewed-shot', shotId: plan.shot.id,
    reviewFingerprint: plan.reviewFingerprint, sourceCoverageFingerprint: plan.sourceCoverage.inputFingerprint,
    inputFingerprint: hash({ plan, requirements }) };
  assert.equal(directorTakeUsesScopedReviewedPlan(authority), true);
  return authority;
}
// Explicit synthetic text receipts test transport authority only, never native
// story quality or pixel approval. Identical roles apply with any cast count.
function fixture(participant = 'person') {
  const action = participant === 'empty' ? 'The clearing holds its quiet light.' : 'The traveler rests quietly beside the path.';
  const earlier = { ref: 'P0', path: '/plan/shots/0/action', shotId: 'earlier', value: 'The journey reaches the clearing.' };
  const current = { ref: 'P1', path: '/plan/shots/1/action', shotId: 'closing', value: action };
  const endpoint = { ref: 'P2', path: '/plan/finalPhysicalOutcome', shotId: 'closing', value: { id: 'closing', result: action } };
  const ending = 'The journey settles into quiet acceptance; the clearing remains visible.';
  const authority = { finalShot: true, endingPrompt: ending, endingScope: 'final-film-ending',
    shot: { id: 'closing', action, timedDirection: { segments: [{ startSeconds: 0, endSeconds: 10, camera: { movement: 'static' } }] } },
    physicalRequirementAuthority: { requirementPolicy: { version: 1, mode: 'reviewed-production-plan' },
      currentAction: action, sourcePassage: { sourceText: action },
      humanDirections: { comments: [{ text: 'Keep the complete quiet result. 한글 Ω' }],
        unknownHuman: { preserve: ['full global direction', 'full current direction'] } },
      reviewedPlan: { version: 1, source: 'expanded-shot-plan', provenanceDigest: 'a'.repeat(64), reviewFingerprint: 'b'.repeat(64),
        originalStory: { script: 'Complete original story. ' + ending, endingPrompt: ending }, productionScript: 'Both complete assigned events.',
        shot: { id: 'closing', action, characterIds: participant === 'empty' ? [] : [participant],
          timeline: { duration: 10, segments: [{ startSeconds: 0, endSeconds: 10, sceneActivity: action,
            actors: participant === 'empty' ? {} : { [participant]: { action, endState: { presence: 'in-scene', pose: 'resting' } } },
            camera: { endPicture: 'scene', framedActorIds: participant === 'empty' ? [] : [participant] }, dialogue: [], sound: {} }] } },
        sourceCoverage: { version: 1, scope: 'whole-story-plan-coverage', passed: true, inputFingerprint: 'c'.repeat(64),
          checks: [{ sourceRef: 'S0', source: { kind: 'progression' }, planEvidence: copy([earlier, current, endpoint]) },
            { sourceRef: 'S1', source: { kind: 'conclusion' }, planEvidence: copy([earlier, current, endpoint]) }],
          canonicalEnding: { version: 1, source: 'reviewed-story-plan', finalShotId: 'closing', sourceEndingPrompt: ending,
            requiredMeaning: 'The current closing take depicts quiet acceptance.', planEvidence: copy([earlier, current, endpoint]),
            finalPlanRef: endpoint.ref, finalPlanEvidence: copy(endpoint), sourceCoverageFingerprint: 'c'.repeat(64),
            unknownEndingField: { exact: 'A future literal meaning field stays visible. Ω' } } } } },
    cast: participant === 'empty' ? [] : [{ id: participant, name: participant }],
    unknownGlobal: { text: 'Complete unknown global input remains unchanged.' } };
  return { authority: bind(authority), earlier, current, endpoint };
}
const endingOf = authority => authority.physicalRequirementAuthority.reviewedPlan.sourceCoverage.canonicalEnding;

test('certified final ending transport preserves full current witnesses and source meaning for person, animal and empty cast', () => {
  for (const participant of ['person', 'animal', 'empty']) {
    const { authority, earlier, current, endpoint } = fixture(participant), original = copy(authority);
    const raw = { currentAuthority: authority, observations: { final: 'Actual frozen final scene facts.' },
      visualInspection: { verdicts: { causal_action: { verdict: 'failed', evidence: 'The actual result is missing.' } } },
      correction: { rejectedOutput: { passed: false, reason: 'Keep this independently negative finding.' } } };
    const projected = decode(raw), result = endingOf(projected.currentAuthority), originalEnding = endingOf(authority);
    assert.deepEqual(result.planEvidence, [current, endpoint]);
    assert.equal(result.sourceEndingPrompt, originalEnding.sourceEndingPrompt);
    assert.equal(result.requiredMeaning, originalEnding.requiredMeaning);
    assert.deepEqual(result.finalPlanEvidence, endpoint); assert.equal(result.finalPlanRef, endpoint.ref);
    assert.deepEqual(result.unknownEndingField, originalEnding.unknownEndingField);
    assert.deepEqual(projected.currentAuthority.physicalRequirementAuthority.humanDirections, authority.physicalRequirementAuthority.humanDirections);
    assert.deepEqual(projected.currentAuthority.unknownGlobal, authority.unknownGlobal);
    assert.deepEqual(projected.currentAuthority.physicalRequirementAuthority.reviewedPlan.shot.timeline,
      authority.physicalRequirementAuthority.reviewedPlan.shot.timeline);
    assert.deepEqual(projected.visualInspection, raw.visualInspection); assert.deepEqual(projected.correction, raw.correction);
    assert.equal(result.planEvidenceArchive.scope, 'prior-reviewed-plan-text-witnesses');
    assert.equal(result.planEvidenceArchive.earlierPixelCompletion, 'not-inferred');
    assert.equal(result.planEvidenceArchive.originalCanonicalEndingDigest, hash(originalEnding));
    assert.equal(result.planEvidenceArchive.originalPlanEvidenceDigest, hash(originalEnding.planEvidence));
    assert.deepEqual(result.planEvidenceArchive.archivedIndices, [0]);
    assert.equal(result.planEvidenceArchive.originalCount, 3); assert.equal(result.planEvidenceArchive.archivedCount, 1);
    assert.equal(result.planEvidenceArchive.certificateInputFingerprint, authority.physicalRequirementAuthority.reviewedPlan.scopeCertificate.inputFingerprint);
    const restored = result.planEvidence.slice(); restored.splice(0, 0, earlier);
    assert.deepEqual(restored, originalEnding.planEvidence);
    assert.deepEqual(authority, original, 'Raw full source/global witness receipt is not rewritten, pruned or approved by transport.');
  }
});

test('unknown, missing, conflicting and unregistered ending ownership remains complete in the native current scope', () => {
  const { authority } = fixture(), plan = authority.physicalRequirementAuthority.reviewedPlan;
  const unresolved = [
    { ref: 'UNKNOWN', path: '/future/unknown', shotId: 'unregistered', value: 'Unknown ownership must remain visible.' },
    { ref: 'P0', path: '/plan/shots/0/action', value: 'Missing owner must remain visible.' },
    { ref: 'P0', path: '/different/path', shotId: 'earlier', value: 'A mismatched path is not the registered witness.' },
    { ref: 'P0', path: '/plan/shots/0/action', shotId: 'earlier', value: 'A different value stays complete.' },
    { ...copy(plan.sourceCoverage.canonicalEnding.planEvidence[0]), unknownHumanField: 'Unknown row data stays in the active packet.' },
  ];
  plan.sourceCoverage.canonicalEnding.planEvidence.push(...copy(unresolved)); bind(authority);
  const original = copy(authority), projected = endingOf(decode({ expected: authority }).expected);
  assert.deepEqual(projected.planEvidence.slice(2), unresolved);
  assert.deepEqual(projected.planEvidenceArchive.archivedIndices, [0]); assert.deepEqual(authority, original);
  plan.sourceCoverage.checks[1].planEvidence[0].value = 'Conflicting bound registration'; bind(authority);
  const ambiguous = endingOf(decode({ expected: authority }).expected);
  assert.deepEqual(ambiguous.planEvidence, endingOf(authority).planEvidence);
  assert.equal(Object.hasOwn(ambiguous, 'planEvidenceArchive'), false);
});

test('changed or missing certificates and unscoped manual authorities cannot borrow ending projection', () => {
  for (const change of [
    authority => { authority.physicalRequirementAuthority.reviewedPlan.scopeCertificate.inputFingerprint = 'd'.repeat(64); },
    authority => { delete authority.physicalRequirementAuthority.reviewedPlan.scopeCertificate; },
    authority => { authority.physicalRequirementAuthority.reviewedPlan.sourceCoverage.canonicalEnding.requiredMeaning += ' EDIT'; },
    authority => { authority.physicalRequirementAuthority.reviewedPlan.sourceCoverage.passed = false; },
  ]) {
    const { authority } = fixture(); change(authority);
    assert.equal(directorTakeUsesScopedReviewedPlan(authority), false);
    const original = copy(authority), projected = decode({ expected: authority });
    assert.equal(projected.expected.physicalRequirementAuthority.reviewedPlan.sourceCoverage, undefined,
      'The pre-existing unscoped projection remains unchanged rather than issuing a smaller ending scope.');
    assert.deepEqual(authority, original);
  }
  const manual = { finalShot: true, endingPrompt: 'Human ending', physicalRequirementAuthority: { requirementPolicy: { mode: 'literal-manual' } } };
  assert.strictEqual(directorTakeRequestTransport({ expected: manual }).expected, manual);
});

test('nonfinal, mismatched final ownership and existing unknown archive fields preserve the pre-existing ending shape', () => {
  const { authority } = fixture(); authority.finalShot = false;
  assert.equal(decode({ expected: authority }).expected.physicalRequirementAuthority.reviewedPlan.sourceCoverage.canonicalEnding, undefined);
  for (const change of [
    ending => { ending.finalShotId = 'different'; },
    ending => { ending.finalPlanEvidence.shotId = 'different'; },
    ending => { ending.planEvidenceArchive = { unknown: 'Authored field must not be replaced.' }; },
  ]) {
    const { authority: target } = fixture(); change(endingOf(target)); bind(target);
    assert.deepEqual(endingOf(decode({ expected: target }).expected), endingOf(target));
  }
  assert.match(directorTakeReviewedEndingInstruction, /immutable whole-Plan receipt, never earlier pixel completion/);
  assert.match(directorTakeReviewedEndingInstruction, /Missing, uncertain or contrary source\/human-required lasting results remain defects/);
});
