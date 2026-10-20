import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { directorShotTimelineRanges, directorShotTimelineSchema, directorShotTimelineMessages, directorShotTimelineScope,
  normalizeDirectorShotTimeline, directorShotTimelineCurrent, directorShotTimelinePrompt, directorSourceCueCopyIndices, DIRECTOR_TIMELINE_CAMERA_CHOICES } from '../backend/director-shot-timeline.mjs';
import { directorObservedOpeningProjection } from '../backend/director-shot-timeline.mjs';
import { directorShotScheduleSchema, directorShotScheduleMessages, directorShotScheduleScope, normalizeDirectorShotSchedule,
  directorShotScheduleOutputBudget, directorShotTimelineOutputBudget, directorCompiledSourceTiming } from '../backend/director-shot-timeline.mjs';
import { directorCameraChoices } from '../backend/director-shot-contract.mjs';
import { directorNarrativeSourceCues } from '../backend/director-narrative-source.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { normalizeDirectorSourceRoles } from '../backend/director-source-roles.mjs';
import { directorSourceRoleCueReply } from './helpers/director-source-roles-fixture.mjs';
import { directorTimelineScheduleFixture, directorTimelineFixture } from './helpers/director-timeline-fixture.mjs';

const row = (position = 'By the table') => ({ position, facing: 'Toward the door', travel: 'none', pose: 'Standing with hands at sides' });
const state = (presence = 'in-scene', position) => ({ presence, ...row(position) });
const performed = (snapshot, performance = '') => ({ performance, ...structuredClone(snapshot) });
function input() {
  return { duration: 10, characterIds: ['a', 'b'], locationId: 'room', inheritedStart: true, newSet: false,
    startingState: { actors: [{ id: 'a', ...row() }], props: [{ id: 'letter', exists: true, location: 'On the table', ownerId: '', visibility: 'visible' }] },
    knownOwnerIds: ['a', 'b', 'outside'], propDefinitions: [{ id: 'letter', description: 'A cream letter already lying on the table.' }],
    sourceAction: 'A waits by the table. B enters, stops beside A and says the allocated line. A picks up the letter, then both look toward the open door.',
    sourcePassage: 'B: "한글 원문을 그대로 보존해요."\nA picks up the cream letter.',
    dialogue: [{ characterId: 'b', text: '한글 원문을 그대로 보존해요. "네."\n다음 줄도 보존.', delivery: 'Quietly, after stopping.' }] };
}
const camera = framedActorIds => ({ shotSize: 'medium', angle: 'eye-level', movement: 'static', focusEntityId: '', framedActorIds,
  endPicture: 'scene', viewInstruction: 'Hold both at natural scene scale.' });

const cuesFor = actionText => directorNarrativeSourceCues({ version: 1, source: 'current-screenplay-passage', actionOwned: true, actionText });
test('joint performance rows preserve the physical END role and distinguish body orientation from attention', () => {
  const i = physicalInput(), schema = directorShotScheduleSchema(i), actor = schema.properties.windows.items.properties.actors.properties.a;
  assert.match(actor.description, /window END after its assigned action/);
  assert.match(actor.description, /Facing is fixed-world body orientation/);
  assert.match(actor.description, /eye\/head attention belongs to performance\/camera/);
  assert.equal(actor.properties.facing.maxLength, 48);
  assert.equal(actor.properties.performance.maxLength, 140);
  assert.ok(actor.required.includes('facing')); assert.ok(actor.required.includes('performance'));
  const noActors = { ...i, characterIds: [], knownOwnerIds: [], startingState: { ...i.startingState, actors: [] } };
  assert.deepEqual(directorShotScheduleSchema(noActors).properties.windows.items.properties.actors.properties, {},
    'clarifying END roles adds no participant, body requirement or gate to an empty roster');
});

test('physical native authoring places exact speech after its joint window contract without choosing or repairing timing for the model', () => {
  const i = physicalInput(); i.creativeSourceTiming = true;
  i.dialogue = [{ characterId: 'a', text: 'Keep the signal steady. Ω', delivery: 'Quietly, after arriving.' }];
  i.sourcePassage += '\nA: Keep the signal steady. Ω';
  const context = { originalStory: 'A reaches the signal and addresses the waiting partner. Ω', ending: 'Both remain beside the signal.' };
  const before = structuredClone({ i, context }), scope = directorShotScheduleScope(i, { context, contextTokens: 8192 });
  const ordered = Object.keys(scope.schema.properties);
  assert.ok(ordered.indexOf('windows') < ordered.indexOf('dialogueWindows'));
  assert.deepEqual(scope.schema.properties.dialogueWindows.properties['0'].enum, [0, 1, 2, 3]);
  const instruction = scope.messages[0].content;
  assert.match(instruction, /Compose windows first, then dialogueWindows/);
  assert.match(instruction, /any actor speaking-performance uses that same window/);
  assert.match(instruction, /Each window START is preceding END/);
  assert.match(instruction, /first START is prepared opening or accepted previous-shot END/);
  const raw = physicalOutput(i); raw.sourceRoles = directorTimelineScheduleFixture(scope).sourceRoles; raw.dialogueWindows = { 0: 1 };
  raw.windows[1].actors.a.performance = 'A quietly delivers the allocated line after arriving beside the signal.';
  const acceptedShape = normalizeDirectorShotSchedule(raw, i, { context });
  assert.deepEqual(acceptedShape.windows[1].dialogue, i.dialogue.map((line, index) => ({ index, ...line })));
  assert.equal(acceptedShape.windows[1].performances.a, raw.windows[1].actors.a.performance);
  const wrongTiming = structuredClone(raw); wrongTiming.dialogueWindows[0] = 0;
  const unreviewed = normalizeDirectorShotSchedule(wrongTiming, i, { context });
  assert.deepEqual(unreviewed.windows[0].dialogue, i.dialogue.map((line, index) => ({ index, ...line })));
  assert.equal(unreviewed.windows[1].performances.a, raw.windows[1].actors.a.performance,
    'Parsing preserves the actual mismatch for independent review; the app never relocates exact speech or approves meaning.');
  assert.equal(unreviewed.semanticApproval, undefined);
  assert.deepEqual(JSON.parse(scope.messages[1].content).completeContext, context);
  assert.equal(JSON.parse(scope.messages.at(-1).content).CURRENT.sourcePassage, i.sourcePassage);
  assert.deepEqual({ i, context }, before); assert.ok(scope.inputTokens <= scope.inputBudget);

  const literal = { ...i, creativeSourceTiming: false, appOwnedSourceTiming: true,
    sourceSequence: [{ kind: 'cue', index: 0 }, { kind: 'cue', index: 1 }, { kind: 'dialogue', index: 0 }, { kind: 'cue', index: 2 }] };
  const compiled = directorCompiledSourceTiming(literal), fixed = directorShotScheduleSchema(literal);
  assert.deepEqual(fixed.properties.dialogueWindows.properties['0'].enum, [compiled.dialogueWindows[0]],
    'The new native field order cannot change literal compiled source timing.');
});

test('the same physical schedule contract allows human, animal and empty cast with quiet holds, persistent objects and voiceover', () => {
  for (const kind of ['human', 'animal', 'landscape']) {
    const i = physicalInput(); i.creativeSourceTiming = true;
    i.characterIds = kind === 'landscape' ? [] : [kind]; i.knownOwnerIds = [...i.characterIds];
    i.startingState.actors = i.characterIds.map(id => ({ id, ...row('Beside the fixed surface') }));
    i.sourceAction = i.sourcePassage = 'The fixed surface grows darker as the light fades; the view holds.';
    i.sourceCues = cuesFor(i.sourceAction); i.dialogue = kind === 'landscape'
      ? [{ characterId: '', text: 'The night settles. Ω', delivery: 'Voiceover.' }] : [];
    const scope = directorShotScheduleScope(i, { contextTokens: 8192 });
    const raw = { sourceWindows: Object.fromEntries(i.sourceCues.map(cue => [cue.index, 1])), connection: 'continue',
      windows: [0, 1, 2, 3].map(() => ({ actors: Object.fromEntries(i.characterIds.map(id => [id, performed({ presence: 'in-scene', ...row('Beside the fixed surface') }, '')])),
        propChanges: {} })), dialogueWindows: Object.fromEntries(i.dialogue.map((_, index) => [index, 1])) };
    raw.sourceRoles = directorTimelineScheduleFixture(scope).sourceRoles;
    const before = structuredClone({ i, raw }), schedule = normalizeDirectorShotSchedule(raw, i);
    assert.deepEqual(Object.keys(scope.schema.properties.windows.items.properties.actors.properties), i.characterIds);
    assert.ok(schedule.windows.every(window => Object.values(window.performances).every(value => value === '')));
    assert.deepEqual(schedule.windows[1].dialogue, i.dialogue.map((line, index) => ({ index, ...line })));
    assert.match(scope.messages[0].content, /voiceover needs no pictured speaker/);
    assert.match(scope.messages[0].content, /presence alone supplies no action/);
    assert.match(scope.schema.properties.windows.items.properties.propChanges.description, /not brightness or light emission/);
    const pictureScope = directorShotTimelineScope(i, { schedule, contextTokens: 8192 });
    const picture = directorTimelineFixture(pictureScope);
    picture.windows.forEach(window => { window.camera.viewInstruction = 'The fixed surface dims as its illumination fades.'; });
    const shot = normalizeDirectorShotTimeline(picture, i, { schedule });
    assert.ok(shot.timeline.segments.every(window => window.propChanges.mirror === undefined));
    assert.deepEqual(shot.continuity.end.props, i.startingState.props,
      'Illumination direction changes the picture without automatically hiding or carrying a physical object.');
    assert.equal(shot.semanticReview, undefined); assert.deepEqual({ i, raw }, before);
    assert.ok(scope.inputTokens <= scope.inputBudget); assert.ok(pictureScope.inputTokens <= pictureScope.inputBudget);
  }
});
function output(i = input()) {
  const same = i.inheritedStart === true && i.newSet !== true;
  const placement = id => id === 'a' ? state() : state('not-yet-entered', 'Outside the door');
  const stationary = { presence: i.startingPresence?.a || 'in-scene', ...Object.fromEntries(Object.entries(i.startingState.actors.find(actor => actor.id === 'a') || { ...row() }).filter(([key]) => key !== 'id')) };
  return { connection: same ? 'continue' : 'cut', ...(!same ? { openingPlacements: Object.fromEntries(i.characterIds.map(id => [id, placement(id)])) } : {}),
    dialogueWindows: Object.fromEntries(i.dialogue.map((_, index) => [String(index), 1])),
    windows: [0, 1, 2, 3].map(index => ({ actors: {
      a: { performance: index === 2 ? 'Picks up the letter.' : 'Waits beside the table.', placementChanges: structuredClone(stationary) },
      b: { performance: index === 0 ? 'Enters through the door and stops.' : index === 1 ? 'Speaks beside A.' : 'Looks toward the open door.',
        placementChanges: state('in-scene', 'Beside A') },
    }, propChanges: index === 2 ? { letter: { ownerId: 'a', location: 'In the right hand' } } : {},
    camera: camera(['a', 'b']), sound: { ambience: 'Soft room tone.', effects: index === 3 ? 'A clock chimes.' : '', music: '' } })) };
}
function directed(i = input(), raw = output(i), options) { return normalizeDirectorShotTimeline(raw, i, options); }

function physicalInput() {
  const sourceAction = 'A turns to face the wall mirror. A walks from the center to the mirror and stops. A places the right hand on the mirror.';
  return { duration: 10, characterIds: ['a'], locationId: 'room', inheritedStart: true, newSet: false, physicalSchedule: true,
    startingState: { actors: [{ id: 'a', position: 'Center of room', facing: 'Toward the filming side', travel: 'Stationary', pose: 'Hands in pockets' }],
      props: [{ id: 'mirror', exists: true, location: 'Right wall', ownerId: '', visibility: 'visible' }] },
    knownOwnerIds: ['a'], propDefinitions: [{ id: 'mirror', description: 'A fixed wall mirror on the right side of the room.' }],
    sourceAction, sourcePassage: sourceAction, sourceCues: cuesFor(sourceAction), dialogue: [], sourcePictureTreatment: { kind: 'scene' } };
}
function physicalOutput(i = physicalInput()) {
  const first = { presence: 'in-scene', ...Object.fromEntries(Object.entries(i.startingState.actors[0]).filter(([key]) => key !== 'id')) };
  const turn = { ...first, facing: 'Toward the right wall mirror' };
  const arrived = { ...turn, position: 'Beside the mirror on the right wall', travel: 'Stopped beside the mirror' };
  const touched = { ...arrived, pose: 'Right hand against the mirror, left hand in pocket' };
  return { sourceWindows: { 0: 0, 1: 1, 2: 2 }, dialogueWindows: {}, connection: 'continue',
    windows: [turn, arrived, touched, touched].map(actor => ({ actors: { a: performed(actor) }, propChanges: {} })) };
}
test('a bound actorless scene performance survives the complete schedule-to-picture round trip without changing physical facts', () => {
  const i = physicalInput(); i.creativeSourceTiming = true;
  i.characterIds = []; i.knownOwnerIds = []; i.startingState = { actors: [], props: [] }; i.propDefinitions = [];
  i.sourceAction = i.sourcePassage = 'Cloud shadows cross the field. Clear sunlight returns across the field.';
  i.sourceCues = cuesFor(i.sourceAction);
  const context = { humanAuthority: { script: 'Keep the complete current source. Ω', unknownDirection: { 'a/b': '  Do not rewrite this tail.  ' } } };
  const scope = directorShotScheduleScope(i, { context, contextTokens: 16384 });
  const raw = directorTimelineScheduleFixture(scope);
  raw.windows[0].sceneActivity = 'Cloud shadows sweep across the empty field toward the foreground. Ω';
  raw.windows[1].sceneActivity = '';
  raw.windows[2].sceneActivity = 'Clear sunlight spreads over the field while the physical setting remains unchanged.';
  const before = structuredClone({ i, context, raw });
  assert.throws(() => validateLocalAiOutput(raw, scope.schema), { code: 'invalid-ai-output' },
    'The normal native schedule schema does not ask for a new field.');
  const draftSchema = directorShotScheduleSchema(i, { sceneActivity: true });
  validateLocalAiOutput(raw, draftSchema);
  assert.equal(draftSchema.properties.windows.items.properties.sceneActivity.maxLength, 140);
  assert.equal(draftSchema.properties.windows.items.required.includes('sceneActivity'), false);
  const schedule = normalizeDirectorShotSchedule(raw, i, { context });
  const pictureScope = directorShotTimelineScope(i, { context, schedule, contextTokens: 16384 });
  const result = normalizeDirectorShotTimeline(directorTimelineFixture(pictureScope), i, { context, schedule });
  for (const index of [0, 1, 2]) {
    assert.equal(schedule.windows[index].sceneActivity, raw.windows[index].sceneActivity);
    assert.equal(result.timeline.segments[index].sceneActivity, raw.windows[index].sceneActivity);
  }
  assert.equal(Object.hasOwn(schedule.windows[3], 'sceneActivity'), false);
  assert.equal(Object.hasOwn(result.timeline.segments[3], 'sceneActivity'), false);
  assert.deepEqual(result.continuity.start, i.startingState);
  assert.deepEqual(result.continuity.end, i.startingState);
  const prompt = directorShotTimelinePrompt(result.timeline);
  for (const index of [0, 2]) {
    const range = result.timeline.segments[index];
    assert.ok(prompt.includes(`[${range.startSeconds}-${range.endSeconds}s]\n` + raw.windows[index].sceneActivity));
  }
  assert.equal(result.semanticApproval, undefined);
  assert.deepEqual({ i, context, raw }, before);
});
test('optional scene activity stays bounded and changes revoke the schedule and timeline receipts', () => {
  const i = physicalInput(), raw = physicalOutput(i), context = { currentHumanDirection: 'Preserve the exact inherited END.' };
  raw.windows[1].sceneActivity = 'Reflected daylight moves across the fixed wall while the actor completes the current event.';
  validateLocalAiOutput(raw, directorShotScheduleSchema(i, { sceneActivity: true }));
  const schedule = normalizeDirectorShotSchedule(raw, i, { context });
  const result = normalizeDirectorShotTimeline(supplementalOutput(i), i, { context, schedule });
  assert.equal(directorShotTimelineCurrent(result.timeline, i, { context }), true);
  const alteredSchedule = structuredClone(schedule); alteredSchedule.windows[1].sceneActivity += ' Changed.';
  assert.throws(() => directorShotTimelineScope(i, { context, schedule: alteredSchedule }), /complete current source/);
  const alteredTimeline = structuredClone(result.timeline); alteredTimeline.segments[1].sceneActivity += ' Changed.';
  assert.equal(directorShotTimelineCurrent(alteredTimeline, i, { context }), false);
  assert.throws(() => directorShotTimelinePrompt(alteredTimeline), /complete current timed-direction receipt/);
  for (const invalid of [null, 1, 'x'.repeat(141), 'Control\ncharacter', 'Quoted "text"', 'Escaped\\text']) {
    const malformed = structuredClone(raw); malformed.windows[1].sceneActivity = invalid;
    assert.throws(() => normalizeDirectorShotSchedule(malformed, i, { context }), { retryableOutput: true });
  }
  assert.equal(Object.hasOwn(result, 'passed'), false);
});
test('legacy schedules keep their native schema and do not acquire empty scene activity fields', () => {
  const i = physicalInput(), raw = physicalOutput(i), schema = directorShotScheduleSchema(i);
  assert.deepEqual(schema, directorShotScheduleSchema(i, { sceneActivity: false }));
  assert.equal(Object.hasOwn(schema.properties.windows.items.properties, 'sceneActivity'), false);
  const schedule = normalizeDirectorShotSchedule(raw, i);
  const result = normalizeDirectorShotTimeline(supplementalOutput(i), i, { schedule });
  assert.ok(schedule.windows.every(window => !Object.hasOwn(window, 'sceneActivity')));
  assert.ok(result.timeline.segments.every(window => !Object.hasOwn(window, 'sceneActivity')));
  assert.equal(directorShotTimelineCurrent(result.timeline, i), true);
});
test('creative cameras choose exact per-window object crops, retain them through normalization and compilation, and never frame hidden future objects early', () => {
  const i = physicalInput(); i.creativeSourceTiming = true;
  i.startingState.props.push({ id: 'lantern', exists: true, location: 'Inside the cabinet', ownerId: '', visibility: 'hidden' },
    { id: 'absent', exists: false, location: 'No physical location', ownerId: '', visibility: 'hidden' });
  i.propDefinitions.push({ id: 'lantern', description: 'A copper lantern.' }, { id: 'absent', description: 'An absent known item.' });
  const scheduleScope = directorShotScheduleScope(i, { contextTokens: 16384 });
  const schedule = normalizeDirectorShotSchedule(directorTimelineScheduleFixture(scheduleScope, {
    windowPropChanges: [{}, { lantern: { visibility: 'visible' } }, { mirror: { visibility: 'hidden' } }, {}],
  }), i);
  const scope = directorShotTimelineScope(i, { schedule, contextTokens: 16384 });
  const choices = JSON.parse(scope.messages.at(-1).content).CURRENT.cameraChoicesByWindow;
  assert.deepEqual(choices.map(choice => choice.eligiblePropIds), [['mirror'], ['mirror', 'lantern'], ['mirror', 'lantern'], ['lantern']]);
  const propSchema = scope.schema.properties.windows.items.properties.camera.properties.framedPropIds;
  assert.deepEqual(propSchema.items.enum, ['mirror', 'lantern']); assert.equal(propSchema.uniqueItems, true);
  assert.ok(scope.schema.properties.windows.items.properties.camera.required.includes('framedPropIds'));
  const raw = directorTimelineFixture(scope);
  raw.windows.forEach((window, index) => { window.camera.framedPropIds = index ? ['lantern'] : ['mirror']; });
  const before = structuredClone({ i, schedule, raw });
  const result = normalizeDirectorShotTimeline(raw, i, { schedule });
  assert.deepEqual(result.timeline.segments.map(segment => segment.camera.framedPropIds), [['mirror'], ['lantern'], ['lantern'], ['lantern']]);
  const compiled = directorShotTimelinePrompt(result.timeline);
  assert.match(compiled, /pictured objects mirror/); assert.match(compiled, /pictured objects lantern/);
  assert.deepEqual({ i, schedule, raw }, before); assert.equal(result.semanticReview, undefined);
  for (const props of [['lantern'], ['absent'], ['mirror', 'mirror']]) {
    const bad = structuredClone(raw); bad.windows[0].camera.framedPropIds = props;
    assert.throws(() => normalizeDirectorShotTimeline(bad, i, { schedule }), { code: 'director_shot_timeline_invalid_output' });
  }
  const lastHidden = structuredClone(raw); lastHidden.windows[3].camera.framedPropIds = ['mirror'];
  assert.throws(() => normalizeDirectorShotTimeline(lastHidden, i, { schedule }), { code: 'director_shot_timeline_invalid_output' });
  const missing = structuredClone(raw); delete missing.windows[0].camera.framedPropIds;
  assert.throws(() => normalizeDirectorShotTimeline(missing, i, { schedule }), { code: 'director_shot_timeline_invalid_output' });
  assert.ok(scope.inputTokens <= scope.inputBudget);
});

test('noncreative physical cameras optionally express an object crop without claiming that unspecified legacy crops frame every visible object', () => {
  const i = physicalInput(), schedule = normalizeDirectorShotSchedule(physicalOutput(i), i);
  const schema = directorShotTimelineSchema(i, { schedule });
  assert.equal(schema.properties.windows.items.properties.camera.required.includes('framedPropIds'), false);
  const raw = supplementalOutput(i);
  const unknown = normalizeDirectorShotTimeline(raw, i, { schedule });
  assert.equal(unknown.timeline.segments[0].camera.framedPropIds, undefined);
  raw.windows[0].camera.framedPropIds = ['mirror'];
  const selected = normalizeDirectorShotTimeline(raw, i, { schedule });
  assert.deepEqual(selected.timeline.segments[0].camera.framedPropIds, ['mirror']);
  assert.equal(selected.timeline.segments[1].camera.framedPropIds, undefined);
  raw.windows[0].camera.framedPropIds = ['not_registered'];
  assert.throws(() => normalizeDirectorShotTimeline(raw, i, { schedule }), { code: 'director_shot_timeline_invalid_output' });
});
function supplementalOutput(i) {
  return { firstPicture: 'An eye-level room view with the subject standing at the center, hands in pockets, before turning to the wall mirror.', windows: [0, 1, 2, 3].map(() => {
    const view = { ...camera(i.characterIds), focusEntityId: i.characterIds[0] || i.locationId };
    if (i.physicalSchedule && !i.creativeSourceTiming) delete view.viewInstruction;
    if (i.physicalSchedule && i.creativeSourceTiming) view.framedPropIds = [];
    if (i.sourcePictureTreatment) delete view.endPicture;
    return { camera: view, sound: { ambience: '', effects: '', music: '' } };
  }) };
}
test('timed camera authoring distinguishes the reached picture from the physical inventory for partial people, object views, animals and empty cast', () => {
  const cases = [
    { kind: 'partial-person', actorIds: ['a'], propIds: [], focus: 'a', direction: 'Close on the hand resting against the mirror.' },
    { kind: 'object-close-up', actorIds: [], propIds: ['mirror'], focus: 'room', direction: 'Close on the mirror surface and its changing reflection.' },
    { kind: 'animal', actorIds: ['a'], propIds: [], focus: 'a', direction: 'Frame the fox lowering its head beside the mirror.' },
    { kind: 'empty-cast', actorIds: [], propIds: [], focus: 'room', direction: 'Sunlight travels across the empty room and its wall.' },
    { kind: 'action-result', actorIds: [], propIds: ['mirror'], focus: 'room', direction: 'Close on fingerprints left on the mirror surface.' },
  ];
  for (const item of cases) {
    const i = physicalInput(); i.creativeSourceTiming = true;
    if (item.kind === 'animal') {
      Object.assign(i.startingState.actors[0], { position: 'Beside the mirror', facing: 'Toward the mirror',
        travel: 'Stationary', pose: 'Standing on four paws' });
      i.sourceAction = 'A fox lowers its head beside the mirror and watches its reflection.';
      i.sourcePassage = i.sourceAction; i.sourceCues = cuesFor(i.sourceAction);
    }
    if (item.kind === 'empty-cast') {
      i.characterIds = []; i.knownOwnerIds = []; i.startingState.actors = [];
      i.sourceAction = 'Sunlight travels across the empty room and its wall.';
      i.sourcePassage = i.sourceAction; i.sourceCues = cuesFor(i.sourceAction);
    }
    const context = { originalStory: 'Complete original story. ORIGINAL ENDING.',
      humanInput: 'Preserve the actual source action. 한글 지시 끝.', actorKind: item.kind === 'animal' ? 'animal' : item.kind };
    const scheduleScope = directorShotScheduleScope(i, { context, contextTokens: 16384 });
    const schedule = normalizeDirectorShotSchedule(directorTimelineScheduleFixture(scheduleScope), i, { context });
    const scope = directorShotTimelineScope(i, { context, schedule, contextTokens: 16384 });
    const props = scope.schema.properties.windows.items.properties.camera.properties;
    assert.match(props.framedActorIds.description, /actually pictured in the reached window-END crop/);
    assert.match(props.framedActorIds.description, /including partial views/);
    assert.match(props.framedPropIds.description, /same reached window-END crop/);
    assert.match(props.focusEntityId.description, /Visual focus inside the reached window-END crop/);
    assert.match(props.viewInstruction.description, /Match typed crop and framed IDs/);
    assert.match(scope.messages[0].content, /one path to each window-END picture/);
    assert.match(scope.messages[0].content, /Physical inventory can remain outside the picture/);
    assert.doesNotMatch(scope.messages[0].content, /Frame physically present participants/);
    const raw = directorTimelineFixture(scope);
    for (const window of raw.windows) Object.assign(window.camera, { shotSize: 'close-up', focusEntityId: item.focus,
      framedActorIds: item.actorIds, framedPropIds: item.propIds, viewInstruction: item.direction });
    const before = structuredClone({ i, schedule, context, raw });
    validateLocalAiOutput(raw, scope.schema);
    const directed = normalizeDirectorShotTimeline(raw, i, { schedule, context });
    for (const [index, window] of directed.timeline.segments.entries()) {
      assert.deepEqual(window.camera.framedActorIds, item.actorIds);
      assert.deepEqual(window.camera.framedPropIds, item.propIds);
      assert.equal(window.camera.direction, item.direction);
      assert.deepEqual(window.sourceCues, schedule.windows[index].sourceCues);
      for (const [id, state] of Object.entries(schedule.windows[index].actors)) assert.deepEqual(window.actors[id].endState, state);
    }
    assert.deepEqual(directed.camera.frameCast.endIds, item.actorIds);
    assert.deepEqual({ i, schedule, context, raw }, before, 'Camera selections preserve full immutable physical/source input.');
    assert.ok(scope.inputTokens <= scope.inputBudget);
  }
});

