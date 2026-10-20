import test from 'node:test';
import assert from 'node:assert/strict';
import {
  directorNarrativePlanAllocation, normalizeDirectorNarrativeStoryboard, directorNarrativeWorldTasks,
  directorNarrativeWorldSourceCues, applyDirectorNarrativeWorlds, directorNarrativeScheduleScope,
  normalizeDirectorNarrativeSchedule, directorNarrativeDirectionScope, directorNarrativeFirstPictureScope,
  directorNarrativeFirstPictureProjection, normalizeDirectorNarrativeFirstPicture, unpackDirectorNarrativePlanFacts,
} from '../backend/director-narrative-plan.mjs';
import { directorBuildProductionSource } from '../backend/director-production-source.mjs';
import { DIRECTOR_FIRST_PICTURE_MAX_LENGTH } from '../backend/director-shot-timeline.mjs';
import { directorTimelineScheduleFixture, directorTimelineFixture } from './helpers/director-timeline-fixture.mjs';

const clone = value => structuredClone(value);
const actorState = (id, overrides = {}) => ({ id, presence: 'in-scene', position: 'Seated beside the cabin hearth.',
  facing: 'Toward the fire.', travel: 'Still.', pose: 'Seated with empty hands.', ...overrides });
const propState = (id, overrides = {}) => ({ id, exists: true, location: 'On the attic floor.', ownerId: '', visibility: 'hidden', ...overrides });
const request = scope => Object.assign({}, ...scope.messages.filter(message => message.role === 'user')
  .map(message => unpackDirectorNarrativePlanFacts(JSON.parse(message.content))));

// Typed authored transport only; no mock supplies semantic or pixel approval.
function fixture({ actors = [{ id: 'eli', name: 'Eli', appearance: 'An older man in a wool coat.' }],
  location = { id: 'cabin', name: 'Cabin', description: 'A rustic cabin with a hearth and a wooden table.' },
  props = [{ id: 'lantern', description: 'An old lantern.', initialState: propState('lantern') }],
  startActors = actors.map(actor => actorState(actor.id)), endActors = startActors,
  firstAction = 'Eli sits beside the cabin hearth, watching the fire. Later he enters the attic and discovers the glowing lantern.',
  human = {}, framedPropIds = [], windowPropChanges, endProps } = {}) {
  const script = firstAction + '\nThen the current scene quietly settles.';
  const project = { id: 'projection-fixture', targetSeconds: 20, language: 'English', idea: '', script: '', style: 'Cinematic realism.',
    references: [], videoSettings: { generateAudio: true }, ...clone(human), story: {
      id: 'story', status: 'confirmed', title: 'The complete short story', synopsis: script, bible: 'Retain each subject identity.',
      script, endingPrompt: 'The scene quietly settles.', characters: clone(actors), locations: [clone(location)],
      beats: [{ id: 'whole', title: 'Complete story', description: script, cause: 'The scene is established.', result: 'The scene settles.',
        weight: 1, characterIds: actors.map(actor => actor.id), locationId: location.id, groupId: 'placeholder', referenceIds: [] }],
      continuity: { version: 1, objective: 'Follow the story.', groups: [{ id: 'placeholder', locationId: location.id,
        layout: location.description, axis: 'left to right', cameraSide: 'near', props: [] }] }, worldPrepared: false, pipeline: 'narrative-first-v1',
    } };
  const allocation = directorNarrativePlanAllocation(project);
  const events = allocation.shots.map((slot, index) => ({ id: slot.beatId, title: 'Event ' + index,
    description: index ? 'The current scene quietly settles.' : firstAction,
    cause: 'Retain the actual incoming physical state.', result: 'The scene quietly settles.',
    characterIds: actors.map(actor => actor.id), locationId: location.id, dialogue: [] }));
  project.story = normalizeDirectorNarrativeStoryboard({ events }, project, allocation);
  const source = directorBuildProductionSource(project, allocation, project.story.storyboard.generatedEvents);
  project.story.productionScript = source.productionScript; Object.assign(project.story.storyboard, source);
  const task = directorNarrativeWorldTasks(project.story)[0], cue = directorNarrativeWorldSourceCues(project.story)[0];
  const initialActors = Object.fromEntries(actors.map(actor => {
    const state = startActors.find(state => state.id === actor.id);
    return [actor.id, { presence: state?.presence || 'not-yet-entered', position: state?.position || '', facing: state?.facing || '',
      travel: state?.travel || '', pose: state?.pose || '', presenceTiming: state ? 'opening' : 'later',
      source: { cueId: cue.id, startOffset: cue.startOffset, endOffset: cue.endOffset, text: cue.text } }];
  }));
  project.story = applyDirectorNarrativeWorlds(project.story, [{ id: task.id, locationId: location.id,
    layout: location.description, axis: 'left to right', cameraSide: 'near', props: clone(props), initialActors,
    openingStill: { version: 1, text: 'The established ready-to-act physical place.' } }]);
  const scope = directorNarrativeScheduleScope(project, allocation, 0, [], { contextTokens: 16384 });
  const raw = directorTimelineScheduleFixture(scope, { openingActors: startActors, endActors,
    openingProps: props.map(prop => ({ id: prop.id, ...clone(prop.initialState) })), windowPropChanges, endProps });
  const schedule = normalizeDirectorNarrativeSchedule(raw, project, allocation, 0);
  const options = { contextTokens: 16384, schedule, deferFirstPicture: true };
  const directionScope = directorNarrativeDirectionScope(project, allocation, 0, [], options);
  const direction = directorTimelineFixture(directionScope);
  direction.windows.forEach(window => { if (Array.isArray(window.camera.framedPropIds)) window.camera.framedPropIds = clone(framedPropIds); });
  return { project, allocation, schedule, direction, options: { ...options, direction } };
}

