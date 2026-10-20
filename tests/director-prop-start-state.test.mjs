import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { directorStoryWorldTasks } from '../backend/director-story.mjs';
import { directorPropStartStateScope, directorPropStartStateSchema, directorPropStartStateMessages,
  normalizeDirectorPropStartStates } from '../backend/director-prop-start-state.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const copy = value => structuredClone(value);
const retryable = error => error.statusCode === 422 && error.retryableOutput === true;
const state = (propId, custody, holderId, location, visibility, eventId, evidence) =>
  ({ propId, custody, holderId, location, visibility, eventId, evidence });

function native21Fixture() {
  // Durable source facts from man-21. These state decisions are explicitly
  // mocked independent outputs; tests do not claim native model/video success.
  const actorId = '0ee4f6a5-3a06-4876-9303-cf50ea7777e8';
  const event = (id, description, cause, result) => ({ id, description, cause, result, characterIds: [actorId], locationId: 'room_1' });
  const story = { mode: 'references', title: 'The concealed decoration', script: 'PRIVATE FULL SCRIPT DUPLICATE', bible: 'PRIVATE BIBLE',
    endingPrompt: 'He places the element safely into the inner pocket of his dark blue suit, then returns the framed picture to its original position.',
    characters: [{ id: actorId, name: 'The Young Man', appearance: 'PRIVATE APPEARANCE', imagePrompt: 'PRIVATE PORTRAIT PROMPT' },
      { id: 'unrelated-actor', name: 'UNRELATED FUTURE ACTOR' }], locations: [{ id: 'room_1', name: 'The Room', imagePrompt: 'PRIVATE ROOM IMAGE PROMPT' }],
    beats: [
      event('beat_001', 'The young man stands before the small white table, his dark blue suit contrasting with the warm light.',
        'The young man notices the arrangement.', 'He is positioned to interact with the objects.'),
      event('beat_002', 'He reaches out, gently lifting the framed picture to one side.',
        'He intends to access the element behind it.', 'The picture is displaced, revealing the element.'),
      event('beat_003', 'He observes the small decorative element positioned behind it on the table surface.',
        'The picture moved aside exposes the object.', 'He sees and can access the hidden element.'),
      event('beat_004', 'He carefully takes the decorative element, noting its texture and color against the white tablecloth.',
        'He can now access it.', 'He holds the decorative element.'),
      event('beat_005', 'He places the element safely into the inner pocket of his dark blue suit, then returns the framed picture to its original position.',
        'He wants to secure the element and restore the arrangement.', 'The element is in his pocket and the picture is restored.'),
    ], continuity: { objective: 'Retrieve the decorative element and restore the picture.', groups: [] } };
  const definitions = [
    ['decorative_element_01', 'A small decorative element.', 'movable-object', 'beat_003', 'the small decorative element'],
    ['framed_picture_01', 'A framed picture.', 'movable-object', 'beat_002', 'the framed picture'],
    ['dark_blue_suit_01', 'A dark blue suit.', 'worn-object', 'beat_005', 'his dark blue suit'],
    ['white_tablecloth_01', 'A white tablecloth.', 'movable-object', 'beat_004', 'the white tablecloth'],
  ];
  const registry = { props: definitions.map(([id, description]) => ({ id, description,
    initialState: { exists: false, ownerId: actorId, location: 'WRONG PROVISIONAL STATE MUST NOT ENTER REQUEST', visibility: 'visible' } })),
  evidence: definitions.map(([propId, , , eventId, quote]) => ({ propId, eventId, quote })),
  roles: definitions.map(([propId, , kind]) => ({ propId, kind, origin: 'already-present-at-film-start' })) };
  const output = { propStates: [
    state('decorative_element_01', 'unheld', '', 'On the table behind the framed picture', 'hidden', 'beat_003', 'The later reveal locates the element on the table before it is taken.'),
    state('framed_picture_01', 'unheld', '', 'On the small white table', 'visible', 'beat_002', 'The later lift starts with the framed picture resting on the table.'),
    state('dark_blue_suit_01', 'worn', actorId, 'Worn on the young man', 'visible', 'beat_001', 'He begins the film wearing the dark blue suit; the later pocket action keeps the same suit.'),
    state('white_tablecloth_01', 'unheld', '', 'Covering the small white table', 'visible', 'beat_004', 'The white tablecloth covers the support beneath the later pickup; nobody carries it.'),
  ] };
  return { project: { style: 'PRIVATE STYLE', references: [{ sourceId: 'PRIVATE SOURCE ID' }] }, story,
    task: directorStoryWorldTasks(story)[0], registry, output, actorId };
}

