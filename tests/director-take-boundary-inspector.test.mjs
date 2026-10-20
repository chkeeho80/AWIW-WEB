import { directorTypedPairFixture, directorTypedBlindFrameFixture, directorFrozenTypedFrameFixture, directorSourceExecutionFixture } from './helpers/director-typed-take-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { directorTakeSourceSemanticRequest, directorTakeRequirementProjection, inspectDirectorTakeBoundary, directorTakeOpeningEvidenceLanguageProjection,
  preflightDirectorTakeBoundary, directorTakeSemanticJudgmentSchema, directorTakeSourceCueCoverage, directorTakeSourceExecutionSchema, directorTakeRequestTransport,
  directorTakeReviewedTimedRequirementScope, directorTakeUsesScopedReviewedPlan, directorTakeReviewedPlanExecutionRequirements,
  directorTakeReviewedPlanExecutionSchema, normalizeDirectorTakeReviewedPlanExecution,
  normalizeDirectorTakeSemanticJudgment } from '../backend/director-take-boundary-inspector.mjs';
import { directorTakeFrameObservationReservation, directorTakeCapacityReservationRequest, directorTakeKnownTargetCapacityData,
  directorTakeCapacityAdmission, directorCompleteTakeCapacityAdmission, directorTakeVisualCapacityReservation } from '../backend/director-take-boundary-inspector.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { directorTakeSourceModalityInput, normalizeDirectorTakeSourceModality } from '../backend/director-take-source-modality.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const passed = evidence => ({ verdict: 'passed', evidence, correction: '' });
const failed = evidence => ({ verdict: 'failed', evidence, correction: 'Preserve the actual source-required state and chronological result.' });
const reply = () => ({ camera: passed('The mocked view preserves the current source camera.'),
  requiredEndVisibility: { ...passed('The required source result is visibly established.'), requiredBodyRegions: [] },
  endState: passed('The existing source scene conditions persist at the current endpoint.'),
  sourceSemantics: { causal_action: passed('The current source event is supported by these frozen frame facts.'),
    transition: passed('The frozen local pair relations preserve continuous current-shot progression.') },
  sourceCoverage: [{ cueIndex: 0, ...passed('The actual frozen lake frames and local pairs support this complete cue.'), frameIndices: [0, 5], pairIndices: [0, 1, 2] }] });
const boundaryReply = value => { const copy = structuredClone(value); delete copy.sourceCoverage; return copy; };
const executionRow = row => directorSourceExecutionFixture({ cueIndex: row.cueIndex, verdict: row.verdict, correction: row.correction,
  expectedVisualResult: 'The mocked complete source calls for the depicted current condition or event.',
  observedVisualResult: row.evidence, frameIndices: row.frameIndices, pairIndices: row.pairIndices });
const source = 'INT. LAKE - NIGHT\n\nStars remain above a still lake. The camera pans across the water.\n';
const human = { idea: 'Keep the exact gold reflection, 밤의 장면.', script: 'Do not infer a new event from this quoted human instruction.\n',
  style: 'Soft blue and gold', references: [{ id: 'reference', description: 'Keep the water reflection visible.' }],
  comments: [{ id: 'comment', text: 'Maintain the quiet place.' }] };
function authority(mode = 'source-grounded-new-set') {
  return directorTakeRequirementProjection({ shot: { id: 'current', action: source, startState: 'AUTOMATIC START GUESS', endState: 'AUTOMATIC FINAL GUESS',
    continuity: { start: { actors: [] }, end: { actors: [] } },
    timedDirection: { segments: [{ startSeconds: 0, endSeconds: 10, sourceCues: [{ index: 0, id: 'cue', startOffset: 0, endOffset: source.length, text: source }],
      sourceSequence: [{ cueId: 'cue' }], camera: { movement: 'pan-left' }, sound: { ambience: 'Quiet water' }, dialogue: [],
      actors: [{ id: 'actor', action: 'AUTOMATIC SUPPLEMENTAL CLOSURE' }] }] } },
    physicalRequirementAuthority: { requirementPolicy: { version: 1, mode }, currentAction: source,
      sourcePassage: { startOffset: 0, endOffset: source.length, sourceText: source }, humanDirections: structuredClone(human),
      currentFirstFrame: { version: 1, shotId: 'current', firstPicture: { version: 1, text: 'A still night lake under stars.' },
        visibleActorIds: [], camera: { framedActorIds: [], shotSize: 'wide' },
        actors: [{ id: 'later', name: 'Later participant', appearance: 'Blue coat', physicalStart: { facing: 'AUTOMATIC FACING' } }],
        props: [{ id: 'reflection', description: 'Gold reflection', physicalStart: { ownerId: 'AUTOMATIC OWNER' } }],
        geometry: { layout: 'AUTOMATIC SPATIAL GUESS' } },
      proposedWorldOpening: { compiledOpeningStill: { text: 'AUTOMATIC WORLD CLOSURE' } } },
    cast: [], location: { id: 'lake', name: 'Lake', description: 'Lake and sky' },
    cameraReviewAuthority: { movement: { kind: 'horizontal-pan' } }, cameraReviewPolicy: { version: 1, camera: 'required' },
    boundaryRequirements: { castTiming: { startIds: [], endIds: [] }, actorChanges: [{ id: 'later', changedFields: ['facing'] }] },
    previousShot: { endState: 'AUTOMATIC ADJACENT STATE' }, nextShot: { action: 'AUTOMATIC FUTURE CLOSURE' },
    endingPrompt: 'AUTOMATIC WHOLE FILM CLOSURE', finalShot: false, endingScope: 'current-shot-endpoint' });
}
function visual() {
  return { model: { id: 'analyst', name: 'Selected analyst', provider: 'managed' }, description: 'The earlier analyst guessed a required film closure.',
    verdicts: { identity: passed('The mocked canonical identity is unchanged.'), cast: passed('The required current cast is present.'),
      end_state: failed('A film closure is missing although this is the first introductory shot.'),
      causal_action: failed('A prior fallible interpretation incorrectly required a later event.'),
      transition: passed('The earlier interpretation sees a continuous view.') } };
}
async function fixture(mode) {
  // Synthetic samples test ownership and transport; they prove no native quality.
  const buffers = await Promise.all(Array.from({ length: 6 }, (_, index) => sharp({ create: { width: 12, height: 12,
    channels: 3, background: { r: index * 30, g: 50, b: 90 } } }).png().toBuffer()));
  const frames = buffers.map((buffer, index) => ({ label: `C${index + 1}`, time: index * 2, subjectCount: 0, framing: 'no-subject',
    bodyRegions: Object.fromEntries(['head', 'shoulders', 'torso', 'hands', 'hips', 'legs', 'feet'].map(region => [region, 'no-subject'])),
    facts: `Visible night lake and stars in sample ${index + 1}; no visible living subjects.` }));
  const facts = { frames: frames.map(directorFrozenTypedFrameFixture), pairs: [0, 1, 2].map(index => ({ labels: [`C${2 * index + 1}`, `C${2 * index + 2}`], framingChange: 'different-view',
    evidence: `The continuous lake viewpoint changes in pair ${index + 1}; the night conditions persist.` })),
    sourceHashes: buffers.map((buffer, index) => ({ label: `C${index + 1}`, sha256: hash(buffer) })), scope: 'blind-current-samples' };
  const calls = [], executionCalls = [], controls = { reply }, model = { id: 'analyst', name: 'Selected image analyst', context: 16384 },
    comparisonModel = { id: 'reviewer', name: 'Selected screenplay reviewer', context: 16384 };
  const args = { runtime: { async generate(request) {
    assert.equal(request.samplingProfile, 'grounded', 'Every new judgment and its format retry uses grounded sampling.');
    if (request.schema.properties.cueExecutions || request.schema.properties.requirementExecutions) {
      executionCalls.push(request);
      const input = parse(request);
      if (input.scope === 'approved-timed-plan-visual-execution') {
        if (controls.planExecution) return controls.planExecution(request, input);
        return planExecutionReply(input);
      }
      if (controls.execution) return controls.execution(request);
      const indices = request.schema.properties.cueExecutions.items.oneOf[0].properties.cueIndex.enum;
      return { cueExecutions: controls.reply().sourceCoverage.filter(row => indices.includes(row.cueIndex)).map(executionRow) };
    }
    calls.push(request); return boundaryReply(controls.reply());
  } }, model, comparisonModel,
    project: { plan: { shots: [{ id: 'current' }] } }, shot: { id: 'current' },
    firstImage: { buffer: buffers[0], time: 0 }, lastImage: { buffer: buffers[5], time: 10 }, frameObservations: facts,
    semanticAuthority: authority(mode), visualInspection: visual() };
  return { args, calls, executionCalls, controls, facts };
}
const parse = request => unpackDirectorNarrativePlanFacts(JSON.parse(request.messages[1].content));

test('strict native capacity admission preserves an actual negative judgment and its full same-input formatting correction', async () => {
  const f = await fixture(), admissions = [], sourceBefore = structuredClone(f.args.semanticAuthority);
  const reviewer = Object.assign(f.args.comparisonModel, { provider: 'managed', context: 4096, sha256: 'a'.repeat(64) });
  let judgments = 0;
  f.controls.reply = () => {
    const value = reply(); value.sourceSemantics.causal_action = failed('The required current action is absent in the frozen samples.');
    if (++judgments === 1) delete value.sourceSemantics.transition;
    return value;
  };
  f.args.runtime.contextAdmission = Object.freeze({ kind: 'native-template-tokenize', rejectBeforeGeneration: true, capacityOnly: true });
  f.args.runtime.admit = async args => {
    admissions.push(structuredClone(args));
    const input = Object.fromEntries(['modelId', 'messages', 'schema', 'maxTokens', 'reasoningTokens', 'samplingProfile', 'cpuOnly', 'reserveImageTokens'].map(key => [key, args[key]]));
    return { kind: 'native-template-tokenize', admitted: true, semanticApproval: false, pixelApproval: false,
      model: { id: reviewer.id, sha256: reviewer.sha256, context: reviewer.context }, inputDigest: hash(JSON.stringify(input)), requestDigest: 'b'.repeat(64),
      measurement: { contextTokens: reviewer.context, textTokens: 8, visionReservedTokens: args.reserveImageTokens,
        outputTokens: args.maxTokens, totalTokens: 8 + args.reserveImageTokens + args.maxTokens + 32 } };
  };
  const result = await inspectDirectorTakeBoundary(f.args);
  assert.equal(result.passed, false); assert.equal(result.verdicts.causal_action.verdict, 'failed');
  assert.equal(f.calls.length, 2); assert.match(parse(f.calls[1]).correction, /causal_action=failed/);
  for (const actual of f.calls) {
    const admitted = admissions.find(item => JSON.stringify(item.messages) === JSON.stringify(actual.messages));
    assert.ok(admitted, 'actual complete native request is measured before its completion');
    assert.deepEqual(admitted.schema, actual.schema); assert.equal(admitted.maxTokens, actual.maxTokens);
    assert.equal(admitted.reasoningTokens, 0); assert.equal(admitted.samplingProfile, 'grounded');
  }
  assert.deepEqual(f.args.semanticAuthority, sourceBefore);
  assert.equal(result.judgmentAttempts.at(-1).capacityReceipts[0].semanticApproval, false);
});

function reviewedAuthority(mode = 'reviewed-production-plan') {
  const value = authority(mode);
  value.physicalRequirementAuthority.reviewedPlan = { version: 1, source: 'expanded-shot-plan', provenanceDigest: 'a'.repeat(64),
    reviewFingerprint: 'b'.repeat(64), originalStory: 'Original story archive. '.repeat(300), productionScript: 'Complete future production archive. '.repeat(300),
    sourceRange: structuredClone(value.physicalRequirementAuthority.sourcePassage), event: { id: 'event', description: source },
    shot: { ...structuredClone(value.shot), timeline: { duration: 10, segments: structuredClone(value.shot.timedDirection.segments) } } };
  return value;
}
function scopedReviewedAuthority(mode = 'reviewed-production-plan') {
  const value = reviewedAuthority(mode), physical = value.physicalRequirementAuthority, plan = physical.reviewedPlan;
  value.shot.camera = { movement: 'static', shotSize: 'medium' };
  plan.shot.camera = structuredClone(value.shot.camera);
  plan.shot.timeline.segments[0].camera = { movement: 'pan-left', shotSize: 'medium' };
  plan.sourceCoverage = { version: 1, scope: 'whole-story-plan-coverage', passed: true, inputFingerprint: 'd'.repeat(64) };
  const { reviewedPlan, ...requirements } = physical;
  plan.scopeCertificate = { version: 1, scope: 'current-reviewed-shot', shotId: plan.shot.id, reviewFingerprint: plan.reviewFingerprint,
    sourceCoverageFingerprint: plan.sourceCoverage.inputFingerprint, inputFingerprint: hash(JSON.stringify({ plan: structuredClone(plan), requirements })) };
  assert.equal(directorTakeUsesScopedReviewedPlan(value), true);
  return value;
}

test('known-target capacity projection replaces only private future reserves while complete authority, real opening and negative evidence stay exact', () => {
  const currentAuthority = scopedReviewedAuthority(), facts = directorTakeFrameObservationReservation();
  currentAuthority.approvedOpeningEvidence = { version: 3, sourceId: 'actual-image', sourceHash: 'a'.repeat(64),
    observation: { facts: 'The exact current image is an independent observation.' }, inventory: { unknown: ['원본 관측'] } };
  const negative = { model: { id: 'actual-analyst' }, verdicts: { identity: failed('A real observed identity defect remains failed.') } };
  const raw = { scope: 'current-shot-source-chronology', currentAuthority, frameObservations: facts,
    observations: { first: {}, last: {}, framingChange: 'uncertain', evidence: 'future reserve', unknown: 'KEEP_UNKNOWN_ENDPOINT_METADATA' },
    visualInspection: negative, correction: 'X'.repeat(500), unknown: { full: 'KEEP_UNKNOWN_ROOT_METADATA' } };
  const before = structuredClone(raw);
  directorTakeCapacityReservationRequest(raw, facts, { kind: 'chronology', visualInspection: negative });
  const projected = directorTakeKnownTargetCapacityData(raw);
  assert.deepEqual(projected.currentAuthority, before.currentAuthority); assert.deepEqual(projected.visualInspection, negative);
  assert.deepEqual(projected.unknown, before.unknown); assert.equal(projected.observations.unknown, before.observations.unknown);
  assert.equal(projected.capacityScope.kind, 'known-target-only'); assert.equal(projected.capacityScope.actualEvidenceStillRequired, true);
  assert.equal(projected.capacityScope.futureObservationFit, 'not-admitted'); assert.equal(projected.frameObservations.pendingObservationBounds.evidence, 'not-yet-observed');
  assert.equal(projected.correction.maxCharacters, 500); assert.deepEqual(raw, before);
  assert.equal(Object.hasOwn(projected, 'passed'), false);
});