test('physical first-picture projection keeps cabin START and hidden lantern out of its future attic discovery', () => {
  const f = fixture(), before = clone(f), value = directorNarrativeFirstPictureProjection(f.project, f.allocation, 0, [], f.options);
  assert.match(value.firstPicture, /Seated beside the cabin hearth/);
  assert.match(value.firstPicture, /Toward the fire/);
  assert.match(value.firstPicture, /An older man in a wool coat/);
  assert.doesNotMatch(value.firstPicture, /attic|glowing|lantern|discovers/);
  assert.equal(value.firstPicture.length <= DIRECTOR_FIRST_PICTURE_MAX_LENGTH, true);
  const shot = normalizeDirectorNarrativeFirstPicture(value, f.project, f.allocation, 0, [], f.options);
  assert.equal(shot.timeline.firstPicture.text, value.firstPicture);
  assert.equal(shot.timeline.firstPicture.semanticApproval, undefined);
  assert.equal(shot.semanticReview, undefined);
  assert.deepEqual(shot.continuity.start.actors.map(actor => actor.position), ['Seated beside the cabin hearth.']);
  assert.deepEqual(f, before, 'rendering and normalizing never changes the source, START, END or camera');
  assert.equal(request(directorNarrativeFirstPictureScope(f.project, f.allocation, 0, [], f.options)).CURRENT.currentSource.sourceText,
    f.project.story.storyboard.sourceRanges[0].sourceText, 'the unchanged allocated future source remains stored in its existing authority route');
});

test('zero-actor landscape and nonhuman subjects use the same physical camera projection', () => {
  const landscape = fixture({ actors: [], startActors: [], endActors: [], props: [],
    location: { id: 'coast', name: 'Rocky coast', description: 'Pale morning light on coastal cliffs.' },
    firstAction: 'Sea mist settles over the cliffs before waves sweep across the foreground.' });
  const picture = directorNarrativeFirstPictureProjection(landscape.project, landscape.allocation, 0, [], landscape.options);
  assert.match(picture.firstPicture, /Pale morning light on coastal cliffs/);
  assert.doesNotMatch(picture.firstPicture, /waves sweep|body facing/);
  const fox = fixture({ actors: [{ id: 'fox', name: 'Fox', appearance: 'A small red fox with a white chest.' }], props: [],
    startActors: [actorState('fox', { position: 'Under the oak tree.', facing: 'Toward the path.', pose: 'Standing on four paws.' })],
    firstAction: 'The fox waits beneath an oak, then runs toward the path.' });
  const animalPicture = directorNarrativeFirstPictureProjection(fox.project, fox.allocation, 0, [], fox.options);
  assert.match(animalPicture.firstPicture, /Standing on four paws/);
  assert.match(animalPicture.firstPicture, /A small red fox with a white chest/);
  assert.doesNotMatch(animalPicture.firstPicture, /runs toward/);
});

test('first still includes only the chosen crop at physical START while later entry and visible prop custody remain exact', () => {
  const actors = [{ id: 'eli', name: 'Eli', appearance: 'An older man in a wool coat.' },
    { id: 'clara', name: 'Clara', appearance: 'A woman in a blue cape.' }];
  const f = fixture({ actors, startActors: [actorState('eli')], endActors: [actorState('eli'), actorState('clara')],
    props: [{ id: 'cup', description: 'One ceramic cup.', initialState: propState('cup', { location: 'In Eli left hand.', ownerId: 'eli', visibility: 'visible' }) },
      { id: 'lantern', description: 'One concealed lantern.', initialState: propState('lantern') }],
    firstAction: 'Eli waits by the fire. Clara enters later with a blue cape.', framedPropIds: ['cup'] });
  const current = request(directorNarrativeFirstPictureScope(f.project, f.allocation, 0, [], f.options)).CURRENT;
  assert.deepEqual(current.visibleStartActors.map(actor => actor.id), ['eli']);
  const value = directorNarrativeFirstPictureProjection(f.project, f.allocation, 0, [], f.options);
  assert.ok(value.firstPicture.includes('One ceramic cup.')); assert.ok(value.firstPicture.includes('In Eli left hand.'));
  assert.match(value.firstPicture, /physically held\/carried\/worn by Eli/);
  assert.doesNotMatch(value.firstPicture, /Clara|blue cape|concealed lantern/);
  assert.equal(f.schedule.windows.at(-1).actors.clara.presence, 'in-scene', 'later actor remains in the full immutable shot schedule');
});

