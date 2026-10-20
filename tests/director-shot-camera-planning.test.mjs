import test from 'node:test';
import assert from 'node:assert/strict';
import { directorShotTimelineMessages, directorShotTimelineScope, directorShotTimelineSchema,
  directorShotTimelineOutputBudget, normalizeDirectorShotSchedule, normalizeDirectorShotTimeline,
  directorShotTimelinePrompt } from '../backend/director-shot-timeline.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

function fixture(sourceAction, overrides = {}) {
  const actor = { presence: 'in-scene', position: 'Beside the fixed north window', facing: 'Toward the south doorway',
    travel: 'Stationary', pose: 'Seated with hands resting on knees' };
  const input = { duration: 10, characterIds: ['subject'], locationId: 'set', physicalSchedule: true,
    inheritedStart: true, newSet: false, startingState: { actors: [{ id: 'subject', ...actor }], props: [] },
    knownOwnerIds: ['subject'], propDefinitions: [], dialogue: [], sourceAction, sourcePassage: sourceAction, ...overrides };
  const context = { authority: { idea: 'Keep this exact authored idea. 한글 원문도 유지.', comments: [] },
    preparedSet: { layout: 'The north window and south doorway are fixed landmarks.' },
    immediatePreviousCamera: { shotSize: 'wide', angle: 'eye-level', movement: 'pan-left',
      focusEntityId: 'set', framedActorIds: ['subject'], direction: 'Reach the north window from the doorway.' } };
  const schedule = normalizeDirectorShotSchedule({ connection: 'continue', dialogueWindows: {},
    windows: [0, 1, 2, 3].map(() => ({ actors: Object.fromEntries(input.characterIds.map(id =>
      [id, { performance: '', ...structuredClone(actor) }])), propChanges: {} })) }, input, { context });
  return { input, context, schedule };
}

test('the existing timed camera request directs the complete take and carries every window from its preceding view', () => {
  const f = fixture('The camera pans across the hall, revealing a seated figure beside the window.'), before = structuredClone(f);
  const request = directorShotTimelineScope(f.input, { context: f.context, schedule: f.schedule, contextTokens: 8192, deferFirstPicture: true });
  const role = request.messages[0].content, current = JSON.parse(request.messages[2].content).CURRENT;
  assert.match(role, /whole-shot camera objective first from the complete CURRENT passage/);
  assert.match(role, /beginning establishes.*view reveals.*completed ending shows/);
  assert.match(role, /four time windows are successive points along this same shot/);
  assert.match(role, /Start each window from the preceding camera endpoint/);
  assert.match(role, /A static window holds its reached view; a moving window advances its stated path/);
  assert.match(role, /world position and body facing stay owned by the physical schedule/);
  assert.equal(current.sourceAction, f.input.sourceAction);
  assert.equal(current.sourcePassage, f.input.sourcePassage);
  assert.deepEqual(current.ranges, [[0, 2], [2, 5], [5, 8], [8, 10]].map(([startSeconds, endSeconds], index) => ({ index, startSeconds, endSeconds })));
  assert.deepEqual(current.fixedSchedule.windows, f.schedule.windows);
  assert.deepEqual(JSON.parse(request.messages[1].content).completeContext, f.context);
  assert.deepEqual(request.schema.required, ['windows'], 'the existing model call still returns its established window contract');
  assert.equal(request.maxTokens, directorShotTimelineOutputBudget(f.input, { deferFirstPicture: true }));
  assert.equal(request.messages.length, 3, 'whole-shot planning does not add a second request or an answer field');
  assert.ok(request.inputTokens <= request.inputBudget);
  assert.deepEqual(f, before);
});

