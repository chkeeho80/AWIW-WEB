import test from 'node:test';
import assert from 'node:assert/strict';
import {
  directorNarrativePlanAllocation, directorNarrativeScreenplayRanges,
  normalizeDirectorNarrativeStoryboard, directorNarrativeWorldTasks,
  directorNarrativeWorldSourceCues, normalizeDirectorNarrativeWorld, applyDirectorNarrativeWorlds,
  directorNarrativeScheduleScope, normalizeDirectorNarrativeSchedule,
  directorNarrativeDirectionScope, normalizeDirectorNarrativeCameraDirection,
  directorNarrativeFirstPictureScope, normalizeDirectorNarrativeFirstPicture,
} from '../backend/director-narrative-plan.mjs';
import { DIRECTOR_FIRST_PICTURE_MAX_LENGTH } from '../backend/director-shot-timeline.mjs';
import { directorBuildProductionSource, directorProductionSourceCurrent, directorProductionSourceText } from '../backend/director-production-source.mjs';
import { directorTimelineAuthorityDigest } from '../backend/director-plan.mjs';
import {
  directorTimelineCurrent, directorStructuredPromptCurrent, directorStructuredShotPrompt,
} from '../backend/director-shot-contract.mjs';
import {
  readDirectorTimelineRequest, directorTimelineScheduleFixture, directorTimelineFixture,
  directorFirstPictureFixture,
} from './helpers/director-timeline-fixture.mjs';

const clone = value => structuredClone(value);
const fields = ['presence', 'position', 'facing', 'travel', 'pose'];
const actorState = (position = 'Beside the stone bench.') => ({ presence: 'in-scene', position,
  facing: 'Toward the courtyard gate.', travel: 'stationary', pose: 'Standing with both hands empty.' });
const absentState = { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' };
const actor = (id, name, appearance) => ({ id, name, appearance, imagePrompt: appearance, referenceIds: [] });
const subject = actor('subject', 'Subject', 'A person in an indigo coat and a cream scarf.');
const observer = actor('observer', 'Observer', 'A person in a green jacket and round spectacles.');

function preparedFixture({
  passages = ['Subject waits beside the stone bench. Observer waits beside the courtyard gate.'],
  characters = [subject, observer], initial = {}, cast = characters.map(item => item.id),
  human = {}, props = [],
} = {}) {
  const script = passages.join('\n\n');
  const story = { id: 'picture-story', status: 'confirmed', title: 'Courtyard',
    synopsis: 'A quiet courtyard scene.', bible: 'BIBLE_EXCLUDED_SENTINEL future characterization.',
    script, endingPrompt: 'The current courtyard passage is complete.', characters: clone(characters),
    locations: [{ id: 'courtyard', name: 'Courtyard',
      description: 'A stone bench on the left and an open gate on the right beneath soft dawn light.',
      imagePrompt: 'A quiet stone courtyard.', referenceIds: [] }],
    beats: [{ id: 'narrative_whole', title: 'Courtyard', description: 'The courtyard passage unfolds.',
      cause: 'The complete screenplay remains in story.script.', result: 'The passage is complete.',
      weight: 1, characterIds: cast, locationId: 'courtyard', groupId: 'unprepared', referenceIds: [] }],
    continuity: { version: 1, objective: 'Complete the courtyard passage.', groups: [{ id: 'unprepared',
      locationId: 'courtyard', layout: 'Unprepared courtyard.', axis: 'Unprepared axis.',
      cameraSide: 'Unprepared side.', props: [] }] }, worldPrepared: false, pipeline: 'narrative-first-v1' };
  const project = { id: 'picture-film', targetSeconds: passages.length * 10, language: 'English',
    idea: '', script: '', style: '', recipeId: 'minimax-h3-ref2va',
    videoSettings: { generateAudio: true }, references: [], referenceAnalysis: [], ...clone(human), story };
  const allocation = directorNarrativePlanAllocation(project);
  const ranges = directorNarrativeScreenplayRanges(script, allocation);
  const storyboard = { events: allocation.shots.map((slot, index) => ({ id: slot.beatId,
    title: 'Passage ' + (index + 1), description: ranges[index].sourceText.trim(),
    cause: 'The preceding physical situation holds.', result: 'This passage is complete.',
    characterIds: cast, locationId: 'courtyard', dialogue: [] })) };
  project.story = normalizeDirectorNarrativeStoryboard(storyboard, project, allocation);
  // Expanded production owns its own exact range receipt. The original
  // screenplay and human literal fields remain separate, unchanged authority.
  const production = directorBuildProductionSource(project, allocation, project.story.storyboard.generatedEvents);
  project.story.productionScript = production.productionScript;
  Object.assign(project.story.storyboard, production);
  assert.equal(directorProductionSourceCurrent(project.story), true);
  const task = directorNarrativeWorldTasks(project.story)[0];
  const cues = directorNarrativeWorldSourceCues(project.story);
  const initialActors = Object.fromEntries(characters.map(item => {
    const specification = initial[item.id] || {};
    const cue = cues.find(row => row.text.includes(specification.cueText || item.name));
    assert.ok(cue, 'Every fixture actor needs exact physical source evidence.');
    return [item.id, { ...clone(specification.state || actorState()), sourceCueId: cue.id }];
  }));
  const world = normalizeDirectorNarrativeWorld({ layoutSourceId: task.locationId,
    axis: { fromLandmarkId: 'set_left', toLandmarkId: 'set_right', filmingSide: 'near' },
    openingStill: 'WORLD_STILL_EXCLUDED_SENTINEL describes the complete prepared physical set.',
    initialActors, props: clone(props) }, project.story, task);
  project.story = applyDirectorNarrativeWorlds(project.story, [world]);
  return { project, allocation };
}

function acceptedCamera(f, { scheduleRaw, picturedIds, picturedPropIds = [] } = {}) {
  // This fixture prepares the native app's 16K creative schedule; the first
  // picture's separate 8K admission is still tested in full below.
  const scheduleScope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { contextTokens: 16384 });
  const rawSchedule = directorTimelineScheduleFixture(scheduleScope);
  scheduleRaw?.(rawSchedule, readDirectorTimelineRequest(scheduleScope).CURRENT);
  const schedule = normalizeDirectorNarrativeSchedule(rawSchedule, f.project, f.allocation, 0);
  const cameraScope = directorNarrativeDirectionScope(f.project, f.allocation, 0, [], { contextTokens: 16384, schedule, deferFirstPicture: true });
  assert.deepEqual(Object.keys(cameraScope.schema.properties), ['windows']);
  const rawDirection = directorTimelineFixture(cameraScope);
  if (picturedIds) for (const window of rawDirection.windows) {
    window.camera.framedActorIds = clone(picturedIds);
    window.camera.focusEntityId = picturedIds[0] || 'courtyard';
  }
  for (const window of rawDirection.windows) window.camera.framedPropIds = clone(picturedPropIds);
  const direction = normalizeDirectorNarrativeCameraDirection(rawDirection, f.project, f.allocation, 0, [], { schedule });
  assert.deepEqual(direction, rawDirection);
  assert.notStrictEqual(direction, rawDirection);
  assert.equal(direction.timeline, undefined);
  assert.equal(direction.timelineProvenance, undefined);
  return { schedule, direction };
}

