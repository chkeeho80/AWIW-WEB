import test from 'node:test';
import assert from 'node:assert/strict';
import {
  directorNarrativeWorldSchema, directorNarrativeWorldScope, directorNarrativeWorldSourceCues,
  directorNarrativeWorldTasks, normalizeDirectorNarrativeWorld, unpackDirectorNarrativePlanFacts,
  directorNarrativeInitialCastScope, normalizeDirectorNarrativeInitialCast, applyDirectorNarrativeWorlds,
} from '../backend/director-narrative-plan.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const fields = ['position', 'facing', 'travel', 'pose'];
function interpretedFixture(f, modes) {
  const actors = Object.fromEntries(f.story.characters.map((actor, index) => [actor.id, {
    mode: modes[index].mode, sourceCueId: f.cues[modes[index].cue].id,
    evidence: 'The selected literal source establishes this physical initial condition.' } ]));
  return normalizeDirectorNarrativeInitialCast({ actors }, f.project, f.task);
}
function fixture({ castSize = 1, passages } = {}) {
  const text = passages || [
    'A participant walks beside the table under the room light.',
    'Another participant stands beside the far wall in the same room.',
    'A participant waits beneath the trees in the garden.',
  ];
  const characters = Array.from({ length: castSize }, (_, index) => ({ id: 'participant_' + index,
    name: 'Participant ' + index, appearance: 'A person wearing a plain coat.', imagePrompt: 'A person wearing a plain coat.', referenceIds: [] }));
  let offset = 0;
  const sourceRanges = text.map((sourceText, index) => {
    const range = { shotId: 'shot_' + index, eventId: 'event_' + index, startOffset: offset,
      endOffset: offset + sourceText.length, sourceText };
    offset = range.endOffset + 1;
    return range;
  });
  const story = { id: 'story', status: 'confirmed', title: 'The connected places', pipeline: 'narrative-first-v1',
    synopsis: 'The participants appear in the connected places.', bible: 'Each participant retains the same appearance.',
    script: text.join('\n'), endingPrompt: 'The participant remains in the garden.', characters,
    locations: [{ id: 'room', name: 'Room', description: 'A table and far wall in a softly lit room.', referenceIds: [] },
      { id: 'garden', name: 'Garden', description: 'Trees beside an open garden path.', referenceIds: [] }],
    beats: sourceRanges.map((range, index) => ({ id: range.eventId, title: 'Event ' + index,
      description: range.sourceText, cause: 'The preceding moment leads here.', result: 'The next moment follows.',
      characterIds: characters.map(actor => actor.id), locationId: index === 2 ? 'garden' : 'room', dialogue: [], weight: 1 })),
    storyboard: { sourceRanges } };
  const project = { id: 'project', targetSeconds: 30, idea: '', script: '', style: '', language: 'English', references: [], story };
  const task = directorNarrativeWorldTasks(story).find(task => task.locationId === 'room');
  const cues = directorNarrativeWorldSourceCues(story);
  const ready = sourceCueId => ({ presence: 'in-scene', position: 'Beside the table.', facing: 'Toward the far wall.',
    travel: 'Walking beside the table.', pose: 'Upright with both hands empty.', sourceCueId });
  const absent = sourceCueId => ({ presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '', sourceCueId });
  const value = { layoutSourceId: 'room', axis: { fromLandmarkId: 'set_left', toLandmarkId: 'set_right', filmingSide: 'near' },
    openingStill: 'Soft room light falls on the table and far wall before the participant performs the assigned action.',
    initialActors: Object.fromEntries(characters.map(actor => [actor.id, ready(cues[0].id)])), props: [] };
  return { project, story, task, cues, value, ready, absent };
}

