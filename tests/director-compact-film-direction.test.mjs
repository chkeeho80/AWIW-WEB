import test from 'node:test';
import assert from 'node:assert/strict';
import { directorCompactAllocation } from '../backend/director-compact-plan.mjs';
import { directorCompactFilmDirectionWindows, directorCompactFilmDirectionSchema, directorCompactFilmDirectionMessages, normalizeDirectorCompactFilmDirection } from '../backend/director-compact-film-direction.mjs';

const project = { targetSeconds: 60, idea: '', script: '', style: '', language: 'English', spokenLanguage: 'English', references: [], referenceAnalysis: [] };
const story = { title: 'A complete film', synopsis: 'An arrival changes things before departure.', bible: 'Shared treatment.',
  script: 'A visitor arrives. A discovery changes the place. The visitor departs and the discovery remains.',
  endingPrompt: 'The visitor has departed.', characters: [], locations: [{ id: 'place', name: 'Place', description: 'A shared setting.', referenceIds: [] }] };
const allocation = directorCompactAllocation(project);
const plan = { filmTreatment: 'Consistent visuals.', audioTreatment: 'Continuous film sound.', boundaries: Object.fromEntries(allocation.boundaryIds.map((id, index) => [id, { id, state: `Reached consequence ${index}.` }])),
  clips: Object.fromEntries(allocation.slots.map((slot, index) => [slot.id, { ...slot, title: `Event ${index + 1}`, assignedEvent: `The assigned event ${index + 1}.`,
    intendedChange: 'The next consequence.', transition: index ? 'cut' : 'opening', entryInstruction: 'Reframe reached facts.', startBoundaryId: allocation.boundaryIds[index],
    endBoundaryId: allocation.boundaryIds[index + 1], castIds: [], locationId: 'place', referenceIds: [] }])) };
const response = () => ({ directions: Object.fromEntries(allocation.slots.map(slot => [slot.id, { shotId: slot.id,
  segments: { segment_01: { visual: 'Begin the assigned event.', camera: 'Frame the visible action.', sound: '', dialogue: [] },
    segment_02: { visual: 'Complete the allotted event.', camera: 'Follow its consequence.', sound: '', dialogue: [] } },
  fulfilledEvent: 'The event was performed.', resultingState: 'The actual written consequence differs from the abstract target.' }])) });

test('one generic joint scope includes every unchanged story, event, boundary and allocated order', () => {
  const before = JSON.stringify({ project, story, plan, allocation });
  const messages = directorCompactFilmDirectionMessages(project, story, plan, allocation), input = JSON.parse(messages[1].content);
  assert.deepEqual(input.authoritativePlan, plan); assert.deepEqual(input.allocation, allocation); assert.equal(input.completeStory.script, story.script);
  assert.deepEqual(input.timeWindows.shot_001, { segment_01: { id: 'segment_01', start: 0, end: 5 }, segment_02: { id: 'segment_02', start: 5, end: 10 } });
  assert.match(messages[0].content, /actual written consequence/); assert.match(messages[0].content, /not identical pixel descriptions/);
  assert.equal(JSON.stringify({ project, story, plan, allocation }), before);
});
test('joint response enforces all fixed clip IDs and complete timings without fabricating expected results', () => {
  const value = response(), output = normalizeDirectorCompactFilmDirection(value, project, story, plan, allocation);
  assert.deepEqual(Object.keys(output.directions), allocation.slots.map(slot => slot.id));
  assert.equal(output.directions.shot_001.resultingState, value.directions.shot_001.resultingState);
  assert.notEqual(output.directions.shot_001.resultingState, plan.boundaries.boundary_001.state);
  const missing = response(); delete missing.directions.shot_004; assert.throws(() => normalizeDirectorCompactFilmDirection(missing, project, story, plan, allocation));
  const wrong = response(); wrong.directions.shot_001.shotId = 'shot_002'; assert.throws(() => normalizeDirectorCompactFilmDirection(wrong, project, story, plan, allocation));
  assert.deepEqual(output.directions.shot_001.segments.map(segment => [segment.start, segment.end]), [[0, 5], [5, 10]]);
});
test('joint schema stays bounded with one-hop segment definition and literal windows owned by the app', () => {
  const schema = directorCompactFilmDirectionSchema(project, story, plan, allocation);
  assert.ok(JSON.stringify(schema).length < 16384); assert.deepEqual(schema.$defs.segment.properties.dialogue.items.properties.speakerId.enum, ['']);
  assert.equal(schema.$defs.segment.properties.start, undefined); assert.equal(schema.$defs.segment.properties.end, undefined);
  for (const row of Object.values(schema.properties.directions.properties)) {
    assert.deepEqual(Object.keys(row.properties.segments.properties), ['segment_01', 'segment_02']);
    assert.equal(row.properties.segments.properties.segment_01.$ref, '#/$defs/segment');
    assert.equal(row.properties.firstFrame, undefined); assert.equal(row.properties.endingFrame, undefined);
  }
  assert.throws(() => directorCompactFilmDirectionSchema(project, story, plan, { ...allocation, slots: [...allocation.slots, { id: 'shot_007', duration: 10 }] }), /paged writer/);
});
test('missing or unknown window IDs and model-generated timestamps are rejected without changing the candidate', () => {
  const missing = response(); delete missing.directions.shot_001.segments.segment_02;
  assert.throws(() => normalizeDirectorCompactFilmDirection(missing, project, story, plan, allocation), /missing/);
  const unknown = response(); unknown.directions.shot_001.segments.segment_03 = structuredClone(unknown.directions.shot_001.segments.segment_01);
  assert.throws(() => normalizeDirectorCompactFilmDirection(unknown, project, story, plan, allocation), /not expected/);
  const times = response(); times.directions.shot_001.segments.segment_01.start = 0; times.directions.shot_001.segments.segment_01.end = 10;
  const before = structuredClone(times);
  assert.throws(() => normalizeDirectorCompactFilmDirection(times, project, story, plan, allocation), /not expected/);
  assert.deepEqual(times, before);
});
test('fractional durations are split and rehydrated with their exact app times while source content remains unchanged', () => {
  const current = { ...project, targetSeconds: 59.94 }, slots = directorCompactAllocation(current);
  const revised = structuredClone(plan);
  for (const slot of slots.slots) revised.clips[slot.id].duration = slot.duration;
  const value = response(), before = structuredClone(value), windows = directorCompactFilmDirectionWindows(slots);
  const output = normalizeDirectorCompactFilmDirection(value, current, story, revised, slots);
  for (const slot of slots.slots) {
    assert.deepEqual(output.directions[slot.id].segments.map(segment => [segment.start, segment.end]), [[0, slot.duration / 2], [slot.duration / 2, slot.duration]]);
    assert.equal(windows[slot.id].segment_02.end, slot.duration);
    assert.equal(output.directions[slot.id].segments[1].visual, value.directions[slot.id].segments.segment_02.visual);
  }
  assert.deepEqual(value, before);
});