const pictureScope = (f, options) => directorNarrativeFirstPictureScope(f.project, f.allocation, 0, [], options);
const currentOf = scope => readDirectorTimelineRequest(scope).CURRENT;

test('an empty accepted camera excludes a physically present future actor and automatic whole-world prose', () => {
  const future = actor('future', 'Future', 'FUTURE_APPEARANCE_EXCLUDED_SENTINEL an amber coat.');
  const f = preparedFixture({ passages: [
    'Soft dawn light fills the quiet courtyard while pale mist hangs over the stone bench and open gate.',
    'Future stands motionless beside the stone bench with empty hands beneath the softly glowing courtyard wall.',
  ], characters: [future], cast: [], initial: { future: { state: actorState() } } });
  const options = acceptedCamera(f, { picturedIds: [] });
  assert.equal(options.schedule.opening.actors.future.presence, 'in-scene');
  assert.deepEqual(options.direction.windows[0].camera.framedActorIds, []);
  const scope = pictureScope(f, options), current = currentOf(scope);
  assert.deepEqual(current.acceptedCamera.framedActorIds, []);
  assert.deepEqual(current.visibleStartActors, []);
  assert.equal(current.instantSeconds, 0);
  assert.deepEqual(current.currentSource, f.project.story.storyboard.sourceRanges[0]);
  const request = scope.messages.filter(item => item.role === 'user').map(item => item.content).join('');
  for (const excluded of ['FUTURE_APPEARANCE_EXCLUDED_SENTINEL', 'BIBLE_EXCLUDED_SENTINEL', 'WORLD_STILL_EXCLUDED_SENTINEL'])
    assert.equal(request.includes(excluded), false, excluded + ' must not become first-picture material.');
  assert.equal(Object.hasOwn(current, 'preparedSet'), false);
  assert.equal(Object.hasOwn(current, 'confirmedNarrative'), false);
  assert.equal(Object.hasOwn(current, 'windows'), false);
});

