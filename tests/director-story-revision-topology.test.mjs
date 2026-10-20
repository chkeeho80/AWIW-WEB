import test from 'node:test';
import assert from 'node:assert/strict';
import { directorStoryDraftSchema, directorStoryDraftMessages, normalizeDirectorStoryDraft } from '../backend/director-story.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const copy = value => structuredClone(value);
function fixture() {
  const project = { idea: '', script: '', style: '', references: [], referenceAnalysis: [], language: 'English', targetSeconds: 120 };
  const value = { title: 'A complete twelve-event film', synopsis: 'Mara crosses the room and completes twelve sequential actions.',
    bible: 'The same woman, room and visible ending throughout.',
    script: Array.from({ length: 12 }, (_, index) => 'Mara completes event ' + (index + 1) + '. The full authored record of this event retains the original appearance, its position, the preceding consequence and the next development without merging it into another event. The same red coat, open room and empty doorway remain visible.').join(' '),
    endingPrompt: 'Mara stands beside the open door with empty hands.',
    characters: [{ id: 'mara', name: 'Mara', appearance: 'A woman in a red coat.', imagePrompt: 'One woman in a red coat.', referenceIds: [] }],
    locations: [{ id: 'room', name: 'Room', description: 'A room with a table and an open door.', imagePrompt: 'One empty room with a table and an open door.', referenceIds: [] }],
    continuity: { objective: 'Complete the visible journey.', groups: [{ id: 'room-world', locationId: 'room', layout: 'A table on the left and a door on the right.', axis: 'Table to door runs left to right.', cameraSide: 'Near side of the path.', props: [] }] },
    beats: Array.from({ length: 12 }, (_, index) => ({ id: 'event_' + String(index + 1).padStart(3, '0'), title: 'Event ' + (index + 1),
      description: 'Mara performs sequential event ' + (index + 1) + '.', cause: 'The preceding event is complete.',
      result: index === 11 ? 'Mara stands beside the open door with empty hands.' : 'Mara has completed event ' + (index + 1) + '.',
      weight: 1, characterIds: ['mara'], locationId: 'room', groupId: 'room-world', referenceIds: [] })) };
  const previous = normalizeDirectorStoryDraft(value, project, { mode: 'references' });
  previous.pipeline = 'narrative-first-v1'; previous.worldPrepared = true;
  return { project, value, previous };
}

test('explicit revision topology admits an existing 12-event 120s production story while initial creation retains cap ten', () => {
  const { project, value, previous } = fixture(), before = copy({ project, value, previous });
  assert.ok(value.script.length > 2500);
  const initial = directorStoryDraftSchema([], 120, 'references');
  assert.equal(initial.properties.beats.maxItems, 10); assert.equal(initial.properties.script.maxLength, 2500);
  assert.throws(() => validateLocalAiOutput(value, initial), { code: 'invalid-ai-output' });
  assert.throws(() => normalizeDirectorStoryDraft(value, project, { output: true, mode: 'references', previous }), /at most 10 story beats/);
  const schema = directorStoryDraftSchema([], 120, 'references', { shotCount: 6, revisionTopology: previous });
  assert.equal(schema.properties.beats.minItems, 12); assert.equal(schema.properties.beats.maxItems, 12);
  assert.equal(schema.properties.script.maxLength, 12000);
  assert.deepEqual(schema.properties.beats.items.properties.id.enum, previous.beats.map(beat => beat.id));
  validateLocalAiOutput(value, schema);
  const revised = normalizeDirectorStoryDraft(value, project, { output: true, mode: 'references', previous, revisionTopology: previous });
  assert.equal(revised.id, previous.id); assert.equal(revised.script, value.script);
  assert.deepEqual(revised.beats.map(beat => beat.id), previous.beats.map(beat => beat.id));
  assert.deepEqual(revised.continuity.groups.map(group => group.id), previous.continuity.groups.map(group => group.id));
  assert.deepEqual({ project, value, previous }, before);
});

