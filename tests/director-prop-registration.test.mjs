import test from 'node:test';
import assert from 'node:assert/strict';
import { directorStoryPropRegistrationReview } from '../backend/director-prop-registration.mjs';
import { directorStoryDirectionCorrection, normalizeDirectorStoryDirection } from '../backend/director-story.mjs';

const copy = value => structuredClone(value);
function goldFixture() {
  // Complete relevant facts from the Qwen3-8B custody-retry native failure.
  // The enclosing-set and base/table ambiguity remain semantic defects: this
  // structural fixture is never evidence that the native story/film passed.
  const actorId = 'e4857dc5-8c19-4aa7-ba9c-87325216a48a', groupId = 'world_ce9535e6029a4d58';
  const story = { mode: 'references', title: "The Gold Object's Place",
    script: "The young man walks to the left side table, picks up the gold object, then places it on the right table's blue-and-white base. He steps back, confirming the object's new position.",
    endingPrompt: 'The gold object rests on the white-clothed table, aligning with the blue-and-white pattern.',
    characters: [{ id: actorId, name: 'Young Man', appearance: 'Short, styled brown hair; dark navy/black suit with light tan/cream vest and white shirt' }],
    locations: [{ id: 'left_table', name: 'Left Side Table', description: 'Dark wooden furniture with a gold object on it' }],
    beats: [
      ['beat1', 'The young man walks toward the dark wooden table where the gold object rests.', 'The gold object is on the left side table', 'The young man is positioned near the left side table'],
      ['beat2', 'He extends his hand to grasp the gold object on the table.', 'The gold object is on the left side table', 'The young man holds the gold object in his hand'],
      ['beat3', 'He walks to the white-clothed table and sets the gold object on its blue-and-white base.', 'The gold object needs to be on the white-clothed table', 'The gold object is on the white-clothed table'],
    ].map(([id, description, cause, result]) => ({ id, description, cause, result, characterIds: [actorId], locationId: 'left_table', groupId })),
    continuity: { groups: [] } };
  const ids = ['gold_object', 'dark_wooden_table', 'white_clothed_table', 'blue_and_white_base'];
  const props = ids.map(id => ({ id, description: id.replaceAll('_', ' '), initialState: { exists: true, location: 'left_table', ownerId: '', visibility: 'visible' } }));
  story.continuity.groups = [{ id: groupId, locationId: 'left_table', props: copy(props) }];
  const registry = { locationId: 'left_table', props,
    evidence: ids.map((propId, index) => ({ propId, eventId: index < 2 ? 'beat1' : 'beat3', quote: index === 1 ? story.beats[0].description : story.beats[index < 2 ? 0 : 2].cause })),
    roles: ids.map((propId, index) => ({ propId, kind: index ? 'articulated-fixture' : 'movable-object', origin: 'already-present-at-film-start' })),
    stateEvidence: ids.map((propId, index) => ({ propId, custody: 'unheld', eventId: index < 2 ? 'beat1' : 'beat3', evidence: 'The event locates the object unheld before the film begins.' })),
    registryReview: { passed: true, checks: ids.map(propId => ({ propId, verdict: 'independent', relatedPropIds: [], evidence: 'This registered object is one independent state unit.', correction: '' })) } };
  return { actorId, groupId, story, registries: [registry] };
}

test('native distinct gold object IDs and unheld pre-pickup state pass only exact registration, preserving full original facts', () => {
  const fixture = goldFixture(), before = copy(fixture), review = directorStoryPropRegistrationReview(fixture.story, fixture);
  assert.equal(review.passed, true);
  assert.equal(review.semanticApproval, false);
  assert.deepEqual(review.checks.map(check => [check.criterion, check.passed, check.source]), [['prop_coverage', true, 'application'], ['cast_prop_separation', true, 'application']]);
  assert.deepEqual(review.issues, []);
  assert.ok(review.semanticChecksRequired.includes('physical-custody-sequence'));
  assert.ok(review.semanticChecksRequired.includes('visibility-and-reveal'));
  assert.equal(fixture.story.continuity.groups[0].props[0].initialState.ownerId, '');
  assert.notEqual(fixture.story.continuity.groups[0].props[0].id, fixture.actorId);
  assert.equal(review.registryFingerprints[0].fingerprint.length, 64);
  assert.deepEqual(fixture, before);
});

