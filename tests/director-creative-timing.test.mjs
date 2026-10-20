import test from 'node:test';
import assert from 'node:assert/strict';
import { directorNarrativePlanAllocation, normalizeDirectorNarrativeStoryboard, directorNarrativeWorldTasks,
  directorNarrativeWorldSourceCues, normalizeDirectorNarrativeWorld, applyDirectorNarrativeWorlds,
  directorNarrativeScheduleScope, normalizeDirectorNarrativeSchedule, directorNarrativeSourceRolesScopes,
} from '../backend/director-narrative-plan.mjs';
import { directorProductionSourceCurrent } from '../backend/director-production-source.mjs';
import { directorTimelineScheduleFixture, readDirectorTimelineRequest } from './helpers/director-timeline-fixture.mjs';

const copy = value => structuredClone(value);
const absent = () => ({ presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' });
const present = () => ({ presence: 'in-scene', position: 'Beside the gate.', facing: 'Toward the path.',
  travel: 'Stopped.', pose: 'Waiting calmly.' });
function fixture({ animal = false, suppliedScript = false, dialogue = true, emptyCast = false, props = [] } = {}) {
  const characters = emptyCast ? [] : [{ id: 'iris', name: 'Iris', appearance: animal ? 'A small fox.' : 'A woman wearing a coat.', referenceIds: [] },
    { id: 'rowan', name: 'Rowan', appearance: animal ? 'A second fox.' : 'A man wearing a scarf.', referenceIds: [] }];
  const action = emptyCast ? 'Light moves across the path. The mist gradually lifts.'
    : 'A bell rings beside the gate. Iris waits by the path. Rowan arrives later and joins Iris.';
  const story = { id: 'story', status: 'confirmed', pipeline: 'narrative-first-v1', title: 'An encounter',
    synopsis: 'The film develops a quiet encounter into a shared journey.', bible: 'One consistent setting and recurring identities.',
    script: emptyCast ? 'Mist clears to reveal the path.' : 'Two travelers meet and begin a shared journey.',
    endingPrompt: 'The journey reaches a peaceful ending.', characters,
    locations: [{ id: 'path', name: 'The path', description: 'A gate beside a path with open ground.', referenceIds: [] }],
    beats: [{ id: 'narrative_whole', title: 'The encounter', description: 'The whole story develops.', cause: 'The opening situation.',
      result: 'The ending is reached.', weight: 1, characterIds: characters.map(actor => actor.id), locationId: 'path', groupId: 'unprepared', referenceIds: [] }],
    continuity: { version: 1, objective: 'The complete journey', groups: [{ id: 'unprepared', locationId: 'path',
      layout: 'An unprepared setting.', axis: 'An unprepared axis.', cameraSide: 'Unprepared.', props: [] }] }, worldPrepared: false };
  const project = { id: 'film', targetSeconds: 60, language: 'English', spokenLanguage: 'English', idea: '', style: '',
    script: suppliedScript ? '0–2 seconds show the gate; then the travelers meet. Preserve this authored timing Ω.' : '',
    recipeId: 'minimax-h3-ref2va', references: [], story, videoSettings: { generateAudio: true, fps: 24 } };
  const allocation = directorNarrativePlanAllocation(project);
  const events = allocation.shots.map((slot, index) => ({ id: slot.beatId, title: 'Step ' + (index + 1),
    description: index ? emptyCast ? 'The light and mist continue changing across the path.' : 'Iris and Rowan continue their shared journey.' : action,
    cause: index ? 'The preceding step is complete.' : 'The encounter begins.', result: 'The current step reaches its result.',
    characterIds: characters.map(actor => actor.id), locationId: 'path',
    dialogue: index === 0 && dialogue && !emptyCast ? [{ characterId: 'rowan', text: 'Shall we continue?', delivery: 'quietly' }] : [] }));
  project.story = normalizeDirectorNarrativeStoryboard({ events }, project, allocation);
  const [task] = directorNarrativeWorldTasks(project.story), firstCue = directorNarrativeWorldSourceCues(project.story)[0];
  const world = normalizeDirectorNarrativeWorld({ layoutSourceId: 'path',
    axis: { fromLandmarkId: 'set_left', toLandmarkId: 'set_right', filmingSide: 'near' },
    openingStill: emptyCast ? 'The misty path waits in the first light.' : 'Iris waits beside the gate, ready for the encounter.',
    initialActors: Object.fromEntries(characters.map(actor => [actor.id, { ...absent(), sourceCueId: firstCue.id }])), props }, project.story, task);
  project.story = applyDirectorNarrativeWorlds(project.story, [world]);
  assert.equal(directorProductionSourceCurrent(project.story), true);
  return { project, allocation, world, firstCue };
}

for (const animal of [false, true]) test(`creative ${animal ? 'animal' : 'person'} timing authors a new-set opening and later arrival independently of world citation offsets`, () => {
  const f = fixture({ animal }), before = copy(f.project);
  const scope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { contextTokens: 16384 });
  const request = readDirectorTimelineRequest(scope), current = request.CURRENT;
  assert.equal(current.sourceActorActivation, undefined);
  assert.equal(current.initialActorPlacements, undefined);
  assert.equal(current.appOwnedSourceTiming, undefined);
  assert.equal(current.sourceSequence, undefined);
  assert.equal(current.authorOpeningProps, true);
  assert.equal(request.preparedOpeningProposal, undefined, 'A fallible prepared START is not a second physical authority in the creative scheduling request.');
  assert.equal(current.startingState, undefined);
  assert.equal(current.physicalStartAuthority, 'author-from-current-event-and-human-directions');
  assert.equal(f.world.initialActors.iris.position, '', 'The original absent world draft remains inspectable instead of being rewritten to match the fixture.');
  assert.equal(f.world.initialActors.rowan.source.text, f.firstCue.text);
  assert.deepEqual(request.preparedSet.props, []);
  assert.equal(request.preparedPropStateProposals, undefined, 'A prop-free set needs no fabricated physical proposal.');
  assert.equal(current.sourcePassage, f.project.story.storyboard.sourceRanges[0].sourceText);
  assert.equal(request.currentEvent.description, f.project.story.beats[0].description);
  const raw = directorTimelineScheduleFixture(scope);
  raw.openingPlacements = { iris: present(), rowan: absent() };
  raw.sourceWindows = Object.fromEntries(current.sourceCues.map(cue => [cue.index, Math.min(cue.index, 2)]));
  raw.dialogueWindows = { 0: 2 };
  raw.windows.forEach((window, index) => { window.actors = { iris: { performance: '', ...present() }, rowan: { performance: '', ...(index < 2 ? absent() : present()) } }; });
  const accepted = normalizeDirectorNarrativeSchedule(raw, f.project, f.allocation, 0, []);
  assert.equal(accepted.opening.actors.iris.presence, 'in-scene', 'A fallible absent world draft does not forbid the event-authored ready-to-act opening.');
  assert.equal(accepted.windows[0].actors.rowan.presence, 'not-yet-entered');
  assert.equal(accepted.windows[2].actors.rowan.presence, 'in-scene', 'A citation to the first sentence does not force arrival in seconds 0–2.');
  assert.equal(accepted.dialogueWindows[0], 2);
  assert.deepEqual(f.project, before);
});

test('silent creative production events use writer-owned timing, including an empty landscape cast', () => {
  for (const emptyCast of [false, true]) {
    const f = fixture({ dialogue: false, emptyCast }), scope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { contextTokens: 16384 });
    const current = readDirectorTimelineRequest(scope).CURRENT;
    assert.equal(current.appOwnedSourceTiming, undefined); assert.equal(current.compiledSourceTiming, undefined);
    assert.equal(current.sourceSequence, undefined); assert.equal(current.sourceActorActivation, undefined);
    assert.equal(current.initialActorPlacements, undefined);
    assert.deepEqual(directorNarrativeSourceRolesScopes(f.project, f.allocation, 0, [], { contextTokens: 16384 }), []);
    assert.ok(Object.values(scope.schema.properties.sourceWindows.properties).every(field => field.enum.length === 4));
    if (emptyCast) assert.deepEqual(current.actorIds, []);
  }
});

