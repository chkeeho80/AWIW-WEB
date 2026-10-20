import test from 'node:test';
import assert from 'node:assert/strict';
import { directorShotScheduleSchema, directorShotScheduleMessages, normalizeDirectorShotSchedule,
  directorShotTimelineScope, normalizeDirectorShotTimeline } from '../backend/director-shot-timeline.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { directorTimelineFixture } from './helpers/director-timeline-fixture.mjs';

function fixture({ ownerId = 'keeper', visibility = 'visible', exists = true, actors = true } = {}) {
  const sourceAction = 'The source-prescribed action changes the object state. 원문 Ω 😀 stays complete.';
  const actor = { presence: 'in-scene', position: 'Beside the established support', facing: 'Toward the object',
    travel: 'Stationary', pose: 'Standing ready for the current action' };
  const input = { duration: 10, characterIds: actors ? ['keeper'] : [], locationId: 'room',
    inheritedStart: true, newSet: false, physicalSchedule: true,
    startingState: { actors: actors ? [{ id: 'keeper', ...Object.fromEntries(Object.entries(actor).filter(([key]) => key !== 'presence')) }] : [],
      props: [{ id: 'item', exists, location: 'At the source-prescribed support', ownerId, visibility }] },
    knownOwnerIds: ['keeper'], propDefinitions: [{ id: 'item', description: 'A complete source-owned object description. 原文.' }],
    sourceAction, sourcePassage: sourceAction,
    sourceCues: [{ index: 0, startOffset: 0, endOffset: sourceAction.length, text: sourceAction }], dialogue: [] };
  const raw = { sourceWindows: { 0: 3 }, dialogueWindows: {}, connection: 'continue',
    windows: [0, 1, 2, 3].map(() => ({ actors: actors ? { keeper: { performance: '', ...structuredClone(actor) } } : {}, propChanges: {} })) };
  return { input, raw };
}

test('physical scheduling rejects a sparse disappearance retaining a holder before picture rendering, with a retryable exact window correction', () => {
  const { input, raw } = fixture();
  raw.windows[3].propChanges.item = { exists: false, visibility: 'hidden' };
  const original = structuredClone({ input, raw });
  validateLocalAiOutput(raw, directorShotScheduleSchema(input), 'the response is typed JSON but has an impossible composed END');
  let correction;
  assert.throws(() => normalizeDirectorShotSchedule(raw, input), error => {
    correction = error.message;
    return error.code === 'director_shot_timeline_invalid_output' && error.statusCode === 422 && error.retryableOutput === true
      && correction.includes('windows[3] (8–10 seconds) propChanges.item') && correction.includes('nonexistent prop');
  });
  const messages = directorShotScheduleMessages(input, { correction });
  assert.equal(JSON.parse(messages[1].content).correction, correction, 'the existing generateAi correction receives this normalization error');
  const current = JSON.parse(messages[2].content).CURRENT;
  assert.equal(current.sourceAction, input.sourceAction); assert.equal(current.sourcePassage, input.sourcePassage);
  assert.deepEqual(current.sourceCues, input.sourceCues); assert.deepEqual(current.startingState.props, input.startingState.props);
  assert.deepEqual({ input, raw }, original, 'rejecting output never edits source, incoming START or the archived rejected candidate');

  const repaired = structuredClone(raw);
  repaired.windows[3].propChanges.item = { exists: true, visibility: 'hidden' };
  const accepted = normalizeDirectorShotSchedule(repaired, input);
  assert.equal(accepted.windows[3].propChanges.item.exists, true);
  assert.equal(accepted.opening.props[0].ownerId, 'keeper');
  assert.equal(accepted.windows.flatMap(window => window.sourceCues).map(cue => cue.text).join(''), input.sourceAction);
  const scope = directorShotTimelineScope(input, { schedule: accepted, contextTokens: 16384 });
  const directed = normalizeDirectorShotTimeline(directorTimelineFixture(scope), input, { schedule: accepted });
  assert.deepEqual(directed.continuity.end.props[0], { ...input.startingState.props[0], visibility: 'hidden' });
  assert.deepEqual({ input, raw }, original);
});

