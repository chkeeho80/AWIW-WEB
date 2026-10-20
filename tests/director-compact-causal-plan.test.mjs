import test from 'node:test';
import assert from 'node:assert/strict';
import { directorCompactAllocation } from '../backend/director-compact-plan.mjs';
import { directorCompactCausalPlanSchema, directorCompactCausalPlanMessages, compileDirectorCompactCausalPlan,
  normalizeDirectorCompactCausalPlan, directorCompactCausalReviewMessages, runDirectorCompactCausalPlan } from '../backend/director-compact-causal-plan.mjs';

const reference = id => ({ id, sourceId: `source_${id}`, role: 'auto', label: id, description: '' });
const project = refs => ({ targetSeconds: 60, idea: '', script: '', style: '', language: 'English', spokenLanguage: 'English', references: refs,
  referenceAnalysis: refs.map(ref => ({ referenceId: ref.id, description: `Verified ${ref.id} observation.` })) });
const story = refs => ({ title: 'An arrival changes the afternoon', synopsis: 'An arrival leads to discovery and departure.', bible: 'Consistent film treatment.',
  script: 'A visitor arrives. A discovery changes the afternoon. The visitor departs and the discovery remains.', endingPrompt: 'The visitor has departed.',
  characters: [], locations: [{ id: 'place', name: 'Place', description: 'A shared setting.', referenceIds: refs.map(ref => ref.id) }] });
function causal(current, value, repaired = false) {
  const allocation = directorCompactAllocation(current, { shotCount: 6 });
  return { filmTreatment: 'Consistent visual identity.', audioTreatment: 'One continuous film treatment.', initialState: 'The situation before the first event.',
    clips: Object.fromEntries(allocation.slots.map((slot, index) => [slot.id, { title: `Event ${index + 1}`, assignedEvent: `Perform event ${index + 1}.`,
      intendedChange: `Reach the earned consequence ${index + 1}.`, reachedState: `The result of event ${index + 1}${repaired ? ' reconciled' : ''}.`,
      transition: index ? 'cut' : 'opening', entryInstruction: 'Begin from the preceding consequence in a motivated new view.',
      castIds: [], locationId: value.locations[0].id, referenceIds: current.references.map(ref => ref.id) }])) };
}
const review = () => ({ storyCoverage: 'covered', endingCoverage: 'covered', authoredDirections: 'preserved', summary: 'The written sequence can be assessed.', findings: [] });
function mock(current, value, { boardConflict = false, failBoardReview = false, malformedRepair = false, failJoint = false } = {}) {
  let boardReviewCount = 0, writes = 0, admits = 0;
  return { get writes() { return writes; }, get admits() { return admits; }, async admit() { admits++; return { contextFits: true }; }, async generate(args) {
    if (args.schema.properties.initialState) {
      const prior = JSON.parse(args.messages[1].content).previousBoard;
      if (prior && malformedRepair) return { initialState: 'Invalid incomplete replacement.' };
      writes++; return causal(current, value, Boolean(prior));
    }
    if (args.schema.properties.directions) {
      if (failJoint) throw Object.assign(new Error('Joint response did not finish.'), { code: 'ai-output-truncated', partialOutput: '{"directions":' });
      return { directions: Object.fromEntries(Object.keys(args.schema.properties.directions.properties).map(id => [id, { shotId: id,
        segments: { segment_01: { visual: `${id} begins its assigned event.`, camera: 'Frame its action.', sound: '', dialogue: [] },
          segment_02: { visual: `${id} reaches its written consequence.`, camera: 'Frame its result.', sound: '', dialogue: [] } },
        fulfilledEvent: `${id} was performed.`, resultingState: `${id} actual written result, independent of editorial intention.` }])) };
    }
    const input = JSON.parse(args.messages[1].content);
    if (input.causalSequence) {
      if (failBoardReview) throw Object.assign(new Error('Review context capacity exceeded.'), { code: 'ai-context-too-large' });
      const result = review();
      if (boardConflict && !boardReviewCount++) result.findings = [{ kind: 'boundary', severity: 'contradiction', shotId: 'shot_001',
        leftFactId: input.causalSequence.clips[0].assignedEvent.factId, rightFactId: input.causalSequence.clips[0].reachedState.factId,
        explanation: 'The event and declared consequence need reconciliation.', repair: { target: 'plan', instruction: 'Reconcile this event and its earned result.' } }];
      return result;
    }
    return review();
  } };
}

