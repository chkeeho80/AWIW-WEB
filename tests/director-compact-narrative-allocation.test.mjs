import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { directorCompactAllocation } from '../backend/director-compact-plan.mjs';
import { directorCompactCausalPlanSchema, directorCompactCausalPlanMessages, compileDirectorCompactCausalPlan,
  normalizeDirectorCompactCausalPlan, directorCompactCausalReviewSchema, directorCompactCausalReviewMessages,
  normalizeDirectorCompactCausalReview } from '../backend/director-compact-causal-plan.mjs';
import { directorCompactChronologicalDirectionMessages } from '../backend/director-compact-chronological-direction.mjs';
import { directorCompactFilmDirectionSchema } from '../backend/director-compact-film-direction.mjs';
import { directorCompactNarrativeAllocationMessages, DIRECTOR_COMPACT_NARRATIVE_ALLOCATION_SCOPE,
  runDirectorCompactNarrativeAllocation } from '../backend/director-compact-narrative-allocation.mjs';

const clone = value => structuredClone(value);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const reference = id => ({ id, sourceId: `source_${id}`, role: 'auto', label: id, description: `Original ${id} source.` });
const fixture = (kind = 'empty') => {
  const refs = kind === 'empty' ? [] : [reference(kind)];
  return { project: { targetSeconds: 60, idea: '', script: '', style: '', language: 'English', spokenLanguage: 'English', references: refs,
    referenceAnalysis: refs.map(ref => ({ referenceId: ref.id, description: `Observed ${kind} materials.`, details: ['Original detail.'] })), comments: [] },
    story: { title: `A ${kind} film`, synopsis: 'An opening develops into a changed situation.', bible: 'A shared setting and its operating facts.',
      script: 'A scene begins quietly. A gradual change develops. Its observable consequence remains as the film rests.',
      endingPrompt: 'A deliberate open question remains in the final image.', characters: [],
      locations: [{ id: 'place', name: 'Place', description: 'A shared physical setting.', referenceIds: refs.map(ref => ref.id) }] } };
};
const restoreStory = document => Object.fromEntries(Object.entries(document).map(([key, value]) => [key,
  ['title', 'synopsis', 'bible', 'script', 'endingPrompt'].includes(key) ? value.text : value]));
function board(project, story, replacement = false) {
  const allocation = directorCompactAllocation(project, { shotCount: 6 });
  return { filmTreatment: 'One visual treatment.', audioTreatment: 'One whole-film audio treatment.', initialState: 'The before situation.',
    clips: Object.fromEntries(allocation.slots.map((slot, index) => [slot.id, { title: `Moment ${index + 1}`, assignedEvent: `The assigned screen event ${index + 1}.`,
      intendedChange: `This event's story role ${index + 1}.`, reachedState: `Its planned consequence ${index + 1}${replacement ? ', reconciled' : ''}.`,
      transition: index ? 'cut' : 'opening', entryInstruction: 'A framing proposal from the reached facts.', castIds: [], locationId: story.locations[0].id,
      referenceIds: project.references.map(ref => ref.id) }])) };
}
const review = () => ({ storyCoverage: 'covered', endingCoverage: 'unclear', authoredDirections: 'preserved', summary: 'A fallible written assessment.', findings: [] });
function runtimeFor(project, story, { repairBoard = false, failBoardReview = false } = {}) {
  let boardReviews = 0;
  return { async admit() { return { contextFits: true }; }, async generate(request) {
    const input = JSON.parse(request.messages[1].content);
    if (request.schema.properties.initialState) return board(project, story, Boolean(input.previousBoard));
    if (request.schema.properties.directions) return { directions: Object.fromEntries(Object.keys(request.schema.properties.directions.properties).map(id => [id,
      { shotId: id, segments: { segment_01: { visual: 'Perform the assigned action.', camera: 'Frame its cause.', sound: '', dialogue: [] },
        segment_02: { visual: 'Depict the resulting situation.', camera: 'Frame its consequence.', sound: '', dialogue: [] } },
      fulfilledEvent: 'Independent event written by the mock.', resultingState: 'Independent actual written result.' }])) };
    const value = review();
    if (input.causalSequence) {
      if (failBoardReview) throw Object.assign(new Error('Review context unavailable.'), { code: 'ai-context-too-large' });
      if (repairBoard && !boardReviews++) value.findings = [{ kind: 'boundary', severity: 'contradiction', shotId: 'shot_001',
        leftFactId: input.causalSequence.clips[0].assignedEvent.factId, rightFactId: input.causalSequence.clips[0].reachedState.factId,
        explanation: 'This event and own result need reconciliation.', repair: { target: 'plan', instruction: 'Reconcile the cited event/result relationship.' } }];
    }
    return value;
  } };
}