test('native21 independently supplies unheld table objects and a worn suit, without carrying the extractor ownership guesses into review', () => {
  const { project, story, task, registry, output, actorId } = native21Fixture(), before = copy({ project, story, task, registry, output });
  const scope = directorPropStartStateScope(project, story, task, registry), schema = directorPropStartStateSchema(scope);
  const messages = directorPropStartStateMessages(project, story, scope), payload = JSON.parse(messages[1].content);
  validateLocalAiOutput(output, schema);
  const result = normalizeDirectorPropStartStates(output, scope);
  assert.deepEqual(result.props.map(prop => prop.initialState.ownerId), ['', '', actorId, '']);
  assert.ok(result.props.every(prop => prop.initialState.exists));
  assert.equal(result.props[0].initialState.visibility, 'hidden');
  assert.equal(result.props[1].initialState.location, 'On the small white table');
  assert.equal(result.stateEvidence[2].custody, 'worn');
  assert.deepEqual(result.evidence, registry.evidence);
  assert.deepEqual(result.roles, registry.roles);
  assert.deepEqual(payload.events, story.beats);
  assert.deepEqual(payload.cast, [{ id: actorId, name: 'The Young Man' }]);
  assert.equal(payload.filmStartEventId, story.beats[0].id);
  assert.deepEqual(payload.chronology, story.beats.map(beat => beat.id));
  assert.equal(payload.props.length, 4);
  assert.ok(payload.props.every(prop => !Object.hasOwn(prop, 'initialState') && prop.existsAtFilmStart === true));
  for (const privateText of ['WRONG PROVISIONAL STATE', 'PRIVATE FULL SCRIPT', 'PRIVATE BIBLE', 'PRIVATE STYLE', 'PRIVATE APPEARANCE',
    'PRIVATE PORTRAIT', 'PRIVATE ROOM', 'PRIVATE SOURCE', 'UNRELATED FUTURE']) assert.equal(messages[1].content.includes(privateText), false);
  assert.deepEqual({ project, story, task, registry, output }, before);
  assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.equal(scope.contextTokens, 8192);
  assert.equal(scope.maxTokens, 900);
});

test('custody schema offers a positive unheld choice with empty holder and a separate held/worn choice with known physical holder', () => {
  const { project, story, task, registry, actorId } = native21Fixture();
  const scope = directorPropStartStateScope(project, story, task, registry), branches = directorPropStartStateSchema(scope).properties.propStates.items.oneOf;
  assert.deepEqual(branches.map(branch => branch.properties.custody.enum), [['unheld'], ['held', 'worn']]);
  assert.deepEqual(branches[0].properties.holderId.enum, ['']);
  assert.deepEqual(branches[1].properties.holderId.enum, [actorId]);
  for (const branch of branches) assert.equal(branch.additionalProperties, false);
  const system = directorPropStartStateMessages(project, story, scope)[0].content;
  assert.match(system, /BEFORE filmStartEventId/);
  assert.match(system, /not legal ownership/);
  assert.match(system, /without backdating/);
  assert.match(system, /Objects resting on furniture or tablecloth are unheld/);
  assert.match(system, /Current provisional state guesses are deliberately absent/);
});

test('normalizer requires complete known identities, explicit custody, a known physical holder and scoped original event provenance', () => {
  const { project, story, task, registry, output, actorId } = native21Fixture(), scope = directorPropStartStateScope(project, story, task, registry);
  const invalidEdits = [
    value => value.propStates.pop(),
    value => value.propStates.push(copy(value.propStates[0])),
    value => value.propStates[0].propId = value.propStates[1].propId,
    value => value.propStates[0].propId = 'invented',
    value => value.propStates[0].holderId = actorId,
    value => { value.propStates[0].custody = 'held'; value.propStates[0].holderId = ''; },
    value => { value.propStates[0].custody = 'held'; value.propStates[0].holderId = 'unrelated-actor'; },
    value => value.propStates[0].custody = 'owned',
    value => value.propStates[0].eventId = 'invented-event',
    value => value.propStates[0].evidence = 'x'.repeat(181),
    value => value.propStates[0].location = 'x'.repeat(101),
    value => value.propStates[0].evidence = '추측한 상태',
    value => value.propStates[0].exists = true,
    value => value.other = [],
  ];
  for (const edit of invalidEdits) {
    const value = copy(output); edit(value); const before = copy(value);
    assert.throws(() => normalizeDirectorPropStartStates(value, scope), retryable);
    assert.deepEqual(value, before);
  }
});