test('contradictory typed camera and prose remain exact independent review evidence, without inferred framing correction', () => {
  const i = physicalInput(); i.creativeSourceTiming = true;
  const schedule = normalizeDirectorShotSchedule(directorTimelineScheduleFixture(directorShotScheduleScope(i, { contextTokens: 16384 })), i);
  const scope = directorShotTimelineScope(i, { schedule, contextTokens: 16384 }), raw = directorTimelineFixture(scope);
  const last = raw.windows.at(-1).camera;
  Object.assign(last, { shotSize: 'extreme-close-up', focusEntityId: 'room', framedActorIds: ['a'], framedPropIds: [],
    viewInstruction: 'Fill the frame with the mirror surface alone.' });
  const directed = normalizeDirectorShotTimeline(raw, i, { schedule });
  assert.equal(directed.timeline.segments.at(-1).camera.direction, last.viewInstruction);
  assert.deepEqual(directed.timeline.segments.at(-1).camera.framedActorIds, ['a']);
  assert.deepEqual(directed.camera.frameCast.endIds, ['a']);
  assert.equal(directed.semanticReview, undefined, 'Structural decoding does not pretend to judge the picture meaning.');
});

function withSourceRoles(i, roles) {
  const source = { sourceAction: i.sourceAction, sourceCues: i.sourceCues, sourceSequence: i.sourceSequence,
    sourcePassage: i.sourcePassage, dialogue: i.dialogue,
    humanAuthority: { idea: 'Keep the literal setting and every actual change. 한글 끝.', comments: [] },
    sourceRange: { startOffset: 230, endOffset: 230 + i.sourcePassage.length, sourceText: i.sourcePassage } };
  const evidence = 'The exact source supplies this condition or performed event.';
  i.sourceRoles = normalizeDirectorSourceRoles({ cues: Object.fromEntries(i.sourceCues.map(cue => {
    const parts = typeof roles[cue.index] === 'string'
      ? [{ startOffset: cue.startOffset, endOffset: cue.endOffset, role: roles[cue.index], evidence }]
      : roles[cue.index].map(part => ({ ...part, evidence }));
    return [String(cue.index), directorSourceRoleCueReply(i.sourceAction, cue, parts)];
  })) }, source);
  return i;
}
function roleInput(texts) {
  const i = physicalInput(); let cursor = 0;
  i.sourceAction = texts.join(''); i.sourcePassage = i.sourceAction;
  i.sourceCues = texts.map((text, index) => { const startOffset = cursor; cursor += text.length;
    return { index, startOffset, endOffset: cursor, text }; });
  i.sourceSequence = i.sourceCues.map(cue => ({ kind: 'cue', index: cue.index })); i.appOwnedSourceTiming = true;
  return i;
}
function heldRoleSchedule(i) {
  const timing = directorCompiledSourceTiming(i), current = JSON.parse(directorShotScheduleMessages(i).at(-1).content).CURRENT;
  return { sourceWindows: timing.sourceWindows, dialogueWindows: timing.dialogueWindows, connection: 'continue',
    windows: [0, 1, 2, 3].map(() => ({ actors: Object.fromEntries(Object.entries(current.openingActorStates)
      .map(([id, snapshot]) => [id, performed(snapshot)])), propChanges: {} })) };
}
function creativeScheduleInput(texts) {
  const i = physicalInput(); let cursor = 0;
  i.sourceAction = texts.join(''); i.sourcePassage = i.sourceAction;
  i.sourceCues = texts.map((text, index) => { const startOffset = cursor; cursor += text.length;
    return { index, startOffset, endOffset: cursor, text }; });
  i.creativeSourceTiming = true;
  return i;
}
function creativeScheduleReply(i, roles, sourceWindows) {
  const raw = i.characterIds.length ? physicalOutput(i) : { connection: 'continue', dialogueWindows: {},
    windows: [0, 1, 2, 3].map(() => ({ actors: {}, propChanges: {} })) };
  raw.dialogueWindows = Object.fromEntries(i.dialogue.map((_, index) => [String(index), 1]));
  raw.sourceWindows = sourceWindows;
  raw.sourceRoles = { cues: Object.fromEntries(i.sourceCues.map(cue => [String(cue.index), {
    role: roles[cue.index], evidence: 'The exact complete cue supplies this condition or performed change.',
  }])) };
  return raw;
}