test('an interpreted moving opening stays present while a separately sourced later entrant stays absent before staging', () => {
  const f = fixture({ castSize: 2 }), initialCast = interpretedFixture(f, [{ mode: 'opening-present', cue: 0 }, { mode: 'later-entry', cue: 1 }]);
  f.value.initialActors.participant_1 = f.absent(f.cues[1].id);
  const before = structuredClone({ project: f.project, initialCast, value: f.value });
  const schema = directorNarrativeWorldSchema(f.story, f.task, { initialCast });
  validateLocalAiOutput(f.value, schema);
  const world = normalizeDirectorNarrativeWorld(f.value, f.story, f.task, { initialCast });
  assert.equal(world.initialActors.participant_0.presenceTiming, 'opening');
  assert.equal(world.initialActors.participant_0.travel, 'Walking beside the table.');
  assert.equal(world.initialActors.participant_1.presence, 'not-yet-entered');
  assert.deepEqual(world.initialCastInterpretation, initialCast);
  const wrong = structuredClone(f.value); wrong.initialActors.participant_0 = f.absent(f.cues[0].id);
  assert.throws(() => validateLocalAiOutput(wrong, schema), { code: 'invalid-ai-output' });
  wrong.initialActors.participant_0 = f.ready(f.cues[0].id); wrong.initialActors.participant_1 = f.ready(f.cues[1].id);
  assert.throws(() => validateLocalAiOutput(wrong, schema), { code: 'invalid-ai-output' });
  assert.deepEqual({ project: f.project, initialCast, value: f.value }, before);
  const gardenTask = directorNarrativeWorldTasks(f.story).find(task => task.locationId === 'garden');
  const gardenInterpretation = normalizeDirectorNarrativeInitialCast({ actors: {
    participant_0: { mode: 'opening-present', sourceCueId: f.cues[2].id, evidence: 'The garden source establishes the participant already waiting in that set.' },
    participant_1: { mode: 'other-set', sourceCueId: f.cues[1].id, evidence: 'The other participant source belongs to the separate room set.' },
  } }, f.project, gardenTask);
  const gardenValue = { ...structuredClone(f.value), layoutSourceId: 'garden', initialActors: {
    participant_0: f.ready(f.cues[2].id), participant_1: f.absent(f.cues[1].id),
  } };
  const laterWorld = normalizeDirectorNarrativeWorld(gardenValue, f.story, gardenTask, { worlds: [world], initialCast: gardenInterpretation });
  const published = applyDirectorNarrativeWorlds(f.story, [world, laterWorld]);
  assert.deepEqual(published.storyboard.initialStaging.sets[0].actors, world.initialActors);
  assert.equal(published.storyboard.initialStaging.sets[0].initialCastInterpretation, undefined,
    'fallible interpretation receipts stay in the saved AI operation, rather than duplicating source evidence in live shot review authority');
});

test('a prepared interpretation is exact source data and cannot be reused after its evidence or source changes', () => {
  const f = fixture(), initialCast = interpretedFixture(f, [{ mode: 'opening-present', cue: 0 }]);
  const stale = structuredClone(initialCast); stale.actors.participant_0.source.text += ' Changed.';
  assert.throws(() => directorNarrativeWorldSchema(f.story, f.task, { initialCast: stale }), /exact current source/);
  const scope = directorNarrativeInitialCastScope(f.project, f.task, { contextTokens: 16384 });
  const request = unpackDirectorNarrativePlanFacts(JSON.parse(scope.messages[1].content));
  assert.deepEqual(request.sourceCues, f.cues);
  assert.equal(scope.maxTokens, 512);
  assert.equal(scope.schema.properties.actors.additionalProperties, false);
  assert.equal(initialCast.semanticApproval, false);
});

test('world choices share one complete native definition with distinct opening, later-static and absent source ownership', () => {
  const f = fixture(), before = structuredClone(f.story), schema = directorNarrativeWorldSchema(f.story, f.task);
  assert.deepEqual(schema.properties.initialActors.properties.participant_0, { $ref: '#/$defs/initialActor' });
  const choices = schema.$defs.initialActor.oneOf;
  assert.equal(choices.length, 3);
  for (const choice of choices) {
    assert.equal(choice.type, 'object'); assert.equal(choice.additionalProperties, false);
    assert.deepEqual(choice.required, ['presence', ...fields, 'sourceCueId']);
    assert.deepEqual(Object.keys(choice.properties), choice.required);
  }
  assert.deepEqual(choices[0].properties.sourceCueId.enum, [f.cues[0].id]);
  assert.deepEqual(choices[1].properties.sourceCueId.enum, [f.cues[1].id]);
  assert.deepEqual(choices[1].properties.travel.enum, ['stationary']);
  assert.deepEqual(choices[2].properties.presence.enum, ['not-yet-entered']);
  for (const field of fields) assert.deepEqual(choices[2].properties[field].enum, ['']);
  assert.deepEqual(f.story, before, 'constructing choices does not edit the screenplay or its exact allocated source');
});

test('an opening-cue participant can already be moving and retains exact English travel and source text', () => {
  const f = fixture(), before = structuredClone(f.value);
  assert.deepEqual(validateLocalAiOutput(f.value, directorNarrativeWorldSchema(f.story, f.task)), f.value);
  const world = normalizeDirectorNarrativeWorld(f.value, f.story, f.task), actor = world.initialActors.participant_0;
  assert.equal(actor.presenceTiming, 'opening');
  assert.equal(actor.travel, f.value.initialActors.participant_0.travel);
  assert.deepEqual(actor.source, { cueId: f.cues[0].id, startOffset: f.cues[0].startOffset,
    endOffset: f.cues[0].endOffset, text: f.cues[0].text });
  assert.deepEqual(f.value, before, 'no post-receipt motion synonym conversion');
});

