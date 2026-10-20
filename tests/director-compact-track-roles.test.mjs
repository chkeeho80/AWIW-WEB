import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { directorCompactAllocation, reviewDirectorCompactPlan } from '../backend/director-compact-plan.mjs';
import { compileDirectorCompactCausalPlan } from '../backend/director-compact-causal-plan.mjs';
import { directorCompactFilmDirectionSchema, normalizeDirectorCompactFilmDirection } from '../backend/director-compact-film-direction.mjs';
import { directorCompactWritingContractDirectionMessages, DIRECTOR_COMPACT_WRITING_CONTRACT_SCOPE } from '../backend/director-compact-writing-contract.mjs';
import { directorCompactTrackRolesDirectionMessages, DIRECTOR_COMPACT_TRACK_ROLES_SCOPE,
  runDirectorCompactTrackRoles } from '../backend/director-compact-track-roles.mjs';

const clone = value => structuredClone(value), hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const authored = '나레이터: 우리는 영화를 만들고 있어. The camera is part of our story.';
function fixture(kind = 'person') {
  const references = kind === 'empty' ? [] : [{ id: kind, sourceId: `source_${kind}`, role: 'auto', label: kind, description: 'Original reference description.' }];
  return { project: { targetSeconds: 60, idea: '', script: `NARRATOR (quietly)\n${authored}\n`, style: 'Original human style.', language: 'English', spokenLanguage: 'English',
    references, referenceAnalysis: references.map(ref => ({ referenceId: ref.id, description: 'Original observation.' })), comments: ['An open ending is intended.'] },
    story: { title: `A ${kind} film`, synopsis: 'A quiet change leaves an open question.', bible: 'Original identities and world.',
      script: `One change develops quietly. An intentional narrated line is heard.\nNARRATOR\n${authored}\n\nThe last question stays open.`,
      endingPrompt: 'The last question stays open.', characters: kind === 'landscape' ? [] : [{ id: 'voice', name: 'Voice', appearance: 'Original identity.', referenceIds: references.map(ref => ref.id) }],
      locations: [{ id: 'place', name: 'Place', description: 'Original setting.', referenceIds: [] }] } };
}
function board(project, story, revised = false) {
  const allocation = directorCompactAllocation(project, { shotCount: 6 });
  return { filmTreatment: 'Original visual treatment.', audioTreatment: 'Natural sound can settle into silence.', initialState: 'The first before situation.',
    clips: Object.fromEntries(allocation.slots.map((slot, index) => [slot.id, { title: `Moment ${index + 1}`, assignedEvent: `Assigned event ${index + 1}.`,
      intendedChange: `Story role ${index + 1}.`, reachedState: `Target after ${index + 1}${revised ? ', reconciled' : ''}.`, transition: index ? 'cut' : 'opening',
      entryInstruction: 'Enter from established progress.', castIds: story.characters.map(c => c.id), locationId: 'place', referenceIds: project.references.map(ref => ref.id) }])) };
}
function response(allocation, story, dialogue = []) {
  return { directions: Object.fromEntries(allocation.slots.map(slot => [slot.id, { shotId: slot.id,
    segments: { segment_01: { visual: 'A visible action develops.', camera: 'The audience sees a wider view.', sound: '', dialogue: clone(dialogue) },
      segment_02: { visual: 'The visible situation remains unresolved.', camera: 'Hold the same view.', sound: 'Natural wind settles into silence.', dialogue: [] } },
    fulfilledEvent: 'Only the written action was performed.', resultingState: 'The actual written situation remains unresolved.' }])) };
}
function mockRuntime(project, story, { repair = false } = {}) {
  let reviews = 0;
  return { async generate(request) {
    const input = JSON.parse(request.messages[1].content);
    if (request.schema.properties.initialState) return board(project, story, Boolean(input.previousBoard));
    if (request.schema.properties.directions) return response(directorCompactAllocation(project, { shotCount: 6 }), story);
    const value = { storyCoverage: 'unclear', endingCoverage: 'unclear', authoredDirections: 'preserved', summary: 'Advisory written review.', findings: [] };
    if (repair && input.causalSequence && !reviews++) value.findings = [{ kind: 'boundary', severity: 'contradiction', shotId: 'shot_001',
      leftFactId: input.causalSequence.clips[0].assignedEvent.factId, rightFactId: input.causalSequence.clips[0].reachedState.factId,
      explanation: 'The event and stated result differ.', repair: { target: 'plan', instruction: 'Reconcile the cited event and result.' } }];
    return value;
  } };
}

