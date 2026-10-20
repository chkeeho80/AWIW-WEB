import test from 'node:test';
import assert from 'node:assert/strict';
import { directorShotScheduleSchema, directorShotScheduleMessages, normalizeDirectorShotSchedule,
  directorShotTimelineSchema, directorShotTimelineMessages, normalizeDirectorShotTimeline,
  directorShotTimelineCurrent, directorShotTimelineBoundaries } from '../backend/director-shot-timeline.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { directorTimelineScheduleFixture } from './helpers/director-timeline-fixture.mjs';

const copy = value => structuredClone(value);
const fields = ['position', 'facing', 'travel', 'pose'];
const placement = (id, pose) => ({ id, position: id === 'maker' ? 'Left of the table.' : 'Right of the table.',
  facing: id === 'maker' ? 'Toward Partner.' : 'Toward Maker.', travel: 'Stationary.', pose });
const snapshot = actor => ({ presence: 'in-scene', ...Object.fromEntries(fields.map(key => [key, actor[key]])) });
function sourceCues(texts) {
  let cursor = 0;
  return texts.map((text, index) => { const startOffset = cursor; cursor += text.length;
    return { index, startOffset, endOffset: cursor, text }; });
}

// Deliberately authored transport/state fixtures. These tests prove which
// stage owns the exact actions and physical ledger, never their visual meaning.
function jointFixture() {
  const texts = ['Maker offers the sealed letter to Partner. ', 'Partner receives the letter from Maker. ',
    'Partner raises the letter while Maker lowers both hands. ', 'Partner keeps the letter at chest level.'];
  const input = { duration: 10, locationId: 'room', characterIds: ['maker', 'partner'], knownOwnerIds: ['maker', 'partner'],
    physicalSchedule: true, inheritedStart: true, newSet: false,
    startingState: { actors: [placement('maker', 'Right hand holds the letter.'), placement('partner', 'Both hands rest at sides.')],
      props: [{ id: 'letter', exists: true, location: 'In Maker right hand.', ownerId: 'maker', visibility: 'visible' }] },
    propDefinitions: [{ id: 'letter', description: 'One sealed cream letter.' }],
    sourceAction: texts.join(''), sourcePassage: '  原文 / e\u0301 / 두 사람의 편지 전달.\r\n' + texts.join('') + '\n  끝.',
    sourceCues: sourceCues(texts), dialogue: [{ characterId: 'partner', text: '고마워요.  잘 간직할게요.\n두 번째 줄.', delivery: 'Softly.' }] };
  const states = [
    { maker: snapshot(placement('maker', 'Right hand offers the letter.')), partner: snapshot(placement('partner', 'Both hands reach for the letter.')) },
    { maker: snapshot(placement('maker', 'Empty right hand remains extended.')), partner: snapshot(placement('partner', 'Both hands hold the letter.')) },
    { maker: snapshot(placement('maker', 'Both empty hands rest at sides.')), partner: snapshot(placement('partner', 'Both hands hold the letter at chest level.')) },
    { maker: snapshot(placement('maker', 'Both empty hands rest at sides.')), partner: snapshot(placement('partner', 'Both hands hold the letter at chest level.')) },
  ];
  const performances = [
    { maker: '  Extends the sealed letter toward Partner.  ', partner: 'Reaches with both hands toward the offered letter.' },
    { maker: 'Releases the letter into Partner hands.', partner: 'Accepts the letter and closes both hands around it.' },
    { maker: 'Lowers both hands and watches Partner.', partner: 'Lifts the letter to chest level.' },
    { maker: 'Watches Partner quietly.', partner: 'Keeps the letter at chest level.' },
  ];
  const raw = { sourceWindows: { 0: 0, 1: 1, 2: 2, 3: 3 }, dialogueWindows: { 0: 1 }, connection: 'continue',
    windows: states.map((actors, index) => ({ actors: Object.fromEntries(Object.entries(actors).map(([id, state]) =>
      [id, { performance: performances[index][id], ...copy(state) }])),
    propChanges: index === 1 ? { letter: { ownerId: 'partner', location: 'Between Partner hands.' } }
      : index === 2 ? { letter: { location: 'Between Partner hands at chest level.' } } : {} })) };
  const context = { humanAuthority: { comments: ['Keep this exact human direction. 한글 / e\u0301 /  two spaces.'],
    script: 'The original authored source stays untouched.\r\n  마지막 줄.' } };
  return { input, raw, states, performances, context };
}