test('copied, mutated, mixed actual and uncertified future markers cannot project or waive the original full take request', async () => {
  const authority = scopedReviewedAuthority();
  const make = facts => ({ scope: 'current-shot-source-chronology', currentAuthority: structuredClone(authority), frameObservations: facts,
    observations: { first: {}, last: {} }, correction: 'X'.repeat(500) });
  const original = directorTakeFrameObservationReservation(), copy = structuredClone(original), copied = make(copy);
  directorTakeCapacityReservationRequest(copied, copy, { kind: 'chronology' }); assert.equal(directorTakeKnownTargetCapacityData(copied), null);
  const marked = make(original); directorTakeCapacityReservationRequest(marked, original, { kind: 'chronology' });
  assert.equal(directorTakeKnownTargetCapacityData(structuredClone(marked)), null, 'request identity itself must remain owned');
  original.frames[0].facts = 'An actual observation must not be mistaken for a future placeholder.';
  assert.equal(directorTakeKnownTargetCapacityData(marked), null);
  const fresh = directorTakeFrameObservationReservation(), mixed = { frames: fresh.frames, pairs: structuredClone(fresh.pairs) }, mixedData = make(mixed);
  directorTakeCapacityReservationRequest(mixedData, mixed, { kind: 'chronology' }); assert.equal(directorTakeKnownTargetCapacityData(mixedData), null);
  const staleFacts = directorTakeFrameObservationReservation(), stale = make(staleFacts);
  stale.currentAuthority.physicalRequirementAuthority.reviewedPlan.scopeCertificate.inputFingerprint = '0'.repeat(64);
  directorTakeCapacityReservationRequest(stale, staleFacts, { kind: 'chronology' }); assert.equal(directorTakeKnownTargetCapacityData(stale), null);
  const actualFacts = (await fixture()).facts, actual = make(actualFacts);
  directorTakeCapacityReservationRequest(actual, actualFacts, { kind: 'chronology' }); assert.equal(directorTakeKnownTargetCapacityData(actual), null);
  const unrelated = directorTakeFrameObservationReservation(), mixedExecution = { currentAuthority: structuredClone(authority),
    frames: actualFacts.frames.map((frame, frameIndex) => ({ frameIndex, label: frame.label, time: frame.time,
      factItems: ['scene', 'subjects', 'relations'].map((scope, factIndex) => ({ factIndex, scope, text: frame.observedFacts[scope] })) })),
    pairs: actualFacts.pairs.map((pair, pairIndex) => ({ pairIndex, labels: pair.labels, evidence: pair.evidence })) };
  directorTakeCapacityReservationRequest(mixedExecution, unrelated, { kind: 'execution' });
  assert.equal(directorTakeKnownTargetCapacityData(mixedExecution), null, 'actual mapped observations cannot borrow another factory reservation identity');
});

test('main and execution capacity prototypes preserve every known target field and future bounds without forging observed counts', () => {
  for (const kind of ['main', 'execution']) {
    const facts = directorTakeFrameObservationReservation(), authority = scopedReviewedAuthority();
    const data = kind === 'main' ? { expected: authority, blindFrameObservations: facts, correction: 'X'.repeat(500), unknown: 'Preserve unknown main metadata.' }
      : { currentAuthority: authority, frames: facts.frames.map((row, frameIndex) => ({ frameIndex, label: row.label, time: row.time,
          factItems: ['scene', 'subjects', 'relations'].map((scope, factIndex) => ({ factIndex, scope, text: row.observedFacts[scope] })) })),
        pairs: facts.pairs.map((pair, pairIndex) => ({ pairIndex, labels: pair.labels, evidence: pair.evidence })),
        requirements: [{ requirementIndex: 0, value: { full: 'Exact original authored window and human source.' } }], correction: 'X'.repeat(500), unknown: 'Preserve unknown execution metadata.' };
    const before = structuredClone(data); directorTakeCapacityReservationRequest(data, facts, { kind });
    const projected = directorTakeKnownTargetCapacityData(data), field = kind === 'main' ? 'expected' : 'currentAuthority';
    assert.deepEqual(projected[field], before[field]); assert.deepEqual(projected.requirements, before.requirements);
    assert.equal(projected.unknown, before.unknown); assert.equal(projected.capacityScope.actualEvidenceStillRequired, true);
    assert.deepEqual(data, before);
  }
});

test('visual future marker owns only its exact unmodified factory projection and cannot discard another native negative', () => {
  const reserve = directorTakeVisualCapacityReservation({ model: { id: 'selected' }, description: 'Future comparison reserve.',
    verdicts: { identity: { verdict: 'uncertain', evidence: 'Future identity reserve.', correction: 'Future correction reserve.' },
      cast: { verdict: 'uncertain', evidence: 'Future cast reserve.', correction: 'Future correction reserve.' } } });
  const make = visualInspection => {
    const facts = directorTakeFrameObservationReservation(), data = { scope: 'current-shot-source-chronology', currentAuthority: scopedReviewedAuthority(),
      frameObservations: facts, observations: { first: {}, last: {} }, visualInspection };
    directorTakeCapacityReservationRequest(data, facts, { kind: 'chronology', visualInspection: reserve });
    return data;
  };
  const exact = { model: reserve.model, verdicts: reserve.verdicts };
  assert.equal(directorTakeKnownTargetCapacityData(make(exact)).visualInspection.pendingVisualComparison, true);
  const negative = { model: reserve.model, verdicts: { identity: failed('The actual observed identity is wrong.'), cast: reserve.verdicts.cast } };
  assert.deepEqual(directorTakeKnownTargetCapacityData(make(negative)).visualInspection, negative);
  reserve.verdicts.identity = failed('A mutated tagged object is now a real negative, never a pending comparison.');
  const mutated = { model: reserve.model, verdicts: reserve.verdicts };
  assert.deepEqual(directorTakeKnownTargetCapacityData(make(mutated)).visualInspection, mutated);
});

test('public future preflight returns an explicitly limited known-target receipt while actual copied observations retain full strict native input', async () => {
  const f = await fixture(), facts = directorTakeFrameObservationReservation(), model = { id: 'selected', provider: 'managed', context: 4096, sha256: 'a'.repeat(64) };
  const authority = scopedReviewedAuthority(), calls = [], runtime = { contextAdmission: { kind: 'native-template-tokenize', rejectBeforeGeneration: true, capacityOnly: true },
    async admit(args) { calls.push(structuredClone(args)); const input = Object.fromEntries(['modelId', 'messages', 'schema', 'maxTokens', 'reasoningTokens', 'samplingProfile', 'cpuOnly', 'reserveImageTokens'].map(key => [key, args[key]]));
      return { kind: 'native-template-tokenize', admitted: true, semanticApproval: false, pixelApproval: false, model: { id: model.id, sha256: model.sha256, context: model.context },
        inputDigest: hash(JSON.stringify(input)), requestDigest: 'b'.repeat(64), measurement: { contextTokens: model.context, textTokens: 8, visionReservedTokens: args.reserveImageTokens,
          outputTokens: args.maxTokens, totalTokens: 8 + args.reserveImageTokens + args.maxTokens + 32 } }; } };
  const options = { frameObservations: facts, comparisonModel: model, semanticAuthority: authority };
  assert.throws(() => preflightDirectorTakeBoundary(model, f.args.project, f.args.shot, options), { code: 'director_take_inspection_context_too_large', statusCode: 413 });
  const collector = directorTakeCapacityAdmission(runtime); preflightDirectorTakeBoundary(model, f.args.project, f.args.shot, { ...options, capacityAdmission: collector });
  const receipts = await directorCompleteTakeCapacityAdmission(collector), known = receipts.filter(row => row.capacityScope);
  assert.ok(known.length); assert.ok(known.every(row => row.capacityScope.kind === 'known-target-only' && row.capacityScope.actualEvidenceStillRequired && row.capacityScope.futureObservationFit === 'not-admitted'));
  assert.ok(known.every(row => /^[a-f0-9]{64}$/.test(row.capacityScope.fullReservationPacketDigest)));
  assert.ok(calls.some(row => parse(row).capacityScope?.kind === 'known-target-only'));
  assert.ok(receipts.every(row => row.semanticApproval === false && row.pixelApproval === false));
});
function scopedReply() {
  const value = reply();
  for (const name of ['requiredEndVisibility', 'endState']) value[name].evidenceRefs = [{ frameIndex: 5, factIndex: 2 }];
  return value;
}

for (const [label, originalEnding, closingAction] of [
  ['blank-input', 'An earlier hesitant glance becomes calm acceptance; the journey continues.', 'The observer calmly continues along the path.'],
  ['landscape', 'The clouds open earlier, then the quiet lake remains under the clear sky.', 'The camera holds on the quiet lake under the clear sky.'],
  ['animal', 'The fox shakes off snow earlier and finally rests beside the tree.', 'The fox rests beside the tree.'],
  ['narration', 'An earlier spoken reflection concludes with the silent empty clearing.', 'The final view holds on the silent empty clearing.'],
]) test(`reviewed ${label} closing scope retains original context without replay or presumed earlier completion`, async () => {
  const f = await fixture('reviewed-production-plan'), target = scopedReviewedAuthority();
  const physical = target.physicalRequirementAuthority, plan = physical.reviewedPlan;
  target.finalShot = true; target.endingScope = 'final-film-ending'; target.endingPrompt = originalEnding;
  target.shot.action = closingAction; physical.currentAction = closingAction;
  physical.sourcePassage = { startOffset: 0, endOffset: closingAction.length, sourceText: closingAction };
  const segment = target.shot.timedDirection.segments[0];
  segment.sourceCues = [{ index: 0, startOffset: 0, endOffset: closingAction.length, text: closingAction }];
  plan.originalStory = { script: originalEnding, endingPrompt: originalEnding };
  plan.sourceRange = structuredClone(physical.sourcePassage);
  plan.shot = { ...structuredClone(target.shot), timeline: { duration: 10, segments: [structuredClone(segment)] } };
  plan.sourceCoverage.canonicalEnding = { sourceEndingPrompt: originalEnding, finalShotId: target.shot.id,
    finalPlanEvidence: { shotId: target.shot.id, value: closingAction } };
  delete plan.scopeCertificate;
  const { reviewedPlan, ...requirements } = physical;
  plan.scopeCertificate = { version: 1, scope: 'current-reviewed-shot', shotId: plan.shot.id, reviewFingerprint: plan.reviewFingerprint,
    sourceCoverageFingerprint: plan.sourceCoverage.inputFingerprint, inputFingerprint: hash(JSON.stringify({ plan: structuredClone(plan), requirements })) };
  assert.equal(directorTakeReviewedTimedRequirementScope(target), true);
  f.args.semanticAuthority = target;
  const negative = failed('The actual closing sample does not establish the approved lasting result.');
  f.controls.reply = () => ({ ...scopedReply(), sourceSemantics: { ...reply().sourceSemantics, ending: structuredClone(negative) } });
  const before = structuredClone(target), result = await inspectDirectorTakeBoundary(f.args), packet = parse(f.calls[0]);
  assert.match(f.calls[0].messages[0].content, /transient gestures allocated to earlier shots need not replay here/);
  assert.match(f.calls[0].messages[0].content, /Earlier acts require their own actual take QA, never textual approval or this verdict/);
  assert.match(f.calls[0].messages[0].content, /C6 must establish required current END picture\/results/);
  assert.match(f.calls[0].messages[0].content, /contrary source\/human-required lasting results remain defects/);
  assert.doesNotMatch(f.calls[0].messages[0].content, /explicit ending cues need actual final evidence, never expected text or earlier pictures/);
  assert.equal(packet.currentAuthority.endingPrompt, originalEnding);
  assert.deepEqual(packet.currentAuthority.physicalRequirementAuthority.reviewedPlan.sourceCoverage.canonicalEnding,
    plan.sourceCoverage.canonicalEnding);
  const endpoint = f.executionCalls.flatMap(call => parse(call).requirements).find(item => item.kind === 'endpoint');
  assert.equal(endpoint.value.closingMeaning, originalEnding, 'the source is retained, not silently rewritten into a new ending');
  assert.match(f.executionCalls[0].messages[0].content, /endpoint\.closingMeaning/);
  assert.deepEqual(endpoint.temporalEvidence.directFrameIndices, [5], 'actual C6 remains the endpoint proof');
  assert.equal(result.passed, false); assert.equal(result.checks.ending, false);
  assert.deepEqual(result.verdicts.ending, negative, 'a genuine negative is not filtered or promoted');
  assert.equal(result.judgmentAttempts.length, 1, 'a valid negative does not trigger an optimistic replacement');
  assert.deepEqual(target, before);
});

for (const mode of ['source-grounded-new-set', 'continuity-locked', 'stale-reviewed'])
  test(`${mode} final ending keeps its strict fallback and raw negative`, async () => {
    const f = await fixture(mode === 'stale-reviewed' ? 'reviewed-production-plan' : mode);
    const target = mode === 'stale-reviewed' ? scopedReviewedAuthority() : authority(mode);
    if (mode === 'stale-reviewed') target.physicalRequirementAuthority.reviewedPlan.scopeCertificate.inputFingerprint = 'f'.repeat(64);
    target.finalShot = true;
    f.args.semanticAuthority = target;
    const negative = failed('The actual final picture does not establish the required authored ending.');
    f.controls.reply = () => ({ ...reply(), sourceSemantics: { ...reply().sourceSemantics, ending: structuredClone(negative) } });
    const before = structuredClone(target), result = await inspectDirectorTakeBoundary(f.args);
    assert.doesNotMatch(f.calls[0].messages[0].content, /transient gestures allocated to earlier shots need not replay here/);
    assert.equal(result.passed, false); assert.equal(result.checks.ending, false);
    assert.deepEqual(result.verdicts.ending, negative); assert.deepEqual(target, before);
  });
function reviewedExitAuthority() {
  const value = scopedReviewedAuthority(), physical = value.physicalRequirementAuthority, plan = physical.reviewedPlan;
  delete plan.scopeCertificate;
  const action = 'The observer walks along the lakeside path and exits through the archway; the final view holds on the lake.';
  const actorStart = { id: 'observer', position: 'on the path', facing: 'toward the archway', travel: 'stationary', pose: 'standing' };
  const actorEnd = { ...actorStart, position: 'beyond the archway', travel: 'out of view' };
  value.shot.action = action; value.shot.endState = 'The final camera shows the empty lakeside path after the observer exits.';
  value.shot.continuity = { start: { actors: [actorStart], props: [] }, end: { actors: [actorEnd], props: [] } };
  value.boundaryRequirements = { castTiming: { wholeShotIds: ['observer'], startIds: ['observer'], endIds: [],
    physicalStartIds: ['observer'], physicalEndIds: ['observer'] },
    actorChanges: [{ id: 'observer', changedFields: ['position', 'travel'] }], propChanges: [], offscreenChangedActorIds: ['observer'] };
  value.cast = [{ id: 'observer', name: 'Observer', appearance: 'An adult in a plain coat.' }];
  physical.currentAction = action; physical.sourcePassage = { startOffset: 0, endOffset: action.length, sourceText: action };
  plan.sourceRange = structuredClone(physical.sourcePassage);
  const segment = { startSeconds: 0, endSeconds: 10, sourceCues: [{ index: 0, id: 'exit-cue', startOffset: 0, endOffset: action.length, text: action }],
    sourceSequence: [{ cueId: 'exit-cue' }], camera: { movement: 'static', framedActorIds: [], endPicture: 'scene' },
    actors: [{ id: 'observer', action: 'Walk through the archway and finish outside the camera view.' }], sound: { ambience: 'Quiet lake.' }, dialogue: [] };
  value.shot.timedDirection = { duration: 10, segments: [segment] };
  plan.shot = { ...structuredClone(value.shot), timeline: { duration: 10, segments: [structuredClone(segment)] } };
  const { reviewedPlan, ...requirements } = physical;
  plan.scopeCertificate = { version: 1, scope: 'current-reviewed-shot', shotId: plan.shot.id, reviewFingerprint: plan.reviewFingerprint,
    sourceCoverageFingerprint: plan.sourceCoverage.inputFingerprint, inputFingerprint: hash(JSON.stringify({ plan: structuredClone(plan), requirements })) };
  assert.equal(directorTakeReviewedTimedRequirementScope(value), true);
  return value;
}
const planExecutionReply = (input, select = () => null) => ({ requirementExecutions: Object.fromEntries(input.requirements.map(item => {
  const defect = select(item), index = item.temporalEvidence.directFrameIndices[0];
  const { cueIndex, ...row } = executionRow({ cueIndex: item.requirementIndex, verdict: defect?.verdict || 'passed',
    correction: defect?.correction || '', evidence: defect?.evidence || 'The explicitly mocked actual relation supports this entire approved item.',
    frameIndices: [index], pairIndices: [] });
  const { frameIndices, ...native } = row;
  return [`requirement_${item.requirementIndex}`, { ...native, ...Object.fromEntries(['evidenceRefs', 'beforeEvidence', 'afterEvidence'].map(key => [key, row[key].map(ref => String(ref.frameIndex) + ref.factIndex)])), contextEvidenceRefs: [], contextPairIndices: [] }];
})) });