test('a later pickup does not authorize changing the accepted initial holder or any physical start field', () => {
  for (const change of [{ ownerId: goldFixture().actorId }, { exists: false }, { location: 'right_table' }, { visibility: 'hidden' }]) {
    const fixture = goldFixture(); Object.assign(fixture.story.continuity.groups[0].props[0].initialState, change);
    const before = copy(fixture), review = directorStoryPropRegistrationReview(fixture.story, fixture);
    assert.equal(review.passed, false);
    assert.ok(review.issues.some(issue => issue.code === 'film-start-preservation'));
    assert.deepEqual(fixture, before);
  }
});

test('exact living cast collision, missing objects, duplicated objects and invented holders are blocked without semantic ID guessing', () => {
  for (const [edit, expectedCode] of [
    [fixture => { fixture.story.continuity.groups[0].props[0].id = fixture.actorId; }, 'cast-prop-id-collision'],
    [fixture => { fixture.story.continuity.groups[0].props.pop(); }, 'world-prop-coverage'],
    [fixture => { fixture.story.continuity.groups[0].props[1].id = 'gold_object'; }, 'world-prop-coverage'],
    [fixture => { fixture.registries[0].props[0].initialState.ownerId = 'unregistered-holder'; fixture.story.continuity.groups[0].props[0].initialState.ownerId = 'unregistered-holder'; }, 'unknown-film-start-holder'],
  ]) {
    const fixture = goldFixture(); edit(fixture);
    const review = directorStoryPropRegistrationReview(fixture.story, fixture);
    assert.equal(review.passed, false);
    assert.ok(review.issues.some(issue => issue.code === expectedCode), JSON.stringify(review.issues));
  }
});

test('original event registration requires exact complete source fields, scoped extraction and current independent state evidence', () => {
  for (const [edit, expectedCode] of [
    [fixture => { fixture.registries[0].evidence[0].eventId = 'fabricated-event'; }, 'immutable-event-evidence'],
    [fixture => { fixture.registries[0].evidence[0].quote = 'The gold object rests on the left table.'; }, 'immutable-event-evidence'],
    [fixture => { fixture.registries[0].evidence.pop(); }, 'incomplete-source-evidence'],
    [fixture => { fixture.registries[0].stateEvidence[0].eventId = 'fabricated-event'; }, 'film-start-state-registration'],
    [fixture => { fixture.registries[0].stateEvidence[0].custody = 'held'; }, 'film-start-state-registration'],
    [fixture => { fixture.registries[0].registryReview.passed = false; }, 'unaccepted-registry-identity'],
    [fixture => { fixture.registries[0].registryReview.checks[0].verdict = 'uncertain'; }, 'unaccepted-registry-identity'],
    [fixture => { fixture.registries.length = 0; }, 'missing-current-registry'],
  ]) {
    const fixture = goldFixture(); edit(fixture);
    const review = directorStoryPropRegistrationReview(fixture.story, fixture);
    assert.equal(review.passed, false);
    assert.ok(review.issues.some(issue => issue.code === expectedCode), JSON.stringify(review.issues));
  }
  const fixture = goldFixture();
  fixture.story.beats[0].cause = '금색 물건은 왼쪽 탁자에 놓여 있다. 원본 사실은 줄이지 않는다.';
  fixture.registries[0].evidence[0].quote = fixture.story.beats[0].cause;
  assert.equal(directorStoryPropRegistrationReview(fixture.story, fixture).passed, true, 'The entire exact original language is provenance, never a translated snippet.');
});