test('expanded creative picture clauses render distinct actor-free and environmental outcomes without rewriting fixed physical state', () => {
  const cases = [
    { actors: false, source: 'The field darkens as clouds pass. Clear light returns across the field.',
      pictures: ['Cloud shadows sweep from the far field toward the foreground.',
        'The field becomes dim beneath the passing cloud bank.',
        'A gap in the clouds sends a narrow band of light across the field.',
        'The band expands until clear light fills the field.'] },
    { actors: true, source: 'A shifting reflection narrows on the wall mirror, then spreads across its surface.',
      pictures: ['A wide reflection contracts toward the mirror center.',
        'The reflection settles into a thin central strip.',
        'The reflected strip widens while the participant remains still.',
        'The broad reflection fills the mirror without moving its physical support.'] },
  ];
  for (const sample of cases) {
    const i = physicalInput(); i.creativeSourceTiming = true;
    i.sourceAction = sample.source; i.sourcePassage = sample.source; i.sourceCues = cuesFor(sample.source);
    if (!sample.actors) {
      i.characterIds = []; i.knownOwnerIds = []; i.locationId = 'field';
      i.startingState = { actors: [], props: [] }; i.propDefinitions = [];
    }
    const context = { humanDirections: { script: 'Keep the current setting and exact fixed object/participant positions. Human tail Ω.' } };
    const before = structuredClone({ i, context });
    const scheduleScope = directorShotScheduleScope(i, { context, contextTokens: 16384 });
    const schedule = normalizeDirectorShotSchedule(directorTimelineScheduleFixture(scheduleScope), i, { context });
    const scope = directorShotTimelineScope(i, { schedule, context, contextTokens: 16384 });
    const field = scope.schema.properties.windows.items.properties.camera.properties.viewInstruction;
    assert.equal(field.maxLength, 120);
    assert.equal(scope.schema.properties.windows.items.properties.actors, undefined);
    assert.equal(scope.schema.properties.windows.items.properties.propChanges, undefined);
    assert.equal(Object.keys(scope.schema.properties.windows.items.properties.camera.properties)[0], 'viewInstruction');
    assert.equal(scope.schema.properties.windows.items.properties.camera.required[0], 'viewInstruction');
    assert.match(scope.messages[0].content, /^First describe each window's source-prescribed visible content and change/);
    assert.match(scope.messages[0].content, /observational contents, environments and visible transformations are depiction material/);
    assert.match(scope.messages[0].content, /Preserve fixed actor actions and physical START\/END, placement and custody/);
    assert.match(scope.messages[0].content, /usually 6–12 words/);
    const raw = directorTimelineFixture(scope);
    for (const [index, window] of raw.windows.entries()) window.camera.viewInstruction = sample.pictures[index];
    const result = normalizeDirectorShotTimeline(raw, i, { schedule, context });
    assert.deepEqual(result.timeline.segments.map(segment => segment.camera.direction), sample.pictures);
    assert.deepEqual(result.continuity.start, i.startingState);
    assert.deepEqual(result.continuity.end, i.startingState);
    for (const [index, segment] of result.timeline.segments.entries()) {
      assert.deepEqual(Object.fromEntries(Object.entries(segment.actors).map(([id, actor]) => [id, actor.endState])), schedule.windows[index].actors);
    }
    const compiled = directorShotTimelinePrompt(result.timeline);
    for (const picture of sample.pictures) assert.ok(compiled.includes(picture), 'Renderer prompt keeps the exact observable clause.');
    for (const cue of i.sourceCues) assert.ok(compiled.includes(cue.text.trim()), 'No source cue is replaced by the picture clause.');
    assert.equal(result.semanticReview, undefined); assert.equal(result.review, undefined);
    assert.ok(scope.inputTokens <= scope.inputBudget); assert.equal(scope.maxTokens, directorShotTimelineOutputBudget(i));
    const oversized = structuredClone(raw); oversized.windows[0].camera.viewInstruction = 'x'.repeat(121);
    assert.throws(() => normalizeDirectorShotTimeline(oversized, i, { schedule, context }), { code: 'director_shot_timeline_invalid_output' });
    const injected = structuredClone(raw); injected.windows[0].propChanges = { mirror: { ownerId: 'a' } };
    assert.throws(() => normalizeDirectorShotTimeline(injected, i, { schedule, context }), { code: 'director_shot_timeline_invalid_output' });
    assert.deepEqual({ i, context }, before);
  }
});

test('inline creative roles retain all candidate timing claims for person, animal and landscape meaning review instead of making sentence indices authority', () => {
  const cases = [
    ['A walks to the gate. ', 'A opens the gate. ', 'Golden light fills the courtyard. ', 'A enters the courtyard.'],
    ['A small fox approaches the stream. ', 'The fox touches the water. ', 'Its fur is russet. ', 'The fox settles on the bank.'],
    ['The tide rises toward the rocks. ', 'The tide reveals a silver reflection. ', 'The sky is pale blue. ', 'The tide recedes.'],
  ];
  for (const [kind, texts] of cases.entries()) {
    const i = creativeScheduleInput(texts), before = structuredClone(i);
    if (kind === 2) {
      i.characterIds = []; i.knownOwnerIds = [];
      i.startingState.actors = []; i.dialogue = [];
    }
    const sourceBefore = structuredClone(i);
    const raw = creativeScheduleReply(i, ['performed-event', 'performed-event', 'established-condition', 'performed-event'],
      { 0: 0, 1: 1, 2: 0, 3: 3 });
    validateLocalAiOutput(raw, directorShotScheduleSchema(i));
    const schedule = normalizeDirectorShotSchedule(raw, i);
    assert.deepEqual(schedule.sourceWindows, raw.sourceWindows);
    assert.equal(schedule.sourceRoles.semanticApproval, false);
    assert.deepEqual(schedule.sourceRoles.cues.map(cue => cue.text), texts);
    assert.equal(directorCompiledSourceTiming(i), undefined, 'creative timing never becomes a uniform app-owned timetable');
    const reversed = structuredClone(raw); reversed.sourceWindows[3] = 0;
    const rejectedMeaningCandidate = normalizeDirectorShotSchedule(reversed, i);
    assert.deepEqual(rejectedMeaningCandidate.sourceWindows, reversed.sourceWindows,
      'The app preserves even potentially contradictory native timing for independent meaning review; it never sorts or approves it.');
    assert.deepEqual(rejectedMeaningCandidate.sourceRoles.cues.map(cue => cue.text), texts);
    assert.equal(rejectedMeaningCandidate.sourceRoles.semanticApproval, false);
    assert.equal(rejectedMeaningCandidate.semanticApproval, undefined);
    assert.deepEqual(reversed.sourceRoles, raw.sourceRoles);
    const malformed = structuredClone(raw); malformed.sourceWindows[3] = 4;
    assert.throws(() => normalizeDirectorShotSchedule(malformed, i), { code: 'director_shot_timeline_invalid_output' });
    const literal = structuredClone(i); delete literal.creativeSourceTiming;
    const literalRaw = structuredClone(reversed); delete literalRaw.sourceRoles;
    assert.throws(() => normalizeDirectorShotSchedule(literalRaw, literal), /written order/,
      'Literal source sequencing remains strict under the same arbitrary input.');
    const grouped = structuredClone(raw); grouped.sourceWindows = { 0: 1, 1: 1, 2: 0, 3: 1 };
    assert.deepEqual(normalizeDirectorShotSchedule(grouped, i).sourceWindows, grouped.sourceWindows,
      'several actual actions can share a window without forced equal pacing');
    assert.deepEqual(i, sourceBefore, 'source and all physical authority remain unchanged');
    assert.deepEqual(i.sourceCues, before.sourceCues);
  }
});

test('mixed creative cues retain complete Unicode source and actual native timing claims without granting chronological approval', () => {
  const i = creativeScheduleInput(['A approaches the sculpture. ', '붉은빛 Ω 😀 surrounds the sculpture as A lifts its cover. ',
    'The marble floor is pale. ', 'A steps away.']);
  i.dialogue = [{ characterId: 'a', text: '"기억해요 Ω 😀."\n원문 끝.', delivery: 'Quietly, after the reveal.' }];
  i.sourcePassage += '\nA: ' + i.dialogue[0].text;
  const context = { authority: { script: 'Complete human direction Ω 😀. Keep this exact line.', comments: [] },
    currentScreenplayRange: { startOffset: 17, endOffset: 17 + i.sourcePassage.length, sourceText: i.sourcePassage } };
  const before = structuredClone({ i, context }), raw = creativeScheduleReply(i,
    ['performed-event', 'performed-event', 'established-condition', 'performed-event'], { 0: 0, 1: 2, 2: 0, 3: 3 });
  const schedule = normalizeDirectorShotSchedule(raw, i, { context });
  assert.deepEqual(schedule.sourceRoles.source.sourceCues, i.sourceCues);
  assert.equal(schedule.sourceRoles.source.sourcePassage, i.sourcePassage);
  assert.deepEqual(schedule.sourceRoles.source.humanAuthority, context.authority);
  assert.equal(schedule.sourceRoles.source.sourceSequence, undefined, 'appended speech is never fabricated into a literal sequence');
  assert.equal(schedule.sourceRoles.source.dialogue, undefined, 'role interpretation explicitly covers visual cues; schedule still retains exact speech');
  assert.deepEqual(schedule.windows[1].dialogue[0], { index: 0, ...i.dialogue[0] });
  const messages = directorShotScheduleMessages(i, { context });
  assert.deepEqual(JSON.parse(messages.at(-1).content).CURRENT.dialogue, i.dialogue.map((line, index) => ({ index, ...line })));
  assert.match(messages[0].content, /mixing a condition with any performed change/u);
  const wrong = structuredClone(raw); wrong.sourceWindows[1] = 0; wrong.sourceWindows[0] = 2;
  const unreviewed = normalizeDirectorShotSchedule(wrong, i, { context });
  assert.deepEqual(unreviewed.sourceWindows, wrong.sourceWindows);
  assert.deepEqual(unreviewed.sourceRoles.source, schedule.sourceRoles.source);
  assert.equal(unreviewed.sourceRoles.semanticApproval, false); assert.equal(unreviewed.review, undefined);
  assert.deepEqual(unreviewed.windows[1].dialogue, schedule.windows[1].dialogue);
  const explicit = structuredClone(i); explicit.sourceSequence = i.sourceCues.map(cue => ({ kind: 'cue', index: cue.index }));
  explicit.sourceSequence.push({ kind: 'dialogue', index: 0 });
  assert.throws(() => normalizeDirectorShotSchedule(wrong, explicit, { context }), /interleaved sourceSequence/,
    'An actual explicit source sequence cannot be overridden by creative classification.');
  assert.deepEqual({ i, context }, before);
});

test('normalized inline classification binds its actual schedule, camera transport and persisted current timeline without granting approval', () => {
  const i = creativeScheduleInput(['A turns toward the mirror. ', 'The room is softly lit. ', 'A walks to the mirror.']);
  const context = { authority: { idea: 'Keep complete original instruction Ω.', comments: [] } };
  const raw = creativeScheduleReply(i, ['performed-event', 'established-condition', 'performed-event'], { 0: 0, 1: 0, 2: 2 });
  const schedule = normalizeDirectorShotSchedule(raw, i, { context });
  const directed = normalizeDirectorShotTimeline(supplementalOutput(i), i, { context, schedule });
  assert.equal(directed.timeline.sourceRolePartition.scope, 'creative-visual-cue-roles');
  assert.equal(directed.timeline.sourceRolePartition.semanticApproval, false);
  assert.equal(directorShotTimelineCurrent(directed.timeline, i, { context }), true);
  const transported = JSON.parse(directorShotTimelineMessages(i, { context, schedule }).at(-1).content).CURRENT;
  assert.deepEqual(transported.sourceRolePartition, directed.timeline.sourceRolePartition);
  assert.equal(transported.compiledSourceTiming, undefined);
  const staleHuman = { ...context, authority: { idea: 'Changed human instruction.', comments: [] } };
  assert.equal(directorShotTimelineCurrent(directed.timeline, i, { context: staleHuman }), false);
  for (const mutate of [value => value.sourceRoles.source.sourceAction += ' ',
    value => value.sourceRoles.cues[0].parts[0].startOffset++]) {
    const changed = structuredClone(schedule); mutate(changed);
    const { scheduleDigest, ...body } = changed;
    changed.scheduleDigest = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    assert.throws(() => directorShotTimelineMessages(i, { context, schedule: changed }), { code: 'director_shot_timeline_invalid_input' });
  }
  const changedPartition = structuredClone(directed.timeline); changedPartition.sourceRolePartition.cues[0].endOffset++;
  const { timelineDigest, ...body } = changedPartition;
  changedPartition.timelineDigest = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  assert.equal(directorShotTimelineCurrent(changedPartition, i, { context }), false);
});

test('creative role output and schema reserves are measured honestly and visual-empty speech needs no fabricated cue', () => {
  const i = creativeScheduleInput(['A turns toward the mirror. ', 'The room is softly lit. ', 'A walks to the mirror.']);
  const ordinary = structuredClone(i); delete ordinary.creativeSourceTiming;
  assert.ok(directorShotScheduleOutputBudget(i) > directorShotScheduleOutputBudget(ordinary));
  const scope = directorShotScheduleScope(i, { contextTokens: 8192 });
  assert.equal(scope.maxTokens, directorShotScheduleOutputBudget(i));
  assert.throws(() => directorShotScheduleScope(i, { contextTokens: 2048 }), error =>
    error.code === 'director_shot_timeline_context_too_large' || error.code === 'director_shot_timeline_invalid_input');
  const empty = structuredClone(i); empty.sourceAction = 'This summary is not literal action source.'; empty.sourceCues = [];
  const emptyRaw = physicalOutput(empty); emptyRaw.sourceWindows = {};
  const scheduled = normalizeDirectorShotSchedule(emptyRaw, empty);
  assert.equal(scheduled.sourceRoles, undefined);
  assert.equal(directorShotScheduleSchema(empty).properties.sourceRoles, undefined);
});

test('source-role conditions occupy no performance slots and keep complete source and a slim receipt for the whole clip', () => {
  const i = withSourceRoles(roleInput(['EXT. LAKE - NIGHT\n\n', 'The lake reflects a starry blue sky. ',
    'Below the horizon, the sky blends into a golden band.']), Array(3).fill('established-condition'));
  const before = structuredClone(i), scope = directorShotScheduleScope(i, { contextTokens: 8192 });
  const current = JSON.parse(scope.messages.at(-1).content).CURRENT, timing = directorCompiledSourceTiming(i);
  assert.deepEqual(timing.sourceWindows, { 0: 0, 1: 0, 2: 0 });
  assert.deepEqual(timing.windows.flatMap(window => window.sourceSequence), i.sourceSequence);
  assert.deepEqual(current.sourceCues, i.sourceCues); assert.equal(current.sourceAction, i.sourceAction);
  assert.deepEqual(Object.keys(current.sourceRolePartition), ['version', 'sourceDigest', 'cues']);
  assert.equal(current.sourceRoles, undefined); assert.equal(current.sourceRolePartition.source, undefined);
  for (const cue of current.sourceRolePartition.cues) {
    assert.deepEqual(Object.keys(cue), ['index', 'startOffset', 'endOffset', 'parts']);
    assert.deepEqual(Object.keys(cue.parts[0]), ['startOffset', 'endOffset', 'role']);
  }
  assert.match(scope.messages[0].content, /already-established physical setting, appearance or ongoing state for this whole shot/);
  const raw = heldRoleSchedule(i); validateLocalAiOutput(raw, scope.schema);
  const schedule = normalizeDirectorShotSchedule(raw, i), picture = supplementalOutput(i), result = directed(i, picture, { schedule });
  assert.deepEqual(result.timeline.sourceRolePartition, current.sourceRolePartition);
  assert.deepEqual(result.timeline.sourceCues, before.sourceCues); assert.deepEqual(result.timeline.sourceSequence, before.sourceSequence);
  assert.equal(directorShotTimelineCurrent(result.timeline, i), true);
  const forged = structuredClone(result.timeline); forged.sourceRolePartition.cues[0].parts[0].role = 'performed-event';
  const { timelineDigest, ...body } = forged; forged.timelineDigest = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  assert.equal(directorShotTimelineCurrent(forged, i), false, 'A recomputed receipt still must retain the exact admitted role partition.');
  assert.ok(scope.inputTokens <= scope.inputBudget); assert.deepEqual(i, before);
});

test('source-role timing allocates mixed events and exact speech while descriptive cues carry the preceding index and real closing stays last', () => {
  const condition = 'The blue light remains steady; ', event = 'the gate opens.';
  const i = roleInput(['EXT. GATE - NIGHT\n', 'A blue lantern lights the gate. ', 'The traveler stops. ',
    condition + event, 'A stone wall surrounds the gate. ', 'The picture fades to black.']);
  i.dialogue = [{ characterId: '', text: '"원문 대사."\n다음 줄도 그대로.', delivery: 'V.O.' }];
  i.sourcePassage = i.sourceAction + '\n\nNARRATOR\n' + i.dialogue[0].text;
  i.sourceSequence = [{ kind: 'cue', index: 0 }, { kind: 'dialogue', index: 0 }, ...i.sourceCues.slice(1).map(cue => ({ kind: 'cue', index: cue.index }))];
  i.sourcePictureTreatment = { kind: 'fade-to-black', evidence: i.sourceCues[5].text };
  const start = i.sourceCues[3].startOffset;
  withSourceRoles(i, ['established-condition', 'established-condition', 'performed-event',
    [{ startOffset: start, endOffset: start + condition.length, role: 'established-condition' },
      { startOffset: start + condition.length, endOffset: i.sourceCues[3].endOffset, role: 'performed-event' }],
    'established-condition', 'closing-cue']);
  const before = structuredClone(i), timing = directorCompiledSourceTiming(i);
  assert.deepEqual(timing.sourceWindows, { 0: 0, 1: 0, 2: 1, 3: 2, 4: 2, 5: 3 });
  assert.deepEqual(timing.dialogueWindows, { 0: 0 });
  assert.deepEqual(timing.windows.flatMap(window => window.sourceSequence), i.sourceSequence);
  const schedule = normalizeDirectorShotSchedule(heldRoleSchedule(i), i), result = directed(i, supplementalOutput(i), { schedule });
  assert.equal(result.timeline.segments[3].camera.endPicture, 'black');
  assert.equal(result.timeline.segments.flatMap(window => window.sourceCues).map(cue => cue.text).join(''), before.sourceAction);
  assert.deepEqual(result.timeline.segments.flatMap(window => window.dialogue).map(line => line.text), [before.dialogue[0].text]);
  assert.deepEqual(result.timeline.sourceRolePartition.cues[3].parts.map(part => part.role), ['established-condition', 'performed-event']);
  assert.deepEqual(i, before);
  const closingOnly = withSourceRoles(roleInput(['Hold on the empty doorway.']), ['closing-cue']);
  assert.deepEqual(directorCompiledSourceTiming(closingOnly).sourceWindows, { 0: 3 }, 'Typed terminal presentation owns its final window without requiring a fade keyword.');
});

test('dialogue-only roles allocate every exact spoken line without a fabricated visual condition or event', () => {
  const i = roleInput([]); i.dialogue = [{ characterId: '', text: '"안녕, 밤의 호수."', delivery: 'V.O.' },
    { characterId: '', text: '"안녕, 밤의 호수."', delivery: 'V.O., repeated deliberately.' }];
  i.sourceSequence = i.dialogue.map((_, index) => ({ kind: 'dialogue', index }));
  i.sourcePassage = 'NARRATOR\n' + i.dialogue.map(line => line.text).join('\n'); withSourceRoles(i, []);
  const before = structuredClone(i), timing = directorCompiledSourceTiming(i);
  assert.deepEqual(timing.sourceWindows, {}); assert.deepEqual(timing.dialogueWindows, { 0: 0, 1: 2 });
  const schedule = normalizeDirectorShotSchedule(heldRoleSchedule(i), i), result = directed(i, supplementalOutput(i), { schedule });
  assert.deepEqual(result.timeline.sourceRolePartition.cues, []);
  assert.deepEqual(result.timeline.segments.flatMap(window => window.dialogue).map(line => line.text), i.dialogue.map(line => line.text));
  assert.deepEqual(i, before);
});

test('established offscreen conditions allow whole-clip physical presence while an explicit later camera reveal keeps its timed choice', () => {
  for (const activation of [[2], [3]]) {
    const i = roleInput(['A turns toward the gate. ', 'A raises the lantern. ', 'An ethereal figure already stands beside the gate. ',
      'The camera reveals the stationary figure beside the gate.']);
    const id = 'observer', placed = { presence: 'offscreen', ...row('Beside the gate') };
    i.characterIds.push(id); i.knownOwnerIds.push(id); i.startingPresence = { a: 'in-scene', [id]: 'offscreen' };
    i.startingState.actors.push({ id, ...Object.fromEntries(Object.entries(placed).filter(([key]) => key !== 'presence')) });
    i.sourceActorActivation = { [id]: activation };
    withSourceRoles(i, ['performed-event', 'performed-event', 'established-condition', 'camera-direction']);
    assert.deepEqual(directorCompiledSourceTiming(i).sourceWindows, { 0: 0, 1: 1, 2: 1, 3: 2 });
    const before = structuredClone(i), schedule = normalizeDirectorShotSchedule(heldRoleSchedule(i), i);
    const current = JSON.parse(directorShotTimelineMessages(i, { schedule }).at(-1).content).CURRENT;
    assert.equal(current.cameraChoicesByWindow[0].eligibleActorIds.includes(id), activation[0] === 2,
      'A static condition permits an opening framing choice; an explicit source reveal alone remains reserved for its window.');
    assert.ok(current.cameraChoicesByWindow[2].eligibleActorIds.includes(id));
    const picture = supplementalOutput(i); picture.windows.forEach((window, index) => { window.camera.framedActorIds = index < 2 ? ['a'] : ['a', id]; });
    const result = directed(i, picture, { schedule });
    assert.deepEqual(result.timeline.segments.map(segment => segment.actors[id].endState), Array.from({ length: 4 }, () => placed));
    assert.deepEqual(result.timeline.segments.map(segment => segment.camera.framedActorIds), [['a'], ['a'], ['a', id], ['a', id]]);
    assert.deepEqual(i, before);
  }
});

test('source roles retain actual absent-actor onset gates and reject stale core source or authority provenance', () => {
  const i = roleInput(['The lantern is blue. ', 'A turns to face the gate. ', 'A traveler enters through the gate and stops beside A.']);
  i.characterIds.push('traveler'); i.knownOwnerIds.push('traveler'); i.sourceActorActivation = { traveler: [2] };
  withSourceRoles(i, ['established-condition', 'performed-event', 'performed-event']);
  assert.deepEqual(directorCompiledSourceTiming(i).sourceWindows, { 0: 0, 1: 0, 2: 2 });
  const raw = heldRoleSchedule(i), arrived = state('in-scene', 'Beside A at the gate');
  assert.throws(() => normalizeDirectorShotSchedule(raw, i), /source-owned onset in windows\[2\] \(5–8 seconds\)/);
  raw.windows[2].actors.traveler = performed(arrived); raw.windows[3].actors.traveler = performed(arrived);
  const schedule = normalizeDirectorShotSchedule(raw, i);
  assert.deepEqual(schedule.windows[2].actors.traveler, arrived);
  const mutations = [value => value.sourcePassage += ' An additional exact direction.',
    value => { value.sourceAction = value.sourceAction.replace('blue', 'gray'); value.sourceCues[0].text = value.sourceCues[0].text.replace('blue', 'gray'); },
    value => value.sourceRoles.source.humanAuthority.comments.push({ text: 'Hold the light throughout the clip.' }),
    value => value.sourceRoles.sourceDigest = '0'.repeat(64),
    value => value.sourceRoles.cues[0].parts[0].startOffset++, value => value.sourceRoles.cues[1].text += ' '];
  for (const mutate of mutations) {
    const changed = structuredClone(i); mutate(changed);
    assert.throws(() => directorShotScheduleSchema(changed), { code: 'director_shot_timeline_invalid_input' });
  }
  const changedDialogue = roleInput([]); changedDialogue.dialogue = [{ characterId: '', text: 'First exact words.', delivery: 'V.O.' }];
  changedDialogue.sourceSequence = [{ kind: 'dialogue', index: 0 }]; changedDialogue.sourcePassage = 'NARRATOR\nFirst exact words.';
  withSourceRoles(changedDialogue, []); changedDialogue.dialogue[0].text = 'Changed words.';
  assert.throws(() => directorShotScheduleSchema(changedDialogue), { code: 'director_shot_timeline_invalid_input' });
});

test('app-owned timing fixes actual interleaved visual then voiceover source before any physical END is written', () => {
  const action = 'The figure takes a step forward, then another, drawn by the beauty of the scene. As they move, the reflection in the water shifts, revealing a glimpse of the cosmos beyond the surface.';
  const speech = 'In this moment, the world is quiet. The only sound is the wind through the trees and the soft ripple of the water.';
  const i = { ...physicalInput(), characterIds: [], knownOwnerIds: [], startingState: { actors: [], props: [] }, propDefinitions: [],
    sourceAction: action, sourcePassage: action + '\n\nNARRATOR (V.O.)\n' + speech,
    sourceCues: cuesFor(action), dialogue: [{ characterId: '', text: speech, delivery: 'V.O.' }],
    sourceSequence: [{ kind: 'cue', index: 0 }, { kind: 'cue', index: 1 }, { kind: 'dialogue', index: 0 }], appOwnedSourceTiming: true };
  const context = { human: 'Preserve the exact complete directions. 한글 끝.', source: i.sourcePassage }, before = structuredClone({ i, context });
  const fixed = directorCompiledSourceTiming(i), scope = directorShotScheduleScope(i, { context, contextTokens: 8192 });
  assert.deepEqual(fixed.sourceWindows, { 0: 0, 1: 1 }); assert.deepEqual(fixed.dialogueWindows, { 0: 2 });
  assert.deepEqual(fixed.windows.flatMap(window => window.sourceSequence), i.sourceSequence);
  assert.deepEqual(JSON.parse(scope.messages.at(-1).content).CURRENT.compiledSourceTiming, fixed);
  assert.equal(JSON.parse(scope.messages.at(-1).content).CURRENT.sourcePassage, i.sourcePassage);
  for (const [key, window] of Object.entries(fixed.sourceWindows)) assert.deepEqual(scope.schema.properties.sourceWindows.properties[key].enum, [window]);
  assert.deepEqual(scope.schema.properties.dialogueWindows.properties[0].enum, [2]);
  const raw = { sourceWindows: structuredClone(fixed.sourceWindows), dialogueWindows: structuredClone(fixed.dialogueWindows), connection: 'continue',
    windows: [0, 1, 2, 3].map(() => ({ actors: {}, propChanges: {} })) };
  validateLocalAiOutput(raw, scope.schema);
  const schedule = normalizeDirectorShotSchedule(raw, i, { context });
  assert.deepEqual(schedule.windows.flatMap(window => window.sourceSequence), i.sourceSequence);
  assert.equal(schedule.windows.flatMap(window => window.sourceCues).map(cue => cue.text).join(''), action);
  assert.deepEqual(schedule.windows.flatMap(window => window.dialogue).map(line => line.text), [speech]);
  const reversed = structuredClone(raw); reversed.sourceWindows[1] = 2; reversed.dialogueWindows[0] = 0;
  assert.throws(() => validateLocalAiOutput(reversed, scope.schema), { code: 'invalid-ai-output' });
  assert.throws(() => normalizeDirectorShotSchedule(reversed, i, { context }), /interleaved sourceSequence/);
  const moved = structuredClone(raw); moved.sourceWindows[1] = 0; moved.dialogueWindows[0] = 0; moved.windows[0].actors = null;
  assert.throws(() => normalizeDirectorShotSchedule(moved, i, { context }), /app-owned source timing compiled before physical staging/,
    'a different timing is rejected before its physical snapshots can be applied, rather than reordered afterward');
  assert.ok(scope.inputTokens <= scope.inputBudget); assert.deepEqual({ i, context }, before);
});

test('compiled source timing preserves cue and speech order once, terminal ownership and legacy writer timing', () => {
  for (const sequence of [[{ kind: 'cue', index: 0 }, { kind: 'dialogue', index: 0 }, { kind: 'cue', index: 1 }],
    [{ kind: 'dialogue', index: 0 }, { kind: 'cue', index: 0 }, { kind: 'cue', index: 1 }]]) {
    const action = 'The subject watches the lit doorway. The picture fades to black.';
    const i = { ...physicalInput(), sourceAction: action, sourcePassage: action, sourceCues: cuesFor(action),
      dialogue: [{ characterId: '', text: '"끝까지 그대로."\n다음 줄.', delivery: 'V.O.' }], sourceSequence: sequence,
      sourcePictureTreatment: { kind: 'fade-to-black', evidence: 'The picture fades to black.' }, appOwnedSourceTiming: true };
    const before = structuredClone(i), compiled = directorCompiledSourceTiming(i), schema = directorShotScheduleSchema(i);
    assert.deepEqual(compiled.windows.flatMap(window => window.sourceSequence), sequence);
    assert.equal(compiled.sourceWindows[1], 3); assert.deepEqual(schema.properties.sourceWindows.properties[1].enum, [3]);
    const ordered = sequence.map(item => (item.kind === 'cue' ? compiled.sourceWindows : compiled.dialogueWindows)[item.index]);
    assert.ok(ordered.every((window, index) => !index || window >= ordered[index - 1]));
    const legacy = structuredClone(i); delete legacy.appOwnedSourceTiming;
    assert.equal(directorCompiledSourceTiming(legacy), undefined);
    assert.deepEqual(directorShotScheduleSchema(legacy).properties.dialogueWindows.properties[0].enum, [0, 1, 2, 3]);
    assert.equal(JSON.parse(directorShotScheduleMessages(legacy)[2].content).CURRENT.compiledSourceTiming, undefined);
    assert.deepEqual(i, before);
  }
});

test('the existing camera call compiles and preserves one bounded source/camera first picture without adding a writer stage', () => {
  const i = physicalInput(), context = { humanDirections: { style: 'Watercolor', idea: 'Keep the sign "안녕" exactly.\nOriginal next line.' },
    identities: [{ id: 'a', appearance: 'A green coat.' }], preparedSet: { layout: 'Room walls and a fixed right-side mirror.' } };
  const source = structuredClone({ i, context }), schedule = normalizeDirectorShotSchedule(physicalOutput(i), i, { context });
  const scope = directorShotTimelineScope(i, { context, schedule, contextTokens: 8192 }), raw = supplementalOutput(i);
  raw.firstPicture = ' A watercolor eye-level room view: the subject stands at the center in a green coat with hands in pockets; a sign reads "안녕". ';
  validateLocalAiOutput(raw, scope.schema);
  const directed = normalizeDirectorShotTimeline(raw, i, { context, schedule });
  assert.deepEqual(directed.timeline.firstPicture, { version: 1, text: raw.firstPicture }, 'generated prose is not trimmed, translated or silently abbreviated');
  assert.equal(directorShotTimelineCurrent(directed.timeline, i, { context }), true);
  const changed = structuredClone(directed.timeline); changed.firstPicture.text += ' A changed light.';
  assert.equal(directorShotTimelineCurrent(changed, i, { context }), false);
  assert.deepEqual(JSON.parse(scope.messages[1].content).completeContext, context);
  assert.equal(JSON.parse(scope.messages[2].content).CURRENT.sourcePassage, i.sourcePassage);
  assert.match(scope.messages[0].content, /fixedSchedule\.opening.*ready-to-act posture/);
  assert.match(scope.messages[0].content, /time of day, lighting, weather, palette and static visual features/);
  assert.match(scope.messages[0].content, /later entrant, camera reveal, gesture, movement or result is not an opening picture/);
  assert.doesNotMatch(scope.messages[0].content, /with only windows/);
  assert.equal(scope.maxTokens, directorShotTimelineOutputBudget(i));
  assert.ok(scope.inputTokens <= scope.inputBudget, 'the actual new field is reserved honestly within the existing 8K context');
  assert.deepEqual({ i, context }, source);
  for (const firstPicture of ['', ' '.repeat(2), 'x'.repeat(901), 'A scene\nwith a control line.']) {
    assert.throws(() => normalizeDirectorShotTimeline({ ...raw, firstPicture }, i, { context, schedule }), /first-picture/);
  }
  const missing = structuredClone(raw); delete missing.firstPicture;
  assert.throws(() => normalizeDirectorShotTimeline(missing, i, { context, schedule }), /complete timed shot direction/);
});

test('physical scheduling resolves turn, travel and contact before supplemental camera and sound can be directed', () => {
  const i = physicalInput(), context = { human: 'Keep the complete "human" facts.\n한글 원문', preparedSet: { layout: 'Center separated from the mirror on the right wall.' } };
  const raw = physicalOutput(i), originalInput = structuredClone(i), originalOutput = structuredClone(raw);
  const first = directorShotScheduleScope(i, { context, contextTokens: 8192 });
  assert.equal(first.maxTokens, directorShotScheduleOutputBudget(i)); assert.ok(first.maxTokens > 600);
  assert.equal(first.schema.properties.windows.items.properties.performance, undefined);
  assert.deepEqual(first.schema.properties.windows.items.properties.actors.properties.a.required, ['performance', 'presence', 'position', 'facing', 'travel', 'pose']);
  assert.match(first.messages[0].content, /performance together with its complete physical END and resulting propChanges/);
  assert.match(first.messages[0].content, /Resolve each performed action from START to actual resulting/);
  validateLocalAiOutput(raw, first.schema);
  const schedule = normalizeDirectorShotSchedule(raw, i, { context }), saved = structuredClone(schedule);
  assert.equal(schedule.physicalSchedule, true); assert.equal(schedule.connection, 'continue');
  assert.deepEqual(schedule.opening.actors.a, { presence: 'in-scene', ...Object.fromEntries(Object.entries(i.startingState.actors[0]).filter(([key]) => key !== 'id')) });
  const rawEndStates = raw.windows.map(window => { const { performance, ...end } = window.actors.a; return end; });
  assert.deepEqual(schedule.windows.map(window => window.actors.a), rawEndStates);
  assert.deepEqual(schedule.windows.map(window => window.performances.a), raw.windows.map(window => window.actors.a.performance));
  const second = directorShotTimelineScope(i, { context, contextTokens: 8192, schedule });
  assert.equal(second.maxTokens, directorShotTimelineOutputBudget(i)); assert.ok(second.maxTokens < 3200);
  assert.deepEqual(second.schema.required, ['firstPicture', 'windows']);
  assert.equal(second.schema.properties.windows.items.properties.actors, undefined);
  assert.deepEqual(second.schema.properties.windows.items.required, ['camera', 'sound']);
  assert.equal(second.schema.properties.windows.items.properties.propChanges, undefined);
  assert.equal(second.schema.properties.connection, undefined); assert.equal(second.schema.properties.openingPlacements, undefined);
  const fixed = JSON.parse(second.messages[2].content).CURRENT.fixedSchedule;
  assert.deepEqual(fixed, { windows: schedule.windows, connection: schedule.connection, opening: schedule.opening });
  assert.deepEqual(JSON.parse(second.messages[1].content).completeContext, context);
  assert.match(second.messages[0].content, /render these immutable actions/);
  const picture = supplementalOutput(i); validateLocalAiOutput(picture, second.schema);
  const result = directed(i, picture, { context, schedule });
  assert.equal(result.connection, schedule.connection);
  assert.deepEqual(result.timeline.opening, schedule.opening);
  assert.deepEqual(result.timeline.segments.map(window => window.actors.a.endState), rawEndStates);
  assert.equal(result.continuity.end.actors[0].position, 'Beside the mirror on the right wall');
  assert.equal(result.continuity.end.actors[0].facing, 'Toward the right wall mirror');
  assert.equal(result.continuity.end.actors[0].travel, 'Stopped beside the mirror');
  assert.equal(result.continuity.end.actors[0].pose, 'Right hand against the mirror, left hand in pocket');
  assert.deepEqual(result.timeline.segments.map(window => window.actors.a.action), ['', '', '', '']);
  const native = directorShotTimelinePrompt(result.timeline);
  for (const cue of i.sourceCues) assert.equal(native.split(cue.text).length - 1, 1);
  assert.match(native, /position=Beside the mirror on the right wall/);
  assert.match(native, /pose=Right hand against the mirror/);
  assert.doesNotMatch(native, /a: \n/);
  assert.deepEqual(i, originalInput); assert.deepEqual(raw, originalOutput); assert.deepEqual(schedule, saved);
  assert.equal(Object.hasOwn(result.timeline, 'passed'), false, 'physical planning is not native-pixel approval');
});

test('camera-only source and voiceover preserve full physical placement and use exact source speech only once', () => {
  const i = physicalInput(); i.sourceAction = 'The camera pans left across the room.'; i.sourcePassage = i.sourceAction;
  i.sourceCues = cuesFor(i.sourceAction); i.dialogue = [{ characterId: '', text: '기다려 왔던 순간입니다. "마지막 장면."', delivery: 'V.O.' }];
  const actor = { presence: 'in-scene', ...Object.fromEntries(Object.entries(i.startingState.actors[0]).filter(([key]) => key !== 'id')) };
  const raw = { sourceWindows: { 0: 0 }, dialogueWindows: { 0: 1 }, connection: 'continue',
    windows: [0, 1, 2, 3].map(() => ({ actors: { a: performed(actor) }, propChanges: {} })) };
  validateLocalAiOutput(raw, directorShotScheduleSchema(i));
  const schedule = normalizeDirectorShotSchedule(raw, i), picture = supplementalOutput(i);
  picture.windows.forEach(window => { window.camera.movement = 'pan-left'; });
  validateLocalAiOutput(picture, directorShotTimelineSchema(i, { schedule }));
  const result = directed(i, picture, { schedule });
  assert.deepEqual(result.continuity.start, result.continuity.end);
  for (const window of result.timeline.segments) assert.deepEqual(window.actors.a.endState, actor);
  assert.deepEqual(result.timeline.segments.map(window => window.dialogue.length), [0, 1, 0, 0]);
  const native = directorShotTimelinePrompt(result.timeline);
  assert.equal(native.split(i.dialogue[0].text).length - 1, 1); assert.match(native, /Voiceover says:/);
  assert.doesNotMatch(native, /a: The camera|a: 기다려|a: \n/);
});

test('source-prepared physical openings, props and consecutive endpoints are fixed before the second call', () => {
  const i = physicalInput(); i.newSet = true; i.inheritedStart = false;
  i.initialActorPlacements = { a: { presence: 'in-scene', ...Object.fromEntries(Object.entries(i.startingState.actors[0]).filter(([key]) => key !== 'id')) } };
  const raw = physicalOutput(i); raw.connection = 'cut'; raw.openingPlacements = structuredClone(i.initialActorPlacements);
  raw.windows[2].propChanges.mirror = { visibility: 'hidden' };
  validateLocalAiOutput(raw, directorShotScheduleSchema(i));
  const schedule = normalizeDirectorShotSchedule(raw, i), picture = supplementalOutput(i);
  const result = directed(i, picture, { schedule });
  assert.deepEqual(result.timeline.opening.actors, i.initialActorPlacements); assert.equal(result.connection, 'cut');
  assert.equal(result.continuity.end.props[0].visibility, 'hidden');
  assert.deepEqual(result.timeline.segments[2].propChanges, raw.windows[2].propChanges);
  const invalidOpening = structuredClone(raw); invalidOpening.openingPlacements.a.position = 'Beside the mirror already';
  assert.throws(() => normalizeDirectorShotSchedule(invalidOpening, i), /source-prepared opening/);
  for (const mutate of [value => { value.connection = 'cut'; }, value => { value.openingPlacements = i.initialActorPlacements; },
    value => { value.windows[0].actors = { a: raw.windows[0].actors.a }; }, value => { value.windows[0].propChanges = {}; }]) {
    const changed = structuredClone(picture); mutate(changed);
    assert.throws(() => validateLocalAiOutput(changed, directorShotTimelineSchema(i, { schedule })), { code: 'invalid-ai-output' });
    assert.throws(() => directed(i, changed, { schedule }), { retryableOutput: true });
  }
});

test('physical schedule receipts bind every physical window and retain complete authored START facts without clipping', () => {
  const i = physicalInput(), context = { human: 'An exact manual direction.' }, raw = physicalOutput(i);
  const schedule = normalizeDirectorShotSchedule(raw, i, { context });
  for (const mutate of [value => { value.windows[1].actors.a.position = 'Reset to center'; },
    value => { value.windows[0].propChanges.mirror = { visibility: 'hidden' }; }, value => { value.connection = 'cut'; },
    value => { value.opening.actors.a.pose = 'Changed physical START'; }, value => { value.windows[0].sourceCues[0].text = 'Changed source'; }]) {
    const changed = structuredClone(schedule); mutate(changed);
    assert.throws(() => directorShotTimelineScope(i, { context, schedule: changed }), /complete current source/);
  }
  for (const field of ['presence', 'position', 'facing', 'travel', 'pose']) {
    const partial = structuredClone(raw); delete partial.windows[2].actors.a[field];
    assert.throws(() => validateLocalAiOutput(partial, directorShotScheduleSchema(i)), { code: 'invalid-ai-output' });
    assert.throws(() => normalizeDirectorShotSchedule(partial, i, { context }), { retryableOutput: true });
  }
  const authored = physicalInput(); authored.startingState.actors[0].pose = 'Exact "quoted" authored body fact: '+ 'Same complete pose. '.repeat(20);
  const actor = { presence: 'in-scene', ...Object.fromEntries(Object.entries(authored.startingState.actors[0]).filter(([key]) => key !== 'id')) };
  const unchanged = physicalOutput(authored); unchanged.windows.forEach(window => { window.actors.a = performed(actor); });
  validateLocalAiOutput(unchanged, directorShotScheduleSchema(authored));
  const accepted = normalizeDirectorShotSchedule(unchanged, authored), result = directed(authored, supplementalOutput(authored), { schedule: accepted });
  assert.equal(result.continuity.end.actors[0].pose, authored.startingState.actors[0].pose);
  assert.ok(directorShotTimelinePrompt(result.timeline).includes(authored.startingState.actors[0].pose));
});

test('actor source activation owns physical change, performance and framing onset without discarding an established stationary ledger', () => {
  const i = physicalInput(); i.sourceActorActivation = { a: [0] };
  const first = { presence: 'in-scene', ...Object.fromEntries(Object.entries(i.startingState.actors[0]).filter(([key]) => key !== 'id')) };
  const visibleOpening = JSON.parse(directorShotScheduleMessages(i)[2].content).CURRENT.openingActorStates;
  assert.deepEqual(visibleOpening.a, first, 'source-held static participants have a complete literal START to copy');
  const raw = physicalOutput(i); raw.sourceWindows = { 0: 2, 1: 2, 2: 3 };
  raw.windows[0].actors.a = performed(first); raw.windows[1].actors.a = performed(first);
  const schedule = normalizeDirectorShotSchedule(raw, i), picture = supplementalOutput(i);
  for (const index of [0, 1]) { picture.windows[index].camera.framedActorIds = []; picture.windows[index].camera.focusEntityId = 'room'; }
  const result = directed(i, picture, { schedule });
  assert.deepEqual(result.timeline.opening.actors.a, first);
  assert.deepEqual(result.timeline.segments.slice(0, 2).map(window => window.actors.a.endState), [first, first]);
  assert.deepEqual(result.timeline.segments.map(window => window.camera.framedActorIds), [[], [], ['a'], ['a']]);
  const tooEarly = structuredClone(raw); tooEarly.windows[0].actors.a.facing = 'Toward the mirror';
  assert.throws(() => normalizeDirectorShotSchedule(tooEarly, i), /exact physical START until its own allocated source cue/);
  const earlyPerformance = structuredClone(raw); earlyPerformance.windows[1].actors.a.performance = 'Turns toward the mirror.';
  assert.throws(() => normalizeDirectorShotSchedule(earlyPerformance, i), /empty performance until its own allocated source cue/);
  const earlyFrame = structuredClone(picture); earlyFrame.windows[0].camera.framedActorIds = ['a'];
  assert.throws(() => directed(i, earlyFrame, { schedule }), /Frame only distinct participants/);
  const earlyFocus = structuredClone(picture); earlyFocus.windows[0].camera.focusEntityId = 'a';
  assert.throws(() => directed(i, earlyFocus, { schedule }), /Focus the current allocated source/);
  const changedSource = structuredClone(i); changedSource.sourceActorActivation.a = [1];
  assert.throws(() => directorShotTimelineSchema(changedSource, { schedule }), /complete current source/);

  i.sourceActorActivation.a = [];
  const hold = structuredClone(raw); hold.windows.forEach(window => { window.actors.a = performed(first); });
  const held = normalizeDirectorShotSchedule(hold, i), heldPicture = supplementalOutput(i);
  heldPicture.windows.forEach(window => { window.camera.framedActorIds = []; window.camera.focusEntityId = 'room'; });
  assert.deepEqual(directed(i, heldPicture, { schedule: held }).continuity.start, directed(i, heldPicture, { schedule: held }).continuity.end);
  assert.deepEqual(directorShotScheduleSchema(i).properties.windows.items.properties.actors.properties.a.properties.performance.enum, ['']);
  assert.equal(directorShotTimelineSchema(i, { schedule: held }).properties.windows.items.properties.actors, undefined);
  const unknown = structuredClone(i); unknown.sourceActorActivation = { a: [99] };
  assert.throws(() => directorShotScheduleSchema(unknown), /exact known CURRENT source cues/);
});

test('source-scheduled new participants receive their literal absent START before an entry cue without weakening onset ownership', () => {
  const i = physicalInput(); i.characterIds.push('b'); i.knownOwnerIds.push('b');
  i.sourceAction = 'A watches the room light. B enters the room through the doorway and stops beside A.';
  i.sourcePassage = i.sourceAction; i.sourceCues = cuesFor(i.sourceAction); i.sourceActorActivation = { b: [1] };
  const before = structuredClone(i), first = { presence: 'in-scene', ...Object.fromEntries(Object.entries(i.startingState.actors[0]).filter(([key]) => key !== 'id')) };
  const absent = { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' };
  const scope = directorShotScheduleScope(i, { contextTokens: 8192 });
  const current = JSON.parse(scope.messages[2].content).CURRENT;
  assert.deepEqual(current.openingActorStates, { a: first, b: absent });
  assert.equal(current.startingState.actors.some(actor => actor.id === 'b'), false, 'present START actor list retains exact previous END');
  assert.deepEqual(current.sourceActorActivation, { b: [1] });
  assert.match(scope.messages[0].content, /Copy that exact row before their assigned cue window/);
  const entered = { presence: 'in-scene', position: 'Beside A in the room', facing: 'Toward A', travel: 'Stopped', pose: 'Standing with hands down' };
  const raw = { sourceWindows: { 0: 0, 1: 1 }, dialogueWindows: {}, connection: 'continue',
    windows: [0, 1, 2, 3].map(index => ({ actors: { a: performed(first), b: performed(index ? entered : current.openingActorStates.b) }, propChanges: {} })) };
  validateLocalAiOutput(raw, scope.schema);
  const accepted = normalizeDirectorShotSchedule(raw, i);
  assert.deepEqual(accepted.opening.actors.b, absent); assert.deepEqual(accepted.windows[0].actors.b, absent);
  assert.deepEqual(accepted.windows[1].actors.b, entered);
  const omitted = structuredClone(raw); omitted.windows.forEach(window => { window.actors.b = performed(absent); });
  assert.throws(() => normalizeDirectorShotSchedule(omitted, i), /Perform b's source-owned onset in windows\[1\] \(2–5 seconds\).*actual presence\/result/);
  const reset = structuredClone(raw); reset.windows[3].actors.b = performed(absent);
  assert.throws(() => normalizeDirectorShotSchedule(reset, i), /carry the actual presence\/result into subsequent ENDs and the next START/);
  const guessed = structuredClone(raw); guessed.windows[0].actors.b = { performance: '', presence: 'offscreen', position: 'unknown', facing: 'unknown', travel: 'unknown', pose: 'unknown' };
  assert.throws(() => normalizeDirectorShotSchedule(guessed, i), /exact physical START until its own allocated source cue/);
  assert.deepEqual(i, before, 'the literal representation does not rewrite source, previous state or the authored input');
  const manual = structuredClone(i); manual.inheritedStart = false; manual.newSet = true;
  assert.equal(JSON.parse(directorShotScheduleMessages(manual)[2].content).CURRENT.openingActorStates, undefined,
    'a manual unprepared new set still owns its explicit opening rather than receiving an invented absent setup');
});

test('camera choices preserve a pre-existing later-source ledger while the current picture uses only its set geometry', () => {
  const i = physicalInput(); i.sourceAction = 'The camera pans across the room.'; i.sourcePassage = i.sourceAction;
  i.sourceCues = cuesFor(i.sourceAction); i.sourceActorActivation = { a: [] };
  i.openingStill = { version: 1, text: 'The room contains a figure whose eyes widen and who smiles after the final event.' };
  const stationary = { presence: 'in-scene', ...Object.fromEntries(Object.entries(i.startingState.actors[0]).filter(([key]) => key !== 'id')) };
  i.newSet = true; i.inheritedStart = false; i.initialActorPlacements = { a: structuredClone(stationary) };
  const raw = { sourceWindows: { 0: 0 }, dialogueWindows: {}, connection: 'cut', openingPlacements: structuredClone(i.initialActorPlacements),
    windows: [0, 1, 2, 3].map(() => ({ actors: { a: performed(stationary) }, propChanges: {} })) };
  const context = { human: 'Preserve this complete human direction. 한글 원문 끝.', fullStory: 'The stationary participant is revealed in the next source allocation.' };
  const original = structuredClone({ i, raw, context }), schedule = normalizeDirectorShotSchedule(raw, i, { context });
  const scope = directorShotTimelineScope(i, { context, schedule, contextTokens: 8192 });
  const choices = scope.schema.properties.windows.items.properties.camera.properties;
  assert.equal(choices.framedActorIds.maxItems, 0);
  assert.deepEqual(choices.focusEntityId.enum, ['', 'room']);
  const current = JSON.parse(scope.messages.at(-1).content).CURRENT;
  assert.equal(current.openingStill, undefined, 'an automatic pre-camera world proposal cannot become current depiction authority');
  assert.equal(scope.messages.some(message => message.content.includes(i.openingStill.text)), false,
    'the later figure and ending in a generated proposal are not offered for firstPicture copying');
  assert.deepEqual(JSON.parse(directorShotScheduleMessages(i, { context })[2].content).CURRENT.openingStill, i.openingStill,
    'the complete automatic proposal remains available in its original physical-preparation role');
  assert.deepEqual(current.cameraChoicesByWindow, [0, 1, 2, 3].map(index => ({ index, eligibleActorIds: [], eligiblePropIds: ['mirror'], focusEntityIds: ['', 'room'] })));
  assert.deepEqual(current.fixedSchedule.opening.actors.a, stationary, 'held world state is retained, not erased to make the picture valid');
  assert.deepEqual(current.sourceCues, i.sourceCues); assert.equal(current.sourceAction, i.sourceAction);
  assert.equal(current.sourcePassage, i.sourcePassage);
  assert.ok(scope.inputTokens <= scope.inputBudget, 'the complete current source and human directions retain existing 8K support');
  assert.match(scope.messages[0].content, /firstPicture and the first camera describe the same opening composition/);
  assert.match(directorShotScheduleMessages(i, { context })[0].content, /automatic world-preparation proposal/);
  assert.deepEqual(JSON.parse(scope.messages[1].content).completeContext, context);
  const picture = supplementalOutput(i); picture.windows.forEach(window => { window.camera.framedActorIds = []; window.camera.focusEntityId = 'room'; });
  validateLocalAiOutput(picture, scope.schema);
  const result = directed(i, picture, { context, schedule });
  assert.deepEqual(result.continuity.start, result.continuity.end); assert.equal(result.continuity.start.actors[0].id, 'a');
  for (const forbidden of ['a', '']) {
    const changed = structuredClone(picture); changed.windows[0].camera.framedActorIds = [forbidden];
    assert.throws(() => validateLocalAiOutput(changed, scope.schema), { code: 'invalid-ai-output' });
    assert.throws(() => directed(i, changed, { context, schedule }), /Frame only distinct participants/);
  }
  const earlyFocus = structuredClone(picture); earlyFocus.windows[0].camera.focusEntityId = 'a';
  assert.throws(() => validateLocalAiOutput(earlyFocus, scope.schema), { code: 'invalid-ai-output' });
  assert.throws(() => directed(i, earlyFocus, { context, schedule }), /Focus the current allocated source/);
  assert.deepEqual({ i, raw, context }, original);
});

test('camera depiction projection preserves current subset setup and complete authored directions without importing a generated ending proposal', () => {
  const i = physicalInput(); i.characterIds.push('b'); i.knownOwnerIds.push('b');
  const hidden = { presence: 'in-scene', position: 'Beside the rear wall', facing: 'Toward the front wall', travel: 'Stationary', pose: 'Hands at sides' };
  i.startingState.actors.push({ id: 'b', ...Object.fromEntries(Object.entries(hidden).filter(([key]) => key !== 'presence')) });
  i.sourceActorActivation = { b: [] };
  i.openingStill = { version: 1, text: 'The second figure smiles at the completed story result beneath pale morning light.' };
  i.newSet = true; i.inheritedStart = false; i.initialActorPlacements = {
    a: { presence: 'in-scene', ...Object.fromEntries(Object.entries(i.startingState.actors[0]).filter(([key]) => key !== 'id')) }, b: structuredClone(hidden) };
  const raw = physicalOutput(i); raw.connection = 'cut'; raw.openingPlacements = structuredClone(i.initialActorPlacements);
  raw.windows.forEach(window => { window.actors.b = performed(hidden); });
  const context = { authority: { style: 'Night light, red reflections, and a sign reading "밤".',
    script: i.openingStill.text + '\nThis exact human-written direction remains available, including its final authored tail.' },
    identities: [{ id: 'a', appearance: 'A green coat.' }, { id: 'b', appearance: 'A gray coat.' }] };
  const before = structuredClone({ i, raw, context }), schedule = normalizeDirectorShotSchedule(raw, i, { context });
  const scope = directorShotTimelineScope(i, { context, schedule, contextTokens: 8192 });
  const current = JSON.parse(scope.messages.at(-1).content).CURRENT;
  assert.equal(current.openingStill, undefined);
  assert.deepEqual(current.cameraChoicesByWindow.map(window => window.eligibleActorIds), [['a'], ['a'], ['a'], ['a']]);
  assert.deepEqual(current.fixedSchedule.opening.actors.b, hidden, 'camera ownership does not erase an established off-camera physical subject');
  assert.deepEqual(current.fixedSchedule.opening.actors.a, schedule.opening.actors.a);
  assert.equal(current.sourcePassage, i.sourcePassage); assert.deepEqual(current.sourceCues, i.sourceCues);
  assert.deepEqual(JSON.parse(scope.messages[1].content).completeContext, context,
    'identical prose that is actually human-authored remains exact authority; no lexical or substring removal is used');
  assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.deepEqual({ i, raw, context }, before);
});

test('camera window choices reveal a pre-existing participant only at its current allocated cue and retain exact physical state', () => {
  const i = physicalInput(); i.sourceActorActivation = { a: [0] };
  const raw = physicalOutput(i); raw.sourceWindows = { 0: 2, 1: 2, 2: 3 };
  const first = { presence: 'in-scene', ...Object.fromEntries(Object.entries(i.startingState.actors[0]).filter(([key]) => key !== 'id')) };
  raw.windows[0].actors.a = performed(first); raw.windows[1].actors.a = performed(first);
  const schedule = normalizeDirectorShotSchedule(raw, i), schema = directorShotTimelineSchema(i, { schedule });
  const current = JSON.parse(directorShotTimelineMessages(i, { schedule }).at(-1).content).CURRENT;
  assert.deepEqual(current.cameraChoicesByWindow.map(window => window.eligibleActorIds), [[], [], ['a'], ['a']]);
  assert.deepEqual(schema.properties.windows.items.properties.camera.properties.framedActorIds.items.enum, ['a'], 'shared grammar is the union, not an invented per-window schema');
  const picture = supplementalOutput(i);
  for (const index of [0, 1]) { picture.windows[index].camera.framedActorIds = []; picture.windows[index].camera.focusEntityId = 'room'; }
  validateLocalAiOutput(picture, schema); directed(i, picture, { schedule });
  const tooEarly = structuredClone(picture); tooEarly.windows[0].camera.framedActorIds = ['a'];
  validateLocalAiOutput(tooEarly, schema);
  assert.throws(() => directed(i, tooEarly, { schedule }), /Frame only distinct participants/, 'per-window normalization still rejects a union-allowed but premature selection');
});

test('camera eligibility carries an entrant from its second-window END and rejects framing or focus before the source onset', () => {
  const i = physicalInput(); i.characterIds.push('b'); i.knownOwnerIds.push('b');
  i.sourceAction = 'A watches the room. B enters through the doorway and stops beside A.';
  i.sourcePassage = i.sourceAction; i.sourceCues = cuesFor(i.sourceAction); i.sourceActorActivation = { b: [1] };
  const first = { presence: 'in-scene', ...Object.fromEntries(Object.entries(i.startingState.actors[0]).filter(([key]) => key !== 'id')) };
  const absent = { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' }, entered = state('in-scene', 'Beside A');
  const schedule = normalizeDirectorShotSchedule({ sourceWindows: { 0: 0, 1: 1 }, dialogueWindows: {}, connection: 'continue',
    windows: [0, 1, 2, 3].map(index => ({ actors: { a: performed(first), b: performed(index ? entered : absent) }, propChanges: {} })) }, i);
  const current = JSON.parse(directorShotTimelineMessages(i, { schedule }).at(-1).content).CURRENT;
  assert.deepEqual(current.cameraChoicesByWindow.map(window => window.eligibleActorIds), [['a'], ['a', 'b'], ['a', 'b'], ['a', 'b']]);
  assert.deepEqual(directorShotTimelineSchema(i, { schedule }).properties.windows.items.properties.camera.properties.focusEntityId.enum, ['', 'a', 'b', 'room']);
  const picture = supplementalOutput(i); picture.windows[0].camera.framedActorIds = ['a'];
  picture.windows[1].camera.focusEntityId = 'b';
  validateLocalAiOutput(picture, directorShotTimelineSchema(i, { schedule })); directed(i, picture, { schedule });
  const framed = structuredClone(picture); framed.windows[0].camera.framedActorIds = ['a', 'b'];
  assert.throws(() => directed(i, framed, { schedule }), /Frame only distinct participants/);
  const focused = structuredClone(picture); focused.windows[0].camera.focusEntityId = 'b';
  assert.throws(() => directed(i, focused, { schedule }), /Focus the current allocated source/);
});

test('a current physically offscreen participant remains eligible for a camera reveal without changing its ledger', () => {
  const i = physicalInput(); i.startingPresence = { a: 'offscreen' };
  i.sourceAction = 'The camera reveals the participant already beside the mirror.';
  i.sourcePassage = i.sourceAction; i.sourceCues = cuesFor(i.sourceAction); i.sourceActorActivation = { a: [0] };
  const original = structuredClone(i), actor = { presence: 'offscreen', ...Object.fromEntries(Object.entries(i.startingState.actors[0]).filter(([key]) => key !== 'id')) };
  const schedule = normalizeDirectorShotSchedule({ sourceWindows: { 0: 0 }, dialogueWindows: {}, connection: 'continue',
    windows: [0, 1, 2, 3].map(() => ({ actors: { a: performed(actor) }, propChanges: {} })) }, i);
  const scope = directorShotTimelineScope(i, { schedule, contextTokens: 8192 });
  assert.deepEqual(JSON.parse(scope.messages.at(-1).content).CURRENT.cameraChoicesByWindow.map(window => window.eligibleActorIds), [['a'], ['a'], ['a'], ['a']]);
  assert.deepEqual(scope.schema.properties.windows.items.properties.camera.properties.framedActorIds.items.enum, ['a']);
  const picture = supplementalOutput(i); validateLocalAiOutput(picture, scope.schema);
  const result = directed(i, picture, { schedule });
  assert.deepEqual(result.continuity.start, i.startingState); assert.deepEqual(result.continuity.end, i.startingState);
  assert.ok(result.timeline.segments.every(window => window.actors.a.endState.presence === 'offscreen'));
  assert.deepEqual(i, original);
});

test('empty physical actor grammar accepts only an empty framing array and retains set focus', () => {
  const i = physicalInput(); i.characterIds = []; i.knownOwnerIds = []; i.startingState.actors = [];
  i.sourceAction = 'The camera moves across the empty room.'; i.sourcePassage = i.sourceAction; i.sourceCues = cuesFor(i.sourceAction);
  const schedule = normalizeDirectorShotSchedule({ sourceWindows: { 0: 0 }, dialogueWindows: {}, connection: 'continue',
    windows: [0, 1, 2, 3].map(() => ({ actors: {}, propChanges: {} })) }, i);
  const schema = directorShotTimelineSchema(i, { schedule }), framing = schema.properties.windows.items.properties.camera.properties.framedActorIds;
  assert.equal(framing.maxItems, 0); assert.deepEqual(framing.items.enum, [''], 'nonempty grammar enum is unreachable with zero items');
  validateLocalAiOutput([], framing);
  for (const invalid of [[''], ['unknown']]) assert.throws(() => validateLocalAiOutput(invalid, framing), { code: 'invalid-ai-output' });
  const picture = supplementalOutput(i); validateLocalAiOutput(picture, schema); directed(i, picture, { schedule });
  assert.deepEqual(schema.properties.windows.items.properties.camera.properties.focusEntityId.enum, ['', 'room']);
});

test('source-owned physical onset performs for different participants and assigned windows, then carries its result to a following speaker', () => {
  for (const participant of [{ id: 'visitor', text: 'The visitor arrives from the path and stops near the table.' },
    { id: 'animal', text: 'The dog pads into the room and sits beside the table.' }]) for (const assignedWindow of [0, 1, 2, 3]) {
    const i = physicalInput(), id = participant.id; i.characterIds.push(id); i.knownOwnerIds.push(id);
    i.sourceAction = 'Light falls across the room. ' + participant.text; i.sourcePassage = i.sourceAction;
    i.sourceCues = cuesFor(i.sourceAction); i.sourceActorActivation = { [id]: [1] };
    const first = { presence: 'in-scene', ...Object.fromEntries(Object.entries(i.startingState.actors[0]).filter(([key]) => key !== 'id')) },
      absent = { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' },
      appeared = { presence: 'offscreen', position: 'Beside the table', facing: 'Toward the doorway', travel: 'settled', pose: 'At rest beside the table' };
    const context = { human: 'Keep this complete human direction exactly. 한글 원문 끝.' };
    const scope = directorShotScheduleScope(i, { context, contextTokens: 8192 });
    assert.match(scope.messages[0].content, /At an absent actor's own cue, perform its source onset and record its actual in-scene\/offscreen END/);
    assert.match(scope.messages[0].content, /Offscreen\/static reveal already exists and needs no entrance/);
    assert.deepEqual(JSON.parse(scope.messages[1].content).completeContext, context);
    const raw = { sourceWindows: { 0: 0, 1: assignedWindow }, dialogueWindows: {}, connection: 'continue',
      windows: [0, 1, 2, 3].map(index => ({ actors: { a: performed(first), [id]: performed(index < assignedWindow ? absent : appeared) }, propChanges: {} })) };
    const source = structuredClone(i), accepted = normalizeDirectorShotSchedule(raw, i, { context });
    assert.deepEqual(accepted.windows[assignedWindow].actors[id], appeared);
    assert.deepEqual(accepted.windows.at(-1).actors[id], appeared);
    const withheld = structuredClone(raw); withheld.windows.forEach(window => { window.actors[id] = performed(absent); });
    assert.throws(() => normalizeDirectorShotSchedule(withheld, i, { context }), /source-owned onset/);
    assert.deepEqual(i, source, 'Input source and exact human context are unchanged by onset execution.');

    const picture = supplementalOutput(i); picture.windows.forEach(window => { window.camera.framedActorIds = ['a']; });
    const result = directed(i, picture, { context, schedule: accepted });
    assert.deepEqual(result.continuity.end.actors.find(actor => actor.id === id), { id, ...Object.fromEntries(Object.entries(appeared).filter(([key]) => key !== 'presence')) });
    const next = { ...structuredClone(i), startingState: result.continuity.end, startingPresence: { a: 'in-scene', [id]: 'offscreen' },
      sourceAction: '', sourcePassage: 'An exact next line.', sourceCues: [], sourceActorActivation: {},
      dialogue: [{ characterId: id, text: 'An exact next line.', delivery: 'From the settled position.' }] };
    const nextRaw = { sourceWindows: {}, dialogueWindows: { 0: 0 }, connection: 'continue',
      windows: [0, 1, 2, 3].map(() => ({ actors: { a: performed(first), [id]: performed(appeared) }, propChanges: {} })) };
    const nextSchedule = normalizeDirectorShotSchedule(nextRaw, next);
    assert.deepEqual(nextSchedule.opening.actors[id], appeared); assert.equal(nextSchedule.windows[0].dialogue[0].text, next.dialogue[0].text);
  }
});

test('an allocated onset can complete a source-owned exit, while static reveals and later-source holds do not require an invented entrance', () => {
  const i = physicalInput(); i.characterIds.push('visitor'); i.knownOwnerIds.push('visitor');
  i.sourceAction = 'The visitor passes through the doorway and out into the courtyard.';
  i.sourcePassage = i.sourceAction; i.sourceCues = cuesFor(i.sourceAction); i.sourceActorActivation = { visitor: [0] };
  const a = { presence: 'in-scene', ...Object.fromEntries(Object.entries(i.startingState.actors[0]).filter(([key]) => key !== 'id')) },
    absent = { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' }, exited = { ...absent, presence: 'exited' };
  const raw = { sourceWindows: { 0: 2 }, dialogueWindows: {}, connection: 'continue',
    windows: [0, 1, 2, 3].map(index => ({ actors: { a: performed(a), visitor: performed(index < 2 ? absent : exited) }, propChanges: {} })) };
  const completed = normalizeDirectorShotSchedule(raw, i);
  assert.equal(completed.windows[2].actors.visitor.presence, 'exited'); assert.equal(completed.windows[3].actors.visitor.presence, 'exited');
  const held = structuredClone(i); held.sourceActorActivation.visitor = [];
  const heldRaw = structuredClone(raw); heldRaw.windows.forEach(window => { window.actors.visitor = performed(absent); });
  const awaiting = normalizeDirectorShotSchedule(heldRaw, held);
  assert.ok(awaiting.windows.every(window => window.actors.visitor.presence === 'not-yet-entered'));
  const staticReveal = structuredClone(i), offscreen = { presence: 'offscreen', position: 'Beside the doorway', facing: 'Toward the table', travel: 'stationary', pose: 'Standing with hands at sides' };
  staticReveal.startingState.actors.push({ id: 'visitor', ...Object.fromEntries(Object.entries(offscreen).filter(([key]) => key !== 'presence')) });
  staticReveal.startingPresence = { a: 'in-scene', visitor: 'offscreen' };
  const staticRaw = structuredClone(raw); staticRaw.windows.forEach(window => { window.actors.visitor = performed(offscreen); });
  const unchanged = normalizeDirectorShotSchedule(staticRaw, staticReveal);
  assert.ok(unchanged.windows.every(window => window.actors.visitor.presence === 'offscreen'));
});

test('compiled actor obligations bind source onset to the actual zero-based END range and reject a one-window-late entry', () => {
  const allocations = [{ before: 0, after: 0, index: 0 }, { before: 1, after: 1, index: 1 },
    { before: 1, after: 0, index: 2 }, { before: 3, after: 0, index: 3 }];
  for (const participant of [{ id: 'visitor', text: 'A distant ethereal figure appears along the shore, walking toward the dock.' },
    { id: 'animal', text: 'The small dog enters from the path and stops beside the table.' }])
    for (const duration of [10, 15]) for (const allocation of allocations) {
      const i = physicalInput(), id = participant.id;
      i.duration = duration; i.characterIds.push(id); i.knownOwnerIds.push(id);
      i.sourceAction = [...Array(allocation.before).fill('Light falls across the fixed set.'), participant.text,
        ...Array(allocation.after).fill('Wind rustles along the path.')].join(' ');
      i.sourcePassage = i.sourceAction; i.sourceCues = cuesFor(i.sourceAction);
      i.sourceActorActivation = { [id]: [allocation.before] };
      i.sourceSequence = i.sourceCues.map(cue => ({ kind: 'cue', index: cue.index })); i.appOwnedSourceTiming = true;
      const context = { human: 'Keep this exact direction and source. 한글 원문 끝.' }, original = structuredClone({ i, context });
      const scope = directorShotScheduleScope(i, { context, contextTokens: 8192 }), current = JSON.parse(scope.messages.at(-1).content).CURRENT;
      const assigned = current.compiledSourceTiming.sourceWindows[allocation.before], ranges = directorShotTimelineRanges(duration);
      assert.equal(assigned, allocation.index);
      assert.deepEqual(current.compiledActorObligations.map(({ actors, ...range }) => range), ranges);
      assert.deepEqual(current.compiledActorObligations.map(window => window.actors[id].phase),
        ranges.map(range => range.index < assigned ? 'preserve-opening' : range.index === assigned ? 'perform-onset' : 'carry-result'));
      const onset = current.compiledActorObligations[assigned].actors[id];
      assert.equal(onset.onsetWindowIndex, assigned); assert.deepEqual(onset.sourceCues, [i.sourceCues[allocation.before]]);
      assert.deepEqual(onset.endPresence, ['in-scene', 'offscreen', 'exited']);
      assert.match(scope.messages[0].content, /same assigned window END contains the completed entry/);
      assert.match(scope.messages[0].content, /each zero-based windows\[index\] and its exact seconds/);
      const a = current.openingActorStates.a, absent = current.openingActorStates[id], appeared = state('in-scene', 'On the path beside the set');
      const raw = { sourceWindows: structuredClone(current.compiledSourceTiming.sourceWindows), dialogueWindows: {}, connection: 'continue',
        windows: ranges.map(range => ({ actors: { a: performed(a), [id]: performed(range.index < assigned ? absent : appeared) }, propChanges: {} })) };
      validateLocalAiOutput(raw, scope.schema);
      const accepted = normalizeDirectorShotSchedule(raw, i, { context });
      assert.deepEqual(accepted.windows[assigned].actors[id], appeared);
      assert.deepEqual(accepted.windows.at(-1).actors[id], appeared);
      const late = structuredClone(raw); late.windows[assigned].actors[id] = performed(absent);
      if (assigned === 0) assert.throws(() => validateLocalAiOutput(late, scope.schema), { code: 'invalid-ai-output' });
      else assert.doesNotThrow(() => validateLocalAiOutput(late, scope.schema), 'Later onsets retain the indexed normalization gate under the shared array-item schema.');
      assert.throws(() => normalizeDirectorShotSchedule(late, i, { context }), error => {
        assert.ok(error.message.includes(`windows[${assigned}] (${ranges[assigned].startSeconds}–${ranges[assigned].endSeconds} seconds)`));
        assert.ok(error.message.includes(`windows[${assigned}].actors.${id} still has not-yet-entered`));
        return true;
      });
      assert.ok(scope.inputTokens <= scope.inputBudget); assert.equal(scope.contextTokens, 8192);
      assert.deepEqual({ i, context }, original);
    }
});

test('an authoritative first-window onset aligns every END presence enum while preserving offscreen and source-completed exit results', () => {
  for (const newSet of [false, true]) for (const presence of ['in-scene', 'offscreen', 'exited']) {
    const event = presence === 'exited'
      ? 'The traveler enters through the gate, crosses the set and leaves along the path.'
      : 'The traveler enters from the path and stops beside the gate.';
    const i = withSourceRoles(roleInput(['Light falls across the fixed set. ', event]), ['established-condition', 'performed-event']);
    const id = 'traveler'; i.characterIds.push(id); i.knownOwnerIds.push(id); i.sourceActorActivation = { [id]: [1] };
    const opening = JSON.parse(directorShotScheduleMessages(i).at(-1).content).CURRENT.openingActorStates;
    if (newSet) {
      i.inheritedStart = false; i.newSet = true; i.initialActorPlacements = structuredClone(opening);
    }
    const context = { human: 'Preserve every unchanged source and human direction. 한글 원문 끝.' }, before = structuredClone({ i, context });
    const scope = directorShotScheduleScope(i, { context, contextTokens: 8192 }), current = JSON.parse(scope.messages.at(-1).content).CURRENT;
    assert.deepEqual(current.compiledSourceTiming.sourceWindows, { 0: 0, 1: 0 }, 'Established conditions consume no entrance slot.');
    assert.equal(current.compiledActorObligations[0].actors[id].onsetWindowIndex, 0);
    assert.deepEqual(scope.schema.properties.windows.items.properties.actors.properties[id].properties.presence.enum,
      ['in-scene', 'offscreen', 'exited']);
    assert.deepEqual(scope.schema.properties.windows.items.properties.actors.properties.a.properties.presence.enum,
      ['in-scene', 'offscreen', 'not-yet-entered', 'exited'], 'Existing physical presence is not a new entrance claim.');
    const result = presence === 'exited' ? { ...current.openingActorStates[id], presence } : state(presence, 'Beside the gate');
    const raw = { sourceWindows: current.compiledSourceTiming.sourceWindows, dialogueWindows: {}, connection: newSet ? 'cut' : 'continue',
      ...(newSet ? { openingPlacements: structuredClone(i.initialActorPlacements) } : {}),
      windows: [0, 1, 2, 3].map(() => ({ actors: { a: performed(current.openingActorStates.a), [id]: performed(result) }, propChanges: {} })) };
    const original = structuredClone(raw);
    validateLocalAiOutput(raw, scope.schema);
    const accepted = normalizeDirectorShotSchedule(raw, i, { context });
    assert.ok(accepted.windows.every(window => window.actors[id].presence === presence));
    for (let index = 0; index < 4; index++) {
      const awaiting = structuredClone(raw); awaiting.windows[index].actors[id] = performed(current.openingActorStates[id]);
      assert.throws(() => validateLocalAiOutput(awaiting, scope.schema), { code: 'invalid-ai-output' });
      assert.throws(() => normalizeDirectorShotSchedule(awaiting, i, { context }), /source-owned onset in windows\[0\]/);
    }
    const uncompiled = structuredClone(i); delete uncompiled.appOwnedSourceTiming;
    assert.ok(directorShotScheduleSchema(uncompiled).properties.windows.items.properties.actors.properties[id].properties.presence.enum.includes('not-yet-entered'));
    if (newSet) {
      const aiOpening = structuredClone(i); delete aiOpening.initialActorPlacements;
      assert.ok(directorShotScheduleSchema(aiOpening).properties.windows.items.properties.actors.properties[id].properties.presence.enum.includes('not-yet-entered'),
        'An AI-owned opening is not treated as authoritative before its response.');
    }
    assert.ok(scope.inputTokens <= scope.inputBudget); assert.equal(scope.contextTokens, 8192);
    assert.deepEqual(raw, original); assert.deepEqual({ i, context }, before);
  }
});

test('an established-condition activation never invents a first-window entrance for an absent participant', () => {
  const i = withSourceRoles(roleInput(['A distant figure already stands beside the gate.']), ['established-condition']);
  const id = 'observer'; i.characterIds.push(id); i.knownOwnerIds.push(id); i.sourceActorActivation = { [id]: [0] };
  const scope = directorShotScheduleScope(i, { contextTokens: 8192 }), current = JSON.parse(scope.messages.at(-1).content).CURRENT;
  assert.ok(current.compiledActorObligations.every(window => window.actors[id].phase === 'preserve-opening'));
  assert.ok(scope.schema.properties.windows.items.properties.actors.properties[id].properties.presence.enum.includes('not-yet-entered'));
  const raw = heldRoleSchedule(i); validateLocalAiOutput(raw, scope.schema);
  assert.ok(normalizeDirectorShotSchedule(raw, i).windows.every(window => window.actors[id].presence === 'not-yet-entered'));
});

test('compiled actor obligations preserve established same-set static reveals and empty-list holds', () => {
  for (const activation of [[1], []]) {
    const i = physicalInput(), id = 'observer', placed = { presence: 'offscreen', ...row('Beside the gate') };
    i.characterIds.push(id); i.knownOwnerIds.push(id);
    i.startingState.actors.push({ id, ...Object.fromEntries(Object.entries(placed).filter(([key]) => key !== 'presence')) });
    i.startingPresence = { a: 'in-scene', [id]: 'offscreen' };
    i.sourceAction = 'Light falls across the set. The view reveals a stationary ethereal figure beside the gate.';
    i.sourcePassage = i.sourceAction; i.sourceCues = cuesFor(i.sourceAction); i.sourceActorActivation = { [id]: activation };
    i.sourceSequence = i.sourceCues.map(cue => ({ kind: 'cue', index: cue.index })); i.appOwnedSourceTiming = true;
    const scope = directorShotScheduleScope(i, { contextTokens: 8192 }), current = JSON.parse(scope.messages.at(-1).content).CURRENT;
    assert.deepEqual(current.compiledActorObligations.map(window => window.actors[id].phase),
      activation.length ? ['preserve-opening', 'preserve-opening', 'perform-source', 'carry-result'] : Array(4).fill('preserve-opening'));
    for (const window of current.compiledActorObligations) {
      assert.equal(window.actors[id].onsetWindowIndex, undefined); assert.equal(window.actors[id].endPresence, undefined);
      if (window.actors[id].phase === 'preserve-opening') assert.equal(window.actors[id].copyOpeningState, true);
    }
    const raw = { sourceWindows: current.compiledSourceTiming.sourceWindows, dialogueWindows: {}, connection: 'continue',
      windows: [0, 1, 2, 3].map(() => ({ actors: { a: performed(current.openingActorStates.a), [id]: performed(placed) }, propChanges: {} })) };
    validateLocalAiOutput(raw, scope.schema); const accepted = normalizeDirectorShotSchedule(raw, i);
    assert.ok(accepted.windows.every(window => window.actors[id].presence === 'offscreen'));
  }
});

test('compiled actor onset obligations permit a source-completed exit and carry its actual result', () => {
  const i = physicalInput(), id = 'traveler'; i.characterIds.push(id); i.knownOwnerIds.push(id);
  i.sourceAction = 'Light falls across the doorway. A traveler passes through the doorway and leaves the set for the courtyard.';
  i.sourcePassage = i.sourceAction; i.sourceCues = cuesFor(i.sourceAction); i.sourceActorActivation = { [id]: [1] };
  i.sourceSequence = i.sourceCues.map(cue => ({ kind: 'cue', index: cue.index })); i.appOwnedSourceTiming = true;
  const scope = directorShotScheduleScope(i, { contextTokens: 8192 }), current = JSON.parse(scope.messages.at(-1).content).CURRENT;
  assert.equal(current.compiledActorObligations[2].actors[id].phase, 'perform-onset');
  assert.ok(current.compiledActorObligations[2].actors[id].endPresence.includes('exited'));
  assert.equal(current.compiledActorObligations[3].actors[id].phase, 'carry-result');
  const absent = current.openingActorStates[id], exited = { ...absent, presence: 'exited' };
  const raw = { sourceWindows: current.compiledSourceTiming.sourceWindows, dialogueWindows: {}, connection: 'continue',
    windows: [0, 1, 2, 3].map(index => ({ actors: { a: performed(current.openingActorStates.a), [id]: performed(index < 2 ? absent : exited) }, propChanges: {} })) };
  validateLocalAiOutput(raw, scope.schema); const accepted = normalizeDirectorShotSchedule(raw, i);
  assert.equal(accepted.windows[2].actors[id].presence, 'exited'); assert.equal(accepted.windows[3].actors[id].presence, 'exited');
});

test('source-owned prop visibility follows actual holder presence without changing custody, existence or unowned placement', () => {
  const i = physicalInput(); i.characterIds.push('b'); i.knownOwnerIds.push('b', 'later'); i.sourceOwnedPropPresence = true;
  i.sourceAction = 'A waits. B enters the room and stops beside A. B places the carried case on the table.';
  i.sourcePassage = i.sourceAction; i.sourceCues = cuesFor(i.sourceAction); i.sourceActorActivation = { b: [1] };
  const carried = { id: 'case', exists: true, location: 'In B right hand', ownerId: 'b', visibility: 'visible' };
  const future = { id: 'pack', exists: true, location: 'On the later holder', ownerId: 'later', visibility: 'visible' };
  const hidden = { id: 'hidden', exists: true, location: 'Inside B coat', ownerId: 'b', visibility: 'hidden' };
  i.startingState.props.push(carried, future, hidden);
  const before = structuredClone(i), a = { presence: 'in-scene', ...Object.fromEntries(Object.entries(i.startingState.actors[0]).filter(([key]) => key !== 'id')) };
  const absent = { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' }, b = state('in-scene', 'Beside A');
  const raw = { sourceWindows: { 0: 0, 1: 1, 2: 2 }, dialogueWindows: {}, connection: 'continue',
    windows: [0, 1, 2, 3].map(index => ({ actors: { a: performed(a), b: performed(index ? b : absent) },
      propChanges: { case: { ownerId: index >= 2 ? '' : 'b', location: index >= 2 ? 'On the table' : carried.location, visibility: 'visible' },
        pack: { visibility: 'visible' } } })) };
  const original = structuredClone(raw), schedule = normalizeDirectorShotSchedule(raw, i);
  for (const prop of [carried, future]) assert.deepEqual(schedule.opening.props.find(row => row.id === prop.id), { ...prop, visibility: 'offscreen' });
  assert.deepEqual(schedule.opening.props.find(row => row.id === 'hidden'), hidden, 'explicit concealment is preserved');
  assert.equal(schedule.windows[0].propChanges.case.visibility, 'offscreen');
  assert.equal(schedule.windows[1].propChanges.case.visibility, 'visible', 'actual entry permits its carried object to appear');
  assert.deepEqual(schedule.windows[2].propChanges.case, { ownerId: '', location: 'On the table', visibility: 'visible' }, 'placing an unowned object remains the actual source result');
  assert.ok(schedule.windows.every(window => window.propChanges.pack.visibility === 'offscreen'));
  const picture = supplementalOutput(i); picture.windows[0].camera.framedActorIds = ['a'];
  const result = directed(i, picture, { schedule });
  assert.equal(result.continuity.start.props.find(prop => prop.id === 'case').visibility, 'offscreen');
  assert.equal(result.continuity.end.props.find(prop => prop.id === 'case').ownerId, '');
  assert.equal(result.continuity.end.props.find(prop => prop.id === 'case').location, 'On the table');
  assert.equal(result.continuity.end.props.find(prop => prop.id === 'pack').visibility, 'offscreen');
  assert.deepEqual(raw, original); assert.deepEqual(i, before, 'source and authored registry values are retained exactly');
  const manual = structuredClone(i); delete manual.sourceOwnedPropPresence;
  const authored = normalizeDirectorShotSchedule(raw, manual);
  assert.deepEqual(authored.opening.props, manual.startingState.props, 'unowned/manual contract values are never automatically reinterpreted');
  assert.equal(authored.windows[0].propChanges.case.visibility, 'visible');
});

test('physical scheduling owns actual entry, speech presence and prop custody before visual direction', () => {
  const i = input(); i.physicalSchedule = true;
  const initialA = { presence: 'in-scene', ...row() }, absentB = { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' };
  const enteredB = state('in-scene', 'Beside A'), holdingA = { ...initialA, pose: 'Standing with the cream letter in right hand' };
  const raw = { dialogueWindows: { 0: 1 }, connection: 'continue', windows: [
    { actors: { a: performed(initialA), b: performed(absentB) }, propChanges: {} },
    { actors: { a: performed(initialA), b: performed(enteredB) }, propChanges: {} },
    { actors: { a: performed(holdingA), b: performed(enteredB) }, propChanges: { letter: { ownerId: 'a', location: 'In A right hand' } } },
    { actors: { a: performed({ ...holdingA, facing: 'Toward the open door' }), b: performed({ ...enteredB, facing: 'Toward the open door' }) }, propChanges: {} },
  ] };
  validateLocalAiOutput(raw, directorShotScheduleSchema(i));
  const accepted = normalizeDirectorShotSchedule(raw, i), picture = supplementalOutput(i);
  picture.windows[0].camera.framedActorIds = ['a'];
  const result = directed(i, picture, { schedule: accepted });
  assert.equal(result.timeline.opening.actors.b.presence, 'not-yet-entered');
  assert.equal(result.timeline.segments[0].actors.b.endState.presence, 'not-yet-entered');
  assert.equal(result.timeline.segments[1].actors.b.endState.presence, 'in-scene');
  assert.equal(result.continuity.end.props[0].ownerId, 'a');
  assert.equal(result.continuity.end.props[0].location, 'In A right hand');
  assert.equal(result.continuity.end.actors[0].pose, holdingA.pose);
  assert.equal(directorShotTimelinePrompt(result.timeline).split(i.dialogue[0].text).length - 1, 1);
  const missingSpeaker = structuredClone(raw); missingSpeaker.windows[1].actors.b = performed(absentB);
  assert.throws(() => normalizeDirectorShotSchedule(missingSpeaker, i), /actual speaker/);
  for (const mutate of [value => { value.windows[2].propChanges.unknown = { ownerId: 'a' }; },
    value => { value.windows[2].propChanges.letter.ownerId = 'unknown'; }, value => { value.windows[2].propChanges.letter = {}; }]) {
    const changed = structuredClone(raw); mutate(changed);
    assert.throws(() => normalizeDirectorShotSchedule(changed, i), { retryableOutput: true });
  }
});

test('two-call physical budgets reflect cast and props while honest8K preflight retains every exact source and human fact', () => {
  const single = physicalInput(), cast = structuredClone(single);
  cast.characterIds.push('b'); cast.startingState.actors.push({ ...cast.startingState.actors[0], id: 'b' });
  const object = structuredClone(single); object.startingState.props.push({ id: 'table', exists: true, location: 'Left wall', ownerId: '', visibility: 'visible' });
  assert.ok(directorShotScheduleOutputBudget(cast) > directorShotScheduleOutputBudget(single));
  assert.ok(directorShotScheduleOutputBudget(object) > directorShotScheduleOutputBudget(single));
  assert.ok(directorShotTimelineOutputBudget(cast) >= directorShotTimelineOutputBudget(single),
    'picture output measures only camera/sound and framing IDs; its minimum can cover both small casts without invented performance output');
  const context = { fullHumanIdea: 'Keep this exact request.', fullHumanScript: 'Original complete source with "quotes" and\n한국어.' };
  const first = directorShotScheduleScope(single, { context, contextTokens: 8192 });
  assert.ok(first.inputTokens <= first.inputBudget);
  const accepted = normalizeDirectorShotSchedule(physicalOutput(single), single, { context });
  const second = directorShotTimelineScope(single, { context, contextTokens: 8192, schedule: accepted });
  assert.ok(second.inputTokens <= second.inputBudget);
  assert.deepEqual(JSON.parse(first.messages[1].content).completeContext, context);
  assert.equal(JSON.parse(first.messages[2].content).CURRENT.sourceAction, single.sourceAction);
  assert.deepEqual(JSON.parse(second.messages[1].content).completeContext, context);
  const oversized = { fullHumanIdea: '모든 원문과 물리 상태를 그대로 보존합니다. '.repeat(400) }, before = structuredClone(oversized);
  assert.throws(() => directorShotScheduleScope(single, { context: oversized, contextTokens: 8192 }), error =>
    error.code === 'director_shot_timeline_context_too_large' && /Nothing was truncated/.test(error.message));
  assert.deepEqual(oversized, before);
  assert.throws(() => directorShotTimelineScope(single, { context, contextTokens: 8192 }), /Accept the complete source timing/);
});

test('a source-only schedule fixes complete cue and speech arrays before detailed simultaneous direction', () => {
  const i = input(); i.sourceAction = 'B enters and stops. B speaks. The room fades to black as a distant clock chimes.';
  i.sourcePassage = i.sourceAction; i.sourceCues = cuesFor(i.sourceAction);
  i.sourcePictureTreatment = { kind: 'fade-to-black', evidence: i.sourceCues.at(-1).text.trim() };
  const context = { human: 'Complete "human" direction\n한글 preserved.', script: i.sourcePassage }, correction = 'Keep the ordered source schedule.';
  const rawSchedule = { sourceWindows: { 0: 0, 1: 1, 2: 3 }, dialogueWindows: { 0: 1 } };
  const allocation = directorShotScheduleScope(i, { context, correction });
  assert.equal(allocation.maxTokens, 600); assert.deepEqual(allocation.schema, directorShotScheduleSchema(i));
  assert.deepEqual(allocation.messages, directorShotScheduleMessages(i, { context, correction }));
  validateLocalAiOutput(rawSchedule, allocation.schema);
  const schedule = normalizeDirectorShotSchedule(rawSchedule, i, { context }), saved = structuredClone(schedule);
  const detail = directorShotTimelineScope(i, { context, schedule });
  assert.equal(detail.maxTokens, 3200); assert.equal(detail.schema.properties.sourceWindows, undefined);
  assert.equal(detail.schema.properties.dialogueWindows, undefined);
  assert.deepEqual(JSON.parse(detail.messages[2].content).CURRENT.fixedSchedule.windows, schedule.windows);
  assert.deepEqual(JSON.parse(detail.messages[1].content).completeContext, context);
  assert.doesNotMatch(detail.messages[0].content, /dialogueWindows assigns/);
  const raw = output(i); delete raw.dialogueWindows;
  for (const window of raw.windows) delete window.camera.endPicture;
  validateLocalAiOutput(raw, detail.schema);
  const result = directed(i, raw, { context, schedule });
  assert.deepEqual(result.timeline.segments.map(s => s.sourceCues), schedule.windows.map(s => s.sourceCues));
  assert.deepEqual(result.timeline.segments.map(s => s.dialogue), schedule.windows.map(s => s.dialogue));
  assert.deepEqual(result.timeline.segments.map(s => s.camera.endPicture), ['scene', 'scene', 'scene', 'black']);
  const prompt = directorShotTimelinePrompt(result.timeline);
  assert.equal(prompt.split(i.sourceCues[2].text).length - 1, 1);
  assert.ok(prompt.indexOf('[8-10s]') < prompt.indexOf(i.sourceCues[2].text));
  assert.deepEqual(schedule, saved); assert.equal(Object.hasOwn(result.timeline, 'passed'), false);
  const echo = structuredClone(raw); echo.dialogueWindows = { 0: 0 };
  assert.throws(() => validateLocalAiOutput(echo, detail.schema), { code: 'invalid-ai-output' });
  assert.throws(() => directed(i, echo, { context, schedule }), { retryableOutput: true });
});

test('schedule maps cannot repeat, omit, reorder or move source closing ahead of its final window', () => {
  const i = input(); i.dialogue.push({ characterId: 'a', text: 'An intentional second reply.', delivery: 'Calmly.' });
  i.sourceAction = 'B enters. A replies. The room fades to black.'; i.sourceCues = cuesFor(i.sourceAction);
  i.sourcePictureTreatment = { kind: 'fade-to-black', evidence: i.sourceCues.at(-1).text.trim() };
  const raw = { sourceWindows: { 0: 0, 1: 1, 2: 3 }, dialogueWindows: { 0: 1, 1: 2 } };
  for (const mutate of [v => delete v.sourceWindows[1], v => { v.sourceWindows[2] = 2; },
    v => { v.sourceWindows[0] = 2; }, v => { v.dialogueWindows[1] = 0; }, v => { v.dialogueWindows[2] = 3; }]) {
    const changed = structuredClone(raw); mutate(changed);
    assert.throws(() => normalizeDirectorShotSchedule(changed, i), { statusCode: 422, retryableOutput: true });
  }
  const silent = { ...i, sourceCues: [], dialogue: [] };
  assert.deepEqual(normalizeDirectorShotSchedule({ sourceWindows: {}, dialogueWindows: {} }, silent).windows.map(s => s.dialogue), [[], [], [], []]);
});

test('schedule retry explains the exact reversed cue keys without rewriting a rejected allocation', () => {
  const i = input(); i.dialogue = [];
  i.sourceAction = 'The room opens into view. A waits beside the table. A turns toward the doorway. Daylight falls across the floor.';
  i.sourcePassage = i.sourceAction; i.sourceCues = cuesFor(i.sourceAction);
  const rejected = { sourceWindows: { 0: 0, 1: 2, 2: 3, 3: 1 }, dialogueWindows: {} }, before = structuredClone(rejected);
  let correction;
  assert.throws(() => normalizeDirectorShotSchedule(rejected, i), error => {
    correction = error.message;
    return error.retryableOutput === true && error.message.includes('sourceWindows["3"] = 1')
      && error.message.includes('sourceWindows["2"] = 3') && error.message.includes('share one window');
  });
  assert.deepEqual(rejected, before);
  const request = directorShotScheduleMessages(i, { correction });
  assert.equal(JSON.parse(request[1].content).correction, correction);
  const accepted = normalizeDirectorShotSchedule({ sourceWindows: { 0: 0, 1: 2, 2: 3, 3: 3 }, dialogueWindows: {} }, i);
  assert.deepEqual(accepted.windows.flatMap(window => window.sourceCues), i.sourceCues);
  assert.deepEqual(i.sourceCues.map(cue => cue.text).join(''), i.sourceAction);
});

test('accepted scheduling is exact to complete source, inherited facts and human context; modified schedules cannot direct', () => {
  const i = input(), context = { manual: 'Keep the whole manual source.' };
  const schedule = normalizeDirectorShotSchedule({ dialogueWindows: { 0: 1 } }, i, { context });
  for (const changed of [{ ...i, sourceAction: i.sourceAction + ' Human edit.' },
    { ...i, startingState: { ...i.startingState, actors: [{ ...i.startingState.actors[0], pose: 'New whole pose.' }] } }])
    assert.throws(() => directorShotTimelineScope(changed, { context, schedule }), /complete current source/);
  assert.throws(() => directorShotTimelineScope(i, { context: { manual: 'Changed human request.' }, schedule }), /complete current source/);
  for (const mutate of [v => { v.dialogueWindows[0] = 2; }, v => { v.windows[1].dialogue[0].text = 'Changed source words.'; }]) {
    const changed = structuredClone(schedule); mutate(changed);
    assert.throws(() => directorShotTimelineScope(i, { context, schedule: changed }), /complete current source/);
  }
  const raw = output(i); delete raw.dialogueWindows;
  for (const window of raw.windows) window.actors.b.placementChanges = state('not-yet-entered', 'Outside the door');
  raw.windows.forEach(w => { w.camera.framedActorIds = ['a']; });
  assert.throws(() => directed(i, raw, { context, schedule }), /actual speaker/);
});

test('source-sequence allocation rejects individually ordered cue/speech maps that reverse their combined screenplay order', () => {
  const i = input(); i.sourceAction = 'A steps back. B lowers the gaze.'; i.sourcePassage = i.sourceAction;
  i.sourceCues = cuesFor(i.sourceAction); i.dialogue = [{ characterId: 'a', text: 'Why?', delivery: 'Whispering.' }, { characterId: 'b', text: 'Because.', delivery: 'Quietly.' }];
  i.sourceSequence = [{ kind: 'cue', index: 0 }, { kind: 'dialogue', index: 0 }, { kind: 'cue', index: 1 }, { kind: 'dialogue', index: 1 }];
  const bad = { sourceWindows: { 0: 2, 1: 3 }, dialogueWindows: { 0: 0, 1: 1 } };
  validateLocalAiOutput(bad, directorShotScheduleSchema(i));
  assert.throws(() => normalizeDirectorShotSchedule(bad, i), /interleaved sourceSequence/);
  const accepted = normalizeDirectorShotSchedule({ sourceWindows: { 0: 0, 1: 1 }, dialogueWindows: { 0: 1, 1: 1 } }, i);
  assert.deepEqual(accepted.windows[1].sourceSequence, i.sourceSequence.slice(1));
  const raw = output(i); delete raw.dialogueWindows;
  const result = directed(i, raw, { schedule: accepted });
  assert.deepEqual(result.timeline.sourceSequence, i.sourceSequence);
  assert.deepEqual(result.timeline.segments[1].sourceSequence, i.sourceSequence.slice(1));
  assert.deepEqual(result.timeline.segments.flatMap(segment => segment.sourceSequence), i.sourceSequence);
  const native = directorShotTimelinePrompt(result.timeline);
  assert.ok(native.indexOf('says: Why?') < native.indexOf('Source cue: ' + i.sourceCues[1].text));
  assert.ok(native.indexOf('Source cue: ' + i.sourceCues[1].text) < native.indexOf('says: Because.'));
  for (const exact of [...i.sourceCues.map(cue => 'Source cue: ' + cue.text), ...i.dialogue.map(line => 'says: ' + line.text)])
    assert.equal(native.split(exact).length - 1, 1);
  const mute = directorShotTimelinePrompt(result.timeline, { noSpeech: true });
  assert.doesNotMatch(mute, /says: /); assert.ok(mute.includes(i.sourceCues[1].text));
  assert.deepEqual(JSON.parse(directorShotScheduleMessages(i)[2].content).CURRENT.sourceSequence, i.sourceSequence);
  assert.deepEqual(JSON.parse(directorShotTimelineMessages(i, { schedule: accepted })[2].content).CURRENT.fixedSchedule.windows, accepted.windows);
  assert.equal(directorShotTimelineCurrent(result.timeline, i), true);
  const differentOrder = { ...i, sourceSequence: [{ kind: 'cue', index: 0 }, { kind: 'cue', index: 1 }, { kind: 'dialogue', index: 0 }, { kind: 'dialogue', index: 1 }] };
  assert.equal(directorShotTimelineCurrent(result.timeline, differentOrder), false);
  assert.throws(() => directorShotTimelineScope(differentOrder, { schedule: accepted }), /complete current source/);
});

test('mixed-source retry identifies the exact conflicting cue/speech keys and windows without rewriting source or rejected allocations', () => {
  const i = input(); i.sourceAction = 'A steps toward the open window. A stops beside the sill.'; i.sourcePassage = i.sourceAction;
  i.sourceCues = cuesFor(i.sourceAction); i.dialogue = [{ characterId: '', text: 'The exact narration stays here. 원문 그대로.', delivery: 'V.O.' }];
  for (const example of [
    { sequence: [{ kind: 'cue', index: 0 }, { kind: 'cue', index: 1 }, { kind: 'dialogue', index: 0 }],
      bad: { sourceWindows: { 0: 0, 1: 2 }, dialogueWindows: { 0: 0 } }, current: 'sourceSequence[2] dialogueWindows["0"] = 0', prior: 'sourceSequence[1] sourceWindows["1"] = 2',
      fixed: { sourceWindows: { 0: 0, 1: 2 }, dialogueWindows: { 0: 2 } } },
    { sequence: [{ kind: 'cue', index: 0 }, { kind: 'dialogue', index: 0 }, { kind: 'cue', index: 1 }],
      bad: { sourceWindows: { 0: 0, 1: 1 }, dialogueWindows: { 0: 2 } }, current: 'sourceSequence[2] sourceWindows["1"] = 1', prior: 'sourceSequence[1] dialogueWindows["0"] = 2',
      fixed: { sourceWindows: { 0: 0, 1: 2 }, dialogueWindows: { 0: 2 } } },
  ]) {
    i.sourceSequence = structuredClone(example.sequence);
    const before = structuredClone({ i, bad: example.bad }); let correction;
    validateLocalAiOutput(example.bad, directorShotScheduleSchema(i));
    assert.throws(() => normalizeDirectorShotSchedule(example.bad, i), error => {
      correction = error.message;
      return error.retryableOutput === true && correction.includes(example.current) && correction.includes(example.prior)
        && correction.includes('may share one window') && correction.includes('change only its window allocation');
    });
    const messages = directorShotScheduleMessages(i, { correction });
    assert.equal(JSON.parse(messages[1].content).correction, correction);
    assert.deepEqual(JSON.parse(messages[2].content).CURRENT.sourceSequence, example.sequence);
    assert.deepEqual({ i, bad: example.bad }, before, 'diagnostics do not sort, fabricate or change any allocated/source text');
    const accepted = normalizeDirectorShotSchedule(example.fixed, i);
    assert.deepEqual(accepted.windows.flatMap(window => window.sourceSequence), example.sequence);
    assert.deepEqual(accepted.windows.flatMap(window => window.dialogue).map(line => line.text), i.dialogue.map(line => line.text));
    assert.equal(accepted.windows.flatMap(window => window.sourceCues).map(cue => cue.text).join(''), i.sourceAction);
  }
});

test('source-sequence input must contain each known cue/line exactly once without altering within-kind written order', () => {
  const i = input(); i.sourceCues = cuesFor(i.sourceAction);
  const complete = [...i.sourceCues.map(cue => ({ kind: 'cue', index: cue.index })), { kind: 'dialogue', index: 0 }];
  for (const sequence of [complete.slice(1), [...complete, complete[0]], complete.map((item, index) => index ? item : { kind: 'cue', index: 999 }),
    [complete[1], complete[0], ...complete.slice(2)], complete.map((item, index) => index ? item : { ...item, fabricated: true })])
    assert.throws(() => directorShotScheduleSchema({ ...i, sourceSequence: sequence }), { statusCode: 400 });
});

test('four exact app-owned contiguous windows cover the supported duration without echoed model timestamps', () => {
  assert.deepEqual(directorShotTimelineRanges(10), [
    { index: 0, startSeconds: 0, endSeconds: 2 }, { index: 1, startSeconds: 2, endSeconds: 5 },
    { index: 2, startSeconds: 5, endSeconds: 8 }, { index: 3, startSeconds: 8, endSeconds: 10 },
  ]);
  for (const duration of [4, 8.125, 8.1234, 15]) {
    const ranges = directorShotTimelineRanges(duration); assert.equal(ranges[0].startSeconds, 0); assert.equal(ranges.at(-1).endSeconds, duration);
    ranges.slice(1).forEach((range, index) => assert.equal(range.startSeconds, ranges[index].endSeconds));
  }
  assert.deepEqual(DIRECTOR_TIMELINE_CAMERA_CHOICES, directorCameraChoices);
  assert.equal(directorShotTimelineSchema(input()).properties.windows.items.properties.startSeconds, undefined);
  for (const duration of [0, 3.9, 15.01, Infinity]) assert.throws(() => directorShotTimelineRanges(duration));
});

test('four simultaneous identities fit a compact native timeline without clipping full source or repeating unchanged body ledgers', () => {
  const i = input(); i.characterIds = ['a', 'b', 'c', 'd']; i.knownOwnerIds.push('c', 'd');
  i.startingState.actors.push({ id: 'c', ...row('By the window') }, { id: 'd', ...row('Beside the door') });
  const raw = output(i);
  for (const window of raw.windows) {
    window.actors.c = { performance: 'Watches the current exchange quietly.', placementChanges: state('in-scene', 'Beside the table') };
    window.actors.d = { performance: 'Waits beside the doorway.', placementChanges: state('in-scene', 'Beside the doorway') };
    window.camera.framedActorIds.push('c', 'd');
  }
  const scope = directorShotTimelineScope(i), result = directed(i, raw), prompt = directorShotTimelinePrompt(result.timeline, { sourceAction: i.sourceAction, dialogue: i.dialogue });
  validateLocalAiOutput(raw, scope.schema);
  assert.equal(scope.maxTokens, 3200); assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.equal(result.continuity.end.actors.length, 4);
  assert.ok(prompt.split(/\s+/).length < 600); assert.ok(prompt.includes(i.sourceAction));
  assert.ok(prompt.includes(i.dialogue[0].text));
  for (const segment of result.timeline.segments) assert.deepEqual(Object.keys(segment.actors), ['a', 'b', 'c', 'd']);
});

test('the generated transport schema excludes JSON delimiter text while exact human source speech keeps its quotes and Unicode', () => {
  const i = input(), schema = directorShotTimelineSchema(i), raw = output(i);
  for (const invalid of ['Looks toward "future story".', 'Ends with a backslash\\', 'An embedded\nnewline']) {
    const changed = structuredClone(raw); changed.windows[0].actors.a.performance = invalid;
    assert.throws(() => validateLocalAiOutput(changed, schema), { code: 'invalid-ai-output' });
    assert.throws(() => directed(i, changed), { retryableOutput: true });
  }
  assert.ok(JSON.parse(directorShotTimelineMessages(i)[2].content).CURRENT.dialogue[0].text.includes('"네."'));
});

test('timed arrival, speech and pickup derive physical consequences while inherited START stays byte-exact', () => {
  const i = input(), before = structuredClone(i), raw = output(i), original = structuredClone(raw), result = directed(i, raw);
  validateLocalAiOutput(raw, directorShotTimelineSchema(i));
  assert.equal(Object.hasOwn(directorShotTimelineSchema(i).properties, 'openingPlacements'), false);
  assert.deepEqual(result.continuity.start, i.startingState);
  assert.equal(result.timeline.opening.actors.b.presence, 'not-yet-entered');
  assert.deepEqual(result.continuity.end.actors.map(actor => actor.id), ['a', 'b']);
  assert.equal(result.continuity.end.actors[1].travel, 'none', 'the endpoint is settled after arrival, independently from the timed entering action');
  assert.equal(result.continuity.end.props[0].ownerId, 'a'); assert.equal(result.continuity.end.props[0].location, 'In the right hand');
  assert.deepEqual(result.timeline.segments[1].dialogue, [{ index: 0, ...i.dialogue[0] }]);
  assert.deepEqual(result.dialogue, i.dialogue); assert.deepEqual(result.camera.frameCast, { startIds: ['a'], endIds: ['a', 'b'] });
  assert.equal(result.sound.effects, 'A clock chimes.'); assert.deepEqual(i, before); assert.deepEqual(raw, original);
});

test('first/new-set opening is a complete keyed placement contract and later entry remains absent from START', () => {
  const i = input(); i.newSet = true; i.inheritedStart = false; i.startingState.actors = [];
  const raw = output(i);
  validateLocalAiOutput(raw, directorShotTimelineSchema(i)); const result = directed(i, raw);
  assert.deepEqual(result.continuity.start.actors.map(actor => actor.id), ['a']); assert.deepEqual(result.camera.frameCast.startIds, ['a']);
  assert.equal(result.connection, 'cut'); assert.equal(result.timeline.opening.actors.b.presence, 'not-yet-entered');
  const missing = structuredClone(raw); delete missing.openingPlacements.b;
  assert.throws(() => directed(i, missing), { statusCode: 422, retryableOutput: true });
});

test('same-set explicit human cut remains possible and exact source connection/camera movement are bound', () => {
  const i = input(), raw = output(i); raw.connection = 'cut'; assert.equal(directed(i, raw).connection, 'cut');
  i.sourceConnection = 'cut'; i.sourceCamera = { movement: 'slow-push-in', sourceEvidence: 'The camera slowly zooms in.' };
  raw.windows.forEach(window => { window.camera.movement = 'slow-push-in'; });
  assert.deepEqual(directorShotTimelineSchema(i).properties.connection.enum, ['cut']);
  assert.deepEqual(directorShotTimelineSchema(i).properties.windows.items.properties.camera.properties.movement.enum, ['slow-push-in']);
  assert.equal(directed(i, raw).camera.movement, 'slow-push-in');
  raw.windows[2].camera.movement = 'slow-pull-out'; assert.throws(() => directed(i, raw), { retryableOutput: true });
});

test('every carried and current participant has simultaneous direction while incomplete new placements cannot be accepted', () => {
  for (const mutate of [raw => { delete raw.windows[0].actors.b; }, raw => { raw.windows[0].actors.ghost = raw.windows[0].actors.b; },
    raw => { delete raw.windows[0].actors.b.placementChanges.travel; }, raw => { raw.windows[0].actors.b.placementChanges.pose = ''; },
    raw => { raw.windows[0].actors.a.performance = ''; }, raw => { raw.windows.pop(); }]) {
    const raw = output(); mutate(raw); assert.throws(() => directed(input(), raw), { statusCode: 422, retryableOutput: true });
  }
});

test('unchanged authored placement is inherited in full, including a long literal fact that is not model output', () => {
  const i = input(); i.startingState.actors[0].pose = 'Whole authored pose with "quoted" detail: ' + 'Keep the exact inherited physical fact. '.repeat(30);
  const raw = output(i), schema = directorShotTimelineSchema(i);
  const poseSchema = schema.properties.windows.items.properties.actors.properties.a.properties.placementChanges.properties.pose;
  assert.deepEqual(poseSchema.oneOf[1].enum, [i.startingState.actors[0].pose]);
  validateLocalAiOutput(raw, schema);
  const result = directed(i, raw); assert.equal(result.continuity.end.actors[0].pose, i.startingState.actors[0].pose);
  assert.ok(directorShotTimelinePrompt(result.timeline).includes(i.startingState.actors[0].pose));
  const edited = structuredClone(raw); edited.windows[1].actors.a.placementChanges.pose += ' altered';
  assert.throws(() => validateLocalAiOutput(edited, schema), { code: 'invalid-ai-output' });
  assert.throws(() => directed(i, edited), { retryableOutput: true });
});

test('camera-only complete snapshots retain the preceding step-back consequence through changing crops', () => {
  const i = input(); i.characterIds = ['a']; i.dialogue = [];
  i.startingState.actors[0] = { id: 'a', position: 'slightly behind center stage', facing: 'Toward the other participant', travel: 'stationary', pose: 'shocked' };
  i.sourceAction = 'The camera slowly zooms in on the face. The room fades to black as a distant clock chimes.';
  i.sourcePassage = i.sourceAction; i.sourceCamera = { movement: 'slow-push-in' };
  const raw = output(i), before = structuredClone(i.startingState);
  for (const [index, window] of raw.windows.entries()) {
    delete window.actors.b;
    window.actors.a.performance = 'Remains at the settled position, absorbing the revelation.';
    window.camera = { ...camera(index === 3 ? [] : ['a']), movement: 'slow-push-in', shotSize: index < 2 ? 'medium' : 'close-up',
      viewInstruction: 'Move the view closer while retaining the scene placement.', endPicture: index === 3 ? 'black' : 'scene' };
    window.propChanges = {};
  }
  validateLocalAiOutput(raw, directorShotTimelineSchema(i)); const result = directed(i, raw);
  assert.deepEqual(result.continuity.start, before); assert.deepEqual(result.continuity.end, before);
  for (const segment of result.timeline.segments) assert.deepEqual(segment.actors.a.endState,
    { presence: 'in-scene', ...Object.fromEntries(Object.entries(before.actors[0]).filter(([key]) => key !== 'id')) });
  assert.deepEqual(result.camera.frameCast.endIds, []);
  const prompt = directorShotTimelinePrompt(result.timeline, { sourceAction: i.sourceAction });
  assert.equal(prompt.split('position=slightly behind center stage').length - 1, 1);
  assert.doesNotMatch(prompt, /position=center stage/);
});

test('complete snapshots after entry preserve settled action consequences without omitted fields', () => {
  const i = input(), raw = output(i);
  for (const window of raw.windows.slice(2)) window.actors.b = { performance: 'Turns toward the open window.',
    placementChanges: { ...state('in-scene', 'Beside A'), facing: 'Toward the open window' } };
  validateLocalAiOutput(raw, directorShotTimelineSchema(i)); const result = directed(i, raw);
  assert.equal(result.timeline.segments[0].actors.b.endState.position, 'Beside A');
  assert.equal(result.timeline.segments[1].actors.b.endState.position, 'Beside A');
  assert.deepEqual(result.timeline.segments[2].actors.b.endState, { ...state('in-scene', 'Beside A'), facing: 'Toward the open window' });
  assert.deepEqual(result.timeline.segments[3].actors.b.endState, result.timeline.segments[2].actors.b.endState);
  assert.equal(result.continuity.end.actors[1].facing, 'Toward the open window');
  const actorSchema = directorShotTimelineSchema(i).properties.windows.items.properties.actors.properties.b;
  assert.equal(actorSchema.properties.placement, undefined);
  assert.deepEqual(actorSchema.properties.placementChanges.required, ['presence', 'position', 'facing', 'travel', 'pose']);
  assert.equal(actorSchema.properties.endState, undefined); assert.equal(actorSchema.oneOf, undefined);
});

test('camera direction requests complete compact clauses and audible layers while preserving explicit source and human audiovisual authority', () => {
  for (const i of [input(), physicalInput()]) {
    i.sourcePassage += '\n\nThe violet light glows steadily while a clear glass-like chime sounds.\n원문 끝.';
    const context = { humanDirections: { script: 'Let the violet glow sing with a clear glass-like chime.\nKeep this intentionally stylized sound and the steady visible glow. 한글 끝.',
      style: 'Keep the complete visual and audible pairing.' } };
    const before = structuredClone({ i, context });
    const schedule = i.physicalSchedule ? normalizeDirectorShotSchedule(physicalOutput(i), i, { context }) : undefined;
    const scope = directorShotTimelineScope(i, { context, schedule, contextTokens: 8192 }), instructions = scope.messages[0].content;
    assert.match(instructions, /Generated text uses complete compact clauses below capacity/);
    if (i.physicalSchedule) {
      assert.match(instructions, /Camera selects only shotSize, angle, movement, focusEntityId, framedActorIds/);
      assert.doesNotMatch(instructions, /camera\.viewInstruction/);
    } else {
      assert.match(instructions, /viewInstruction and typed camera\/framed IDs describe that same crop/);
    }
    assert.match(instructions, /Sound fields supply additional audible ambience\/effects\/score/);
    assert.match(instructions, /visual detail belongs to source\/camera/);
    assert.match(instructions, /Empty\/none retains source audio/);
    assert.match(instructions, /Preserve explicit human\/source audio, including stylized effects and their visual directions/);
    assert.deepEqual(JSON.parse(scope.messages[1].content).completeContext, context);
    assert.equal(JSON.parse(scope.messages.at(-1).content).CURRENT.sourcePassage, i.sourcePassage);
    const fields = scope.schema.properties.windows.items.properties;
    if (i.physicalSchedule) {
      assert.equal(fields.camera.properties.viewInstruction, undefined);
      assert.equal(fields.camera.required.includes('viewInstruction'), false);
      assert.equal(fields.actors, undefined, 'physical picture/sound cannot add an action after its physical result was fixed');
      const performance = directorShotScheduleSchema(i).properties.windows.items.properties.actors.properties.a.properties.performance;
      assert.equal(performance.maxLength, 140);
      assert.equal(performance.minLength, undefined, 'The source-owned behavior can keep supplemental reaction empty.');
      assert.match(performance.description, /authored together with its resulting END and object changes/);
    } else {
      assert.equal(fields.camera.properties.viewInstruction.maxLength, 120);
      assert.match(fields.camera.properties.viewInstruction.description, /Compact complete clause for useful framing\/spatial intent/);
      assert.match(fields.camera.properties.viewInstruction.description, /typed camera and exact source supply the rest/);
      assert.match(fields.camera.properties.viewInstruction.description, /Match the reached END crop and pictured IDs/);
      const performance = fields.actors.properties.a.properties.performance;
      assert.equal(performance.maxLength, 140);
      assert.equal(performance.minLength, 1, 'Direct physical authorship retains its existing required performance.');
    }
    assert.equal(fields.sound.properties.ambience.maxLength, 100);
    assert.equal(fields.sound.properties.effects.maxLength, 100);
    assert.equal(fields.sound.properties.music.maxLength, 80);
    assert.equal(scope.maxTokens, directorShotTimelineOutputBudget(i));
    assert.ok(scope.inputTokens <= scope.inputBudget, 'complete source and human audiovisual directions fit the existing context');
    const raw = i.physicalSchedule ? supplementalOutput(i) : output(i);
    for (const window of raw.windows) {
      if (!i.physicalSchedule) window.camera.viewInstruction = 'Keep the mirror behind the subject.';
      window.sound = { ambience: '', effects: 'A glass-like chime rings.', music: 'none' };
    }
    const observed = structuredClone(raw); validateLocalAiOutput(raw, scope.schema);
    const result = normalizeDirectorShotTimeline(raw, i, { context, schedule });
    assert.deepEqual(result.timeline.segments.map(segment => segment.sound), raw.windows.map(window => window.sound));
    assert.deepEqual(result.timeline.segments.map(segment => segment.camera.direction),
      i.physicalSchedule ? ['', '', '', ''] : raw.windows.map(window => window.camera.viewInstruction));
    assert.deepEqual(raw, observed, 'message guidance adds no lexical sound ban or silent post-edit');
    assert.deepEqual({ i, context }, before);
  }
});

test('settled movement and supplementary sound roles preserve the exact timed source without inventing its consequences', () => {
  const i = input(); i.dialogue = [];
  i.sourceAction = 'A crosses to the doorway and stops. A distant bell rings.';
  i.sourcePassage = i.sourceAction; i.sourceCues = cuesFor(i.sourceAction);
  const schedule = normalizeDirectorShotSchedule({ sourceWindows: { 0: 1, 1: 3 }, dialogueWindows: {} }, i);
  const messages = directorShotTimelineMessages(i, { schedule }), schema = directorShotTimelineSchema(i, { schedule });
  const windowSchema = schema.properties.windows.items.properties;
  assert.match(windowSchema.actors.properties.a.properties.placementChanges.description, /Complete physical snapshot at this window END/);
  assert.match(windowSchema.actors.properties.a.properties.placementChanges.description, /include unchanged facts/);
  assert.match(windowSchema.sound.properties.effects.description, /Supplement source-cue audio; empty\/none means no addition/);
  assert.match(windowSchema.sound.properties.ambience.description, /environmental background/);
  assert.match(windowSchema.sound.properties.music.description, /musical score/);
  assert.match(messages[0].content, /empty\/none means no additional sound, leaving source-cue audio primary/);
  const move = { performance: 'Crosses and stops.', placementChanges: { ...state('in-scene', 'By the doorway'), travel: 'stopped' } };
  assert.match(messages[0].content, /Return complete presence, position, facing, travel and pose in placementChanges at EVERY window END/);
  assert.match(messages[0].content, /including unchanged facts/);
  assert.match(messages[0].content, /Sound fields describe physically audible background, effects and score/);
  assert.match(messages[0].content, /lighting\/set appearance belongs to source\/camera/);
  validateLocalAiOutput(move, windowSchema.actors.properties.a);
  const raw = output(i); delete raw.dialogueWindows;
  for (const window of raw.windows.slice(1)) window.actors.a = structuredClone(move);
  raw.windows.forEach((window, index) => { window.propChanges = {}; window.sound = { ambience: '', effects: index % 2 ? 'none' : '', music: '' }; });
  const saved = structuredClone(raw); validateLocalAiOutput(raw, schema);
  const result = directed(i, raw, { schedule });
  assert.equal(result.timeline.segments[0].actors.a.endState.position, i.startingState.actors[0].position);
  for (const segment of result.timeline.segments.slice(1)) {
    assert.equal(segment.actors.a.endState.position, move.placementChanges.position);
    assert.equal(segment.actors.a.endState.travel, 'stopped');
    assert.equal(segment.actors.a.endState.pose, i.startingState.actors[0].pose);
  }
  assert.deepEqual(result.timeline.segments.map(segment => segment.sound), raw.windows.map(window => window.sound));
  assert.deepEqual(result.timeline.segments.flatMap(segment => segment.sourceCues), i.sourceCues);
  assert.deepEqual(raw, saved, 'the writer response remains complete; the normalizer neither fabricates audio nor guesses movement');
  const native = directorShotTimelinePrompt(result.timeline);
  assert.equal(native.split(i.sourceCues[1].text).length - 1, 1);
  assert.ok(native.indexOf('[8-10s]') < native.indexOf(i.sourceCues[1].text));
  assert.match(native, /none means no additional layer/);
  assert.match(native, /Additional effects: none/);
});

test('a room-establishing source directs prepared stationary actors without concrete example stories or future action leakage', () => {
  const i = { duration: 10, characterIds: ['young_man'], locationId: 'opulent_room', inheritedStart: false, newSet: true,
    startingState: { actors: [], props: [] }, dialogue: [],
    sourceAction: 'INT. OPULENT ROOM - NIGHT\n\nThe camera slowly pans across the room. The light casts deep shadows.',
    sourcePassage: 'INT. OPULENT ROOM - NIGHT\n\nThe camera slowly pans across the room. The light casts deep shadows.',
    initialActorPlacements: { young_man: { presence: 'offscreen', position: 'Center of the room', facing: 'Toward the filming side',
      travel: 'Stationary', pose: 'Standing with hands in pockets' } } };
  i.sourceCues = cuesFor(i.sourceAction);
  const context = { script: i.sourcePassage + '\n\nA young man stands in the center, hands in pockets. Later, he approaches a mirror.',
    sourcePreparedInitialState: structuredClone(i.initialActorPlacements) };
  const before = structuredClone({ i, context });
  const sourceWindows = Object.fromEntries(i.sourceCues.map((cue, index) => [String(cue.index), Math.min(index, 2)]));
  const schedule = normalizeDirectorShotSchedule({ sourceWindows, dialogueWindows: {} }, i, { context });
  const messages = directorShotTimelineMessages(i, { context, schedule }), schema = directorShotTimelineSchema(i, { context, schedule });
  assert.match(messages[0].content, /CURRENT owns the event being performed/);
  assert.match(messages[0].content, /later events reserved for their own shots/);
  assert.match(messages[0].content, /A cue-free window sustains those consequences or ongoing motion/);
  assert.match(messages[0].content, /camera revealing them is framing/);
  assert.match(messages[0].content, /initialActorPlacements is source-prepared physical setup/);
  assert.doesNotMatch(messages[0].content + JSON.stringify(schema), /Visitor|By the table|By the doorway|Enters, then stops|Crosses and stops|Waits beside the door/);
  assert.deepEqual(JSON.parse(messages[1].content).completeContext, context);
  const current = JSON.parse(messages[2].content).CURRENT;
  assert.deepEqual(current.initialActorPlacements, i.initialActorPlacements);
  assert.deepEqual(current.fixedSchedule.windows, schedule.windows);
  const raw = { connection: 'cut', openingPlacements: structuredClone(i.initialActorPlacements), windows: [0, 1, 2, 3].map(index => ({
    actors: { young_man: { performance: 'Remains standing in the center, hands in pockets.', placementChanges: { ...i.initialActorPlacements.young_man, presence: index ? 'in-scene' : 'offscreen' } } },
    propChanges: {}, camera: { ...camera(index ? ['young_man'] : []), movement: 'pan-left', viewInstruction: 'Pan across the room, revealing the stationary participant.' },
    sound: { ambience: '', effects: '', music: '' },
  })) };
  validateLocalAiOutput(raw, schema);
  const result = directed(i, raw, { context, schedule });
  for (const segment of result.timeline.segments) for (const key of ['position', 'facing', 'travel', 'pose'])
    assert.equal(segment.actors.young_man.endState[key], i.initialActorPlacements.young_man[key]);
  assert.deepEqual(result.timeline.opening.actors, i.initialActorPlacements);
  assert.deepEqual(result.timeline.segments.flatMap(segment => segment.sourceCues), i.sourceCues);
  assert.doesNotMatch(directorShotTimelinePrompt(result.timeline), /mirror|Visitor|doorway/);
  assert.deepEqual({ i, context }, before);
});

test('source-prepared opening rows are exact typed bindings rather than suggestions or an inherited-state override', () => {
  const i = input(); i.newSet = true; i.inheritedStart = false; i.startingState.actors = [];
  const raw = output(i); i.initialActorPlacements = structuredClone(raw.openingPlacements);
  const schema = directorShotTimelineSchema(i);
  for (const [id, actor] of Object.entries(i.initialActorPlacements)) for (const [key, value] of Object.entries(actor))
    assert.deepEqual(schema.properties.openingPlacements.properties[id].properties[key].enum, [value]);
  const before = structuredClone(i), result = directed(i, raw);
  assert.deepEqual(result.timeline.opening.actors, i.initialActorPlacements);
  assert.equal(directorShotTimelineCurrent(result.timeline, i), true);
  const changed = structuredClone(raw); changed.openingPlacements.a.position = 'A different starting place';
  assert.throws(() => validateLocalAiOutput(changed, schema), { code: 'invalid-ai-output' });
  assert.throws(() => directed(i, changed), { retryableOutput: true });
  const changedInput = structuredClone(i); changedInput.initialActorPlacements.a.position = 'New source-prepared setup';
  assert.equal(directorShotTimelineCurrent(result.timeline, changedInput), false);
  for (const invalid of [
    { ...i, newSet: false, inheritedStart: true },
    { ...i, initialActorPlacements: { a: i.initialActorPlacements.a } },
    { ...i, initialActorPlacements: { ...i.initialActorPlacements, stranger: state() } },
    { ...i, initialActorPlacements: { ...i.initialActorPlacements, a: { ...i.initialActorPlacements.a, position: '' } } },
  ]) assert.throws(() => directorShotTimelineSchema(invalid), { code: 'director_shot_timeline_invalid_input' });
  assert.deepEqual(i, before);
});

test('every complete snapshot is applied without a redundant effect flag, while incomplete snapshots remain invalid', () => {
  const i = input(), raw = output(i), supplied = { ...state(), position: 'Beside the open doorway', facing: 'Toward the visitor' };
  for (const window of raw.windows) window.actors.a.placementChanges = structuredClone(supplied);
  const result = directed(i, raw);
  for (const segment of result.timeline.segments) assert.deepEqual(segment.actors.a.endState,
    { presence: 'in-scene', ...row(), ...supplied });
  assert.deepEqual(raw.windows[0].actors.a.placementChanges, supplied, 'normalization does not discard or relabel supplied facts');
  const incomplete = output(i); incomplete.windows[0].actors.b.placementChanges = { presence: 'in-scene', position: 'Beside A' };
  assert.throws(() => directed(i, incomplete), { statusCode: 422, retryableOutput: true });
  const missingPresence = output(i); delete missingPresence.windows[0].actors.b.placementChanges.presence;
  assert.throws(() => directed(i, missingPresence), /complete settled physical snapshot/);
  for (const window of [0, 1, 2, 3]) for (const field of ['presence', 'position', 'facing', 'travel', 'pose']) {
    const partial = output(i); delete partial.windows[window].actors.a.placementChanges[field];
    assert.throws(() => validateLocalAiOutput(partial, directorShotTimelineSchema(i)), { code: 'invalid-ai-output' });
    assert.throws(() => directed(i, partial), { retryableOutput: true });
  }
  const oldControl = output(i); oldControl.windows[0].actors.a.placement = { effect: 'hold', changes: supplied };
  assert.throws(() => validateLocalAiOutput(oldControl, directorShotTimelineSchema(i)), { code: 'invalid-ai-output' });
  assert.throws(() => directed(i, oldControl), { retryableOutput: true });
});

test('participant performance is separate from literal placement controls while brief visible behavior remains valid', () => {
  const i = input(), schema = directorShotTimelineSchema(i);
  const actorSchema = schema.properties.windows.items.properties.actors.properties.a;
  assert.deepEqual(actorSchema.required, ['performance', 'placementChanges']);
  assert.match(actorSchema.properties.performance.description, /One short complete physical action\/reaction phrase/);
  assert.deepEqual(actorSchema.properties.placementChanges.required, ['presence', 'position', 'facing', 'travel', 'pose']);
  for (const control of ['HOLD', 'CHANGE', 'hold', ' change ']) {
    const raw = output(i); raw.windows[0].actors.a.performance = control;
    assert.throws(() => directed(i, raw), error => error.retryableOutput && /observable performance.*physical consequences/.test(error.message));
  }
  for (const performance of ['Waits.', 'Looks up.', 'Holds the door open.', 'Changes coats.']) {
    const raw = output(i); raw.windows[0].actors.a.performance = performance;
    validateLocalAiOutput(raw, schema);
    const result = directed(i, raw);
    assert.equal(result.timeline.segments[0].actors.a.action, performance);
    assert.equal(result.timeline.segments[0].actors.a.endState.position, i.startingState.actors[0].position);
  }
  const raw = output(i); raw.windows[0].actors.a.action = 'HOLD';
  assert.throws(() => validateLocalAiOutput(raw, schema), { code: 'invalid-ai-output' });
  assert.throws(() => directed(i, raw), { retryableOutput: true });
});

test('camera view instructions project exactly into the existing normalized direction without accepting a second raw camera field', () => {
  const i = input(), raw = output(i), schema = directorShotTimelineSchema(i), cameraSchema = schema.properties.windows.items.properties.camera;
  assert.ok(cameraSchema.required.includes('viewInstruction')); assert.equal(cameraSchema.properties.direction, undefined);
  raw.windows[0].camera.viewInstruction = 'Sweep from the open door toward both participants at eye level.';
  const before = structuredClone(raw); validateLocalAiOutput(raw, schema);
  const result = directed(i, raw);
  assert.equal(result.timeline.segments[0].camera.direction, raw.windows[0].camera.viewInstruction);
  assert.equal(Object.hasOwn(result.timeline.segments[0].camera, 'viewInstruction'), false);
  assert.ok(directorShotTimelinePrompt(result.timeline).includes(raw.windows[0].camera.viewInstruction));
  assert.deepEqual(raw, before, 'projection preserves the complete raw instruction without mutation');
  const duplicate = structuredClone(raw); duplicate.windows[0].camera.direction = 'left';
  assert.throws(() => validateLocalAiOutput(duplicate, schema), { code: 'invalid-ai-output' });
  assert.throws(() => directed(i, duplicate), { retryableOutput: true });
});

test('source-owned picture treatment derives ordinary views and only the terminal fade, retaining the exact late sound clause', () => {
  const i = input(), evidence = 'The room fades to black as a distant bell rings.';
  i.sourceAction += ' ' + evidence; i.sourcePictureTreatment = { kind: 'fade-to-black', evidence };
  const raw = output(i); raw.windows.forEach(window => { delete window.camera.endPicture; window.sound.effects = 'none'; });
  const schema = directorShotTimelineSchema(i); assert.equal(schema.properties.windows.items.properties.camera.properties.endPicture, undefined);
  validateLocalAiOutput(raw, schema); const result = directed(i, raw);
  assert.deepEqual(result.timeline.segments.map(segment => segment.camera.endPicture), ['scene', 'scene', 'scene', 'black']);
  assert.deepEqual(result.timeline.sourcePictureTreatment, i.sourcePictureTreatment);
  assert.deepEqual(result.camera.frameCast.endIds, []);
  assert.deepEqual(result.continuity.end.actors.map(actor => actor.id), ['a', 'b'], 'a fade removes no physical participant');
  const prompt = directorShotTimelinePrompt(result.timeline);
  assert.ok(prompt.lastIndexOf(evidence) > prompt.indexOf('[8-10s]')); assert.ok(prompt.endsWith('Closing source: ' + evidence));
  const ordinary = { ...i, sourcePictureTreatment: { kind: 'scene' } }, scene = directed(ordinary, raw);
  assert.deepEqual(scene.timeline.segments.map(segment => segment.camera.endPicture), Array(4).fill('scene'));
  assert.equal(directorShotTimelineCurrent(result.timeline, ordinary), false, 'source treatment is included in the exact source receipt');
  const fabricated = structuredClone(raw); fabricated.windows[0].camera.endPicture = 'black';
  assert.throws(() => validateLocalAiOutput(fabricated, schema), { code: 'invalid-ai-output' });
  assert.throws(() => directed(i, fabricated), { retryableOutput: true });
  const manual = input(), authored = output(manual); authored.windows.forEach(window => { window.camera.endPicture = 'black'; });
  assert.deepEqual(directed(manual, authored).timeline.segments.map(segment => segment.camera.endPicture), Array(4).fill('black'),
    'unbound human/ambiguous picture treatment remains representable');
});

test('ordered source cues direct each primary passage once at its assigned time while retaining simultaneous detail and exact speech', () => {
  const i = input(); i.sourceCues = cuesFor(i.sourceAction);
  const raw = output(i); raw.sourceWindows = Object.fromEntries(i.sourceCues.map(cue => [String(cue.index), cue.index]));
  validateLocalAiOutput(raw, directorShotTimelineSchema(i)); const result = directed(i, raw), before = structuredClone(result.timeline);
  assert.deepEqual(result.timeline.sourceCues, i.sourceCues);
  assert.deepEqual(result.timeline.segments.flatMap(segment => segment.sourceCues), i.sourceCues);
  result.timeline.segments.forEach((segment, index) => assert.deepEqual(segment.sourceCues, i.sourceCues.filter(cue => raw.sourceWindows[String(cue.index)] === index)));
  assert.deepEqual(result.dialogue, i.dialogue); assert.deepEqual(result.timeline.segments[1].dialogue, i.dialogue.map((line, index) => ({ index, ...line })));
  const prompt = directorShotTimelinePrompt(result.timeline, { sourceAction: i.sourceAction, dialogue: i.dialogue });
  assert.ok(!prompt.includes('Source action:'), 'native projection does not repeat the complete current passage before its timed cues');
  for (const [index, cue] of i.sourceCues.entries()) {
    assert.equal(prompt.split('Source cue: ' + cue.text).length - 1, 1);
    assert.ok(prompt.indexOf('Source cue: ' + cue.text) > prompt.indexOf(`[${result.timeline.segments[index].startSeconds}-${result.timeline.segments[index].endSeconds}s]`));
  }
  assert.deepEqual(result.timeline, before); assert.equal(directorShotTimelineCurrent(result.timeline, i), true);
  const tampered = structuredClone(result.timeline); tampered.sourceCues[0].text += ' A new cue.';
  assert.equal(directorShotTimelineCurrent(tampered, i), false);
  for (const sourceWindows of [{ ...raw.sourceWindows, 0: 2, 1: 1 }, { ...raw.sourceWindows, 0: 4 }, { ...raw.sourceWindows, ghost: 0 }, { 0: 0 }])
    assert.throws(() => directed(i, { ...raw, sourceWindows }), { retryableOutput: true });
  for (const alter of [cues => { cues[0].text += ' invented'; }, cues => { cues[1].startOffset++; }, cues => { cues.pop(); }]) {
    const bad = structuredClone(i); alter(bad.sourceCues); assert.throws(() => directorShotTimelineSchema(bad), { statusCode: 400 });
  }
});

test('source terminal clause stays in the last timed window without duplicated upfront or closing source prose', () => {
  const i = input(), evidence = 'The room fades to black as a distant bell rings.';
  i.sourceAction += ' ' + evidence; i.sourceCues = cuesFor(i.sourceAction); i.sourcePictureTreatment = { kind: 'fade-to-black', evidence };
  const schema = directorShotTimelineSchema(i), raw = output(i);
  raw.sourceWindows = Object.fromEntries(i.sourceCues.map(cue => [String(cue.index), Math.min(3, cue.index)]));
  raw.windows.forEach(window => { delete window.camera.endPicture; window.sound.effects = 'none'; });
  assert.deepEqual(schema.properties.sourceWindows.properties[String(i.sourceCues.at(-1).index)].enum, [3]);
  const result = directed(i, raw), prompt = directorShotTimelinePrompt(result.timeline, { sourceAction: i.sourceAction });
  assert.equal(prompt.split(evidence).length - 1, 1); assert.ok(prompt.indexOf(evidence) > prompt.indexOf('[8-10s]'));
  assert.ok(!prompt.includes('Closing source:')); assert.equal(result.timeline.segments[3].camera.endPicture, 'black');
  const early = structuredClone(raw); early.sourceWindows[String(i.sourceCues.at(-1).index)] = 2;
  assert.throws(() => directed(i, early), { retryableOutput: true });
  const spoken = input(); spoken.sourceAction = 'Perform the allocated spoken exchange in its written order.'; spoken.sourceCues = [];
  const spokenRaw = output(spoken); spokenRaw.sourceWindows = {};
  const spokenResult = directed(spoken, spokenRaw), spokenPrompt = directorShotTimelinePrompt(spokenResult.timeline, { sourceAction: spoken.sourceAction });
  assert.deepEqual(spokenResult.timeline.sourceCues, []); assert.deepEqual(spokenResult.dialogue, spoken.dialogue);
  assert.ok(!spokenPrompt.includes(spoken.sourceAction)); assert.ok(spokenPrompt.includes(spoken.dialogue[0].text));
  assert.ok(JSON.parse(directorShotTimelineMessages(spoken)[2].content).CURRENT.sourceAction.includes('spoken exchange'), 'the complete app bridge remains recorded, even though it is not another native primary event');
});

test('derived native text omits exact primary-source copies while preserving the full raw actor direction and all physical facts', () => {
  const i = input(); i.sourceAction = 'The camera moves closer.  The room fades to black as a bell rings.';
  i.sourceCues = cuesFor(i.sourceAction); i.sourcePictureTreatment = { kind: 'fade-to-black', evidence: i.sourceCues[1].text };
  const raw = output(i); raw.sourceWindows = { 0: 0, 1: 3 };
  raw.windows.forEach(window => { delete window.camera.endPicture; window.sound.effects = ''; window.actors.a.performance = ' The room  fades to black as a bell rings. '; });
  raw.windows[0].actors.a.performance = 'The camera moves closer.';
  raw.windows[2].actors.b.performance = 'Watches the other person quietly.';
  const result = directed(i, raw), before = structuredClone(result), rawBefore = structuredClone(raw);
  assert.deepEqual(directorSourceCueCopyIndices(result.timeline, raw.windows[0].actors.a.performance), [0]);
  assert.deepEqual(directorSourceCueCopyIndices(result.timeline, raw.windows[1].actors.a.performance), [1]);
  const prompt = directorShotTimelinePrompt(result.timeline, { sourceAction: i.sourceAction });
  for (const cue of i.sourceCues) assert.equal(prompt.split('Source cue: ' + cue.text).length - 1, 1);
  assert.ok(!prompt.includes('a: The camera moves closer.'));
  assert.ok(!prompt.includes('a:  The room'));
  assert.ok(prompt.includes('b: Watches the other person quietly.'));
  assert.ok(prompt.indexOf(i.sourceCues[1].text) > prompt.indexOf('[8-10s]'));
  assert.deepEqual(result, before); assert.deepEqual(raw, rawBefore);
  assert.equal(result.timeline.segments[1].actors.a.action, raw.windows[1].actors.a.performance);
  assert.deepEqual(result.continuity.end.actors.map(actor => actor.id), ['a', 'b']);
});

test('source-copy projection uses NFC and whitespace only, keeps intentional repeated cue indices, and never guesses paraphrases', () => {
  const i = input(); i.sourceAction = 'Café holds still.\nCafé holds still.'; i.sourceCues = cuesFor(i.sourceAction);
  const raw = output(i); raw.sourceWindows = { 0: 0, 1: 3 };
  const timeline = directed(i, raw).timeline;
  assert.deepEqual(directorSourceCueCopyIndices(timeline, ' Cafe\u0301\t holds still. '), [0, 1]);
  for (const text of ['café holds still.', 'Café stays still.', 'Café holds still', 'Café holds still. Then waits.', ''])
    assert.deepEqual(directorSourceCueCopyIndices(timeline, text), [], text);
  const changed = structuredClone(timeline); changed.sourceCues[0].text = 'A newly edited source.';
  assert.deepEqual(directorSourceCueCopyIndices(changed, 'Café holds still.'), [], 'an edited source cannot reuse the former current receipt');
  const manual = input(), directedManual = directed(manual); const before = structuredClone(directedManual.timeline);
  assert.deepEqual(directorSourceCueCopyIndices(directedManual.timeline, manual.sourceAction), []);
  assert.deepEqual(directedManual.timeline, before);
});

test('timed inherited offscreen presence stays offscreen without losing any complete physical START fact', () => {
  const i = input(); i.startingPresence = { a: 'offscreen' };
  const raw = output(i); raw.windows.forEach(window => { window.actors.a.placementChanges = state('offscreen'); window.camera.framedActorIds = ['b']; });
  const before = structuredClone(i), result = directed(i, raw);
  assert.deepEqual(result.continuity.start, before.startingState);
  assert.equal(result.timeline.opening.actors.a.presence, 'offscreen');
  for (const segment of result.timeline.segments) assert.deepEqual(segment.actors.a.endState, { presence: 'offscreen', ...row() });
  assert.deepEqual(result.camera.frameCast, { startIds: [], endIds: ['b'] });
  assert.deepEqual(JSON.parse(directorShotTimelineMessages(i)[2].content).CURRENT.startingPresence, i.startingPresence);
  assert.deepEqual(i, before);
  assert.equal(directorShotTimelineCurrent(result.timeline, { ...i, startingPresence: { a: 'in-scene' } }), false);
  for (const presence of [{}, { a: 'exited' }, { a: 'in-scene', ghost: 'offscreen' }])
    assert.throws(() => directorShotTimelineSchema({ ...i, startingPresence: presence }), { statusCode: 400 });
});

test('native-like entry prose and complete body facts cannot substitute for explicitly declared presence in any window', () => {
  const i = input(), raw = output(i), schema = directorShotTimelineSchema(i);
  raw.windows.forEach(window => {
    window.actors.b = { performance: 'Enters through the doorway, then waits beside the other participant.',
      placementChanges: row('Beside the other participant') };
  });
  const before = structuredClone(raw);
  assert.throws(() => validateLocalAiOutput(raw, schema), { code: 'invalid-ai-output' });
  assert.throws(() => directed(i, raw), { statusCode: 422, retryableOutput: true });
  assert.deepEqual(raw, before, 'failed direction is neither inferred into an entry nor dropped');
  raw.windows.forEach(window => { window.actors.b.placementChanges.presence = 'in-scene'; });
  validateLocalAiOutput(raw, schema);
  const result = directed(i, raw);
  assert.equal(result.timeline.opening.actors.b.presence, 'not-yet-entered');
  assert.equal(result.continuity.end.actors.find(actor => actor.id === 'b').position, 'Beside the other participant');
  for (const segment of result.timeline.segments) assert.equal(segment.actors.b.endState.presence, 'in-scene');
  const missingUnchanged = structuredClone(raw); delete missingUnchanged.windows[2].actors.a.placementChanges.presence;
  assert.throws(() => validateLocalAiOutput(missingUnchanged, schema), { code: 'invalid-ai-output' });
  assert.throws(() => directed(i, missingUnchanged), { retryableOutput: true });
});

test('complete timed snapshots keep pre-entry, visible entry, offscreen placement and exit distinct', () => {
  const i = input(), raw = output(i);
  raw.windows[0].actors.b.placementChanges = state('not-yet-entered', 'Outside the door');
  raw.windows[0].camera.framedActorIds = ['a'];
  raw.windows[1].actors.b.placementChanges = state('in-scene', 'Beside A');
  raw.windows[2].actors.b.placementChanges = state('offscreen', 'Beside A');
  raw.windows[2].camera.framedActorIds = ['a'];
  raw.windows[3].actors.b.placementChanges = state('exited', 'Outside the door');
  raw.windows[3].camera.framedActorIds = ['a'];
  validateLocalAiOutput(raw, directorShotTimelineSchema(i));
  const result = directed(i, raw);
  assert.deepEqual(result.timeline.segments.map(segment => segment.actors.b.endState.presence), ['not-yet-entered', 'in-scene', 'offscreen', 'exited']);
  assert.deepEqual(result.timeline.segments[2].actors.b.endState, { ...state('in-scene', 'Beside A'), presence: 'offscreen' });
  assert.deepEqual(result.continuity.end.actors.map(actor => actor.id), ['a']);
  const wronglyFramed = structuredClone(raw); wronglyFramed.windows[0].camera.framedActorIds = ['a', 'b'];
  assert.throws(() => directed(i, wronglyFramed), /physically present/);
});

test('offscreen participants remain physical, exits leave the final ledger, and completed black ends the camera-visible frame', () => {
  const raw = output(); raw.windows[3].actors.a.placementChanges.presence = 'offscreen';
  raw.windows[3].actors.b.placementChanges.presence = 'exited';
  raw.windows[3].camera.framedActorIds = []; raw.windows[3].camera.endPicture = 'black'; raw.windows[3].camera.viewInstruction = 'Complete the source fade to black.';
  const result = directed(input(), raw); assert.deepEqual(result.continuity.end.actors.map(actor => actor.id), ['a']); assert.deepEqual(result.camera.frameCast.endIds, []);
  assert.equal(result.timeline.segments[3].camera.endPicture, 'black');
  assert.match(directorShotTimelinePrompt(result.timeline), /end picture black/);
});

test('unknown objects/holders and empty prop edits fail without inventing a replacement object', () => {
  for (const change of [{ invented: { exists: true } }, { letter: { ownerId: 'ghost' } }, { letter: {} }, { letter: { location: '' } }]) {
    const raw = output(); raw.windows[2].propChanges = change; assert.throws(() => directed(input(), raw), { retryableOutput: true });
  }
  const raw = output(); raw.windows[2].propChanges = { letter: { ownerId: 'outside', visibility: 'hidden', location: 'Inside the known holder coat' } };
  assert.equal(directed(input(), raw).continuity.end.props[0].ownerId, 'outside', 'a registered off-camera holder can be preserved without creating a local actor');
});

test('source speech is allocated exactly once in chronological order and cannot be paraphrased or added', () => {
  const i = input(); i.dialogue.push({ characterId: 'a', text: 'Second exact line.', delivery: 'Calmly.' });
  const raw = output(i); raw.dialogueWindows['1'] = 2; const result = directed(i, raw);
  assert.deepEqual(result.dialogue, i.dialogue); assert.deepEqual(result.timeline.segments.flatMap(segment => segment.dialogue).map(line => line.text), i.dialogue.map(line => line.text));
  assert.deepEqual(result.timeline.segments.map(segment => segment.dialogueIndices), [[], [0], [1], []]);
  for (const edit of [value => { delete value.dialogueWindows['1']; }, value => { value.dialogueWindows['2'] = 2; },
    value => { value.dialogueWindows['0'] = 2; value.dialogueWindows['1'] = 1; }, value => { value.dialogueWindows['1'] = 4; },
    value => { value.dialogueWindows['1'] = [1, 2]; }, value => { value.dialogueWindows['1'] = '2'; }]) {
    const rejected = structuredClone(raw); edit(rejected); assert.throws(() => directed(i, rejected), { retryableOutput: true });
  }
  const changedWords = structuredClone(i.dialogue); changedWords[0].text = 'An invented translation.';
  assert.throws(() => directorShotTimelinePrompt(result.timeline, { dialogue: changedWords }));
});

test('a line cannot be assigned before its participant exists in that timed window', () => {
  const raw = output(); raw.windows[0].actors.b.placementChanges.presence = 'not-yet-entered'; raw.windows[0].camera.framedActorIds = ['a'];
  raw.dialogueWindows['0'] = 0;
  assert.throws(() => directed(input(), raw), { retryableOutput: true });
});

test('one keyed speech assignment replaces the native repeated-index error without dropping either exact line', () => {
  const i = input(); i.dialogue.push({ characterId: 'a', text: 'Second exact line.', delivery: 'Calmly.' });
  const raw = output(i), schema = directorShotTimelineSchema(i);
  assert.deepEqual(schema.properties.dialogueWindows.required, ['0', '1']);
  assert.deepEqual(schema.properties.dialogueWindows.properties['0'].enum, [0, 1, 2, 3]);
  assert.equal(schema.properties.windows.items.properties.dialogueIndices, undefined);
  const oldRepeated = structuredClone(raw); oldRepeated.windows.forEach(window => { window.dialogueIndices = [0, 1]; });
  assert.throws(() => validateLocalAiOutput(oldRepeated, schema), { code: 'invalid-ai-output' });
  assert.throws(() => directed(i, oldRepeated), { retryableOutput: true });
  raw.dialogueWindows = { '1': 1, '0': 1 };
  validateLocalAiOutput(raw, schema);
  const result = directed(i, raw);
  assert.deepEqual(result.timeline.segments.map(segment => segment.dialogueIndices), [[], [0, 1], [], []]);
  assert.deepEqual(result.timeline.segments[1].dialogue, i.dialogue.map((line, index) => ({ index, ...line })));
  const prompt = directorShotTimelinePrompt(result.timeline);
  assert.equal(prompt.split(i.dialogue[0].text).length - 1, 1);
  assert.equal(prompt.split(i.dialogue[1].text).length - 1, 1);
});

test('a silent source still requires the exact empty speech assignment rather than fabricated line keys', () => {
  const i = input(); i.dialogue = []; const raw = output(i), schema = directorShotTimelineSchema(i);
  assert.deepEqual(raw.dialogueWindows, {}); assert.deepEqual(schema.properties.dialogueWindows.required, []);
  validateLocalAiOutput(raw, schema); const result = directed(i, raw);
  assert.deepEqual(result.timeline.segments.map(segment => segment.dialogueIndices), [[], [], [], []]);
  const missing = structuredClone(raw); delete missing.dialogueWindows;
  assert.throws(() => directed(i, missing), { retryableOutput: true });
  raw.dialogueWindows['0'] = 1;
  assert.throws(() => validateLocalAiOutput(raw, schema), { code: 'invalid-ai-output' });
  assert.throws(() => directed(i, raw), { retryableOutput: true });
});

test('source, complete human context and correction stay intact, with focused CURRENT as the last turn', () => {
  const i = input(), context = { fullScript: '한글 사용자 전체 시나리오\n'.repeat(30), manual: { camera: 'My exact human cut and camera.' }, originalReferences: [{ description: 'Complete source uncertainty.' }] }, correction = 'Exact previous failed timed contract.';
  const messages = directorShotTimelineMessages(i, { context, correction });
  assert.deepEqual(JSON.parse(messages[1].content), { completeContext: context, correction });
  const current = JSON.parse(messages[2].content).CURRENT;
  assert.equal(current.sourceAction, i.sourceAction); assert.equal(current.sourcePassage, i.sourcePassage); assert.deepEqual(current.startingState, i.startingState);
  assert.deepEqual(current.dialogue[0], { index: 0, ...i.dialogue[0] });
  assert.match(messages[0].content, /simultaneous performance of EVERY keyed participant/); assert.match(messages[0].content, /Describe the settled instant after this performance/);
  assert.match(messages[0].content, /black completes a fade in this CURRENT allocated closing/);
  assert.doesNotMatch(messages[0].content, /New-set openingPlacements|initialActorPlacements is source-prepared|camera revealing them is framing/);
});

test('8K preflight measures schema plus the complete source and refuses overflow without clipping any input', () => {
  const i = input(), before = structuredClone(i), scope = directorShotTimelineScope(i);
  assert.equal(scope.maxTokens, 3200); assert.ok(scope.inputTokens <= scope.inputBudget); assert.equal(scope.contextTokens, 8192);
  assert.deepEqual(scope.messages, directorShotTimelineMessages(i)); assert.deepEqual(i, before);
  const enormous = { exactHumanScript: '한글과 원문의 모든 사항 '.repeat(5000) };
  assert.throws(() => directorShotTimelineScope(i, { context: enormous }), error => {
    assert.equal(error.code, 'director_shot_timeline_context_too_large'); assert.match(error.message, /Nothing was truncated/); return true;
  });
  assert.equal(enormous.exactHumanScript.length, '한글과 원문의 모든 사항 '.repeat(5000).length);
});

test('receipt currentness is exact to source, inherited state, human context and the complete timeline; it grants no visual approval', () => {
  const i = input(), context = { humanComment: 'Preserve my whole request.' }, result = directed(i, output(i), { context });
  assert.equal(directorShotTimelineCurrent(result.timeline, i, { context }), true);
  assert.equal(directorShotTimelineCurrent(result.timeline, i), false);
  assert.equal(directorShotTimelineCurrent(result.timeline, { ...i, sourceAction: i.sourceAction + ' Human edit.' }, { context }), false);
  const altered = structuredClone(result.timeline); altered.segments[2].actors.a.action = 'Different action.';
  assert.equal(directorShotTimelineCurrent(altered, i, { context }), false); assert.throws(() => directorShotTimelinePrompt(altered));
  assert.equal(Object.hasOwn(result, 'passed'), false); assert.equal(Object.hasOwn(result.timeline, 'inspection'), false);
});

test('native timed text keeps exact source/words, shows both simultaneous actions and only changed endpoint facts after the opening', () => {
  const i = input(), result = directed(i), prompt = directorShotTimelinePrompt(result.timeline, { sourceAction: i.sourceAction, characters: [{ id: 'a', name: 'Mara' }, { id: 'b', name: 'Rin' }],
    propDefinitions: i.propDefinitions, dialogue: i.dialogue });
  assert.ok(prompt.startsWith('Source action:\n' + i.sourceAction + '\nOpening:'));
  assert.match(prompt, /\[0-2s\][\s\S]*Mara: Waits[\s\S]*Rin: Enters/);
  assert.ok(prompt.includes(i.dialogue[0].text)); assert.ok(prompt.includes(i.dialogue[0].delivery));
  assert.equal(prompt.match(/pose=Standing with hands at sides/g).length, 2, 'one opening pose plus one new entrant placement; unchanged poses are not echoed every time');
  assert.match(prompt, /Additional effects: A clock chimes/); assert.ok(prompt.split(/\s+/).length < 600);
  const silent = directorShotTimelinePrompt(result.timeline, { audioEnabled: false }); assert.doesNotMatch(silent, /says:|Delivery:|Ambience:|Additional effects:|Music:/);
  const noSpeech = directorShotTimelinePrompt(result.timeline, { noSpeech: true }); assert.doesNotMatch(noSpeech, /says:|Delivery:/); assert.match(noSpeech, /Additional effects:/);
  assert.deepEqual(result.dialogue, i.dialogue, 'audio policy changes rendering only, never the authored speech record');
});

test('an exactly identical consecutive camera run is scoped once while source, speech, performance and effects retain every occurrence', () => {
  const i = input(); i.sourceCues = cuesFor(i.sourceAction);
  i.dialogue.push(structuredClone(i.dialogue[0]));
  const raw = output(i);
  raw.sourceWindows = Object.fromEntries(i.sourceCues.map(cue => [String(cue.index), Math.min(cue.index, 3)]));
  for (const window of raw.windows) {
    window.actors.a.performance = 'Waits beside the table.';
    window.camera = { ...camera(['a', 'b']), shotSize: 'wide', angle: 'overhead', movement: 'pan-left',
      viewInstruction: 'Establish the room and pan left across the whole shot.' };
    window.sound.effects = 'A soft tap.';
  }
  const result = directed(i, raw), saved = structuredClone({ result, raw });
  const prompt = directorShotTimelinePrompt(result.timeline);
  assert.match(prompt, /Camera \[0-10s\]: wide, overhead, pan-left/);
  assert.equal(prompt.split('Establish the room and pan left across the whole shot.').length - 1, 1);
  assert.equal(prompt.split('a: Waits beside the table.').length - 1, 4);
  assert.equal(prompt.split('Additional effects: A soft tap.').length - 1, 4);
  assert.equal(prompt.split(i.dialogue[0].text).length - 1, 2, 'intentional repeated exact speech remains repeated');
  for (const [index, cue] of i.sourceCues.entries()) {
    assert.equal(prompt.split('Source cue: ' + cue.text).length - 1, 1);
    assert.ok(prompt.indexOf('Source cue: ' + cue.text) > prompt.indexOf(`[${result.timeline.segments[index].startSeconds}-${result.timeline.segments[index].endSeconds}s]`));
  }
  assert.deepEqual({ result, raw }, saved); assert.equal(directorShotTimelineCurrent(result.timeline, i), true);
});

test('camera coalescing requires every complete field and consecutive range to match; single-range lines remain unchanged', () => {
  const i = input();
  for (const mutate of [camera => { camera.shotSize = 'close-up'; }, camera => { camera.angle = 'high-angle'; },
    camera => { camera.movement = 'pan-right'; }, camera => { camera.focusEntityId = 'a'; },
    camera => { camera.framedActorIds.reverse(); }, camera => { camera.endPicture = 'black'; },
    camera => { camera.viewInstruction += ' '; }]) {
    const raw = output(i); mutate(raw.windows[2].camera);
    const result = directed(i, raw), prompt = directorShotTimelinePrompt(result.timeline);
    assert.equal(prompt.split('Camera [0-5s]:').length - 1, 1);
    assert.equal(prompt.split('\nCamera:').length - 1, 2, 'changed middle range and disjoint return are separate single ranges');
    assert.doesNotMatch(prompt, /Camera \[0-10s\]:/);
    const last = result.timeline.segments[3].camera;
    const unchangedLine = `Camera: ${last.shotSize}, ${last.angle}, ${last.movement}; framed ${last.framedActorIds.join(', ')}; ${last.direction}; end picture ${last.endPicture}.`;
    assert.ok(prompt.includes(unchangedLine));
  }
});

test('native prop deltas omit only fields equal to the immediately preceding state while retaining every opening fact and real change', () => {
  const i = input(), raw = output(i), initial = Object.fromEntries(Object.entries(i.startingState.props[0]).filter(([key]) => key !== 'id'));
  const held = { ...initial, location: 'In the right hand', ownerId: 'a' };
  raw.windows[0].propChanges = { letter: structuredClone(initial) };
  raw.windows[1].propChanges = { letter: structuredClone(held) };
  raw.windows[2].propChanges = { letter: structuredClone(held) };
  raw.windows[3].propChanges = { letter: { location: 'On the chair', ownerId: '', visibility: 'hidden', exists: false } };
  const result = directed(i, raw), saved = structuredClone({ result, raw });
  const prompt = directorShotTimelinePrompt(result.timeline);
  assert.ok(prompt.includes('letter: exists=true; location=On the table; ownerId=; visibility=visible.'));
  assert.equal(prompt.split('letter: exists=true').length - 1, 1);
  assert.equal(prompt.split('letter: location=In the right hand; ownerId=a.').length - 1, 1);
  assert.ok(prompt.includes('letter: location=On the chair; ownerId=; visibility=hidden; exists=false.'));
  assert.ok(prompt.indexOf('letter: location=In the right hand') > prompt.indexOf('[2-5s]'));
  assert.ok(prompt.indexOf('letter: location=On the chair') > prompt.indexOf('[8-10s]'));
  assert.deepEqual({ result, raw }, saved); assert.equal(directorShotTimelineCurrent(result.timeline, i), true);
});

test('approved actual opening holds through unchanged auto facts and yields to each real planned change without editing timed authority', () => {
  const i = input(), raw = output(i);
  raw.windows[1].actors.a.placementChanges.facing = 'Toward the wall mirror';
  raw.windows[2].actors.a.placementChanges.facing = 'Toward the wall mirror';
  raw.windows[2].actors.a.placementChanges.pose = 'Right hand holding the cream letter';
  const result = directed(i, raw), saved = structuredClone({ i, raw, result });
  const openingEvidence = { version: 3, policy: { mode: 'source-grounded-new-set' },
    actorStates: [{ id: 'a', verdict: 'observed', evidence: 'Standing beside the table in the image, toward the viewer, arms relaxed at sides with both empty hands visible.' }],
    propStates: [{ id: 'letter', verdict: 'observed', evidence: 'A cream letter rests freely on the table.' }] };
  const prompt = directorShotTimelinePrompt(result.timeline, { sourceAction: i.sourceAction, dialogue: i.dialogue, openingEvidence });
  const opening = prompt.slice(prompt.indexOf('Opening:'), prompt.indexOf('[0-2s]'));
  assert.ok(opening.includes(openingEvidence.actorStates[0].evidence));
  assert.equal(prompt.split(openingEvidence.actorStates[0].evidence).length - 1, 1);
  assert.doesNotMatch(opening, /facing=Toward the door|pose=Standing with hands at sides/);
  assert.match(opening, /letter: A cream letter rests freely on the table/);
  assert.doesNotMatch(prompt.slice(prompt.indexOf('[0-2s]'), prompt.indexOf('[2-5s]')), /\na at 2s:/);
  assert.match(prompt, /a at 5s: facing=Toward the wall mirror/);
  assert.match(prompt, /a at 8s: pose=Right hand holding the cream letter/);
  assert.match(prompt, /a at 10s: facing=Toward the door; pose=Standing with hands at sides/,
    'an actual directed return to the original planned value is not overwritten by the starting observation');
  assert.ok(prompt.includes(i.sourceAction)); assert.ok(prompt.includes(i.dialogue[0].text));
  assert.match(prompt, /letter: ownerId=a; location=In the right hand|letter: location=In the right hand; ownerId=a/);
  const rejected = directorShotTimelinePrompt(result.timeline, { openingEvidence: { ...openingEvidence, actorStates: [{ ...openingEvidence.actorStates[0], verdict: 'contradicts' }] } });
  assert.match(rejected, /facing=Toward the door/); assert.doesNotMatch(rejected, /Toward the viewer/);
  assert.deepEqual({ i, raw, result }, saved); assert.equal(directorShotTimelineCurrent(result.timeline, i), true);
});

test('static owned object rendering uses approved literal relation while preserving later explicit custody transfer', () => {
  const i = input(), raw = output(i);
  i.startingState.props[0].ownerId = 'a';
  raw.windows[0].propChanges = {}; raw.windows[1].propChanges = {}; raw.windows[2].propChanges = { letter: { ownerId: 'b', location: 'In the visitor right hand' } };
  const result = directed(i, raw), before = structuredClone(result);
  const prompt = directorShotTimelinePrompt(result.timeline, { openingEvidence: { version: 3, policy: { mode: 'source-grounded-new-set' }, actorStates: [],
    propStates: [{ id: 'letter', verdict: 'observed', evidence: 'The cream letter lies beneath the actor empty hand on the table.' }] } });
  assert.match(prompt, /Opening:[\s\S]*letter: The cream letter lies beneath the actor empty hand on the table/);
  assert.doesNotMatch(prompt.slice(0, prompt.indexOf('[0-2s]')), /ownerId=a/);
  assert.match(prompt, /letter: ownerId=b; location=In the visitor right hand|letter: location=In the visitor right hand; ownerId=b/);
  assert.deepEqual(result, before);
});

test('an approved opening replaces a complete unchanged baseline echo with the actual body hold, preserving real action and source words', () => {
  const i = input(); i.sourceAction = 'The camera pans across the snow. A small dog sits on a wooden sled wearing a colorful hat and jacket.';
  Object.assign(i.startingState.actors[0], { position: 'on sled', facing: 'towards the slope', travel: 'stationary', pose: 'sitting' });
  const raw = output(i), echo = 'in-scene, on sled, facing towards the slope, stationary, sitting';
  for (const window of raw.windows) window.actors.a.performance = echo;
  const result = directed(i, raw), saved = structuredClone(result), openingEvidence = { version: 3, policy: { mode: 'source-grounded-new-set' },
    actorStates: [{ id: 'a', verdict: 'observed', evidence: 'Centered on the wooden sled, forward toward the viewer, seated with front paws resting on the sled.' }],
    propStates: [{ id: 'letter', verdict: 'observed', evidence: 'The cream letter rests on the surface beside the sled.' }] };
  const prompt = directorShotTimelinePrompt(result.timeline, { sourceAction: i.sourceAction, actorLabels: { a: 'Biscuit' }, openingEvidence });
  assert.ok(prompt.includes(openingEvidence.actorStates[0].evidence)); assert.doesNotMatch(prompt, /towards the slope/);
  assert.equal(prompt.split('Biscuit keeps its opening physical posture, placement and support/contact relationship').length - 1, 4);
  for (const segment of result.timeline.segments) {
    const block = prompt.slice(prompt.indexOf(`[${segment.startSeconds}-${segment.endSeconds}s]`),
      segment.index < 3 ? prompt.indexOf(`[${result.timeline.segments[segment.index + 1].startSeconds}-${result.timeline.segments[segment.index + 1].endSeconds}s]`) : undefined);
    assert.doesNotMatch(block, /travel=stationary|pose=sitting|Centered on the wooden sled|forward toward the viewer|front paws resting/,
      'The natural observed first image is not parsed into an invented world state or echoed with the discarded planned baseline.');
  }
  assert.match(prompt, /letter at 2s keeps its opening physical placement and support\/contact relationship/);
  assert.doesNotMatch(prompt, /letter at (8|10)s keeps/, 'A real planned custody/location change ends the observed object hold.');
  assert.equal(prompt.split(openingEvidence.propStates[0].evidence).length - 1, 1);
  assert.ok(prompt.includes(i.sourceAction)); assert.deepEqual(result, saved);
  assert.equal(directorShotTimelinePrompt(result.timeline).split('a: ' + echo).length - 1, 4, 'without approved actual opening, the current planned performance remains intact');
  const rejected = { ...openingEvidence, actorStates: [{ ...openingEvidence.actorStates[0], verdict: 'unverifiable' }] };
  assert.ok(directorShotTimelinePrompt(result.timeline, { openingEvidence: rejected }).includes('a: ' + echo));

  const acting = structuredClone(raw); acting.windows[1].actors.a.performance = 'Sits on the sled and barks once toward the visitor.';
  acting.windows[2].actors.a.performance = 'Turns its head toward the trees.'; acting.windows[2].actors.a.placementChanges.facing = 'Toward the trees';
  const changed = directed(i, acting), changedPrompt = directorShotTimelinePrompt(changed.timeline, { openingEvidence });
  assert.ok(changedPrompt.includes(acting.windows[1].actors.a.performance), 'non-state supplementary action is preserved in a hold');
  assert.ok(changedPrompt.includes(acting.windows[2].actors.a.performance)); assert.match(changedPrompt, /a at 8s: facing=Toward the trees/);

  const authoredSource = echo;
  const sourcePrompt = directorShotTimelinePrompt(result.timeline, { sourceAction: authoredSource, openingEvidence });
  assert.ok(sourcePrompt.startsWith('Source action:\n' + authoredSource), 'a full exact source direction is never removed as a supplementary state echo');
});

test('ten-second moving views retain a physical stationary hold without reusing image coordinates as world state', () => {
  const i = input(); i.characterIds = ['a']; i.dialogue = []; i.physicalSchedule = true;
  i.sourceAction = 'The camera pans across the snow. A small dog sits on a wooden sled wearing a colorful hat and jacket.';
  i.sourcePassage = i.sourceAction; i.sourceCues = cuesFor(i.sourceAction);
  Object.assign(i.startingState.actors[0], { position: 'On sled', facing: 'Toward the slope', travel: 'stationary', pose: 'sitting' });
  const raw = output(i); raw.sourceWindows = { 0: 0, 1: 1 };
  for (const window of raw.windows) {
    delete window.actors.b; window.actors.a.performance = ''; window.propChanges = {};
    window.camera = { ...camera(['a']), movement: 'pan-right' };
    delete window.camera.viewInstruction;
  }
  const compile = value => {
    const schedule = normalizeDirectorShotSchedule({ connection: value.connection, sourceWindows: value.sourceWindows, dialogueWindows: value.dialogueWindows,
      windows: value.windows.map(window => ({ actors: { a: performed(window.actors.a.placementChanges, window.actors.a.performance) }, propChanges: window.propChanges })) }, i);
    return directed(i, { firstPicture: 'A small dog sits on a wooden sled in the snowy landscape wearing a colorful hat and jacket.', windows: value.windows.map(window => ({ camera: window.camera, sound: window.sound })) }, { schedule });
  };
  const result = compile(raw), saved = structuredClone({ i, raw, result });
  const openingEvidence = { version: 3, policy: { mode: 'source-grounded-new-set' },
    actorStates: [{ id: 'a', verdict: 'observed', evidence: 'Centered in the observed snowy frame, directly toward the viewer, seated on the wooden sled with paws occluded behind the sled rim.' }],
    propStates: [{ id: 'letter', verdict: 'observed', evidence: 'The cream letter lies near the bottom edge of the image.' }] };
  const compiledOpeningStill = { version: 1, text: 'The dog sits on the wooden sled, paws resting on the runners, gaze along the snowy path under blue morning light.' };
  const prompt = directorShotTimelinePrompt(result.timeline, { openingEvidence, compiledOpeningStill });
  assert.equal(prompt.split('Centered in the observed snowy frame').length - 1, 1);
  assert.equal(prompt.split(openingEvidence.actorStates[0].evidence).length - 1, 1);
  assert.equal(prompt.split(openingEvidence.propStates[0].evidence).length - 1, 1);
  assert.equal(prompt.includes(compiledOpeningStill.text), false);
  assert.doesNotMatch(prompt, /Source first instant:|gaze along the snowy path/);
  assert.match(prompt, /Camera \[0-10s\]: medium, eye-level, pan-right/);
  const physical = prompt.slice(prompt.indexOf('[0-2s]'));
  assert.doesNotMatch(physical, /travel=stationary|pose=sitting/);
  assert.equal(physical.split('physical posture, placement and support/contact relationship as the camera view changes').length - 1, 4);
  assert.doesNotMatch(physical, /Centered in the observed snowy frame|directly toward the viewer|occluded behind the sled rim|Toward the slope/);
  for (const cue of i.sourceCues) assert.ok(prompt.includes('Source cue: ' + cue.text));
  assert.deepEqual({ i, raw, result }, saved); assert.equal(directorShotTimelineCurrent(result.timeline, i), true);

  const changed = structuredClone(raw);
  for (const index of [2, 3]) Object.assign(changed.windows[index].actors.a.placementChanges,
    { position: 'Beside the sled on the ground', facing: 'Toward the pine trees', travel: 'stopped', pose: 'Standing beside the sled' });
  changed.windows[2].actors.a.performance = 'Steps down onto the snow and turns toward the pine trees.';
  const changedPrompt = directorShotTimelinePrompt(compile(changed).timeline, { openingEvidence });
  assert.ok(changedPrompt.includes(changed.windows[2].actors.a.performance));
  assert.match(changedPrompt, /a at 8s: position=Beside the sled on the ground; facing=Toward the pine trees; travel=stopped; pose=Standing beside the sled/);
  assert.match(changedPrompt.slice(changedPrompt.indexOf('[8-10s]')), /preceding physical posture[\s\S]*position=Beside the sled on the ground; facing=Toward the pine trees; travel=stopped; pose=Standing beside the sled/);
  assert.doesNotMatch(changedPrompt.slice(changedPrompt.indexOf('[8-10s]')), /Seated on the wooden sled/);

  const projection = directorObservedOpeningProjection(result.timeline.opening.actors, result.timeline.opening.props, openingEvidence);
  assert.deepEqual(projection.physicalPosture, {});
  assert.equal(projection.initialFrame.actorEvidence.a, openingEvidence.actorStates[0].evidence);
  assert.deepEqual(projection.initialFrame.actors, result.timeline.opening.actors);
  assert.deepEqual(projection.frameFields.a, ['position', 'facing', 'travel', 'pose']);
  for (const mode of ['continuity-locked', 'planned-contract-required']) {
    const strict = directorShotTimelinePrompt(result.timeline, { openingEvidence: { ...openingEvidence, policy: { mode } }, compiledOpeningStill });
    assert.ok(strict.includes('facing=Toward the slope')); assert.doesNotMatch(strict, /Source first instant:|Centered in the observed snowy frame|Seated on the wooden sled/);
  }
});

test('baseline echo matching requires the entire known state expression, not a word or a named content rule', () => {
  const i = input(), raw = output(i), actual = { version: 3, policy: { mode: 'source-grounded-new-set' }, actorStates: [
    { id: 'a', verdict: 'observed', evidence: 'At the left edge of the visible table, facing the visitor with empty hands folded loosely together.' }], propStates: [] };
  raw.windows[0].actors.a.performance = 'presence=in-scene; position=By the table; facing: Toward the door; travel none; pose Standing with hands at sides.';
  raw.windows[1].actors.a.performance = 'Standing with hands at sides, but quietly smiles at the visitor.';
  raw.windows[2].actors.a.performance = 'Standing with hands at sides beside an authored chair.';
  raw.windows[3].actors.a.performance = 'Not facing Toward the door.';
  const result = directed(i, raw), prompt = directorShotTimelinePrompt(result.timeline, { openingEvidence: actual });
  assert.ok(!prompt.includes(raw.windows[0].actors.a.performance));
  for (const window of raw.windows.slice(1)) assert.ok(prompt.includes(window.actors.a.performance));
  assert.ok(directorShotTimelinePrompt(result.timeline).includes(raw.windows[0].actors.a.performance));
});