test('explicit later creation fixes existence false and cannot be visible or held before its on-camera creation', () => {
  const { project, story, task, actorId } = native21Fixture();
  story.beats = [{ ...story.beats[0], id: 'create', description: 'The young man folds a blank sheet into a paper bird.',
    cause: 'The sheet is flat.', result: 'A paper bird has been formed.' }];
  const registry = { props: [{ id: 'bird', description: 'A folded paper bird.', initialState: { exists: true, ownerId: actorId, visibility: 'visible' } }],
    evidence: [{ propId: 'bird', eventId: 'create', quote: 'A paper bird has been formed.' }],
    roles: [{ propId: 'bird', kind: 'movable-object', origin: 'physically-created-later-on-camera' }] };
  const scope = directorPropStartStateScope(project, story, task, registry), output = { propStates: [
    state('bird', 'unheld', '', 'Not yet formed from the flat paper sheet', 'offscreen', 'create', 'The folding event physically forms the bird after film start.') ] };
  assert.equal(normalizeDirectorPropStartStates(output, scope).props[0].initialState.exists, false);
  for (const changes of [{ visibility: 'visible' }, { custody: 'held', holderId: actorId }, { custody: 'worn', holderId: actorId }]) {
    const bad = copy(output); Object.assign(bad.propStates[0], changes);
    assert.throws(() => normalizeDirectorPropStartStates(bad, scope), /before film start it must be unheld and hidden\/offscreen/);
  }
});

test('complete earlier cross-location actions and named participants establish global-start custody rather than custody after arrival', () => {
  const { project, story, actorId } = native21Fixture();
  story.locations.push({ id: 'hall', name: 'Hall' });
  story.characters.push({ id: 'giver', name: 'The Courier' });
  const priorEvents = [
    { id: 'receive', description: 'The courier hands a sealed envelope to the young man in the hall.', cause: 'The courier carries the envelope.',
      result: 'The young man holds the envelope.', characterIds: [actorId, 'giver'], locationId: 'hall' },
    { id: 'arrive', description: 'The young man walks into the room holding the same envelope.', cause: 'He received the envelope in the hall.',
      result: 'He stands in the room carrying the envelope.', characterIds: [actorId], locationId: 'room_1' },
    { id: 'later', description: 'UNRELATED FUTURE HALL EVENT', cause: 'UNRELATED FUTURE CAUSE', result: 'UNRELATED FUTURE RESULT',
      characterIds: ['unrelated-actor'], locationId: 'hall' },
  ];
  story.beats = priorEvents;
  const registry = { props: [{ id: 'envelope', description: 'A sealed envelope.', initialState: { ownerId: actorId, location: 'WRONG ARRIVAL STATE' } }],
    evidence: [{ propId: 'envelope', eventId: 'arrive', quote: 'the same envelope' }],
    roles: [{ propId: 'envelope', kind: 'movable-object', origin: 'already-present-at-film-start' }] };
  const task = directorStoryWorldTasks(story).find(task => task.locationId === 'room_1'), scope = directorPropStartStateScope(project, story, task, registry);
  const payload = JSON.parse(directorPropStartStateMessages(project, story, scope)[1].content);
  assert.deepEqual(payload.precedingEvents, [priorEvents[0]]);
  assert.deepEqual(payload.events, [priorEvents[1]]);
  assert.deepEqual(payload.chronology, ['receive', 'arrive']);
  assert.equal(payload.filmStartEventId, 'receive');
  assert.deepEqual(payload.cast, [{ id: actorId, name: 'The Young Man' }, { id: 'giver', name: 'The Courier' }]);
  assert.equal(JSON.stringify(payload).includes('UNRELATED FUTURE'), false);
  const output = { propStates: [state('envelope', 'held', 'giver', 'In the courier hands in the hall', 'visible', 'receive',
    'The courier carries the envelope before the first handover; room arrival occurs afterward.')] };
  const result = normalizeDirectorPropStartStates(output, scope);
  assert.equal(result.props[0].initialState.ownerId, 'giver');
  assert.equal(result.stateEvidence[0].eventId, 'receive');
  assert.deepEqual(result.evidence, registry.evidence);
});

