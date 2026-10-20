import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { directorShotScheduleSchema, directorShotScheduleScope, normalizeDirectorShotSchedule,
  directorShotScheduleOutputBudget, directorShotTimelineScope, normalizeDirectorShotTimeline,
  directorShotTimelineCurrent } from '../backend/director-shot-timeline.mjs';
import { directorNarrativeSourceCues } from '../backend/director-narrative-source.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const clone = value => structuredClone(value);
const actor = { presence: 'in-scene', position: 'Room center on the grounded platform', facing: 'Toward the table',
  travel: 'stationary', pose: 'Standing on the platform, hands at sides' };
const prop = (location, ownerId = '', exists = true, visibility = 'visible') => ({ exists, location, ownerId, visibility });
function input() {
  const sourceAction = 'A stands on the grounded platform beside the table. A picks up the parcel. A puts the parcel back on the table.';
  return { duration: 10, characterIds: ['a'], knownOwnerIds: ['a'], locationId: 'room',
    newSet: true, inheritedStart: false, physicalSchedule: true, authorOpeningProps: true,
    startingState: { actors: [], props: [
      { id: 'platform', ...prop('On the floor beneath A', 'a') },
      { id: 'parcel', ...prop('On the table', 'a') },
      { id: 'coat', ...prop('Worn on A body', 'a') },
      { id: 'future', ...prop('Not yet introduced', '', false, 'hidden') },
    ] }, propDefinitions: [
      { id: 'platform', description: 'A grounded platform supporting A.' },
      { id: 'parcel', description: 'A small wrapped parcel.' },
      { id: 'coat', description: 'A wool coat worn by A.' },
      { id: 'future', description: 'A later introduced object.' },
    ], sourceAction, sourcePassage: sourceAction,
    sourceCues: directorNarrativeSourceCues({ version: 1, source: 'current-screenplay-passage', actionOwned: true, actionText: sourceAction }), dialogue: [] };
}
function output() {
  return { connection: 'cut', sourceWindows: { 0: 0, 1: 1, 2: 2 }, dialogueWindows: {},
    openingPlacements: { a: clone(actor) },
    openingProps: { platform: prop('On the floor beneath A'), parcel: prop('On the table'),
      coat: prop('Worn on A body', 'a'), future: prop('Not yet introduced', '', false, 'hidden') },
    windows: [0, 1, 2, 3].map(index => ({ actors: { a: { performance: '', ...actor,
      pose: index === 1 ? 'Holding the parcel in the right hand' : actor.pose } },
      propChanges: index === 1 ? { parcel: { location: 'In the right hand', ownerId: 'a' } }
        : index === 2 ? { parcel: { location: 'On the table', ownerId: '' } } : {} })) };
}
function picture() {
  return { firstPicture: 'A stands on a grounded platform beside a table, wearing a wool coat, before picking up the parcel.',
    windows: [0, 1, 2, 3].map(() => ({
      camera: { shotSize: 'medium', angle: 'eye-level', movement: 'static', focusEntityId: 'a',
        framedActorIds: ['a'], endPicture: 'scene' },
      sound: { ambience: '', effects: '', music: '' } })) };
}