test('authored camera changes remain literal authority and keep every existing movement available when unbound', () => {
  const source = 'The camera pans left, stops at the north window, then reverses right. Cut to an overhead view. Fade to black.';
  const f = fixture(source);
  f.context.authority.comments = [{ text: 'Use the exact reversal and cut above. End on the specified overhead view.', status: 'pending' }];
  // Recreate the accepted schedule with its current complete human context.
  const fresh = fixture(source); fresh.context = f.context;
  const actor = fresh.schedule.windows[0].actors.subject;
  fresh.schedule = normalizeDirectorShotSchedule({ connection: 'continue', dialogueWindows: {},
    windows: [0, 1, 2, 3].map(() => ({ actors: { subject: { performance: '', ...structuredClone(actor) } }, propChanges: {} })) }, fresh.input, { context: fresh.context });
  const messages = directorShotTimelineMessages(fresh.input, { context: fresh.context, schedule: fresh.schedule });
  assert.match(messages[0].content, /Exact source and complete human camera changes, cuts, reversals, reveals and closing treatments take priority/);
  assert.equal(JSON.parse(messages[2].content).CURRENT.sourceAction, source);
  assert.deepEqual(JSON.parse(messages[1].content).completeContext.authority.comments, f.context.authority.comments);
  const movement = directorShotTimelineSchema(fresh.input, { context: fresh.context, schedule: fresh.schedule })
    .properties.windows.items.properties.camera.properties.movement.enum;
  assert.ok(movement.includes('pan-left') && movement.includes('pan-right') && movement.includes('static') && movement.includes('orbit'));
  const bound = fixture('An exact authored pan-right carries through the scene.', { sourceCamera: { movement: 'pan-right' } });
  assert.deepEqual(directorShotTimelineSchema(bound.input, { context: bound.context, schedule: bound.schedule })
    .properties.windows.items.properties.camera.properties.movement.enum, ['pan-right']);
});

test('the same whole-shot directing role reaches legacy combined timing without rewriting source or human context', () => {
  const f = fixture('The fixed camera watches a seated figure while light changes in the room.');
  delete f.input.physicalSchedule;
  const messages = directorShotTimelineMessages(f.input, { context: f.context });
  assert.match(messages[0].content, /whole-shot camera objective first from the complete CURRENT passage/);
  assert.match(messages[0].content, /Return the existing windows only/);
  assert.equal(JSON.parse(messages[2].content).CURRENT.sourceAction, f.input.sourceAction);
  assert.deepEqual(JSON.parse(messages[1].content).completeContext, f.context);
});

test('physical composition closes camera action authorship while exact human camera paths and source stay available', () => {
  const source = '  The camera tracks behind the seated figure, circles the doorway, then reveals the north window.\r\n원문 Ω 😀 끝.  ';
  const f = fixture(source);
  f.context.authority.comments = [{ text: '  카메라는 문 뒤에서 출발.\nFollow the specified reveal without rewriting this human direction.  ', status: 'pending' }];
  const actor = f.schedule.windows[0].actors.subject;
  f.schedule = normalizeDirectorShotSchedule({ connection: 'continue', dialogueWindows: {},
    windows: [0, 1, 2, 3].map(() => ({ actors: { subject: { performance: '', ...structuredClone(actor) } }, propChanges: {} })) }, f.input, { context: f.context });
  const before = structuredClone(f), options = { context: f.context, schedule: f.schedule, deferFirstPicture: true };
  const schema = directorShotTimelineSchema(f.input, options), fields = schema.properties.windows.items.properties.camera;
  assert.equal(fields.properties.viewInstruction, undefined);
  assert.equal(fields.properties.direction, undefined);
  assert.equal(fields.additionalProperties, false);
  const picture = { windows: ['tracking', 'orbit', 'pan-left', 'static'].map(movement => ({
    camera: { shotSize: 'wide', angle: 'eye-level', movement, focusEntityId: 'set', framedActorIds: ['subject'], endPicture: 'scene' },
    sound: { ambience: '', effects: '', music: '' },
  })) };
  validateLocalAiOutput(picture, schema);
  const result = normalizeDirectorShotTimeline(picture, f.input, options);
  assert.deepEqual(result.timeline.segments.map(segment => segment.camera.movement), ['tracking', 'orbit', 'pan-left', 'static']);
  assert.ok(result.timeline.segments.every(segment => segment.camera.direction === '' && segment.actors.subject.action === ''));
  assert.deepEqual(result.continuity.start, result.continuity.end, 'changing the camera does not create actor travel or a new settled pose');
  for (const key of ['viewInstruction', 'direction']) {
    const forged = structuredClone(picture); forged.windows[1].camera[key] = 'The figure kneels and lifts an unseen object.';
    assert.throws(() => validateLocalAiOutput(forged, schema), { code: 'invalid-ai-output' });
    assert.throws(() => normalizeDirectorShotTimeline(forged, f.input, options), { code: 'director_shot_timeline_invalid_output' });
  }
  const messages = directorShotTimelineMessages(f.input, options);
  assert.equal(JSON.parse(messages[2].content).CURRENT.sourcePassage, source);
  assert.deepEqual(JSON.parse(messages[1].content).completeContext.authority, f.context.authority);
  assert.deepEqual(JSON.parse(messages[1].content).completeContext.immediatePreviousCamera, f.context.immediatePreviousCamera);
  const complete = normalizeDirectorShotTimeline({ firstPicture: 'The seated figure waits beside the fixed north window.', ...picture },
    f.input, { context: f.context, schedule: f.schedule });
  assert.ok(directorShotTimelinePrompt(complete.timeline, { sourceAction: source }).startsWith('Source action:\n' + source));
  assert.equal(result.timeline.passed, undefined, 'a closed transport authoring role grants no semantic or pixel approval');
  assert.deepEqual(f, before);
});