test('short track guidance changes only system text while preserving source JSON, hashes and every existing output contract', () => {
  const { project, story } = fixture(), allocation = directorCompactAllocation(project), plan = compileDirectorCompactCausalPlan(board(project, story), project, story, allocation);
  const before = clone({ project, story, allocation, plan }), base = directorCompactWritingContractDirectionMessages(project, story, plan, allocation),
    actual = directorCompactTrackRolesDirectionMessages(project, story, plan, allocation);
  assert.equal(actual.length, base.length); assert.equal(actual[1].content, base[1].content);
  assert.equal(hash(JSON.parse(actual[1].content)), hash(JSON.parse(base[1].content)));
  assert.ok(actual[0].content.startsWith(base[0].content)); const guide = actual[0].content.slice(base[0].content.length).trim();
  assert.ok(guide.split(/\s+/).length <= 200); assert.ok(guide.includes('entirely optional'));
  assert.equal(JSON.parse(actual[1].content).authority.suppliedScript, project.script);
  assert.equal(JSON.parse(actual[1].content).completeStory.script, story.script);
  assert.deepEqual({ project, story, allocation, plan }, before);
  const scope = DIRECTOR_COMPACT_TRACK_ROLES_SCOPE;
  for (const key of Object.keys(DIRECTOR_COMPACT_WRITING_CONTRACT_SCOPE).filter(key => !['id', 'jointMessages'].includes(key))) {
    assert.equal(scope[key], DIRECTOR_COMPACT_WRITING_CONTRACT_SCOPE[key]);
  }
  assert.equal(scope.id, 'compact-track-roles-v1'); assert.equal(scope.stages, undefined);
});
test('optional empty dialogue, pure natural sound and silence are retained without filling a speech slot', () => {
  const { project, story } = fixture('landscape'), allocation = directorCompactAllocation(project), plan = compileDirectorCompactCausalPlan(board(project, story), project, story, allocation);
  const raw = response(allocation, story), before = clone(raw), output = normalizeDirectorCompactFilmDirection(raw, project, story, plan, allocation);
  assert.ok(output.directions.shot_001.segments.every(s => s.dialogue.length === 0));
  assert.equal(output.directions.shot_001.segments[0].sound, ''); assert.equal(output.directions.shot_001.segments[1].sound, raw.directions.shot_001.segments.segment_02.sound);
  assert.deepEqual(raw, before);
});
test('caption-like lines, intentional narration, metaphor and authored filmmaking dialogue remain raw data rather than filtered speech', async () => {
  const { project, story } = fixture('animal'), allocation = directorCompactAllocation(project), plan = compileDirectorCompactCausalPlan(board(project, story), project, story, allocation);
  const lines = [authored, 'The camera reveals what the protagonist thinks.', 'I am a snowflake remembering the sea.'];
  for (const text of lines) {
    const raw = response(allocation, story, [{ speakerId: 'voice', text, delivery: 'An intentional voice-over.' }]), before = clone(raw);
    const normalized = normalizeDirectorCompactFilmDirection(raw, project, story, plan, allocation);
    assert.equal(normalized.directions.shot_001.segments[0].dialogue[0].text, text); assert.deepEqual(raw, before);
    const reviewed = await reviewDirectorCompactPlan({ runtime: mockRuntime(project, story), project, modelId: 'fixed-model', story, authoritativePlan: plan, allocation,
      directions: allocation.slots.map(slot => normalized.directions[slot.id]) });
    assert.equal(reviewed.actualCalls, 1); assert.equal(reviewed.plan.shots[0].direction.segments[0].dialogue[0].text, text);
    assert.equal(reviewed.productionExecutable, false); assert.equal(reviewed.writtenSemanticAssessment.mediaVerified, false);
  }
});
for (const kind of ['empty', 'animal', 'landscape', 'quiet-open']) test(`${kind} retains four original stages, unchanged native schemas and raw unresolved actual results`, async () => {
  const { project, story } = fixture(kind), before = clone({ project, story });
  const result = await runDirectorCompactTrackRoles({ runtime: mockRuntime(project, story), project, sharedStory: story, modelId: 'fixed-model',
    generateOptions: { seed: 141000 }, stageGenerateOptions: { default: { reasoningTokens: 0, samplingProfile: 'default' },
      'whole-plan-review': { reasoningTokens: 1024, samplingProfile: 'grounded' } } });
  assert.equal(result.actualCalls, 4); assert.equal(result.expectedCalls, 4);
  assert.deepEqual(result.calls.map(c => c.stage), ['causal-board', 'causal-board-review', 'joint-film-direction', 'whole-plan-review']);
  const raw = result.calls[2].rawOutput.directions.shot_001, actual = result.plan.shots[0].direction;
  assert.equal(actual.fulfilledEvent, raw.fulfilledEvent); assert.equal(actual.resultingState, raw.resultingState);
  assert.notEqual(actual.resultingState, result.plan.shots[0].endState); assert.ok(actual.segments.every(s => s.dialogue.length === 0));
  assert.equal(JSON.stringify(result.calls[2].request.schema), JSON.stringify(directorCompactFilmDirectionSchema(project, story, result.authoritativePlan, result.allocation)));
  assert.deepEqual({ project, story }, before); assert.deepEqual(result.story, story); assert.equal(result.productionExecutable, false);
  assert.ok(result.calls.every(c => c.request.seed === 141000));
  assert.ok(result.calls.filter(c => c.stage.includes('review')).every(c => c.request.reasoningTokens === 1024 && c.request.samplingProfile === 'grounded'));
});
test('the original finite repair path preserves exact source/corrections and applies track guidance to fresh chronological writing', async () => {
  const { project, story } = fixture();
  const result = await runDirectorCompactTrackRoles({ runtime: mockRuntime(project, story, { repair: true }), project, sharedStory: story,
    modelId: 'fixed-model', maxRepairPasses: 1 });
  assert.equal(result.actualCalls, 6); assert.equal(result.boardRepairs.length, 1);
  const repair = result.calls.find(c => c.stage === 'causal-board-repair'), input = JSON.parse(repair.request.messages[1].content);
  assert.deepEqual(input.previousBoard, result.boardRepairs[0].before); assert.deepEqual(input.concreteCorrection, result.boardRepairs[0].conflicts);
  const joint = result.calls.find(c => c.stage === 'joint-film-direction'); assert.ok(joint.request.messages[0].content.includes('Track roles:'));
  assert.equal(joint.request.messages[1].content, directorCompactWritingContractDirectionMessages(project, story, result.authoritativePlan, result.allocation)[1].content);
  assert.deepEqual(result.story, story); assert.equal(result.productionExecutable, false);
});
test('fixed-plan comparison needs only writer plus the unchanged review, with one finite affected-direction repair and rereview', async () => {
  const { project, story } = fixture(), allocation = directorCompactAllocation(project), plan = compileDirectorCompactCausalPlan(board(project, story), project, story, allocation);
  const raw = response(allocation, story), candidate = normalizeDirectorCompactFilmDirection(raw, project, story, plan, allocation), requests = [];
  let reviews = 0;
  const runtime = { async generate(request) {
    requests.push(clone(request));
    if (request.schema.properties.directions) {
      if (request.schema.properties.directions.properties.shot_001.properties.segments.type === 'object') return raw;
      const patched = clone(candidate.directions.shot_001); patched.resultingState = 'Repaired actual written result remains independently stated.';
      return { directions: { shot_001: patched } };
    }
    const input = JSON.parse(request.messages[1].content), result = { storyCoverage: 'unclear', endingCoverage: 'unclear', authoredDirections: 'preserved', summary: 'Advisory only.', findings: [] };
    if (!reviews++) result.findings = [{ kind: 'event-scope', severity: 'contradiction', shotId: 'shot_001',
      leftFactId: input.authoritativePlan.clips.shot_001.assignedEvent.factId,
      rightFactId: input.writtenDirections[0].segments[1].visual.factId,
      explanation: 'The assigned event differs from the written action.', repair: { target: 'direction', instruction: 'Reconcile the cited local action.' } }];
    return result;
  } };
  const written = await runtime.generate({ messages: directorCompactTrackRolesDirectionMessages(project, story, plan, allocation),
    schema: directorCompactFilmDirectionSchema(project, story, plan, allocation) });
  const directions = normalizeDirectorCompactFilmDirection(written, project, story, plan, allocation);
  const result = await reviewDirectorCompactPlan({ runtime, project, story, authoritativePlan: plan, allocation, modelId: 'fixed-model',
    directions: allocation.slots.map(slot => directions.directions[slot.id]), maxRepairPasses: 1 });
  assert.equal(requests.length, 4); assert.equal(result.actualCalls, 3); assert.equal(result.repairs.length, 1);
  assert.deepEqual(result.calls.map(c => c.stage), ['whole-plan-review', 'repair-timed-batch', 'repaired-plan-review']);
  assert.deepEqual(result.authoritativePlan, plan); assert.deepEqual(result.story, story); assert.equal(result.productionExecutable, false);
  assert.deepEqual(result.plan.shots[1].direction, candidate.directions.shot_002);
});