test('current reviewed exit keeps its full ledger audit without promoting an offscreen change to a final depiction duty', async () => {
  const f = await fixture('reviewed-production-plan');
  f.args.semanticAuthority = directorTakeRequirementProjection(reviewedExitAuthority());
  endpointCast(f, ['observer'], []);
  const authority = f.args.semanticAuthority, before = structuredClone({ authority, facts: f.facts });
  f.controls.reply = scopedReply;
  f.controls.planExecution = (request, input) => {
    assert.ok(input.requirements.some(item => item.kind === 'endpoint') || input.requirements.some(item => item.kind === 'window-outcome'));
    return planExecutionReply(input);
  };
  const result = await inspectDirectorTakeBoundary(f.args), request = parse(f.calls[0]);
  assert.equal(result.passed, true, 'Explicit mocked action/C6 judgments test scope, never native pixel quality.');
  for (const category of ['requiredEndVisibility', 'endState']) {
    const { endpointEvidence, ...judgment } = result.verdicts[category];
    assert.deepEqual(result.rawJudgment[category], judgment);
    assert.equal(endpointEvidence[0].label, 'C6');
  }
  assert.deepEqual(request.currentAuthority.boundaryRequirements.offscreenChangedActorIds, ['observer']);
  assert.deepEqual(request.currentAuthority.boundaryRequirements.actorChanges, before.authority.boundaryRequirements.actorChanges);
  assert.deepEqual(request.currentAuthority.shot.continuity, before.authority.shot.continuity);
  assert.equal(result.verdicts.endState.endpointEvidence[0].label, 'C6');
  assert.ok(result.reviewedPlanExecution.coverage.some(item => item.requirement.kind === 'endpoint' && item.visualRequired));
  assert.match(f.calls[0].messages[0].content, /offscreenChangedActorIds records ledger changes, not a new final depiction duty/);
  assert.deepEqual({ authority, facts: f.facts }, before);
});

test('reviewed offscreen scope retains actual missed action, endpoint uncertainty and strict earlier-evidence rejection', async () => {
  for (const defectScope of ['window', 'endpoint']) {
    const f = await fixture('reviewed-production-plan'); f.args.semanticAuthority = directorTakeRequirementProjection(reviewedExitAuthority());
    endpointCast(f, ['observer'], []);
    const defect = failed(defectScope === 'window' ? 'The actual chronology never establishes the approved departure.'
      : 'The actual final frame does not establish the approved lake result.');
    f.controls.reply = () => { const value = scopedReply(); if (defectScope === 'endpoint') value.endState = { ...defect, evidenceRefs: [{ frameIndex: 5, factIndex: 0 }] }; return value; };
    f.controls.planExecution = (request, input) => planExecutionReply(input, item => defectScope === 'window' && item.kind === 'window-outcome' ? defect : null);
    const result = await inspectDirectorTakeBoundary(f.args);
    assert.equal(result.passed, false);
    assert.equal(result.checks[defectScope === 'window' ? 'planExecution' : 'endState'], false);
    assert.deepEqual(result.reviewInputDiagnostics.currentAuthority.boundaryRequirements.offscreenChangedActorIds, ['observer']);
  }
  const f = await fixture('reviewed-production-plan'), authority = directorTakeRequirementProjection(reviewedExitAuthority());
  const value = boundaryReply(scopedReply()); value.endState.evidenceRefs = [{ frameIndex: 0, factIndex: 0 }];
  assert.throws(() => normalizeDirectorTakeSemanticJudgment(value, undefined, authority, f.facts), { code: 'director_take_boundary_invalid' });
  const mislabeled = structuredClone(f.facts); mislabeled.frames[5].label = 'C5';
  assert.throws(() => normalizeDirectorTakeSemanticJudgment(boundaryReply(scopedReply()), undefined, authority, mislabeled), /C6 fact items/);
});

test('missing, stale or incomplete reviewed certification keeps the strict offscreen changed-result fallback', async () => {
  for (const mode of ['missing-certificate', 'stale-certificate', 'missing-timing']) {
    const f = await fixture('reviewed-production-plan'), authority = reviewedExitAuthority();
    const plan = authority.physicalRequirementAuthority.reviewedPlan;
    if (mode === 'missing-certificate') delete plan.scopeCertificate;
    else if (mode === 'stale-certificate') plan.scopeCertificate.inputFingerprint = 'e'.repeat(64);
    else plan.shot.timeline.segments = [];
    assert.equal(directorTakeReviewedTimedRequirementScope(authority), false);
    const raw = boundaryReply(reply()), before = structuredClone(authority);
    const result = normalizeDirectorTakeSemanticJudgment(raw, undefined, authority, f.facts);
    assert.equal(result.requiredEndVisibility.verdict, 'uncertain'); assert.equal(result.endState.verdict, 'uncertain');
    assert.deepEqual(raw, boundaryReply(reply())); assert.deepEqual(authority, before);
  }
});

test('reviewed execution binds every complete approved window, allocated cue and endpoint without rewriting source or staging', () => {
  const authority = scopedReviewedAuthority(), before = structuredClone(authority);
  const requirements = directorTakeReviewedPlanExecutionRequirements(authority), shot = before.physicalRequirementAuthority.reviewedPlan.shot;
  assert.deepEqual(requirements.map(item => item.kind), ['window-outcome', 'allocated-cue', 'endpoint']);
  assert.deepEqual(requirements[0].value, shot.timeline.segments[0], 'all actor actions/results, objects, camera, sound and dialogue stay exact');
  assert.deepEqual(requirements[1].value, shot.timeline.segments[0].sourceCues[0], 'allocated cue text and offsets stay exact');
  assert.equal(requirements[2].value.endState, shot.endState);
  assert.deepEqual(authority, before);
  const stale = structuredClone(authority); stale.physicalRequirementAuthority.reviewedPlan.scopeCertificate.inputFingerprint = 'f'.repeat(64);
  assert.deepEqual(directorTakeReviewedPlanExecutionRequirements(stale), [], 'an unbound or changed Plan cannot use reviewed execution scope');
});

test('a reviewed aggregate pass cannot hide a missing allocated event or contradicted final relation', async () => {
  for (const defectKind of ['allocated-cue', 'endpoint']) {
    const f = await fixture('reviewed-production-plan'); f.args.semanticAuthority = directorTakeRequirementProjection(scopedReviewedAuthority());
    f.controls.reply = scopedReply;
    f.controls.planExecution = (request, input) => planExecutionReply(input, item => item.kind === defectKind
      ? { verdict: defectKind === 'endpoint' ? 'failed' : 'uncertain',
        evidence: defectKind === 'endpoint' ? 'The final observed support relation contradicts the approved endpoint.' : 'The frozen observations do not establish the allocated event.',
        correction: 'Show the complete approved event and its resulting relation in the current timed window.' } : null);
    const original = structuredClone(f.facts), result = await inspectDirectorTakeBoundary(f.args);
    assert.equal(result.verdicts.causal_action.verdict, 'passed'); assert.equal(result.verdicts.endState.verdict, 'passed');
    assert.equal(result.checks.planExecution, false); assert.equal(result.passed, false);
    assert.equal(result.requiredChecks.includes('planExecution'), true); assert.equal(result.requiredChecks.includes('sourceCoverage'), false);
    assert.deepEqual(f.executionCalls.flatMap(call => parse(call).requirements),
      directorTakeReviewedPlanExecutionRequirements(f.args.semanticAuthority, f.facts), 'batching preserves every complete approved item exactly once');
    const failedRow = result.reviewedPlanExecution.coverage.find(row => row.requirement.kind === defectKind);
    assert.equal(failedRow.verdict, defectKind === 'endpoint' ? 'failed' : 'uncertain');
    const ref = failedRow.boundEvidence[0];
    assert.equal(ref.text, original.frames[ref.frameIndex].observedFacts[['scene', 'subjects', 'relations'][ref.factIndex]]);
    assert.deepEqual(f.facts, original, 'semantic comparison never rewrites blind facts to make them match');
    const packet = parse(f.executionCalls[0]);
    assert.deepEqual(f.executionCalls.flatMap(call => parse(call).requirements), directorTakeReviewedPlanExecutionRequirements(f.args.semanticAuthority, f.facts));
    assert.deepEqual(packet.currentAuthority.physicalRequirementAuthority.sourcePassage, f.args.semanticAuthority.physicalRequirementAuthority.sourcePassage);
    assert.match(f.executionCalls[0].messages[0].content, /Expected prose, source-role explanations and textual approval are never observed evidence/);
    assert.match(f.executionCalls[0].messages[0].content, /Never invent an anatomical checklist/);
  }
});

test('reviewed execution schema requires complete unique bound items and actual final evidence; raw nonvisual labels waive nothing', async () => {
  const f = await fixture('reviewed-production-plan'), authority = directorTakeRequirementProjection(scopedReviewedAuthority());
  const requirements = directorTakeReviewedPlanExecutionRequirements(authority, f.facts), input = { requirements }, valid = planExecutionReply(input);
  const schema = directorTakeReviewedPlanExecutionSchema(requirements);
  assert.doesNotThrow(() => normalizeDirectorTakeReviewedPlanExecution(valid, requirements, f.facts));
  const omitted = structuredClone(valid); delete omitted.requirementExecutions[`requirement_${requirements.at(-1).requirementIndex}`];
  assert.throws(() => validateLocalAiOutput(omitted, schema), { code: 'invalid-ai-output' });
  const duplicate = structuredClone(valid); duplicate.requirementExecutions.sourceCue_0 = structuredClone(duplicate.requirementExecutions.requirement_0);
  assert.throws(() => normalizeDirectorTakeReviewedPlanExecution(duplicate, requirements, f.facts), { code: 'director_take_boundary_invalid' });
  const early = structuredClone(valid);early.requirementExecutions[`requirement_${requirements.at(-1).requirementIndex}`].evidenceRefs = ['30'];
  assert.throws(() => normalizeDirectorTakeReviewedPlanExecution(early, requirements, f.facts), { code: 'director_take_boundary_invalid' });
  const nonvisual = structuredClone(valid);
  Object.assign(nonvisual.requirementExecutions.requirement_1, { requirementKind: 'nonvisual', support: 'nonvisual', verdict: 'not-assessed',
    expectedVisualResult: 'This mocked cue is sound-only context rather than a visible event.', observedVisualResult: 'Still frames cannot establish this sound-only content.',
    pairIndices: [], evidenceRefs: [], beforeEvidence: [], afterEvidence: [] });
  for (const item of requirements) {
    const waived = structuredClone(valid);
    Object.assign(waived.requirementExecutions[`requirement_${item.requirementIndex}`], nonvisual.requirementExecutions.requirement_1);
    assert.throws(() => normalizeDirectorTakeReviewedPlanExecution(waived, requirements, f.facts), { code: 'director_take_boundary_invalid' }, item.kind);
  }
  assert.equal(requirements.every(item => item.visualRequired), true);
});

test('only exact current pre-media source modality can exempt allocated audio/context cues; full windows and END remain visible', async () => {
  const f = await fixture('reviewed-production-plan'), value = reviewedAuthority();
  const texts = ['A visitor walks to the table. ', 'A bell rings. ', 'She remembers a distant childhood. ', 'A lamp lights as the bell rings.'];
  f.args.semanticAuthority = value;
  const cues = installLiteralCues(f, texts), plan = value.physicalRequirementAuthority.reviewedPlan;
  plan.shot.timeline.segments = structuredClone(value.shot.timedDirection.segments);
  plan.shot.action = texts.join('');
  plan.shot.timeline.segments[0].actors = [{ id: 'visitor', action: 'Walks to the table.' }];
  plan.sourceCoverage = { version: 1, scope: 'whole-story-plan-coverage', passed: true, inputFingerprint: 'd'.repeat(64) };
  const { reviewedPlan, ...physical } = value.physicalRequirementAuthority;
  plan.scopeCertificate = { version: 1, scope: 'current-reviewed-shot', shotId: plan.shot.id, reviewFingerprint: plan.reviewFingerprint,
    sourceCoverageFingerprint: plan.sourceCoverage.inputFingerprint, inputFingerprint: hash(JSON.stringify({ plan: structuredClone(plan), requirements: physical })) };
  assert.equal(directorTakeReviewedTimedRequirementScope(value), true);
  const input = directorTakeSourceModalityInput(directorTakeSourceCueCoverage(value), value.physicalRequirementAuthority.humanDirections);
  value.sourceModality = normalizeDirectorTakeSourceModality({ sourceModalities: cues.map(cue => ({ cueIndex: cue.index,
    modality: ['visual', 'audio', 'narrative-context', 'visual'][cue.index] })) }, input, f.args.comparisonModel);
  const before = structuredClone(value), requirements = directorTakeReviewedPlanExecutionRequirements(value, f.facts), valid = planExecutionReply({ requirements });
  for (const item of requirements.filter(item => !item.visualRequired)) {
    Object.assign(valid.requirementExecutions[`requirement_${item.requirementIndex}`], { requirementKind: 'nonvisual', support: 'nonvisual', verdict: 'not-assessed',
      expectedVisualResult: 'The exact source-only receipt binds this complete cue to nonvisual context.',
      observedVisualResult: 'Still frames do not prove this nonvisual content.', correction: '',
      pairIndices: [], evidenceRefs: [], beforeEvidence: [], afterEvidence: [] });
  }
  const rows = normalizeDirectorTakeReviewedPlanExecution(valid, requirements, f.facts);
  assert.deepEqual(rows.filter(row => !row.visualRequired).map(row => row.requirement.value.index), [1, 2]);
  assert.equal(rows.filter(row => row.requirement.kind !== 'allocated-cue').every(row => row.visualRequired), true);
  assert.equal(rows.find(row => row.requirement.value?.index === 3).visualRequired, true, 'mixed cue retains its whole visual content');
  for (const item of requirements.filter(item => item.visualRequired)) {
    const waived = structuredClone(valid), nonvisual = Object.values(valid.requirementExecutions).find(row => row.verdict === 'not-assessed');
    waived.requirementExecutions[`requirement_${item.requirementIndex}`] = { ...structuredClone(nonvisual) };
    assert.throws(() => normalizeDirectorTakeReviewedPlanExecution(waived, requirements, f.facts), { code: 'director_take_boundary_invalid' }, item.kind);
  }
  const stale = structuredClone(value); stale.sourceModality.inputFingerprint = '0'.repeat(64);
  assert.throws(() => directorTakeReviewedPlanExecutionRequirements(stale), { code: 'director_take_boundary_source_invalid' });
  const missing = structuredClone(value); delete missing.sourceModality;
  assert.equal(directorTakeReviewedPlanExecutionRequirements(missing).every(item => item.visualRequired), true, 'creative sourceRolePartition alone grants no exemption');
  assert.deepEqual(value, before, 'scope classification never mutates the approved staging/source');
});
function timestampAuthority(windows) {
  const value = scopedReviewedAuthority(), physical = value.physicalRequirementAuthority, plan = physical.reviewedPlan;
  delete plan.scopeCertificate;
  const template = plan.shot.timeline.segments[0];
  const segments = windows.map(([startSeconds, endSeconds], index) => ({ ...structuredClone(template), startSeconds, endSeconds,
    sourceCues: [{ ...structuredClone(template.sourceCues[0]), index: 42 + index, id: `original-cue-${42 + index}` }] }));
  plan.shot.timeline.segments = segments;
  value.shot.timedDirection.segments = structuredClone(segments);
  plan.shot.timedDirection.segments = structuredClone(segments);
  const { reviewedPlan, ...requirements } = physical;
  plan.scopeCertificate = { version: 1, scope: 'current-reviewed-shot', shotId: plan.shot.id, reviewFingerprint: plan.reviewFingerprint,
    sourceCoverageFingerprint: plan.sourceCoverage.inputFingerprint, inputFingerprint: hash(JSON.stringify({ plan: structuredClone(plan), requirements })) };
  assert.equal(directorTakeReviewedTimedRequirementScope(value), true);
  return value;
}