test('accepted shared film-start state is input authority and cannot be reset by later local pickup or transfer', () => {
  const { project, story, task, registry, output } = native21Fixture();
  const accepted = { id: 'framed_picture_01', description: registry.props[1].description,
    initialState: { exists: true, location: 'On the original small white table', ownerId: '', visibility: 'visible' } };
  const unrelated = { id: 'other-room-prop', description: 'PRIVATE UNRELATED OBJECT',
    initialState: { exists: true, location: 'PRIVATE UNRELATED STATE', ownerId: '', visibility: 'hidden' } };
  const worlds = [{ props: [accepted, unrelated] }], before = copy(worlds);
  const scope = directorPropStartStateScope(project, story, task, registry, { worlds });
  assert.deepEqual(scope.payload.acceptedFilmStartStates, [{ propId: accepted.id, exists: true, holderId: '',
    location: accepted.initialState.location, visibility: 'visible' }]);
  assert.equal(JSON.stringify(scope.payload).includes('PRIVATE UNRELATED'), false);
  assert.throws(() => normalizeDirectorPropStartStates(output, scope), /complete exact accepted film-start state/);
  output.propStates[1].location = accepted.initialState.location;
  assert.deepEqual(normalizeDirectorPropStartStates(output, scope).props[1].initialState, accepted.initialState);
  const conflicting = copy(worlds); conflicting.push({ props: [{ ...copy(accepted), initialState: { ...copy(accepted.initialState), visibility: 'hidden' } }] });
  assert.throws(() => directorPropStartStateScope(project, story, task, registry, { worlds: conflicting }), /prior worlds disagree/);
  assert.deepEqual(worlds, before);
});

test('state writer preserves complete original-language evidence and event tails, while rejecting missing role/evidence coverage', () => {
  const { project, story, task, registry } = native21Fixture();
  story.beats[2].description += ' 끝까지 유지해야 하는 원래 사건입니다.';
  registry.evidence[0].quote = '끝까지 유지해야 하는 원래 사건입니다.';
  const scope = directorPropStartStateScope(project, story, task, registry);
  assert.equal(scope.payload.props[0].quote, registry.evidence[0].quote);
  assert.equal(scope.payload.events[2].description, story.beats[2].description);
  const missing = copy(registry); missing.roles.pop();
  assert.throws(() => directorPropStartStateScope(project, story, task, missing), retryable);
  const changed = copy(registry); changed.evidence[0].quote = 'A translated paraphrase.';
  assert.throws(() => directorPropStartStateScope(project, story, task, changed), /accepted exact original local-event evidence/);
});

test('complete eight-prop output remains complete, allocates a bounded response, and oversized source fails without truncation', () => {
  const { project, story, task, registry, output } = native21Fixture();
  for (let index = 4; index < 8; index++) {
    const id = 'token_' + index;
    story.beats[0].description += ` A token ${index} rests on the table.`;
    registry.props.push({ id, description: `A token number ${index}.` });
    registry.roles.push({ propId: id, kind: 'movable-object', origin: 'already-present-at-film-start' });
    registry.evidence.push({ propId: id, eventId: 'beat_001', quote: `A token ${index} rests on the table.` });
    output.propStates.push(state(id, 'unheld', '', 'On the table', 'visible', 'beat_001', `The source starts with token ${index} resting on the table.`));
  }
  const scope = directorPropStartStateScope(project, story, task, registry);
  assert.equal(scope.maxTokens, 1760);
  assert.equal(normalizeDirectorPropStartStates(output, scope).props.length, 8);
  assert.equal(directorPropStartStateSchema(scope).properties.propStates.minItems, 8);
  assert.equal(directorPropStartStateSchema(scope).properties.propStates.maxItems, 8);
  const huge = copy(story); huge.beats[0].result += ' Preserve every source movement and physical interaction. '.repeat(1800);
  const before = copy(huge);
  assert.throws(() => directorPropStartStateScope(project, huge, task, registry), error => error.statusCode === 413
    && error.code === 'director_prop_start_state_context_too_large' && /Nothing was truncated/.test(error.message));
  assert.deepEqual(huge, before);
  assert.throws(() => directorPropStartStateScope(project, story, task, registry, { maxTokens: 2000 }), TypeError);
});