test('source layer roles preserve each complete original Story value once and all authority/repair material exactly', () => {
  const { project, story } = fixture('reference');
  project.idea = '원래 사용자의 생각을 전량 보존.'; project.script = 'HUMAN (softly)\n원래 대사.\n\n원래 행동과 요청한 결말.';
  project.style = '조용한 스타일을 그대로 유지.'; project.comments = ['원본 코멘트.'];
  story.title = 'Unique title marker.'; story.synopsis = 'Unique overview marker.'; story.bible = 'Unique world marker.';
  story.script = 'Unique chronology marker.  원래 공백과 문장도 유지.\n'; story.endingPrompt = 'Unique ending marker. The last image adds a quiet afterglow.';
  const allocation = directorCompactAllocation(project), previousBoard = board(project, story), correction = [{ instruction: 'Original concrete correction.' }];
  const before = clone({ project, story, allocation, previousBoard, correction }), options = { previousBoard, correction };
  const original = JSON.parse(directorCompactCausalPlanMessages(project, story, allocation, options)[1].content);
  const messages = directorCompactNarrativeAllocationMessages(project, story, allocation, options), input = JSON.parse(messages[1].content);
  assert.deepEqual(restoreStory(input.storyDocument), original.completeStory);
  assert.equal(hash(restoreStory(input.storyDocument)), hash(original.completeStory)); assert.equal(input.completeStory, undefined);
  for (const key of ['title', 'synopsis', 'bible', 'script', 'endingPrompt']) {
    assert.equal(input.storyDocument[key].text, original.completeStory[key]); assert.ok(input.storyDocument[key].role);
    assert.equal(messages[1].content.split(JSON.stringify(original.completeStory[key])).length - 1, 1);
  }
  assert.deepEqual(input.storyDocument.characters, original.completeStory.characters); assert.deepEqual(input.storyDocument.locations, original.completeStory.locations);
  const { completeStory, ...originalOther } = original, { storyDocument, ...newOther } = input;
  assert.deepEqual(newOther, originalOther); assert.deepEqual({ project, story, allocation, previousBoard, correction }, before);
  assert.match(messages[0].content, /roles rather than authority ranks/); assert.match(messages[0].content, /redescribe the resolution or add an afterglow/);
  assert.match(messages[0].content, /open question/); assert.match(messages[0].content, /different developing phases/);
});
test('scope reuses the exact causal native grammar, compiler, normalizers and reviewers with chronological writing only', () => {
  const scope = DIRECTOR_COMPACT_NARRATIVE_ALLOCATION_SCOPE, { project, story } = fixture(), allocation = directorCompactAllocation(project);
  assert.equal(scope.boardSchema, directorCompactCausalPlanSchema); assert.equal(scope.compileBoard, compileDirectorCompactCausalPlan);
  assert.equal(scope.normalizeBoard, normalizeDirectorCompactCausalPlan); assert.equal(scope.reviewSchema, directorCompactCausalReviewSchema);
  assert.equal(scope.reviewMessages, directorCompactCausalReviewMessages); assert.equal(scope.normalizeReview, normalizeDirectorCompactCausalReview);
  assert.equal(scope.jointMessages, directorCompactChronologicalDirectionMessages);
  assert.equal(JSON.stringify(scope.boardSchema(project, story, allocation)), JSON.stringify(directorCompactCausalPlanSchema(project, story, allocation)));
  assert.equal(scope.boardSchema(project, story, allocation).properties.creativeInterpretation, undefined); assert.equal(scope.stages, undefined);
});
for (const kind of ['empty', 'animal', 'landscape', 'quiet-open']) test(`one common ${kind} flow preserves input/Story with four existing stages and independent actual results`, async () => {
  const { project, story } = fixture(kind), before = clone({ project, story }), records = [];
  const result = await runDirectorCompactNarrativeAllocation({ runtime: runtimeFor(project, story), project, sharedStory: story, modelId: 'fixed-model',
    generateOptions: { seed: 141000 }, stageGenerateOptions: { default: { reasoningTokens: 0, samplingProfile: 'default' },
      'whole-plan-review': { reasoningTokens: 1024, samplingProfile: 'grounded' } }, onRecord: entry => records.push(entry) });
  assert.equal(result.actualCalls, 4); assert.equal(result.expectedCalls, 4); assert.equal(records.length, 4);
  assert.deepEqual(result.calls.map(call => call.stage), ['causal-board', 'causal-board-review', 'joint-film-direction', 'whole-plan-review']);
  assert.deepEqual({ project, story }, before); assert.deepEqual(result.story, story); assert.equal(hash(result.story), hash(before.story));
  assert.equal(result.structure.inputUnchanged, true); assert.equal(result.structure.originalStoryUnchanged, true); assert.equal(result.structure.totalSeconds, 60);
  assert.equal(result.productionExecutable, false); assert.equal(result.boardSemanticAssessment.meaningGuaranteed, false); assert.equal(result.writtenSemanticAssessment.mediaVerified, false);
  const boardInput = JSON.parse(result.calls[0].request.messages[1].content), jointInput = JSON.parse(result.calls[2].request.messages[1].content);
  assert.equal(restoreStory(boardInput.storyDocument).endingPrompt, story.endingPrompt); assert.equal(boardInput.completeStory, undefined);
  assert.deepEqual(jointInput, JSON.parse(directorCompactChronologicalDirectionMessages(project, story, result.authoritativePlan, result.allocation)[1].content));
  assert.equal(JSON.stringify(result.calls[2].request.schema), JSON.stringify(directorCompactFilmDirectionSchema(project, story, result.authoritativePlan, result.allocation)));
  assert.notEqual(result.plan.shots[0].direction.resultingState, result.plan.shots[0].endState);
  assert.ok(result.calls.every(call => call.request.seed === 141000));
  assert.ok(result.calls.filter(call => call.stage.includes('review')).every(call => call.request.reasoningTokens === 1024 && call.request.samplingProfile === 'grounded'));
});
test('one atomic repair preserves original source layers and correction text, recompiles boundaries and freshly uses the chronological writer', async () => {
  const { project, story } = fixture(), original = clone({ project, story });
  const result = await runDirectorCompactNarrativeAllocation({ runtime: runtimeFor(project, story, { repairBoard: true }), project, sharedStory: story,
    modelId: 'fixed-model', maxRepairPasses: 1 });
  assert.equal(result.actualCalls, 6); assert.equal(result.boardRepairs.length, 1);
  assert.deepEqual(result.calls.map(call => call.stage), ['causal-board', 'causal-board-review', 'causal-board-repair', 'causal-board-rereview', 'joint-film-direction', 'whole-plan-review']);
  const repair = result.boardRepairs[0], repairInput = JSON.parse(result.calls[2].request.messages[1].content);
  assert.deepEqual(repairInput.previousBoard, repair.before); assert.deepEqual(repairInput.concreteCorrection, repair.conflicts);
  assert.deepEqual(restoreStory(repairInput.storyDocument), restoreStory(JSON.parse(result.calls[0].request.messages[1].content).storyDocument));
  assert.notEqual(result.boardReviewVersions[0].boardHash, result.boardReviewVersions[1].boardHash);
  assert.equal(result.boardReviewVersions[0].storyHash, result.boardReviewVersions[1].storyHash);
  const jointInput = JSON.parse(result.calls[4].request.messages[1].content);
  assert.equal(jointInput.shotBriefs[0].expectedAfter.state, repair.after.clips.shot_001.reachedState);
  assert.equal(jointInput.shotBriefs[1].startBoundaryId, jointInput.shotBriefs[0].expectedAfter.id);
  assert.deepEqual({ project, story }, original); assert.equal(result.productionExecutable, false);
});
test('unavailable advisory review retains the written board with unknown semantic agreement instead of manufactured quality approval', async () => {
  const { project, story } = fixture('quiet-open');
  const result = await runDirectorCompactNarrativeAllocation({ runtime: runtimeFor(project, story, { failBoardReview: true }), project, sharedStory: story,
    modelId: 'fixed-model', maxFormatAttempts: 2 });
  assert.equal(result.actualCalls, 4); assert.equal(result.boardReview, null); assert.equal(result.boardSemanticAssessment.contradictions, null);
  assert.equal(result.boardSemanticAssessment.evidenceGrounded, false); assert.equal(result.boardReviewDiagnostics[0].error.code, 'ai-context-too-large');
  assert.ok(result.causalBoard); assert.equal(result.productionExecutable, false); assert.deepEqual(result.story, story);
});
