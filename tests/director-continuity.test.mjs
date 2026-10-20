import test from 'node:test';
import assert from 'node:assert/strict';
import { directorStoryDraftSchema, directorStoryDraftMessages, normalizeDirectorStoryDraft, directorBeatScaffold, directorStoryFingerprint } from '../backend/director-story.mjs';
import { directorShotsSchema, directorShotMessages, normalizeDirectorShots, normalizeDirectorPlan } from '../backend/director-plan.mjs';
import { directorContinuityOpeningText, directorContinuityMotionText, directorContinuityStateCurrent, directorContinuityStateText } from '../backend/director-shot-contract.mjs';
import { directorReviewMessages, directorReviewScopes, directorDeterministicReview } from '../backend/director-review.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

function fixture(place = 'workshop', propId = 'bolt') {
  const references = [{ id: 'subject', sourceId: 'saved-subject', label: 'Subject', role: 'character', description: 'One recurring adult.' },
    { id: 'place', sourceId: 'saved-place', label: 'Place', role: 'location', description: 'A place with a fixed work surface.' }];
  const project = { idea: '', script: '', style: '', targetSeconds: 12, language: 'English', references, videoSettings: { generateAudio: true } };
  const prop = { id: propId, description: 'One small red ' + propId, initialState: { exists: true, location: 'on the surface at screen right', ownerId: '', visibility: 'offscreen' } };
  const rawStory = { title: 'A small useful discovery', synopsis: 'An adult notices an object and takes it.', bible: 'One adult and one object keep their identity and place.',
    script: 'The adult reaches the fixed work surface and notices a red object. The adult picks it up and holds it with a satisfied smile.',
    endingPrompt: 'The adult stands at the work surface and smiles while holding the red object.',
    characters: [{ id: 'adult', name: 'Adult', appearance: 'An adult in a gray jacket.', imagePrompt: 'One adult in a gray jacket.', referenceIds: ['subject'] }],
    locations: [{ id: place, name: place, description: 'An aisle leads to a fixed work surface on the right.', imagePrompt: 'An empty ' + place + ' with a work surface.', referenceIds: ['place'] }],
    beats: ['notice', 'take'].map((id, index) => ({ id, title: id, description: index ? 'The adult takes the object.' : 'The adult notices the object.',
      cause: index ? 'The adult has found the object.' : 'The object lies on the work surface.', result: index ? 'The adult holds the object.' : 'The adult stops beside the object.',
      weight: 1, characterIds: ['adult'], locationId: place, referenceIds: ['subject', 'place'], groupId: 'scene' })),
    continuity: { objective: 'Find and take the small red object.', groups: [{ id: 'scene', locationId: place, layout: 'The aisle runs from the entrance at screen left to the work surface at screen right.',
      axis: 'entrance-to-work-surface, screen left to screen right', cameraSide: 'south side of the aisle', props: [prop] }] } };
  const story = normalizeDirectorStoryDraft(rawStory, project, { output: true, mode: 'references' }); project.story = story;
  const actor = (position, travel, pose = 'upright, hands empty') => ({ id: 'adult', position, facing: 'toward the surface at screen right', travel, pose });
  const state = (position, travel, held = false) => ({ actors: [actor(position, travel, held ? 'upright, smiling, red object in right hand' : undefined)],
    props: [{ id: propId, exists: true, location: held ? 'in the adult right hand' : prop.initialState.location, ownerId: held ? 'adult' : '', visibility: 'visible' }] });
  const expected = [{ id: 'one', beatId: 'notice', scene: 1, duration: 6 }, { id: 'two', beatId: 'take', scene: 2, duration: 6 }];
  const item = (index, overrides = {}) => ({ id: expected[index].id, title: index ? 'Take the object' : 'Notice the object', description: 'The adult performs the intended action.',
    prompt: 'The adult takes one purposeful step toward the work surface. The camera stays on the same side of the aisle.', duration: 6, connection: 'cut',
    beatId: expected[index].beatId, characterIds: ['adult'], locationId: place, referenceIds: ['subject', 'place'],
    startState: 'The adult walks through the space.', action: index ? 'The adult lifts the red object from the surface with the right hand.' : 'The adult takes one step to the work surface and notices the red object.',
    endState: 'The adult is in the same space.', dialogue: [], sound: { ambience: 'Quiet room tone.', effects: '', music: '' },
    continuity: { groupId: 'scene', start: state('at the entrance', 'screen left to right'), end: state('beside the work surface at screen right', 'stopped', Boolean(index)), transitionReason: '' }, ...overrides });
  const limits = { story, minSeconds: 4, maxSeconds: 15, maxShots: 96, audioEnabled: true };
  const normalize = (items, slots = expected, previousShot) => normalizeDirectorShots({ shots: items }, slots, { language: 'English', story, references, limits,
    fixedDurations: true, first: !previousShot, previousShot, endingPrompt: story.endingPrompt, finalShotId: 'two' });
  return { project, rawStory, story, expected, item, state, limits, normalize };
}