test('revision cannot merge, add, reorder or alias saved cast, locations, events or continuity groups', () => {
  const { project, value, previous } = fixture(), options = { output: true, mode: 'references', previous, revisionTopology: previous };
  const edits = [
    draft => draft.beats.pop(), draft => draft.beats.reverse(), draft => draft.beats[0].id = 'new_event',
    draft => draft.beats.push({ ...copy(draft.beats[0]), id: 'extra_event' }),
    draft => draft.characters[0].id = 'other_actor', draft => draft.locations[0].id = 'other_room',
    draft => draft.continuity.groups[0].id = 'new_group',
  ];
  for (const edit of edits) {
    const malformed = copy(value); edit(malformed);
    assert.throws(() => normalizeDirectorStoryDraft(malformed, project, options), error => error.statusCode === 422 && error.retryableOutput === true);
  }
  const fresh = copy(previous); fresh.script += ' Another original fact.';
  assert.throws(() => normalizeDirectorStoryDraft(value, project, { ...options, revisionTopology: fresh }), /exact existing saved story/);
  assert.throws(() => normalizeDirectorStoryDraft(value, project, { output: true, revisionTopology: previous }), /exact existing saved story/);
});

test('revision messages preserve the whole current story and bind exact topology without new-story count guidance overriding it', () => {
  const { project, previous } = fixture(); project.idea = 'Use six shots for a separate earlier suggestion.';
  const comments = [{ id: 'note', text: 'Keep all events but let the final pause last longer.' }];
  const messages = directorStoryDraftMessages(project, 'references', 'Keep all existing events.', { previous, comments, revisionTopology: previous });
  const request = JSON.parse(messages[1].content);
  assert.deepEqual(request.currentStory, previous); assert.deepEqual(request.comments, comments);
  assert.equal(request.idea, project.idea); assert.equal(request.correction, 'Keep all existing events.');
  assert.deepEqual(request.revisionTopology.beats, previous.beats.map(beat => beat.id));
  assert.match(request.beatCountInstruction, /do not merge or delete/);
  assert.match(messages[0].content, /at most 12 causal events/);
  assert.match(messages[0].content, /initial-story complexity targets do not permit reducing or merging/);
  assert.throws(() => directorStoryDraftMessages(project, 'references', '', { previous, revisionTopology: previous, directionRepair: true }), /only for global comments/);
  assert.throws(() => directorStoryDraftSchema([], 120, 'references', { revisionTopology: previous, narrativeOnly: true }), /initial narrative-only/);
});

test('initial compact caps and genuine English, reference and prop existence validation remain unchanged', () => {
  const { project, value, previous } = fixture();
  const compact = directorStoryDraftSchema([], 60, 'references');
  assert.equal(compact.properties.beats.maxItems, 6); assert.equal(compact.properties.synopsis.maxLength, 450);
  assert.equal(compact.properties.bible.maxLength, 900); assert.equal(compact.properties.characters.items.properties.imagePrompt.maxLength, 600);
  const options = { output: true, mode: 'references', previous, revisionTopology: previous };
  const ending = copy(value); ending.endingPrompt = '사람이 문을 나선다.';
  assert.throws(() => normalizeDirectorStoryDraft(ending, project, options), /ending in English/);
  const reference = copy(value); reference.characters[0].referenceIds = ['unregistered'];
  assert.throws(() => normalizeDirectorStoryDraft(reference, project, options), /known reference/);
  const prop = copy(value); prop.continuity.groups[0].props = [{ id: 'token', description: 'A red token.', initialState: { exists: false, location: 'Not created.', ownerId: 'mara', visibility: 'offscreen' } }];
  assert.throws(() => normalizeDirectorStoryDraft(prop, project, options), /nonexistent prop/);
});

test('assigned event dialogue survives saved-story normalization and an existing-story revision without deduplicating authored repetitions', () => {
  const { project, value } = fixture();
  const repeated = { characterId: 'mara', text: 'I am ready.', delivery: 'quietly' };
  for (const [index, beat] of value.beats.entries()) beat.dialogue = index < 2 ? [copy(repeated)] : [];
  const saved = normalizeDirectorStoryDraft(value, project, { mode: 'references' });
  assert.deepEqual(saved.beats.map(beat => beat.dialogue), value.beats.map(beat => beat.dialogue));
  const schema = directorStoryDraftSchema([], project.targetSeconds, 'references', { revisionTopology: saved });
  validateLocalAiOutput(value, schema);
  const revised = normalizeDirectorStoryDraft(value, project, { output: true, mode: 'references', previous: saved, revisionTopology: saved });
  assert.deepEqual(revised.beats.map(beat => beat.dialogue), saved.beats.map(beat => beat.dialogue));
  const unknown = copy(value); unknown.beats[0].dialogue[0].characterId = 'stranger';
  assert.throws(() => normalizeDirectorStoryDraft(unknown, project), /known character/);
});