function pictureReply(input) {
  return { windows: [0, 1, 2, 3].map(() => ({
    camera: { shotSize: 'medium', angle: 'eye-level', movement: 'static', focusEntityId: input.characterIds[0] || input.locationId,
      framedActorIds: [...input.characterIds], endPicture: 'scene',
      ...(!input.physicalSchedule ? { viewInstruction: 'Frame the current exchange at natural scene scale.' } : {}) },
    sound: { ambience: 'Quiet room tone.', effects: '', music: '' },
  })) };
}

function compile(f) {
  validateLocalAiOutput(f.raw, directorShotScheduleSchema(f.input));
  const schedule = normalizeDirectorShotSchedule(f.raw, f.input, { context: f.context });
  const picture = pictureReply(f.input), options = { context: f.context, schedule, deferFirstPicture: true };
  validateLocalAiOutput(picture, directorShotTimelineSchema(f.input, options));
  return { schedule, picture, options, result: normalizeDirectorShotTimeline(picture, f.input, options) };
}

test('the joint schedule owns exact simultaneous actions and their complete same-window END states', () => {
  const f = jointFixture(), original = copy(f), { schedule } = compile(f);
  const schema = directorShotScheduleSchema(f.input).properties.windows.items.properties.actors.properties;
  for (const id of f.input.characterIds) assert.deepEqual(schema[id].required, ['performance', 'presence', ...fields]);
  for (const [index, window] of schedule.windows.entries()) {
    assert.deepEqual(window.actors, f.states[index]);
    assert.deepEqual(window.performances, f.performances[index]);
    assert.deepEqual(window.propChanges, f.raw.windows[index].propChanges);
    for (const actor of Object.values(window.actors)) assert.equal(Object.hasOwn(actor, 'performance'), false);
  }
  assert.equal(schedule.windows[0].performances.maker, '  Extends the sealed letter toward Partner.  ', 'authored action whitespace is transported exactly');
  assert.deepEqual(f, original, 'normalization does not rewrite the raw action/state draft or human source');
  const request = JSON.parse(directorShotScheduleMessages(f.input, { context: f.context }).at(-1).content);
  assert.equal(request.CURRENT.sourcePassage, f.input.sourcePassage);
});

test('the camera stage copies accepted actions, END states and custody deltas without reauthoring them', () => {
  const f = jointFixture(), { schedule, picture, options, result } = compile(f);
  const cameraSchema = directorShotTimelineSchema(f.input, options).properties.windows.items;
  assert.deepEqual(cameraSchema.required, ['camera', 'sound']);
  assert.deepEqual(Object.keys(cameraSchema.properties), ['camera', 'sound']);
  for (const [index, segment] of result.timeline.segments.entries()) {
    for (const id of f.input.characterIds) {
      assert.equal(segment.actors[id].action, schedule.windows[index].performances[id]);
      assert.deepEqual(segment.actors[id].endState, schedule.windows[index].actors[id]);
    }
    assert.deepEqual(segment.propChanges, schedule.windows[index].propChanges);
  }
  assert.deepEqual(result.timeline.segments[1].dialogue[0].text, f.input.dialogue[0].text);
  assert.equal(result.continuity.end.props[0].ownerId, 'partner');
  assert.equal(result.continuity.end.props[0].location, 'Between Partner hands at chest level.');
  assert.equal(result.continuity.end.actors.find(actor => actor.id === 'partner').pose, 'Both hands hold the letter at chest level.');
  assert.deepEqual(directorShotTimelineBoundaries(result.timeline), result.continuity);
  assert.equal(directorShotTimelineCurrent(result.timeline, f.input, { context: f.context }), false,
    'the deferred first-picture camera draft is not admitted as a complete production contract');
  const complete = normalizeDirectorShotTimeline({ firstPicture: 'Two people stand beside the table with the sealed letter initially held by Maker.', ...picture },
    f.input, { schedule, context: f.context });
  assert.deepEqual(complete.timeline.segments, result.timeline.segments);
  assert.equal(directorShotTimelineCurrent(complete.timeline, f.input, { context: f.context }), true);
  const request = JSON.parse(directorShotTimelineMessages(f.input, options).at(-1).content);
  assert.deepEqual(request.CURRENT.fixedSchedule.windows.map(window => window.performances), schedule.windows.map(window => window.performances));
});