test('fresh reference-only stories own a bounded objective/layout/axis/prop contract while legacy authored stories remain unchanged', () => {
  for (const [place, prop] of [['workshop', 'bolt'], ['bakery', 'loaf'], ['observatory', 'lens']]) {
    const f = fixture(place, prop), before = structuredClone(f.rawStory), schema = directorStoryDraftSchema(f.project.references, 12, 'references');
    validateLocalAiOutput(f.rawStory, schema);
    assert.ok(schema.required.includes('continuity')); assert.ok(schema.properties.beats.items.required.includes('groupId'));
    assert.equal(f.story.continuity.version, 1); assert.equal(f.story.continuity.groups[0].props[0].id, prop); assert.equal(f.story.beats[1].groupId, 'scene');
    assert.deepEqual(f.rawStory, before);
    const messages = directorStoryDraftMessages(f.project, 'references'), request = JSON.parse(messages[1].content);
    assert.equal(request.idea, ''); assert.equal(request.suppliedScript, ''); assert.match(request.continuityContract, /found object already exists/);
    const old = structuredClone(f.rawStory); delete old.continuity; old.beats.forEach(beat => delete beat.groupId);
    assert.equal(normalizeDirectorStoryDraft(old, f.project).continuity, undefined);
    assert.throws(() => normalizeDirectorStoryDraft(old, f.project, { output: true }), error => error.retryableOutput && /continuity/.test(error.message));
  }
});

test('story and shot schemas explain physical custody while preserving ownerId and placing mutable location in the state', () => {
  const f = fixture(), before = structuredClone(f.rawStory);
  const storySchema = directorStoryDraftSchema(f.project.references, 12, 'references');
  const storyProp = storySchema.properties.continuity.properties.groups.items.properties.props.items;
  const storyOwner = storyProp.properties.initialState.properties.ownerId;
  assert.match(storyOwner.description, /physically holding, carrying or wearing/);
  assert.match(storyOwner.description, /Empty means nobody holds or wears.*legal ownership/);
  assert.equal(storyOwner.type, 'string'); assert.equal(storyOwner.maxLength, 80);
  assert.match(storyProp.properties.description.description, /Identity and appearance only/);
  assert.match(storyProp.properties.description.description, /mutable placement.*initialState\.location/);
  const schema = directorShotsSchema([f.expected[1]], undefined, f.limits, f.project.references);
  const continuity = schema.properties.shots.items.properties.continuity;
  for (const boundary of ['start', 'end']) {
    const prop = continuity.properties[boundary].properties.props.items;
    assert.deepEqual(prop.required, ['id', 'exists', 'location', 'ownerId', 'visibility']);
    assert.deepEqual(prop.properties.ownerId.enum, ['', 'adult']);
    assert.equal(prop.properties.ownerId.description, storyOwner.description);
    assert.equal(prop.properties.heldBy, undefined);
  }
  const scene = { id: 'take-scene', scene: 2, title: 'Take', description: 'Take the object.', beat: f.story.beats[1], shots: [f.expected[1]] };
  const request = JSON.parse(directorShotMessages(f.project, f.story, scene, null, { limits: f.limits })[1].content);
  assert.match(request.continuityInstruction, /ownerId means the actor physically holding, carrying or wearing.*never legal ownership/);
  assert.match(request.continuityInstruction, /Picking up an unattached whole object ends with ownerId set to the actor and location at their hands\/body/);
  assert.match(request.continuityInstruction, /Contact or movement of an attached part preserves its support and does not imply carrying the whole fixture/);
  assert.match(request.continuityInstruction, /put-down begins held and ends unheld at its destination/);
  assert.match(request.continuityInstruction, /current state determines placement/);
  validateLocalAiOutput(f.rawStory, storySchema);
  const held = f.normalize([f.item(0), f.item(1)]).shots[1].continuity.end.props[0];
  assert.deepEqual(held, { id: 'bolt', exists: true, location: 'in the adult right hand', ownerId: 'adult', visibility: 'visible' });
  assert.deepEqual(f.rawStory, before);
});