test('event and own earned result are one model object; IDs, durations and boundary connections are app-owned', () => {
  const current = project([]), value = story([]), allocation = directorCompactAllocation(current, { shotCount: 6 }), board = causal(current, value);
  const schema = directorCompactCausalPlanSchema(current, value, allocation), plan = compileDirectorCompactCausalPlan(board, current, value, allocation);
  assert.equal(schema.properties.boundaries, undefined); assert.equal(schema.properties.initialState.type, 'string');
  for (const slot of allocation.slots) {
    const fields = schema.properties.clips.properties[slot.id].properties;
    assert.ok(fields.assignedEvent && fields.reachedState); assert.equal(fields.id, undefined); assert.equal(fields.duration, undefined);
    assert.equal(fields.startBoundaryId, undefined); assert.equal(fields.endBoundaryId, undefined);
  }
  assert.equal(plan.boundaries.boundary_000.state, board.initialState);
  for (const [index, slot] of allocation.slots.entries()) {
    assert.equal(plan.clips[slot.id].duration, slot.duration);
    assert.equal(plan.boundaries[allocation.boundaryIds[index + 1]].state, board.clips[slot.id].reachedState);
    if (index) assert.equal(plan.clips[allocation.slots[index - 1].id].endBoundaryId, plan.clips[slot.id].startBoundaryId);
  }
  const changed = structuredClone(board); changed.clips.shot_001.duration = 10;
  assert.throws(() => normalizeDirectorCompactCausalPlan(changed, current, value, allocation), /not expected/);
  const input = JSON.parse(directorCompactCausalPlanMessages(current, value, allocation)[1].content);
  assert.equal(input.completeStory.script, value.script); assert.equal(JSON.stringify(schema).length < 16384, true);
});
for (const [name, refs] of [['empty', []], ['animal', [reference('animal')]], ['landscape', [reference('landscape')]], ['mixed', [reference('portrait'), reference('landscape')]]]) {
  test(`common causal workflow keeps ${name} input/story and planned/written results separate`, async () => {
    const current = project(refs), value = story(refs), before = structuredClone({ current, value }), runtime = mock(current, value), records = [];
    const result = await runDirectorCompactCausalPlan({ runtime, project: current, modelId: 'same-model', sharedStory: value, onRecord: entry => records.push(entry),
      generateOptions: { seed: 123 }, stageGenerateOptions: { default: { reasoningTokens: 0, samplingProfile: 'default' }, 'whole-plan-review': { reasoningTokens: 1024, samplingProfile: 'grounded' } } });
    assert.equal(result.actualCalls, 4); assert.equal(result.expectedCalls, 4); assert.equal(records.length, 4);
    assert.deepEqual(result.calls.map(call => call.stage), ['causal-board', 'causal-board-review', 'joint-film-direction', 'whole-plan-review']);
    assert.deepEqual({ current, value }, before); assert.equal(result.structure.originalStoryUnchanged, true); assert.equal(result.structure.inputUnchanged, true);
    assert.equal(result.plan.shots.length, 6); assert.equal(result.productionExecutable, false); assert.equal(result.writtenSemanticAssessment.mediaVerified, false);
    assert.notEqual(result.plan.shots[0].endState, result.plan.shots[0].direction.resultingState);
    for (const call of result.calls.filter(call => call.stage.includes('review'))) {
      assert.equal(call.request.samplingProfile, 'grounded'); assert.equal(call.request.reasoningTokens, 1024);
    }
    assert.ok(result.calls.every(call => call.request.seed === 123)); assert.equal(runtime.writes, 1); assert.equal(runtime.admits, 3);
  });
}
test('board review pairs actual assigned event, own result and entries in original chronology with app fact evidence', () => {
  const current = project([]), value = story([]), allocation = directorCompactAllocation(current), board = causal(current, value);
  const input = JSON.parse(directorCompactCausalReviewMessages(current, value, board, allocation)[1].content);
  assert.deepEqual(input.causalSequence.clips.map(clip => clip.id), allocation.slots.map(slot => slot.id));
  assert.equal(input.causalSequence.clips[0].assignedEvent.text, board.clips.shot_001.assignedEvent);
  assert.equal(input.causalSequence.clips[0].reachedState.text, board.clips.shot_001.reachedState);
  assert.equal(input.causalSequence.clips[1].entryInstruction.text, board.clips.shot_002.entryInstruction);
  assert.ok(input.causalSequence.clips[0].reachedState.factId); assert.equal(input.authoritativePlan, undefined);
});
test('one atomic board reconciliation rebuilds every shared boundary and then writes a fresh joint timeline', async () => {
  const current = project([]), value = story([]), runtime = mock(current, value, { boardConflict: true });
  const result = await runDirectorCompactCausalPlan({ runtime, project: current, modelId: 'same-model', sharedStory: value, maxRepairPasses: 1 });
  assert.equal(result.actualCalls, 6); assert.equal(result.boardRepairs.length, 1); assert.equal(result.boardReviews.length, 2); assert.equal(runtime.writes, 2);
  assert.equal(result.boardReviewVersions.length, 2); assert.notEqual(result.boardReviewVersions[0].boardHash, result.boardReviewVersions[1].boardHash);
  assert.equal(result.boardReviewVersions[0].storyHash, result.boardReviewVersions[1].storyHash);
  assert.equal(result.boardRepairs[0].status, 'structurally-replaced'); assert.match(result.boardRepairs[0].before.clips.shot_001.reachedState, /event 1\.$/);
  assert.match(result.boardRepairs[0].after.clips.shot_001.reachedState, /reconciled/);
  const jointInput = JSON.parse(result.calls.find(call => call.stage === 'joint-film-direction').request.messages[1].content);
  assert.deepEqual(jointInput.authoritativePlan, result.authoritativePlan);
  assert.match(jointInput.authoritativePlan.boundaries.boundary_001.state, /reconciled/);
  assert.equal(result.calls.filter(call => call.stage === 'joint-film-direction').length, 1); assert.deepEqual(result.story, value);
});
test('unavailable board review keeps the board and records unknown semantic agreement rather than zero contradictions', async () => {
  const current = project([]), value = story([]);
  const result = await runDirectorCompactCausalPlan({ runtime: mock(current, value, { failBoardReview: true }), project: current, modelId: 'same-model', sharedStory: value, maxFormatAttempts: 2 });
  assert.equal(result.status, 'complete'); assert.equal(result.boardReview, null); assert.equal(result.boardSemanticAssessment.contradictions, null);
  assert.equal(result.boardReviewDiagnostics[0].error.code, 'ai-context-too-large'); assert.equal(result.plan.shots.length, 6);
  assert.equal(result.boardReviewVersions[0].status, 'unavailable'); assert.equal(result.boardReviewVersions[0].review, null);
  assert.equal(result.productionExecutable, false); assert.equal(result.actualCalls, 4);
});
test('an impossible output/context budget is rejected before any model or admission call', async () => {
  const current = project([]), value = story([]), runtime = mock(current, value);
  await assert.rejects(runDirectorCompactCausalPlan({ runtime, project: current, modelId: 'same-model', sharedStory: value,
    contextTokens: 4096, maxTokens: 4096 }), /supported native input\/output budgets/);
  assert.equal(runtime.writes, 0); assert.equal(runtime.admits, 0);
});
test('invalid atomic replacement retains its rejected candidate and untouched valid board without pretending it was repaired', async () => {
  const current = project([]), value = story([]);
  const result = await runDirectorCompactCausalPlan({ runtime: mock(current, value, { boardConflict: true, malformedRepair: true }), project: current, modelId: 'same-model', sharedStory: value,
    maxFormatAttempts: 2, maxRepairPasses: 1 });
  assert.equal(result.boardRepairs[0].status, 'failed-unresolved'); assert.deepEqual(result.boardRepairs[0].before, result.boardRepairs[0].after);
  assert.equal(result.boardRepairs[0].rejectedCandidates.length, 2); assert.equal(result.boardSemanticAssessment.contradictions, 1);
  assert.equal(result.actualCalls, 6); assert.deepEqual(result.story, value);
});
test('joint truncation retains completed board and raw partial answer instead of hiding a failed generation', async () => {
  const current = project([]), value = story([]);
  await assert.rejects(runDirectorCompactCausalPlan({ runtime: mock(current, value, { failJoint: true }), project: current, modelId: 'same-model', sharedStory: value }), error => {
    assert.equal(error.compactResult.status, 'failed'); assert.ok(error.compactResult.causalBoard); assert.equal(error.compactResult.plan.shots.length, 6);
    assert.equal(error.compactResult.calls.at(-1).error.partialOutput, '{"directions":'); assert.equal(error.compactResult.productionExecutable, false); return true;
  });
});
test('all four progress stages keep their actual call number after onRecord has appended the completed call', async () => {
  const current = project([]), value = story([]), progress = [], completedRecords = [];
  const result = await runDirectorCompactCausalPlan({ runtime: mock(current, value), project: current, modelId: 'same-model', sharedStory: value,
    onProgress: event => progress.push(structuredClone(event)),
    onRecord: async record => { completedRecords.push(structuredClone(record)); await Promise.resolve(); } });
  const stages = ['causal-board', 'causal-board-review', 'joint-film-direction', 'whole-plan-review'];
  for (const [index, stage] of stages.entries()) {
    const events = progress.filter(event => event.stage === stage);
    assert.deepEqual(events.map(event => event.status), ['running', 'complete']);
    assert.deepEqual(events.map(event => event.number), [index + 1, index + 1]);
    assert.equal(completedRecords[index].number, index + 1);
  }
  assert.equal(progress.at(-1).stage, 'whole-plan-review'); assert.equal(progress.at(-1).number, 4);
  assert.equal(result.actualCalls, 4); assert.equal(completedRecords.length, 4);
});