test('reviewed timestamp execution separates requirement identity and original cue identity and binds exact local samples', async () => {
  const f = await fixture('reviewed-production-plan'), authority = timestampAuthority([[0, 2], [2, 5], [5, 8], [8, 10]]);
  const requirements = directorTakeReviewedPlanExecutionRequirements(authority, f.facts), before = structuredClone({ authority, facts: f.facts });
  const windows = requirements.filter(item => item.kind === 'window-outcome');
  assert.deepEqual(windows.map(item => item.temporalEvidence.directFrameIndices), [[0, 1], [1, 2], [3, 4], [4, 5]]);
  assert.deepEqual(windows.map(item => item.temporalEvidence.contextFrameIndices), [[2], [0, 3], [2, 5], [3]]);
  assert.deepEqual(windows.map(item => item.temporalEvidence.directPairIndices), [[0], [], [], [2]]);
  assert.deepEqual(windows.map(item => item.temporalEvidence.contextPairIndices), [[], [0, 1], [1, 2], []]);
  const raw = planExecutionReply({ requirements });
  const rows = normalizeDirectorTakeReviewedPlanExecution(raw, requirements, f.facts);
  assert.deepEqual(rows.filter(row => row.requirement.kind === 'allocated-cue').map(row => row.sourceCueIndex), [42, 43, 44, 45]);
  assert.deepEqual(rows.map(row => row.requirementIndex), requirements.map(item => item.requirementIndex));
  assert.equal(rows.some(row => Object.hasOwn(row, 'cueIndex')), false);
  const misplaced = structuredClone(raw);
  Object.assign(misplaced.requirementExecutions.requirement_2, { evidenceRefs: ['40'] });
  assert.throws(() => normalizeDirectorTakeReviewedPlanExecution(misplaced, requirements, f.facts), { code: 'director_take_boundary_invalid' });
  const contextual = structuredClone(raw);
  Object.assign(contextual.requirementExecutions.requirement_2, { contextEvidenceRefs: ['30'], contextPairIndices: [1] });
  const row = normalizeDirectorTakeReviewedPlanExecution(contextual, requirements, f.facts)[2];
  assert.equal(row.boundContext[0].time, 6); assert.equal(row.boundEvidence[0].time, 2);
  assert.deepEqual(row.contextPairEvidence[0].labels, ['C3', 'C4']);
  contextual.requirementExecutions.requirement_2.contextEvidenceRefs = ['50'];
  assert.throws(() => normalizeDirectorTakeReviewedPlanExecution(contextual, requirements, f.facts), { code: 'director_take_boundary_invalid' });
  assert.deepEqual({ authority, facts: f.facts }, before);
});

test('reviewed events require chronological in-window proof while sparse unobserved windows stay uncertain', async () => {
  const f = await fixture('reviewed-production-plan'), authority = timestampAuthority([[0, 2], [.5, 1.5], [2, 10]]);
  f.facts.frames[0].observedFacts.relations = 'The gate is closed.';
  f.facts.frames[1].observedFacts.relations = 'The gate is now open.';
  const requirements = directorTakeReviewedPlanExecutionRequirements(authority, f.facts), raw = planExecutionReply({ requirements }, item =>
    !item.temporalEvidence.directFrameIndices.length ? { verdict: 'uncertain', evidence: 'No actual sampled frame falls within this approved interval.',
      correction: 'Observe this approved interval before asserting the required performance.' } : null);
  for (const item of requirements.filter(item => !item.temporalEvidence.directFrameIndices.length))
    Object.assign(raw.requirementExecutions[`requirement_${item.requirementIndex}`], { evidenceRefs: [] });
  Object.assign(raw.requirementExecutions.requirement_0, { requirementKind: 'event', evidenceRefs: [],
    beforeEvidence: [], afterEvidence: [], chronologicalEvidence: { beforeFrameIndex: 0, beforeFactIndices: [2], afterFrameIndex: 1, afterFactIndices: [2] } });
  const rows = normalizeDirectorTakeReviewedPlanExecution(raw, requirements, f.facts);
  assert.equal(rows[0].verdict, 'passed'); assert.equal(rows[2].verdict, 'uncertain');
  const outOfTime = structuredClone(raw); outOfTime.requirementExecutions.requirement_0.chronologicalEvidence.afterFrameIndex = 2;
  assert.throws(() => normalizeDirectorTakeReviewedPlanExecution(outOfTime, requirements, f.facts), { code: 'director_take_boundary_invalid' });
  for (const verdict of ['passed', 'failed']) {
    const invented = structuredClone(raw); Object.assign(invented.requirementExecutions.requirement_2,
      { verdict, support: verdict === 'passed' ? 'directly-observed' : 'contradicted', correction: verdict === 'passed' ? '' : 'Restore the intended action.' });
    assert.throws(() => normalizeDirectorTakeReviewedPlanExecution(invented, requirements, f.facts), { code: 'director_take_boundary_invalid' });
  }
});

test('native reviewed selectors cannot emit duplicate facts or overlapping event states and derive only cited frame metadata', async () => {
  const f = await fixture('reviewed-production-plan'), requirements = directorTakeReviewedPlanExecutionRequirements(timestampAuthority([[0, 10]]), f.facts);
  f.facts.frames.forEach((frame, index) => { frame.observedFacts.relations = `The marker occupies observed sampling position ${index}.`; });
  const original = structuredClone({ requirements, facts: f.facts }), schema = directorTakeReviewedPlanExecutionSchema(requirements);
  assert.ok(JSON.stringify(directorTakeReviewedPlanExecutionSchema(requirements.slice(0, 1))).length <= 16384,
    'the widest complete six-frame item fits the installed native schema cap before whole-item batching');
  for (let before = 0; before < 5; before++) for (let after = before + 1; after < 6; after++) {
    const raw = planExecutionReply({ requirements });
    Object.assign(raw.requirementExecutions.requirement_0, { requirementKind: 'event', evidenceRefs: [], beforeEvidence: [], afterEvidence: [],
      chronologicalEvidence: { beforeFrameIndex: before, beforeFactIndices: [0, 2], afterFrameIndex: after, afterFactIndices: [0, 2] } });
    validateLocalAiOutput(raw, schema);
    const normalized = normalizeDirectorTakeReviewedPlanExecution(raw, requirements, f.facts)[0];
    assert.deepEqual(normalized.frameIndices, [before, after]);
    assert.deepEqual(normalized.boundBefore.map(ref => [ref.frameIndex, ref.factIndex]), [[before, 0], [before, 2]]);
    assert.deepEqual(normalized.boundAfter.map(ref => [ref.frameIndex, ref.factIndex]), [[after, 0], [after, 2]]);
    assert.equal(Object.hasOwn(raw.requirementExecutions.requirement_0, 'frameIndices'), false);
  }
  const event = planExecutionReply({ requirements });
  Object.assign(event.requirementExecutions.requirement_0, { requirementKind: 'event', evidenceRefs: [], beforeEvidence: [], afterEvidence: [],
    chronologicalEvidence: { beforeFrameIndex: 0, beforeFactIndices: [2], afterFrameIndex: 1, afterFactIndices: [2] } });
  for (const mutate of [row => { row.pairIndices = [0, 0]; }, row => { row.evidenceRefs = ['00', '00']; },
    row => { row.chronologicalEvidence.beforeFactIndices = [2, 2]; }, row => { row.chronologicalEvidence.afterFrameIndex = 0; },
    row => { row.chronologicalEvidence.beforeFrameIndex = 2; }, row => { row.frameIndices = [0, 1, 1, 1, 1, 1]; }]) {
    const invalid = structuredClone(event); mutate(invalid.requirementExecutions.requirement_0);
    assert.throws(() => validateLocalAiOutput(invalid, schema), { code: 'invalid-ai-output' });
    assert.throws(() => normalizeDirectorTakeReviewedPlanExecution(invalid, requirements, f.facts), { code: 'director_take_boundary_invalid' });
  }
  assert.deepEqual({ requirements, facts: f.facts }, original, 'selection decoding cannot rewrite any authority or observed fact');
});

test('reviewed endpoint binds C6 direct proof while preserving C5 prior-result context and actual negative verdicts', async () => {
  const f = await fixture('reviewed-production-plan'), requirements = directorTakeReviewedPlanExecutionRequirements(timestampAuthority([[0, 10]]), f.facts);
  const raw = planExecutionReply({ requirements }, item => item.kind === 'endpoint' ? { verdict: 'failed',
    evidence: 'The actual final picture contradicts the approved endpoint.', correction: 'Show the approved final picture and resulting condition.' } : null);
  const key = `requirement_${requirements.at(-1).requirementIndex}`;
  Object.assign(raw.requirementExecutions[key], { contextEvidenceRefs: ['42'], contextPairIndices: [2] });
  const row = normalizeDirectorTakeReviewedPlanExecution(raw, requirements, f.facts).at(-1);
  assert.equal(row.verdict, 'failed'); assert.equal(row.boundEvidence[0].label, 'C6'); assert.equal(row.boundContext[0].label, 'C5');
  assert.equal(row.contextPairEvidence[0].pairIndex, 2);
  const unprovedFailure = structuredClone(raw);
  Object.assign(unprovedFailure.requirementExecutions[key], { evidenceRefs: [] });
  assert.throws(() => normalizeDirectorTakeReviewedPlanExecution(unprovedFailure, requirements, f.facts), { code: 'director_take_boundary_invalid' });
  const early = structuredClone(raw); early.requirementExecutions[key].evidenceRefs = ['42'];
  assert.throws(() => normalizeDirectorTakeReviewedPlanExecution(early, requirements, f.facts), { code: 'director_take_boundary_invalid' });
  const reservation = structuredClone(f.facts); reservation.frames.forEach(frame => frame.time = 9999.999);
  assert.throws(() => normalizeDirectorTakeReviewedPlanExecution(raw, requirements, reservation), { code: 'director_take_boundary_source_invalid' });
});

test('reviewed timestamp comparisons use owned displayed-trim origin without rewriting raw absolute observation times', async () => {
  const f = await fixture('reviewed-production-plan'), value = timestampAuthority([[0, 2], [2, 5], [5, 10]]);
  const original = structuredClone(f.facts), trimmed = structuredClone(f.facts);
  trimmed.frames.forEach(frame => frame.time += 7.25); trimmed.displayedTrim = { start: 7.25, end: 17.25 };
  const requirements = directorTakeReviewedPlanExecutionRequirements(value, trimmed), untrimmed = directorTakeReviewedPlanExecutionRequirements(value, original);
  assert.deepEqual(requirements.map(item => item.temporalEvidence.directFrameIndices), untrimmed.map(item => item.temporalEvidence.directFrameIndices));
  const raw = planExecutionReply({ requirements }), rows = normalizeDirectorTakeReviewedPlanExecution(raw, requirements, trimmed);
  assert.equal(rows[0].boundEvidence[0].time, 7.25);
  assert.equal(rows[0].requirement.temporalEvidence.sampleTimeOriginSeconds, 7.25);
  for (const displayedTrim of [{ start: -1, end: 17.25 }, { start: 7.25, end: 7.25 }, { start: 8, end: 17.25 }, { start: 7.25, end: Infinity }])
    assert.throws(() => directorTakeReviewedPlanExecutionRequirements(value, { ...trimmed, displayedTrim }), { code: 'director_take_boundary_source_invalid' });
  assert.deepEqual(f.facts, original);
});

test('reviewed execution formatting retry retains a negative item decision and all original out-of-time references', async () => {
  const f = await fixture('reviewed-production-plan'); f.args.semanticAuthority = timestampAuthority([[0, 2], [2, 10]]);
  f.controls.reply = scopedReply;
  f.controls.planExecution = (request, input) => {
    const raw = planExecutionReply(input);
    Object.assign(raw.requirementExecutions.requirement_0, { verdict: f.executionCalls.length === 1 ? 'failed' : 'passed',
      support: f.executionCalls.length === 1 ? 'contradicted' : 'directly-observed',
      correction: f.executionCalls.length === 1 ? 'Depict this approved event within its allocated interval.' : '',
      frameIndices: f.executionCalls.length === 1 ? [5] : [0], evidenceRefs: [String(f.executionCalls.length === 1 ? 5 : 0) + '2'] });
    return raw;
  };
  await assert.rejects(inspectDirectorTakeBoundary(f.args), error => /preserve the observed requirementExecutions.requirement_0 verdict failed/.test(error.message)
    && error.boundaryInspectionAttempts[0].raw.requirementExecutions.requirement_0.evidenceRefs[0] === '52');
  assert.equal(f.executionCalls.length, 2);
  assert.match(parse(f.executionCalls[1]).correction, /requirementExecutions.requirement_0=failed/);
});