test('default shot allocation avoids extra composition cuts and feasible explicit counts rebalance causal beat time without losing the total', () => {
  const f = fixture(), story = { ...f.story, beats: [f.story.beats[0]] };
  assert.equal(directorBeatScaffold(story, 15).flatMap(scene => scene.shots).length, 1);
  assert.equal(directorBeatScaffold(story, 30).flatMap(scene => scene.shots).length, 2);
  const four = directorBeatScaffold({ ...f.story, beats: [...f.story.beats, { ...f.story.beats[1], id: 'resolve' }] }, 60, { shotCount: 4 });
  const slots = four.flatMap(scene => scene.shots); assert.equal(slots.length, 4); assert.equal(slots.reduce((sum, shot) => sum + shot.duration, 0), 60);
  assert.ok(slots.every(shot => shot.duration >= 4 && shot.duration <= 15)); assert.equal(new Set(slots.map(shot => shot.beatId)).size, 3);
  const three = directorBeatScaffold(f.story, 12, { shotCount: 3 }); assert.equal(three.flatMap(scene => scene.shots).length, 3);
  assert.equal(directorStoryDraftSchema([], 60, 'idea', { shotCount: 2 }).properties.beats.maxItems, 2);
  const request = JSON.parse(directorStoryDraftMessages({ ...f.project, idea: 'Two shots of a small discovery.' }, 'idea')[1].content);
  assert.equal(request.requestedShotCount, 2);
  assert.throws(() => directorBeatScaffold(f.story, 60, { shotCount: 3 }), /requested count cannot cover/);
});

test('same-group cuts inherit the exact preceding world state and first openings inherit pre-existing props instead of materializing them during discovery', () => {
  const f = fixture(), inputs = [f.item(0), f.item(1)], before = structuredClone(inputs), shots = f.normalize(inputs).shots;
  assert.deepEqual(shots[0].continuity.start.props, f.story.continuity.groups[0].props.map(prop => ({ id: prop.id, ...prop.initialState })));
  assert.deepEqual(shots[1].continuity.start, shots[0].continuity.end);
  assert.equal(shots[1].continuity.start.actors[0].travel, 'stopped'); assert.equal(shots[1].continuity.start.props[0].ownerId, '');
  assert.equal(shots[1].continuity.end.props[0].ownerId, 'adult'); assert.equal(shots[0].continuity.cameraSide, 'south side of the aisle');
  assert.equal(shots[1].startState, directorContinuityStateText(shots[0].continuity.end, { characterIds: ['adult'] }));
  assert.ok(directorContinuityStateCurrent(shots[1])); assert.deepEqual(inputs, before);
  const separate = f.normalize([f.item(1)], [f.expected[1]], shots[0]).shots[0]; assert.deepEqual(separate.continuity.start, shots[0].continuity.end);
  const opening = directorContinuityOpeningText(shots[1], f.story); assert.match(opening, /Prop bolt: exists/); assert.match(opening, /not held or worn by any actor/);
  assert.doesNotMatch(opening, /lifts|holds|smiling/); assert.match(shots[1].prompt, /screen right/); assert.match(shots[1].prompt, /south side/);
  assert.equal((shots[1].prompt.match(/Required resulting world state/g) || []).length, 1);
});

