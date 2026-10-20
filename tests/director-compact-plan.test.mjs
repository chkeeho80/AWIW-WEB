import test from 'node:test';
import assert from 'node:assert/strict';
import { directorCompactAllocation, directorCompactStorySchema, directorCompactBoundaryPlanSchema, directorCompactBoundaryPlanMessages,
  normalizeDirectorCompactBoundaryPlan, directorCompactDirectionSchema, directorCompactDirectionMessages, normalizeDirectorCompactDirection,
  normalizeDirectorCompactSemanticReview, directorCompactEvidenceFacts, directorCompactSemanticReviewMessages, directorCompactSemanticReviewSchema,
  reviewDirectorCompactPlan, runDirectorCompactPlan } from '../backend/director-compact-plan.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { normalizeDirectorNarrative } from '../backend/director-narrative.mjs';

const reference = id => ({ id, sourceId: `source_${id}`, role: 'auto', label: id, description: '' });
const project = references => ({ targetSeconds: 60, language: 'English', spokenLanguage: 'English', idea: '', script: '', style: '', comments: [],
  references, referenceAnalysis: references.map(item => ({ referenceId: item.id, description: `Verified observation of ${item.id}.` })) });
const story = references => ({ title: 'A visit changes the afternoon', synopsis: 'An arrival leads to a discovery and a completed departure.',
  bible: 'One coherent film appearance.', script: 'The visitor arrives. A discovery changes the afternoon. The visitor departs, leaving a new situation.',
  endingPrompt: 'The visitor has departed and the discovery remains.', characters: [],
  locations: [{ id: 'setting', name: 'Setting', description: 'The shared physical setting.', referenceIds: references.map(item => item.id) }] });
function board(current, value) {
  const allocation = directorCompactAllocation(current);
  return { filmTreatment: 'Consistent visual identity.', audioTreatment: 'A continuous whole-film score with local sounds.',
    boundaries: Object.fromEntries(allocation.boundaryIds.map((id, index) => [id, { id, state: `Reached world result ${index}.` }])),
    clips: Object.fromEntries(allocation.slots.map((slot, index) => [slot.id, { ...slot, title: `Event ${index + 1}`, assignedEvent: `Perform story event ${index + 1}.`,
      intendedChange: `Reach world result ${index + 1}.`, transition: index ? 'cut' : 'opening', entryInstruction: 'Reframe the established world facts.',
      startBoundaryId: allocation.boundaryIds[index], endBoundaryId: allocation.boundaryIds[index + 1], castIds: [], locationId: value.locations[0].id,
      referenceIds: current.references.map(item => item.id) }])) };
}
function timed(slot, mark = '') {
  return { shotId: slot.id, segments: [{ start: 0, end: 4, visual: `${slot.id} begins its assigned action${mark}.`, camera: 'Frame the action clearly.', sound: '', dialogue: [] },
    { start: 4, end: slot.duration, visual: `${slot.id} completes its assigned action${mark}.`, camera: 'Follow its reached result.', sound: '', dialogue: [] }],
    fulfilledEvent: `${slot.id} has completed its event${mark}.`, resultingState: `${slot.id} written result${mark}.` };
}
const cleanReview = () => ({ storyCoverage: 'covered', endingCoverage: 'covered', authoredDirections: 'preserved', summary: 'The written sequence is coherent.', findings: [] });
function contradiction(data, id, severity = 'contradiction', target = 'direction') {
  return { kind: 'boundary', severity, shotId: id,
    leftFactId: data.authoritativePlan.boundaries[data.authoritativePlan.clips[id].endBoundaryId].state.factId,
    rightFactId: data.writtenDirections.find(item => item.shotId === id).resultingState.factId,
    explanation: 'The actual written result differs from the assigned reached result.', repair: { target, instruction: target === 'none' ? '' : 'Reconcile the assigned outcome.' } };
}
function mockRuntime(current, value, { repairIds = [], admitLimit = null } = {}) {
  let reviewCount = 0, calls = 0;
  const allocation = directorCompactAllocation(current);
  return { get calls() { return calls; },
    ...(admitLimit === null ? {} : { async admit(args) {
      const count = Object.keys(args.schema.properties.directions.properties).length;
      if (count > admitLimit) throw Object.assign(new Error('Exact native context capacity exceeded.'), { code: 'ai-context-too-large' });
      return { measuredContextFits: true, selectedClips: count };
    } }),
    async generate(args) {
      calls++;
      if (args.schema.properties.script) return structuredClone(value);
      if (args.schema.properties.boundaries) return board(current, value);
      if (args.schema.properties.shotId) return timed(allocation.slots.find(slot => slot.id === args.schema.properties.shotId.enum[0]));
      if (args.schema.properties.directions) return { directions: Object.fromEntries(Object.keys(args.schema.properties.directions.properties)
        .map(id => [id, timed(allocation.slots.find(slot => slot.id === id), ' reconciled')])) };
      const data = JSON.parse(args.messages[1].content);
      const review = cleanReview();
      if (!reviewCount++) review.findings = repairIds.map(id => contradiction(data, id));
      return review;
    } };
}