test('zero-participant physical views retain pans and reveals without requiring camera action prose', () => {
  const f = fixture('The camera pans over the empty coast, revealing the cliffs and sea.',
    { characterIds: [], knownOwnerIds: [], startingState: { actors: [], props: [] } });
  const options = { context: f.context, schedule: f.schedule, deferFirstPicture: true }, schema = directorShotTimelineSchema(f.input, options);
  const picture = { windows: [0, 1, 2, 3].map(() => ({ camera: { shotSize: 'wide', angle: 'high-angle', movement: 'pan-left',
    focusEntityId: 'set', framedActorIds: [], endPicture: 'scene' }, sound: { ambience: 'Waves roll against the shore.', effects: '', music: '' } })) };
  validateLocalAiOutput(picture, schema);
  const result = normalizeDirectorShotTimeline(picture, f.input, options);
  assert.ok(result.timeline.segments.every(segment => segment.camera.direction === '' && segment.camera.movement === 'pan-left'));
  assert.ok(result.timeline.segments.every(segment => Object.keys(segment.actors).length === 0));
  assert.deepEqual(result.continuity, { start: { actors: [], props: [] }, end: { actors: [], props: [] } });
  const request = JSON.parse(directorShotTimelineMessages(f.input, options).at(-1).content).CURRENT;
  assert.equal(request.sourcePassage, f.input.sourcePassage);
  assert.ok(request.cameraChoicesByWindow.every(window => window.eligibleActorIds.length === 0));
});