test('a wholly absent speaker remains invalid after removing citation-derived onset', () => {
  const f = fixture(), scope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { contextTokens: 16384 });
  const raw = directorTimelineScheduleFixture(scope);
  raw.openingPlacements = { iris: present(), rowan: absent() }; raw.dialogueWindows = { 0: 0 };
  raw.windows.forEach(window => { window.actors = { iris: { performance: '', ...present() }, rowan: { performance: '', ...absent() } }; });
  assert.throws(() => normalizeDirectorNarrativeSchedule(raw, f.project, f.allocation, 0, []), /actual speaker.*physical scene|actual speaker/i);
});

test('an explicitly supplied human screenplay retains the literal path and exact human timing authority', () => {
  const f = fixture({ suppliedScript: true }), scope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { contextTokens: 16384 });
  const request = readDirectorTimelineRequest(scope);
  assert.equal(request.authority.script, f.project.script);
  assert.equal(request.productionTimingAuthority, undefined);
  assert.equal(request.preparedOpeningProposal, undefined);
  assert.ok(request.CURRENT.initialActorPlacements);
  assert.ok(request.CURRENT.sourceActorActivation);
  assert.equal(request.CURRENT.authorOpeningProps, undefined);
  assert.equal(request.CURRENT.sourceSequence, undefined, 'Appended production speech is not the supplied human screenplay chronology.');
});

