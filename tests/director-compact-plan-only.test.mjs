import test from 'node:test';
import assert from 'node:assert/strict';
import { directorCompactAllocation } from '../backend/director-compact-plan.mjs';
import { runDirectorCompactCausalPlan } from '../backend/director-compact-causal-plan.mjs';

const project = { targetSeconds: 60, idea: '', script: '', style: '', language: 'English', spokenLanguage: 'English', references: [], referenceAnalysis: [] };
const story = { title: 'A changing afternoon', synopsis: 'A visitor arrives and leaves a discovery behind.', bible: 'A consistent setting.',
  script: 'A visitor arrives, makes a discovery and departs. The discovery remains.', endingPrompt: 'The discovery remains after departure.',
  characters: [], locations: [{ id: 'place', name: 'Place', description: 'A shared setting.', referenceIds: [] }],
  provenance: { source: 'immutable original story' } };
const review = () => ({ storyCoverage: 'covered', endingCoverage: 'covered', authoredDirections: 'preserved', summary: 'The sequence has been assessed.', findings: [] });
function board(repaired = false) {
  const allocation = directorCompactAllocation(project, { shotCount: 6 });
  return { filmTreatment: 'A consistent visual identity.', audioTreatment: '', initialState: 'Before the visitor arrives.',
    clips: Object.fromEntries(allocation.slots.map((slot, index) => [slot.id, { title: `Event ${index + 1}`, assignedEvent: `Perform event ${index + 1}.`,
      intendedChange: `Reach consequence ${index + 1}.`, reachedState: `Consequence ${index + 1}${repaired ? ' reconciled' : ''}.`,
      transition: index ? 'cut' : 'opening', entryInstruction: 'Begin from the preceding consequence.', castIds: [], locationId: 'place', referenceIds: [] }])) };
}
function mock({ conflict = false, reviewUnavailable = false, invalidFirstBoard = false, invalidRepair = false, cancelReview = null } = {}) {
  const requests = [], admissions = []; let writes = 0, reviews = 0;
  return { requests, admissions, async admit(request) { admissions.push(request); return { contextFits: true }; }, async generate(request) {
    requests.push(request);
    if (request.schema.properties.initialState) {
      const repairing = Boolean(JSON.parse(request.messages[1].content).previousBoard);
      if ((invalidFirstBoard && !writes++) || (repairing && invalidRepair)) return { initialState: 'Incomplete board.' };
      return board(repairing);
    }
    if (request.schema.properties.directions) return { directions: Object.fromEntries(Object.keys(request.schema.properties.directions.properties).map(id => [id,
      { shotId: id, segments: { segment_01: { visual: 'The assigned event begins.', camera: 'Follow the action.', sound: '', dialogue: [] },
        segment_02: { visual: 'The assigned event reaches its consequence.', camera: 'Show the consequence.', sound: '', dialogue: [] } },
      fulfilledEvent: 'The assigned event is shown.', resultingState: 'The consequence has been reached.' }])) };
    const input = JSON.parse(request.messages[1].content), result = review();
    if (input.causalSequence) {
      if (cancelReview) { cancelReview.abort(); request.signal.throwIfAborted(); }
      if (reviewUnavailable) throw Object.assign(new Error('Review capacity unavailable.'), { code: 'ai-context-too-large' });
      if (conflict && !reviews++) result.findings = [{ kind: 'boundary', severity: 'contradiction', shotId: 'shot_001',
        leftFactId: input.causalSequence.clips[0].assignedEvent.factId, rightFactId: input.causalSequence.clips[0].reachedState.factId,
        explanation: 'The cited event and its claimed consequence conflict.', repair: { target: 'plan', instruction: 'Reconcile this event and its consequence.' } }];
    }
    return result;
  } };
}
const options = runtime => ({ runtime, project, sharedStory: story, modelId: 'same-model', generateOptions: { seed: 321 } });

