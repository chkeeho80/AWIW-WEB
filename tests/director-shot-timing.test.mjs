import test from 'node:test';
import assert from 'node:assert/strict';
import { directorShotMessages, directorShotsSchema, normalizeDirectorShots } from '../backend/director-plan.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const limits = { minSeconds: 4, maxSeconds: 15 };
const slots = [5.43, 5.43, 9.14, 8.29, 10, 10.85, 5.43, 5.43].map((duration, index) => ({ id: `shot_${index}`, duration }));
const generated = (expected = slots) => ({ shots: expected.map(slot => ({ ...slot, title: 'Cross the room', description: 'The courier crosses to the doorway.',
  prompt: 'A courier in a red coat crosses the room and pauses at the doorway.', connection: 'cut' })) });

test('fixed timing compiles the exact sixty-second allocation through numeric rounding or changed AI echoes', () => {
  const value = generated(), before = structuredClone(slots);
  value.shots.forEach((shot, index) => { shot.duration = index === 5 ? 17 : Math.round(shot.duration); });
  const schema = directorShotsSchema(slots, undefined, limits, [], { fixedDurations: true });
  assert.doesNotThrow(() => validateLocalAiOutput(value, schema));
  const result = normalizeDirectorShots(value, slots, { language: 'English', fixedDurations: true, limits });
  assert.deepEqual(result.shots.map(shot => shot.duration), slots.map(shot => shot.duration));
  assert.equal(result.shots.reduce((sum, shot) => sum + shot.duration, 0), 60);
  assert.equal(result.shots[5].prompt, value.shots[5].prompt);
  assert.deepEqual(slots, before);
});

test('automatic continuity repairs retain timing and applied comments without losing unrelated shot data', () => {
  const expected = [{ ...slots[0], sourceId: 'original-image', lastSourceId: 'last-frame' }], value = generated(expected);
  delete value.shots[0].sourceId; delete value.shots[0].lastSourceId;
  value.shots[0].duration = 3; value.appliedCommentIds = ['fix-camera'];
  const comments = [{ id: 'fix-camera', text: 'Keep the camera steady.' }];
  validateLocalAiOutput(value, directorShotsSchema(expected, comments, limits, [], { fixedDurations: true }));
  const result = normalizeDirectorShots(value, expected, { language: 'English', fixedDurations: true, limits, comments });
  assert.equal(result.shots[0].duration, 5.43);
  assert.equal(result.shots[0].sourceId, 'original-image');
  assert.equal(result.shots[0].lastSourceId, 'last-frame');
  assert.deepEqual(result.appliedCommentIds, ['fix-camera']);
});

test('AI repairs and explicit revisions preserve owned generated material identities without changing their input or inventing attachments', () => {
  for (const fixedDurations of [true, false]) {
    const expected = [{ ...slots[0], sourceId: 'film-opening', generatedReferenceIds: ['film-character','film-location','film-opening'] }];
    const before = structuredClone(expected), value = generated(expected);
    delete value.shots[0].sourceId; delete value.shots[0].generatedReferenceIds;
    value.shots[0].prompt = 'The courier in a red coat takes one step and stops at the doorway.';
    const schema = directorShotsSchema(expected, undefined, limits, [], { fixedDurations });
    assert.equal(schema.properties.shots.items.properties.generatedReferenceIds, undefined);
    validateLocalAiOutput(value, schema);
    const result = normalizeDirectorShots(value, expected, { language: 'English', fixedDurations, limits });
    assert.equal(result.shots[0].prompt, value.shots[0].prompt);
    assert.equal(result.shots[0].sourceId, 'film-opening');
    assert.deepEqual(result.shots[0].generatedReferenceIds, before[0].generatedReferenceIds);
    result.shots[0].generatedReferenceIds.push('detached-test-copy');
    assert.deepEqual(expected, before);
    const fresh = normalizeDirectorShots(generated([slots[0]]), [slots[0]], { language: 'English', fixedDurations, limits });
    assert.equal(fresh.shots[0].generatedReferenceIds, undefined);
  }
});

test('editable user timing keeps normal profile validation and permits intentional valid changes', () => {
  const expected = [slots[0]], value = generated(expected), schema = directorShotsSchema(expected, undefined, limits);
  value.shots[0].duration = 7;
  validateLocalAiOutput(value, schema);
  assert.equal(normalizeDirectorShots(value, expected, { language: 'English', limits }).shots[0].duration, 7);
  for (const duration of [3.99, 15.01, 17]) {
    value.shots[0].duration = duration;
    assert.throws(() => validateLocalAiOutput(value, schema));
    assert.throws(() => normalizeDirectorShots(value, expected, { language: 'English', limits }), error => error.retryableOutput === true);
  }
});

test('fixed compilation rejects invalid app allocations and non-numeric model output', () => {
  for (const duration of [3.22, 15.01, NaN, Infinity]) {
    const expected = [{ ...slots[0], duration }], value = generated([slots[0]]);
    assert.throws(() => directorShotsSchema(expected, undefined, limits, [], { fixedDurations: true }), error => error.code === 'director_invalid_shot_allocation');
    assert.throws(() => normalizeDirectorShots(value, expected, { language: 'English', fixedDurations: true, limits }), error => error.code === 'director_invalid_shot_allocation');
  }
  for (const duration of ['5.43', null, undefined, NaN]) {
    const value = generated([slots[0]]); value.shots[0].duration = duration;
    assert.throws(() => normalizeDirectorShots(value, [slots[0]], { language: 'English', fixedDurations: true, limits }), error => error.retryableOutput === true);
  }
});

test('fixed timing does not loosen shot identities, English directions or applied-comment ownership', () => {
  const expected = [slots[0]], options = { language: 'English', fixedDurations: true, limits };
  const wrongId = generated(expected); wrongId.shots[0].id = 'different-shot';
  assert.throws(() => normalizeDirectorShots(wrongId, expected, options), /identities/);
  const wrongPrompt = generated(expected); wrongPrompt.shots[0].prompt = '문을 열고 들어갑니다.';
  assert.throws(() => normalizeDirectorShots(wrongPrompt, expected, options), /English/);
  const wrongComments = generated(expected); wrongComments.appliedCommentIds = ['invented-comment'];
  assert.throws(() => normalizeDirectorShots(wrongComments, expected, { ...options, comments: [{ id: 'real-comment' }] }), /supplied comments/);
});

test('fixed automatic repair instructions own exact timing while user revisions remain editable', () => {
  const story = { title: 'Delivery', script: 'The courier crosses the room.', bible: 'Keep the red coat.' };
  const scene = { id: 'scene', title: 'Crossing', shots: [slots[0]] }, project = { language: 'English', references: [] };
  const fixed = JSON.parse(directorShotMessages(project, story, scene, null, { currentShots: generated([slots[0]]).shots, limits, fixedDurations: true })[1].content);
  assert.match(fixed.instruction, /app owns.*decimal places/);
  assert.match(fixed.instruction, /Fit or simplify action and dialogue/);
  const editable = JSON.parse(directorShotMessages(project, story, scene, null, { currentShots: generated([slots[0]]).shots, limits })[1].content);
  assert.match(editable.instruction, /4–15 second limits/);
  assert.doesNotMatch(editable.instruction, /retain each allocated duration exactly/);
});
