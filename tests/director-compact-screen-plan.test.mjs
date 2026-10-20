import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { directorCompactAllocation, directorCompactEvidenceFacts, directorCompactSemanticReviewSchema, directorCompactSemanticReviewMessages } from '../backend/director-compact-plan.mjs';
import { directorCompactScreenPlanSchema, normalizeDirectorCompactScreenPlan, compileDirectorCompactScreenPlan,
  directorCompactScreenPlanningContext, directorCompactScreenReviewMessages, normalizeDirectorCompactScreenReview,
  runDirectorCompactScreenPlan } from '../backend/director-compact-screen-plan.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const project = { targetSeconds: 60, language: 'English', spokenLanguage: 'English', idea: '', script: '', style: '', references: [], referenceAnalysis: [] };
const story = { title: 'Test', synopsis: 'Events lead to a result.', bible: 'One treatment.', script: 'First action. Last consequence.',
  endingPrompt: 'The ending remains.', characters: [], locations: [{ id: 'place', name: 'Place', description: 'Setting.', referenceIds: [] }] };
const allocation = directorCompactAllocation(project);
function screenBoard(interpretation = 'An image and its changing relation express the intended meaning. 해석 원문도 그대로 유지.') {
  return { filmTreatment: 'One film treatment.', audioTreatment: 'One continuous sound.', initialState: 'The before situation.', creativeInterpretation: interpretation,
    clips: Object.fromEntries(allocation.slots.map((slot, index) => [slot.id, { title: `Event ${index + 1}`, screenAction: `The screen depicts event ${index + 1}.`,
      storyMeaning: `The viewer can infer meaning ${index + 1}.`, observableResult: `The visible or audible result ${index + 1}.`,
      transition: index ? 'cut' : 'opening', entryInstruction: 'Reframe the reached facts.', castIds: [], locationId: 'place', referenceIds: [] }])) };
}
const review = () => ({ storyCoverage: 'covered', endingCoverage: 'covered', authoredDirections: 'preserved', summary: 'Compare the depicted screen evidence.', findings: [] });
function mockRuntime({ repair = false } = {}) {
  let boardReviewCount = 0;
  return { async generate(args) {
    if (args.schema.properties.creativeInterpretation) {
      const input = JSON.parse(args.messages[1].content);
      return screenBoard(input.previousBoard ? 'Reconciled creative interpretation remains separate from original Story.' : undefined);
    }
    if (args.schema.properties.directions) return { directions: Object.fromEntries(Object.keys(args.schema.properties.directions.properties).map(id => [id, {
      shotId: id, segments: { segment_01: { visual: 'Begin the actual screen event.', camera: 'Frame the event.', sound: '', dialogue: [] },
        segment_02: { visual: 'Show its consequence.', camera: 'Frame the observable result.', sound: '', dialogue: [] } }, fulfilledEvent: 'The screen event happened.', resultingState: 'The actual written consequence.' }])) };
    const input = JSON.parse(args.messages[1].content), result = review();
    if (repair && input.causalSequence && !boardReviewCount++) result.findings = [{ kind: 'story-coverage', severity: 'contradiction', shotId: 'shot_006',
      leftFactId: input.causalSequence.clips[5].storyMeaning.factId, rightFactId: input.causalSequence.clips[5].observableResult.factId,
      explanation: 'The proposed result needs stronger screen evidence.', repair: { target: 'plan', instruction: 'Express this meaning in compatible depicted consequences.' } }];
    return result;
  } };
}
test('screen schema maps three original fields exactly into strict canonical plan without creative aliases', () => {
  const raw = screenBoard(), before = structuredClone(raw), schema = directorCompactScreenPlanSchema(project, story, allocation);
  assert.ok(schema.properties.clips.properties.shot_001.properties.screenAction); assert.equal(schema.properties.clips.properties.shot_001.properties.assignedEvent, undefined);
  assert.deepEqual(normalizeDirectorCompactScreenPlan(raw, project, story, allocation), raw);
  const plan = compileDirectorCompactScreenPlan(raw, project, story, allocation);
  assert.equal(plan.clips.shot_001.assignedEvent, raw.clips.shot_001.screenAction); assert.equal(plan.clips.shot_001.intendedChange, raw.clips.shot_001.storyMeaning);
  assert.equal(plan.boundaries.boundary_001.state, raw.clips.shot_001.observableResult);
  assert.equal(plan.creativeInterpretation, undefined); assert.equal(plan.clips.shot_001.screenAction, undefined); assert.deepEqual(raw, before);
});
test('scope reuse keeps four calls and transmits raw creative interpretation explicitly to joint and fact review', async () => {
  const before = structuredClone({ project, story }), result = await runDirectorCompactScreenPlan({ runtime: mockRuntime(), project, modelId: 'same-model', sharedStory: story });
  assert.equal(result.actualCalls, 4); assert.deepEqual(result.calls.map(call => call.stage), ['screen-board', 'screen-board-review', 'joint-film-direction', 'whole-plan-review']);
  assert.deepEqual(result.screenBoard, result.causalBoard); assert.equal(result.screenBoard.creativeInterpretation, screenBoard().creativeInterpretation);
  assert.equal(result.planningContext.creativeInterpretation, result.screenBoard.creativeInterpretation);
  assert.equal(result.planningContext.rawInterpretationHash, hash(result.screenBoard.creativeInterpretation));
  const joint = JSON.parse(result.calls[2].request.messages[1].content), film = JSON.parse(result.calls[3].request.messages[1].content);
  assert.equal(joint.planningContext.value.creativeInterpretation, result.screenBoard.creativeInterpretation);
  assert.equal(film.planningContext.value.creativeInterpretation.text, result.screenBoard.creativeInterpretation);
  assert.equal(film.planningContext.value.origin, result.planningContext.origin);
  assert.equal(film.planningContext.value.rawInterpretationHash, result.planningContext.rawInterpretationHash);
  assert.match(film.planningContext.sourceLabel, /separate from original Story/); assert.ok(film.planningContext.value.creativeInterpretation.factId);
  assert.deepEqual({ project, story }, before); assert.equal(result.structure.originalStoryUnchanged, true); assert.equal(result.productionExecutable, false);
});
test('creative interpretation is app-resolved plan evidence and cannot become an original story or media approval', () => {
  const raw = screenBoard(), context = directorCompactScreenPlanningContext(raw), plan = compileDirectorCompactScreenPlan(raw, project, story, allocation);
  const ledger = directorCompactEvidenceFacts(project, story, plan, allocation, [], { planningContext: context });
  assert.equal(ledger.sources.planningContext.value.origin, context.origin);
  assert.equal(ledger.sources.planningContext.value.rawInterpretationHash, context.rawInterpretationHash);
  assert.equal(ledger.facts.some(fact => ['planningContext.origin', 'planningContext.rawInterpretationHash'].includes(fact.sourcePath)), false);
  const interpretationFact = ledger.facts.find(fact => fact.sourcePath === 'planningContext.creativeInterpretation');
  const messages = directorCompactScreenReviewMessages(project, story, raw, allocation), input = JSON.parse(messages[1].content), reply = review();
  reply.findings = [{ kind: 'story-coverage', severity: 'uncertainty', shotId: 'shot_006', leftFactId: interpretationFact.id,
    rightFactId: input.causalSequence.clips[5].observableResult.factId, explanation: 'The intended interpretation requires screen evidence.', repair: { target: 'none', instruction: '' } }];
  const output = normalizeDirectorCompactScreenReview(reply, project, story, raw, allocation);
  assert.equal(output.findings[0].leftEvidence.scope, 'plan'); assert.equal(output.findings[0].leftEvidence.quote, raw.creativeInterpretation);
  assert.equal(output.findings[0].severity, 'uncertainty'); assert.equal(output.passed, undefined);
  assert.match(messages[0].content, /deliberate open ending/); assert.match(messages[0].content, /impose no genre/);
});
test('atomic scope repair preserves each raw interpretation version and sends the new context to fresh joint writing', async () => {
  const result = await runDirectorCompactScreenPlan({ runtime: mockRuntime({ repair: true }), project, modelId: 'same-model', sharedStory: story, maxRepairPasses: 1 });
  assert.equal(result.actualCalls, 6); assert.equal(result.boardRepairs.length, 1);
  assert.equal(result.boardRepairs[0].before.creativeInterpretation, screenBoard().creativeInterpretation);
  assert.notEqual(result.boardRepairs[0].before.creativeInterpretation, result.screenBoard.creativeInterpretation);
  assert.notEqual(result.boardReviewVersions[0].boardHash, result.boardReviewVersions[1].boardHash);
  const joint = JSON.parse(result.calls.find(call => call.stage === 'joint-film-direction').request.messages[1].content);
  assert.equal(joint.planningContext.value.creativeInterpretation, result.screenBoard.creativeInterpretation);
  assert.deepEqual(result.story, story); assert.equal(result.productionExecutable, false);
});
test('empty creative interpretation is preserved as empty, without an invented filler or extra AI stage', async () => {
  const runtime = mockRuntime(), native = runtime.generate; runtime.generate = async args => {
    const output = await native(args); if (args.schema.properties.creativeInterpretation) output.creativeInterpretation = ''; return output;
  };
  const result = await runDirectorCompactScreenPlan({ runtime, project, modelId: 'same-model', sharedStory: story });
  assert.equal(result.actualCalls, 4); assert.equal(result.screenBoard.creativeInterpretation, ''); assert.equal(result.planningContext.creativeInterpretation, '');
});
test('without planning context the prior schema, messages and fact tree remain byte-identical', () => {
  // Digests captured before optional context support was added. This fixture
  // proves the default writer/reviewer request did not acquire hidden text.
  const plan = { filmTreatment: 'Film.', audioTreatment: 'Audio.', boundaries: Object.fromEntries(allocation.boundaryIds.map(id => [id, { id, state: 'World ' + id }])),
    clips: Object.fromEntries(allocation.slots.map((slot, index) => [slot.id, { ...slot, title: 'Clip', assignedEvent: 'Action.', intendedChange: 'Consequence.',
      transition: index ? 'cut' : 'opening', entryInstruction: 'Begin.', startBoundaryId: allocation.boundaryIds[index], endBoundaryId: allocation.boundaryIds[index + 1],
      castIds: [], locationId: 'place', referenceIds: [] }])) };
  const directions = allocation.slots.map(slot => ({ shotId: slot.id, segments: [{ start: 0, end: 5, visual: 'Act.', camera: 'Frame.', sound: '', dialogue: [] },
    { start: 5, end: 10, visual: 'Result.', camera: 'Hold.', sound: '', dialogue: [] }], fulfilledEvent: 'Acted.', resultingState: 'Reached.' }));
  assert.equal(hash(directorCompactSemanticReviewSchema(project, story, plan, allocation, directions)), 'e69f36b3f67dced95db4cbc862f0c80ba0fe679b57f44e1acf2d4ba7c9aca984');
  assert.equal(hash(directorCompactSemanticReviewMessages(project, story, plan, allocation, directions)), '2f681e41a2b867fba725b17fabb1ea7dbf6d2e0978c1eb705332746a0937e7e1');
  assert.equal(hash(directorCompactEvidenceFacts(project, story, plan, allocation, directions)), 'da98fbff8d70392d900c505f41b58992798d48e77910433a1ddee1676a5ac76a');
});
