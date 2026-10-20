import test from 'node:test';
import assert from 'node:assert/strict';
import { directorStoryWorldTasks } from '../backend/director-story.mjs';
import { directorStoryCausalPropSchema, directorStoryCausalPropMessages, directorStoryCausalPropScope,
  normalizeDirectorStoryCausalProps } from '../backend/director-world.mjs';
import { directorPropStartStateScope, normalizeDirectorPropStartStates } from '../backend/director-prop-start-state.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { directorContinuityFixture } from './helpers/director-continuity-fixture.mjs';

const copy = value => structuredClone(value);
const prop = (id, description, kind, eventId, field = 'description', origin = 'already-present-at-film-start') =>
  ({ id, description, kind, origin, sourceEvidence: { eventId, field } });
const retryable = error => error.retryableOutput === true && error.statusCode === 422;
const pending = exists => ({ exists, location: 'Pending independent film-start physical-state review', ownerId: '', visibility: 'offscreen' });

function cabinetFixture() {
  // Durable Cabinet's Secret source from man-16; outputs are explicitly mocked
  // contracts, never evidence of native semantic or video success.
  const event = (id, description, cause, result) => ({ id, description, cause, result, characterIds: ['young-man'], locationId: 'room' });
  const story = { mode: 'references', title: "The Cabinet's Secret", synopsis: 'Retrieve a box from a cabinet.',
    script: 'UNRELATED FULL SCRIPT MUST NOT ENTER EXTRACTION', bible: 'UNRELATED BIBLE MUST NOT ENTER EXTRACTION',
    endingPrompt: 'He holds the box in his hand, turns toward the viewer, and walks away from the cabinet.',
    characters: [{ id: 'young-man', name: 'The Young Man', appearance: 'UNRELATED PORTRAIT POSE', imagePrompt: 'PRIVATE CHARACTER IMAGE PROMPT' },
      { id: 'visitor', name: 'UNRELATED HALLWAY CAST' }],
    locations: [{ id: 'room', name: 'The Ornate Room', imagePrompt: 'PRIVATE SET IMAGE PROMPT' }, { id: 'hall', name: 'UNRELATED HALLWAY LOCATION' }],
    beats: [
      event('beat-1', 'He walks toward the cabinet, glances at the urn, then kneels to inspect the drawer.', 'He is curious about the cabinet.', 'He kneels to inspect the drawer.'),
      event('beat-2', 'He opens the drawer, pulls out a key, and stands.', 'He finds a key inside the drawer.', 'He now holds the key in his hand.'),
      event('beat-3', 'He approaches the cabinet, inserts the key, and turns it.', 'He uses the key to open the cabinet.', 'The cabinet door begins to open, revealing its contents.'),
      event('beat-4', 'The cabinet door creaks open, revealing a small box inside.', 'He successfully opens the cabinet.', 'He now has access to the hidden box.'),
      event('beat-5', 'He reaches in, grabs the box, and closes the door.', 'He wants to take the box with him.', 'He retrieves the box and closes the cabinet door.'),
      event('beat-6', 'He holds the box in his hand, turns toward the viewer, and walks away from the cabinet.', 'He has completed his task.', 'He walks away with the box in hand.'),
      { id: 'hall-event', description: 'UNRELATED HALLWAY EVENT', cause: 'UNRELATED HALLWAY CAUSE', result: 'UNRELATED HALLWAY RESULT', characterIds: ['visitor'], locationId: 'hall' },
    ], continuity: { objective: 'Retrieve the small box from the closed cabinet.', groups: [] } };
  const project = { idea: 'UNRELATED ORIGINAL IDEA', script: 'UNRELATED PROJECT SCRIPT', style: 'UNRELATED STYLE', references: [{ sourceId: 'PRIVATE SOURCE ID' }] };
  const value = { causalProps: [
    prop('key', 'A small metal key.', 'movable-object', 'beat-2', 'cause'),
    prop('box', 'A small plain box.', 'movable-object', 'beat-4'),
    prop('drawer', 'An antique wooden drawer.', 'articulated-fixture', 'beat-2'),
    prop('cabinet-door', 'An antique wooden cabinet door.', 'articulated-fixture', 'beat-3', 'result'),
  ] };
  return { project, story, value, task: directorStoryWorldTasks(story)[0] };
}