for (const [name, refs] of [['empty', []], ['animal', [reference('animal')]], ['landscape', [reference('landscape')]], ['mixed', [reference('portrait'), reference('landscape')]]]) {
  test(`one common authoritative boundary flow accepts ${name} input and retains its source`, async () => {
    const current = project(refs), value = story(refs), original = structuredClone(current), runtime = mockRuntime(current, value), records = [];
    const result = await runDirectorCompactPlan({ runtime, project: current, modelId: 'same-model', sharedStory: value, onRecord: record => records.push(record) });
    assert.equal(result.actualCalls, 8); assert.equal(result.expectedCalls, 8); assert.equal(result.plan.shots.length, 6);
    assert.equal(result.structure.totalSeconds, 60); assert.equal(result.structure.originalStoryUnchanged, true);
    assert.deepEqual(current, original); assert.deepEqual(result.story, value); assert.equal(records.length, 8);
    assert.equal(result.writtenSemanticAssessment.mediaVerified, false); assert.equal(result.reviewIsAdvisory, true);
    assert.equal(result.productionExecutable, false);
    for (let index = 1; index < result.plan.shots.length; index++) {
      assert.equal(result.plan.shots[index - 1].endBoundaryId, result.plan.shots[index].startBoundaryId);
      assert.equal(result.plan.shots[index].transition, 'cut');
      const input = JSON.parse(result.calls[index + 1].request.messages[1].content);
      assert.deepEqual(input.actualPreviousWrittenEnding.lastSegment, result.plan.shots[index - 1].direction.segments.at(-1));
      assert.equal(input.actualPreviousWrittenEnding.resultingState, result.plan.shots[index - 1].direction.resultingState);
    }
    assert.ok(!Object.hasOwn(result.plan.shots[0].direction, 'firstFrame')); assert.ok(!Object.hasOwn(result.plan.shots[0].direction, 'endingFrame'));
  });
}
test('generated Story uses existing normalizer with a schema agreeing on identifier syntax', async () => {
  const current = project([]), value = story([]), schema = directorCompactStorySchema(current);
  const invalid = structuredClone(value); invalid.locations[0].id = 'Setting With Spaces';
  assert.throws(() => validateLocalAiOutput(invalid, schema), /pattern/);
  const result = await runDirectorCompactPlan({ runtime: mockRuntime(current, value), project: current, modelId: 'same-model' });
  assert.equal(result.actualCalls, 9); assert.equal(result.story.pipeline, normalizeDirectorNarrative(value, current).pipeline);
  assert.equal(result.structure.originalStoryUnchanged, true);
});
test('native and JS schemas enforce exact per-slot identity, transition, duration and boundaries without prefixItems', () => {
  const current = project([]), value = story([]), original = board(current, value), allocation = directorCompactAllocation(current);
  assert.equal(JSON.stringify(directorCompactBoundaryPlanSchema(current, value, allocation)).includes('prefixItems'), false);
  for (const [key, bad] of [['id', 'shot_002'], ['duration', 9], ['transition', 'cut'], ['startBoundaryId', 'boundary_001'], ['endBoundaryId', 'boundary_002']]) {
    const changed = structuredClone(original); changed.clips.shot_001[key] = bad;
    assert.throws(() => normalizeDirectorCompactBoundaryPlan(changed, current, value, allocation));
  }
  const changed = structuredClone(original); changed.clips.shot_002.transition = 'opening';
  assert.throws(() => normalizeDirectorCompactBoundaryPlan(changed, current, value, allocation));
  const duplicate = structuredClone(original); duplicate.boundaries.extra = { id: 'extra', state: 'Unexpected state.' };
  assert.throws(() => normalizeDirectorCompactBoundaryPlan(duplicate, current, value, allocation));
});
test('boundary continuity is causal world state, allows same-place cuts, and does not claim semantic agreement by string equality', () => {
  const current = project([]), value = story([]), plan = board(current, value), allocation = directorCompactAllocation(current);
  plan.clips.shot_002.entryInstruction = 'Cut to a close view later that afternoon, carrying the reached discovery forward.';
  assert.equal(normalizeDirectorCompactBoundaryPlan(plan, current, value).clips.shot_002.transition, 'cut');
  const previous = timed(allocation.slots[0]); previous.resultingState = 'An actual prior written result different from its editorial target.';
  const messages = directorCompactDirectionMessages(current, value, plan, allocation, 1, previous), input = JSON.parse(messages[1].content);
  assert.equal(input.actualPreviousWrittenEnding.resultingState, previous.resultingState);
  assert.match(messages[0].content, /honestly describe what YOUR segments perform/);
  assert.match(directorCompactBoundaryPlanMessages(current, value)[0].content, /world state/);
});
test('semantic evidence must quote real supplied text and negative assessments remain visible', async () => {
  const current = project([]), value = story([]), plan = board(current, value), allocation = directorCompactAllocation(current), directions = allocation.slots.map(slot => timed(slot));
  const data = directorCompactEvidenceFacts(current, value, plan, allocation, directions).sources, review = cleanReview(); review.findings = [contradiction(data, 'shot_001')];
  const normalized = normalizeDirectorCompactSemanticReview(review, value, plan, allocation, directions, current);
  assert.equal(normalized.findings[0].severity, 'contradiction'); assert.equal(normalized.findings[0].rightEvidence.quote, directions[0].resultingState);
  assert.equal(normalized.findings[0].leftEvidence.scope, 'plan'); assert.equal(normalized.findings[0].rightEvidence.shotId, 'shot_001');
  review.findings[0].rightFactId = 'fabricated_fact';
  assert.throws(() => normalizeDirectorCompactSemanticReview(review, value, plan, allocation, directions, current), /allowed choices/);
  const result = await runDirectorCompactPlan({ runtime: mockRuntime(current, value, { repairIds: ['shot_001'] }), project: current, modelId: 'same-model', sharedStory: value });
  assert.equal(result.status, 'complete'); assert.equal(result.writtenSemanticAssessment.contradictions, 1); assert.equal(result.actualCalls, 8);
  assert.equal(result.repairs.length, 0); assert.match(result.structure.boundarySemanticAgreement, /do not prove agreement/);
});
test('one batch reconciles all concretely affected directions, preserves other clips, original version and review policies', async () => {
  const current = project([]), value = story([]), runtime = mockRuntime(current, value, { repairIds: ['shot_002', 'shot_005'] });
  const result = await runDirectorCompactPlan({ runtime, project: current, modelId: 'same-model', sharedStory: value, maxRepairPasses: 1,
    stageGenerateOptions: { default: { samplingProfile: 'default', reasoningTokens: 0 }, 'whole-plan-review': { samplingProfile: 'grounded', reasoningTokens: 1024 } } });
  assert.equal(result.actualCalls, 10); assert.equal(result.expectedCalls, 8); assert.equal(result.reviews.length, 2);
  assert.deepEqual(result.repairs[0].selectedShotIds, ['shot_002', 'shot_005']);
  assert.equal(result.repairs[0].status, 'patched'); assert.equal(result.structure.originalStoryUnchanged, true);
  for (const id of result.repairs[0].untouchedShotIds) assert.deepEqual(result.repairs[0].before.find(item => item.shotId === id), result.repairs[0].after.find(item => item.shotId === id));
  assert.match(result.repairs[0].before[1].resultingState, /written result\.$/); assert.match(result.repairs[0].after[1].resultingState, /reconciled/);
  for (const call of result.calls.filter(item => item.stage.endsWith('plan-review'))) {
    assert.equal(call.request.samplingProfile, 'grounded'); assert.equal(call.request.reasoningTokens, 1024);
  }
  assert.equal(result.calls.find(item => item.stage === 'repair-timed-batch').request.samplingProfile, 'default');
});
test('exact context admission shrinks a repair batch finitely and explicitly records unrepaired clips', async () => {
  const current = project([]), value = story([]), runtime = mockRuntime(current, value, { repairIds: ['shot_001', 'shot_002', 'shot_003', 'shot_004'], admitLimit: 2 });
  const result = await runDirectorCompactPlan({ runtime, project: current, modelId: 'same-model', sharedStory: value, maxRepairPasses: 1 });
  assert.equal(result.actualCalls, 10); assert.equal(result.repairAdmissions.length, 2);
  assert.equal(result.repairAdmissions[0].status, 'capacity-rejected'); assert.equal(result.repairAdmissions[1].status, 'admitted');
  assert.deepEqual(result.repairs[0].selectedShotIds, ['shot_001', 'shot_002']); assert.deepEqual(result.repairs[0].unattemptedShotIds, ['shot_003', 'shot_004']);
  assert.equal(result.repairs[0].status, 'partial-budget-limited');
});
test('a contradiction citing two neighboring actual directions selects both clips in the same patch', async () => {
  const current = project([]), value = story([]), runtime = mockRuntime(current, value), native = runtime.generate; let reviewCount = 0;
  runtime.generate = async args => {
    const output = await native(args);
    if (args.schema.properties.findings && !reviewCount++) {
      const data = JSON.parse(args.messages[1].content), finding = contradiction(data, 'shot_002');
      finding.leftFactId = data.writtenDirections[0].resultingState.factId;
      output.findings = [finding];
    }
    return output;
  };
  const result = await runDirectorCompactPlan({ runtime, project: current, modelId: 'same-model', sharedStory: value, maxRepairPasses: 1 });
  assert.deepEqual(result.repairs[0].selectedShotIds, ['shot_001', 'shot_002']); assert.equal(result.actualCalls, 10);
});
test('context rejection of even one local clip remains unresolved without looping or declaring media readiness', async () => {
  const current = project([]), value = story([]), runtime = mockRuntime(current, value, { repairIds: ['shot_001', 'shot_002', 'shot_003', 'shot_004'], admitLimit: 0 });
  const result = await runDirectorCompactPlan({ runtime, project: current, modelId: 'same-model', sharedStory: value, maxRepairPasses: 1 });
  assert.equal(result.actualCalls, 8); assert.equal(result.repairAdmissions.length, 3); assert.equal(result.repairs[0].status, 'unresolved-context-budget');
  assert.equal(result.writtenSemanticAssessment.contradictions, 4); assert.equal(result.writtenSemanticAssessment.mediaVerified, false);
});
test('plan-level or uncertain findings do not trigger a creative rewrite disguised as local direction repair', async () => {
  const current = project([]), value = story([]), runtime = mockRuntime(current, value), native = runtime.generate;
  runtime.generate = async args => {
    const output = await native(args);
    if (args.schema.properties.findings) {
      const data = JSON.parse(args.messages[1].content);
      output.findings = [contradiction(data, 'shot_001', 'contradiction', 'plan'), contradiction(data, 'shot_002', 'uncertainty')];
    }
    return output;
  };
  const result = await runDirectorCompactPlan({ runtime, project: current, modelId: 'same-model', sharedStory: value, maxRepairPasses: 1 });
  assert.equal(result.actualCalls, 8); assert.equal(result.repairs.length, 0); assert.equal(result.writtenSemanticAssessment.contradictions, 1);
  assert.equal(result.writtenSemanticAssessment.uncertainFindings, 1); assert.deepEqual(result.story, value);
});
test('format retry preserves unchanged authority and recorded rejected version; context/semantic verdicts are not format retries', async () => {
  const current = project([reference('animal')]); current.idea = 'An exact human direction and its requested outcome.';
  const value = story(current.references), runtime = mockRuntime(current, value), native = runtime.generate; let first = true;
  runtime.generate = async args => {
    const output = await native(args);
    if (args.schema.properties.boundaries && first) { first = false; output.clips.shot_001.duration = 9; }
    return output;
  };
  const result = await runDirectorCompactPlan({ runtime, project: current, modelId: 'same-model', sharedStory: value, maxFormatAttempts: 2 });
  assert.equal(result.actualCalls, 9); const [failed, repaired] = result.calls.filter(call => call.stage === 'authoritative-plan');
  assert.equal(failed.status, 'failed'); assert.equal(failed.rawOutput.clips.shot_001.duration, 9); assert.equal(repaired.attempt, 2);
  assert.deepEqual(failed.request.messages, repaired.request.messages.slice(0, 2));
  assert.equal(JSON.parse(repaired.request.messages[1].content).authority.idea, current.idea);
  const slot = directorCompactAllocation(current).slots[0], output = timed(slot); output.segments[1].start = 5;
  assert.throws(() => normalizeDirectorCompactDirection(output, current, value, board(current, value), slot), /contiguous/);
  let calls = 0;
  await assert.rejects(runDirectorCompactPlan({ runtime: { async generate() { calls++; throw Object.assign(new Error('Capacity'), { code: 'ai-context-too-large' }); } },
    project: current, modelId: 'same-model', sharedStory: value, maxFormatAttempts: 2 }), error => {
    assert.equal(error.compactResult.calls.length, 1); assert.equal(error.compactResult.structure.originalStoryUnchanged, true); return true;
  });
  assert.equal(calls, 1);
});
test('schema and bounded representative source fit runtime schema/message size protocols without truncation', () => {
  const current = project([]), value = story([]), allocation = directorCompactAllocation(current), plan = board(current, value);
  assert.ok(JSON.stringify(directorCompactBoundaryPlanSchema(current, value)).length < 16384);
  assert.ok(JSON.stringify(directorCompactDirectionSchema(current, value, plan, allocation.slots[0])).length < 16384);
  current.idea = 'Human direction: ' + 'x'.repeat(18000);
  assert.equal(JSON.parse(directorCompactBoundaryPlanMessages(current, value)[1].content).authority.idea, current.idea);
});
test('advisory review format failure retains the completed plan and marks semantic assessment unavailable, not passed', async () => {
  const current = project([]), value = story([]), runtime = mockRuntime(current, value), native = runtime.generate;
  runtime.generate = async args => args.schema.properties.findings ? { ...cleanReview(), findings: [{ malformed: true }] } : native(args);
  const result = await runDirectorCompactPlan({ runtime, project: current, modelId: 'same-model', sharedStory: value, maxFormatAttempts: 2, maxRepairPasses: 1 });
  assert.equal(result.status, 'complete'); assert.equal(result.plan.shots.length, 6); assert.equal(result.plan.shots.filter(shot => shot.direction).length, 6);
  assert.equal(result.actualCalls, 9); assert.equal(result.review, null); assert.equal(result.reviewDiagnostics[0].status, 'unavailable');
  assert.equal(result.writtenSemanticAssessment.status, 'unavailable'); assert.equal(result.writtenSemanticAssessment.contradictions, null);
  assert.equal(result.writtenSemanticAssessment.evidenceGrounded, false); assert.equal(result.productionExecutable, false);
  assert.equal(result.calls.filter(call => call.stage === 'whole-plan-review' && call.status === 'failed').length, 2);
  assert.equal(result.repairs.length, 0); assert.deepEqual(result.story, value);
});
test('advisory review context failure makes no extra retry and retains all timed directions', async () => {
  const current = project([]), value = story([]), runtime = mockRuntime(current, value), native = runtime.generate;
  runtime.generate = async args => { if (args.schema.properties.findings) throw Object.assign(new Error('Review context exceeds native capacity.'), { code: 'ai-context-too-large' }); return native(args); };
  const result = await runDirectorCompactPlan({ runtime, project: current, modelId: 'same-model', sharedStory: value, maxFormatAttempts: 2 });
  assert.equal(result.actualCalls, 8); assert.equal(result.status, 'complete'); assert.equal(result.plan.shots.length, 6);
  assert.equal(result.reviewDiagnostics[0].error.code, 'ai-context-too-large'); assert.equal(result.writtenSemanticAssessment.contradictions, null);
});
test('failed batch repair retains rejected candidates and original directions with unresolved diagnostics', async () => {
  const current = project([]), value = story([]), runtime = mockRuntime(current, value, { repairIds: ['shot_002', 'shot_005'] }), native = runtime.generate;
  runtime.generate = async args => args.schema.properties.directions ? { directions: {} } : native(args);
  const result = await runDirectorCompactPlan({ runtime, project: current, modelId: 'same-model', sharedStory: value, maxFormatAttempts: 2, maxRepairPasses: 1 });
  assert.equal(result.status, 'complete'); assert.equal(result.actualCalls, 10); assert.equal(result.repairs[0].status, 'failed-unresolved');
  assert.deepEqual(result.repairs[0].before, result.repairs[0].after); assert.equal(result.repairs[0].rejectedCandidates.length, 2);
  assert.deepEqual(result.repairs[0].rejectedCandidates[0].rawOutput, { directions: {} }); assert.equal(result.reviews.length, 1);
  assert.equal(result.writtenSemanticAssessment.contradictions, 2); assert.equal(result.productionExecutable, false);
});
test('failed rereview keeps patch and prior reviewed version, but cannot present the old review as validation of the new plan', async () => {
  const current = project([]), value = story([]), runtime = mockRuntime(current, value, { repairIds: ['shot_002'] }), native = runtime.generate; let reviewCount = 0;
  runtime.generate = async args => {
    if (args.schema.properties.findings && reviewCount++) throw Object.assign(new Error('Incomplete review response.'), { code: 'ai-output-truncated', partialOutput: '{"summary":' });
    return native(args);
  };
  const result = await runDirectorCompactPlan({ runtime, project: current, modelId: 'same-model', sharedStory: value, maxRepairPasses: 1 });
  assert.equal(result.actualCalls, 10); assert.equal(result.repairs[0].status, 'patched'); assert.equal(result.reviews.length, 1);
  assert.equal(result.review, null); assert.equal(result.writtenSemanticAssessment.status, 'unavailable'); assert.equal(result.writtenSemanticAssessment.contradictions, null);
  assert.equal(result.reviewDiagnostics[0].stage, 'repaired-plan-review'); assert.match(result.plan.shots[1].direction.resultingState, /reconciled/);
});
test('root-local enum definitions retain schema capacity with a full inventory, and large projects require explicit paging', () => {
  const refs = Array.from({ length: 9 }, (_, index) => reference('ref_' + index + '_' + 'r'.repeat(150))), current = project(refs), value = story(refs);
  value.characters = Array.from({ length: 16 }, (_, index) => ({ id: 'cast_' + index + '_' + 'c'.repeat(60), name: 'Character ' + index,
    appearance: 'Distinct appearance.', referenceIds: [] }));
  value.locations = Array.from({ length: 16 }, (_, index) => ({ id: 'place_' + index + '_' + 'p'.repeat(60), name: 'Place ' + index,
    description: 'Distinct setting.', referenceIds: [] }));
  const schema = directorCompactBoundaryPlanSchema(current, value), plan = board(current, value);
  assert.ok(JSON.stringify(schema).length < 16384); assert.equal(schema.$defs.referenceIds.maxItems, 9);
  assert.equal(normalizeDirectorCompactBoundaryPlan(plan, current, value).clips.shot_001.locationId, value.locations[0].id);
  assert.throws(() => directorCompactBoundaryPlanSchema({ ...current, targetSeconds: 120 }, value), error => {
    assert.equal(error.code, 'director_compact_paging_required'); assert.match(error.message, /all identities intact/); return true;
  });
  assert.throws(() => directorCompactAllocation({ ...current, targetSeconds: 600 }, { limits: { maxShots: 96 } }), error => {
    assert.equal(error.code, 'director_compact_paging_required'); assert.match(error.message, /existing profile limit is unchanged/); return true;
  });
});
test('app fact annotation preserves complete source text, metadata and chronological timings exactly once', () => {
  const current = project([reference('animal')]), value = story(current.references);
  value.script = ('First sentence with quoted dialogue and a consequence.  다음 문장도 원문 그대로 남아 있어.\n').repeat(30);
  const plan = board(current, value), allocation = directorCompactAllocation(current), directions = allocation.slots.map(slot => timed(slot));
  const evidence = directorCompactEvidenceFacts(current, value, plan, allocation, directions);
  const restore = value => {
    if (Array.isArray(value)) return value.map(restore);
    if (value && typeof value === 'object') {
      if (Object.hasOwn(value, 'factId') && Object.hasOwn(value, 'text')) return value.text;
      if (Object.keys(value).length === 1 && Array.isArray(value.passages)) return value.passages.map(restore).join('');
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, restore(child)]));
    }
    return value;
  };
  assert.deepEqual(restore(evidence.sources.completeStory), value); assert.deepEqual(restore(evidence.sources.authoritativePlan), plan);
  assert.deepEqual(restore(evidence.sources.writtenDirections), directions); assert.deepEqual(evidence.sources.allocation, allocation);
  assert.equal(evidence.sources.writtenDirections[0].shotId, 'shot_001'); assert.equal(evidence.sources.writtenDirections[0].segments[1].start, 4);
  const sourceFacts = evidence.facts.filter(fact => fact.sourcePath.startsWith('completeStory.script'));
  assert.equal(sourceFacts.map(fact => fact.quote).join(''), value.script); assert.ok(sourceFacts.length > 1);
  assert.equal(evidence.facts.length, new Set(evidence.facts.map(fact => fact.id)).size);
  const messages = directorCompactSemanticReviewMessages(current, value, plan, allocation, directions);
  assert.equal(messages[1].content.includes('"facts":'), false); assert.equal(messages[1].content.includes('"byId":'), false);
});
test('model selects app fact IDs and app resolves whole-story evidence without conditional evidence clip bookkeeping', () => {
  const current = project([]), value = story([]), plan = board(current, value), allocation = directorCompactAllocation(current), directions = allocation.slots.map(slot => timed(slot));
  const ledger = directorCompactEvidenceFacts(current, value, plan, allocation, directions), raw = cleanReview();
  const schema = directorCompactSemanticReviewSchema(current, value, plan, allocation, directions);
  assert.equal(schema.properties.findings.items.properties.leftFactId.$ref, '#/$defs/evidenceFactId');
  assert.equal(schema.properties.findings.items.properties.rightFactId.$ref, '#/$defs/evidenceFactId');
  assert.ok(schema.$defs.evidenceFactId.enum.includes(ledger.facts[0].id)); assert.ok(JSON.stringify(schema).length < 16384);
  const storyFact = ledger.facts.find(fact => fact.sourcePath === 'completeStory.script'), directionFact = ledger.facts.find(fact => fact.sourcePath === 'writtenDirections[1].resultingState');
  raw.findings = [{ kind: 'story-coverage', severity: 'uncertainty', shotId: 'shot_002', leftFactId: storyFact.id, rightFactId: directionFact.id,
    explanation: 'The reached facts require interpretation.', repair: { target: 'none', instruction: '' } }];
  const result = normalizeDirectorCompactSemanticReview(raw, value, plan, allocation, directions, current);
  assert.equal(result.findings[0].leftEvidence.scope, 'story'); assert.equal(result.findings[0].leftEvidence.shotId, '');
  assert.equal(result.findings[0].leftEvidence.quote, value.script); assert.equal(result.findings[0].rightEvidence.shotId, 'shot_002');
  assert.equal(result.findings[0].rightEvidence.quote, directions[1].resultingState); assert.equal(result.findings[0].severity, 'uncertainty');
  assert.equal(Object.hasOwn(result, 'passed'), false); assert.equal(Object.hasOwn(raw.findings[0], 'leftEvidence'), false);
});
test('review-only replay runs one model call and preserves all original event plan, story and directions', async () => {
  const current = project([]), value = story([]), plan = board(current, value), allocation = directorCompactAllocation(current), directions = allocation.slots.map(slot => timed(slot));
  const before = structuredClone({ current, value, plan, allocation, directions }), runtime = mockRuntime(current, value);
  const result = await reviewDirectorCompactPlan({ runtime, project: current, modelId: 'same-model', story: value, authoritativePlan: plan, allocation, directions });
  assert.equal(result.reviewOnly, true); assert.equal(result.expectedCalls, 1); assert.equal(result.actualCalls, 1); assert.equal(result.calls[0].stage, 'whole-plan-review');
  assert.deepEqual(result.authoritativePlan, plan); assert.deepEqual(result.plan.shots.map(shot => shot.direction), directions);
  assert.deepEqual(result.story, value); assert.deepEqual({ current, value, plan, allocation, directions }, before);
  assert.equal(result.productionExecutable, false); assert.equal(result.writtenSemanticAssessment.mediaVerified, false);
});
test('review-only replay can reconcile one affected batch and rereview without new story/board/independent clip writing', async () => {
  const current = project([]), value = story([]), plan = board(current, value), allocation = directorCompactAllocation(current), directions = allocation.slots.map(slot => timed(slot));
  const runtime = mockRuntime(current, value, { repairIds: ['shot_002', 'shot_005'] });
  const result = await reviewDirectorCompactPlan({ runtime, project: current, modelId: 'same-model', story: value, authoritativePlan: plan, allocation, directions, maxRepairPasses: 1 });
  assert.equal(result.expectedCalls, 1); assert.equal(result.actualCalls, 3);
  assert.deepEqual(result.calls.map(call => call.stage), ['whole-plan-review', 'repair-timed-batch', 'repaired-plan-review']);
  assert.deepEqual(result.authoritativePlan, plan); assert.deepEqual(result.story, value); assert.deepEqual(result.repairs[0].before, directions);
  const changed = structuredClone(allocation); changed.slots[0].duration = 9;
  await assert.rejects(reviewDirectorCompactPlan({ runtime, project: current, modelId: 'same-model', story: value, authoritativePlan: plan, allocation: changed, directions }), /exact app-generated allocation/);
});