test('new-set opening props replace fallible custody while retaining actual support, worn objects and later state changes', () => {
  const i = input(), raw = output(), before = clone({ i, raw });
  const scope = directorShotScheduleScope(i, { contextTokens: 16384 });
  validateLocalAiOutput(raw, scope.schema);
  const current = JSON.parse(scope.messages.at(-1).content).CURRENT;
  assert.equal(current.authorOpeningProps, true);
  assert.deepEqual(current.startingState.props, before.i.startingState.props, 'World draft remains unchanged context.');
  assert.match(scope.messages[0].content, /fallible preparation proposals/);
  assert.match(scope.messages[0].content, /empty means not held or worn/);
  assert.match(scope.schema.properties.openingProps.properties.platform.properties.ownerId.description, /supporting a participant/);
  const schedule = normalizeDirectorShotSchedule(raw, i);
  assert.deepEqual(schedule.openingProps, raw.openingProps);
  assert.equal(schedule.opening.props.find(row => row.id === 'platform').ownerId, '');
  assert.equal(schedule.opening.props.find(row => row.id === 'parcel').ownerId, '');
  assert.equal(schedule.opening.props.find(row => row.id === 'coat').ownerId, 'a');
  assert.deepEqual(schedule.opening.props.find(row => row.id === 'future'), { id: 'future', ...raw.openingProps.future });
  const directionScope = directorShotTimelineScope(i, { schedule, contextTokens: 16384 });
  const directions = picture(); validateLocalAiOutput(directions, directionScope.schema);
  const result = normalizeDirectorShotTimeline(directions, i, { schedule });
  assert.deepEqual(result.timeline.opening.props, schedule.opening.props);
  assert.deepEqual(result.continuity.start.props, schedule.opening.props);
  assert.equal(result.timeline.segments[1].propChanges.parcel.ownerId, 'a', 'Physical pickup still establishes a holder.');
  assert.equal(result.timeline.segments[2].propChanges.parcel.ownerId, '', 'Putting down removes physical custody.');
  assert.equal(result.continuity.end.props.find(row => row.id === 'parcel').location, 'On the table');
  assert.equal(directorShotTimelineCurrent(result.timeline, i), true);
  assert.equal(schedule.semanticApproval, undefined, 'An authored physical draft is not semantic or pixel approval.');
  assert.deepEqual({ i, raw }, before);
});

test('complete opening object records reject omissions, unknown IDs, illegal holders and impossible absent states', () => {
  const i = input(), schema = directorShotScheduleSchema(i);
  const mutations = [raw => { delete raw.openingProps; }, raw => { delete raw.openingProps.platform; },
    raw => { raw.openingProps.unknown = prop('On the floor'); },
    ...['exists', 'location', 'ownerId', 'visibility'].map(key => raw => { delete raw.openingProps.platform[key]; }),
    raw => { raw.openingProps.platform.ownerId = 'unknown'; }, raw => { raw.openingProps.platform.location = 'x'.repeat(101); },
    raw => { raw.openingProps.platform.visibility = 'cropped'; }];
  for (const mutate of mutations) {
    const raw = output(); mutate(raw);
    assert.throws(() => validateLocalAiOutput(raw, schema), { code: 'invalid-ai-output' });
    assert.throws(() => normalizeDirectorShotSchedule(raw, i), { retryableOutput: true });
  }
  for (const mutate of [raw => { raw.openingProps.platform.exists = false; raw.openingProps.platform.visibility = 'visible'; },
    raw => { raw.openingProps.future.ownerId = 'a'; }, raw => { raw.openingProps.platform.location = ' '; }]) {
    const raw = output(); mutate(raw);
    assert.throws(() => normalizeDirectorShotSchedule(raw, i), { retryableOutput: true });
  }
});

test('opening prop authoring cannot override an inherited endpoint or a source-only timing allocation', () => {
  for (const mutate of [i => { i.newSet = false; i.inheritedStart = true; },
    i => { i.inheritedStart = true; }, i => { i.physicalSchedule = false; }, i => { i.authorOpeningProps = 'true'; }]) {
    const i = input(); mutate(i);
    assert.throws(() => directorShotScheduleSchema(i), { code: 'director_shot_timeline_invalid_input' });
  }
  const authored = input(), first = normalizeDirectorShotTimeline(picture(), authored,
    { schedule: normalizeDirectorShotSchedule(output(), authored) });
  const next = input(); delete next.authorOpeningProps; next.newSet = false; next.inheritedStart = true;
  next.startingState = clone(first.continuity.end);
  const raw = output(); raw.connection = 'continue'; delete raw.openingPlacements; delete raw.openingProps;
  const schedule = normalizeDirectorShotSchedule(raw, next);
  assert.deepEqual(schedule.opening.props, first.continuity.end.props, 'Next START inherits the accepted current END, not the world draft.');
  const override = clone(raw); override.openingProps = output().openingProps;
  assert.throws(() => validateLocalAiOutput(override, directorShotScheduleSchema(next)), { code: 'invalid-ai-output' });
  assert.throws(() => normalizeDirectorShotSchedule(override, next), { retryableOutput: true });
});