test('only a bound reviewed timed Plan prevents a newly invented body checklist and owns timed camera progression', () => {
  for (const mode of ['reviewed-production-plan', 'continuity-locked']) {
    const authority = scopedReviewedAuthority(mode), before = structuredClone(authority), projected = directorTakeRequirementProjection(authority);
    assert.equal(directorTakeReviewedTimedRequirementScope(projected), true);
    assert.deepEqual(projected.shot.openingCamera, before.shot.camera); assert.equal(projected.shot.camera, undefined);
    assert.deepEqual(projected.cameraReviewAuthority.openingMovement, before.cameraReviewAuthority.movement);
    assert.equal(projected.cameraReviewAuthority.scope, 'opening-view'); assert.equal(projected.cameraReviewAuthority.movement, undefined);
    assert.deepEqual(projected.physicalRequirementAuthority, before.physicalRequirementAuthority, 'complete source, human and approved Plan stay exact');
    assert.deepEqual(authority, before); assert.deepEqual(directorTakeRequirementProjection(projected), projected, 'the shared scope is idempotent across both inspector contracts');
    const schema = directorTakeSemanticJudgmentSchema(false, projected), valid = boundaryReply(scopedReply());
    assert.doesNotThrow(() => validateLocalAiOutput(valid, schema));
    const invented = structuredClone(valid); invented.requiredEndVisibility.requiredBodyRegions = ['head', 'shoulders', 'torso', 'hands', 'hips', 'legs', 'feet'];
    assert.throws(() => validateLocalAiOutput(invented, schema), { code: 'invalid-ai-output' }, 'the model cannot manufacture an anatomical rejection gate');
    const earlier = structuredClone(valid); earlier.endState.evidenceRefs[0].frameIndex = 3;
    assert.throws(() => validateLocalAiOutput(earlier, schema), { code: 'invalid-ai-output' }, 'C4 cannot replace E LAST/C6 endpoint evidence');
    const strict = structuredClone(before); strict.physicalRequirementAuthority.reviewedPlan.scopeCertificate.inputFingerprint = 'f'.repeat(64);
    assert.equal(directorTakeReviewedTimedRequirementScope(strict), false); assert.strictEqual(directorTakeRequirementProjection(strict), strict);
    assert.equal(directorTakeSemanticJudgmentSchema(false, strict).$defs.endpointVerdict, undefined, 'unknown or stale provenance retains the strict original contract');
  }
});
test('scoped endpoint evidence binds exact final facts without approving hidden custody, missing actions or unresolved physical figures', async () => {
  for (const category of ['requiredEndVisibility', 'endState', 'causal_action', 'cast']) {
    const f = await fixture('reviewed-production-plan'); f.args.semanticAuthority = directorTakeRequirementProjection(scopedReviewedAuthority());
    f.facts.frames[5].observedFacts.relations = 'The required transferred object is hidden and its custody is not established.';
    f.facts.frames[5].facts = Object.values(f.facts.frames[5].observedFacts).join(' ');
    const defect = { verdict: 'uncertain', evidence: category === 'cast' ? 'C4 has an unresolved extra upright physical figure.'
      : 'The actual final frame does not establish the required visible current-shot result.', correction: 'Show the source-required result with concrete evidence.' };
    if (category === 'cast') f.args.visualInspection.verdicts.cast = defect;
    f.controls.reply = () => {
      const value = scopedReply();
      if (category === 'causal_action') value.sourceSemantics.causal_action = defect;
      else if (category !== 'cast') value[category] = { ...value[category], ...defect };
      return value;
    };
    const authorityBefore = structuredClone(f.args.semanticAuthority), factsBefore = structuredClone(f.facts), result = await inspectDirectorTakeBoundary(f.args);
    assert.equal(result.passed, false, category); assert.equal(result.checks[category], false); assert.equal(result.verdicts[category].verdict, 'uncertain');
    const bound = result.verdicts.requiredEndVisibility.endpointEvidence[0];
    assert.deepEqual(bound, { frameIndex: 5, factIndex: 2, label: 'C6', time: 10, scope: 'relations', text: factsBefore.frames[5].observedFacts.relations });
    assert.equal(result.rawJudgment.requiredEndVisibility.requiredBodyRegions.length, 0, 'empty checklist is not a passed decision');
    assert.deepEqual(result.reviewInputDiagnostics.currentAuthority, authorityBefore); assert.deepEqual(f.args.semanticAuthority, authorityBefore);
    assert.deepEqual(f.facts, factsBefore); assert.equal(f.calls.length, 1, 'real uncertainty receives no optimistic format retry');
    assert.match(f.calls[0].messages[0].content, /missing or hidden required results remain failed\/uncertain/);
    assert.match(f.calls[0].messages[0].content, /invent none/);
  }
});
test('reviewed Plan semantic scope retains every authored and observed fact while separating prior physical judgments', () => {
  for (const mode of ['reviewed-production-plan', 'continuity-locked']) {
    const original = { scope: 'current-shot-source-chronology', currentAuthority: reviewedAuthority(mode),
      observations: { first: { facts: 'The candidate has a visible unresolved object.' }, last: { facts: 'The end still has that unresolved object.' } },
      frameObservations: { frames: [{ facts: 'A frozen negative observed fact, not a desired state.' }], pairs: [{ evidence: 'Physical movement is not established.' }] },
      visualInspection: visual() };
    original.currentAuthority.approvedOpeningEvidence = { version: 3, observation: { facts: 'The actual approved opening retains the original object contact.' } };
    original.visualInspection.verdicts.identity = { ...failed('Canonical identity differs in the actual C4 sample.'), verdict: 'failed' };
    original.visualInspection.verdicts.cast = { ...failed('A separate visible figure is unresolved in the actual C3 sample.'), verdict: 'uncertain' };
    const before = structuredClone(original), projected = directorTakeSourceSemanticRequest(original);
    assert.deepEqual(projected.currentAuthority, before.currentAuthority, 'reviewed Plan staging, adjacent context, source, timing and physical data stay exact');
    assert.deepEqual(projected.observations, before.observations);
    assert.deepEqual(projected.frameObservations, before.frameObservations, 'negative observed facts are never removed with prior interpretations');
    assert.deepEqual(projected.visualInspection, { model: before.visualInspection.model,
      verdicts: { identity: before.visualInspection.verdicts.identity, cast: before.visualInspection.verdicts.cast } });
    assert.deepEqual(original, before, 'the full visual description and every prior physical verdict remain on the original receipt');
    projected.visualInspection.verdicts.identity.evidence = 'Mutating a language copy cannot rewrite independent evidence.';
    assert.deepEqual(original, before);
    const otherScope = { ...original, scope: 'current-shot-boundary' };
    assert.strictEqual(directorTakeSourceSemanticRequest(otherScope), otherScope, 'boundary-only and strict unreviewed callers retain the complete request');
  }
});

test('reviewed Plan semantic passes cannot erase failed or uncertain canonical gates and retain complete prior physical diagnostics', async () => {
  for (const mode of ['reviewed-production-plan', 'continuity-locked']) for (const category of ['identity', 'cast']) for (const verdict of ['failed', 'uncertain']) {
    const f = await fixture(mode); f.args.semanticAuthority = reviewedAuthority(mode);
    const defect = { ...failed('The independent canonical pixel comparison establishes a real unresolved defect.'), verdict };
    f.args.visualInspection.verdicts[category] = defect;
    const original = structuredClone(f.args.visualInspection), authorityBefore = structuredClone(f.args.semanticAuthority);
    const result = await inspectDirectorTakeBoundary(f.args), request = parse(f.calls[0]);
    assert.equal(result.passed, false); assert.equal(result.checks[category], false);
    assert.ok(result.requiredChecks.includes(category)); assert.deepEqual(result.verdicts[category], defect);
    assert.deepEqual(request.visualInspection, { model: original.model,
      verdicts: { identity: original.verdicts.identity, cast: original.verdicts.cast } });
    assert.deepEqual(result.reviewInputDiagnostics.visualInspection, original);
    assert.equal(result.reviewInputDiagnostics.visualInspection.verdicts.end_state.verdict, 'failed');
    assert.equal(result.reviewInputDiagnostics.visualInspection.verdicts.causal_action.verdict, 'failed');
    assert.deepEqual(result.reviewInputDiagnostics.currentAuthority, authorityBefore);
    assert.deepEqual(f.args.visualInspection, original); assert.deepEqual(f.args.semanticAuthority, authorityBefore);
    assert.deepEqual(request.frameObservations, { frames: f.facts.frames, pairs: f.facts.pairs });
    assert.deepEqual(result.sourceHashes.sampledFrames, f.facts.sourceHashes);
    assert.equal(f.executionCalls.length, 0);
  }
});

test('reviewed Plan preflight and actual semantic requests share scope while complete authority and canonical evidence remain bound', async () => {
  const f = await fixture('reviewed-production-plan'); f.args.semanticAuthority = reviewedAuthority();
  f.args.visualInspection.description = 'A fallible prior physical interpretation. '.repeat(4000);
  f.args.visualInspection.verdicts.end_state.evidence = 'A prior physical interpretation. '.repeat(4000);
  f.args.semanticAuthority.physicalRequirementAuthority.humanDirections.script += '\nExact authored tail 끝 stays required.';
  const before = structuredClone(f.args.visualInspection), options = { semanticAuthority: f.args.semanticAuthority,
    visualInspection: f.args.visualInspection, frameObservations: f.facts, comparisonModel: f.args.comparisonModel };
  assert.doesNotThrow(() => preflightDirectorTakeBoundary(f.args.model, f.args.project, f.args.shot, options));
  assert.equal(f.calls.length, 0, 'admission measures the same scoped packet without making an extra judgment');
  const result = await inspectDirectorTakeBoundary(f.args), request = parse(f.calls[0]);
  assert.deepEqual(request.visualInspection.verdicts, { identity: before.verdicts.identity, cast: before.verdicts.cast });
  assert.deepEqual(result.reviewInputDiagnostics.visualInspection, before);
  assert.equal(request.currentAuthority.physicalRequirementAuthority.humanDirections.script,
    f.args.semanticAuthority.physicalRequirementAuthority.humanDirections.script);
  f.args.visualInspection.verdicts.identity = failed('A changed exact independent canonical observation.');
  const changed = await inspectDirectorTakeBoundary(f.args);
  assert.notEqual(changed.inputFingerprint, result.inputFingerprint, 'canonical verdicts and full prior diagnostics remain receipt-bound');
  assert.equal(changed.passed, false);
  f.args.semanticAuthority.physicalRequirementAuthority.humanDirections.script = 'Complete human authority. '.repeat(4000);
  assert.throws(() => preflightDirectorTakeBoundary(f.args.model, f.args.project, f.args.shot, {
    ...options, semanticAuthority: f.args.semanticAuthority }), { code: 'director_take_inspection_context_too_large' },
  'scoping earlier interpretations never truncates authored authority to make a request fit');
});

test('reviewed Plan transport retains exact full current action and timing while full-film archives remain immutable', () => {
  const expected = reviewedAuthority(), original = structuredClone(expected), packet = unpackDirectorNarrativePlanFacts(directorTakeRequestTransport({ expected }));
  for (const field of ['action', 'startState', 'endState', 'continuity', 'timeline'])
    assert.deepEqual(packet.expected.physicalRequirementAuthority.reviewedPlan.shot[field], original.physicalRequirementAuthority.reviewedPlan.shot[field]);
  assert.deepEqual(packet.expected.physicalRequirementAuthority.reviewedPlan.sourceRange, original.physicalRequirementAuthority.reviewedPlan.sourceRange);
  assert.equal(Object.hasOwn(packet.expected.physicalRequirementAuthority.reviewedPlan, 'originalStory'), false);
  assert.equal(Object.hasOwn(packet.expected.physicalRequirementAuthority.reviewedPlan, 'productionScript'), false);
  assert.deepEqual(expected, original);
});

test('current certified QA overflow may reuse record keys losslessly while small and uncertified packets retain their shape', () => {
  const expected = scopedReviewedAuthority(), records = Array.from({ length: 65 }, (_, index) => ({
    reference: `P${index + 1}`, completeOriginalEvidencePath: `/shots/${index}/timeline/segments`,
    currentShotIdentifier: `shot-${index}`, exactUnknownEvidenceValue: { source: `Exact ordered source ${index}.\n  한글 지시.`,
      observed: [index, false, null] } }));
  const data = { expected, completeAuditEvidence: records, separateFinalWitness: structuredClone(records.at(-1)) }, before = structuredClone(data);
  const ordinary = directorTakeRequestTransport(data), largeBudget = directorTakeRequestTransport(data, { inputTokenBudget: 1000000 });
  assert.deepEqual(largeBudget, ordinary, 'ordinary calls keep their established packet shape');
  const overflow = directorTakeRequestTransport(data, { inputTokenBudget: 1 });
  assert.match(JSON.stringify(overflow), /"factRows"/); assert.ok(JSON.stringify(overflow).length < JSON.stringify(ordinary).length);
  assert.deepEqual(unpackDirectorNarrativePlanFacts(overflow), unpackDirectorNarrativePlanFacts(ordinary));
  assert.deepEqual(unpackDirectorNarrativePlanFacts(overflow).completeAuditEvidence, records);
  assert.deepEqual(unpackDirectorNarrativePlanFacts(overflow).separateFinalWitness, records.at(-1));
  assert.deepEqual(data, before);
  for (const mode of ['missing', 'stale']) {
    const strict = structuredClone(data), plan = strict.expected.physicalRequirementAuthority.reviewedPlan;
    if (mode === 'missing') delete plan.scopeCertificate; else plan.scopeCertificate.inputFingerprint = 'e'.repeat(64);
    assert.deepEqual(directorTakeRequestTransport(strict, { inputTokenBudget: 1 }), directorTakeRequestTransport(strict),
      'uncertified authority never opts into the scoped QA overflow codec');
  }
});

test('reviewed continuation packs the complete current shot without a new opening proof and fits the 16K reviewer', async () => {
  const f = await fixture('continuity-locked');
  const expected = reviewedAuthority('continuity-locked');
  const literal = 'Rain falls across the lake while gold light reflects beside the fixed stone arch. '.repeat(65)
    + '\nThe exact final source sentence remains intact. 끝의 문장도 그대로 둔다.';
  expected.shot.action = literal;
  expected.shot.startState = 'The quiet lake lies beneath the unchanged stone arch.';
  expected.shot.endState = 'Rain and gold reflections remain visible beside the same stone arch.';
  expected.physicalRequirementAuthority.currentAction = literal;
  expected.physicalRequirementAuthority.sourcePassage = { startOffset: 0, endOffset: literal.length, sourceText: literal };
  expected.physicalRequirementAuthority.humanDirections.script += '\nPreserve every final authored instruction. 마지막 지시.';
  expected.shot.timedDirection.segments[0].sourceCues = [{ index: 0, id: 'cue', startOffset: 0, endOffset: literal.length, text: literal }];
  const plan = expected.physicalRequirementAuthority.reviewedPlan;
  plan.sourceRange = structuredClone(expected.physicalRequirementAuthority.sourcePassage);
  plan.event.description = literal;
  plan.shot = { ...structuredClone(expected.shot), timeline: { duration: 10, segments: structuredClone(expected.shot.timedDirection.segments) } };
  const data = { currentAuthority: expected, frameObservations: f.facts, visualInspection: visual(), scope: 'current-shot-source-chronology' };
  const before = structuredClone(data), projected = structuredClone(data);
  delete projected.currentAuthority.physicalRequirementAuthority.reviewedPlan.originalStory;
  delete projected.currentAuthority.physicalRequirementAuthority.reviewedPlan.productionScript;
  delete projected.currentAuthority.physicalRequirementAuthority.reviewedPlan.shot.timedDirection;
  const packet = directorTakeRequestTransport(data), decoded = unpackDirectorNarrativePlanFacts(packet);
  assert.equal(packet.packing, 'director-exact-strings-v1');
  assert.ok(JSON.stringify(projected).length / 3 > 16384, 'the unshared current-shot packet alone exceeds the reviewer context');
  assert.deepEqual(decoded, projected, 'all retained authored/state/source/timing/pixel data reconstruct exactly');
  assert.deepEqual(decoded.frameObservations.frames.map(row => row.observedFacts), f.facts.frames.map(row => row.observedFacts));
  assert.equal(decoded.currentAuthority.physicalRequirementAuthority.humanDirections.script, before.currentAuthority.physicalRequirementAuthority.humanDirections.script);
  assert.deepEqual(data, before, 'packing never mutates saved authoring or immutable proof');
  assert.doesNotThrow(() => preflightDirectorTakeBoundary(f.args.model, f.args.project, f.args.shot, {
    semanticAuthority: expected, comparisonModel: f.args.comparisonModel, frameObservations: f.facts, visualInspection: visual(),
  }), 'the complete packed continuation, schema and output reservation fit the selected 16K reviewer');
  assert.equal(f.calls.length, 0); assert.equal(f.executionCalls.length, 0);
});