test('accepted existence origin still blocks initially visible or held objects physically created later', () => {
  const fixture = goldFixture(), registry = fixture.registries[0], prop = registry.props[0];
  registry.roles[0].origin = 'physically-created-later-on-camera';
  assert.ok(directorStoryPropRegistrationReview(fixture.story, fixture).issues.some(issue => issue.code === 'origin-registration'));
  prop.initialState.exists = false;
  fixture.story.continuity.groups[0].props[0].initialState.exists = false;
  assert.ok(directorStoryPropRegistrationReview(fixture.story, fixture).issues.some(issue => issue.code === 'later-creation-start-state'));
  prop.initialState.visibility = 'hidden'; fixture.story.continuity.groups[0].props[0].initialState.visibility = 'hidden';
  assert.equal(directorStoryPropRegistrationReview(fixture.story, fixture).passed, true);
});

test('shared prop keeps its global start state after cross-location transfer and exact provenance can cite earlier events', () => {
  const fixture = goldFixture(), registry = copy(fixture.registries[0]);
  fixture.story.locations.push({ id: 'hall' });
  const group = { id: 'hall-group', locationId: 'hall', props: [copy(registry.props[0])] };
  fixture.story.continuity.groups.push(group);
  fixture.story.beats.push({ id: 'arrive', description: 'He arrives in the hall holding the same gold object.', cause: 'He collected the gold object in the original room.', result: 'He stands in the hall with the gold object.', characterIds: [fixture.actorId], locationId: 'hall', groupId: group.id });
  registry.locationId = 'hall';
  for (const field of ['props', 'roles', 'stateEvidence']) registry[field] = registry[field].slice(0, 1);
  registry.registryReview.checks = registry.registryReview.checks.slice(0, 1);
  registry.evidence = [{ propId: 'gold_object', eventId: 'arrive', quote: fixture.story.beats.at(-1).description }];
  fixture.registries.push(registry);
  assert.equal(directorStoryPropRegistrationReview(fixture.story, fixture).passed, true);
  registry.props[0].initialState.ownerId = fixture.actorId;
  registry.stateEvidence[0].custody = 'held';
  group.props[0].initialState.ownerId = fixture.actorId;
  assert.ok(directorStoryPropRegistrationReview(fixture.story, fixture).issues.some(issue => issue.code === 'shared-film-start-preservation'));
});

test('exact registration success cannot waive semantic initially-held/table-pickup, absent reveal or living alias failures', () => {
  const cases = [
    ['prop_coverage', 'The actor initially holds gold_object but picks it up from an unheld table with no release.', 'Make the earliest pickup start from the actual registered holder without an invented release.'],
    ['prop_coverage', 'The initially hidden object is visibly used without an actual reveal or reframing event.', 'Stage the actual reveal before the required visual use.'],
    ['cast_prop_separation', 'Prop different_id describes the same living Young Man as the supplied character appearance.', 'Keep this living person in cast and preserve its actual distinct inanimate belongings separately.'],
  ];
  for (const [criterion, evidence, correction] of cases) {
    const fixture = goldFixture();
    if (evidence.startsWith('The actor')) {
      for (const prop of [fixture.registries[0].props[0], fixture.story.continuity.groups[0].props[0]]) prop.initialState.ownerId = fixture.actorId;
      fixture.registries[0].stateEvidence[0].custody = 'held';
    }
    if (evidence.startsWith('The initially')) for (const prop of [fixture.registries[0].props[0], fixture.story.continuity.groups[0].props[0]]) prop.initialState.visibility = 'hidden';
    const exact = directorStoryPropRegistrationReview(fixture.story, fixture);
    assert.equal(exact.passed, true, 'A structural receipt does not pretend to discover a semantic contradiction from prose.');
    const semantic = normalizeDirectorStoryDirection({ checks: [{ criterion, passed: false, evidence, correction }] }, { criteria: [criterion] });
    assert.equal(semantic.passed, false);
    assert.equal(directorStoryDirectionCorrection([exact, semantic]), directorStoryDirectionCorrection([semantic]));
    assert.ok(directorStoryDirectionCorrection([exact, semantic]).includes(correction));
    assert.deepEqual(semantic.issues[0], { id: 'story_' + criterion, criterion, passed: false, evidence, correction });
  }
});
