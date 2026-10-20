import test from 'node:test';
import assert from 'node:assert/strict';
import { directorCompactAllocation } from '../backend/director-compact-plan.mjs';
import { directorCompactWritingContractAllocationMessages, DIRECTOR_COMPACT_WRITING_CONTRACT_SCOPE } from '../backend/director-compact-writing-contract.mjs';
import { directorCompactCausalReviewMessages } from '../backend/director-compact-causal-plan.mjs';
import { directorCompactScreenEventsPlanMessages, directorCompactScreenEventsPlanReviewMessages,
  DIRECTOR_COMPACT_SCREEN_EVENTS_PLAN_SCOPE, runDirectorCompactScreenEventsPlan } from '../backend/director-compact-screen-events-plan.mjs';

const clone = structuredClone;
function fixture(kind) {
  const references = kind === 'empty' ? [] : [{ id: 'ref', role: 'auto', description: `${kind} source.`, label: kind, sourceId: 'asset' }];
  const project = { targetSeconds: 60, language: 'English', spokenLanguage: 'Korean', idea: '원래 요청.\n', script: '', style: 'Original style.',
    references, referenceAnalysis: references.map(ref => ({ referenceId: ref.id, description: 'Complete original observation.', details: ['A retained detail.'] })), comments: ['원문 메모.'] };
  const story = { title: 'An original film', synopsis: 'A quiet change develops.', bible: 'Original world facts.', script: 'One continuous story.\n',
    endingPrompt: 'An intentionally open final observation.', characters: [], locations: [{ id: 'place', name: 'Place', description: 'One physical setting.', referenceIds: references.map(ref => ref.id) }] };
  const allocation = directorCompactAllocation(project);
  const board = { filmTreatment: 'An original visual treatment.', audioTreatment: '', initialState: 'The initial physical situation.',
    clips: Object.fromEntries(allocation.slots.map((slot, i) => [slot.id, { title: `Moment ${i + 1}`, assignedEvent: `An observable event ${i + 1}.`,
      intendedChange: 'Its role in this film.', reachedState: `The reached physical situation ${i + 1}.`, transition: i ? 'cut' : 'opening',
      entryInstruction: 'A framing proposal.', castIds: [], locationId: 'place', referenceIds: references.map(ref => ref.id) }])) };
  return { project, story, allocation, board };
}

for (const kind of ['empty', 'animal', 'landscape', 'person', 'quiet-open']) test(`${kind}: both source payloads and protocol remain unchanged while Plan author/reviewer instructions change`, () => {
  const { project, story, allocation, board } = fixture(kind), options = { previousBoard: clone(board), correction: [{ instruction: 'An exact prior review note.\n' }] };
  const before = clone({ project, story, allocation, board, options });
  const originalWriter = directorCompactWritingContractAllocationMessages(project, story, allocation, options);
  const writer = directorCompactScreenEventsPlanMessages(project, story, allocation, options);
  assert.equal(writer[1].content, originalWriter[1].content);
  assert.notEqual(writer[0].content, originalWriter[0].content);
  const originalReview = directorCompactCausalReviewMessages(project, story, board, allocation);
  const review = directorCompactScreenEventsPlanReviewMessages(project, story, board, allocation);
  assert.equal(review[1].content, originalReview[1].content);
  assert.notEqual(review[0].content, originalReview[0].content);
  assert.deepEqual({ project, story, allocation, board, options }, before);
});

test('the optional scope retains existing grammar, normalization, compiler and other stage factories', () => {
  for (const key of ['boardSchema', 'normalizeBoard', 'compileBoard', 'reviewSchema', 'normalizeReview', 'jointMessages'])
    assert.equal(DIRECTOR_COMPACT_SCREEN_EVENTS_PLAN_SCOPE[key], DIRECTOR_COMPACT_WRITING_CONTRACT_SCOPE[key]);
  assert.equal(DIRECTOR_COMPACT_SCREEN_EVENTS_PLAN_SCOPE.boardMessages, directorCompactScreenEventsPlanMessages);
  assert.equal(DIRECTOR_COMPACT_SCREEN_EVENTS_PLAN_SCOPE.reviewMessages, directorCompactScreenEventsPlanReviewMessages);
});

test('the explicit runner ends after Plan/review, records actual candidate messages, and cannot enable later writing via options', async () => {
  const { project, story, allocation, board } = fixture('empty'), before = clone({ project, story }), requests = [], records = [];
  const runtime = { async admit() { return { contextFits: true }; }, async generate(request) {
    requests.push(clone(request));
    if (request.schema.properties.initialState) return clone(board);
    assert.ok(JSON.parse(request.messages[1].content).causalSequence);
    return { storyCoverage: 'unclear', endingCoverage: 'unclear', authoredDirections: 'preserved', summary: 'An advisory written assessment.', findings: [] };
  } };
  const output = await runDirectorCompactScreenEventsPlan({ runtime, project, story, modelId: 'existing-model', planOnly: false,
    generateOptions: { seed: 141000 }, onRecord: record => records.push(record) });
  assert.equal(requests.length, 2); assert.equal(output.actualCalls, 2); assert.equal(output.expectedCalls, 2);
  assert.equal(output.filmResult, null); assert.equal(output.productionExecutable, false);
  assert.deepEqual(output.directions || [], []); assert.deepEqual(output.story, story); assert.deepEqual({ project, story }, before);
  assert.deepEqual(requests[0].messages, directorCompactScreenEventsPlanMessages(project, story, allocation));
  assert.deepEqual(requests[1].messages, directorCompactScreenEventsPlanReviewMessages(project, story, board, allocation));
  assert.deepEqual(records.map(record => record.request.messages), requests.map(request => request.messages));
  assert.equal(output.writtenSemanticAssessment.mediaVerified, false);
  assert.equal(output.boardReview.storyCoverage, 'unclear');
});
