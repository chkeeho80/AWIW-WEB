import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { directorCompactAllocation, directorCompactBoundaryPlanMessages, reviewDirectorCompactPlan } from '../backend/director-compact-plan.mjs';
import { directorCompactFilmDirectionSchema, normalizeDirectorCompactFilmDirection } from '../backend/director-compact-film-direction.mjs';
import { directorCompactChronologicalDirectionSchema, directorCompactChronologicalDirectionMessages,
  normalizeDirectorCompactChronologicalDirection } from '../backend/director-compact-chronological-direction.mjs';

const project = { targetSeconds: 60, idea: '원문 생각 그대로.', script: 'HUMAN (quietly)\n정확한 원문 대사와 원하는 결말.\n', style: '한글과 English 스타일을 요약하지 않는다.',
  language: 'English', spokenLanguage: 'Korean', references: [{ id: 'ref', kind: 'image', name: '원본', assetId: 'asset-original' }],
  referenceAnalysis: [{ referenceId: 'ref', description: '분석된 원문 자료.', observations: ['관찰값'] }], comments: ['사람이 남긴 코멘트.'] };
const story = { title: 'A film', synopsis: 'A beginning develops into a deliberately open ending.', bible: 'The written whole-film context.',
  script: 'A visitor arrives. A discovery changes the place. The visitor departs. The final question remains open.', endingPrompt: 'The final question remains open.',
  characters: [{ id: 'visitor', name: 'Visitor', appearance: 'Known identity.', referenceIds: ['ref'] }],
  locations: [{ id: 'place', name: 'Place', description: 'Shared setting.', referenceIds: [] }] };
const allocation = directorCompactAllocation(project);
const makePlan = slots => ({ filmTreatment: 'One original film treatment.', audioTreatment: 'One original audio treatment.',
  boundaries: Object.fromEntries(slots.boundaryIds.map((id, index) => [id, { id, state: `Canonical world consequence ${index}.` }])),
  clips: Object.fromEntries(slots.slots.map((slot, index) => [slot.id, { ...slot, title: `Event ${index + 1}`, assignedEvent: `Assigned event ${index + 1}.`,
    intendedChange: `Intended meaning ${index + 1}.`, transition: index ? 'cut' : 'opening', entryInstruction: `Original staging note ${index + 1}.`,
    startBoundaryId: slots.boundaryIds[index], endBoundaryId: slots.boundaryIds[index + 1], castIds: ['visitor'], locationId: 'place', referenceIds: ['ref'] }])) });
const plan = makePlan(allocation);
const response = slots => ({ directions: Object.fromEntries(slots.slots.map(slot => [slot.id, { shotId: slot.id, segments: {
  segment_01: { visual: 'Actually begin the allocated action.', camera: 'Frame its cause.', sound: 'One shared sound continues.', dialogue: [] },
  segment_02: { visual: 'Actually show its written consequence.', camera: 'Follow the result.', sound: '', dialogue: [{ speakerId: 'visitor', text: '정확한 대사.', delivery: 'Quietly.' }] },
  }, fulfilledEvent: 'The model wrote this event, which may differ from the target.', resultingState: 'The model wrote this independent end situation.' }])) });
const digest = value => createHash('sha256').update(JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item)).digest('hex');
function restored(input) {
  const value = { filmTreatment: input.filmTreatment, audioTreatment: input.audioTreatment,
    boundaries: { [input.initialSituation.id]: input.initialSituation }, clips: {} };
  for (const brief of input.shotBriefs) {
    const { event, meaning, expectedAfter, stagingNote, timeWindows, ...fields } = brief;
    value.boundaries[expectedAfter.id] = expectedAfter;
    value.clips[brief.id] = { ...fields, assignedEvent: event, intendedChange: meaning, entryInstruction: stagingNote.text };
  }
  return value;
}