test('unflagged manual new-set initialization retains every exact opening prop unchanged', () => {
  const i = input(); delete i.authorOpeningProps;
  const raw = output(); delete raw.openingProps;
  const schedule = normalizeDirectorShotSchedule(raw, i);
  assert.deepEqual(schedule.opening.props, i.startingState.props);
  assert.equal(schedule.openingProps, undefined);
  assert.equal(directorShotScheduleSchema(i).properties.openingProps, undefined);
  assert.throws(() => normalizeDirectorShotSchedule(output(), i), { retryableOutput: true });
});

test('full authored opening binds the immutable schedule receipt and cannot be changed for camera direction', () => {
  const i = input(), raw = output(), context = { human: 'Keep the exact source and support relationships.' };
  const schedule = normalizeDirectorShotSchedule(raw, i, { context });
  const first = directorShotTimelineScope(i, { context, schedule, contextTokens: 16384 });
  assert.deepEqual(JSON.parse(first.messages.at(-1).content).CURRENT.fixedSchedule.opening.props, schedule.opening.props);
  for (const mutate of [value => { value.openingProps.platform.ownerId = 'a'; },
    value => { value.opening.props[0].ownerId = 'a'; }, value => { delete value.openingProps; }]) {
    const changed = clone(schedule); mutate(changed);
    assert.throws(() => directorShotTimelineScope(i, { context, schedule: changed, contextTokens: 16384 }), /complete current source/);
    const { scheduleDigest, ...body } = changed;
    changed.scheduleDigest = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    assert.throws(() => directorShotTimelineScope(i, { context, schedule: changed, contextTokens: 16384 }),
      error => error.code === 'director_shot_timeline_invalid_input' || error.code === 'director_shot_timeline_invalid_output');
  }
  const noFlag = clone(i); delete noFlag.authorOpeningProps;
  assert.throws(() => directorShotTimelineScope(noFlag, { context, schedule, contextTokens: 16384 }), /complete current source/);
  const changedContext = { human: 'Changed complete source context.' };
  assert.throws(() => directorShotTimelineScope(i, { context: changedContext, schedule, contextTokens: 16384 }), /complete current source/);
});

test('an empty setting authors an empty tracked-prop record without inventing a person or object', () => {
  const i = input(); i.characterIds = []; i.knownOwnerIds = []; i.startingState = { actors: [], props: [] }; i.propDefinitions = [];
  i.sourceAction = 'Snow falls across an empty plain.'; i.sourcePassage = i.sourceAction;
  i.sourceCues = directorNarrativeSourceCues({ version: 1, source: 'current-screenplay-passage', actionOwned: true, actionText: i.sourceAction });
  const raw = { connection: 'cut', sourceWindows: { 0: 0 }, dialogueWindows: {}, openingPlacements: {}, openingProps: {},
    windows: [0, 1, 2, 3].map(() => ({ actors: {}, propChanges: {} })) };
  validateLocalAiOutput(raw, directorShotScheduleSchema(i));
  const schedule = normalizeDirectorShotSchedule(raw, i);
  assert.deepEqual(schedule.opening, { actors: {}, props: [] });
  assert.deepEqual(schedule.openingProps, {});
});

test('opening-prop output reserve accounts for the complete new record at both 8K and 16K contexts', () => {
  const i = input(), unflagged = clone(i); delete unflagged.authorOpeningProps;
  assert.ok(directorShotScheduleOutputBudget(i) > directorShotScheduleOutputBudget(unflagged));
  for (const contextTokens of [8192, 16384]) {
    const scope = directorShotScheduleScope(i, { contextTokens });
    assert.equal(scope.maxTokens, directorShotScheduleOutputBudget(i));
    assert.ok(scope.inputTokens <= scope.inputBudget, `${contextTokens}: ${scope.inputTokens}/${scope.inputBudget}`);
    validateLocalAiOutput(output(), scope.schema);
    const schedule = normalizeDirectorShotSchedule(output(), i);
    const next = directorShotTimelineScope(i, { contextTokens, schedule });
    assert.ok(next.inputTokens <= next.inputBudget, `${contextTokens}: ${next.inputTokens}/${next.inputBudget}`);
  }
});