test('unknown props/owners and nonexistent visible objects remain invalid; purposeful location/axis changes need an explicit bridge', () => {
  const f = fixture(), first = f.normalize([f.item(0)], [f.expected[0]]).shots[0];
  const missing = f.item(0); missing.continuity.end.props = [];
  assert.throws(() => f.normalize([missing], [f.expected[0]]), error => error.retryableOutput && /every shared prop/.test(error.message));
  const absent = f.item(0); Object.assign(absent.continuity.end.props[0], { exists: false, ownerId: '', visibility: 'visible' });
  assert.throws(() => f.normalize([absent], [f.expected[0]]), error => error.retryableOutput && /nonexistent/.test(error.message));
  const unknown = f.item(0); unknown.continuity.end.props[0].ownerId = 'invented-actor';
  assert.throws(() => f.normalize([unknown], [f.expected[0]]), error => error.retryableOutput && /known actor physically holding or wearing/.test(error.message));
  const secondGroup = { ...structuredClone(f.story.continuity.groups[0]), id: 'after-turn', axis: 'a deliberate reverse view of the work surface', cameraSide: 'north side of the aisle' };
  const changedStory = structuredClone(f.story); changedStory.continuity.groups.push(secondGroup); changedStory.beats[1].groupId = secondGroup.id;
  const item = f.item(1); item.continuity.groupId = secondGroup.id;
  const normalize = () => normalizeDirectorShots({ shots: [item] }, [f.expected[1]], { story: changedStory, language: 'English', references: f.project.references, fixedDurations: true, previousShot: first });
  assert.throws(normalize, error => error.retryableOutput && /visual bridge/.test(error.message));
  item.continuity.transitionReason = 'The camera visibly pans around the surface after the adult stops, then cuts to the reverse view.';
  assert.equal(normalize().shots[0].continuity.cameraSide, 'north side of the aisle');
  assert.match(directorContinuityMotionText(normalize().shots[0], changedStory), /Intentional visual transition/);
});

test('manual state and full-prompt edits preserve authored prose without reapplying an obsolete automatic world ledger', () => {
  const f = fixture(), plan = { ...f.story, storyId: f.story.id, shots: f.normalize([f.item(0), f.item(1)]).shots }, project = { ...f.project, plan };
  const edit = structuredClone(plan); edit.shots[0].startState = 'My authored view begins outside the doorway, with the subject facing left.';
  const saved = normalizeDirectorPlan(edit, f.project.references, {}, project);
  assert.equal(saved.shots[0].startState, edit.shots[0].startState); assert.equal(directorContinuityStateCurrent(saved.shots[0]), false);
  assert.equal(directorContinuityOpeningText(saved.shots[0], f.story), ''); assert.match(saved.shots[0].prompt, /My authored view begins outside/);
  assert.deepEqual(saved.shots[0].continuity, plan.shots[0].continuity);
  const prose = structuredClone(plan); prose.shots[0].prompt = 'My entire manual shot: the subject waits outside the doorway.';
  const manual = normalizeDirectorPlan(prose, f.project.references, {}, project).shots[0]; assert.equal(manual.prompt, prose.shots[0].prompt);
  assert.equal('promptDigest' in manual.promptProvenance, false);
  assert.equal(directorContinuityStateCurrent(manual), false);
  assert.equal(directorContinuityOpeningText(manual, f.story), '');
  assert.equal(directorContinuityMotionText(manual, f.story), '');
  assert.deepEqual(manual.continuity, plan.shots[0].continuity);
  assert.equal(plan.shots[0].promptProvenance.promptDigest.length, 64);
  const explicit = structuredClone(plan.shots[0]); delete explicit.promptProvenance;
  explicit.prompt = 'My explicit authored ledger has a separate motion prompt.';
  assert.equal(directorContinuityStateCurrent(explicit), true);
  assert.match(directorContinuityOpeningText(explicit, f.story), /Exact world state/);
});