test('physical scheduling rejects nonexistent visible objects and every unsupported held visibility without object-name exceptions', () => {
  for (const [ownerId, visibility] of [['', 'visible'], ['keeper', 'visible'], ['keeper', 'hidden'], ['keeper', 'offscreen']]) {
    const { input, raw } = fixture({ ownerId: '' });
    input.startingState.props[0].id = 'arbitrary_object'; input.propDefinitions[0].id = 'arbitrary_object';
    raw.windows[2].propChanges.arbitrary_object = { exists: false, ownerId, visibility };
    const original = structuredClone({ input, raw });
    validateLocalAiOutput(raw, directorShotScheduleSchema(input));
    assert.throws(() => normalizeDirectorShotSchedule(raw, input), error => error.retryableOutput === true
      && error.message.includes('windows[2] (5–8 seconds) propChanges.arbitrary_object'));
    assert.deepEqual({ input, raw }, original);
  }
  const sparse = fixture({ ownerId: '' });
  sparse.raw.windows[1].propChanges.item = { exists: false };
  assert.throws(() => normalizeDirectorShotSchedule(sparse.raw, sparse.input), error => error.retryableOutput === true
    && error.message.includes('windows[1] (2–5 seconds) propChanges.item'),
  'the existence-only delta must check visibility retained from the preceding physical state');
});

test('holder-presence projection cannot hide an impossible nonexistent held object before scheduling validates it', () => {
  const { input, raw } = fixture({ ownerId: '', actors: false });
  input.sourceOwnedPropPresence = true;
  raw.windows[0].propChanges.item = { exists: false, ownerId: 'keeper', visibility: 'visible' };
  assert.throws(() => normalizeDirectorShotSchedule(raw, input), error => error.retryableOutput === true
    && error.message.includes('windows[0] (0–2 seconds) propChanges.item'));
  assert.equal(raw.windows[0].propChanges.item.visibility, 'visible', 'failed input is not silently projected offscreen to pass');
});

test('existing hidden or offscreen held objects remain valid and an actual disappearance clears custody and visibility together', () => {
  for (const visibility of ['hidden', 'offscreen']) {
    const { input, raw } = fixture();
    raw.windows[1].propChanges.item = { visibility };
    const original = structuredClone({ input, raw });
    const accepted = normalizeDirectorShotSchedule(raw, input);
    assert.deepEqual(accepted.windows[1].propChanges.item, { visibility });
    const scope = directorShotTimelineScope(input, { schedule: accepted, contextTokens: 16384 });
    const directed = normalizeDirectorShotTimeline(directorTimelineFixture(scope), input, { schedule: accepted });
    assert.deepEqual(directed.continuity.end.props[0], { ...input.startingState.props[0], visibility });
    assert.deepEqual({ input, raw }, original);

    raw.windows[3].propChanges.item = { exists: false, ownerId: '', visibility };
    const absent = normalizeDirectorShotSchedule(raw, input);
    const absentScope = directorShotTimelineScope(input, { schedule: absent, contextTokens: 16384 });
    const result = normalizeDirectorShotTimeline(directorTimelineFixture(absentScope), input, { schedule: absent });
    assert.deepEqual(result.continuity.end.props[0], { ...input.startingState.props[0], exists: false, ownerId: '', visibility });
    assert.equal(result.timeline.sourceCues[0].text, input.sourceAction);
  }
});

test('an empty physical scene and unheld nonexistent hidden/offscreen objects add no actor or body requirement', () => {
  for (const visibility of ['hidden', 'offscreen']) {
    const { input, raw } = fixture({ exists: false, ownerId: '', visibility, actors: false });
    const original = structuredClone({ input, raw });
    const schedule = normalizeDirectorShotSchedule(raw, input);
    assert.deepEqual(schedule.opening.actors, {});
    assert.deepEqual(schedule.opening.props, input.startingState.props);
    assert.ok(schedule.windows.every(window => Object.keys(window.actors).length === 0));
    assert.deepEqual({ input, raw }, original);
  }
  const empty = fixture({ ownerId: '', actors: false });
  empty.input.startingState.props = []; empty.input.propDefinitions = [];
  const noObjects = normalizeDirectorShotSchedule(empty.raw, empty.input);
  assert.deepEqual(noObjects.opening, { actors: {}, props: [] });
  assert.ok(noObjects.windows.every(window => Object.keys(window.propChanges).length === 0));
});
