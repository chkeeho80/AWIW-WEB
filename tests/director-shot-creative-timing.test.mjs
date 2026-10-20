import test from 'node:test';
import assert from 'node:assert/strict';
import { directorShotScheduleSchema, directorShotScheduleMessages, directorShotScheduleScope,
  normalizeDirectorShotSchedule, directorShotTimelineScope, normalizeDirectorShotTimeline,
  directorShotTimelineCurrent } from '../backend/director-shot-timeline.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const clone = value => structuredClone(value);
const actor = { presence: 'in-scene', position: 'Beside the gate', facing: 'Toward the path', travel: 'stationary', pose: 'Standing with hands at sides' };
function fixture(parts = ['A waits beside the gate. ', 'A wears a blue coat. ', 'Rain falls steadily. ', 'A turns toward the path.']) {
  let offset = 0;
  const sourceCues = parts.map((text, index) => { const cue = { index, text, startOffset: offset, endOffset: offset + text.length }; offset = cue.endOffset; return cue; });
  const sourceAction = parts.join('');
  return { duration: 10, characterIds: ['a'], locationId: 'set', physicalSchedule: true,
    newSet: false, inheritedStart: true, creativeSourceTiming: true,
    startingState: { actors: [{ id: 'a', ...Object.fromEntries(Object.entries(actor).filter(([key]) => key !== 'presence')) }], props: [] },
    sourceAction, sourcePassage: sourceAction, sourceCues, dialogue: [] };
}
function raw(i, roles = ['established-condition', 'established-condition', 'established-condition', 'performed-event']) {
  // Explicitly authored transport interpretations of these test sources, not
  // inference-quality evidence or semantic/video approval.
  const roleEvidence = {
    'established-condition': 'This complete cue supplies an existing setting, appearance or ongoing state.',
    'performed-event': 'This complete cue supplies an actual action or change during the shot.',
    'closing-cue': 'This complete cue explicitly ends the presented view.',
  };
  return { ...(i.creativeSourceTiming ? { sourceRoles: { cues: Object.fromEntries(i.sourceCues.map(cue => [String(cue.index), {
    role: roles[cue.index], evidence: roleEvidence[roles[cue.index]],
  }])) } } : {}), sourceWindows: { 0: 0, 1: 2, 2: 3, 3: 1 }, dialogueWindows: Object.fromEntries(i.dialogue.map((_, index) => [String(index), index + 1])),
    connection: 'continue', windows: [0, 1, 2, 3].map(() => ({ actors: Object.fromEntries(i.characterIds.map(id => [id, { performance: '', ...clone(actor) }])), propChanges: {} })) };
}
function picture(i) {
  return { firstPicture: 'A stands beside a gate under steady rain, wearing a blue coat.',
    windows: [0, 1, 2, 3].map(() => ({ camera: { shotSize: 'medium', angle: 'eye-level', movement: 'static', focusEntityId: i.characterIds[0] || 'set',
        framedActorIds: [...i.characterIds], framedPropIds: [], viewInstruction: 'Hold the actors and the gate in the same steady view.', endPicture: 'scene' },
      sound: { ambience: '', effects: '', music: '' } })) };
}