test('source-modality transport shares exact scoped source facts while unrelated strict inputs remain plain', () => {
  const expected = authority('continuity-locked');
  expected.sourceModality = { version: 1, inputFingerprint: hash(source), model: { id: 'reviewer' }, scope: 'source-only', passed: false,
    sourceModalities: [{ cueIndex: 0, visualRequired: true, spans: [{ text: source, modality: 'visual' }] }],
    attempts: [{ raw: 'Private classification diagnostics.' }] };
  const data = { expected, sourceCopy: source, observedFacts: { scene: 'The still night lake is visible.', subjects: 'No living figures are visible.', relations: 'Gold reflections remain beside the same fixed arch.' } };
  const before = structuredClone(data), projected = structuredClone(data); delete projected.expected.sourceModality.attempts;
  const packet = directorTakeRequestTransport(data);
  assert.equal(packet.packing, 'director-exact-strings-v1');
  assert.deepEqual(unpackDirectorNarrativePlanFacts(packet), projected);
  assert.deepEqual(data, before);
  const strict = { expected: authority('continuity-locked'), sourceCopy: source };
  assert.strictEqual(directorTakeRequestTransport(strict), strict, 'no new envelope is applied outside the existing projection scopes');
});
for (const mode of ['reviewed-production-plan', 'inherited-same-set']) test(`reviewed ${mode} pixel QA keeps action and continuity required without a second source-only cue reinterpretation`, async () => {
  const f = await fixture(mode); f.args.semanticAuthority = reviewedAuthority(mode);
  f.controls.reply = () => { const result = reply(); result.sourceSemantics.causal_action = failed('Actual frames do not establish the approved action result.'); return result; };
  const result = await inspectDirectorTakeBoundary(f.args), data = parse(f.calls[0]);
  assert.equal(f.executionCalls.length, 0); assert.equal(result.passed, false);
  assert.equal(result.checks.causal_action, false); assert.equal(result.requiredChecks.includes('causal_action'), true);
  assert.equal(result.requiredChecks.includes('transition'), true); assert.equal(result.requiredChecks.includes('camera'), true);
  assert.equal(result.requiredChecks.includes('sourceCoverage'), false); assert.equal(Object.hasOwn(result.checks, 'sourceCoverage'), false);
  assert.deepEqual(result.sourceCoverageApplicability, { applicable: false, reason: 'current-reviewed-timed-plan-is-production-target' });
  assert.equal(result.role, 'reviewed-plan-chronology-reviewer');
  assert.deepEqual(data.currentAuthority.shot.timedDirection, f.args.semanticAuthority.shot.timedDirection);
  assert.match(f.calls[0].messages[0].content, /fully reviewed production Plan/);
});

test('source, manual and inherited boundary review uses grounded requests and only stamps fresh judgment diagnostics', async () => {
  for (const mode of ['source-grounded-new-set', 'manual-story', 'inherited-same-set']) {
    const f = await fixture(mode), before = structuredClone(f.facts);
    f.facts.attempts = [{ labels: ['C1', 'C2'], attempts: [{ attempt: 1, raw: { historical: 'Previously observed pixels.' } }] }];
    const historical = structuredClone(f.facts.attempts), result = await inspectDirectorTakeBoundary(f.args);
    assert.equal(f.calls.length, 1); assert.equal(f.calls[0].samplingProfile, 'grounded');
    assert.deepEqual(f.facts.attempts, historical, 'A reused observation is never relabelled with the new sampler.');
    assert.deepEqual(result.observationAttempts, []);
    assert.ok(result.judgmentAttempts.every(attempt => attempt.samplingProfile === 'grounded'));
    assert.deepEqual(f.facts.frames, before.frames); assert.deepEqual(f.facts.pairs, before.pairs);
  }
});

const requiredRegionSchemas = schema => schema.$defs.requiredVisibility.oneOf.map(branch => branch.properties.requiredBodyRegions);
function endpointCast(f, startIds, endIds) {
  f.args.semanticAuthority.boundaryRequirements.castTiming = { wholeShotIds: [...new Set([...startIds, ...endIds])], startIds, endIds,
    physicalStartIds: [...startIds], physicalEndIds: [...endIds] };
  for (const [index, ids] of [[0, startIds], [5, endIds]]) if (ids.length) {
    Object.assign(f.facts.frames[index], { subjectCount: ids.length, framing: 'head-and-shoulders',
      bodyRegions: Object.fromEntries(Object.keys(f.facts.frames[index].bodyRegions).map(region => [region, region === 'head' ? 'visible' : 'outside-frame'])),
      observedFacts: { scene: 'The same lake remains visible.', subjects: 'One living subject is visible with its head in frame.', relations: 'Its hands and lower body are outside the frame.' } });
    f.facts.frames[index].facts = Object.values(f.facts.frames[index].observedFacts).join(' ');
  }
}

test('chronology review scopes a middle cast defect separately from the actual final state and timed camera', async () => {
  // Mocked provider judgments prove transport/category separation, not pixels.
  for (const mode of ['source-grounded-new-set', 'reviewed-production-plan', 'continuity-locked']) {
    const f = await fixture(mode);
    if (mode !== 'source-grounded-new-set') f.args.semanticAuthority = reviewedAuthority(mode);
    const target = f.args.semanticAuthority, action = 'Mara studies a portrait of her earlier self on a framed wall display.';
    target.cast = [{ id: 'visitor', name: 'Mara', appearance: 'Short dark hair and a gray coat' }];
    target.shot.action = action; target.physicalRequirementAuthority.currentAction = action;
    target.physicalRequirementAuthority.sourcePassage = { startOffset: 0, endOffset: action.length, sourceText: action };
    target.shot.camera = { movement: 'static' };
    target.shot.timedDirection.segments = [[0, 2, 'static'], [2, 5, 'pan-left'], [5, 8, 'static'], [8, 10, 'static']].map(([startSeconds, endSeconds, movement], index) => ({
      startSeconds, endSeconds, sourceCues: index ? [] : [{ index: 0, id: 'cue', startOffset: 0, endOffset: action.length, text: action }],
      camera: { movement }, sound: { ambience: 'Quiet room' }, dialogue: [],
    }));
    if (target.physicalRequirementAuthority.reviewedPlan) {
      target.physicalRequirementAuthority.reviewedPlan.sourceRange = structuredClone(target.physicalRequirementAuthority.sourcePassage);
      target.physicalRequirementAuthority.reviewedPlan.shot = { ...structuredClone(target.shot), timeline: { duration: 10, segments: structuredClone(target.shot.timedDirection.segments) } };
    }
    endpointCast(f, ['visitor'], ['visitor']);
    f.facts.frames[3] = directorFrozenTypedFrameFixture({ ...f.facts.frames[3], subjectCount: 2,
      facts: { scene: 'The same room and display remain visible.', subjects: 'Two upright figures are visible in this middle sample.',
        relations: 'The second figure has no established relation to the framed display.' } });
    const defect = { verdict: 'uncertain', evidence: 'C4 contains an unresolved second figure outside the display.',
      correction: 'Establish the authored portrait visibly without an unexplained physical participant.' };
    f.args.visualInspection.verdicts.cast = defect;
    f.controls.reply = () => { const value = reply(); value.endState = passed('C6 shows Mara alone by the unchanged display.');
      value.requiredEndVisibility = { ...passed('The actual final C6 result is visible.'), requiredBodyRegions: [] };
      value.camera = failed('The middle pair stays static instead of the required timed pan.'); return value; };
    const before = structuredClone({ target, facts: f.facts, visual: f.args.visualInspection }), result = await inspectDirectorTakeBoundary(f.args), call = f.calls[0], data = parse(call);
    assert.match(call.messages[0].content, /Distinguish physical participants from source-authored reflections/);
    assert.match(call.messages[0].content, /source wording alone is not pixel proof/);
    assert.match(call.messages[0].content, /endState\/end_state and requiredEndVisibility judge E LAST\/C6 from final evidence/);
    assert.match(call.messages[0].content, /Interior cast\/action\/transition defects fail the endpoint only if persistent there/);
    assert.match(call.messages[0].content, /timedDirection\/timeline segments own camera progression/);
    assert.equal(data.currentAuthority.physicalRequirementAuthority.currentAction, action);
    assert.deepEqual(data.currentAuthority.shot.timedDirection, before.target.shot.timedDirection);
    assert.deepEqual(data.frameObservations.frames.map(frame => frame.subjectCount), [1, 0, 0, 2, 0, 1]);
    assert.deepEqual(data.frameObservations, { frames: before.facts.frames, pairs: before.facts.pairs });
    assert.equal(result.checks.endState, true); assert.equal(result.checks.requiredEndVisibility, true);
    assert.equal(result.checks.cast, false); assert.deepEqual(result.verdicts.cast, defect);
    assert.equal(result.checks.camera, false); assert.equal(result.passed, false);
    assert.ok(result.issues.some(issue => issue.code === 'cast')); assert.ok(result.issues.some(issue => issue.code === 'camera'));
    assert.deepEqual({ target, facts: f.facts, visual: f.args.visualInspection }, before);
  }
});

test('an actor-free current END requests exactly empty body requirements without weakening complete source scene results', async () => {
  for (const startIds of [[], ['visitor']]) {
    const f = await fixture(); endpointCast(f, startIds, []);
    const before = structuredClone(f.args.semanticAuthority);
    f.controls.reply = () => {
      const request = f.calls.at(-1), data = parse(request);
      assert.deepEqual(data.currentAuthority.boundaryRequirements.castTiming.endIds, []);
      for (const regions of requiredRegionSchemas(request.schema)) assert.equal(regions.maxItems, 0);
      assert.deepEqual(request.schema, directorTakeSemanticJudgmentSchema(false, before));
      assert.match(request.messages[0].content, /Current camera-visible END cast is empty: requiredBodyRegions must be \[\]/);
      assert.match(request.messages[0].content, /missing or unverifiable results remain failed or uncertain/);
      assert.equal(data.currentAuthority.physicalRequirementAuthority.currentAction, source);
      assert.deepEqual(data.currentAuthority.physicalRequirementAuthority.humanDirections, human);
      const invalid = reply(); invalid.requiredEndVisibility.requiredBodyRegions = ['legs', 'torso', 'head'];
      assert.throws(() => validateLocalAiOutput(invalid, request.schema), { code: 'invalid-ai-output' });
      return reply();
    };
    const result = await inspectDirectorTakeBoundary(f.args);
    assert.equal(result.passed, true, 'Synthetic source verdicts test applicability; no native pixels are approved here.');
    assert.deepEqual(result.rawJudgment.requiredEndVisibility.requiredBodyRegions, []);
    assert.equal(result.verdicts.requiredEndVisibility.verdict, 'passed');
    assert.deepEqual(result.rawJudgment, boundaryReply(reply())); assert.equal(f.calls.length, 1);
    assert.deepEqual(f.args.semanticAuthority, before);
  }
  const f = await fixture(), defect = failed('The final lake lacks the source-required golden reflection.'), before = structuredClone(f.args.semanticAuthority);
  f.controls.reply = () => ({ ...reply(), endState: defect });
  const result = await inspectDirectorTakeBoundary(f.args);
  assert.deepEqual(result.rawJudgment.requiredEndVisibility.requiredBodyRegions, []);
  assert.equal(result.passed, false); assert.deepEqual(result.verdicts.endState, defect);
  assert.equal(result.repairPrompt, defect.correction); assert.deepEqual(f.args.semanticAuthority, before);
});

test('a visible ending actor retains anatomical evidence requirements for entrances, strict actors and missing pixels', async () => {
  for (const [mode, startIds] of [['source-grounded-new-set', []], ['source-grounded-new-set', ['visitor']],
    ['planned-contract-required', ['visitor']], ['continuity-locked', ['visitor']]]) {
    const f = await fixture(mode); endpointCast(f, startIds, ['visitor']);
    f.controls.reply = () => {
      const request = f.calls.at(-1);
      for (const regions of requiredRegionSchemas(request.schema)) assert.equal(regions.maxItems, 7);
      assert.doesNotMatch(request.messages[0].content, /Current camera-visible END cast is empty/);
      const value = reply(); value.requiredEndVisibility.requiredBodyRegions = ['hands'];
      validateLocalAiOutput(boundaryReply(value), request.schema); return value;
    };
    const result = await inspectDirectorTakeBoundary(f.args);
    assert.equal(result.rawJudgment.requiredEndVisibility.verdict, 'passed');
    assert.deepEqual(result.rawJudgment.requiredEndVisibility.requiredBodyRegions, ['hands']);
    assert.equal(result.verdicts.requiredEndVisibility.verdict, 'uncertain');
    assert.equal(result.verdicts.endState.verdict, 'uncertain'); assert.equal(result.passed, false);
    assert.equal(f.calls.length, 1, 'A genuine missing required region is a negative result, not an optimistic formatting retry.');
  }
  const f = await fixture(); endpointCast(f, [], ['visitor']);
  Object.assign(f.facts.frames[5], structuredClone(f.facts.frames[4]), { label: 'C6', time: 10 });
  f.controls.reply = () => { const value = reply(); value.requiredEndVisibility.requiredBodyRegions = ['head']; return value; };
  const result = await inspectDirectorTakeBoundary(f.args);
  for (const regions of requiredRegionSchemas(f.calls[0].schema)) assert.equal(regions.maxItems, 7, 'Observed absence cannot erase the authored visible ending actor.');
  assert.equal(result.observations.last.subjectCount, 0); assert.equal(result.passed, false);
  assert.equal(result.verdicts.requiredEndVisibility.verdict, 'uncertain');
});

test('empty ending applicability preserves raw uncertainty and negative same-pixel metadata retries', async () => {
  const f = await fixture(), uncertain = { verdict: 'uncertain', evidence: 'The final scene facts cannot establish the required source-owned reflection.',
    correction: 'Make the required reflection visible in the final lake view.' };
  f.controls.reply = () => ({ ...reply(), requiredEndVisibility: { ...uncertain,
    requiredBodyRegions: f.calls.length === 1 ? ['head'] : [] }, endState: uncertain });
  const result = await inspectDirectorTakeBoundary(f.args);
  assert.equal(result.passed, false); assert.equal(result.verdicts.requiredEndVisibility.verdict, 'uncertain');
  assert.deepEqual(result.rawJudgment.requiredEndVisibility, { ...uncertain, requiredBodyRegions: [] });
  assert.equal(f.calls.length, 2); assert.equal(result.judgmentAttempts.length, 2);
  assert.ok(f.calls.every(request => request.samplingProfile === 'grounded'));
  assert.ok(result.judgmentAttempts.every(attempt => attempt.samplingProfile === 'grounded'));
  assert.deepEqual(result.judgmentAttempts[0].raw.requiredEndVisibility, { ...uncertain, requiredBodyRegions: ['head'] });
  assert.match(f.calls[1].messages[0].content, /requiredBodyRegions must be \[\]/);
  assert.match(parse(f.calls[1]).correction, /requiredEndVisibility=uncertain/);
  assert.deepEqual(parse(f.calls[0]).frameObservations, parse(f.calls[1]).frameObservations);
  const g = await fixture(); g.controls.reply = () => {
    const value = reply();
    if (g.calls.length === 1) value.requiredEndVisibility = { ...uncertain, requiredBodyRegions: ['head'] };
    return value;
  };
  await assert.rejects(inspectDirectorTakeBoundary(g.args), error => error.code === 'director_take_boundary_invalid'
    && /preserve the observed requiredEndVisibility verdict uncertain/.test(error.message)
    && error.boundaryInspectionAttempts.length === 2);
});