test('Cabinet Secret retains separate key and box identities and immutable evidence before mandatory independent physical-state assignment', () => {
  const { project, story, task, value } = cabinetFixture(), before = copy({ project, story, task, value });
  validateLocalAiOutput(value, directorStoryCausalPropSchema(story, task));
  const result = normalizeDirectorStoryCausalProps(value, story, task);
  assert.deepEqual(result.props.map(item => item.id), ['key', 'box', 'drawer', 'cabinet-door']);
  for (const item of result.props) assert.deepEqual(item.initialState, pending(true));
  assert.deepEqual(result.evidence, value.causalProps.map(item => ({ propId: item.id, eventId: item.sourceEvidence.eventId,
    quote: story.beats.find(event => event.id === item.sourceEvidence.eventId)[item.sourceEvidence.field] })));
  assert.deepEqual(result.roles, value.causalProps.map(({ id: propId, kind, origin }) => ({ propId, kind, origin })));
  assert.deepEqual(Object.keys(result), ['props', 'evidence', 'roles']);
  const scope = directorPropStartStateScope(project, story, task, result);
  const locations = ['Inside the closed drawer', 'Inside the closed cabinet', 'Built into the cabinet, closed', 'Attached to the cabinet, closed'];
  const reviewed = normalizeDirectorPropStartStates({ propStates: result.props.map((item, index) => ({
    propId: item.id, custody: 'unheld', holderId: '', location: locations[index], visibility: index < 2 ? 'hidden' : 'visible',
    eventId: result.evidence[index].eventId, evidence: 'Explicit mocked independent reconstruction from the complete original retrieval and opening events.',
  })) }, scope);
  assert.deepEqual(reviewed.props.slice(0, 2).map(item => item.initialState), [
    { exists: true, location: locations[0], ownerId: '', visibility: 'hidden' },
    { exists: true, location: locations[1], ownerId: '', visibility: 'hidden' },
  ]);
  assert.deepEqual(reviewed.evidence, result.evidence);
  assert.equal(JSON.stringify(scope.payload).includes('Pending independent'), false);
  assert.deepEqual({ project, story, task, value }, before);
});

test('dog opens-box and pushes-ball extraction retains distinct source-backed objects without treating the dog as a prop', () => {
  const story = { mode: 'references', endingPrompt: 'Max stands beside the ball.', characters: [{ id: 'max', name: 'Max' }], locations: [{ id: 'room', name: 'Room' }],
    beats: [{ id: 'open', description: 'Max opens the box lid.', cause: 'The box is shut.', result: 'The ball becomes visible in the box.', characterIds: ['max'], locationId: 'room' },
      { id: 'push', description: 'Max pushes the ball onto the floor.', cause: 'The box is open.', result: 'Max stands beside the ball.', characterIds: ['max'], locationId: 'room' }] };
  const task = directorStoryWorldTasks(story)[0], value = { causalProps: [prop('box', 'A red box.', 'movable-object', 'open'), prop('ball', 'A yellow ball.', 'movable-object', 'open', 'result')] };
  const result = normalizeDirectorStoryCausalProps(value, story, task);
  assert.deepEqual(result.props.map(item => item.id), ['box', 'ball']);
  assert.deepEqual(result.evidence[1], { propId: 'ball', eventId: 'open', quote: story.beats[0].result });
  assert.ok(result.props.every(item => item.initialState.exists && item.id !== 'max'));
});