test('creative condition-only prose can map independently while retaining complete source and fallible role evidence', () => {
  for (const parts of [undefined,
    ['A dog waits on the deck. ', 'Its fur is white. ', 'Snow falls steadily. ', 'The dog turns toward the doorway.'],
    ['The valley lies between two hills. ', 'Distant trees are dark green. ', 'Mist fills the valley. ', 'Light moves across the eastern hill.']]) {
    const i = fixture(parts), value = raw(i);
    if (parts?.[0].startsWith('The valley')) { i.characterIds = []; i.startingState.actors = []; value.windows.forEach(window => { window.actors = {}; }); }
    const before = clone({ i, value });
    const schedule = normalizeDirectorShotSchedule(value, i);
    validateLocalAiOutput(value, directorShotScheduleSchema(i));
    assert.deepEqual(schedule.sourceWindows, value.sourceWindows);
    assert.deepEqual(schedule.windows.map(window => window.sourceCues.map(cue => cue.index)), [[0], [3], [1], [2]]);
    assert.deepEqual(schedule.windows.flatMap(window => window.sourceCues).sort((a, b) => a.index - b.index), i.sourceCues);
    assert.equal(schedule.semanticApproval, undefined, 'Timing normalization does not approve generated semantics or pixels.');
    assert.equal(schedule.sourceRoles.semanticApproval, false);
    assert.deepEqual(schedule.sourceRoles.cues.map(cue => cue.parts[0].role), ['established-condition', 'established-condition', 'established-condition', 'performed-event']);
    assert.deepEqual({ i, value }, before);
  }
  const i = fixture(), original = clone(i), value = raw(i), scope = directorShotScheduleScope(i, { contextTokens: 16384 });
  const current = JSON.parse(scope.messages.at(-1).content).CURRENT;
  assert.equal(current.creativeSourceTiming, true);
  assert.equal(current.sourceAction, i.sourceAction);
  assert.deepEqual(current.sourceCues, i.sourceCues);
  assert.match(scope.messages[0].content, /role labels are fallible planning annotations, not timing authority/);
  assert.match(scope.messages[0].content, /Independent timed Plan review checks the realization/);
  assert.match(scope.messages[0].content, /causal order/);
  assert.doesNotMatch(scope.messages[0].content, /once to windows 0–3 in written\/sourceSequence order/);
  const schedule = normalizeDirectorShotSchedule(value, i), result = normalizeDirectorShotTimeline(picture(i), i, { schedule });
  assert.deepEqual(result.timeline.sourceCues, i.sourceCues);
  assert.equal(result.timeline.sourceRolePartition.semanticApproval, false);
  assert.deepEqual(result.timeline.segments.map(segment => segment.sourceCues), schedule.windows.map(window => window.sourceCues));
  assert.equal(directorShotTimelineCurrent(result.timeline, i), true);
  assert.deepEqual(i, original);
});

test('creative timing preserves fallible proposals while an explicit source sequence enforces chronology', () => {
  const i = fixture(['The door is closed. ', 'A opens the door. ', 'A walks through the doorway. ', 'The walls are blue.']);
  const v = raw(i, ['established-condition', 'performed-event', 'performed-event', 'established-condition']);
  v.sourceWindows = { 0: 3, 1: 1, 2: 2, 3: 0 };
  const before = clone(v), schema = directorShotScheduleSchema(i);
  validateLocalAiOutput(v, schema);
  const accepted = normalizeDirectorShotSchedule(v, i);
  assert.deepEqual(accepted.sourceWindows, v.sourceWindows, 'The existing door and wall descriptions do not consume chronological action slots.');
  const reversed = clone(v); reversed.sourceWindows[1] = 2; reversed.sourceWindows[2] = 1;
  validateLocalAiOutput(reversed, schema);
  const proposal = normalizeDirectorShotSchedule(reversed, i);
  assert.deepEqual(proposal.sourceWindows, reversed.sourceWindows);
  assert.equal(proposal.semanticApproval, undefined);
  assert.equal(proposal.sourceRoles.semanticApproval, false, 'A role label cannot approve or reject the causal meaning of a proposal.');
  const authored = { ...i, sourceSequence: i.sourceCues.map(cue => ({ kind: 'cue', index: cue.index })) };
  const chronological = { ...clone(v), sourceWindows: { 0: 0, 1: 1, 2: 2, 3: 3 } };
  normalizeDirectorShotSchedule(chronological, authored);
  chronological.sourceWindows[1] = 2; chronological.sourceWindows[2] = 1;
  assert.throws(() => normalizeDirectorShotSchedule(chronological, authored), error => error.retryableOutput
    && /interleaved sourceSequence/.test(error.message));
  assert.deepEqual(v, before, 'Neither path rewrites the complete original source or role proposal.');
});

test('manual or unflagged source still requires its exact written chronology', () => {
  const i = fixture(); delete i.creativeSourceTiming;
  assert.throws(() => normalizeDirectorShotSchedule(raw(i), i), /written order/);
  assert.match(directorShotScheduleMessages(i)[0].content, /in written\/sourceSequence order/);
});