test('an empty extracted registry yields an explicit empty state output without inventing scenery or identities', () => {
  const { project, story, task } = native21Fixture(), registry = { props: [], evidence: [], roles: [] };
  const scope = directorPropStartStateScope(project, story, task, registry);
  validateLocalAiOutput({ propStates: [] }, directorPropStartStateSchema(scope));
  assert.deepEqual(normalizeDirectorPropStartStates({ propStates: [] }, scope), { props: [], evidence: [], roles: [], stateEvidence: [] });
  assert.throws(() => normalizeDirectorPropStartStates({ propStates: [state('invented', 'unheld', '', 'On the floor', 'visible', 'beat_001', 'An invented decoration.')] }, scope), retryable);
  const authored = copy(story); authored.mode = 'script';
  assert.throws(() => directorPropStartStateScope(project, authored, task, registry), /automatic story location/);
});

test('actual Gemma rejected pickup-result custody reaches the next state reconstruction as complete fallible history, including renamed IDs', () => {
  const data = JSON.parse(readFileSync(new URL('./fixtures/director-12s-gemma-state-failure.json', import.meta.url), 'utf8'));
  const previous = data.directionAttempts[1], story = data.directionAttempts[2].draft;
  const checks = previous.checks.filter(check => check.criterion === 'prop_coverage' && !check.passed);
  const rejectedStateReview = { story: previous.draft, checks }, before = copy({ data, rejectedStateReview });
  const [task] = directorStoryWorldTasks(story), registry = data.causalPropRegistries[2];
  const scope = directorPropStartStateScope(data.project, story, task, registry, { reviewRegistry: true, rejectedStateReview });
  const messages = directorPropStartStateMessages(data.project, story, scope), payload = JSON.parse(messages[1].content);
  const rejected = payload.rejectedStateReview;
  assert.deepEqual(rejected.criterionChecks, checks);
  assert.equal(rejected.storyFingerprint, previous.draft.fingerprint);
  assert.deepEqual(rejected.worlds, previous.draft.continuity.groups.map(({ id, locationId, props }) => ({ id, locationId, props })));
  assert.equal(rejected.worlds[0].props[0].initialState.ownerId, 'character_1');
  assert.equal(rejected.worlds[0].props[0].initialState.location, 'in hand');
  assert.match(checks[0].evidence, /requires it to be picked up from the wooden side table/);
  assert.deepEqual(rejected.events, previous.draft.beats.map(({ title, weight, referenceIds, groupId, ...event }) => event));
  assert.deepEqual(payload.events, story.beats.map(({ title, weight, referenceIds, groupId, ...event }) => event));
  assert.equal(rejected.filmStartEventId, previous.draft.beats[0].id);
  assert.deepEqual(rejected.chronology, previous.draft.beats.map(beat => beat.id));
  assert.deepEqual(payload.props.map(prop => prop.id), registry.props.map(prop => prop.id));
  assert.notEqual(rejected.worlds[0].props[0].id, payload.props[0].id);
  assert.deepEqual(payload.acceptedFilmStartStates, []);
  assert.ok(payload.props.every(prop => !Object.hasOwn(prop, 'initialState')));
  assert.match(messages[0].content, /previous FAILED draft, not accepted state or new human authority/);
  assert.match(messages[0].content, /pickup result must not be backdated/);
  assert.match(messages[0].content, /Historical renamed IDs establish no aliases/);
  // This is an explicit mocked independent reconstruction, not a code-created
  // state or proof that the installed model obeys its new history context.
  const output = { registryChecks: registry.registryReview.checks, propStates: registry.props.map((prop, index) => state(prop.id,
    'unheld', '', index ? 'In the opulent interior room' : 'On the detailed wooden side table', 'visible', 'beat_1',
    index ? 'The furniture stands in the room before the first action.' : 'The first pickup starts with the object resting on the wooden side table.')) };
  validateLocalAiOutput(output, directorPropStartStateSchema(scope));
  assert.ok(normalizeDirectorPropStartStates(output, scope).props.every(prop => prop.initialState.ownerId === ''));
  const alias = copy(output); alias.propStates[0].propId = rejected.worlds[0].props[0].id;
  assert.throws(() => normalizeDirectorPropStartStates(alias, scope), retryable);
  assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.deepEqual({ data, rejectedStateReview }, before);
});