test('interaction roles distinguish moving an attached part from carrying a whole item while preserving every source fact', () => {
  const story = { mode: 'references', endingPrompt: 'The panel remains attached and the actor holds the box.',
    characters: [{ id: 'actor', name: 'The Actor' }], locations: [{ id: 'room', name: 'The Room' }],
    beats: [
      { id: 'slide', description: 'The actor slides the hanging fabric along its fixed rail, then smooths its lower edge.', cause: 'The fabric hangs unevenly from the rail.', result: 'The fabric stays attached to the rail, evenly arranged.', characterIds: ['actor'], locationId: 'room' },
      { id: 'lift', description: 'The actor lifts the loose box from the floor while wearing a plain coat.', cause: 'The box blocks the route.', result: 'The actor holds the box at waist level; the coat remains worn.', characterIds: ['actor'], locationId: 'room' },
    ] };
  const task = directorStoryWorldTasks(story)[0], before = copy(story), schema = directorStoryCausalPropSchema(story, task);
  for (const branch of schema.properties.causalProps.items.oneOf) {
    assert.match(branch.properties.kind.description, /movable-object: an unattached whole item physically carryable/);
    assert.match(branch.properties.kind.description, /worn-object: an object worn by cast/);
    assert.match(branch.properties.kind.description, /articulated-fixture: an attached set object or structure with a moving part/);
    assert.match(branch.properties.kind.description, /movement of that part does not transfer custody of the whole fixture/);
    assert.match(branch.properties.description.description, /source-supported physical attachment\/support/);
  }
  const messages = directorStoryCausalPropMessages({}, story, task), input = JSON.parse(messages[1].content);
  assert.deepEqual(input.events, story.beats); assert.equal(input.endingPrompt, story.endingPrompt);
  assert.match(messages[0].content, /Contact or movement of an attached part does not transfer custody of the whole fixture/);
  assert.match(messages[0].content, /Preserve the attachment\/support implied by the complete source; do not invent detachment/);
  const value = { causalProps: [
    prop('panel', 'A fabric panel suspended from a fixed rail.', 'articulated-fixture', 'slide'),
    prop('box', 'A loose wooden box.', 'movable-object', 'lift'),
    prop('coat', 'A plain coat worn by the actor.', 'worn-object', 'lift'),
  ] };
  validateLocalAiOutput(value, schema);
  const registry = normalizeDirectorStoryCausalProps(value, story, task);
  assert.deepEqual(registry.roles.map(item => item.kind), ['articulated-fixture', 'movable-object', 'worn-object']);
  assert.equal(registry.evidence[0].quote, story.beats[0].description);
  assert.deepEqual(story, before); assert.ok(directorStoryCausalPropScope({}, story, task).inputTokens < 8192);
});

test('Native26-style raw role mistakes are retained as unapproved evidence rather than noun-based automatic correction', () => {
  const story = { mode: 'references', endingPrompt: 'The drapery is evenly arranged.', characters: [{ id: 'man', name: 'The Man' }], locations: [{ id: 'room', name: 'The Room' }],
    beats: [{ id: 'arrange', description: 'The man pushes the heavy blue drapery along its rail and smooths the attached fabric.', cause: 'The drapery is uneven.', result: 'The attached drapery is evenly arranged.', characterIds: ['man'], locationId: 'room' }] };
  const task = directorStoryWorldTasks(story)[0], raw = { causalProps: [prop('drapery', 'Heavy blue drapery.', 'movable-object', 'arrange')] }, before = copy(raw);
  const args = { schema: directorStoryCausalPropSchema(story, task), messages: directorStoryCausalPropMessages({}, story, task) };
  assert.deepEqual(directorContinuityFixture(raw, args), raw);
  const registry = normalizeDirectorStoryCausalProps(raw, story, task);
  assert.equal(registry.roles[0].kind, 'movable-object'); assert.equal(registry.evidence[0].quote, story.beats[0].description);
  assert.deepEqual(registry.props[0].initialState, pending(true)); assert.equal(registry.passed, undefined);
  const unknown = copy(raw); unknown.causalProps[0].kind = 'auto-fixed-fixture';
  assert.throws(() => normalizeDirectorStoryCausalProps(unknown, story, task), retryable);
  assert.deepEqual(raw, before);
});