test('8k writing and review retain complete compact spatial facts, camera handoffs and raw-provenance exclusion', () => {
  const f = fixture(), shots = f.normalize([f.item(0), f.item(1)]).shots, plan = { ...f.story, storyId: f.story.id, shots };
  const scene = { id: 'second', scene: 2, title: 'Take', description: 'Take the object.', beat: f.story.beats[1], shots: [f.expected[1]] };
  const request = JSON.parse(directorShotMessages(f.project, f.story, scene, shots[0], { limits: f.limits })[1].content);
  assert.deepEqual(request.previousShot.continuity.end, shots[0].continuity.end); assert.deepEqual(request.previousShot.camera, shots[0].camera);
  assert.equal(request.continuityContext.groups[0].layout, f.story.continuity.groups[0].layout); assert.equal('promptProvenance' in request.previousShot, false);
  const schema = directorShotsSchema([f.expected[1]], undefined, f.limits, f.project.references);
  assert.equal(schema.properties.shots.items.properties.prompt.maxLength, 320); validateLocalAiOutput({ shots: [f.item(1)] }, schema);
  assert.deepEqual(request.requiredPropIdsByGroup, { scene: ['bolt'] });
  const revision = JSON.parse(directorShotMessages(f.project, f.story, scene, shots[0], { currentShots: [shots[1]], comments: [{ id: 'camera-note', text: 'Use a closer view.' }], limits: f.limits })[1].content);
  const { stateDigest, ...sceneFacts } = shots[1].continuity;
  assert.equal(revision.currentShots[0].prompt, undefined); assert.deepEqual(revision.currentShots[0].continuity, sceneFacts);
  assert.equal(revision.currentShots[0].startState, undefined); assert.equal(revision.currentShots[0].endState, undefined);
  assert.deepEqual(revision.currentShots[0].continuity.start, shots[1].continuity.start);
  assert.deepEqual(revision.currentShots[0].continuity.end, shots[1].continuity.end);
  assert.match(revision.instruction, /at most 35 words/); assert.match(revision.instruction, /Never copy a long compiled prompt/);
  const scopes = directorReviewScopes(f.project, plan, { contextTokens: 8192, maxTokens: 2400, paged: true });
  for (const scope of scopes) { assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget); const content = directorReviewMessages(f.project, plan, undefined, scope)[1].content;
    assert.doesNotMatch(content, /promptProvenance|stateDigest/); assert.match(content, /cameraSide|south side/); }
  assert.equal(directorDeterministicReview(f.project, plan).length, 0);
  const reset = structuredClone(plan); reset.shots[1].continuity.start.props[0].ownerId = 'adult';
  assert.ok(directorDeterministicReview(f.project, reset).some(issue => /resets.*prop/.test(issue.message)));
  const changed = structuredClone(f.story); changed.continuity.groups[0].cameraSide = 'north side'; assert.notEqual(directorStoryFingerprint(changed), f.story.fingerprint);
});

test('single-shot schema requires every scoped prop in both states and excludes unrelated groups and actors before normalization', () => {
  const f = fixture();
  f.story.characters.push({ id: 'visitor', name: 'Visitor', appearance: 'An unrelated visitor.', referenceIds: [] });
  f.story.locations.push({ id: 'other-place', name: 'Other place', description: 'An unrelated room.', referenceIds: [] });
  f.story.continuity.groups.push({ id: 'other-group', locationId: 'other-place', props: [{ id: 'other-prop' }, { id: 'second-other-prop' }] });
  f.story.beats.push({ id: 'other-beat', groupId: 'other-group', characterIds: ['visitor'], locationId: 'other-place' });
  const schema = directorShotsSchema([f.expected[1]], undefined, f.limits, f.project.references), contract = schema.properties.shots.items.properties.continuity;
  assert.deepEqual(contract.properties.groupId.enum, ['scene']);
  assert.deepEqual(schema.properties.shots.items.properties.beatId.enum, ['take']);
  for (const key of ['start', 'end']) {
    const props = contract.properties[key].properties.props, actors = contract.properties[key].properties.actors;
    assert.equal(props.minItems, 1); assert.equal(props.maxItems, 1); assert.deepEqual(props.items.properties.id.enum, ['bolt']);
    assert.deepEqual(actors.items.properties.id.enum, ['adult']);
    const missing = f.item(1); missing.continuity[key].props = [];
    assert.throws(() => validateLocalAiOutput({ shots: [missing] }, schema), error => error.code === 'invalid-ai-output' && error.message.includes('.continuity.' + key + '.props'));
    const unknown = f.item(1); unknown.continuity[key].props[0].id = 'other-prop';
    assert.throws(() => validateLocalAiOutput({ shots: [unknown] }, schema), error => error.code === 'invalid-ai-output');
  }
  const missingEnd = f.item(1); missingEnd.continuity.end.props = [];
  assert.throws(() => f.normalize([missingEnd], [f.expected[1]]), error => error.retryableOutput && /every shared prop/.test(error.message));
  validateLocalAiOutput({ shots: [f.item(1)] }, schema);
});
