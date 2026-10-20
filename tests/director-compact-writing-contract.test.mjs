import test from 'node:test';
import assert from 'node:assert/strict';
import { directorCompactAllocation } from '../backend/director-compact-plan.mjs';
import { directorCompactNarrativeAllocationMessages, DIRECTOR_COMPACT_NARRATIVE_ALLOCATION_SCOPE } from '../backend/director-compact-narrative-allocation.mjs';
import { directorCompactChronologicalDirectionMessages } from '../backend/director-compact-chronological-direction.mjs';
import { directorCompactFilmDirectionSchema } from '../backend/director-compact-film-direction.mjs';
import { compileDirectorCompactCausalPlan } from '../backend/director-compact-causal-plan.mjs';
import { directorCompactWritingContractAllocationMessages, directorCompactWritingContractDirectionMessages,
  DIRECTOR_COMPACT_WRITING_CONTRACT_SCOPE, runDirectorCompactWritingContract } from '../backend/director-compact-writing-contract.mjs';

const clone = value => structuredClone(value);
function fixture(kind = 'empty') {
  const references = kind === 'empty' ? [] : [{ id: kind, sourceId: `source_${kind}`, role: 'auto', label: kind, description: 'Original reference text.' }];
  return { project: { targetSeconds: 60, idea: '', script: '', style: '', language: 'English', spokenLanguage: 'Korean', references,
    referenceAnalysis: references.map(ref => ({ referenceId: ref.id, description: 'Original source analysis.' })), comments: [] },
    story: { title: `A ${kind} film`, synopsis: 'A quiet change leaves an open question.', bible: 'World facts remain as supplied.',
      script: 'The initial situation changes gradually. Its quiet consequence remains visible. The last question stays open.',
      endingPrompt: 'The final question stays open.', characters: [], locations: [{ id: 'place', name: 'Place', description: 'Original setting.', referenceIds: references.map(ref => ref.id) }] } };
}
function makeBoard(project, story, repaired = false) {
  const allocation = directorCompactAllocation(project, { shotCount: 6 });
  return { filmTreatment: story.title, audioTreatment: 'a'.repeat(300), initialState: 'The initial situation before events.',
    clips: Object.fromEntries(allocation.slots.map((slot, index) => [slot.id, { title: `Moment ${index + 1}`, assignedEvent: `Assigned event ${index + 1}.`,
      intendedChange: `The event's story role ${index + 1}.`, reachedState: `Planned target ${index + 1}${repaired ? ', reconciled' : ''}.`,
      transition: index ? 'cut' : 'opening', entryInstruction: 'Enter from existing progress.', castIds: [], locationId: 'place', referenceIds: project.references.map(ref => ref.id) }])) };
}
function mockRuntime(project, story, { repairBoard = false } = {}) {
  let boardReviews = 0;
  return { async generate(request) {
    const input = JSON.parse(request.messages[1].content);
    if (request.schema.properties.initialState) return makeBoard(project, story, Boolean(input.previousBoard));
    if (request.schema.properties.directions) return { directions: Object.fromEntries(Object.keys(request.schema.properties.directions.properties).map(id => [id,
      { shotId: id, segments: { segment_01: { visual: 'The actual first window action.', camera: 'Its framing.', sound: '', dialogue: [] },
        segment_02: { visual: 'The actual second window consequence.', camera: 'Its framing.', sound: '', dialogue: [] } },
      fulfilledEvent: 'An independent written performed event.', resultingState: 'An independent written result, possibly unlike the target.' }])) };
    const value = { storyCoverage: 'unclear', endingCoverage: 'unclear', authoredDirections: 'preserved', summary: 'This is a fallible written review.', findings: [] };
    if (repairBoard && input.causalSequence && !boardReviews++) value.findings = [{ kind: 'boundary', severity: 'contradiction', shotId: 'shot_001',
      leftFactId: input.causalSequence.clips[0].assignedEvent.factId, rightFactId: input.causalSequence.clips[0].reachedState.factId,
      explanation: 'The event and its reached consequence need reconciliation.', repair: { target: 'plan', instruction: 'Reconcile these concrete facts.' } }];
    return value;
  } };
}