test('causal wire contains only identity, appearance, role, origin and immutable event-field selector, with no physical-state or quotation guessing', () => {
  const { story, task } = cabinetFixture(), schema = directorStoryCausalPropSchema(story, task), branches = schema.properties.causalProps.items.oneOf;
  assert.equal(schema.additionalProperties, false); assert.deepEqual(schema.required, ['causalProps']);
  assert.equal(schema.properties.causalProps.maxItems, 8); assert.equal(branches.length, 2);
  for (const branch of branches) {
    assert.deepEqual(branch.required, ['id', 'description', 'kind', 'origin', 'sourceEvidence']);
    assert.equal(branch.additionalProperties, false);
    assert.equal(branch.properties.initialState, undefined); assert.equal(branch.properties.eventId, undefined); assert.equal(branch.properties.evidence, undefined);
    assert.deepEqual(branch.properties.kind.enum, ['movable-object', 'worn-object', 'articulated-fixture']);
    assert.equal(branch.properties.description.maxLength, 180);
    assert.deepEqual(branch.properties.sourceEvidence.oneOf.map(item => item.properties.eventId.enum[0]), story.beats.slice(0, 6).map(event => event.id));
    for (const selector of branch.properties.sourceEvidence.oneOf) {
      assert.deepEqual(selector.required, ['eventId', 'field']); assert.equal(selector.additionalProperties, false);
      assert.deepEqual(selector.properties.field.enum, ['description', 'cause', 'result']);
    }
  }
  assert.deepEqual(branches.map(branch => branch.properties.origin.enum), [['already-present-at-film-start'], ['physically-created-later-on-camera']]);
  story.beats[0].cause = ''; delete story.beats[0].result;
  const selector = directorStoryCausalPropSchema(story, task).properties.causalProps.items.oneOf[0].properties.sourceEvidence.oneOf[0];
  assert.deepEqual(selector.properties.field.enum, ['description']);
  assert.throws(() => validateLocalAiOutput({ eventId: 'beat-1', field: 'cause' }, selector), error => error.statusCode === 422);
});

test('unknown/nonlocal selectors, generated quotes, old wire, duplicate/cast/location identities and provisional state guesses remain rejected', () => {
  const { story, task, value } = cabinetFixture();
  const cases = [
    next => { next.causalProps[0].sourceEvidence.eventId = 'unknown'; },
    next => { next.causalProps[0].sourceEvidence.eventId = 'hall-event'; },
    next => { next.causalProps[0].sourceEvidence.field = 'endingPrompt'; },
    next => { next.causalProps[0].sourceEvidence.quote = story.beats[1].cause; },
    next => { next.causalProps[0].sourceEvidence = story.beats[1].cause; },
    next => { delete next.causalProps[0].sourceEvidence.field; },
    next => { next.causalProps[0].eventId = 'beat-2'; next.causalProps[0].evidence = story.beats[1].cause; delete next.causalProps[0].sourceEvidence; },
    next => { next.causalProps[0].initialState = { exists: true, heldBy: '', location: 'Inside drawer', visibility: 'hidden' }; },
    next => { next.causalProps[1].id = 'key'; }, next => { next.causalProps[0].id = 'young-man'; }, next => { next.causalProps[0].id = 'room'; },
    next => { next.causalProps[0].kind = 'background'; }, next => { next.causalProps[0].origin = 'discovered'; },
    next => { next.causalProps[0].description = '숨겨진 열쇠'; }, next => { next.causalProps[0].description = 'A key. '.repeat(40); },
    next => { next.causalProps[0].confidence = 1; }, next => { next.passed = true; },
    next => { next.causalProps = Array.from({ length: 9 }, (_, index) => ({ ...copy(next.causalProps[0]), id: 'key-' + index })); },
  ];
  for (const mutate of cases) { const next = copy(value); mutate(next); const before = copy(next); assert.throws(() => normalizeDirectorStoryCausalProps(next, story, task), retryable); assert.deepEqual(next, before); }
  for (const changedTask of [{ ...task, id: 'model-owned' }, { ...task, groupId: 'model-owned' }, { ...task, locationId: 'unknown-place' }])
    assert.throws(() => normalizeDirectorStoryCausalProps(value, story, changedTask), retryable);
});