test('creative timing still requires exact once-only bounded cue grounding and complete source authority', () => {
  const i = fixture(), valid = raw(i), schema = directorShotScheduleSchema(i);
  for (const mutate of [v => { delete v.sourceWindows[2]; }, v => { v.sourceWindows[4] = 1; },
    v => { v.sourceWindows[2] = -1; }, v => { v.sourceWindows[2] = 4; }, v => { v.sourceWindows[2] = 1.5; }]) {
    const v = clone(valid); mutate(v);
    assert.throws(() => validateLocalAiOutput(v, schema), { code: 'invalid-ai-output' });
    assert.throws(() => normalizeDirectorShotSchedule(v, i), { retryableOutput: true });
  }
  const incomplete = clone(i); incomplete.sourceCues.pop();
  assert.throws(() => directorShotScheduleSchema(incomplete), /complete ordered exact/);
});

test('creative prose does not reorder exact speech or override an explicit interleaved source sequence', () => {
  const i = fixture(); i.dialogue = [{ characterId: 'a', text: '첫 대사 그대로.', delivery: 'Quietly.' }, { characterId: 'a', text: 'Second exact line.', delivery: 'Calmly.' }];
  const v = raw(i), accepted = normalizeDirectorShotSchedule(v, i);
  assert.deepEqual(accepted.windows.flatMap(window => window.dialogue).map(line => line.text), i.dialogue.map(line => line.text));
  const reversedSpeech = clone(v); reversedSpeech.dialogueWindows = { 0: 2, 1: 1 };
  assert.throws(() => normalizeDirectorShotSchedule(reversedSpeech, i), /source line once in its complete written order/);
  i.sourceSequence = i.sourceCues.map(cue => ({ kind: 'cue', index: cue.index })).concat(i.dialogue.map((_, index) => ({ kind: 'dialogue', index })));
  assert.throws(() => normalizeDirectorShotSchedule(v, i), /interleaved sourceSequence/);
  const messages = directorShotScheduleMessages(i);
  assert.deepEqual(JSON.parse(messages.at(-1).content).CURRENT.sourceSequence, i.sourceSequence,
    'The complete authored interleaving remains literal input rather than a prose-order guess.');
  assert.match(messages[0].content, /full temporal\/human instructions/);
});

test('typed terminal treatment retains its final-window authority even in descriptive prose', () => {
  const i = fixture(['A waits beside the gate. ', 'The view fades completely to black. ', 'Rain continues. ', 'The gate is wooden.']);
  i.sourcePictureTreatment = { kind: 'fade-to-black', evidence: i.sourceCues[1].text.trim() };
  const v = raw(i, ['established-condition', 'closing-cue', 'established-condition', 'established-condition']); v.sourceWindows = { 0: 0, 1: 3, 2: 2, 3: 1 };
  validateLocalAiOutput(v, directorShotScheduleSchema(i));
  normalizeDirectorShotSchedule(v, i);
  v.sourceWindows[1] = 1;
  assert.throws(() => normalizeDirectorShotSchedule(v, i), error => error.retryableOutput && error.message.includes('terminal fade cue belongs in window 3') && !error.message.includes('Written cue order'));
});

test('creative timing authority is explicit and binds current schedule receipts', () => {
  const i = fixture(), context = { human: 'Keep every authored direction.' }, schedule = normalizeDirectorShotSchedule(raw(i), i, { context });
  for (const changed of [{ ...i, creativeSourceTiming: false }, { ...i, creativeSourceTiming: undefined }])
    assert.throws(() => directorShotTimelineScope(changed, { context, schedule }), /complete current source/);
  for (const changed of [{ ...i, creativeSourceTiming: 'true' }, { ...i, physicalSchedule: false }, { ...i, appOwnedSourceTiming: true, sourceSequence: i.sourceCues.map(cue => ({ kind: 'cue', index: cue.index })) }])
    assert.throws(() => directorShotScheduleSchema(changed), /Creative source timing/);
});