test('unknown or manually authored ending visibility retains the original anatomical schema', async () => {
  for (const mode of ['planned-contract-required', 'continuity-locked']) {
    const f = await fixture(mode);
    // These legacy/strict rows have no current explicit camera visibility
    // binding; an empty physical ledger is not an actor-free camera proof.
    f.args.semanticAuthority.shot.authoredPrompt = 'Keep the authored actor result and visible hands at the ending.';
    const result = await inspectDirectorTakeBoundary(f.args);
    for (const regions of requiredRegionSchemas(f.calls[0].schema)) assert.equal(regions.maxItems, 7);
    assert.equal(result.rawJudgment.requiredEndVisibility.verdict, 'passed');
  }
  const f = await fixture(); delete f.args.semanticAuthority.boundaryRequirements.castTiming;
  await inspectDirectorTakeBoundary(f.args);
  for (const regions of requiredRegionSchemas(f.calls[0].schema)) assert.equal(regions.maxItems, 7);
});

test('source-semantic projection retains exact source/human/opening/camera while separating automatic and prior physical interpretations', () => {
  const original = { scope: 'current-shot-source-chronology', currentAuthority: authority(), visualInspection: visual(),
    observations: { facts: 'Actual frozen pixel facts' }, frameObservations: { frames: [{ facts: 'Exact chronological facts' }] } };
  original.currentAuthority.approvedOpeningEvidence = { version: 3, sourceId: 'opening', sourceHash: hash('opening'),
    actorStates: [{ id: 'visible', evidence: 'Exact visible figure beside the gold reflection.', reason: 'Archived source comparison.', verdict: 'matches' }],
    independentCandidateInventory: { items: [{ facts: 'Exact visible gold reflection, 밤.' }] },
    intentReview: { version: 1, status: 'complete', passed: true, receiptDigest: hash('archived full receipt'), model: { id: 'reviewer' },
      reason: 'Archived interpretation is not an actual pixel fact.', input: { originalInspection: { fullRaw: 'Archived complete diagnostics.' } } } };
  const before = structuredClone(original), projected = directorTakeSourceSemanticRequest(original);
  assert.deepEqual(original, before);
  assert.equal(projected.currentAuthority.physicalRequirementAuthority.currentAction, source);
  assert.deepEqual(projected.currentAuthority.physicalRequirementAuthority.sourcePassage, before.currentAuthority.physicalRequirementAuthority.sourcePassage);
  assert.deepEqual(projected.currentAuthority.physicalRequirementAuthority.humanDirections, human);
  assert.deepEqual(projected.currentAuthority.approvedOpeningEvidence, original.currentAuthority.approvedOpeningEvidence);
  const language = directorTakeOpeningEvidenceLanguageProjection(projected.currentAuthority.approvedOpeningEvidence);
  assert.equal(language.actorStates[0].evidence, original.currentAuthority.approvedOpeningEvidence.actorStates[0].evidence);
  assert.equal(Object.hasOwn(language.actorStates[0], 'reason'), false);
  assert.deepEqual(language.intentReview, { version: 1, status: 'complete', passed: true,
    receiptDigest: original.currentAuthority.approvedOpeningEvidence.intentReview.receiptDigest, modelId: 'reviewer' });
  assert.equal(Object.hasOwn(original.currentAuthority.approvedOpeningEvidence.intentReview, 'input'), true,
    'This projection fixture is not an approval; complete historical input remains unchanged in its diagnostic record.');
  assert.deepEqual(projected.currentAuthority.cameraReviewAuthority, original.currentAuthority.cameraReviewAuthority);
  assert.deepEqual(projected.currentAuthority.physicalRequirementAuthority.currentFirstFrame.firstPicture, original.currentAuthority.physicalRequirementAuthority.currentFirstFrame.firstPicture);
  assert.deepEqual(projected.frameObservations, original.frameObservations);
  assert.deepEqual(projected.visualInspection.verdicts, { identity: visual().verdicts.identity, cast: visual().verdicts.cast });
  assert.equal(projected.visualInspection.description, undefined);
  assert.equal(projected.currentAuthority.stagingProposal, undefined);
  assert.equal(projected.currentAuthority.physicalRequirementAuthority.proposedWorldOpening, undefined);
  assert.equal(projected.currentAuthority.nextShot, undefined);
  assert.equal(projected.currentAuthority.physicalRequirementAuthority.currentFirstFrame.actors[0].physicalStart, undefined);
  assert.deepEqual(projected.currentAuthority.shot.timedDirection.segments[0].sourceCues, original.currentAuthority.shot.timedDirection.segments[0].sourceCues);
});

test('one selected text call sees frozen facts and canonical gates while the full rejected closing interpretation remains diagnostic', async () => {
  const f = await fixture(), before = structuredClone(f.args.semanticAuthority), visualBefore = structuredClone(f.args.visualInspection);
  const result = await inspectDirectorTakeBoundary(f.args), request = parse(f.calls[0]);
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0].modelId, 'reviewer');
  assert.equal(typeof f.calls[0].messages[1].content, 'string');
  assert.deepEqual(request.frameObservations, { frames: f.facts.frames, pairs: f.facts.pairs });
  assert.deepEqual(request.visualInspection.verdicts, { identity: visualBefore.verdicts.identity, cast: visualBefore.verdicts.cast });
  assert.equal(request.currentAuthority.finalShot, false);
  assert.equal(f.calls[0].schema.properties.sourceSemantics.properties.ending, undefined);
  assert.match(f.calls[0].messages[0].content, /persistent source-established conditions plus the results of events owned by this current shot/);
  assert.match(f.calls[0].messages[0].content, /does not require film closure/);
  assert.deepEqual(result.reviewInputDiagnostics.currentAuthority, before);
  assert.deepEqual(result.reviewInputDiagnostics.visualInspection, visualBefore);
  assert.equal(result.reviewInputDiagnostics.visualInspection.verdicts.end_state.verdict, 'failed');
  assert.deepEqual(result.rawJudgment, boundaryReply(reply()));
  assert.equal(result.passed, true, 'explicit mocked source verdict only; no native pixel approval is asserted');
  assert.deepEqual(f.args.semanticAuthority, before);
});

test('failed and uncertain canonical identity/cast stay hard even with positive source judgments', async () => {
  for (const category of ['identity', 'cast']) for (const verdict of ['failed', 'uncertain']) {
    const f = await fixture(), defect = { ...failed('The canonical reference identity or required cast is not established.'), verdict };
    f.args.visualInspection.verdicts[category] = defect;
    const result = await inspectDirectorTakeBoundary(f.args);
    assert.equal(result.passed, false); assert.equal(result.checks[category], false);
    assert.deepEqual(result.verdicts[category], defect);
    assert.deepEqual(parse(f.calls[0]).visualInspection.verdicts[category], defect);
    assert.deepEqual(result.reviewInputDiagnostics.visualInspection.verdicts[category], defect);
  }
});

test('independent current source condition/event failures still reject without an optimistic retry', async () => {
  for (const category of ['endState', 'causal_action', 'transition']) {
    const f = await fixture(), defect = failed('The frozen current frames contradict the exact source-owned required scene or event result.');
    f.controls.reply = () => { const value = reply(); if (category === 'endState') value.endState = defect; else value.sourceSemantics[category] = defect; return value; };
    const result = await inspectDirectorTakeBoundary(f.args);
    assert.equal(result.passed, false); assert.deepEqual(result.verdicts[category], defect);
    assert.equal(f.calls.length, 1); assert.equal(result.repairPrompt, defect.correction);
  }
});

test('strict manual and inherited comparison keeps the complete original authority and visual interpretations', async () => {
  for (const mode of ['planned-contract-required', 'continuity-locked']) {
    const f = await fixture(mode), original = { scope: 'current-shot-source-chronology', currentAuthority: f.args.semanticAuthority, visualInspection: f.args.visualInspection };
    assert.equal(directorTakeSourceSemanticRequest(original), original);
    const result = await inspectDirectorTakeBoundary(f.args), request = parse(f.calls[0]);
    assert.deepEqual(request.currentAuthority, f.args.semanticAuthority);
    assert.deepEqual(request.visualInspection, f.args.visualInspection);
    assert.equal(result.reviewInputDiagnostics, undefined);
  }
});

test('actual and preflight share the bounded isolation, preserve full human tails, and retain source/model binding', async () => {
  const f = await fixture();
  f.args.visualInspection.description = 'Fallible interpretation. '.repeat(4000);
  f.args.semanticAuthority.stagingProposal.large = 'Automatic proposal. '.repeat(4000);
  f.args.semanticAuthority.physicalRequirementAuthority.humanDirections.script += 'Exact authored tail 끝.';
  const options = { semanticAuthority: f.args.semanticAuthority, visualInspection: f.args.visualInspection,
    frameObservations: f.facts, comparisonModel: f.args.comparisonModel };
  assert.doesNotThrow(() => preflightDirectorTakeBoundary(f.args.model, f.args.project, f.args.shot, options));
  const result = await inspectDirectorTakeBoundary(f.args), request = parse(f.calls[0]);
  assert.equal(request.currentAuthority.physicalRequirementAuthority.humanDirections.script, f.args.semanticAuthority.physicalRequirementAuthority.humanDirections.script);
  assert.equal(result.model.id, 'reviewer'); assert.deepEqual(result.sourceHashes.sampledFrames, f.facts.sourceHashes);
  const g = await fixture(), originalModelResult = await inspectDirectorTakeBoundary(g.args);
  g.args.comparisonModel.id = 'other-exact-selected-reviewer';
  const changedModel = await inspectDirectorTakeBoundary(g.args); assert.notEqual(changedModel.inputFingerprint, originalModelResult.inputFingerprint);
  assert.deepEqual(changedModel.reviewInputDiagnostics, originalModelResult.reviewInputDiagnostics);
  const h = await fixture(); h.args.frameObservations.sourceHashes[0].sha256 = hash('different image');
  await assert.rejects(inspectDirectorTakeBoundary(h.args), { code: 'director_take_boundary_source_invalid', statusCode: 409 });
  assert.equal(h.calls.length, 0);
  const forged = await fixture(); forged.args.approvedOpeningEvidence = { version: 2, sourceId: 'unbound', sourceHash: hash('unbound') };
  await assert.rejects(inspectDirectorTakeBoundary(forged.args), { code: 'director_take_boundary_source_invalid', statusCode: 409 });
  assert.equal(forged.calls.length, 0);
  const oversized = await fixture(); oversized.args.semanticAuthority.physicalRequirementAuthority.humanDirections.script = 'Complete human authority. '.repeat(4000);
  assert.throws(() => preflightDirectorTakeBoundary(oversized.args.model, oversized.args.project, oversized.args.shot,
    { ...options, semanticAuthority: oversized.args.semanticAuthority }), { code: 'director_take_inspection_context_too_large' });
});

function installLiteralCues(f, texts) {
  const literal = texts.join(''), segments = f.args.semanticAuthority.shot.timedDirection.segments;
  let offset = 0;
  const cues = texts.map((text, index) => { const cue = { index, startOffset: offset, endOffset: offset + text.length, text }; offset += text.length; return cue; });
  segments[0].sourceCues = cues;
  segments[0].sourceSequence = cues.map(cue => ({ kind: 'cue', index: cue.index }));
  // This fallible role intentionally cannot select which literal cues are checked.
  segments[0].sourceRolePartition = { cues: cues.map(cue => ({ index: cue.index, role: 'established-condition' })) };
  f.args.semanticAuthority.physicalRequirementAuthority.sourcePassage = { startOffset: 0, endOffset: literal.length, sourceText: literal };
  f.args.semanticAuthority.physicalRequirementAuthority.currentAction = literal;
  f.args.semanticAuthority.shot.action = literal;
  return cues;
}
const cueDecision = (cue, verdict = 'passed') => ({ cueIndex: cue.index,
  ...(verdict === 'passed' ? passed('The bound actual frozen facts support this complete allocated source cue.')
    : { ...failed('The actual samples do not establish this source-owned change through time.'), verdict }),
  frameIndices: [0, 5], pairIndices: [0, 1, 2] });

test('every complete literal cue receives its exact index/ID and unchanged actual temporal evidence, regardless of role', async () => {
  const f = await fixture(), cues = installLiteralCues(f, ['EXT. PLACE - DAY\n', 'A light descends below a fixed ridge. ', 'A traveler remains on the bridge.']);
  const before = structuredClone(f.args.semanticAuthority), factsBefore = structuredClone(f.facts);
  f.controls.reply = () => ({ ...reply(), sourceCoverage: cues.map(cue => cueDecision(cue)) });
  const result = await inspectDirectorTakeBoundary(f.args), data = parse(f.calls[0]);
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0].maxTokens, 1700);
  assert.equal(f.executionCalls.length, 1); assert.equal(f.executionCalls[0].maxTokens, 1700);
  assert.match(f.executionCalls[0].messages[0].content, /actual visual meaning/);
  assert.match(f.executionCalls[0].messages[0].content, /scene headings as screenplay place\/time context/);
  assert.deepEqual(data.currentAuthority.physicalRequirementAuthority.sourcePassage.sourceText, cues.map(cue => cue.text).join(''));
  assert.equal(data.sourceCueCoverageIndex, undefined); assert.equal(f.calls[0].schema.properties.sourceCoverage, undefined);
  const execution = parse(f.executionCalls[0]);
  assert.deepEqual(Object.keys(execution).sort(), ['cues', 'frames', 'humanDirections', 'pairs', 'scope', 'sourceTimingAuthority']);
  assert.deepEqual(execution.cues.map(cue => cue.source), cues);
  assert.deepEqual(f.executionCalls[0].schema.properties.cueExecutions.items.oneOf[0].properties.cueIndex.enum, [0, 1, 2]);
  assert.equal(result.version, 11); assert.equal(result.checks.sourceCoverage, true); assert.equal(result.passed, true);
  assert.ok(result.requiredChecks.includes('sourceCoverage'));
  for (const [index, row] of result.sourceCoverage.entries()) {
    assert.deepEqual(row.source, cues[index]); assert.equal(row.cueId, `source_${cues[index].startOffset}_${cues[index].endOffset}`);
    assert.deepEqual(row.frameEvidence[0], { frameIndex: 0, ...factsBefore.frames[0] });
    assert.deepEqual(row.pairEvidence[2], { pairIndex: 2, ...factsBefore.pairs[2] });
  }
  assert.deepEqual(f.args.semanticAuthority, before); assert.deepEqual(f.facts, factsBefore);
});

test('unproved or contradicted cue change rejects optimistic aggregate setting/camera agreement without changing the raw verdicts', async () => {
  for (const verdict of ['failed', 'uncertain']) {
    const f = await fixture(), cues = installLiteralCues(f, ['EXT. BRIDGE - DAY\n', 'A light passes below the ridge.']);
    const rows = cues.map(cue => cueDecision(cue)); rows[1] = cueDecision(cues[1], verdict);
    if (verdict === 'uncertain') { rows[1].frameIndices = []; rows[1].pairIndices = []; }
    f.controls.reply = () => ({ ...reply(), sourceCoverage: rows });
    const result = await inspectDirectorTakeBoundary(f.args);
    assert.equal(f.calls.length, 1); assert.equal(result.passed, false); assert.equal(result.checks.sourceCoverage, false);
    assert.equal(result.verdicts.causal_action.verdict, 'passed', 'The app never rewrites the original aggregate reviewer decision.');
    assert.equal(result.rawJudgment.sourceCoverage, undefined);
    assert.deepEqual(result.sourceExecution.batches[0].raw.cueExecutions, rows.map(executionRow)); assert.equal(result.sourceCoverage[1].verdict, verdict);
    assert.equal(result.issues.at(-1).code, 'sourceCoverage'); assert.equal(result.repairPrompt, rows[1].correction);
  }
});