test('explicit typed origin fixes provisional existence without treating source selection as semantic approval of an object or its creation', () => {
  const { project, story, task } = cabinetFixture();
  story.beats.push({ id: 'make', description: 'He folds a sheet into a paper box.', cause: 'He has a sheet of paper.', result: 'A new paper box has been formed.', characterIds: ['young-man'], locationId: 'room' });
  const value = { causalProps: [prop('paper-box', 'A folded paper box.', 'movable-object', 'make', 'result', 'physically-created-later-on-camera')] };
  validateLocalAiOutput(value, directorStoryCausalPropSchema(story, task));
  const result = normalizeDirectorStoryCausalProps(value, story, task);
  assert.deepEqual(result.props[0].initialState, pending(false));
  assert.equal(result.evidence[0].quote, story.beats.at(-1).result);
  assert.equal(result.passed, undefined);
  const scope = directorPropStartStateScope(project, story, task, result);
  const row = { propId: 'paper-box', custody: 'held', holderId: 'young-man', location: 'In the man hands', visibility: 'visible', eventId: 'make', evidence: 'An explicit invalid precreation physical custody fixture.' };
  assert.throws(() => normalizeDirectorPropStartStates({ propStates: [row] }, scope), /before film start it must be unheld and hidden\/offscreen/);
});

test('complete original Korean, lower-case fragments, Unicode, punctuation and long source fields are selected without copying or canonicalization', () => {
  const { story, task, value } = cabinetFixture(), supplied = { causalProps: [copy(value.causalProps[0])] };
  supplied.causalProps[0].sourceEvidence.field = 'description';
  for (const description of ['남자는 서랍을 열고 열쇠를 꺼낸다.',
    'After adjusting his tie, he walks toward the heavy, dark blue stage curtain and steps behind it.',
    'Before moving, café ΔÉTAIL (key[1]+?) rests by the shelf.',
    'He shows the key. he shows the key. AaAaA',
    'An immutable complete field with a key. '.repeat(20) + 'THE ORIGINAL FINAL CLAUSE.']) {
    story.beats[1].description = description;
    const before = copy({ story, supplied });
    assert.equal(normalizeDirectorStoryCausalProps(supplied, story, task).evidence[0].quote, description);
    assert.deepEqual({ story, supplied }, before);
  }
  assert.ok(normalizeDirectorStoryCausalProps(supplied, story, task).evidence[0].quote.length > 240);
});

test('Native24 exact key-placement selector avoids the rejected He/The man copied-sentence mismatch and never reassigns a wrong ID by quote search', () => {
  const story = { mode: 'references', endingPrompt: 'The key rests beside the metallic object.', characters: [{ id: 'man_001', name: 'The Man' }], locations: [{ id: 'location_001', name: 'Opulent Interior' }],
    beats: [
      { id: 'beat_002', description: 'He gently rotates the gold object clockwise to align its center with the framed picture.', cause: 'The gold object is misaligned.', result: 'The gold object is aligned.', characterIds: ['man_001'], locationId: 'location_001' },
      { id: 'beat_003', description: 'The man walks to the draped table and places his metallic key next to the visible metallic object.', cause: 'The key must be positioned to activate the room mechanism.', result: 'The key settles into place.', characterIds: ['man_001'], locationId: 'location_001' },
    ] };
  const task = directorStoryWorldTasks(story)[0], value = { causalProps: [prop('metallic_key', 'A metallic key.', 'movable-object', 'beat_003')] }, before = copy({ story, value });
  const result = normalizeDirectorStoryCausalProps(value, story, task);
  assert.equal(result.evidence[0].eventId, 'beat_003'); assert.equal(result.evidence[0].quote, story.beats[1].description);
  assert.equal(result.props[0].initialState.exists, true);
  validateLocalAiOutput(value.causalProps[0], directorStoryCausalPropSchema(story, task).properties.causalProps.items.oneOf[0]);
  const old = { id: 'metallic_key', description: 'A metallic key.', kind: 'movable-object', origin: 'already-present-at-film-start', eventId: 'beat_003', evidence: story.beats[0].description };
  assert.throws(() => normalizeDirectorStoryCausalProps({ causalProps: [old] }, story, task), retryable);
  assert.deepEqual({ story, value }, before);
});