test('a later static reveal selects stationary before output while static and later movement cannot enter that branch', () => {
  const f = fixture();
  f.value.initialActors.participant_0 = { ...f.ready(f.cues[1].id), presence: 'offscreen', travel: 'stationary' };
  const schema = directorNarrativeWorldSchema(f.story, f.task);
  validateLocalAiOutput(f.value, schema);
  const actor = normalizeDirectorNarrativeWorld(f.value, f.story, f.task).initialActors.participant_0;
  assert.equal(actor.presence, 'offscreen'); assert.equal(actor.presenceTiming, 'pre-existing-static');
  assert.equal(actor.source.text, f.cues[1].text);
  for (const travel of ['static', 'Walking beside the table.', '']) {
    const value = structuredClone(f.value); value.initialActors.participant_0.travel = travel;
    assert.throws(() => validateLocalAiOutput(value, schema), { code: 'invalid-ai-output' });
    assert.equal(value.initialActors.participant_0.travel, travel, 'invalid motion is rejected without silently rewriting it');
  }
});

test('absence has complete blank fields and other-set evidence cannot establish physical presence', () => {
  const f = fixture(), schema = directorNarrativeWorldSchema(f.story, f.task);
  for (const cue of f.cues) {
    f.value.initialActors.participant_0 = f.absent(cue.id);
    validateLocalAiOutput(f.value, schema);
    const world = normalizeDirectorNarrativeWorld(f.value, f.story, f.task);
    assert.equal(world.initialActors.participant_0.presenceTiming, cue.locationId === 'room' ? 'later-event' : 'other-set');
    assert.equal(world.initialActors.participant_0.source.text, cue.text);
  }
  for (const presence of ['in-scene', 'offscreen']) {
    const value = structuredClone(f.value); value.initialActors.participant_0 = { ...f.ready(f.cues[2].id), presence, travel: 'stationary' };
    assert.throws(() => validateLocalAiOutput(value, schema), { code: 'invalid-ai-output' });
  }
  for (const field of fields) {
    const value = structuredClone(f.value); value.initialActors.participant_0[field] = 'A nonempty physical fact.';
    assert.throws(() => validateLocalAiOutput(value, schema), { code: 'invalid-ai-output' });
  }
  const exited = structuredClone(f.value); exited.initialActors.participant_0.presence = 'exited';
  assert.throws(() => validateLocalAiOutput(exited, schema), { code: 'invalid-ai-output' });
});

test('shared branch output remains complete, bounded and registered rather than allowing a native partial object', () => {
  const f = fixture(), schema = directorNarrativeWorldSchema(f.story, f.task);
  for (const field of ['presence', ...fields, 'sourceCueId']) {
    const value = structuredClone(f.value); delete value.initialActors.participant_0[field];
    assert.throws(() => validateLocalAiOutput(value, schema), { code: 'invalid-ai-output' });
  }
  for (const [field, length] of [['position', 72], ['facing', 48], ['travel', 48], ['pose', 88]]) {
    const value = structuredClone(f.value); value.initialActors.participant_0[field] = 'x'.repeat(length + 1);
    assert.throws(() => validateLocalAiOutput(value, schema), { code: 'invalid-ai-output' });
  }
  const extra = structuredClone(f.value); extra.initialActors.unregistered = f.ready(f.cues[0].id);
  assert.throws(() => validateLocalAiOutput(extra, schema), { code: 'invalid-ai-output' });
  const missing = structuredClone(f.value); delete missing.initialActors.participant_0;
  assert.throws(() => validateLocalAiOutput(missing, schema), { code: 'invalid-ai-output' });
});

test('eight actor native schema shares the complete choice once and retains legitimate 8K world preflight', () => {
  const f = fixture({ castSize: 8 }), before = structuredClone(f.project);
  const scope = directorNarrativeWorldScope(f.project, f.task, { contextTokens: 8192 });
  assert.ok(JSON.stringify(scope.schema).length < 16384);
  assert.equal(scope.maxTokens, 1800);
  assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.equal(JSON.stringify(scope.schema).match(/"oneOf"/g).length, 1);
  assert.equal(JSON.stringify(scope.schema).match(/"\$ref"/g).length, 8);
  validateLocalAiOutput(f.value, scope.schema);
  const payload = Object.assign({}, ...scope.messages.filter(message => message.role === 'user')
    .map(message => unpackDirectorNarrativePlanFacts(JSON.parse(message.content))));
  assert.deepEqual(payload.openingSource.range, f.story.storyboard.sourceRanges[0]);
  assert.deepEqual(payload.sourceCues, f.cues);
  assert.equal(payload.confirmedNarrative.script, f.story.script);
  assert.deepEqual(f.project, before, 'packing and shared native schemas preserve every source and actor fact');
  assert.match(scope.messages[0].content, /Select one complete physical choice/);
  assert.match(scope.messages[0].content, /travel exactly stationary/);
});