test('the first-picture projection retains only the accepted visible actor and its exact appearance and physical START', () => {
  const f = preparedFixture({ props: [
    { id: 'bench_marker', description: 'A small brass marker.', initialState: { exists: true, location: 'On the bench.', ownerId: '', visibility: 'visible' } },
    { id: 'observer_badge', description: 'A green enamel badge.', initialState: { exists: true, location: 'On the observer jacket.', ownerId: 'observer', visibility: 'visible' } },
    { id: 'hidden_key', description: 'A silver key.', initialState: { exists: true, location: 'Inside the bench.', ownerId: '', visibility: 'hidden' } },
  ] });
  const options = acceptedCamera(f, { picturedIds: ['subject'], picturedPropIds: ['bench_marker'] });
  const current = currentOf(pictureScope(f, options));
  assert.deepEqual(current.acceptedCamera, { shotSize: 'medium', angle: 'eye-level', framedActorIds: ['subject'], framedPropIds: ['bench_marker'] });
  assert.deepEqual(current.visibleStartActors, [{ id: subject.id, name: subject.name, appearance: subject.appearance,
    physicalStart: clone(options.schedule.opening.actors.subject) }]);
  assert.deepEqual(current.visibleStartProps, [{ id: 'bench_marker', description: 'A small brass marker.',
    physicalStart: clone(options.schedule.opening.props.find(prop => prop.id === 'bench_marker')) }]);
  assert.deepEqual(Object.keys(current.visibleStartActors[0].physicalStart).sort(), fields.toSorted());
});

test('an entrant framed during a middle window is absent from the time-zero picture', () => {
  const entrant = actor('entrant', 'Entrant', 'A person in a rust-colored raincoat.');
  const f = preparedFixture({ passages: ['Subject waits beside the stone bench. Entrant enters through the courtyard gate.'],
    characters: [subject, entrant], initial: { entrant: { state: absentState } } });
  const entered = actorState('Just inside the courtyard gate.');
  const options = acceptedCamera(f, { scheduleRaw(raw, current) {
    // Expanded creative timing authors actual onset; it has no old
    // first-mention activation map. The fixture selects its exact entry cue
    // and writes the absent START + same-window performed result explicitly.
    const activation = current.sourceCues.filter(cue => cue.text.includes('Entrant enters through the courtyard gate.')).map(cue => cue.index);
    assert.ok(activation.length);
    for (const cue of activation) raw.sourceWindows[cue] = 2;
    raw.openingPlacements.entrant = clone(absentState);
    for (const [index, window] of raw.windows.entries()) window.actors.entrant = {
      performance: index === 2 ? 'Enters through the courtyard gate and stops just inside it.' : '', ...clone(index < 2 ? absentState : entered),
    };
  } });
  assert.equal(options.schedule.opening.actors.entrant.presence, 'not-yet-entered');
  assert.deepEqual(options.direction.windows[0].camera.framedActorIds, ['subject']);
  assert.ok(options.direction.windows[2].camera.framedActorIds.includes('entrant'));
  assert.deepEqual(currentOf(pictureScope(f, options)).visibleStartActors.map(item => item.id), ['subject']);
});

test('complete Unicode screenplay ranges and full human authority retain exact whitespace and UTF-16 offsets', () => {
  const human = { idea: '  창작 지시 🌅\r\n여백 유지  ', script: '인간 원문: “표지판”\n\t대사 그대로 🎬  ',
    style: '  Soft café light — 푸른색  ', spokenLanguage: 'Korean',
    creativeOutline: { text: '원본 개요\n끝  ' }, comments: [{ id: 'global-comment', text: '  全文 그대로\n다음 줄  ' }],
    references: [{ id: 'human-ref', role: 'style', description: '사용자 원문 🎨\n  공백' }] };
  const source = '  Subject waits beneath the café sign reading “봄 🌅”.\r\n\tObserver waits beside the courtyard gate.  ';
  const f = preparedFixture({ passages: [source], human });
  const options = acceptedCamera(f, { picturedIds: ['subject'] }), before = clone({ f, options });
  const scope = pictureScope(f, options), current = currentOf(scope);
  const range = f.project.story.storyboard.sourceRanges[0], production = directorProductionSourceText(f.project.story);
  assert.deepEqual(current.currentSource, range);
  assert.equal(current.currentSource.startOffset, 0);
  assert.equal(current.currentSource.endOffset, production.length);
  assert.equal(production.slice(current.currentSource.startOffset, current.currentSource.endOffset), current.currentSource.sourceText);
  assert.equal(current.currentSource.sourceText, source.trim(), 'the authored fixture expanded event uses its own trimmed description, retaining every interior CRLF/tab/Unicode code unit');
  assert.equal(f.project.story.script, source, 'the entire original screenplay, including boundary whitespace, remains exact stored source authority');
  const originalRange = directorNarrativeScreenplayRanges(f.project.story.script, f.allocation)[0];
  assert.equal(originalRange.startOffset, 0); assert.equal(originalRange.endOffset, source.length);
  assert.equal(f.project.story.script.slice(originalRange.startOffset, originalRange.endOffset), source);
  assert.equal(current.humanAuthority.script, human.script, 'the literal human screenplay preserves every boundary and interior code unit in this request');
  assert.equal(current.visualStyle, human.style);
  assert.deepEqual(current.humanAuthority, { ...human, language: 'English' });
  assert.deepEqual({ f, options }, before);
});