test('shared previous worlds retain exact appearance and accepted film-start state while rejecting origin resets', () => {
  const { project, story, task, value } = cabinetFixture();
  const accepted = { id: 'key', description: 'A small metal key.', initialState: { exists: true, location: 'Inside the closed drawer', ownerId: '', visibility: 'hidden' } };
  const worlds = [{ id: 'prior-world', locationId: 'hall', layout: 'PRIVATE PRIOR GEOMETRY', props: [accepted] }], before = copy(worlds);
  const request = JSON.parse(directorStoryCausalPropMessages(project, story, task, undefined, { worlds })[1].content);
  assert.deepEqual(request.previouslyBuiltProps, [{ id: accepted.id, description: accepted.description, initialState: { exists: true, location: accepted.initialState.location, visibility: 'hidden', heldBy: '' } }]);
  assert.doesNotMatch(JSON.stringify(request), /PRIVATE PRIOR|ownerId/);
  assert.deepEqual(normalizeDirectorStoryCausalProps(value, story, task, { worlds }).props[0], accepted);
  assert.deepEqual(worlds, before);
  const changed = copy(value); changed.causalProps[0].description = 'A large blue key.';
  assert.throws(() => normalizeDirectorStoryCausalProps(changed, story, task, { worlds }), /exact previously built appearance/);
  const recreated = copy(value); recreated.causalProps[0].origin = 'physically-created-later-on-camera';
  assert.throws(() => normalizeDirectorStoryCausalProps(recreated, story, task, { worlds }), /complete previously registered film-start state/);
  accepted.initialState.ownerId = 'young-man'; accepted.initialState.location = 'In the young man pocket'; accepted.initialState.visibility = 'offscreen';
  assert.deepEqual(normalizeDirectorStoryCausalProps(value, story, task, { worlds }).props[0], accepted);
});

test('later-location registry keeps complete preceding pickups and global chronology while selector targets remain local', () => {
  const { project, story } = cabinetFixture();
  Object.assign(story.beats.at(-1), { description: 'The young man carries the key into the hall.', cause: 'He already retrieved the key.', result: 'He holds the key in the hall.', characterIds: ['young-man'] });
  const task = directorStoryWorldTasks(story).find(item => item.locationId === 'hall'), request = JSON.parse(directorStoryCausalPropMessages(project, story, task)[1].content);
  assert.deepEqual(request.events, [story.beats.at(-1)]); assert.deepEqual(request.precedingEvents, story.beats.slice(0, 6));
  assert.deepEqual(request.filmStartEvent, story.beats[0]); assert.deepEqual(request.chronology, story.beats.map(event => event.id));
  assert.match(request.initialStateInstruction, /NOT before the first current-location event/);
  assert.deepEqual(directorStoryCausalPropSchema(story, task).properties.causalProps.items.oneOf[0].properties.sourceEvidence.oneOf.map(item => item.properties.eventId.enum[0]), ['hall-event']);
  const huge = copy(story); huge.beats[1].result = 'The complete prior physical state. '.repeat(2000);
  assert.equal(JSON.parse(directorStoryCausalPropMessages(project, huge, task)[1].content).precedingEvents[1].result, huge.beats[1].result);
  assert.throws(() => directorStoryCausalPropScope(project, huge, task), error => error.code === 'director_causal_prop_context_too_large');
});

test('Native20 object/location collision still identifies the actual mistaken location role for narrative repair', () => {
  const { story, task, value } = cabinetFixture(); story.locations.push({ id: 'gilded_stand', name: 'Gilded stand' }); value.causalProps[0].id = 'gilded_stand';
  assert.throws(() => normalizeDirectorStoryCausalProps(value, story, task), error => retryable(error)
    && /Prop gilded_stand: this ID already identifies story location gilded_stand/.test(error.message) && /furniture or a zone inside another set/.test(error.message));
});