test('typed action or physical-state injection in a camera reply is rejected rather than becoming a second author', () => {
  const f = jointFixture(), { picture, options } = compile(f), schema = directorShotTimelineSchema(f.input, options);
  const injections = [
    window => { window.actors = { maker: { performance: 'Drops the letter.' } }; },
    window => { window.performances = { partner: 'Returns the letter.' }; },
    window => { window.propChanges = { letter: { ownerId: 'maker' } }; },
    window => { window.endState = { maker: snapshot(placement('maker', 'Both hands hold the letter.')) }; },
    window => { window.camera.viewInstruction = 'Partner kneels and returns the letter to Maker.'; },
    window => { window.camera.direction = 'Partner kneels and returns the letter to Maker.'; },
  ];
  for (const inject of injections) {
    const forged = copy(picture); inject(forged.windows[1]);
    assert.throws(() => validateLocalAiOutput(forged, schema), { code: 'invalid-ai-output' });
    assert.throws(() => normalizeDirectorShotTimeline(forged, f.input, options), { code: 'director_shot_timeline_invalid_output' });
  }
  assert.deepEqual(normalizeDirectorShotTimeline(picture, f.input, options).timeline.segments[1].actors.partner.action,
    f.performances[1].partner, 'rejected extra fields cannot change the accepted action');
  assert.ok(normalizeDirectorShotTimeline(picture, f.input, options).timeline.segments.every(segment => segment.camera.direction === ''),
    'physical camera prose is app-owned empty, so it cannot add an unscheduled performance');
});

test('schedule digests bind performance, END and custody together to the exact current source and human context', () => {
  const f = jointFixture(), { schedule, picture } = compile(f);
  for (const mutate of [
    value => { value.windows[1].performances.partner = 'Throws the letter away.'; },
    value => { value.windows[1].actors.partner.pose = 'Both hands rest empty at sides.'; },
    value => { value.windows[1].propChanges.letter.ownerId = 'maker'; },
    value => { value.scheduleDigest = 'not-the-current-digest'; },
  ]) {
    const changed = copy(schedule); mutate(changed);
    assert.throws(() => directorShotTimelineSchema(f.input, { schedule: changed, context: f.context, deferFirstPicture: true }),
      { code: 'director_shot_timeline_invalid_input' });
    assert.throws(() => normalizeDirectorShotTimeline(picture, f.input, { schedule: changed, context: f.context, deferFirstPicture: true }),
      { code: 'director_shot_timeline_invalid_input' });
  }
  const editedContext = copy(f.context); editedContext.humanAuthority.comments.push('A newly authored human direction.');
  assert.throws(() => normalizeDirectorShotTimeline(picture, f.input, { schedule, context: editedContext, deferFirstPicture: true }),
    { code: 'director_shot_timeline_invalid_input' });
});

test('the following shot begins with the accepted hand-held object and settled actors rather than their earlier opening', () => {
  const f = jointFixture(), first = compile(f), last = first.schedule.windows.at(-1);
  const text = 'Partner keeps the accepted letter while Maker waits beside the table.';
  const input = { ...copy(f.input), startingState: copy(first.result.continuity.end), sourceAction: text, sourcePassage: text,
    sourceCues: sourceCues([text]), dialogue: [] };
  const raw = { sourceWindows: { 0: 0 }, dialogueWindows: {}, connection: 'continue', windows: [0, 1, 2, 3].map(() => ({
    actors: Object.fromEntries(input.characterIds.map(id => [id, { performance: id === 'partner' ? 'Keeps the letter at chest level.' : 'Waits beside Partner.',
      ...copy(last.actors[id]) }])), propChanges: {},
  })) };
  const next = compile({ input, raw, context: f.context });
  assert.deepEqual(next.result.continuity.start, first.result.continuity.end);
  assert.deepEqual(next.schedule.opening.props, first.result.continuity.end.props);
  assert.equal(next.schedule.opening.props[0].ownerId, 'partner');
  assert.notDeepEqual(next.result.continuity.start, f.input.startingState, 'the hand-off consequence is preserved, not reset');
  assert.deepEqual(next.result.continuity.end, next.result.continuity.start);
});