test('only a valid first-picture renderer result admits a current timeline, source receipt and compiled prompt without mutating inputs', () => {
  const f = preparedFixture(), options = acceptedCamera(f, { picturedIds: ['subject'] });
  const scope = pictureScope(f, options), value = directorFirstPictureFixture(scope);
  const before = clone({ f, options, value });
  const shot = normalizeDirectorNarrativeFirstPicture(value, f.project, f.allocation, 0, [], options);
  assert.deepEqual(shot.timeline.firstPicture, { version: 1, text: value.firstPicture });
  assert.match(shot.timeline.timelineDigest, /^[a-f0-9]{64}$/);
  assert.match(shot.timeline.sourceDigest, /^[a-f0-9]{64}$/);
  assert.equal(directorTimelineCurrent(shot, { authorityDigest: directorTimelineAuthorityDigest(f.project, shot) }), true);
  assert.equal(directorStructuredPromptCurrent(shot), true);
  assert.deepEqual(shot.camera.frameCast.startIds, ['subject']);
  assert.equal(shot.prompt, directorStructuredShotPrompt(shot, f.project.story,
    { style: f.project.style, noSpeech: false, audioEnabled: true, finalOutcome: f.project.story.endingPrompt }));
  assert.ok(shot.prompt.length);
  const changed = clone(shot); changed.timeline.firstPicture.text += ' Altered.';
  assert.equal(directorTimelineCurrent(changed), false);
  assert.deepEqual({ f, options, value }, before);
});

test('missing, empty, malformed and overlong first-picture output cannot admit a timeline', () => {
  const f = preparedFixture(), options = acceptedCamera(f), before = clone({ f, options });
  for (const value of [{}, { firstPicture: '' }, { firstPicture: '   ' }, { firstPicture: 12 },
    { firstPicture: 'A scene.\nAnother instant.' }, { firstPicture: 'x'.repeat(DIRECTOR_FIRST_PICTURE_MAX_LENGTH + 1) },
    { firstPicture: 'A scene.', windows: [] }]) {
    assert.throws(() => normalizeDirectorNarrativeFirstPicture(value, f.project, f.allocation, 0, [], options));
    assert.deepEqual({ f, options }, before);
    assert.equal(options.direction.timelineProvenance, undefined);
  }
});

test('the normal complete source and human projection fits an 8K context without clipping or summarizing', () => {
  const source = 'Subject waits beside the stone bench beneath warm morning light. Observer waits near the open courtyard gate while mist rests against the wall.';
  const human = { idea: 'Keep the complete scene calm and clear.', script: 'Preserve all original lettering and physical relationships.',
    style: 'Natural cinematic daylight.', comments: [{ id: 'complete-comment', text: 'Keep the quiet pause before any movement.' }] };
  const f = preparedFixture({ passages: [source], human }), options = acceptedCamera(f);
  const scope = directorNarrativeFirstPictureScope(f.project, f.allocation, 0, [], { ...options, contextTokens: 8192 });
  assert.equal(scope.contextTokens, 8192);
  assert.equal(scope.maxTokens, 768);
  assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.equal(scope.messages.length, 2);
  assert.equal(JSON.parse(scope.messages[1].content).packing, undefined);
  const current = currentOf(scope);
  assert.equal(current.currentSource.sourceText, source);
  assert.deepEqual(current.humanAuthority, { ...human, language: 'English', references: [], spokenLanguage: 'English' });
  assert.deepEqual(current.visibleStartActors.map(item => item.id), ['subject', 'observer']);
});