test('authored screenplay and picture directions retain the old complete authority route', () => {
  const human = { script: 'Exact authored source: show the handwritten sign Ω without translation.',
    comments: [{ id: 'literal-direction', status: 'pending', text: 'Exact visible lettering: OPEN Ω.' }] };
  const f = fixture({ human }), before = clone(f.project);
  assert.equal(directorNarrativeFirstPictureProjection(f.project, f.allocation, 0, [], f.options), null);
  const authority = request(directorNarrativeFirstPictureScope(f.project, f.allocation, 0, [], f.options)).CURRENT.humanAuthority;
  assert.equal(authority.script, human.script); assert.deepEqual(authority.comments, human.comments);
  assert.deepEqual(f.project, before);
});

test('an explicit object close-up preserves selected START custody without requiring its holder or every visible object in the crop', () => {
  const f = fixture({ props: [
    { id: 'cup', description: 'A white ceramic cup.', initialState: propState('cup', { location: 'In Eli left hand.', ownerId: 'eli', visibility: 'visible' }) },
    { id: 'clock', description: 'A round clock.', initialState: propState('clock', { location: 'On the far wall.', visibility: 'visible' }) },
    { id: 'lantern', description: 'An old lantern.', initialState: propState('lantern') },
  ], framedPropIds: ['cup', 'lantern'], windowPropChanges: [{ lantern: { visibility: 'visible' } }, {}, {}, {}] });
  for (const window of f.direction.windows) { window.camera.framedActorIds = []; window.camera.focusEntityId = 'cabin'; }
  const before = clone(f), current = request(directorNarrativeFirstPictureScope(f.project, f.allocation, 0, [], f.options)).CURRENT;
  assert.deepEqual(current.visibleStartActors, []);
  assert.deepEqual(current.acceptedCamera.framedPropIds, ['cup', 'lantern']);
  assert.deepEqual(current.visibleStartProps.map(prop => prop.id), ['cup'], 'a later window reveal is not exact time zero');
  const value = directorNarrativeFirstPictureProjection(f.project, f.allocation, 0, [], f.options);
  assert.ok(value.firstPicture.includes('A white ceramic cup.')); assert.ok(value.firstPicture.includes('In Eli left hand.'));
  assert.match(value.firstPicture, /physically held\/carried\/worn by Eli/);
  assert.doesNotMatch(value.firstPicture, /round clock|old lantern|older man in a wool coat/);
  assert.equal(f.schedule.opening.props.find(prop => prop.id === 'clock').visibility, 'visible', 'full START is not filtered by crop');
  assert.deepEqual(f, before);
});

test('archived unspecified object crops remain unknown while narrative descriptions stay outside automatic physical first stills', () => {
  const f = fixture({ actors: [{ id: 'eli', name: 'Eli', appearance: 'An older man in a wool coat.',
    description: 'Later Eli goes into the attic and opens a glowing lantern.' }] });
  const value = directorNarrativeFirstPictureProjection(f.project, f.allocation, 0, [], f.options);
  assert.doesNotMatch(value.firstPicture, /attic|glowing|lantern|opens/);
  assert.equal(f.project.story.characters[0].description, 'Later Eli goes into the attic and opens a glowing lantern.');
  delete f.direction.windows[0].camera.framedPropIds;
  const before = clone(f);
  assert.equal(directorNarrativeFirstPictureProjection(f.project, f.allocation, 0, [], f.options), null);
  assert.deepEqual(f, before, 'legacy unknown crop is not manufactured as an empty or all-object selection');
});

test('every required visible fact is retained or capacity fails explicitly without clipping', () => {
  const appearance = Array.from({ length: 20 }, (_, index) => `Original visible identity detail ${index}.`).join(' ');
  const f = fixture({ actors: [{ id: 'eli', name: 'Eli', appearance }] }), before = clone(f);
  assert.throws(() => directorNarrativeFirstPictureProjection(f.project, f.allocation, 0, [], f.options), error => {
    assert.equal(error.code, 'director_first_picture_projection_too_large');
    assert.equal(error.maxCharacters, DIRECTOR_FIRST_PICTURE_MAX_LENGTH);
    assert.ok(error.characters > error.maxCharacters);
    assert.equal(error.contributions.actors[0].id, 'eli');
    assert.ok(error.contributions.actors[0].characters >= appearance.length);
    assert.match(error.message, /Nothing was truncated/); return true;
  });
  assert.deepEqual(f, before);
});