test('a physical landscape with zero participants uses the same action/state and camera ownership boundary', () => {
  const text = 'Soft waves cross the empty shore.';
  const input = { duration: 10, locationId: 'coast', characterIds: [], startingState: { actors: [], props: [] },
    inheritedStart: true, newSet: false, physicalSchedule: true, sourceAction: text, sourcePassage: text,
    sourceCues: sourceCues([text]), dialogue: [] };
  const raw = { sourceWindows: { 0: 0 }, dialogueWindows: {}, connection: 'continue',
    windows: [0, 1, 2, 3].map(() => ({ actors: {}, propChanges: {} })) };
  const { schedule, result } = compile({ input, raw, context: { humanAuthority: { comments: [] } } });
  assert.ok(schedule.windows.every(window => Object.keys(window.actors).length === 0 && Object.keys(window.performances).length === 0));
  assert.ok(result.timeline.segments.every(segment => Object.keys(segment.actors).length === 0));
  assert.deepEqual(result.continuity, { start: { actors: [], props: [] }, end: { actors: [], props: [] } });
});

test('nonphysical source-only timing keeps the original detailed-stage action and END authorship', () => {
  const f = jointFixture(), input = { ...copy(f.input), physicalSchedule: false };
  const timingReply = { sourceWindows: copy(f.raw.sourceWindows), dialogueWindows: copy(f.raw.dialogueWindows) };
  validateLocalAiOutput(timingReply, directorShotScheduleSchema(input));
  const schedule = normalizeDirectorShotSchedule(timingReply, input, { context: f.context });
  assert.ok(schedule.windows.every(window => window.actors === undefined && window.performances === undefined));
  const picture = pictureReply(input);
  const detail = { connection: 'continue', windows: picture.windows.map((window, index) => ({ ...window,
    actors: Object.fromEntries(input.characterIds.map(id => [id, { performance: f.performances[index][id], placementChanges: copy(f.states[index][id]) }])),
    propChanges: copy(f.raw.windows[index].propChanges),
  })) };
  const options = { schedule, context: f.context }, schema = directorShotTimelineSchema(input, options);
  assert.ok(schema.properties.windows.items.properties.actors);
  assert.ok(schema.properties.windows.items.properties.propChanges);
  validateLocalAiOutput(detail, schema);
  const result = normalizeDirectorShotTimeline(detail, input, options);
  assert.equal(result.timeline.segments[1].actors.partner.action, detail.windows[1].actors.partner.performance);
  assert.deepEqual(result.timeline.segments[1].actors.partner.endState, detail.windows[1].actors.partner.placementChanges);
  assert.equal(result.continuity.end.props[0].ownerId, 'partner');
});

test('the transport helper uses explicit joint actions and never promotes accidental state fields into generated performance', () => {
  const f = jointFixture(), args = { schema: directorShotScheduleSchema(f.input), messages: directorShotScheduleMessages(f.input, { context: f.context }) };
  const windowActors = f.states.map(actors => Object.fromEntries(Object.entries(actors).map(([id, state]) =>
    [id, { ...copy(state), performance: 'An accidental property in a supplied state fixture.' }])));
  const changes = f.raw.windows.map(window => copy(window.propChanges));
  const explicit = directorTimelineScheduleFixture(args, { windowActors, windowPerformances: f.performances, windowPropChanges: changes });
  const defaulted = directorTimelineScheduleFixture(args, { windowActors, windowPropChanges: changes });
  for (const [index, window] of explicit.windows.entries()) for (const id of f.input.characterIds) {
    assert.equal(window.actors[id].performance, f.performances[index][id]);
    assert.equal(defaulted.windows[index].actors[id].performance, '', 'mock state data cannot invent or implicitly approve an action');
    assert.deepEqual(Object.fromEntries(Object.entries(window.actors[id]).filter(([key]) => key !== 'performance')), f.states[index][id]);
  }
});