test('creative new-set direction authors exact tracked-object START independently of a fallible world custody proposal', () => {
  const proposedState = { exists: true, location: 'At the gate.', ownerId: 'iris', visibility: 'visible' };
  const f = fixture({ dialogue: false, props: [{ id: 'bell', description: 'A small metal bell.', initialState: proposedState }] });
  const scope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { contextTokens: 16384 });
  const request = readDirectorTimelineRequest(scope), before = copy(f.project);
  assert.equal(request.CURRENT.authorOpeningProps, true);
  assert.equal(request.preparedOpeningProposal, undefined);
  assert.equal(request.CURRENT.startingState, undefined);
  assert.deepEqual(request.preparedSet.props, [{ id: 'bell', description: 'A small metal bell.' }]);
  assert.deepEqual(request.CURRENT.propDefinitions, request.preparedSet.props, 'The scheduler receives prop identity without a fallible film-start custody draft.');
  assert.deepEqual(f.world.props[0].initialState, proposedState, 'The original prepared custody draft remains stored and inspectable.');
  assert.deepEqual(request.preparedPropStateProposals, { scope: 'automatic-world-film-start-proposals',
    semanticApproval: false, pixelApproval: false, props: [{ id: 'bell', initialState: proposedState }] },
  'The exact prepared object state is retained once as a fallible film-start proposal, not an authoritative START.');
  assert.equal(request.previousPropEndContract, undefined, 'No earlier physical END is invented for the first event.');
  const actualStart = { exists: true, location: 'Resting on the gate ledge.', ownerId: '', visibility: 'visible' };
  const raw = directorTimelineScheduleFixture(scope, { openingProps: [{ id: 'bell', ...actualStart }] });
  raw.openingPlacements = { iris: present(), rowan: absent() };
  raw.windows.forEach(window => { window.actors = { iris: { performance: '', ...present() }, rowan: { performance: '', ...absent() } }; });
  const schedule = normalizeDirectorNarrativeSchedule(raw, f.project, f.allocation, 0, []);
  assert.deepEqual(schedule.opening.props, [{ id: 'bell', ...actualStart }]);
  assert.notDeepEqual(schedule.opening.props, request.preparedPropStateProposals.props.map(prop => ({ id: prop.id, ...prop.initialState })),
    'The timed author can realize the current event differently from an unadmitted prepared object proposal.');
  assert.deepEqual(schedule.windows[0].propChanges, {}, 'The authored time-zero state needs no fictitious first-window pickup or release.');
  assert.equal(directorProductionSourceCurrent(f.project.story), true);
  assert.deepEqual(f.project, before, 'The rejected custody proposal and original production/source receipts remain intact.');
});