test('plan-only mode records two real calls and projects the complete board without timed directions or media claims', async () => {
  const before = structuredClone({ project, story }), runtime = mock(), records = [], progress = [];
  const result = await runDirectorCompactCausalPlan({ ...options(runtime), planOnly: true,
    onRecord: entry => records.push(entry), onProgress: entry => progress.push(entry),
    stageGenerateOptions: { 'whole-plan-review': { reasoningTokens: 1024, samplingProfile: 'grounded' } } });
  assert.equal(result.status, 'complete'); assert.equal(result.expectedCalls, 2); assert.equal(result.actualCalls, 2);
  assert.deepEqual(result.calls.map(call => call.stage), ['causal-board', 'causal-board-review']);
  assert.equal(records.length, 2); assert.equal(runtime.requests.length, 2); assert.equal(runtime.admissions.length, 2);
  assert.deepEqual(records.map(record => record.request), result.calls.map(call => call.request));
  assert.deepEqual(runtime.requests.map(({ signal, ...request }) => request), result.calls.map(call => call.request));
  assert.deepEqual(progress.map(event => [event.stage, event.status, event.number, event.expectedCalls]), [
    ['causal-board', 'running', 1, 2], ['causal-board', 'complete', 1, 2],
    ['causal-board-review', 'running', 2, 2], ['causal-board-review', 'complete', 2, 2] ]);
  assert.ok(result.calls.every(call => call.request.seed === 321));
  assert.equal(result.calls[1].request.reasoningTokens, 1024); assert.equal(result.calls[1].request.samplingProfile, 'grounded');
  assert.equal(result.planOnly, true); assert.equal(result.productionExecutable, false); assert.equal(result.mediaVerified, false);
  assert.equal(result.writtenSemanticAssessment.status, 'not-completed'); assert.equal(result.writtenSemanticAssessment.mediaVerified, false);
  assert.equal(result.filmResult, null); assert.equal(result.review, null); assert.deepEqual(result.reviews, []);
  assert.equal(Object.hasOwn(result, 'directions'), false); assert.equal(result.plan.shots.length, 6);
  assert.ok(result.plan.shots.every(shot => !Object.hasOwn(shot, 'direction')));
  assert.equal(result.plan.shots[0].storyEvent, result.causalBoard.clips.shot_001.assignedEvent);
  assert.equal(result.plan.shots[5].endState, result.causalBoard.clips.shot_006.reachedState);
  assert.match(result.readable, /Authoritative target: Consequence 6\./);
  assert.deepEqual({ project, story }, before); assert.deepEqual(result.story, story);
  assert.equal(result.structure.originalStoryUnchanged, true); assert.equal(result.structure.inputUnchanged, true);
});

test('default and explicit false retain identical four-call requests and timed output', async () => {
  const omitted = await runDirectorCompactCausalPlan(options(mock()));
  const explicit = await runDirectorCompactCausalPlan({ ...options(mock()), planOnly: false });
  const plan = await runDirectorCompactCausalPlan({ ...options(mock()), planOnly: true });
  assert.equal(omitted.expectedCalls, 4); assert.equal(omitted.actualCalls, 4); assert.equal(explicit.actualCalls, 4);
  assert.deepEqual(omitted.calls.map(call => call.stage), ['causal-board', 'causal-board-review', 'joint-film-direction', 'whole-plan-review']);
  assert.deepEqual(omitted.calls.map(call => call.request), explicit.calls.map(call => call.request));
  assert.deepEqual(plan.calls.map(call => call.request), omitted.calls.slice(0, 2).map(call => call.request));
  assert.deepEqual(omitted.plan, explicit.plan); assert.ok(omitted.plan.shots.every(shot => shot.direction));
  assert.equal(Object.hasOwn(omitted, 'planOnly'), false); assert.equal(Object.hasOwn(omitted, 'mediaVerified'), false);
});

test('plan-only option rejects non-booleans before any admission or model call', async () => {
  for (const planOnly of [null, 0, 1, '', 'true', {}, []]) {
    const runtime = mock();
    await assert.rejects(runDirectorCompactCausalPlan({ ...options(runtime), planOnly }), /boolean planOnly/);
    assert.equal(runtime.requests.length, 0); assert.equal(runtime.admissions.length, 0);
  }
});

test('a semantic contradiction is advisory and does not block a plan-only result without an opted-in repair', async () => {
  const result = await runDirectorCompactCausalPlan({ ...options(mock({ conflict: true })), planOnly: true });
  assert.equal(result.status, 'complete'); assert.equal(result.actualCalls, 2); assert.equal(result.reviewIsAdvisory, true);
  assert.equal(result.boardSemanticAssessment.contradictions, 1); assert.equal(result.boardSemanticAssessment.meaningGuaranteed, false);
  assert.equal(result.boardRepairs.length, 0); assert.equal(result.filmResult, null); assert.equal(result.productionExecutable, false);
});