test('source execution compares intended meaning with blind observations in isolation from coverage metadata and prior approvals', async () => {
  const f = await fixture(), cues = installLiteralCues(f, ['EXT. QUIET PLACE - EVENING\n', 'A visible light moves beneath a fixed landmark.']);
  f.controls.reply = () => ({ ...reply(), sourceCoverage: cues.map(cue => ({ ...cueDecision(cue),
    evidence: 'The source coverage includes all allocated literal cues exactly once by their original cueIndex.' })) });
  f.controls.execution = request => {
    const input = parse(request), serialized = JSON.stringify(input);
    assert.deepEqual(Object.keys(input).sort(), ['cues', 'frames', 'humanDirections', 'pairs', 'scope', 'sourceTimingAuthority']);
    for (const excluded of ['currentAuthority', 'sourceModality', 'sourceCoverage', 'sourceRolePartition', 'cameraReviewAuthority',
      'visualInspection', 'stagingProposal', 'admission', 'continuity', 'requiredBodyRegions', 'AUTOMATIC', 'prior verdict'])
      assert.equal(serialized.includes(excluded), false, excluded);
    assert.deepEqual(input.cues.map(cue => cue.source), cues);
    assert.deepEqual(input.cues[1].planningWindows, [{ startSeconds: 0, endSeconds: 10 }]);
    assert.equal(input.cues[1].allocatedWindows, undefined);
    assert.deepEqual(input.frames.map(frame => frame.factItems.map(item => item.text).join(' ')), f.facts.frames.map(frame => frame.facts));
    return { cueExecutions: [{ cueIndex: 0, expectedVisualResult: 'An exterior place is visible in evening light.',
      observedVisualResult: 'The unchanged frozen observations describe a night lake under stars.', verdict: 'uncertain',
      correction: 'Depict the original exterior evening place.', frameIndices: [0], pairIndices: [] },
    { cueIndex: 1, expectedVisualResult: 'The visible light travels below a fixed landmark during this interval.',
      observedVisualResult: 'The frozen local pairs report viewpoint change with unchanged night conditions; no crossing is established.',
      verdict: 'uncertain', correction: 'Depict the written visible crossing relative to the fixed landmark.', frameIndices: [0, 5], pairIndices: [0, 1, 2] }].map(directorSourceExecutionFixture) };
  };
  const result = await inspectDirectorTakeBoundary(f.args);
  assert.equal(result.verdicts.causal_action.verdict, 'passed', 'Original aggregate approval is retained as a fallible independent response.');
  assert.equal(result.passed, false); assert.equal(result.checks.sourceCoverage, false);
  assert.equal(result.rawJudgment.sourceCoverage, undefined, 'Mechanical text-list coverage has no field in the aggregate model contract.');
  assert.match(result.sourceCoverage[1].observedVisualResult, /no crossing is established/);
  assert.match(result.sourceCoverage[1].expectedVisualResult, /travels below/);
  assert.deepEqual(result.sourceExecution.batches[0].raw, f.controls.execution(f.executionCalls[0]));
  assert.equal(result.sourceExecution.batches[0].attempts.length, 1);
  assert.match(result.sourceExecution.inputFingerprint, /^[a-f0-9]{64}$/);
});

test('automatic allocation is planning context while original explicit timing, source order and whole-shot results remain binding', async () => {
  const f = await fixture(), cues = installLiteralCues(f, ['The lamp lights at six seconds. ', 'A visitor then enters the lit room.']);
  const current = f.args.semanticAuthority;
  current.shot.timedDirection.duration = 10;
  current.shot.timedDirection.segments[0].endSeconds = 2;
  current.physicalRequirementAuthority.humanDirections.comments = [{ text: 'Complete the visible result before nine seconds.' }];
  current.nativeProjection = { events: 'A different generated meaning must never become the QA answer.' };
  const before = structuredClone(current);
  f.controls.reply = () => ({ ...reply(), sourceCoverage: cues.map(cue => cueDecision(cue)) });
  f.controls.execution = request => {
    const input = parse(request);
    assert.deepEqual(input.sourceTimingAuthority, { version: 1, mode: 'source-and-human-whole-shot',
      automaticWindows: 'planning-context', shotRange: { startSeconds: 0, endSeconds: 10 } });
    assert.deepEqual(input.cues.map(cue => cue.planningWindows), Array(2).fill([{ startSeconds: 0, endSeconds: 2 }]));
    assert.ok(input.cues.every(cue => cue.allocatedWindows === undefined));
    assert.deepEqual(input.cues.map(cue => cue.source), cues);
    assert.deepEqual(input.humanDirections, current.physicalRequirementAuthority.humanDirections);
    assert.equal(JSON.stringify(input).includes('nativeProjection'), false);
    assert.match(request.messages[0].content, /Explicit timing or ordering stated in the original source or humanDirections remains required/);
    assert.match(request.messages[0].content, /not extra event deadlines/);
    assert.match(request.messages[0].content, /completed results remain mandatory/);
    return { cueExecutions: cues.map(cue => executionRow(cueDecision(cue, 'uncertain'))) };
  };
  const result = await inspectDirectorTakeBoundary(f.args);
  assert.equal(result.passed, false); assert.equal(result.sourceCoverage[0].verdict, 'uncertain', 'Changing automatic timing authority never promotes absent visual proof.');
  assert.equal(result.sourceExecution.version, 5); assert.deepEqual(current, before);
});

test('manual, unknown and inherited contracts keep their original allocation and physical ledger authority', async () => {
  for (const mode of ['planned-contract-required', 'manual-story', 'continuity-locked', 'inherited-same-set']) {
    const f = await fixture(mode), before = structuredClone(f.args.semanticAuthority);
    await inspectDirectorTakeBoundary(f.args);
    const input = parse(f.executionCalls[0]);
    assert.equal(input.sourceTimingAuthority, undefined); assert.equal(input.humanDirections, undefined);
    assert.deepEqual(input.cues[0].allocatedWindows, [{ startSeconds: 0, endSeconds: 10 }]);
    assert.equal(input.cues[0].planningWindows, undefined);
    assert.match(f.executionCalls[0].messages[0].content, /allocatedWindows retain their existing timed contract authority/);
    assert.doesNotMatch(f.executionCalls[0].messages[0].content, /not extra event deadlines/);
    const main = parse(f.calls[0]);
    assert.equal(main.currentAuthority.shot.startState, before.shot.startState);
    assert.equal(main.currentAuthority.shot.endState, before.shot.endState);
    assert.deepEqual(main.currentAuthority.shot.continuity, before.shot.continuity);
    assert.deepEqual(f.args.semanticAuthority, before);
  }
});

test('biographical context cannot invent visual proof duties and inconclusive observations remain inconclusive', async () => {
  const f = await fixture(), cues = installLiteralCues(f, ['EXT. BRIDGE - EVENING\n',
    'MIRA, a retired scholar who recalls her childhood, crosses the bridge.']);
  const before = structuredClone(f.args.semanticAuthority);
  f.controls.reply = () => ({ ...reply(), sourceCoverage: cues.map(cue => cueDecision(cue)) });
  f.controls.execution = request => {
    const input = parse(request), system = request.messages[0].content;
    assert.deepEqual(input.cues.map(cue => cue.source), cues, 'Narrative identifiers/context stay in the exact original source.');
    assert.match(system, /independently observable visual requirements/);
    assert.match(system, /labels alone do not create a new visual costume, tool, expression or action requirement/);
    assert.match(system, /without inventing an establishing shot/);
    assert.match(system, /observational possibility or interpretation is not a confirmed incompatible fact/);
    assert.match(system, /missing or inconclusive proof of a required visible event is uncertain/);
    return { cueExecutions: [{ cueIndex: 0, expectedVisualResult: 'A bridge is depicted outdoors in evening light.',
      observedVisualResult: 'The frozen observations show a lake in night conditions; the specified bridge is not established.',
      verdict: 'uncertain', correction: 'Depict the original outdoor bridge and its stated light.', frameIndices: [0], pairIndices: [] },
    { cueIndex: 1, expectedVisualResult: 'The identified person visibly crosses the bridge.',
      observedVisualResult: 'The frozen frames describe no visible living person, and provide no proof of the required crossing.',
      verdict: 'uncertain', correction: 'Depict the source person crossing the bridge.', frameIndices: [0, 5], pairIndices: [0, 1, 2] }].map(directorSourceExecutionFixture) };
  };
  const result = await inspectDirectorTakeBoundary(f.args);
  assert.equal(result.sourceCoverage[1].verdict, 'uncertain'); assert.equal(result.passed, false);
  assert.equal(result.sourceCoverage[1].source.text, cues[1].text);
  assert.equal(result.sourceCoverage[1].expectedVisualResult, 'The identified person visibly crosses the bridge.');
  assert.equal(result.sourceExecution.batches[0].raw.cueExecutions[1].verdict, 'uncertain', 'The app preserves the independent meaning response; no context-based PASS correction exists.');
  assert.match(f.calls[0].messages[0].content, /biographical truth/);
  assert.deepEqual(f.args.semanticAuthority, before);
});

test('omitted/duplicate cues and unbound passed evidence cannot supply coverage approval', async () => {
  for (const defect of ['omitted', 'duplicate', 'no-evidence', 'unavailable-pair']) {
    const f = await fixture(), cues = installLiteralCues(f, ['A lake remains still. ', 'A light crosses the ridge.']);
    f.controls.reply = () => {
      const rows = cues.map(cue => cueDecision(cue));
      if (defect === 'omitted') rows.pop();
      if (defect === 'duplicate') rows[1].cueIndex = 0;
      if (defect === 'no-evidence') { rows[1].frameIndices = []; rows[1].pairIndices = []; }
      if (defect === 'unavailable-pair') { f.facts.pairs.length = 0; }
      return { ...reply(), sourceCoverage: rows };
    };
    await assert.rejects(inspectDirectorTakeBoundary(f.args), error => error.code === 'director_take_boundary_invalid' && error.boundaryInspectionAttempts.length === 2);
    assert.equal(f.calls.length, 1); assert.equal(f.executionCalls.length, 2);
  }
});

test('a cue negative survives a same-pixel format retry and an optimistic cue flip is rejected', async () => {
  for (const flip of [false, true]) {
    const f = await fixture(), cues = installLiteralCues(f, ['A light crosses a fixed ridge.']);
    f.controls.execution = () => {
      const row = cueDecision(cues[0], f.executionCalls.length === 1 || !flip ? 'uncertain' : 'passed');
      if (f.executionCalls.length === 1) row.correction = '';
      return { cueExecutions: [executionRow(row)] };
    };
    if (flip) await assert.rejects(inspectDirectorTakeBoundary(f.args), error => /preserve the observed cueExecutions.0 verdict uncertain/.test(error.message)
      && error.boundaryInspectionAttempts[0].raw.cueExecutions[0].verdict === 'uncertain');
    else {
      const result = await inspectDirectorTakeBoundary(f.args);
      assert.equal(result.passed, false); assert.equal(result.sourceCoverage[0].verdict, 'uncertain');
      assert.equal(result.sourceExecution.batches[0].attempts[0].raw.cueExecutions[0].correction, '');
    }
    assert.equal(f.calls.length, 1); assert.equal(f.executionCalls.length, 2); assert.match(parse(f.executionCalls[1]).correction, /cueExecutions.0=uncertain/);
  }
});

test('complete coverage is batched without expanding the output budget or truncating a long cue list', async () => {
  const f = await fixture(), cues = installLiteralCues(f, Array.from({ length: 20 }, (_, index) => `Complete authored condition ${index}. `));
  const before = structuredClone(f.args.semanticAuthority);
  f.controls.reply = () => ({ ...reply(), sourceCoverage: cues.map(cue => cueDecision(cue)) });
  const result = await inspectDirectorTakeBoundary(f.args);
  assert.equal(f.calls.length, 1); assert.equal(f.executionCalls.length, 7); assert.equal(result.sourceCoverage.length, 20);
  assert.deepEqual(f.executionCalls.flatMap(call => parse(call).cues.map(cue => cue.source)), cues);
  assert.ok(f.executionCalls.every(call => call.maxTokens === 1700)); assert.deepEqual(f.args.semanticAuthority, before);
  assert.deepEqual(directorTakeSourceCueCoverage(before).map(cue => cue.source), cues);
});

test('untimed authored source remains one complete literal obligation rather than a generated summary', async () => {
  const f = await fixture(); delete f.args.semanticAuthority.shot.timedDirection;
  const result = await inspectDirectorTakeBoundary(f.args);
  assert.equal(result.sourceCoverage.length, 1); assert.equal(result.sourceCoverage[0].source.text, source);
  assert.equal(result.sourceCoverage[0].cueId, `source_0_${source.length}`);
});

test('nonvisual-only cues remain not assessed while a mixed cue keeps its visible action mandatory', async () => {
  const f = await fixture(), cues = installLiteralCues(f, ['The moon rises over the lake. ', 'A bell rings. ', 'He recalls the distant past. ', 'A boat moves. A bell rings.']);
  const input = directorTakeSourceModalityInput(directorTakeSourceCueCoverage(f.args.semanticAuthority), human);
  const raw = { sourceModalities: cues.map(cue => ({ cueIndex: cue.index, modality: 'visual' })) };
  raw.sourceModalities[1].modality = 'audio'; raw.sourceModalities[2].modality = 'narrative-context';
  raw.sourceModalities[3].modality = 'visual'; // Mixed cue retains its complete visible action.
  f.args.semanticAuthority.sourceModality = normalizeDirectorTakeSourceModality(raw, input, f.args.comparisonModel);
  const rows = cues.map(cue => cueDecision(cue));
  for (const index of [1, 2]) rows[index] = { cueIndex: index, verdict: 'not-assessed', evidence: 'This source-only nonvisual clause has no sampled pixel proof.', correction: '', frameIndices: [], pairIndices: [] };
  rows[3] = cueDecision(cues[3], 'uncertain'); rows[3].evidence = 'The frozen samples do not establish the source-required boat movement.';
  f.controls.reply = () => ({ ...reply(), sourceCoverage: rows });
  const result = await inspectDirectorTakeBoundary(f.args);
  assert.equal(result.passed, false); assert.equal(result.checks.sourceCoverage, false); assert.equal(result.audioVerified, false); assert.equal(result.completeSourceVerified, false);
  assert.equal(result.sourceCoverage[1].verdict, 'not-assessed'); assert.equal(result.sourceCoverage[1].visualRequired, false);
  assert.equal(result.sourceCoverage[3].visualRequired, true); assert.equal(result.sourceCoverage[3].verdict, 'uncertain');
  assert.equal(result.warnings.filter(item => item.code === 'source-nonvisual-not-assessed').length, 2);
  assert.equal(result.repairPrompt, rows[3].correction, 'No video regeneration correction is invented for unheard audio.');
  rows[3] = cueDecision(cues[3]); const visualPass = await inspectDirectorTakeBoundary(f.args);
  assert.equal(visualPass.visualQualityPassed, true); assert.equal(visualPass.completeSourceVerified, false); assert.equal(visualPass.audioVerified, false);
  assert.ok(visualPass.sourceCoverage.every(row => row.visualRequired ? row.verdict === 'passed' : row.verdict === 'not-assessed'));
  for (const request of f.executionCalls) assert.deepEqual(parse(request).cues.map(cue => cue.cueIndex), [0, 3], 'No audio/context cue is submitted for a pixel execution verdict.');
  assert.throws(() => validateLocalAiOutput({ cueExecutions: [executionRow(cueDecision(cues[0])), executionRow(cueDecision(cues[1]))] },
    directorTakeSourceExecutionSchema([{ cueIndex: 0 }, { cueIndex: 3 }])), { code: 'invalid-ai-output' }, 'A nonvisual cue cannot claim passed from the visual execution schema.');
});