test('picture treatment defines a visible dark scene separately from black presentation while preserving an authored intermediate black frame', () => {
  const source = 'The seated figure remains beside the north window in dim night light. The view continues after an intentional black interval.';
  const f = fixture(source);
  f.context.authority.comments = [{ text: 'Keep a fully black presentation at the second window endpoint, then show the same night room again. 한글 그대로 Ω' }];
  f.context.authority.unknownPresentation = { exact: '  This complete authored metadata stays unchanged.  ' };
  const actor = f.schedule.windows[0].actors.subject;
  f.schedule = normalizeDirectorShotSchedule({ connection: 'continue', dialogueWindows: {},
    windows: [0, 1, 2, 3].map(() => ({ actors: { subject: { performance: '', ...structuredClone(actor) } }, propChanges: {} })) }, f.input, { context: f.context });
  const before = structuredClone(f), options = { context: f.context, schedule: f.schedule, deferFirstPicture: true };
  const request = directorShotTimelineScope(f.input, { ...options, contextTokens: 8192 });
  const treatment = request.schema.properties.windows.items.properties.camera.properties.endPicture;
  assert.deepEqual(treatment.enum, ['scene', 'black'], 'Clarifying the field does not remove either presentation choice.');
  assert.match(treatment.description, /scene=visible world, even night/);
  assert.match(treatment.description, /black=full-black presentation/);
  assert.match(request.messages[0].content, /endPicture=black is a full-black presentation, distinct from physical END/);
  assert.equal(JSON.parse(request.messages.at(-1).content).CURRENT.sourcePassage, source);
  assert.deepEqual(JSON.parse(request.messages[1].content).completeContext.authority, f.context.authority);
  const picture = { windows: [0, 1, 2, 3].map(index => ({ camera: { shotSize: 'wide', angle: 'eye-level', movement: 'static',
    focusEntityId: 'set', framedActorIds: ['subject'], endPicture: index === 1 ? 'black' : 'scene' },
    sound: { ambience: '', effects: '', music: '' } })) };
  validateLocalAiOutput(picture, request.schema);
  const result = normalizeDirectorShotTimeline(picture, f.input, options);
  assert.deepEqual(result.timeline.segments.map(segment => segment.camera.endPicture), ['scene', 'black', 'scene', 'scene'],
    'A current human black presentation is not globally banned, forced to the final window, or silently rewritten.');
  assert.deepEqual(result.continuity.start, result.continuity.end);
  const complete = normalizeDirectorShotTimeline({ firstPicture: 'A seated figure beside the north window in dim night light.', ...picture },
    f.input, { context: f.context, schedule: f.schedule });
  assert.ok(directorShotTimelinePrompt(complete.timeline).includes('end picture black'));
  assert.equal(result.semanticApproval, undefined);
  assert.deepEqual(f, before);
});

test('source-bound ordinary night pictures and terminal fade retain their existing exact treatments without a new native choice', () => {
  for (const kind of ['scene', 'fade-to-black']) {
    const source = kind === 'scene' ? 'A night view keeps the coast visible under dim moonlight.' : 'The coast remains visible. Fade to black.';
    const sourcePictureTreatment = kind === 'scene' ? { kind } : { kind, evidence: 'Fade to black.' };
    const f = fixture(source, { characterIds: [], knownOwnerIds: [], startingState: { actors: [], props: [] }, sourcePictureTreatment });
    const before = structuredClone(f), options = { context: f.context, schedule: f.schedule, deferFirstPicture: true };
    const schema = directorShotTimelineSchema(f.input, options);
    assert.equal(schema.properties.windows.items.properties.camera.properties.endPicture, undefined);
    const picture = { windows: [0, 1, 2, 3].map(() => ({ camera: { shotSize: 'wide', angle: 'eye-level', movement: 'static',
      focusEntityId: 'set', framedActorIds: [] }, sound: { ambience: '', effects: '', music: '' } })) };
    validateLocalAiOutput(picture, schema);
    const result = normalizeDirectorShotTimeline(picture, f.input, options);
    assert.deepEqual(result.timeline.segments.map(segment => segment.camera.endPicture), kind === 'scene'
      ? ['scene', 'scene', 'scene', 'scene'] : ['scene', 'scene', 'scene', 'black']);
    const messages = directorShotTimelineMessages(f.input, options);
    assert.deepEqual(JSON.parse(messages.at(-1).content).CURRENT.sourcePictureTreatment, sourcePictureTreatment);
    assert.equal(JSON.parse(messages.at(-1).content).CURRENT.sourcePassage, source);
    assert.deepEqual(result.continuity, { start: { actors: [], props: [] }, end: { actors: [], props: [] } });
    assert.deepEqual(f, before);
  }
});