test('one chronological projection preserves complete authority/story and every canonical plan field with a verified digest', () => {
  const before = structuredClone({ project, story, plan, allocation });
  const original = JSON.parse(directorCompactBoundaryPlanMessages(project, story, allocation)[1].content);
  const messages = directorCompactChronologicalDirectionMessages(project, story, plan, allocation), input = JSON.parse(messages[1].content);
  assert.deepEqual(input.authority, original.authority); assert.deepEqual(input.completeStory, original.completeStory);
  assert.deepEqual(input.shotBriefs.map(brief => brief.id), allocation.slots.map(slot => slot.id));
  assert.deepEqual(restored(input), plan); assert.equal(input.canonicalPlanDigest.sha256, digest(plan)); assert.equal(input.canonicalPlanDigest.sha256, digest(restored(input)));
  assert.equal(input.authoritativePlan, undefined); assert.equal(input.boundaries, undefined); assert.equal(input.clips, undefined);
  assert.equal(messages[1].content.split(plan.boundaries.boundary_000.state).length - 1, 1);
  assert.equal(messages[1].content.split(plan.boundaries.boundary_001.state).length - 1, 1);
  assert.equal(input.shotBriefs[1].startBoundaryId, input.shotBriefs[0].expectedAfter.id);
  assert.equal(input.shotBriefs[0].event, plan.clips.shot_001.assignedEvent); assert.equal(input.shotBriefs[0].meaning, plan.clips.shot_001.intendedChange);
  assert.equal(input.shotBriefs[0].stagingNote.text, plan.clips.shot_001.entryInstruction);
  assert.match(input.shotBriefs[0].stagingNote.role, /Plan staging note/); assert.doesNotMatch(input.shotBriefs[0].stagingNote.role, /AI-authored/);
  assert.match(messages[0].content, /target AFTER this shot's event/); assert.match(messages[0].content, /intended open ending/);
  assert.deepEqual({ project, story, plan, allocation }, before);
});
test('chronological schema is identical to the existing grammar, with the same exact segment lengths and speaker enum', () => {
  const prior = directorCompactFilmDirectionSchema(project, story, plan, allocation);
  const schema = directorCompactChronologicalDirectionSchema(project, story, plan, allocation);
  assert.deepEqual(schema, prior); assert.equal(JSON.stringify(schema), JSON.stringify(prior)); assert.ok(JSON.stringify(schema).length < 16384);
  assert.deepEqual(schema.$defs.segment.properties.dialogue.items.properties.speakerId.enum, ['', 'visitor']);
  assert.equal(schema.$defs.segment.properties.start, undefined); assert.equal(schema.$defs.segment.properties.end, undefined);
  assert.deepEqual(Object.keys(schema.properties.directions.properties), allocation.slots.map(slot => slot.id));
  for (const row of Object.values(schema.properties.directions.properties)) {
    assert.deepEqual(Object.keys(row.properties), ['shotId', 'segments', 'fulfilledEvent', 'resultingState']);
    assert.equal(row.properties.segments.properties.segment_01.$ref, '#/$defs/segment');
  }
});
test('only app IDs and fixed times are reattached; actual written results are preserved independently of goals and last visual', () => {
  const raw = response(allocation), before = structuredClone(raw), output = normalizeDirectorCompactChronologicalDirection(raw, project, story, plan, allocation);
  assert.deepEqual(output, normalizeDirectorCompactFilmDirection(raw, project, story, plan, allocation));
  for (const slot of allocation.slots) {
    const direction = output.directions[slot.id], performance = raw.directions[slot.id];
    assert.equal(direction.shotId, slot.id); assert.deepEqual(direction.segments.map(row => [row.start, row.end]), [[0, 5], [5, 10]]);
    assert.equal(direction.fulfilledEvent, performance.fulfilledEvent); assert.equal(direction.resultingState, performance.resultingState);
    assert.notEqual(direction.fulfilledEvent, plan.clips[slot.id].assignedEvent);
    assert.notEqual(direction.resultingState, plan.boundaries[plan.clips[slot.id].endBoundaryId].state);
    assert.notEqual(direction.resultingState, direction.segments[1].visual);
    assert.equal(direction.performedEvent, undefined); assert.equal(direction.endSituation, undefined);
  }
  assert.deepEqual(raw, before);
});
test('missing/unknown clip and window keys, output IDs and generated timestamps are rejected without candidate mutation', () => {
  for (const mutate of [value => delete value.directions.shot_004, value => value.directions.shot_007 = structuredClone(value.directions.shot_001),
    value => delete value.directions.shot_001.segments.segment_02, value => value.directions.shot_001.segments.segment_03 = structuredClone(value.directions.shot_001.segments.segment_01),
    value => value.directions.shot_001.shotId = 'shot_002', value => value.directions.shot_001.segments.segment_01.start = 0,
    value => value.directions.shot_001.segments.segment_01.end = 10, value => delete value.directions.shot_001.resultingState,
    value => value.directions.shot_001.endSituation = 'New grammar field is not accepted.']) {
    const value = response(allocation); mutate(value); const before = structuredClone(value);
    assert.throws(() => normalizeDirectorCompactChronologicalDirection(value, project, story, plan, allocation)); assert.deepEqual(value, before);
  }
});
test('fractional window times remain exact and the scope supports the same one-to-six range without widening it', () => {
  const fractionalProject = { ...project, targetSeconds: 59.94 }, fractionalAllocation = directorCompactAllocation(fractionalProject), fractionalPlan = makePlan(fractionalAllocation);
  const output = normalizeDirectorCompactChronologicalDirection(response(fractionalAllocation), fractionalProject, story, fractionalPlan, fractionalAllocation);
  const input = JSON.parse(directorCompactChronologicalDirectionMessages(fractionalProject, story, fractionalPlan, fractionalAllocation)[1].content);
  for (const slot of fractionalAllocation.slots) {
    assert.deepEqual(output.directions[slot.id].segments.map(row => [row.start, row.end]), [[0, slot.duration / 2], [slot.duration / 2, slot.duration]]);
    assert.equal(input.shotBriefs.find(brief => brief.id === slot.id).timeWindows.segment_02.end, slot.duration);
  }
  const singleProject = { ...project, targetSeconds: 10 }, singleAllocation = directorCompactAllocation(singleProject), singlePlan = makePlan(singleAllocation);
  assert.equal(Object.keys(normalizeDirectorCompactChronologicalDirection(response(singleAllocation), singleProject, story, singlePlan, singleAllocation).directions).length, 1);
  const larger = { ...allocation, slots: [...allocation.slots, { id: 'shot_007', duration: 10 }] };
  assert.throws(() => directorCompactChronologicalDirectionSchema(project, story, plan, larger), /paged writer/);
});
test('completed candidate uses the unchanged advisory reviewer without new story/plan calls or fabricated approval', async () => {
  const candidate = normalizeDirectorCompactChronologicalDirection(response(allocation), project, story, plan, allocation), before = structuredClone({ project, story, plan });
  const requests = [], runtime = { async generate(request) { requests.push(request); return { storyCoverage: 'unclear', endingCoverage: 'partial', authoredDirections: 'preserved',
    summary: 'The actual independent directions remain available for comparison.', findings: [] }; } };
  const output = await reviewDirectorCompactPlan({ runtime, project, modelId: 'fixed-model', story, authoritativePlan: plan, allocation,
    directions: allocation.slots.map(slot => candidate.directions[slot.id]) });
  assert.equal(requests.length, 1); assert.equal(output.calls[0].stage, 'whole-plan-review'); assert.equal(output.productionExecutable, false);
  assert.equal(output.review.endingCoverage, 'partial'); assert.deepEqual(output.authoritativePlan, plan); assert.deepEqual(output.story, story);
  assert.deepEqual(output.plan.shots.map(shot => shot.direction), allocation.slots.map(slot => candidate.directions[slot.id]));
  assert.deepEqual({ project, story, plan }, before);
});