test('full local extraction retains complete events and ending without unrelated prose, image provenance, copied quotes or state guesses', () => {
  const { project, story, task } = cabinetFixture(), before = copy({ project, story, task }), messages = directorStoryCausalPropMessages(project, story, task), request = JSON.parse(messages[1].content);
  assert.deepEqual(request.events, story.beats.slice(0, 6)); assert.equal(request.endingPrompt, story.endingPrompt); assert.equal(request.objective, story.continuity.objective);
  assert.deepEqual(request.cast, [{ id: 'young-man', name: 'The Young Man' }]);
  assert.doesNotMatch(messages[1].content, /UNRELATED|PRIVATE/);
  assert.match(messages[0].content, /Return no initialState, exists, location, holder or visibility guesses/);
  assert.match(messages[0].content, /merely placing an existing key, picking up, receiving, introducing or discovering it never qualifies/);
  assert.match(messages[0].content, /valid selector is source provenance, not permission to invent an object, origin or event/);
  assert.deepEqual({ project, story, task }, before);
});

test('preflight includes every scoped event, full ending and selector schema and rejects oversized authoritative facts honestly', () => {
  const { project, story, task } = cabinetFixture(), before = copy({ project, story, task }), scope = directorStoryCausalPropScope(project, story, task);
  assert.equal(scope.id, task.id); assert.equal(scope.contextTokens, 8192); assert.equal(scope.maxTokens, 1800);
  assert.ok(scope.inputTokens <= scope.inputBudget && scope.inputBudget < 8192 - 1800);
  const ignored = copy(story); ignored.script = ignored.bible = 'UNRELATED NARRATIVE '.repeat(10000);
  assert.deepEqual(directorStoryCausalPropScope(project, ignored, task), scope);
  const overflow = error => error.statusCode === 413 && error.code === 'director_causal_prop_context_too_large' && /Nothing was truncated/.test(error.message);
  for (const field of ['description', 'cause', 'result']) {
    const huge = copy(story); huge.beats[0][field] = 'A complete causal event phrase. '.repeat(2000);
    assert.throws(() => directorStoryCausalPropScope(project, huge, task), overflow);
    assert.equal(JSON.parse(directorStoryCausalPropMessages(project, huge, task)[1].content).events[0][field], huge.beats[0][field]);
  }
  const huge = copy(story); huge.endingPrompt = 'The complete ending remains authoritative. '.repeat(2000);
  assert.throws(() => directorStoryCausalPropScope(project, huge, task), overflow);
  assert.deepEqual({ project, story, task }, before);
});

test('unused automatic location accepts an explicit empty registry without cross-location or authored-script selector admission', () => {
  const { story } = cabinetFixture(); story.locations.push({ id: 'unused', name: 'Unused' }); const task = directorStoryWorldTasks(story).find(item => item.locationId === 'unused');
  validateLocalAiOutput({ causalProps: [] }, directorStoryCausalPropSchema(story, task));
  assert.deepEqual(normalizeDirectorStoryCausalProps({ causalProps: [] }, story, task), { props: [], evidence: [], roles: [] });
  assert.throws(() => normalizeDirectorStoryCausalProps({ causalProps: [prop('key', 'A metal key.', 'movable-object', 'beat-2')] }, story, task), retryable);
  assert.throws(() => directorStoryCausalPropSchema({ ...story, mode: 'script' }, task), retryable);
});

test('explicit invalid extraction remains unmodified in shared lifecycle fixtures for repair diagnosis', () => {
  const { project, story, task, value } = cabinetFixture(); value.causalProps[0].sourceEvidence.eventId = 'unknown';
  const args = { schema: directorStoryCausalPropSchema(story, task), messages: directorStoryCausalPropMessages(project, story, task) };
  assert.deepEqual(directorContinuityFixture(value, args), value);
});