test('plan-only mode retains one existing bounded board repair and rereview then stops', async () => {
  const result = await runDirectorCompactCausalPlan({ ...options(mock({ conflict: true })), planOnly: true, maxRepairPasses: 1 });
  assert.equal(result.expectedCalls, 2); assert.equal(result.actualCalls, 4);
  assert.deepEqual(result.calls.map(call => call.stage), ['causal-board', 'causal-board-review', 'causal-board-repair', 'causal-board-rereview']);
  assert.equal(result.boardRepairs.length, 1); assert.equal(result.boardReviews.length, 2);
  assert.equal(result.boardRepairs[0].status, 'structurally-replaced'); assert.match(result.plan.shots[0].endState, /reconciled/);
  assert.ok(result.plan.shots.every(shot => !Object.hasOwn(shot, 'direction'))); assert.deepEqual(result.story, story);
});

test('unavailable plan-only review preserves the plan with unknown semantics and no film call', async () => {
  const result = await runDirectorCompactCausalPlan({ ...options(mock({ reviewUnavailable: true })), planOnly: true, maxFormatAttempts: 2 });
  assert.equal(result.status, 'complete'); assert.equal(result.actualCalls, 2); assert.equal(result.boardReview, null);
  assert.equal(result.boardSemanticAssessment.contradictions, null); assert.equal(result.boardSemanticAssessment.evidenceGrounded, false);
  assert.equal(result.boardReviewVersions[0].status, 'unavailable'); assert.equal(result.boardReviewDiagnostics[0].error.code, 'ai-context-too-large');
  assert.equal(result.plan.shots.length, 6); assert.equal(result.filmResult, null);
});

test('plan-only format retries remain recorded actual calls rather than silently adding a stage', async () => {
  const result = await runDirectorCompactCausalPlan({ ...options(mock({ invalidFirstBoard: true })), planOnly: true, maxFormatAttempts: 2 });
  assert.equal(result.expectedCalls, 2); assert.equal(result.actualCalls, 3);
  assert.deepEqual(result.calls.map(call => [call.stage, call.attempt, call.status]), [
    ['causal-board', 1, 'failed'], ['causal-board', 2, 'complete'], ['causal-board-review', 1, 'complete'] ]);
  assert.equal(result.calls[0].formatRetryScheduled, true); assert.equal(result.calls[1].request.messages.length, 3);
});

test('failed bounded plan repair keeps the valid board and its unresolved advisory finding', async () => {
  const result = await runDirectorCompactCausalPlan({ ...options(mock({ conflict: true, invalidRepair: true })), planOnly: true, maxFormatAttempts: 2, maxRepairPasses: 1 });
  assert.equal(result.actualCalls, 4); assert.equal(result.boardRepairs[0].status, 'failed-unresolved');
  assert.equal(result.boardRepairs[0].rejectedCandidates.length, 2); assert.deepEqual(result.boardRepairs[0].before, result.causalBoard);
  assert.equal(result.boardSemanticAssessment.contradictions, 1); assert.equal(result.filmResult, null);
});

test('plan-only cancellation before generation makes no call; review cancellation retains the completed board', async () => {
  const before = new AbortController(), idle = mock(); before.abort();
  await assert.rejects(runDirectorCompactCausalPlan({ ...options(idle), planOnly: true, signal: before.signal }), error => {
    assert.equal(error.compactResult.status, 'cancelled'); assert.equal(error.compactResult.actualCalls, 0); return true;
  });
  assert.equal(idle.requests.length, 0); assert.equal(idle.admissions.length, 0);
  const during = new AbortController(), runtime = mock({ cancelReview: during });
  await assert.rejects(runDirectorCompactCausalPlan({ ...options(runtime), planOnly: true, signal: during.signal }), error => {
    const result = error.compactResult;
    assert.equal(result.status, 'cancelled'); assert.equal(result.actualCalls, 2); assert.equal(result.expectedCalls, 2);
    assert.equal(result.calls[1].status, 'cancelled'); assert.equal(result.plan.shots.length, 6); assert.equal(result.filmResult, null);
    assert.equal(result.productionExecutable, false); assert.deepEqual(result.story, story); return true;
  });
});

test('plan-only cancellation after the last recorded review is not reported as completion', async () => {
  const controller = new AbortController();
  await assert.rejects(runDirectorCompactCausalPlan({ ...options(mock()), planOnly: true, signal: controller.signal,
    onRecord: record => { if (record.stage === 'causal-board-review') controller.abort(); } }), error => {
    assert.equal(error.compactResult.status, 'cancelled'); assert.equal(error.compactResult.calls[1].status, 'complete');
    assert.equal(error.compactResult.actualCalls, 2); assert.equal(error.compactResult.filmResult, null); return true;
  });
});