test('a prior false unheld-pickup critique remains fallible and cannot override current chronology or accepted state contracts', () => {
  const { project, story, task, registry, output } = native21Fixture();
  const prior = copy(story); prior.fingerprint = 'rejected-story';
  prior.continuity.groups = [{ id: task.groupId, locationId: task.locationId, props: [{ id: registry.props[1].id,
    description: registry.props[1].description, initialState: { exists: true, location: 'On the small white table', ownerId: '', visibility: 'visible' } }] }];
  const check = { criterion: 'prop_coverage', passed: false,
    evidence: 'The picture begins unheld but the young man picks it up without a prior release.', correction: 'Assign the picture to the young man before pickup.' };
  const rejectedStateReview = { story: prior, checks: [check] }, before = copy(rejectedStateReview);
  const scope = directorPropStartStateScope(project, story, task, registry, { rejectedStateReview });
  assert.deepEqual(scope.payload.rejectedStateReview.criterionChecks, [check]);
  assert.deepEqual(scope.payload.acceptedFilmStartStates, []);
  assert.match(directorPropStartStateMessages(project, story, scope)[0].content, /critic can wrongly demand prior release for a normal unheld pickup/);
  const result = normalizeDirectorPropStartStates(output, scope);
  assert.equal(result.props[1].initialState.ownerId, '');
  assert.equal(result.props[1].initialState.location, 'On the small white table');
  assert.deepEqual(rejectedStateReview, before);
  for (const edit of [value => value.checks[0].passed = true, value => value.checks[0].criterion = 'material_feasibility',
    value => value.story.continuity.groups[0].props[0].initialState.ownerId = undefined]) {
    const invalidReview = copy(rejectedStateReview); edit(invalidReview);
    assert.throws(() => directorPropStartStateScope(project, story, task, registry, { rejectedStateReview: invalidReview }), retryable);
  }
});

test('rejected state history uses exact location scope, retains earlier global events and fails over budget without clipping or waiving defects', () => {
  const { project, story, task, registry } = native21Fixture();
  const previous = copy(story); previous.fingerprint = 'rejected-story';
  previous.continuity.groups = [
    { id: task.groupId, locationId: task.locationId, props: [{ id: registry.props[0].id, description: registry.props[0].description,
      initialState: { exists: true, location: 'On the table behind the framed picture', ownerId: '', visibility: 'hidden' } }] },
    { id: 'unrelated-group', locationId: 'unrelated-location', props: [{ id: 'unrelated-prop', description: 'PRIVATE UNRELATED PROP',
      initialState: { exists: true, location: 'PRIVATE UNRELATED PLACE', ownerId: '', visibility: 'visible' } }] },
  ];
  const event = { id: 'before', description: 'The young man arrives from the hallway.', cause: 'He walks into the room.',
    result: 'He enters the room holding no decoration.', characterIds: [story.characters[0].id], locationId: 'hallway' };
  previous.beats.unshift(event);
  const checks = [{ criterion: 'prop_coverage', passed: false,
    evidence: 'The hidden element needs the stated picture reveal before it becomes visible.', correction: 'Retain the actual reveal and its original hidden state.' }];
  const rejectedStateReview = { story: previous, checks };
  const scope = directorPropStartStateScope(project, story, task, registry, { rejectedStateReview });
  assert.equal(scope.payload.rejectedStateReview.worlds.length, 1);
  assert.deepEqual(scope.payload.rejectedStateReview.precedingEvents, [event]);
  assert.equal(scope.payload.rejectedStateReview.filmStartEventId, event.id);
  assert.equal(JSON.stringify(scope.payload.rejectedStateReview).includes('PRIVATE UNRELATED'), false);
  const changedLocation = copy(previous); changedLocation.continuity.groups[0].locationId = 'old-room';
  const unmatched = directorPropStartStateScope(project, story, task, registry, { rejectedStateReview: { story: changedLocation, checks } });
  assert.deepEqual(unmatched.payload.rejectedStateReview.worlds, []);
  assert.deepEqual(unmatched.payload.rejectedStateReview.criterionChecks, checks);
  assert.match(unmatched.payload.rejectedStateReview.applicability, /No exact previous locationId matches/);
  const huge = copy(rejectedStateReview); huge.story.beats[1].result += ' Keep the complete rejected physical sequence. '.repeat(1800);
  const before = copy(huge);
  assert.throws(() => directorPropStartStateScope(project, story, task, registry, { rejectedStateReview: huge }), error => error.statusCode === 413
    && error.code === 'director_prop_start_state_context_too_large' && /Nothing was truncated/.test(error.message));
  assert.deepEqual(huge, before);
});