test('only system field guidance changes; original user JSON and corrections remain byte-identical', () => {
  const { project, story } = fixture('reference');
  project.script = 'HUMAN (quietly)\n' + '원래 대사와 exact authored words '.repeat(25); project.style = 'Preserve this original quiet style.';
  project.comments = ['Original human comment.'];
  const allocation = directorCompactAllocation(project), raw = makeBoard(project, story), plan = compileDirectorCompactCausalPlan(raw, project, story, allocation);
  const options = { previousBoard: raw, correction: [{ instruction: 'Exact original correction.' }] }, before = clone({ project, story, allocation, raw, plan, options });
  for (const [base, actual] of [
    [directorCompactNarrativeAllocationMessages(project, story, allocation, options), directorCompactWritingContractAllocationMessages(project, story, allocation, options)],
    [directorCompactChronologicalDirectionMessages(project, story, plan, allocation), directorCompactWritingContractDirectionMessages(project, story, plan, allocation)]
  ]) {
    assert.equal(actual.length, base.length); assert.equal(actual[1].content, base[1].content);
    assert.ok(actual[0].content.startsWith(base[0].content)); assert.notEqual(actual[0].content, base[0].content);
    assert.ok(actual[0].content.includes('Exact authored spoken words remain verbatim'));
    assert.ok(JSON.parse(actual[1].content).authority.suppliedScript.length > 240);
  }
  assert.deepEqual({ project, story, allocation, raw, plan, options }, before);
});
test('declared soft budgets stay below the actual unchanged hard caps and existing scope functions are shared', () => {
  const scope = DIRECTOR_COMPACT_WRITING_CONTRACT_SCOPE, base = DIRECTOR_COMPACT_NARRATIVE_ALLOCATION_SCOPE, { project, story } = fixture();
  for (const key of ['boardSchema', 'normalizeBoard', 'compileBoard', 'reviewSchema', 'reviewMessages', 'normalizeReview']) assert.equal(scope[key], base[key]);
  const allocation = directorCompactAllocation(project), schema = scope.boardSchema(project, story, allocation);
  assert.equal(JSON.stringify(schema), JSON.stringify(base.boardSchema(project, story, allocation)));
  const guide = scope.boardMessages(project, story, allocation)[0].content, clip = schema.properties.clips.properties.shot_001.properties;
  for (const [name, aim, field] of [['filmTreatment', 180, schema.properties.filmTreatment], ['audioTreatment', 160, schema.properties.audioTreatment],
    ['initialState', 180, schema.properties.initialState], ['clip.title', 40, clip.title], ['assignedEvent', 240, clip.assignedEvent],
    ['intendedChange', 140, clip.intendedChange], ['reachedState', 220, clip.reachedState], ['entryInstruction', 150, clip.entryInstruction]]) {
    assert.ok(aim < field.maxLength); assert.ok(guide.includes(`${name}:`)); assert.ok(guide.includes(`aim ${aim}, cap ${field.maxLength}`));
  }
  const plan = compileDirectorCompactCausalPlan(makeBoard(project, story), project, story, allocation), jointSchema = directorCompactFilmDirectionSchema(project, story, plan, allocation);
  const jointGuide = scope.jointMessages(project, story, plan, allocation)[0].content, segment = jointSchema.$defs.segment.properties,
    direction = jointSchema.properties.directions.properties.shot_001.properties;
  for (const [name, aim, field] of [['visual', 220, segment.visual], ['camera', 90, segment.camera], ['sound', 90, segment.sound],
    ['dialogue.delivery', 50, segment.dialogue.items.properties.delivery], ['fulfilledEvent', 160, direction.fulfilledEvent], ['resultingState', 240, direction.resultingState]]) {
    assert.ok(aim < field.maxLength); assert.ok(jointGuide.includes(`${name}:`)); assert.ok(jointGuide.includes(`aim ${aim}, cap ${field.maxLength}`));
  }
  assert.equal(segment.dialogue.items.properties.text.maxLength, 240); assert.ok(jointGuide.includes('no soft target, unchanged cap 240'));
  assert.equal(scope.stages, undefined); assert.equal(schema.properties.creativeInterpretation, undefined);
});
for (const kind of ['empty', 'animal', 'landscape', 'quiet-open']) test(`${kind} uses the same four-call flow without rejecting title-only or maximum-length prose or fabricating actual results`, async () => {
  const { project, story } = fixture(kind), before = clone({ project, story });
  const result = await runDirectorCompactWritingContract({ runtime: mockRuntime(project, story), project, sharedStory: story, modelId: 'fixed-model',
    stageGenerateOptions: { default: { reasoningTokens: 0, samplingProfile: 'default' }, 'whole-plan-review': { reasoningTokens: 1024, samplingProfile: 'grounded' } } });
  assert.equal(result.actualCalls, 4); assert.equal(result.expectedCalls, 4);
  assert.deepEqual(result.calls.map(c => c.stage), ['causal-board', 'causal-board-review', 'joint-film-direction', 'whole-plan-review']);
  assert.equal(result.causalBoard.filmTreatment, story.title); assert.equal(result.causalBoard.audioTreatment, 'a'.repeat(300));
  assert.equal(result.authoritativePlan.audioTreatment, result.calls[0].rawOutput.audioTreatment);
  assert.deepEqual({ project, story }, before); assert.deepEqual(result.story, story);
  assert.equal(result.structure.originalStoryUnchanged, true); assert.equal(result.structure.inputUnchanged, true);
  assert.equal(result.productionExecutable, false); assert.equal(result.boardSemanticAssessment.meaningGuaranteed, false); assert.equal(result.writtenSemanticAssessment.mediaVerified, false);
  const raw = result.calls[2].rawOutput.directions.shot_001, direction = result.plan.shots[0].direction;
  assert.equal(direction.fulfilledEvent, raw.fulfilledEvent); assert.equal(direction.resultingState, raw.resultingState);
  assert.notEqual(direction.resultingState, result.plan.shots[0].endState); assert.notEqual(direction.resultingState, direction.segments[1].visual);
  assert.equal(JSON.stringify(result.calls[2].request.schema), JSON.stringify(directorCompactFilmDirectionSchema(project, story, result.authoritativePlan, result.allocation)));
  assert.ok(result.calls.filter(c => c.stage.includes('review')).every(c => c.request.samplingProfile === 'grounded' && c.request.reasoningTokens === 1024));
});
test('existing finite repair uses the same source/correction JSON and carries fresh contract messages into chronological writing', async () => {
  const { project, story } = fixture();
  const result = await runDirectorCompactWritingContract({ runtime: mockRuntime(project, story, { repairBoard: true }), project, sharedStory: story,
    modelId: 'fixed-model', maxRepairPasses: 1 });
  assert.equal(result.actualCalls, 6); assert.equal(result.boardRepairs.length, 1);
  const repairCall = result.calls.find(c => c.stage === 'causal-board-repair'), original = directorCompactNarrativeAllocationMessages(project, story, result.allocation,
    { previousBoard: result.boardRepairs[0].before, correction: result.boardRepairs[0].conflicts });
  assert.equal(repairCall.request.messages[1].content, original[1].content); assert.ok(repairCall.request.messages[0].content.includes('filmTreatment:'));
  assert.ok(result.calls.find(c => c.stage === 'joint-film-direction').request.messages[0].content.includes('Writing guide for the existing fields'));
  assert.deepEqual(result.story, story); assert.equal(result.productionExecutable, false);
});
