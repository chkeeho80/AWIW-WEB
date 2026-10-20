import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  directorNarrativePlanAllocation, directorNarrativeScreenplayRanges, directorNarrativePlanningRanges, directorNarrativeStoryboardSchema, directorNarrativeStoryboardScope,
  directorNarrativeStoryboardMessages, normalizeDirectorNarrativeStoryboard,
  directorNarrativeEventSchema, directorNarrativeEventMessages, directorNarrativeEventScope, normalizeDirectorNarrativeEvent,
  directorNarrativeWorldTasks, directorNarrativeWorldSchema, directorNarrativeWorldScope, directorNarrativeWorldSourceCues, directorNarrativeWorldLandmarks,
  normalizeDirectorNarrativeWorld, applyDirectorNarrativeWorlds, directorNarrativeInitialActorTiming,
  directorNarrativeInitialCastScope, normalizeDirectorNarrativeInitialCast, directorNarrativeInitialCastReviewScope,
  normalizeDirectorNarrativeInitialCastReview, directorNarrativeInitialCastReviewCurrent,
  directorNarrativeShotSchema, directorNarrativeShotMessages, directorNarrativeShotScope,
  normalizeDirectorNarrativeShot, directorNarrativePlanReview, directorNarrativePlanRepair,
  directorNarrativePhysicalSchema, directorNarrativePhysicalScope, normalizeDirectorNarrativePhysical,
  directorNarrativeCameraSchema, directorNarrativeCameraScope, normalizeDirectorNarrativeCamera,
  directorNarrativeDirectionSchema as productionDirectionSchema, directorNarrativeDirectionScope as productionDirectionScope,
  normalizeDirectorNarrativeDirection as productionNormalizeDirection, directorNarrativeScheduleScope, normalizeDirectorNarrativeSchedule,
  packDirectorNarrativePlanFacts, unpackDirectorNarrativePlanFacts, packDirectorNarrativePlanSchema,
} from '../backend/director-narrative-plan.mjs';
import { directorStructuredShotPrompt, directorNativeShotPrompt, directorStructuredPromptCurrent, directorContinuityStateText, directorCameraVisibleActorIds, normalizeDirectorShotContinuity, directorPromptProvenance, directorTimelineCurrent, directorTimelineProvenance } from '../backend/director-shot-contract.mjs';
import { normalizeDirectorShotStructure, normalizeDirectorPlan, directorTimelineAuthorityDigest } from '../backend/director-plan.mjs';
import { directorCameraReviewAuthority, directorCameraAuthorityCurrent } from '../backend/director-camera-authority.mjs';
import { directorTimelineFixture, directorTimelineScheduleFixture } from './helpers/director-timeline-fixture.mjs';
import { directorBuildProductionSource, directorProductionSourceCurrent, directorProductionSourceText,
  directorReviewedProductionAuthority } from '../backend/director-production-source.mjs';
import { directorPlanSemanticReviewCurrent, directorPlanSemanticReviewCheckpointScope, unpackDirectorPlanSemanticReviewFacts } from '../backend/director-plan-semantic-review.mjs';
import { directorShotScheduleScope, normalizeDirectorShotSchedule, directorShotTimelineSchema, directorShotTimelineMessages,
  normalizeDirectorShotTimeline } from '../backend/director-shot-timeline.mjs';

const clone = value => structuredClone(value);
// Explicit fixture authoring creates a fresh source receipt after changing
// its outline, cast or detail events. It grants no timed Plan/pixel approval.
function prepareProductionFixtureSource(f) {
  const story = f.project.story;
  if (!Array.isArray(story.storyboard?.generatedEvents)) return f;
  const source = directorBuildProductionSource(f.project, f.allocation, story.storyboard.generatedEvents);
  story.productionScript = source.productionScript;
  Object.assign(story.storyboard, source);
  assert.equal(directorProductionSourceCurrent(story), true);
  return f;
}
const worldGeometry = (story, task) => ({ layoutSourceId: task.locationId,
  axis: { fromLandmarkId: 'set_left', toLandmarkId: 'set_right', filmingSide: 'near' },
  openingStill: 'The prepared physical set retains its source-described light and present subjects in their ready-to-act starting placements.' });
function sourceCueId(story, excerpt) {
  const cue = directorNarrativeWorldSourceCues(story).find(cue => cue.text.includes(excerpt) || excerpt.includes(cue.text.trim()));
  assert.ok(cue, 'fixture requires exact source evidence'); return cue.id;
}
const token = { exists: true, location: 'On the left table.', ownerId: '', visibility: 'visible' };
const actions = [
  'Mara walks from the doorway to the left table with both hands empty.',
  'Mara lifts the red token from the left table into her right hand.',
  'Mara carries the red token in her right hand to the room center.',
  'Mara carries the red token from the center to the right shelf.',
  'Mara places the red token from her right hand onto the right shelf.',
  'Mara withdraws her empty hand and steps back from the shelf.',
];
const endings = [
  'Mara is at the left table; the token remains on it.',
  'Mara holds the token at the left table.',
  'Mara holds the token in the room center.',
  'Mara holds the token at the right shelf.',
  'The token rests on the right shelf; Mara has empty hands.',
  'Mara stands back with empty hands; the token rests on the right shelf.',
];
function fixture() {
  const story = { id: 'confirmed-narrative', status: 'confirmed', title: 'Move the token',
    synopsis: 'Mara moves one token from the left table to the right shelf.',
    bible: 'One woman in a red coat; one red token; the same room throughout.',
    script: actions.join(' '), endingPrompt: endings.at(-1),
    characters: [{ id: 'mara', name: 'Mara', appearance: 'One woman in a red coat.', imagePrompt: 'One woman in a red coat.', referenceIds: ['actor-ref'] }],
    locations: [{ id: 'room', name: 'Room', description: 'A doorway, left table and right shelf connected by an open path.', imagePrompt: 'A doorway, left table and right shelf connected by an open path.', referenceIds: ['room-ref'] }],
    beats: [{ id: 'narrative_whole', title: 'Move the token', description: 'Mara moves one token.', cause: 'The complete narrative remains unpartitioned in story.script.', result: endings.at(-1), weight: 1, characterIds: ['mara'], locationId: 'room', groupId: 'placeholder', referenceIds: ['actor-ref', 'room-ref'] }],
    continuity: { version: 1, objective: 'Move the token', groups: [{ id: 'placeholder', locationId: 'room', layout: 'Unprepared narrative setting.', axis: 'Unprepared narrative action axis.', cameraSide: 'Unprepared narrative camera side.', props: [] }] },
    worldPrepared: false, pipeline: 'narrative-first-v1' };
  const project = { id: 'film', targetSeconds: 60, language: 'English', idea: '', script: '', style: 'Cinematic realism.',
    recipeId: 'minimax-h3-ref2va', videoSettings: { generateAudio: true },
    references: [{ id: 'actor-ref', sourceId: 'image_actor', label: 'Mara', role: 'character', description: 'One woman in a red coat.' },
      { id: 'room-ref', sourceId: 'image_room', label: 'Room', role: 'location', description: 'The connected room.' }],
    referenceAnalysis: [{ referenceId: 'actor-ref', observation: 'One visible woman in a red coat.', uncertainties: ['The coat material is unknown.'] }], story };
  const allocation = directorNarrativePlanAllocation(project);
  const storyboard = { events: allocation.shots.map((slot, index) => ({ id: slot.beatId, title: 'Event ' + (index + 1),
    description: actions[index], cause: index ? endings[index - 1] : 'The token rests on the left table.', result: endings[index], characterIds: ['mara'], locationId: 'room', dialogue: [] })) };
  return { project, allocation, storyboard };
}
// A complete app allocation fixture supplies transport, not model-created
// meaning, independent semantic approval or generated-video evidence.
function eventProgressionFixture(f) {
  return { version: 1, complete: true, inputFingerprint: 'test-transport-only',
    entries: f.allocation.shots.map((slot, index) => ({ eventId: slot.beatId, shotId: slot.id, duration: slot.duration,
      incoming: f.storyboard.events[index].cause, development: f.storyboard.events[index].description,
      result: f.storyboard.events[index].result, characterIds: clone(f.storyboard.events[index].characterIds),
      locationId: f.storyboard.events[index].locationId, dialogue: clone(f.storyboard.events[index].dialogue), speechAssignments: [] })) };
}
function preparedFixture() {
  const f = fixture(); f.project.story = normalizeDirectorNarrativeStoryboard(f.storyboard, f.project, f.allocation);
  const [task] = directorNarrativeWorldTasks(f.project.story);
  const worldValue = { ...worldGeometry(f.project.story, task),
    initialActors: { mara: { presence: 'in-scene', ...states()[0].actors[0], sourceCueId: sourceCueId(f.project.story, actions[0]) } },
    props: [{ id: 'token', description: 'One small red token.', initialState: clone(token) }] };
  delete worldValue.initialActors.mara.id;
  const world = normalizeDirectorNarrativeWorld(worldValue, f.project.story, task);
  f.project.story = applyDirectorNarrativeWorlds(f.project.story, [world]);
  return { ...f, task, worldValue, world };
}
function states() {
  const actor = (position, holding) => ({ id: 'mara', position, facing: 'Toward the right shelf.', travel: 'none',
    pose: holding ? 'Standing with the token in her right hand.' : 'Standing with both hands empty.' });
  const state = (position, location, ownerId = '') => ({ actors: [actor(position, Boolean(ownerId))], props: [{ id: 'token', ...clone(token), location, ownerId }] });
  return [state('At the doorway.', token.location), state('At the left table.', token.location),
    state('At the left table.', 'In Mara right hand.', 'mara'), state('At the room center.', 'In Mara right hand.', 'mara'),
    state('At the right shelf.', 'In Mara right hand.', 'mara'), state('At the right shelf.', 'On the right shelf.'),
    state('One step back from the right shelf.', 'On the right shelf.')];
}
function rawShot(f, index) {
  const state = states();
  return { connection: index ? 'continue' : 'cut',
    continuity: { groupId: f.world.id, openingActors: index ? [] : clone(state[index].actors),
      endDelta: { actorChanges: clone(state[index + 1].actors), removedActorIds: [], propChanges: clone(state[index + 1].props) }, transitionReason: '' },
    camera: { shotSize: 'wide', angle: 'eye-level', movement: 'static', focusEntityId: 'mara',
      frameCast: { startIds: state[index].actors.map(actor => actor.id), endIds: state[index + 1].actors.map(actor => actor.id) } },
    sound: { ambience: 'Quiet room tone.', effects: 'Soft footsteps.', music: '' } };
}
function plannedFixture() {
  const f = preparedFixture(), shots = [];
  for (let index = 0; index < f.allocation.shots.length; index++) shots.push(normalizeDirectorNarrativeShot(rawShot(f, index), f.project, f.allocation, index, shots));
  return { ...f, shots, plan: { storyId: f.project.story.id, shots } };
}
const request = messages => Object.assign({}, ...messages.filter(message => message.role === 'user').map(message => {
  const payload = unpackDirectorNarrativePlanFacts(JSON.parse(message.content));
  return payload.transportFacts || payload.transportText || payload.sharedFacts
    ? unpackDirectorPlanSemanticReviewFacts(payload) : payload;
}));

test('real automatic checkpoint repair shares exact complete evidence without changing the fitted native request', () => {
  const f = JSON.parse(readFileSync(new URL('./fixtures/director-narrative-repair-exact-transport.json', import.meta.url), 'utf8'));
  const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const before = clone(f), options = { contextTokens: 16384, nativeInputAdmission: true, automaticRepair: f.automaticRepair };
  const scope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], options);
  const plain = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { ...options, contextTokens: 262144 });
  const restored = request(scope.messages);
  assert.deepEqual(restored, request(plain.messages));
  assert.equal(sha(restored), f.expected.decodedSha256);
  assert.equal(sha(scope.messages), f.expected.fittedMessagesSha256, 'exact message bytes match the real 16K native preflight fixture');
  assert.equal(sha(scope.schema), f.expected.schemaSha256);
  assert.equal(sha(plain.messages), f.expected.plainMessagesSha256, 'small/plain requests retain their original wire bytes');
  const small = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { contextTokens: 16384, nativeInputAdmission: true });
  assert.equal(sha(small.messages), f.expected.smallMessagesSha256);
  assert.equal(small.estimatedOverflow, false);
  assert.equal(JSON.parse(small.messages.at(-1).content).transportFacts, undefined);
  assert.deepEqual(scope.schema, plain.schema);
  assert.equal(scope.contextTokens, f.expected.contextTokens); assert.equal(scope.maxTokens, f.expected.maxTokens);
  assert.equal(scope.admissionMode, 'native-template-tokenize'); assert.equal(scope.estimatedOverflow, true);
  assert.equal(JSON.parse(scope.messages.at(-1).content).transportFacts.encoding, 'indexed-facts-v1');
  assert.deepEqual(restored.completeContext.automaticRepair.rejectedFindings, f.automaticRepair.rejectedFindings);
  assert.deepEqual(restored.completeContext.automaticRepair.rejectedCandidate.contract, f.automaticRepair.failedContract);
  assert.equal(restored.completeContext.automaticRepair.rejectedCandidate.semanticApproval, false);
  assert.equal(restored.completeContext.automaticRepair.rejectedCandidate.pixelApproval, false);
  assert.equal(createHash('sha256').update(f.project.story.script).digest('hex'), f.expected.originalSourceSha256);
  assert.equal(createHash('sha256').update(f.project.story.endingPrompt).digest('hex'), f.expected.endingSha256);
  assert.equal(scope.semanticApproval, undefined); assert.equal(scope.pixelApproval, undefined);
  for (const nativeInputAdmission of [undefined, false, 'true']) assert.throws(() =>
    directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { ...options, nativeInputAdmission }),
  error => error.code === 'director_narrative_plan_context_too_large' && error.inputTokens > error.inputBudget);
  assert.deepEqual(f, before);
});

test('automatic repair overflow keeps the original complete wire when authored metadata collides with codec controls', () => {
  const f = JSON.parse(readFileSync(new URL('./fixtures/director-narrative-repair-exact-transport.json', import.meta.url), 'utf8'));
  f.automaticRepair.rejectedFindings[0].literalControl = { sharedFacts: { human: 'Ordinary authored metadata, not a decoder dictionary.' } };
  const before = clone(f), options = { automaticRepair: f.automaticRepair, contextTokens: 16384, nativeInputAdmission: true };
  const scope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], options);
  const plain = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { ...options, contextTokens: 262144 });
  assert.deepEqual(request(scope.messages), request(plain.messages));
  assert.deepEqual(request(scope.messages).completeContext.automaticRepair.rejectedFindings, f.automaticRepair.rejectedFindings);
  for (const message of scope.messages.filter(row => row.role === 'user')) {
    const payload = JSON.parse(message.content);
    assert.equal(payload.transportFacts, undefined); assert.equal(payload.transportText, undefined);
  }
  assert.equal(scope.admissionMode, 'native-template-tokenize'); assert.equal(scope.estimatedOverflow, true);
  assert.deepEqual(f, before);
});

test('automatic repair sharing retains complete correction and unknown human style facts without interpreting codec literals', () => {
  const f = JSON.parse(readFileSync(new URL('./fixtures/director-narrative-repair-exact-transport.json', import.meta.url), 'utf8'));
  f.project.style = '한글 스타일 Ω: keep full source and exact quoted punctuation. @T:0: remains authored.';
  f.project.comments = [{ id: 'full-global-human', status: 'pending', text: 'Exact user direction\nΩ @T:1: stays literal.' }];
  f.automaticRepair.rejectedFindings[0].unknownAuthoredMetadata = { ranges: [0, 2, 5, 8, 10], falseFlag: false, empty: '', tail: null };
  const correction = { error: 'Return every complete field Ω.', failedOutput: { rawVerdict: false, dialogue: '  Exact speech\nΩ  ' }, extra: ['@T:2:', null] };
  const before = clone({ project: f.project, repair: f.automaticRepair, correction });
  const options = { automaticRepair: f.automaticRepair, correction, nativeInputAdmission: true };
  const scope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { ...options, contextTokens: 16384 });
  const ordinary = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { ...options, contextTokens: 262144 });
  assert.deepEqual(request(scope.messages), request(ordinary.messages));
  assert.deepEqual(request(scope.messages).correction, correction);
  assert.deepEqual(request(scope.messages).completeContext.authority.comments, f.project.comments);
  assert.equal(request(scope.messages).completeContext.authority.style, f.project.style);
  assert.deepEqual(request(scope.messages).completeContext.automaticRepair.rejectedFindings, f.automaticRepair.rejectedFindings);
  assert.deepEqual(scope.correction, correction); assert.deepEqual(scope.schema, packDirectorNarrativePlanSchema(ordinary.schema));
  assert.deepEqual({ project: f.project, repair: f.automaticRepair, correction }, before);
});

test('explicit native input admission defers only the creative estimate and preserves complete repair/correction authority', () => {
  const f = sourceCameraFixture();
  const exactFailedText = Array.from({ length: 900 }, (_, index) => `Rejected frame ${index}: retain its distinct original observation Ω${index}.\n`).join('');
  const failedContract = { id: f.allocation.shots[0].id, prompt: exactFailedText,
    continuity: { start: clone(states()[0]), end: clone(states()[1]) }, semanticApproval: false, pixelApproval: false };
  const automaticRepair = { source: 'independent-source-confirmation', firstAffectedShotId: failedContract.id,
    findings: [{ reason: 'Compare this source-grounded realization without replacing its authority.' }],
    rejectedFindings: [{ reason: 'The previous observation is fallible but must remain present.' }], failedContract };
  const correction = 'Keep all original fields and the full failed observation. Exact correction tail Ω.';
  const options = { automaticRepair, correction, contextTokens: 16384 };
  const schedule = acceptedSchedule(f.project, f.allocation, 0, [], { ...options, nativeInputAdmission: true });
  const before = clone({ project: f.project, schedule, automaticRepair });
  for (const makeScope of [
    values => directorNarrativeScheduleScope(f.project, f.allocation, 0, [], values),
    values => productionDirectionScope(f.project, f.allocation, 0, [], { ...values, schedule, deferFirstPicture: true }),
  ]) {
    for (const nativeInputAdmission of [undefined, false, 'true']) assert.throws(
      () => makeScope({ ...options, nativeInputAdmission }), error => error.code === 'director_narrative_plan_context_too_large');
    const ordinary = makeScope({ ...options, contextTokens: 131072 });
    const deferred = makeScope({ ...options, nativeInputAdmission: true });
    assert.equal(deferred.admissionMode, 'native-template-tokenize');
    assert.equal(deferred.estimatedOverflow, true);
    assert.ok(deferred.inputTokens > deferred.inputBudget);
    assert.equal(deferred.contextTokens, options.contextTokens);
    assert.equal(deferred.maxTokens, ordinary.maxTokens, 'output reservation is not raised or reduced to admit the request');
    assert.deepEqual(request(deferred.messages), request(ordinary.messages), 'lossless transport retains all current source, physical states, repair findings and corrections');
    assert.deepEqual(request(deferred.messages).completeContext.automaticRepair.rejectedCandidate.contract, failedContract);
    assert.equal(request(deferred.messages).correction, correction);
    assert.equal(deferred.correction, correction);
    assert.equal(deferred.semanticApproval, undefined, 'input admission never approves content or bypasses output validation');
    assert.equal(deferred.pixelApproval, undefined);
  }
  assert.deepEqual({ project: f.project, schedule, automaticRepair }, before);
});

test('native admission capability cannot defer authored/noncreative scopes or invalid bounded budgets', () => {
  const f = sourceCameraFixture();
  f.project.script = 'This is an explicitly authored screenplay source.';
  f.project.comments = [{ id: 'literal-human-authority', shotId: f.allocation.shots[0].id, status: 'pending',
    text: Array.from({ length: 2000 }, (_, index) => `Complete human instruction ${index}: preserve original text Ω${index}.\n`).join('') }];
  assert.throws(() => directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { contextTokens: 16384, nativeInputAdmission: true }),
    { code: 'director_narrative_plan_context_too_large' });
  const creative = sourceCameraFixture();
  assert.throws(() => directorNarrativeScheduleScope(creative.project, creative.allocation, 0, [], { contextTokens: 0, nativeInputAdmission: true }),
    { name: 'TypeError', message: 'Choose valid narrative planning input/output budgets.' });
  const fits = directorNarrativeScheduleScope(creative.project, creative.allocation, 0, [], { contextTokens: 16384, nativeInputAdmission: true });
  assert.equal(fits.admissionMode, 'native-template-tokenize');
  assert.equal(fits.estimatedOverflow, false, 'the native gate remains designated even when the conservative estimate fits');
});
function initialCastReviewFixture() {
  const f = fixture(); f.project.story = normalizeDirectorNarrativeStoryboard(f.storyboard, f.project, f.allocation);
  const [task] = directorNarrativeWorldTasks(f.project.story), cue = directorNarrativeWorldSourceCues(f.project.story)[0];
  const proposal = normalizeDirectorNarrativeInitialCast({ actors: { mara: { mode: 'opening-present', sourceCueId: cue.id,
    evidence: 'The source opens with Mara walking in the room, already physically present.' } } }, f.project, task);
  const judgment = { verdict: 'grounded', reason: 'The selected literal source identifies Mara and establishes ongoing motion.', correction: '' };
  return { ...f, task, proposal, audit: { actors: { mara: { sourceCueId: cue.id, cueOwnership: clone(judgment), modeCompatibility: clone(judgment) } } } };
}

test('independent initial-cast review scope keeps literal source, proposal and complete human authority inside the existing 8K budget', () => {
  const f = initialCastReviewFixture();
  f.project.idea = '0–2초에는 창가를 보여줘.\n나중에 천천히 이동해.';
  f.project.script = 'Keep every human direction, including the final authored marker Ω.';
  f.project.style = '푸른 빛과 차분한 질감.\n색을 임의로 바꾸지 마.';
  f.project.comments = [{ id: 'human-note', text: 'The last source instruction remains exact. 끝까지 보존 Ω.' }];
  const before = clone({ project: f.project, proposal: f.proposal });
  const scope = directorNarrativeInitialCastReviewScope(f.project, f.task, f.proposal, { contextTokens: 8192,
    correction: 'Check literal participant identity and physical initial state independently.' });
  const data = request(scope.messages), interpretation = request(directorNarrativeInitialCastScope(f.project, f.task, { contextTokens: 8192 }).messages);
  assert.deepEqual(data.proposal, f.proposal); assert.deepEqual(data.sourceCues, interpretation.sourceCues);
  assert.deepEqual(data.openingRange, interpretation.openingRange); assert.deepEqual(data.actors, interpretation.actors);
  assert.deepEqual(data.humanAuthority, interpretation.humanAuthority);
  for (const key of ['idea', 'script', 'style', 'references', 'referenceAnalysis', 'comments']) assert.deepEqual(data.humanAuthority[key], f.project[key]);
  assert.equal(scope.contextTokens, 8192); assert.equal(scope.maxTokens, 834); assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.equal(scope.schema.properties.actors.additionalProperties, false);
  assert.deepEqual({ project: f.project, proposal: f.proposal }, before);
});

test('initial-cast review receipts bind current literal source and human authority rather than approving a proposal by its own evidence', () => {
  const f = initialCastReviewFixture(), before = clone({ project: f.project, proposal: f.proposal, audit: f.audit });
  const accepted = normalizeDirectorNarrativeInitialCastReview(f.audit, f.project, f.task, f.proposal);
  assert.equal(accepted.passed, true); assert.equal(accepted.semanticApproval, false); assert.equal(accepted.pixelApproval, false);
  assert.equal(directorNarrativeInitialCastReviewCurrent(f.project, f.task, f.proposal, accepted), true);
  const changed = clone(f.project); changed.idea = 'Preserve this new authored timing instruction.';
  assert.equal(directorNarrativeInitialCastReviewCurrent(changed, f.task, f.proposal, accepted), false);
  const changedProposal = clone(f.proposal); changedProposal.actors.mara.evidence = 'The proposal now gives a different physical interpretation of the unchanged source.';
  assert.equal(directorNarrativeInitialCastReviewCurrent(f.project, f.task, changedProposal, accepted), false);
  const failed = clone(f.audit);
  failed.actors.mara.cueOwnership = { verdict: 'unsupported', reason: 'The selected passage does not identify the proposed participant.',
    correction: 'Select the literal passage that actually establishes this participant.' };
  const rejected = normalizeDirectorNarrativeInitialCastReview(failed, f.project, f.task, f.proposal);
  assert.equal(rejected.passed, false); assert.equal(directorNarrativeInitialCastReviewCurrent(f.project, f.task, f.proposal, rejected), true,
    'A fresh negative diagnosis remains current evidence; its false verdict never approves the proposed cast.');
  assert.deepEqual({ project: f.project, proposal: f.proposal, audit: f.audit }, before);
});

test('initial-cast review reports honest oversized human context instead of clipping source or the literal proposed cast', () => {
  const f = initialCastReviewFixture(); f.project.script = 'A complete human source requirement and timing instruction. '.repeat(1200) + 'AUTHOR TAIL Ω';
  const before = clone({ project: f.project, proposal: f.proposal });
  assert.throws(() => directorNarrativeInitialCastReviewScope(f.project, f.task, f.proposal, { contextTokens: 8192 }),
    error => error.code === 'director_narrative_plan_context_too_large' && error.maxTokens === 834 && error.inputTokens > error.inputBudget && /Nothing was truncated/.test(error.message));
  assert.deepEqual({ project: f.project, proposal: f.proposal }, before);
});
// Existing detailed-direction counterexamples now receive a separately accepted
// source schedule. This fixture supplies transport only, never model quality.
function acceptedSchedule(project, allocation, index, previous = [], options = {}) {
  const scope = directorNarrativeScheduleScope(project, allocation, index, previous, options);
  const current = request(scope.messages).CURRENT;
  // Explicit fixture authorship supplies a new-set START when inference has
  // correctly omitted the unapproved automatic world rows. These mock facts
  // prove transport/receipts, never native authorship or semantic approval.
  const beat = project.story.beats.find(event => event.id === allocation.shots[index].beatId);
  const set = project.story.storyboard?.initialStaging?.sets?.find(set => set.groupId === beat.groupId);
  const authoredProps = project.story.continuity.groups.find(group => group.id === beat.groupId).props
    .map(prop => ({ id: prop.id, ...clone(prop.initialState) }));
  const opening = current.startingState?.actors.length ? current.startingState.actors : Object.entries(current.initialActorPlacements || set?.actors || {})
    .filter(([, actor]) => ['in-scene', 'offscreen'].includes(actor.presence)).map(([id, actor]) => ({ id, ...clone(actor) }));
  const endActors = current.actorIds.map(id => opening.find(actor => actor.id === id)
    || { id, position: 'At the current event position.', facing: 'Toward the current participant.', travel: 'Stopped.', pose: 'Standing with empty hands.' });
  const raw = directorTimelineScheduleFixture(scope, { openingActors: opening, endActors,
    openingProps: current.startingState?.props || authoredProps, endProps: current.startingState?.props || authoredProps });
  // This mock supplies the same positive onset transport as its exact source
  // timing. It never stands in for semantic or native-video acceptance.
  for (const [id, cues] of Object.entries(current.sourceActorActivation || {})) {
    if (!cues.length) continue;
    const onset = Math.min(...cues.map(cue => raw.sourceWindows[cue]));
    for (const [index, window] of raw.windows.entries()) {
      if (index < onset || window.actors[id].presence !== 'not-yet-entered') continue;
      const actor = endActors.find(actor => actor.id === id);
      window.actors[id] = { performance: window.actors[id].performance, presence: 'in-scene', ...Object.fromEntries(['position', 'facing', 'travel', 'pose'].map(field => [field, actor[field]])) };
    }
  }
  if (!current.sourceSequence) raw.dialogueWindows = Object.fromEntries(current.dialogue.map(line => [String(line.index), 1]));
  return normalizeDirectorNarrativeSchedule(raw, project, allocation, index, previous, options);
}
function directorNarrativeDirectionScope(project, allocation, index, previous = [], options = {}) {
  return productionDirectionScope(project, allocation, index, previous, { ...options, schedule: acceptedSchedule(project, allocation, index, previous, options) });
}
function directorNarrativeDirectionSchema(project, allocation, index, previous = [], options = {}) {
  return productionDirectionSchema(project, allocation, index, previous, { ...options, schedule: acceptedSchedule(project, allocation, index, previous, options) });
}
function normalizeDirectorNarrativeDirection(value, project, allocation, index, previous = [], options = {}) {
  const schedule = value.physical ? normalizeDirectorNarrativeSchedule(value.physical, project, allocation, index, previous, options)
    : options.schedule || acceptedSchedule(project, allocation, index, previous, options);
  return productionNormalizeDirection({ firstPicture: value.firstPicture || 'A wide eye-level first image of the current physical location and its camera-visible ready-to-act subjects.', windows: value.windows }, project, allocation, index, previous, { ...options, schedule });
}

function sourceCameraFixture(action = 'The camera slowly zooms toward Mara at the doorway.') {
  const f = preparedFixture();
  const actions = f.storyboard.events.map(event => event.description); actions[0] = action;
  f.project.story.script = actions.join('\n\n');
  f.project.story.beats[0].description = action;
  f.project.story.storyboard.generatedEvents[0].description = action;
  prepareProductionFixtureSource(f);
  return f;
}

test('automatic staging receipts survive internal plan compilation and untouched autosave but camera edits restore exact QA', () => {
  const f = sourceCameraFixture('The camera pans across the room. Mara waits at the doorway.'), shots = [];
  for (let index = 0; index < f.allocation.shots.length; index++) {
    const raw = rawShot(f, index); if (index === 0) raw.camera.movement = 'pan-left';
    shots.push(normalizeDirectorNarrativeShot(raw, f.project, f.allocation, index, shots));
  }
  const first = shots[0], before = clone(f.project);
  assert.equal(directorCameraReviewAuthority(f.project, first).mode, 'automatic-horizontal-pan');
  assert.match(first.cameraAuthority.cameraDigest, /^[a-f0-9]{64}$/);
  assert.equal(first.action, before.story.beats[0].description);
  const value = { title: f.project.story.title, synopsis: f.project.story.synopsis, bible: f.project.story.bible,
    script: f.project.story.script, endingPrompt: f.project.story.endingPrompt, shots };
  const untrusted = normalizeDirectorPlan(value, f.project.references, {}, f.project);
  assert.equal(untrusted.shots[0].cameraAuthority, undefined);
  const compiled = normalizeDirectorPlan(value, f.project.references, {}, f.project, { automaticCameraAuthority: true });
  assert.deepEqual(compiled.shots[0].cameraAuthority, first.cameraAuthority);
  assert.equal(directorCameraAuthorityCurrent(f.project, compiled.shots[0]), true);
  f.project.plan = clone(compiled);
  const autosaved = normalizeDirectorPlan(clone(compiled), f.project.references, {}, f.project);
  assert.deepEqual(autosaved, compiled);
  const changed = clone(compiled); changed.shots[0].camera.movement = 'pan-right';
  const saved = normalizeDirectorPlan(changed, f.project.references, {}, f.project);
  assert.equal(saved.shots[0].cameraAuthority, undefined);
  assert.equal(saved.shots[0].camera.movement, 'pan-right');
  assert.equal(directorCameraReviewAuthority({ ...f.project, plan: saved }, saved.shots[0]).mode, 'strict');
  assert.equal(saved.shots[0].action, first.action);
  assert.deepEqual(saved.shots[0].continuity, first.continuity);
  assert.deepEqual(f.project.story, before.story);
});

test('source-owned physical staging makes the current passage primary and preserves anticipatory generated results only as fallible notes', () => {
  const f = sourceCameraFixture('Mara stands beside the doorway with both hands empty.'), passages = f.project.story.beats.map(beat => beat.description);
  passages[3] = 'Mara looks toward the shelf. A heavy silence settles while she waits.';
  passages[4] = 'Mara takes a step backward, her expression shifting from calm to horror.';
  f.project.story.script = passages.join('\n\n');
  f.project.script = f.project.story.script;
  f.project.story.beats[3].description = passages[3]; f.project.story.beats[4].description = passages[4];
  f.project.story.beats[3].result = 'Mara has stepped backward and her calm expression has already changed to horror.';
  f.project.story.storyboard.generatedEvents = clone(f.project.story.beats);
  prepareProductionFixtureSource(f);
  prepareProductionFixtureSource(f); const before = clone(f.project), preceding = [];
  for (let index = 0; index < 3; index++) preceding.push(normalizeDirectorNarrativeShot(rawShot(f, index), f.project, f.allocation, index, preceding));
  const scope = directorNarrativePhysicalScope(f.project, f.allocation, 3, preceding), first = JSON.parse(scope.messages[1].content), current = JSON.parse(scope.messages[2].content);
  const data = request(scope.messages), event = before.story.beats[3];
  assert.equal(current.eventAuthority, 'exact-current-screenplay-passage');
  assert.equal(current.currentScreenplayRange.sourceText, passages[3] + '\n\n');
  assert.equal(current.currentEvent.description, passages[3]); assert.deepEqual(current.currentEvent.dialogue, event.dialogue);
  for (const key of ['title', 'cause', 'result']) assert.equal(Object.hasOwn(current.currentEvent, key), false);
  assert.deepEqual(first.currentEventPlanningNotes, { source: 'app-generated-storyboard-inference', authority: 'fallible-planning-notes', eventId: event.id,
    title: event.title, cause: event.cause, result: event.result });
  assert.equal(data.confirmedNarrative.script, before.story.script, 'later source remains intact context, not deleted');
  assert.deepEqual(data.authority, { ...Object.fromEntries(['idea', 'script', 'style', 'language', 'references', 'referenceAnalysis']
    .filter(key => before[key] !== undefined).map(key => [key, before[key]])), spokenLanguage: 'English' });
  assert.deepEqual(current.startingState, preceding.at(-1).continuity.end);
  assert.match(scope.messages[0].content, /END is the snapshot immediately after this passage finishes/);
  assert.match(scope.messages[0].content, /fallible app-generated title\/cause\/result suggestions as context, not physical-state authority/);
  const raw = rawShot(f, 3); delete raw.camera; raw.continuity.endDelta = { actorChanges: [], removedActorIds: [], propChanges: [] };
  const waiting = normalizeDirectorNarrativePhysical(raw, f.project, f.allocation, 3, preceding);
  assert.deepEqual(waiting.continuity.end, preceding.at(-1).continuity.end, 'the compiler retains a valid current quiet hold rather than manufacturing the future movement');
  const waitingShot = normalizeDirectorNarrativeCamera({ camera: rawShot(f, 3).camera }, waiting, f.project, f.allocation, 3, preceding);
  const next = request(directorNarrativePhysicalScope(f.project, f.allocation, 4, [...preceding, waitingShot]).messages);
  assert.equal(next.currentEvent.description, passages[4]); assert.deepEqual(next.startingState, waiting.continuity.end);
  assert.deepEqual(f.project, before); assert.ok(scope.inputTokens <= scope.inputBudget);
});

test('manual event directions or pending comments retain every original physical authority field instead of being relabeled as generated notes', () => {
  for (const change of [
    f => { f.project.story.beats[0].result = 'Human explicitly requires the right hand raised before the doorway action.'; },
    f => { f.project.comments = [{ id: 'human-note', shotId: f.allocation.shots[0].id, status: 'pending', text: '처음부터 오른손을 올린 자세를 유지. Keep the authored whole passage.' }]; },
  ]) {
    const f = sourceCameraFixture(); change(f); prepareProductionFixtureSource(f); const before = clone(f.project);
    const data = request(directorNarrativePhysicalScope(f.project, f.allocation, 0).messages);
    assert.deepEqual(data.currentEvent, before.story.beats[0]);
    assert.equal(data.currentEventPlanningNotes, undefined); assert.equal(data.eventAuthority, undefined);
    assert.equal(data.currentScreenplayRange, undefined); assert.equal(data.confirmedNarrative.script, before.story.script);
    if (before.comments) assert.deepEqual(data.authority.comments, before.comments);
    else assert.deepEqual(data.humanEventDirections.events, [before.story.beats[0]]);
    assert.deepEqual(f.project, before);
  }
});

test('fresh staging binds exact canonical inward camera direction and rejects its contradictory outward value', () => {
  const f = sourceCameraFixture(), before = clone(f.project), scope = directorNarrativeShotScope(f.project, f.allocation, 0);
  const movement = scope.schema.properties.camera.properties.movement, data = request(scope.messages);
  assert.deepEqual(movement.enum, ['slow-push-in']); assert.equal(movement.const, 'slow-push-in');
  assert.deepEqual(data.sourceCameraMovement, { movement: 'slow-push-in', evidence: before.story.beats[0].description });
  assert.match(scope.messages[0].content, /sourceCameraMovement binds the current screenplay camera direction/);
  assert.equal(data.confirmedNarrative.script, before.story.script); assert.deepEqual(data.authority.references, before.references);
  const raw = rawShot(f, 0); raw.continuity.endDelta = { actorChanges: [], removedActorIds: [], propChanges: [] };
  raw.camera.movement = 'slow-pull-out';
  assert.throws(() => normalizeDirectorNarrativeShot(raw, f.project, f.allocation, 0), { code: 'invalid-ai-output' });
  raw.camera.movement = 'slow-push-in';
  const shot = normalizeDirectorNarrativeShot(raw, f.project, f.allocation, 0);
  assert.equal(shot.action, before.story.beats[0].description); assert.equal(shot.camera.movement, 'slow-push-in');
  assert.deepEqual(shot.continuity.start, shot.continuity.end); assert.deepEqual(f.project, before);
  assert.ok(scope.inputTokens <= scope.inputBudget);
});

test('timed source zoom remains affirmative when the following actor realization is negative, while actual camera negation stays unbound', () => {
  const action = 'The camera zooms in on her face as she realizes the truth: she is not who she thinks she is.';
  const f = sourceCameraFixture(action), before = clone(f.project);
  const scope = directorNarrativeDirectionScope(f.project, f.allocation, 0);
  assert.deepEqual(request(scope.messages).CURRENT.sourceCamera, { movement: 'slow-push-in', evidence: action });
  assert.deepEqual(scope.schema.properties.windows.items.properties.camera.properties.movement.enum, ['slow-push-in']);
  const raw = directorTimelineFixture(scope); raw.windows[0].camera.movement = 'static';
  assert.throws(() => normalizeDirectorNarrativeDirection(raw, f.project, f.allocation, 0), { code: 'invalid-ai-output' });
  raw.windows[0].camera.movement = 'slow-push-in';
  const shot = normalizeDirectorNarrativeDirection(raw, f.project, f.allocation, 0);
  assert.equal(shot.action, action); assert.deepEqual(f.project, before);
  const negated = sourceCameraFixture('The camera does not zoom in on her face as she realizes the truth.');
  assert.equal(request(directorNarrativeDirectionScope(negated.project, negated.allocation, 0).messages).CURRENT.sourceCamera.movement, undefined);
});

test('camera binding bypasses authored direction, pending comments and existing current-shot camera contracts', () => {
  const variants = [
    f => { f.project.story.beats[0].description += ' Use a pull-out instead.'; },
    f => { f.project.comments = [{ id: 'camera-note', text: 'Use a slow pull-out.', status: 'pending', shotId: f.allocation.shots[0].id }]; },
    f => { f.project.idea = 'Use a static camera throughout.'; },
    f => { f.project.style = 'Use a fixed view.'; },
    f => { f.project.script = 'Camera: slow-pull-out.'; },
    f => { f.project.references[0].description += ' The camera must remain static.'; },
    f => { f.project.plan = { shots: [{ id: f.allocation.shots[0].id, beatId: f.allocation.shots[0].beatId,
      camera: { movement: 'slow-pull-out' }, prompt: 'Exact manually authored camera contract.' }] }; },
    f => { f.project.language = '한국어'; },
  ];
  for (const alter of variants) {
    const f = sourceCameraFixture(); alter(f); prepareProductionFixtureSource(f); const before = clone(f.project);
    const schema = directorNarrativeShotSchema(f.project, f.allocation, 0), messages = directorNarrativeShotMessages(f.project, f.allocation, 0);
    assert.ok(schema.properties.camera.properties.movement.enum.includes('slow-pull-out'));
    assert.equal(schema.properties.camera.properties.movement.const, undefined);
    assert.equal(request(messages).sourceCameraMovement, undefined); assert.deepEqual(f.project, before);
    assert.deepEqual(request(messages).authority, { ...Object.fromEntries(['idea', 'script', 'style', 'language', 'references', 'referenceAnalysis', 'comments']
      .filter(key => f.project[key] !== undefined).map(key => [key, clone(f.project[key])])), spokenLanguage: f.project.spokenLanguage || 'English' });
  }
  const compound = sourceCameraFixture('The camera pans left, then zooms in on Mara.');
  assert.equal(directorNarrativeShotSchema(compound.project, compound.allocation, 0).properties.camera.properties.movement.const, undefined);
  const stale = sourceCameraFixture(); stale.project.story.storyboard.generatedEvents[0].result += ' A different prior result.';
  assert.equal(directorNarrativeShotSchema(stale.project, stale.allocation, 0).properties.camera.properties.movement.const, undefined);
  const brief = sourceCameraFixture(); brief.project.story.script = brief.project.story.beats[0].description;
  assert.throws(() => directorNarrativeShotSchema(brief.project, brief.allocation, 0), /expanded production source changed/);
});

test('replanning rebinds an unchanged server-receipted AI camera while edited or unknown prior cameras keep their authority bypass', () => {
  const f = plannedFixture(), action = f.project.story.beats[0].description + ' The camera slowly zooms toward Mara.';
  f.project.story.script = [action, ...f.project.story.beats.slice(1).map(event => event.description)].join('\n\n');
  f.project.story.beats[0].description = action; f.project.story.storyboard.generatedEvents[0].description = action;
  f.plan.script = f.project.story.script;
  const old = f.plan.shots[0]; old.action = old.description = action; old.camera.movement = 'slow-pull-out';
  old.prompt = directorStructuredShotPrompt(old, f.project.story, { style: f.project.style, audioEnabled: true, noSpeech: false });
  old.promptProvenance = directorPromptProvenance(action, old.prompt);
  f.plan.review = directorNarrativePlanReview(f.project, f.plan, f.allocation);
  assert.equal(f.plan.review.status, 'passed'); assert.equal(f.plan.review.semanticApproval, false);
  f.project.plan = clone(f.plan);
  const allocation = directorNarrativePlanAllocation(f.project);
  prepareProductionFixtureSource({ ...f, allocation }); const before = clone(f.project);
  assert.notEqual(allocation.shots[0].id, old.id); assert.equal(allocation.shots[0].beatId, old.beatId);
  const schema = directorNarrativeShotSchema(f.project, allocation, 0), data = request(directorNarrativeShotMessages(f.project, allocation, 0));
  assert.equal(schema.properties.camera.properties.movement.const, 'slow-push-in');
  assert.deepEqual(data.sourceCameraMovement, { movement: 'slow-push-in', evidence: 'The camera slowly zooms toward Mara.' });
  assert.equal(f.project.plan.shots[0].camera.movement, 'slow-pull-out', 'replanning scope does not mutate the saved plan');
  assert.deepEqual(f.project, before);
  const raw = rawShot(f, 0); raw.camera.movement = 'slow-pull-out';
  assert.throws(() => normalizeDirectorNarrativeShot(raw, f.project, allocation, 0), { code: 'invalid-ai-output' });
  raw.camera.movement = 'slow-push-in'; assert.equal(normalizeDirectorNarrativeShot(raw, f.project, allocation, 0).camera.movement, 'slow-push-in');
  const edited = clone(f.project); edited.plan.shots[0].camera.movement = 'static';
  edited.plan.shots[0].prompt = directorStructuredShotPrompt(edited.plan.shots[0], edited.story, { style: edited.style, audioEnabled: true, noSpeech: false });
  edited.plan.shots[0].promptProvenance = directorPromptProvenance(action, edited.plan.shots[0].prompt);
  assert.equal(directorStructuredPromptCurrent(edited.plan.shots[0]), true, 'a fresh prompt digest alone never proves absence of human camera edits');
  assert.equal(directorNarrativeShotSchema(edited, allocation, 0).properties.camera.properties.movement.const, undefined);
  const unknown = clone(f.project); delete unknown.plan.review;
  assert.equal(directorNarrativeShotSchema(unknown, allocation, 0).properties.camera.properties.movement.const, undefined);
  const otherReceipt = clone(f.project); otherReceipt.plan.review.scope = 'optional-editorial-review';
  assert.equal(directorNarrativeShotSchema(otherReceipt, allocation, 0).properties.camera.properties.movement.const, undefined);
});

test('solo room introduction composes current participants and opening pose without importing a future conversation shoulder', () => {
  const intro = 'The camera pans across the room. Mara stands facing front with a neutral expression and empty hands.';
  const f = sourceCameraFixture(intro);
  f.project.story.characters.push({ id: 'jo', name: 'Jo', appearance: 'A man in a dark coat.', referenceIds: [] });
  f.project.story.beats[1].characterIds.push('jo');
  f.project.story.beats[1].description = 'Jo enters the room and begins speaking with Mara.';
  f.project.story.storyboard.generatedEvents[1] = clone(f.project.story.beats[1]);
  f.project.story.script = [intro, ...f.project.story.beats.slice(1).map(event => event.description)].join('\n\n');
  prepareProductionFixtureSource(f); const before = clone(f.project), scope = directorNarrativeShotScope(f.project, f.allocation, 0), data = request(scope.messages);
  assert.equal(data.confirmedNarrative.script, before.story.script);
  assert.deepEqual(data.confirmedNarrative.characters, before.story.characters, 'the future cast remains full screenplay context');
  assert.deepEqual(data.cameraCompositionContext, { currentEventActorIds: ['mara'], carriedStartActorIds: [] });
  assert.equal(data.currentEvent.description, intro); assert.equal(data.openingActorsRequired, true);
  const role = scope.messages[0].content;
  assert.match(role, /Compose only currentEvent using the already normalized physicalStage/);
  assert.match(role, /solo frontal neutral introduction without an authored alternative uses an eye-level wide view/);
  assert.match(role, /concrete currently present foreground shoulder/);
  assert.match(role, /future dialogue partner supplies no current shoulder/);
  assert.match(role, /rather than turning or duplicating a person/);
  assert.match(role, /exact source\/human preparatory pose, facing and hand placement/);
  assert.match(role, /reference appearance supplies identity, not its pose/);
  assert.equal(scope.schema.properties.camera.properties.angle.const, undefined, 'composition guidance is not a new camera gate');
  assert.ok(scope.schema.properties.camera.properties.angle.enum.includes('over-shoulder'));
  const raw = rawShot(f, 0);
  raw.continuity.openingActors[0].facing = 'Facing the camera.'; raw.continuity.openingActors[0].pose = 'Standing neutrally with both hands empty.';
  raw.continuity.endDelta = { actorChanges: [], removedActorIds: [], propChanges: [] };
  raw.camera.movement = 'pan-right';
  const shot = normalizeDirectorNarrativeShot(raw, f.project, f.allocation, 0);
  assert.equal(shot.camera.angle, 'eye-level'); assert.equal(shot.camera.shotSize, 'wide');
  assert.deepEqual(shot.camera.frameCast, { startIds: ['mara'], endIds: ['mara'] });
  assert.deepEqual(shot.continuity.end, shot.continuity.start); assert.deepEqual(shot.characterIds, ['mara']);
  assert.equal(shot.action, intro); assert.deepEqual(f.project, before); assert.ok(scope.inputTokens <= scope.inputBudget);
});

test('composition defaults preserve an explicit authored over-shoulder view, cut and both real foreground participants', () => {
  const f = preparedFixture(), jo = { id: 'jo', position: 'Beside Mara at the doorway.', facing: 'Toward Mara.', travel: 'none', pose: 'Standing with empty hands.' };
  f.project.story.characters.push({ id: 'jo', name: 'Jo', appearance: 'A man in a dark coat.', referenceIds: [] });
  f.project.story.beats[0].characterIds.push('jo');
  f.project.story.beats[0].description = 'Mara and Jo stand facing one another by the doorway.';
  f.project.idea = 'Use an over-shoulder view from Jo toward Mara. Keep the cut and both existing poses.';
  f.project.comments = [{ id: 'authored-view', shotId: f.allocation.shots[0].id, text: 'Keep Jo shoulder in the foreground.', status: 'pending' }];
  prepareProductionFixtureSource(f); const before = clone(f.project), scope = directorNarrativeShotScope(f.project, f.allocation, 0), data = request(scope.messages);
  assert.equal(data.authority.idea, before.idea); assert.deepEqual(data.authority.comments, before.comments);
  assert.equal(data.currentEvent.description, before.story.beats[0].description);
  assert.deepEqual(data.cameraCompositionContext, { currentEventActorIds: ['mara', 'jo'], carriedStartActorIds: [] });
  assert.match(scope.messages[0].content, /Exact source\/human camera, cuts and sourceCameraMovement take priority/);
  const raw = rawShot(f, 0); raw.continuity.openingActors.push(jo);
  raw.continuity.endDelta = { actorChanges: [], removedActorIds: [], propChanges: [] };
  raw.camera.angle = 'over-shoulder'; raw.camera.frameCast = { startIds: ['mara', 'jo'], endIds: ['mara', 'jo'] };
  const shot = normalizeDirectorNarrativeShot(raw, f.project, f.allocation, 0);
  assert.equal(shot.camera.angle, 'over-shoulder'); assert.equal(shot.connection, 'cut');
  assert.deepEqual(shot.camera.frameCast, raw.camera.frameCast); assert.deepEqual(shot.continuity.end, shot.continuity.start);
  assert.deepEqual(shot.continuity.start.actors[1], jo); assert.deepEqual(f.project, before);
});

test('continuation composition begins from the exact previous camera-visible endpoint before a new participant enters', () => {
  const f = preparedFixture(), jo = { id: 'jo', position: 'At the doorway.', facing: 'Toward Mara.', travel: 'Into the room.', pose: 'Standing with hands empty.' };
  f.project.story.characters.push({ id: 'jo', name: 'Jo', appearance: 'A man in a dark coat.', referenceIds: [] });
  f.project.story.beats[1].characterIds.push('jo');
  f.project.story.beats[1].description += ' Jo enters through the doorway afterward.';
  prepareProductionFixtureSource(f); prepareProductionFixtureSource(f); const first = normalizeDirectorNarrativeShot(rawShot(f, 0), f.project, f.allocation, 0), before = clone({ project: f.project, first });
  const scope = directorNarrativeShotScope(f.project, f.allocation, 1, [first]), data = request(scope.messages);
  assert.deepEqual(data.cameraCompositionContext, { currentEventActorIds: ['mara', 'jo'], carriedStartActorIds: ['mara'],
    immediatePreviousCamera: first.camera, visibleEndIds: ['mara'] });
  assert.deepEqual(data.startingState, first.continuity.end);
  assert.match(scope.messages[0].content, /For continue begin from immediatePreviousCamera and visibleEndIds/);
  assert.match(scope.messages[0].content, /physicalStage.connection is already fixed: continue carries the preceding endpoint, while a cut begins a new view/);
  assert.match(scope.messages[0].content, /Pan turns the view laterally; slow-push-in\/slow-pull-out changes distance/);
  assert.match(scope.messages[0].content, /Unknown previous visibility is not an empty frame/);
  const raw = rawShot(f, 1); raw.continuity.endDelta.actorChanges.push(jo);
  raw.camera.frameCast = { startIds: ['mara'], endIds: ['mara', 'jo'] };
  const shot = normalizeDirectorNarrativeShot(raw, f.project, f.allocation, 1, [first]);
  assert.equal(shot.connection, 'continue'); assert.deepEqual(shot.continuity.start, first.continuity.end);
  assert.deepEqual(shot.camera.frameCast, raw.camera.frameCast); assert.deepEqual(shot.continuity.end.actors.map(actor => actor.id), ['mara', 'jo']);
  assert.deepEqual({ project: f.project, first }, before); assert.ok(scope.inputTokens <= scope.inputBudget);
  const oldCamera = clone(first); delete oldCamera.camera.frameCast;
  const oldData = request(directorNarrativeShotMessages(f.project, f.allocation, 1, [oldCamera]));
  assert.equal(oldData.cameraCompositionContext.visibleEndIds, null, 'unknown prior camera visibility is not invented as nobody or all physical actors');
  assert.deepEqual(oldData.cameraCompositionContext.immediatePreviousCamera, oldCamera.camera);
  f.project.idea = 'Start this next shot from a different view with a cut.';
  const authored = request(directorNarrativeShotMessages(f.project, f.allocation, 1, [first]));
  assert.equal(authored.authority.idea, f.project.idea);
  const cut = clone(raw); cut.connection = 'cut'; cut.camera.angle = 'high-angle';
  assert.equal(normalizeDirectorNarrativeShot(cut, f.project, f.allocation, 1, [first]).connection, 'cut', 'continuation guidance never forces the authored cut to continue');
});

test('native mixed-language auxiliary transition prose cannot reject valid actor entrance or waive a real camera-boundary mismatch', () => {
  const f = preparedFixture(), jo = { id: 'jo', position: 'At the doorway.', facing: 'Toward Mara.', travel: 'none', pose: 'Standing neutrally with both hands at his sides.' };
  f.project.story.characters.push({ id: 'jo', name: 'Jo', appearance: 'A man in a dark coat.', referenceIds: [] });
  f.project.story.beats[1].characterIds.push('jo'); f.project.story.beats[1].description += ' Jo enters the room.';
  f.project.idea = 'Preserve all original actions and the exact visible hand placement. 자세 원문 유지.';
  prepareProductionFixtureSource(f); const first = normalizeDirectorNarrativeShot(rawShot(f, 0), f.project, f.allocation, 0), repair = rawShot(f, 1);
  repair.continuity.endDelta.actorChanges.push(jo);
  repair.continuity.transitionReason = 'continue from previous shot with Erik entering the frame from the right side of the room, maintaining continuity with the wide eye-level view as the scene progresses toward their对话';
  repair.camera.frameCast = { startIds: ['mara'], endIds: ['mara', 'jo'] };
  assert.ok(repair.continuity.transitionReason.length <= 180);
  const before = clone({ project: f.project, first, repair });
  const shot = normalizeDirectorNarrativeShot(repair, f.project, f.allocation, 1, [first]);
  assert.equal(shot.continuity.transitionReason, 'Continue from the preceding endpoint in the same physical set.');
  assert.ok(shot.continuity.transitionReason.length <= 180);
  assert.equal(shot.action, before.project.story.beats[1].description); assert.deepEqual(shot.continuity.start, first.continuity.end);
  assert.deepEqual(shot.continuity.end.actors.at(-1), jo); assert.deepEqual(shot.camera, repair.camera);
  assert.deepEqual({ project: f.project, first, repair }, before, 'only the derived output note changes; full authored source, states and raw answer remain intact');
  const invalidFrame = clone(repair); invalidFrame.camera.frameCast.startIds.push('jo');
  assert.throws(() => normalizeDirectorNarrativeShot(invalidFrame, f.project, f.allocation, 1, [first]), error => error.code === 'invalid-ai-output'
    && /camera\.frameCast\.startIds/.test(error.message), 'the real failed first native answer is now rejected by the exact START response schema');
  const manualReason = '직접 작성한 장면 전환 설명 그대로';
  const manual = normalizeDirectorShotContinuity({ ...shot.continuity, transitionReason: manualReason }, shot, f.project.story);
  assert.equal(manual.transitionReason, manualReason, 'legacy/manual continuity normalization retains authored transition wording');
});

test('app-inherited START camera schema excludes future entrants while retaining valid END entry and cropped START subsets', () => {
  const f = preparedFixture(), jo = { id: 'jo', position: 'Inside the doorway.', facing: 'Toward Mara.', travel: 'Still after arriving.', pose: 'Standing with hands at his sides.' };
  f.project.story.characters.push({ id: 'jo', name: 'Jo', appearance: 'An older man in a black coat.', referenceIds: [] });
  f.project.story.beats[1].characterIds.push('jo'); f.project.story.beats[1].description += ' Jo enters afterward and stops inside the doorway.';
  f.project.idea = 'Preserve the original doorway entrance and every source action. A close crop may exclude already present people.';
  prepareProductionFixtureSource(f); const first = normalizeDirectorNarrativeShot(rawShot(f, 0), f.project, f.allocation, 0), before = clone({ project: f.project, first });
  const scope = directorNarrativeShotScope(f.project, f.allocation, 1, [first]), frame = scope.schema.properties.camera.properties.frameCast.properties;
  assert.deepEqual(frame.startIds.items.enum, ['mara']); assert.equal(frame.startIds.maxItems, 1);
  assert.deepEqual(frame.endIds.items.enum, ['mara', 'jo']); assert.equal(frame.endIds.maxItems, 2);
  assert.match(frame.startIds.description, /subset of the exact app-owned physical START/);
  const raw = rawShot(f, 1); raw.continuity.endDelta.actorChanges.push(clone(jo)); raw.camera.frameCast.endIds.push('jo');
  const wrong = clone(raw); wrong.camera.frameCast.startIds = ['jo'];
  assert.throws(() => normalizeDirectorNarrativeShot(wrong, f.project, f.allocation, 1, [first]), error => error.code === 'invalid-ai-output' && /camera\.frameCast\.startIds/.test(error.message));
  const valid = normalizeDirectorNarrativeShot(raw, f.project, f.allocation, 1, [first]);
  assert.deepEqual(valid.continuity.start, first.continuity.end); assert.deepEqual(valid.continuity.end.actors.at(-1), jo);
  for (const connection of ['cut', 'continue']) {
    const cropped = clone(raw); cropped.connection = connection; cropped.camera.frameCast.startIds = [];
    const shot = normalizeDirectorNarrativeShot(cropped, f.project, f.allocation, 1, [first]);
    assert.deepEqual(shot.camera.frameCast.startIds, []); assert.equal(shot.connection, connection); assert.deepEqual(shot.continuity.start, first.continuity.end);
  }
  const incomplete = clone(raw); delete incomplete.continuity.endDelta.actorChanges.at(-1).pose;
  assert.throws(() => normalizeDirectorNarrativeShot(incomplete, f.project, f.allocation, 1, [first]), /newly visible actor needs its complete position/);
  assert.equal(request(scope.messages).authority.idea, before.project.idea); assert.deepEqual({ project: f.project, first }, before);
});

test('an empty inherited physical START has no camera actor candidates but current-event entrants remain available at END', () => {
  const f = preparedFixture(), empty = rawShot(f, 0);
  empty.continuity.openingActors = []; empty.continuity.endDelta.actorChanges = [];
  empty.camera.focusEntityId = 'room'; empty.camera.frameCast = { startIds: [], endIds: [] };
  const first = normalizeDirectorNarrativeShot(empty, f.project, f.allocation, 0), before = clone(f.project), schema = directorNarrativeShotSchema(f.project, f.allocation, 1, [first]);
  assert.equal(schema.properties.camera.properties.frameCast.properties.startIds.maxItems, 0);
  assert.deepEqual(schema.properties.camera.properties.frameCast.properties.endIds.items.enum, ['mara']);
  const raw = rawShot(f, 1); raw.camera.frameCast = { startIds: [], endIds: ['mara'] };
  const shot = normalizeDirectorNarrativeShot(raw, f.project, f.allocation, 1, [first]);
  assert.deepEqual(shot.continuity.start.actors, []); assert.deepEqual(shot.continuity.end.actors.map(actor => actor.id), ['mara']);
  const wrong = clone(raw); wrong.camera.frameCast.startIds.push('mara');
  assert.throws(() => normalizeDirectorNarrativeShot(wrong, f.project, f.allocation, 1, [first]), error => error.code === 'invalid-ai-output' && /camera\.frameCast\.startIds/.test(error.message));
  assert.deepEqual(f.project, before);
});

test('app allocation owns six ten-second slots and keeps explicit counts/profile limits', () => {
  const f = fixture(); assert.equal(f.allocation.shots.length, 6);
  assert.deepEqual(f.allocation.shots.map(s => s.duration), [10, 10, 10, 10, 10, 10]);
  assert.deepEqual(f.allocation.shots.map(s => [s.startSeconds, s.endSeconds]), [[0, 10], [10, 20], [20, 30], [30, 40], [40, 50], [50, 60]]);
  assert.equal(new Set(f.allocation.shots.map(s => s.id)).size, 6);
  assert.equal(directorNarrativePlanAllocation({ ...f.project, idea: 'Eight connected shots.' }).shots.length, 8);
  assert.throws(() => directorNarrativePlanAllocation(f.project, { shotCount: 3 }), { code: 'director_duration_requires_split' });
  assert.ok(directorNarrativePlanAllocation(f.project, { limits: { maxSeconds: 8 } }).shots.every(s => s.duration <= 8));
});

test('temporal source coverage reaches the complete screenplay ending and keeps speaker blocks intact', () => {
  const f = fixture();
  const blocks = [
    'INT. OPULENT ROOM - NIGHT',
    'The camera pans across the room. James stands in a navy suit, with a neutral expression and hands at his sides.',
    'The door opens and his father Erik enters. James stiffens as he recognizes him.',
    'ERIK\n(softly)\nYou never came back.',
    'JAMES\n(quietly)\nI had to leave.',
    'They lock eyes in a heavy silence. The camera stays with James as the conversation unfolds.',
    'ERIK\nYour mother... she was not sick. She was murdered.',
    'James steps back, his calm expression changing to horror as the revelation settles over him.',
    'JAMES\n(whispering)\nWhy did you not tell me?',
    'ERIK\nBecause I was afraid of what you would do.',
    'The camera moves close to James as he realizes his father deceived him. The room fades to black and a distant clock chimes. 끝. 🕰️',
  ];
  const script = '\r\n ' + blocks.join('\r\n\r\n') + '\r\n', before = clone(f.allocation);
  f.project.story.script = script;
  const ranges = directorNarrativeScreenplayRanges(script, f.allocation);
  assert.equal(ranges.length, 6); assert.equal(ranges[0].startOffset, 0); assert.equal(ranges.at(-1).endOffset, script.length);
  assert.deepEqual(Buffer.from(ranges.map(range => range.sourceText).join('')), Buffer.from(script));
  assert.equal(ranges[0].startFraction, 0); assert.equal(ranges.at(-1).endFraction, 1);
  for (const [index, range] of ranges.entries()) {
    assert.equal(range.mode, 'temporal-source-coverage'); assert.equal(range.sourceText, script.slice(range.startOffset, range.endOffset));
    assert.equal(range.shotId, f.allocation.shots[index].id); assert.equal(range.eventId, f.allocation.shots[index].beatId);
    if (index) assert.equal(range.startOffset, ranges[index - 1].endOffset);
  }
  for (const block of blocks.filter(block => block.startsWith('ERIK\n') || block.startsWith('JAMES\n')))
    assert.equal(ranges.filter(range => range.sourceText.includes(block)).length, 1, 'each complete speaker/delivery/dialogue block belongs to one range');
  assert.match(ranges.at(-1).sourceText, /fades to black/); assert.match(ranges.at(-1).sourceText, /clock chimes/);
  const payload = request(directorNarrativeStoryboardMessages(f.project, f.allocation));
  assert.equal(payload.confirmedNarrative.script, script);
  assert.deepEqual(payload.allocation.shots.map(slot => slot.screenplayRange), directorNarrativePlanningRanges(script, f.allocation));
  assert.equal(payload.allocation.shots.at(-1).finalOutcome, f.project.story.endingPrompt);
  assert.equal(payload.allocation.screenplayOffsetUnit, 'utf16-code-unit'); assert.deepEqual(f.allocation, before);
  assert.match(directorNarrativeStoryboardMessages(f.project, f.allocation)[0].content, /whole-film story, not a sentence-to-shot allocation/);
  const saved = normalizeDirectorNarrativeStoryboard(f.storyboard, f.project, f.allocation);
  assert.equal(saved.script, script); assert.equal(directorProductionSourceCurrent(saved), true); assert.equal(saved.storyboard.sourceRanges.map(range => range.sourceText).join(''), saved.productionScript);
});

test('source anchors follow allocated time, preserve repeated text and keep a single brief whole', () => {
  const f = fixture(), script = Array.from({ length: 12 }, (_, index) => 'Passage ' + index + ': ' + 'Complete source phrase. '.repeat(3)).join('\n\n');
  const equal = directorNarrativeScreenplayRanges(script, f.allocation), weighted = clone(f.allocation);
  weighted.shots.forEach((slot, index) => { slot.duration = index === 0 ? 15 : 9; });
  const ranges = directorNarrativeScreenplayRanges(script, weighted);
  assert.equal(ranges[0].endFraction, .25); assert.ok(ranges[0].endOffset > equal[0].endOffset);
  assert.equal(ranges.map(range => range.sourceText).join(''), script);
  const brief = '  Mara stays quietly beside the token.\n';
  const short = directorNarrativeScreenplayRanges(brief, f.allocation);
  assert.ok(short.every(range => range.mode === 'whole-story-progression' && range.sourceText === brief));
  assert.equal(short[0].startFraction, 0); assert.equal(short.at(-1).endFraction, 1);
  assert.equal(short[1].startFraction, short[0].endFraction);
  const repeated = 'The room stays still.\n\n'.repeat(6);
  const repeatedRanges = directorNarrativeScreenplayRanges(repeated, f.allocation);
  assert.equal(repeatedRanges.map(range => range.sourceText).join(''), repeated);
  assert.equal(repeatedRanges.filter(range => range.sourceText === 'The room stays still.\n\n').length, 6, 'exact human repetition is retained, not deduplicated');
});

test('storyboard is a true ordered event partition and preserves the entire confirmed narrative and human authority', () => {
  const f = fixture(); f.project.idea = 'Quiet ending; keep the same red coat.\n 한글 소재 그대로.';
  prepareProductionFixtureSource(f); const before = clone(f.project), scope = directorNarrativeStoryboardScope(f.project, f.allocation);
  const payload = request(scope.messages);
  assert.deepEqual(payload.confirmedNarrative, Object.fromEntries(['title', 'synopsis', 'bible', 'script', 'endingPrompt', 'characters', 'locations'].map(key => [key, before.story[key]])));
  assert.equal(payload.confirmedNarrative.beats, undefined); assert.equal(payload.confirmedNarrative.continuity, undefined);
  assert.equal(payload.priorEventAllocation, undefined, 'the app storage bridge does not become planning authority');
  assert.equal(payload.authority.idea, before.idea);
  assert.deepEqual(payload.authority.references, before.references); assert.deepEqual(payload.authority.referenceAnalysis, before.referenceAnalysis);
  assert.equal(JSON.parse(scope.messages.at(-1).content).packing, undefined, 'complete direct JSON is preferred when it fits');
  const story = normalizeDirectorNarrativeStoryboard(f.storyboard, f.project, f.allocation);
  for (const key of ['script', 'endingPrompt', 'bible', 'characters', 'locations']) assert.deepEqual(story[key], before.story[key]);
  assert.deepEqual(story.beats.map(b => b.id), f.allocation.shots.map(s => s.beatId));
  assert.deepEqual(story.beats.map(b => b.description), actions);
  assert.equal(story.worldPrepared, false); assert.equal(story.storyboard.semanticApproval, false);
  assert.deepEqual(story.storyboard.generatedEvents, story.beats);
  assert.equal(story.directionReview, undefined); assert.deepEqual(f.project, before);
  const wrong = clone(f.storyboard); wrong.events.reverse();
  assert.throws(() => normalizeDirectorNarrativeStoryboard(wrong, f.project, f.allocation), { code: 'director_narrative_plan_invalid' });
  const missing = clone(f.storyboard); missing.events.pop();
  assert.throws(() => normalizeDirectorNarrativeStoryboard(missing, f.project, f.allocation), { code: 'invalid-ai-output' });
  const unknown = clone(f.storyboard); unknown.events[0].characterIds = ['invented_actor'];
  assert.throws(() => normalizeDirectorNarrativeStoryboard(unknown, f.project, f.allocation), { code: 'invalid-ai-output' });
  assert.equal(directorNarrativeStoryboardSchema(f.allocation, f.project.story).properties.events.minItems, 6);
});

test('one event writer receives its exact current source passage and all earlier events without reassigning the final closure', () => {
  const f = fixture(); f.project.idea = 'Keep the same red coat.\n사람이 작성한 지시 그대로.';
  f.project.comments = [{ id: 'comment', text: 'Keep the quiet interval.\n Exact original comment.' }];
  const repeated = { characterId: 'mara', text: 'Ready.\n준비됐어.', delivery: 'Softly, then pause.' };
  f.project.story.script = [actions[0], 'MARA\nReady.\n준비됐어.\nMARA\nReady.\n준비됐어.',
    'MARA\nReady.\n준비됐어.', ...actions.slice(3)].join('\n\n');
  f.storyboard.events[1].dialogue = [clone(repeated), clone(repeated)];
  f.storyboard.events[2].dialogue = [clone(repeated)];
  const original = clone(f.project), expectedRanges = directorNarrativePlanningRanges(f.project.story.script, f.allocation), events = [];
  for (let index = 0; index < f.allocation.shots.length; index++) {
    const correction = index === 2 ? 'Keep this complete correction. 한글 원문도 남겨.' : undefined;
    const scope = directorNarrativeEventScope(f.project, f.allocation, index, events, { contextTokens: 16384, maxTokens: 1800, correction });
    const payload = request(scope.messages), schema = scope.schema.properties.events;
    assert.equal(schema.minItems, 1); assert.equal(schema.maxItems, 1);
    assert.equal(schema.items.properties.id.const, f.allocation.shots[index].beatId);
    assert.deepEqual(schema.items.properties.id.enum, [f.allocation.shots[index].beatId]);
    assert.deepEqual(payload.currentSlot, f.allocation.shots[index]); assert.deepEqual(payload.currentScreenplayRange, expectedRanges[index]);
    assert.equal(payload.currentScreenplayRange.sourceText, original.story.script.slice(expectedRanges[index].startOffset, expectedRanges[index].endOffset));
    assert.deepEqual(payload.previousEvents, events); assert.deepEqual(payload.allocation, f.allocation);
    assert.equal(payload.confirmedNarrative.script, original.story.script); assert.deepEqual(payload.authority.comments, original.comments);
    assert.deepEqual(payload.authority.references, original.references); assert.deepEqual(payload.authority.referenceAnalysis, original.referenceAnalysis);
    assert.equal(payload.correction, correction); assert.equal(Object.keys(JSON.parse(scope.messages.at(-1).content)).at(-1), 'currentScreenplayRange');
    assert.equal(payload.finalSlot, index === 5); assert.equal(payload.endingContext, index === 5 ? original.story.endingPrompt : undefined);
    assert.equal(scope.maxTokens, 1800); assert.ok(scope.inputTokens <= scope.inputBudget);
    const value = { events: [clone(f.storyboard.events[index])] }, before = clone(value);
    const event = normalizeDirectorNarrativeEvent(value, f.project, f.allocation, index);
    assert.deepEqual(Object.keys(event).sort(), ['id', 'title', 'description', 'cause', 'result', 'characterIds', 'locationId', 'dialogue'].sort());
    assert.deepEqual(event.dialogue, f.storyboard.events[index].dialogue); assert.deepEqual(value, before); events.push(event);
  }
  assert.deepEqual(normalizeDirectorNarrativeStoryboard({ events }, f.project, f.allocation),
    normalizeDirectorNarrativeStoryboard(f.storyboard, f.project, f.allocation), 'all single-event results remain accepted by the unchanged whole-storyboard contract');
  assert.deepEqual(f.project, original); assert.deepEqual(events[1].dialogue, [repeated, repeated]);
  const role = directorNarrativeEventMessages(f.project, f.allocation, 5, events.slice(0, 5))[0].content;
  assert.match(role, /whole-film story, not literal shot wording or a sentence allocation/); assert.match(role, /begin from its last result, preserve persistent consequences and move the story forward/);
  assert.match(role, /currentSourceContract.utterances as exact dialogue inventory/);
  assert.match(role, /visual\/camera prose is not narration/); assert.match(role, /not another event afterward/);
});

test('assigned detail tasks isolate object, animal and landscape events from the full automatic plot', () => {
  for (const scenario of [
    { actor: { id: 'maker', name: 'The maker', appearance: 'A person in a gray apron. Exact identity Ω.', referenceIds: ['maker-ref'] },
      place: { id: 'workshop', name: 'Workshop', description: 'A workbench beside a wide doorway. 끝 Ω.' },
      incoming: 'The maker holds a wooden disc beside the bench.', development: 'The maker sets the wooden disc onto the bench.',
      result: 'The disc rests on the bench and the maker has empty hands.' },
    { actor: { id: 'otter', name: 'The otter', appearance: 'A brown otter with a white chin. Exact identity Ω.', referenceIds: ['otter-ref'] },
      place: { id: 'river', name: 'Riverbank', description: 'A shallow river beneath a willow. 끝 Ω.' },
      incoming: 'The otter rests at the river edge.', development: 'The otter enters the shallow river and begins swimming.',
      result: 'The otter floats in the shallow water.' },
    { actor: undefined, place: { id: 'valley', name: 'Valley', description: 'A valley with fog between two wooded ridges. 끝 Ω.' },
      incoming: 'Thin fog lies over the valley.', development: 'A shaft of sunlight crosses the valley and illuminates the fog.',
      result: 'The illuminated fog glows above the trees.' },
  ]) {
    const f = fixture(); f.project.story.characters = scenario.actor ? [scenario.actor] : [];
    f.project.story.locations = [scenario.place];
    f.project.story.script = 'WHOLE_AUTOMATIC_PLOT_NOT_CURRENT. A later event resolves FUTURE_ACTION_SENTINEL.';
    f.project.story.synopsis = 'WHOLE_SYNOPSIS_SENTINEL'; f.project.story.bible = 'WHOLE_BIBLE_SENTINEL';
    f.project.story.endingPrompt = 'FINAL_AUTOMATIC_OUTCOME_NOT_CURRENT';
    const ids = scenario.actor ? [scenario.actor.id] : [];
    f.storyboard.events = f.allocation.shots.map((slot, index) => ({ id: slot.beatId, title: 'Event ' + index,
      cause: index === 2 ? scenario.incoming : 'Earlier or later incoming ' + index + '.',
      description: index === 2 ? scenario.development : 'UNRELATED_EVENT_ACTION_' + index,
      result: index === 2 ? scenario.result : 'Completed event result ' + index + '.',
      characterIds: clone(ids), locationId: scenario.place.id, dialogue: [] }));
    const map = eventProgressionFixture(f), previous = clone(f.storyboard.events.slice(0, 2)), before = clone({ project: f.project, map, previous });
    const scope = directorNarrativeEventScope(f.project, f.allocation, 2, previous, { progressionMap: map, contextTokens: 8192 });
    const data = request(scope.messages);
    assert.equal(scope.messages.filter(message => message.role === 'user').length, 1);
    assert.deepEqual(data.currentProductionEntry, map.entries[2]);
    assert.deepEqual(data.previousProductionEvent, previous[1]);
    assert.deepEqual(data.nextIncoming, { eventId: map.entries[3].eventId, incoming: map.entries[3].incoming, locationId: map.entries[3].locationId });
    assert.deepEqual(data.materialIdentities, { characters: f.project.story.characters, locations: f.project.story.locations });
    assert.equal(data.currentScreenplayRange, undefined); assert.equal(data.confirmedNarrative, undefined);
    assert.equal(data.filmProgression, undefined); assert.equal(data.previousEvents, undefined); assert.equal(data.allocation, undefined);
    const text = JSON.stringify(data);
    for (const sentinel of ['WHOLE_AUTOMATIC_PLOT_NOT_CURRENT', 'FUTURE_ACTION_SENTINEL', 'WHOLE_SYNOPSIS_SENTINEL', 'WHOLE_BIBLE_SENTINEL',
      'FINAL_AUTOMATIC_OUTCOME_NOT_CURRENT', 'UNRELATED_EVENT_ACTION_0', 'UNRELATED_EVENT_ACTION_3', 'UNRELATED_EVENT_ACTION_5'])
      assert.equal(text.includes(sentinel), false, scenario.place.id + ': unrelated generated context is outside this task');
    assert.equal(data.eventTaskProjection.scope, 'assigned-production-event');
    assert.equal(data.eventTaskProjection.currentEventId, f.allocation.shots[2].beatId);
    assert.deepEqual(data.eventTaskProjection.wholeSourceReviewOwners, ['film-progression-review', 'global-plan-semantic-review']);
    assert.equal(data.eventTaskProjection.semanticApproval, false); assert.equal(data.eventTaskProjection.pixelApproval, false);
    assert.ok(scope.inputTokens <= scope.inputBudget);
    assert.deepEqual({ project: f.project, map, previous }, before);
  }
});

test('one complete prior event preserves time and prop consequences absent from a thematic result for blank, person, animal and landscape inputs', () => {
  for (const scenario of ['blank', 'person', 'animal', 'landscape']) {
    const f = fixture();
    if (scenario === 'blank') { f.project.references = []; f.project.referenceAnalysis = []; f.project.style = ''; }
    if (scenario === 'animal') f.project.story.characters = [{ id: 'otter', name: 'Otter', appearance: 'A brown otter.', referenceIds: [] }];
    if (scenario === 'landscape') f.project.story.characters = [];
    const actorIds = f.project.story.characters.map(actor => actor.id);
    for (const event of f.storyboard.events) event.characterIds = clone(actorIds);
    f.project.story.script = 'WHOLE_AUTOMATIC_STORY_SENTINEL';
    const map = eventProgressionFixture(f), previous = clone(f.storyboard.events.slice(0, 2));
    const prior = previous[1], speaker = actorIds[0] || '';
    prior.description = 'At dawn, the blue box is now open beside the stone wall. The light remains pale. 마지막 묘사 Ω.';
    prior.cause = 'The earlier event began with the box closed. Exact incoming context Ω.';
    prior.result = 'A quiet sense of acceptance has emerged.';
    prior.dialogue = [{ characterId: speaker, text: 'The key stays in the box.\n상자 속 열쇠 Ω.', delivery: 'Softly, at the end.' }];
    map.entries[2].incoming = prior.result;
    const before = clone({ project: f.project, previous, map });
    const scope = directorNarrativeEventScope(f.project, f.allocation, 2, previous, { progressionMap: map, contextTokens: 8192 });
    const data = request(scope.messages);
    assert.deepEqual(data.previousProductionEvent, prior, scenario + ': the complete immediately preceding authored facts survive');
    assert.equal(data.previousProductionEvent.result.includes('dawn'), false);
    assert.equal(data.previousProductionEvent.result.includes('blue box'), false);
    assert.deepEqual(data.currentProductionEntry, map.entries[2]);
    assert.deepEqual(data.nextIncoming, { eventId: map.entries[3].eventId, incoming: map.entries[3].incoming, locationId: map.entries[3].locationId });
    assert.equal(scope.messages.map(message => (message.content.match(/"currentProductionEntry"/g) || []).length).reduce((a, b) => a + b), 1);
    assert.equal(data.previousEvents, undefined); assert.equal(data.actualPreviousResult, undefined);
    assert.equal(data.confirmedNarrative, undefined); assert.equal(data.filmProgression, undefined);
    assert.equal(JSON.stringify(data).includes('WHOLE_AUTOMATIC_STORY_SENTINEL'), false);
    assert.equal(JSON.stringify(data).includes(previous[0].description), false);
    assert.equal(data.eventTaskProjection.previousContext, 'complete-immediate-production-event');
    assert.equal(data.eventTaskProjection.previousEventAuthority, 'unapproved-planning-context');
    assert.equal(data.eventTaskProjection.semanticApproval, false); assert.equal(data.eventTaskProjection.pixelApproval, false);
    assert.match(scope.messages[0].content, /not an instruction to perform or replay them now/);
    assert.match(scope.messages[0].content, /not an observed generated take or established physical START/);
    assert.ok(scope.inputTokens <= scope.inputBudget);
    assert.deepEqual({ project: f.project, previous, map }, before);
  }
});

test('prior event transport excludes timed ledgers and fails an oversized complete handoff without shortening authored facts', () => {
  const f = fixture(), map = eventProgressionFixture(f), previous = clone(f.storyboard.events.slice(0, 2));
  previous[1].timeline = { rejectedExtraMetadata: 'TIMED_LEDGER_NOT_EVENT_AUTHORITY' };
  const data = request(directorNarrativeEventMessages(f.project, f.allocation, 2, previous, undefined, { progressionMap: map }));
  assert.equal(data.previousProductionEvent.timeline, undefined);
  assert.equal(JSON.stringify(data).includes('TIMED_LEDGER_NOT_EVENT_AUTHORITY'), false);
  previous[1].dialogue = Array.from({ length: 12 }, (_, index) => ({ characterId: 'mara',
    text: 'Complete previous spoken occurrence ' + index + '. ' + '가'.repeat(700) + ' Exact ending Ω.', delivery: 'Quietly.' }));
  const before = clone({ project: f.project, previous, map });
  assert.throws(() => directorNarrativeEventScope(f.project, f.allocation, 2, previous, { progressionMap: map, contextTokens: 8192 }),
    error => error.code === 'director_narrative_plan_context_too_large' && /Nothing was truncated/.test(error.message));
  assert.deepEqual(request(directorNarrativeEventMessages(f.project, f.allocation, 2, previous, undefined, { progressionMap: map })).previousProductionEvent.dialogue,
    previous[1].dialogue);
  assert.deepEqual({ project: f.project, previous, map }, before);
});

test('assigned detail transport preserves all direct human words and exact assigned speech without substituting a story summary', () => {
  const f = fixture();
  f.project.idea = 'Keep the blue scarf.\n누가 쓴 원문인지와 상관없이 끝까지 보존 Ω.';
  f.project.style = 'Hand-painted texture; preserve the exact human style. 끝 Ω.';
  f.project.comments = [{ id: 'whole-note', text: 'Keep this full global direction.\n Exact last line Ω.', status: 'pending' },
    { id: 'later-note', shotId: f.allocation.shots[5].id, text: 'This exact future-scoped human note remains available Ω.' }];
  f.project.references[0].description = 'Keep the original reference instruction.\n 마지막 소재 지시 Ω.';
  f.project.referenceAnalysis[0].observation += '\n Literal observed material Ω.';
  const map = eventProgressionFixture(f), line = { characterId: 'mara', text: 'Ready.\n준비됐어. Ω', delivery: 'Quietly, then pause.' };
  map.entries[0].dialogue = [clone(line), clone(line)];
  map.entries[0].speechAssignments = [{ sourceIndex: 0, characterId: 'mara' }, { sourceIndex: 1, characterId: 'mara' }];
  const before = clone({ project: f.project, map }), correction = 'Retain this complete repair finding.\n 마지막 수정 Ω.';
  const scope = directorNarrativeEventScope(f.project, f.allocation, 0, [], { progressionMap: map, correction, contextTokens: 16384 });
  const data = request(scope.messages);
  for (const key of ['idea', 'script', 'style', 'comments', 'references', 'referenceAnalysis', 'language'])
    assert.deepEqual(data.authority[key], f.project[key]);
  assert.deepEqual(data.currentProductionEntry, map.entries[0]); assert.equal(data.correction, correction);
  assert.equal(data.previousProductionEvent, undefined);
  const properties = scope.schema.properties.events.items.properties;
  assert.equal(properties.dialogue, undefined); assert.deepEqual(Object.keys(properties.dialogueDelivery.properties), ['0', '1']);
  const raw = clone(f.storyboard.events[0]); delete raw.dialogue; raw.dialogueDelivery = { 0: 'Softly. 첫 번째 Ω.', 1: 'Again, after a pause. 두 번째 Ω.' };
  const result = normalizeDirectorNarrativeEvent({ events: [raw] }, f.project, f.allocation, 0, { progressionMap: map });
  assert.deepEqual(result.dialogue, [{ ...line, delivery: raw.dialogueDelivery[0] }, { ...line, delivery: raw.dialogueDelivery[1] }]);
  const altered = clone(f.project); altered.story.script += '\n An unrelated automatic future event.';
  const next = request(directorNarrativeEventMessages(altered, f.allocation, 0, [], correction, { progressionMap: map }));
  assert.notEqual(next.eventTaskProjection.sourceFingerprint, data.eventTaskProjection.sourceFingerprint);
  const withoutFingerprint = value => { const copy = clone(value); delete copy.eventTaskProjection.sourceFingerprint; return copy; };
  assert.deepEqual(withoutFingerprint(next), withoutFingerprint(data), 'automatic story changes bind scope provenance without becoming extra current actions');
  assert.deepEqual({ project: f.project, map }, before);
});

test('authored stories, prop states, event edits and unverified saved shots retain complete context under assigned planning', () => {
  const cases = [
    f => { f.project.script = 'MARA\n내 원문 대사 Ω.\n\nKeep the complete final action.'; },
    f => { f.project.story.manualStoryEdit = true;
      f.project.story.continuity.groups[0].props[0].initialState.location = '벽 옆 두 번째 선반. Exact human prop state Ω.'; },
    f => { f.project.story.beats[2].description += '\n My exact authored event adjustment Ω.'; },
    f => { delete f.project.story.storyboard.generatedEvents; },
    f => { f.project.plan = { storyId: f.project.story.id, script: 'Exact whole manual plan Ω.',
      shots: [{ id: f.allocation.shots[0].id, beatId: f.allocation.shots[0].beatId, prompt: 'Keep this whole authored shot.\n마지막 Ω.',
        continuity: { start: { actors: [], props: [{ id: 'token', ...clone(token), location: '내가 정한 선반 Ω.' }] } } }] }; },
  ];
  for (const change of cases) {
    const f = preparedFixture(); change(f);
    const map = eventProgressionFixture(f), before = clone(f.project);
    const scope = directorNarrativeEventScope(f.project, f.allocation, 0, [], { progressionMap: map, contextTokens: 32768 });
    const data = request(scope.messages);
    assert.equal(data.eventTaskProjection.scope, 'complete-authored-production-context');
    assert.equal(data.eventTaskProjection.semanticApproval, false);
    assert.equal(data.confirmedNarrative.script, before.story.script);
    assert.equal(data.authority.script, before.script);
    assert.equal(data.authoredStoryDirections, undefined, 'the complete source has one authority location, not a second staging copy');
    if (before.story.manualStoryEdit || !before.story.storyboard.generatedEvents) {
      assert.deepEqual(data.confirmedNarrative, before.story);
      assert.deepEqual(data.confirmedNarrative.continuity.groups, before.story.continuity.groups);
    }
    assert.deepEqual(data.filmProgression, map); assert.deepEqual(data.currentProductionEntry, map.entries[0]);
    if (before.plan) assert.deepEqual(data.authoredPlanDirections, before.plan);
    if (before.story.storyboard.generatedEvents && !before.story.manualStoryEdit && !before.script && !before.plan)
      assert.deepEqual(data.humanEventDirections.events, [before.story.beats[2]]);
    assert.deepEqual(f.project, before);
  }
  const oversized = preparedFixture(); oversized.project.story.manualStoryEdit = true;
  oversized.project.story.continuity.groups[0].props[0].description = 'A complete human prop direction. '.repeat(1500) + 'HUMAN_TAIL Ω.';
  const map = eventProgressionFixture(oversized), before = clone(oversized.project);
  assert.throws(() => directorNarrativeEventScope(oversized.project, oversized.allocation, 0, [], { progressionMap: map, contextTokens: 8192 }),
    error => error.code === 'director_narrative_plan_context_too_large' && /Nothing was truncated/.test(error.message));
  assert.deepEqual(oversized.project, before);
});

test('saved authored shot directions route by exact app slot without importing unrelated shot records', () => {
  for (const subject of ['A ceramic cup', 'An otter', 'A mountain landscape']) {
    const f = preparedFixture(), map = eventProgressionFixture(f);
    f.project.plan = { title: `${subject} film`, script: 'Complete human plan text.\n마지막 Ω.',
      bible: 'Exact human shared appearance and location instructions Ω.',
      shots: f.allocation.shots.map((slot, index) => ({ id: slot.id, beatId: slot.beatId,
        prompt: `${subject}: exact authored shot ${index} Ω.`, description: (`Complete authored record ${index}. `).repeat(150),
        camera: { composition: `Human camera ${index} Ω.`, details: 'Keep all these exact camera details.' },
        continuity: { start: { props: [{ id: 'human-token', location: `Human shelf ${index} Ω.` }] } } })) };
    f.project.plan.shots.push({ id: 'unassigned-human', prompt: 'Keep this unassigned direct instruction Ω.',
      camera: { details: 'Unassigned exact camera words Ω.' } });
    const before = clone(f.project), index = 1, previous = [f.storyboard.events[0]],
      scope = directorNarrativeEventScope(f.project, f.allocation, index, previous,
        { progressionMap: map, contextTokens: 16384 }), data = request(scope.messages);
    assert.equal(data.eventTaskProjection.scope, 'complete-authored-production-context');
    assert.deepEqual(data.authoredPlanDirections, { ...before.plan,
      shots: [before.plan.shots[index], before.plan.shots.at(-1)] });
    assert.deepEqual(data.authoredPlanProjection.retainedShotIds, [f.allocation.shots[index].id, 'unassigned-human']);
    assert.deepEqual(data.authoredPlanProjection.unassignedShotIds, ['unassigned-human']);
    assert.deepEqual(data.authoredPlanProjection.otherSlotShotIds,
      f.allocation.shots.filter((_, position) => position !== index).map(slot => slot.id));
    assert.equal(data.authoredPlanProjection.otherSlotCoverage, 'saved-source-and-own-event-task');
    assert.equal(data.authoredPlanProjection.globalAuthoredShotCoverage, false);
    assert.equal(data.authoredStoryDirections, undefined);
    assert.equal(data.confirmedNarrative.continuity, undefined, 'unverified shot records do not make automatic physical staging human source');
    assert.deepEqual(data.previousEvents, previous); assert.deepEqual(data.currentProductionEntry, map.entries[index]);
    assert.deepEqual(f.project, before, 'projection changes no saved author record');
  }
});

test('ambiguous saved shot assignments remain complete unassigned authority rather than selecting one conflicting slot', () => {
  const f = preparedFixture(), map = eventProgressionFixture(f);
  const shot = { id: f.allocation.shots[0].id, beatId: f.allocation.shots[1].beatId,
    prompt: 'An ambiguous exact user direction Ω.', camera: { details: 'Every exact manual detail survives.' } };
  f.project.plan = { title: 'Manual ambiguity', shots: [shot] };
  const data = request(directorNarrativeEventMessages(f.project, f.allocation, 2, f.storyboard.events.slice(0, 2), undefined,
    { progressionMap: map }));
  assert.deepEqual(data.authoredPlanDirections.shots, [shot]);
  assert.deepEqual(data.authoredPlanProjection.unassignedShotIds, [shot.id]);
  assert.deepEqual(data.authoredPlanProjection.otherSlotShotIds, []);
});

test('single-event binding and complete-history budgets reject wrong outputs without weakening existing whole schema', () => {
  const f = fixture(), eventSchema = directorNarrativeEventSchema(f.project, f.allocation, 1).properties.events.items,
    value = { events: [Object.fromEntries(Object.keys(eventSchema.properties).map(key => [key, clone(f.storyboard.events[1][key])]))] };
  assert.doesNotThrow(() => normalizeDirectorNarrativeEvent(value, f.project, f.allocation, 1));
  const wrongId = clone(value); wrongId.events[0].id = f.allocation.shots[0].beatId;
  assert.throws(() => normalizeDirectorNarrativeEvent(wrongId, f.project, f.allocation, 1), { code: 'invalid-ai-output' });
  assert.throws(() => normalizeDirectorNarrativeEvent({ events: [] }, f.project, f.allocation, 1), { code: 'invalid-ai-output' });
  assert.throws(() => normalizeDirectorNarrativeEvent({ events: [value.events[0], value.events[0]] }, f.project, f.allocation, 1), { code: 'invalid-ai-output' });
  const unknown = clone(value); unknown.events[0].dialogue = [{ characterId: 'unknown', text: 'Ready.', delivery: '' }];
  assert.throws(() => normalizeDirectorNarrativeEvent(unknown, f.project, f.allocation, 1), { code: 'invalid-ai-output' });
  assert.throws(() => directorNarrativeEventScope(f.project, f.allocation, 1, []), /every preceding allocated event/);
  assert.throws(() => directorNarrativeEventScope(f.project, f.allocation, 1, [f.storyboard.events[1]]), /exact app-owned order/);
  assert.equal(directorNarrativeStoryboardSchema(f.allocation, f.project.story).properties.events.minItems, 6);
  f.project.idea = 'No dialogue.';
  assert.equal(directorNarrativeEventSchema(f.project, f.allocation, 1).properties.events.items.properties.dialogue.maxItems, 0);
  const silent = clone(value); silent.events[0].dialogue = [];
  assert.deepEqual(normalizeDirectorNarrativeEvent(silent, f.project, f.allocation, 1).dialogue, []);
  f.project.script = Array.from({ length: 900 }, (_, index) => 'Original authored fact ' + index + '.').join('\n');
  prepareProductionFixtureSource(f); const before = clone(f.project);
  assert.throws(() => directorNarrativeEventScope(f.project, f.allocation, 1, [f.storyboard.events[0]], { contextTokens: 4096, maxTokens: 1800 }),
    error => error.code === 'director_narrative_plan_context_too_large' && error.maxTokens === 1800 && /Nothing was truncated/.test(error.message));
  assert.deepEqual(f.project, before, 'overflow leaves every complete human fact and saved storyboard untouched');
});

test('replanning separates prior app allocation from the complete screenplay and preserves exact human event changes', () => {
  const f = preparedFixture();
  f.project.comments = [{ id: 'human-note', shotId: '', text: 'Preserve the quiet interval.\n끝 대사는 그대로.', status: 'pending' }];
  prepareProductionFixtureSource(f); const before = clone(f.project), unchanged = request(directorNarrativeStoryboardMessages(f.project, f.allocation));
  assert.equal(unchanged.confirmedNarrative.script, before.story.script);
  assert.equal(unchanged.confirmedNarrative.beats, undefined); assert.equal(unchanged.confirmedNarrative.storyboard, undefined);
  assert.equal(unchanged.confirmedNarrative.worldPrepared, undefined); assert.equal(unchanged.confirmedNarrative.continuity, undefined);
  assert.equal(unchanged.priorEventAllocation, undefined, 'known unchanged app events need not be copied as a second screenplay');
  assert.equal(unchanged.humanEventDirections, undefined);
  assert.deepEqual(unchanged.authority.comments, before.comments);
  f.project.story.beats[2].description = 'Mara remains completely still for this interval.\n This is an exact human direction.';
  f.project.story.beats.splice(4, 1);
  const changed = request(directorNarrativeStoryboardMessages(f.project, f.allocation));
  assert.deepEqual(changed.humanEventDirections.events, [f.project.story.beats[2]]);
  assert.deepEqual(changed.humanEventDirections.removedEventIds, [before.story.beats[4].id]);
  assert.equal(changed.confirmedNarrative.script, before.story.script);
  assert.deepEqual(changed.authority.comments, before.comments);
  assert.deepEqual(before.story.storyboard.generatedEvents, before.story.beats, 'source snapshot remains complete');

  const legacyMarker = clone(before); delete legacyMarker.story.storyboard.generatedEvents;
  const prior = request(directorNarrativeStoryboardMessages(legacyMarker, f.allocation));
  assert.equal(prior.priorEventAllocation.source, 'prior-app-production-allocation');
  assert.equal(prior.priorEventAllocation.provenanceUnknown, true);
  assert.deepEqual(prior.priorEventAllocation.events, legacyMarker.story.beats);
  assert.deepEqual(prior.priorEventAllocation.preparedStaging, legacyMarker.story.continuity);
  assert.equal(prior.confirmedNarrative.script, before.story.script);
  assert.match(directorNarrativeStoryboardMessages(legacyMarker, f.allocation)[0].content, /original story.*expanded production plan separately/);
  assert.deepEqual(legacyMarker.story.beats, before.story.beats, 'replanning projection never changes the saved prior events');

  const manual = clone(before); delete manual.story.pipeline;
  assert.deepEqual(request(directorNarrativeStoryboardMessages(manual, f.allocation)).confirmedNarrative, manual.story,
    'non-narrative/manual story fields remain supplied in full');
});

test('compact sets prepare only used locations without replacing screenplay, cast or original place description', () => {
  const f = preparedFixture(), original = fixture().project.story;
  for (const key of ['script', 'endingPrompt', 'bible', 'characters']) assert.deepEqual(f.project.story[key], original[key]);
  assert.equal(f.project.story.locations[0].description, original.locations[0].description);
  assert.equal(f.project.story.locations[0].imagePrompt, f.world.layout);
  assert.equal(f.project.story.worldPrepared, true); assert.equal(f.project.story.continuity.groups.length, 1);
  assert.notEqual(f.world.id, 'placeholder'); assert.deepEqual(f.world.props[0].initialState, token);
  const story = clone(f.project.story); story.locations.push({ id: 'unused', name: 'Unused', description: 'An unused place.', referenceIds: [] });
  assert.deepEqual(directorNarrativeWorldTasks(story), [f.task]);
  assert.throws(() => applyDirectorNarrativeWorlds(story, []), { code: 'director_narrative_plan_invalid' });
  assert.throws(() => directorNarrativeShotSchema(fixture().project, f.allocation, 0), /Prepare the ordered/);
  const payload = request(directorNarrativeWorldScope(f.project, f.task, { contextTokens: 16384 }).messages);
  assert.equal(payload.confirmedNarrative.script, original.script); assert.deepEqual(payload.previouslyPreparedSets, []);
  assert.deepEqual(payload.currentSetEvents, f.project.story.beats);
  assert.equal(payload.confirmedNarrative.beats, undefined);
  assert.deepEqual(payload.priorStaging.continuity, f.project.story.continuity);
  assert.match(directorNarrativeWorldScope(f.project, f.task, { contextTokens: 16384 }).messages[0].content, /Select axis endpoints from setLandmarks/);
  assert.match(directorNarrativeWorldScope(f.project, f.task, { contextTokens: 16384 }).messages[0].content, /Actor action belongs only to initialActors/);
  const schema = directorNarrativeWorldSchema(f.project.story, f.task);
  assert.equal(schema.properties.props.maxItems, 8);
  assert.deepEqual(schema.properties.layoutSourceId.enum, ['room']);
  assert.equal(schema.properties.layout, undefined); assert.equal(schema.properties.cameraSide, undefined);
  const invented = clone(f.worldValue); invented.axis.fromLandmarkId = 'Mara walks to Jo';
  assert.throws(() => normalizeDirectorNarrativeWorld(invented, f.project.story, f.task), { code: 'invalid-ai-output' });
  const long = clone(f.project.story); long.locations[0].description = 'The doorway and shelf remain in this connected room. '.repeat(20).trim();
  prepareProductionFixtureSource({ ...f, project: { ...f.project, story: long } });
  assert.equal(normalizeDirectorNarrativeWorld(f.worldValue, long, f.task).layout, long.locations[0].description);
});

test('active world preparation separates existing hidden or offscreen props from objects physically formed later without approving or rewriting a model interpretation', () => {
  const cases = [
    { description: 'A brass clasp.', action: 'Mara opens a closed tin and finds the brass clasp.',
      initialState: { exists: true, location: 'Inside the closed tin.', ownerId: '', visibility: 'hidden' } },
    { description: 'A wooden shuttle.', action: 'Mara reaches the far shelf and retrieves the wooden shuttle.',
      initialState: { exists: true, location: 'On the far shelf outside the opening view.', ownerId: '', visibility: 'offscreen' } },
    { description: 'A folded paper crane.', action: 'Mara folds a flat sheet into a new paper crane.',
      initialState: { exists: false, location: 'Not yet formed from the flat sheet.', ownerId: '', visibility: 'offscreen' } },
  ];
  for (const item of cases) {
    const f = fixture(), source = ['Mara enters the workshop.', 'Mara approaches the work area.', item.action,
      'Mara carries the resulting object to the adjoining hall.', 'Mara places the object on the hall bench.',
      'Mara steps back from the object on the hall bench.'];
    Object.assign(f.project.story, { title: 'An object journey', synopsis: 'Reveal or form an object, then move it to the hall.',
      bible: 'One woman in a red coat, the workshop and hall, and the source-described object.',
      script: source.join('\n\n'), endingPrompt: source.at(-1) });
    f.project.comments = [{ id: 'human-object-direction', text: 'Keep the exact object and its source formation or discovery timing. Ω' }];
    f.project.story.locations.push({ id: 'hall', name: 'Hall', description: 'An adjoining hall with a bench.', referenceIds: [] });
    f.storyboard.events.forEach((event, index) => Object.assign(event, { description: source[index],
      cause: index ? 'The preceding source event has completed.' : 'Mara arrives at the workshop.',
      result: index === 5 ? source.at(-1) : 'The current source event is complete.', locationId: index >= 3 ? 'hall' : 'room' }));
    f.project.story = normalizeDirectorNarrativeStoryboard(f.storyboard, f.project, f.allocation);
    const [task, hallTask] = directorNarrativeWorldTasks(f.project.story);
    const value = { ...worldGeometry(f.project.story, task), initialActors: { mara: { presence: 'in-scene',
      ...Object.fromEntries(Object.entries(states()[0].actors[0]).filter(([key]) => key !== 'id')),
      sourceCueId: sourceCueId(f.project.story, source[0]) } },
    props: [{ id: 'source_object', description: item.description, initialState: clone(item.initialState) }] };
    const before = clone({ project: f.project, value }), schema = directorNarrativeWorldSchema(f.project.story, task);
    const stateSchema = schema.properties.props.items.properties.initialState.properties;
    assert.equal(stateSchema.exists.type, 'boolean'); assert.equal(stateSchema.exists.enum, undefined, 'Both physical existence values remain authorable.');
    assert.match(stateSchema.exists.description, /independent of visibility or discovery/);
    assert.match(stateSchema.exists.description, /not yet physically created/);
    assert.deepEqual(stateSchema.visibility.enum, ['visible', 'hidden', 'offscreen']);
    assert.match(stateSchema.visibility.description, /existing object can be hidden or offscreen/);
    const scope = directorNarrativeWorldScope(f.project, task, { contextTokens: 8192 }), data = request(scope.messages);
    assert.equal(data.confirmedNarrative.script, f.project.story.script);
    assert.deepEqual(data.authority.comments, f.project.comments);
    assert.match(data.propStateInstruction, /before the FIRST action of the entire film/);
    assert.match(data.propStateInstruction, /not yet discovered/);
    assert.match(data.propStateInstruction, /before source-established physical creation/);
    assert.match(data.propStateInstruction, /fallible preparation states, not semantic or pixel approval/);
    assert.ok(scope.inputTokens <= scope.inputBudget, 'The complete source and field semantics fit the unchanged 8K context.');
    const world = normalizeDirectorNarrativeWorld(value, f.project.story, task);
    assert.deepEqual(world.props[0].initialState, item.initialState);
    assert.equal(world.passed, undefined); assert.equal(world.semanticApproval, undefined); assert.equal(world.pixelApproval, undefined);
    const hallValue = { ...clone(value), ...worldGeometry(f.project.story, hallTask) };
    hallValue.initialActors.mara.sourceCueId = sourceCueId(f.project.story, source[3]);
    const hallSchema = directorNarrativeWorldSchema(f.project.story, hallTask, { worlds: [world] });
    const literalState = hallSchema.properties.props.items.oneOf[0].properties.initialState.properties;
    for (const key of ['exists', 'location', 'ownerId', 'visibility']) assert.deepEqual(literalState[key].enum, [item.initialState[key]]);
    const hall = normalizeDirectorNarrativeWorld(hallValue, f.project.story, hallTask, { worlds: [world] });
    assert.deepEqual(hall.props[0].initialState, item.initialState,
      'Later use, discovery or creation does not reset the shared registry from global film-start to current-set time.');
    if (item.initialState.exists) {
      const mistaken = clone(value); mistaken.props[0].initialState.exists = false;
      const rawBefore = clone(mistaken), unadmitted = normalizeDirectorNarrativeWorld(mistaken, f.project.story, task);
      assert.equal(unadmitted.props[0].initialState.exists, false,
        'Shape normalization does not turn a model interpretation into success by rewriting discovery words or forcing every object to exist.');
      assert.equal(unadmitted.semanticApproval, undefined); assert.equal(unadmitted.pixelApproval, undefined);
      assert.deepEqual(mistaken, rawBefore);
    }
    assert.deepEqual({ project: f.project, value }, before, 'Original story, human directions and authored physical state are never mutated.');
  }
});

test('tracked prop appearance, film-start custody and known ownership remain exact across sets', () => {
  const f = preparedFixture(), story = clone(f.project.story);
  story.locations.push({ id: 'hall', name: 'Hall', description: 'A connected hall.', referenceIds: [] });
  story.beats[1].locationId = 'hall'; prepareProductionFixtureSource({ ...f, project: { ...f.project, story } });
  const task = directorNarrativeWorldTasks(story).find(t => t.locationId === 'hall');
  assert.ok(task);
  const hallValue = clone(f.worldValue);
  Object.assign(hallValue, worldGeometry(story, task));
  hallValue.initialActors.mara.sourceCueId = sourceCueId(story, story.storyboard.sourceRanges.find(range => range.eventId === story.beats[1].id).sourceText);
  const unchanged = normalizeDirectorNarrativeWorld(hallValue, story, task, { worlds: [f.world] });
  assert.deepEqual(unchanged.props[0].initialState, token);
  for (const change of [{ ownerId: 'mara' }, { location: 'On the hall floor.' }]) {
    const value = clone(hallValue); Object.assign(value.props[0].initialState, change);
    assert.throws(() => normalizeDirectorNarrativeWorld(value, story, task, { worlds: [f.world] }), { code: 'invalid-ai-output' });
  }
  const appearance = clone(hallValue); appearance.props[0].description = 'One blue token.';
  assert.throws(() => normalizeDirectorNarrativeWorld(appearance, story, task, { worlds: [f.world] }), { code: 'invalid-ai-output' });
  const nonexistent = clone(hallValue); nonexistent.props[0].initialState = { exists: false, location: 'Not yet created.', ownerId: 'mara', visibility: 'offscreen' };
  assert.throws(() => normalizeDirectorNarrativeWorld(nonexistent, story, task), /nonexistent prop/);
  const foreign = clone(hallValue); foreign.props[0].initialState.ownerId = 'unknown';
  assert.throws(() => normalizeDirectorNarrativeWorld(foreign, story, task), { code: 'invalid-ai-output' });
});

test('later set world schema binds exact registered objects and supplies disjoint app identities for genuinely new props', () => {
  const f = preparedFixture(), story = clone(f.project.story);
  story.locations.push({ id: 'hall', name: 'Hall', description: 'A connected hall with an open path.', referenceIds: [] });
  story.beats[1].locationId = 'hall'; prepareProductionFixtureSource({ ...f, project: { ...f.project, story } });
  const task = directorNarrativeWorldTasks(story).find(t => t.locationId === 'hall'), prior = clone(f.world);
  prior.props.push({ id: task.id + '_prop_001', description: 'One gray folding box.',
    initialState: { exists: true, location: 'Under the room table.', ownerId: '', visibility: 'hidden' } });
  const before = clone({ story, prior }), project = { ...f.project, story };
  const scope = directorNarrativeWorldScope(project, task, { worlds: [prior], contextTokens: 16384 });
  const branches = scope.schema.properties.props.items.oneOf, data = request(scope.messages);
  assert.deepEqual(data.registeredProps, prior.props);
  assert.deepEqual(branches.slice(0, -1).map(branch => branch.properties.id.enum[0]), prior.props.map(prop => prop.id));
  for (const [index, prop] of prior.props.entries()) {
    assert.deepEqual(branches[index].properties.description.enum, [prop.description]);
    for (const [key, value] of Object.entries(prop.initialState))
      assert.deepEqual(branches[index].properties.initialState.properties[key].enum, [value]);
  }
  const allocatedIds = branches.at(-1).properties.id.enum;
  assert.equal(allocatedIds.length, 8); assert.equal(new Set(allocatedIds).size, 8);
  assert.ok(allocatedIds.every(id => !prior.props.some(prop => prop.id === id)));
  const value = clone(f.worldValue); Object.assign(value, worldGeometry(story, task));
  value.initialActors.mara.sourceCueId = sourceCueId(story, story.beats[1].description);
  value.props.push({ id: allocatedIds[0], description: 'One brass key.',
    initialState: { exists: true, location: 'On the hall ledge.', ownerId: '', visibility: 'visible' } });
  const prepared = normalizeDirectorNarrativeWorld(value, story, task, { worlds: [prior] });
  assert.deepEqual(prepared.props, value.props); assert.deepEqual(prepared.props[0], prior.props[0]);
  assert.deepEqual({ story, prior }, before);
  const duplicateIdentity = clone(value); duplicateIdentity.props[1].id = prior.props[0].id;
  assert.throws(() => normalizeDirectorNarrativeWorld(duplicateIdentity, story, task, { worlds: [prior] }), { code: 'invalid-ai-output' });
});

test('registered authored Unicode and full human authority remain exact while inconsistent registry facts reject', () => {
  const f = preparedFixture(), story = clone(f.project.story), prior = clone(f.world);
  story.locations.push({ id: 'hall', name: 'Hall', description: 'A connected hall.', referenceIds: [] });
  story.beats[1].locationId = 'hall'; prepareProductionFixtureSource({ ...f, project: { ...f.project, story } });
  const task = directorNarrativeWorldTasks(story).find(t => t.locationId === 'hall');
  prior.props[0].description = '작은 붉은 표식 Ω'; prior.props[0].initialState.location = '첫 장면의 왼쪽 탁자 Ω';
  story.manualStoryEdit = true; story.continuity.groups[0].props = clone(prior.props);
  const project = { ...f.project, story, idea: '이 표식을 그대로 사용해 Ω', script: '전체 지시문을 정확하게 보존 Ω',
    comments: [{ id: 'human', text: '장면이 바뀌어도 표식의 정체성은 유지해 Ω' }] };
  const before = clone(project), scope = directorNarrativeWorldScope(project, task, { worlds: [prior], contextTokens: 16384 });
  const data = request(scope.messages), value = clone(f.worldValue); value.props = clone(prior.props);
  Object.assign(value, worldGeometry(story, task));
  value.initialActors.mara.sourceCueId = sourceCueId(story, story.beats[1].description);
  assert.deepEqual(data.registeredProps, prior.props);
  assert.deepEqual(data.priorStaging.continuity, story.continuity);
  for (const key of ['idea', 'script', 'comments']) assert.deepEqual(data.authority[key], project[key]);
  assert.deepEqual(normalizeDirectorNarrativeWorld(value, story, task, { worlds: [prior] }).props, prior.props);
  assert.deepEqual(project, before);
  const wrongManual = clone(value); wrongManual.props[0].initialState.ownerId = 'mara';
  assert.throws(() => normalizeDirectorNarrativeWorld(wrongManual, story, task, { worlds: [prior] }), { code: 'invalid-ai-output' });
  const conflictingWorld = clone(prior); conflictingWorld.props[0].initialState.location = 'A different proposed film-start position.';
  assert.throws(() => directorNarrativeWorldSchema(story, task, { worlds: [prior, conflictingWorld] }), /one exact identity and film-start state/);
});

test('a supplied literal screenplay binds static reveal timing while changed source revokes its old initialization', () => {
  const f = fixture();
  const source = ['The camera pans across the ornate room, showing its drapery, carpet and walls.',
    'Mara stands in the center of the room, facing the front wall with both hands in her pockets.',
    'Erik enters the room through the rear doorway and stops beside Mara.',
    'Mara turns toward Erik and looks at him.', 'Erik nods while remaining beside Mara.', 'Mara and Erik remain still as the picture fades to black.'];
  const passages = source.map((text, index) => text + ' The room lighting remains steady during this event ' + (index + 1) + '.'
    + ' '.repeat(200 - text.length));
  f.project.story.script = passages.join('\n\n');
  f.project.script = f.project.story.script;
  f.project.story.characters.push({ id: 'erik', name: 'Erik', appearance: 'A man in a gray coat.', imagePrompt: 'A man in a gray coat.', referenceIds: [] });
  f.storyboard.events = f.allocation.shots.map((slot, index) => ({ id: slot.beatId, title: 'Source event ' + (index + 1), description: passages[index],
    cause: 'The preceding screenplay passage has completed.', result: 'This exact source event is complete.',
    characterIds: index === 0 ? [] : index === 1 ? ['mara'] : ['mara', 'erik'], locationId: 'room', dialogue: [] }));
  f.project.story = normalizeDirectorNarrativeStoryboard(f.storyboard, f.project, f.allocation);
  const [task] = directorNarrativeWorldTasks(f.project.story), ready = { id: 'mara', position: 'At the room center.', facing: 'Toward the front wall.', travel: 'stationary', pose: 'Standing with both hands in pockets.' };
  const value = { ...worldGeometry(f.project.story, task),
    openingStill: 'Steady room light falls on the ornate walls and carpet. Mara is stationary at the center with both hands in her pockets, facing the front wall. The rear doorway is empty.',
    props: [], initialActors: {
    mara: { presence: 'in-scene', ...Object.fromEntries(Object.keys(initialActorCapsForTest).map(key => [key, ready[key]])), sourceCueId: sourceCueId(f.project.story, source[1]) },
    erik: { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '', sourceCueId: sourceCueId(f.project.story, source[2]) },
  } };
  const scope = directorNarrativeWorldScope(f.project, task, { contextTokens: 16384 });
  assert.deepEqual(Object.keys(scope.schema.properties.initialActors.properties), ['mara', 'erik']);
  assert.match(scope.messages[0].content, /A static reveal is not an entrance/);
  assert.match(scope.messages[0].content, /a later cue owns the actual entry\/action/);
  assert.match(scope.messages[0].content, /Position\/facing describe fixed physical set relationships in plain English/);
  assert.match(scope.messages[0].content, /Preserve any source-specified placement or gaze/);
  const world = normalizeDirectorNarrativeWorld(value, f.project.story, task);
  f.project.story = applyDirectorNarrativeWorlds(f.project.story, [world]);
  const ledger = f.project.story.storyboard.initialStaging;
  assert.equal(f.project.story.continuity.groups[0].initialActors, undefined, 'actor initialization never becomes fixed set geometry');
  assert.equal(ledger.version, 2); assert.equal(ledger.sets[0].actors.erik.presence, 'not-yet-entered');
  assert.equal(directorProductionSourceText(f.project.story).slice(ledger.sets[0].actors.mara.source.startOffset, ledger.sets[0].actors.mara.source.endOffset).trim(), source[1]);
  const firstScope = directorNarrativeDirectionScope(f.project, f.allocation, 0, [], { contextTokens: 16384 });
  const current = request(firstScope.messages).CURRENT;
  assert.equal(current.openingStill, undefined, 'the automatic pre-camera proposal is not a current picture instruction');
  assert.deepEqual(ledger.sets[0].openingStill, { version: 1, text: value.openingStill }, 'the complete original world proposal remains saved');
  assert.deepEqual(current.cameraChoicesByWindow.map(window => window.eligibleActorIds), [[], [], [], []]);
  assert.equal(current.sourceAction.includes(source[1]), false, 'the room-only passage does not invent the later actor reveal as an event');
  assert.deepEqual(current.actorIds, ['mara']); assert.deepEqual(current.startingState.actors, [ready]);
  assert.deepEqual(current.initialActorPlacements.mara, { presence: 'in-scene', ...Object.fromEntries(Object.keys(initialActorCapsForTest).map(key => [key, ready[key]])) });
  const first = normalizeDirectorNarrativeDirection(timedRaw(firstScope, { actors: [ready], props: [] }), f.project, f.allocation, 0);
  assert.deepEqual(first.continuity.start.actors, [ready]); assert.deepEqual(first.continuity.end.actors, [ready]);
  assert.ok(first.timeline.segments.every(segment => segment.actors.mara.endState.position === ready.position && segment.actors.mara.endState.facing === ready.facing));
  const secondScope = directorNarrativeDirectionScope(f.project, f.allocation, 1, [first], { contextTokens: 16384 });
  assert.equal(request(secondScope.messages).CURRENT.initialActorPlacements, undefined, 'later static reveal inherits physical END rather than resetting its actor');
  assert.equal(request(secondScope.messages).CURRENT.openingStill, undefined, 'a source-owned first instant never resets a later inherited shot');
  const second = normalizeDirectorNarrativeDirection(timedRaw(secondScope, { actors: [ready], props: [] }), f.project, f.allocation, 1, [first]);
  const entryScope = directorNarrativeDirectionScope(f.project, f.allocation, 2, [first, second], { contextTokens: 16384 });
  assert.deepEqual(request(entryScope.messages).CURRENT.actorIds, ['mara', 'erik']);
  assert.deepEqual(request(entryScope.messages).CURRENT.startingState.actors, [ready]);
  const entered = { id: 'erik', position: 'Beside Mara at the room center.', facing: 'Toward Mara.', travel: 'Stopped.', pose: 'Standing with hands down.' };
  const entry = normalizeDirectorNarrativeDirection(timedRaw(entryScope, { actors: [ready, entered], props: [] }), f.project, f.allocation, 2, [first, second]);
  assert.equal(entry.timeline.opening.actors.erik.presence, 'not-yet-entered');
  const onset = Math.min(...request(entryScope.messages).CURRENT.sourceActorActivation.erik
    .map(cue => request(entryScope.messages).CURRENT.fixedSchedule.windows.find(window => window.sourceCues.some(item => item.index === cue)).index));
  assert.ok(entry.timeline.segments.slice(0, onset).every(segment => segment.actors.erik.endState.presence === 'not-yet-entered'));
  assert.equal(entry.timeline.segments[onset].actors.erik.endState.presence, 'in-scene');
  assert.deepEqual(entry.continuity.start, second.continuity.end);
  const changed = clone(f.project); changed.story.script += '\nA new authored ending.';
  assert.throws(() => directorNarrativeScheduleScope(changed, f.allocation, 0, [], { contextTokens: 16384 }), /expanded production source changed/, 'changed source cannot reuse the old initialization or source receipt');
});

test('source opening still stays exact and source-bound through world storage and the existing physical schedule without new calls or clipped prose', () => {
  const f = preparedFixture(), value = clone(f.worldValue);
  value.openingStill = 'Warm window light falls across the room. Mara stands at the doorway looking toward the right shelf, both hands empty. A red token rests on the left table.';
  prepareProductionFixtureSource(f); const before = clone(f.project), worldScope = directorNarrativeWorldScope(f.project, f.task, { contextTokens: 16384 });
  assert.equal(worldScope.schema.properties.openingStill.maxLength, 900);
  assert.ok(worldScope.schema.required.includes('openingStill'));
  assert.match(worldScope.messages[0].content, /FIRST ready-to-act physical instant/);
  assert.match(worldScope.messages[0].content, /before the first performed gesture, entrance, movement or outcome/);
  assert.ok(worldScope.inputTokens <= worldScope.inputBudget); assert.equal(worldScope.maxTokens, 1800);
  const world = normalizeDirectorNarrativeWorld(value, f.project.story, f.task);
  f.project.story = applyDirectorNarrativeWorlds(f.project.story, [world]);
  const stored = f.project.story.storyboard.initialStaging.sets[0];
  assert.deepEqual(stored.openingStill, { version: 1, text: value.openingStill });
  assert.equal(f.project.story.script, before.story.script); assert.deepEqual(stored.actors, world.initialActors);
  assert.deepEqual(stored.openingSourceRange, before.story.storyboard.sourceRanges[0]);
  const scheduleScope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { contextTokens: 8192 });
  const current = request(scheduleScope.messages).CURRENT;
  assert.equal(current.openingStill, undefined);
  assert.equal(request(scheduleScope.messages).completeContext.preparedOpeningProposal, undefined,
    'stored automatic opening diagnostics are not a second authoritative START in creative translation');
  assert.equal(current.physicalStartAuthority, 'author-from-current-event-and-human-directions');
  assert.equal(current.sourceAction, before.story.beats[0].description);
  assert.ok(scheduleScope.inputTokens <= scheduleScope.inputBudget);
  const schedule = normalizeDirectorNarrativeSchedule(directorTimelineScheduleFixture(scheduleScope), f.project, f.allocation, 0);
  const altered = clone(f.project); altered.story.storyboard.initialStaging.sets[0].openingStill.text += ' Changed light.';
  assert.throws(() => productionDirectionScope(altered, f.allocation, 0, [], { schedule, contextTokens: 8192 }), /complete current source, START and human context/);
  for (const mutate of [project => { project.story.manualStoryEdit = true; }, project => { project.story.beats[0].description += ' A human action.'; },
    project => { project.story.storyboard.initialStaging.sets[0].openingSourceRange.endOffset++; }]) {
    const manual = clone(f.project); mutate(manual);
    assert.equal(request(directorNarrativeScheduleScope(manual, f.allocation, 0, [], { contextTokens: 16384 }).messages).CURRENT.openingStill, undefined);
  }
  const missing = clone(value); delete missing.openingStill;
  assert.throws(() => normalizeDirectorNarrativeWorld(missing, f.project.story, f.task), /openingStill/);
  const oversized = clone(value); oversized.openingStill = 'Source still '.repeat(80);
  assert.throws(() => normalizeDirectorNarrativeWorld(oversized, f.project.story, f.task), /openingStill/);
});

const initialActorCapsForTest = { position: 72, facing: 48, travel: 48, pose: 88 };
test('initial actor preparation requires complete registered rows and app-owned source cue identity', () => {
  const f = preparedFixture(), before = clone(f.project.story);
  assert.deepEqual(Object.fromEntries(Object.entries(directorNarrativeWorldSchema(before, f.task).$defs.initialActor.oneOf[0].properties)
    .filter(([key]) => Object.hasOwn(initialActorCapsForTest, key)).map(([key, value]) => [key, value.maxLength])), initialActorCapsForTest);
  const invented = clone(f.worldValue); invented.initialActors.mara.sourceCueId = 'event_001';
  assert.throws(() => normalizeDirectorNarrativeWorld(invented, before, f.task), { code: 'invalid-ai-output' });
  const missing = clone(f.worldValue); delete missing.initialActors.mara;
  assert.throws(() => normalizeDirectorNarrativeWorld(missing, before, f.task), { code: 'invalid-ai-output' });
  const blank = clone(f.worldValue); blank.initialActors.mara.pose = '';
  assert.throws(() => normalizeDirectorNarrativeWorld(blank, before, f.task), { code: 'invalid-ai-output' });
  const repeated = clone(before); repeated.script += ' ' + actions[0]; prepareProductionFixtureSource({ ...f, project: { ...f.project, story: repeated } });
  const firstProof = normalizeDirectorNarrativeWorld(f.worldValue, repeated, f.task).initialActors.mara.source;
  assert.equal(firstProof.startOffset, 0, 'a repeated future sentence never remaps the selected opening source');
  assert.deepEqual(f.project.story, before);
});

test('world writer supplies one physical interpretation while the server derives its source timing label', () => {
  const f = preparedFixture(), scope = directorNarrativeWorldScope(f.project, f.task, { contextTokens: 16384 });
  assert.equal(scope.schema.properties.initialActors.properties.mara.$ref, '#/$defs/initialActor');
  const actorSchema = scope.schema.$defs.initialActor.oneOf[0];
  assert.equal(actorSchema.properties.presenceTiming, undefined);
  assert.equal(actorSchema.required.includes('presenceTiming'), false);
  assert.match(scope.messages[0].content, /server derives source timing labels/);
  const duplicate = clone(f.worldValue); duplicate.initialActors.mara.presenceTiming = 'opening';
  assert.throws(() => normalizeDirectorNarrativeWorld(duplicate, f.project.story, f.task), { code: 'invalid-ai-output' });
  const original = clone(f.worldValue), before = clone(f.project.story);
  const world = normalizeDirectorNarrativeWorld(original, f.project.story, f.task);
  assert.equal(world.initialActors.mara.presenceTiming, 'opening');
  assert.deepEqual(original, f.worldValue); assert.deepEqual(f.project.story, before);
});

test('source timing derives from exact set and offsets plus the actual opening ledger without interpreting source words', () => {
  const ready = { presence: 'in-scene', position: 'At the shoreline.', facing: 'Toward the lake.', travel: 'stationary', pose: 'Standing with arms down.' };
  const absent = { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' };
  const range = { startOffset: 0, endOffset: 100 };
  const first = { locationId: 'set', startOffset: 0, endOffset: 40, text: 'Exact source words.' };
  const later = { ...first, startOffset: 100, endOffset: 140 };
  assert.equal(directorNarrativeInitialActorTiming(ready, first, range, 'set'), 'opening');
  assert.equal(directorNarrativeInitialActorTiming(ready, later, range, 'set'), 'pre-existing-static');
  assert.equal(directorNarrativeInitialActorTiming(absent, first, range, 'set'), 'later-event', 'An entrance allocated in the first passage still begins from its physically absent opening.');
  assert.equal(directorNarrativeInitialActorTiming(absent, later, range, 'set'), 'later-event');
  const other = { ...later, locationId: 'another-set' };
  assert.equal(directorNarrativeInitialActorTiming(absent, other, range, 'set'), 'other-set');
  assert.throws(() => directorNarrativeInitialActorTiming(ready, other, range, 'set'), /evidence belonging to this prepared set/);
  assert.throws(() => directorNarrativeInitialActorTiming({ ...absent, pose: ready.pose }, later, range, 'set'), /empty physical fields/);
  assert.throws(() => directorNarrativeInitialActorTiming({ ...ready, travel: 'Walking toward the lake.' }, later, range, 'set'), /stationary physical opening/);
  assert.throws(() => directorNarrativeInitialActorTiming(ready, { ...first, endOffset: 110 }, range, 'set'), /exact physical source cue/);
  assert.equal(directorNarrativeInitialActorTiming(ready, { ...later, text: 'The participant enters through the doorway.' }, range, 'set'), 'pre-existing-static',
    'A metadata helper does not certify or reinterpret the writer physical claim; complete-source semantic review owns that actual entrance contradiction.');
});

test('a supplied literal screenplay keeps actor citation timing separate from future identity inventory', () => {
  const f = fixture(), source = [
    'Mara stands beside the table, with both hands empty.',
    'Mara watches the sunlight cross the table.',
    'Jo appears through the doorway carrying a parcel, then stops beside the table.',
    'Mara looks toward Jo and smiles.', 'Jo places the parcel on the table.', 'Mara and Jo remain beside the table.'
  ];
  f.project.story.script = source.map(text => text + ' '.repeat(220 - text.length)).join('\n\n');
  f.project.script = f.project.story.script;
  f.project.story.characters.push({ id: 'jo', name: 'Jo', appearance: 'A person in a blue jacket.', imagePrompt: 'A person in a blue jacket.', referenceIds: [] });
  f.storyboard.events.forEach((event, index) => { event.description = source[index]; event.characterIds = index < 2 ? ['mara'] : ['mara', 'jo']; });
  f.project.story = normalizeDirectorNarrativeStoryboard(f.storyboard, f.project, f.allocation);
  const [task] = directorNarrativeWorldTasks(f.project.story), ready = { presence: 'in-scene', position: 'Beside the table.', facing: 'Toward the doorway.', travel: 'stationary', pose: 'Standing with empty hands.' };
  const value = { ...worldGeometry(f.project.story, task), props: [{ id: 'parcel', description: 'One wrapped parcel.',
    initialState: { exists: true, location: 'In Jo right hand.', ownerId: 'jo', visibility: 'visible' } }], initialActors: {
    mara: { ...ready, sourceCueId: sourceCueId(f.project.story, source[0]) },
    jo: { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '', sourceCueId: sourceCueId(f.project.story, source[2]) }
  } };
  const premature = clone(value); premature.initialActors.jo = { ...ready, travel: 'Approaching the table.', sourceCueId: sourceCueId(f.project.story, source[2]) };
  assert.throws(() => normalizeDirectorNarrativeWorld(premature, f.project.story, task), { code: 'invalid-ai-output' });
  premature.initialActors.jo.presence = 'not-yet-entered';
  assert.throws(() => normalizeDirectorNarrativeWorld(premature, f.project.story, task), { code: 'invalid-ai-output' });
  const world = normalizeDirectorNarrativeWorld(value, f.project.story, task);
  const originalScript = f.project.story.script; f.project.story = applyDirectorNarrativeWorlds(f.project.story, [world]);
  const firstScope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { contextTokens: 16384 });
  const firstData = request(firstScope.messages);
  assert.deepEqual(firstData.CURRENT.actorIds, ['mara']); assert.deepEqual(firstData.completeContext.characters.map(actor => actor.id), ['mara']);
  assert.ok(f.project.story.characters.some(actor => actor.id === 'jo')); assert.equal(f.project.story.script, originalScript);
  assert.equal(firstData.CURRENT.initialActorPlacements.jo, undefined);
  assert.equal(firstData.CURRENT.sourceOwnedPropPresence, true);
  assert.equal(firstData.CURRENT.startingState.props[0].visibility, 'offscreen');
  assert.equal(f.project.story.continuity.groups[0].props[0].initialState.visibility, 'visible', 'the film-start registry stays exact; source-owned scene START is derived');
  for (const edit of [project => { project.story.manualStoryEdit = true; },
    project => { project.story.beats[0].result = 'Exact authored source result and visibility.'; },
    project => { project.comments = [{ id: 'authored', shotId: f.allocation.shots[0].id, status: 'pending', text: 'Keep my complete authored opening state.' }]; }]) {
    const manual = clone(f.project); edit(manual); const beforeManual = clone(manual);
    const current = request(directorNarrativeScheduleScope(manual, f.allocation, 0, [], { contextTokens: 16384 }).messages).CURRENT;
    assert.equal(current.sourceOwnedPropPresence, undefined); assert.equal(current.startingState.props[0].visibility, 'visible');
    assert.deepEqual(manual, beforeManual, 'manual story/event/comment state is never rewritten by the automatic relation projection');
  }
  const first = normalizeDirectorNarrativeDirection(timedRaw(directorNarrativeDirectionScope(f.project, f.allocation, 0, [], { contextTokens: 16384 }),
    { actors: [{ id: 'mara', ...Object.fromEntries(Object.entries(ready).filter(([key]) => key !== 'presence')) }], props: [] }), f.project, f.allocation, 0);
  assert.equal(first.continuity.start.props[0].visibility, 'offscreen', 'final coarse START must not restore a future holder from the global film registry');
  assert.deepEqual(first.continuity.start.props, first.timeline.opening.props, 'materials and native timed source use the same accepted START');
  assert.equal(f.project.story.continuity.groups[0].props[0].initialState.visibility, 'visible', 'compiling a scene START never edits the global object registry');
  const second = normalizeDirectorNarrativeDirection(timedRaw(directorNarrativeDirectionScope(f.project, f.allocation, 1, [first], { contextTokens: 16384 }), first.continuity.end), f.project, f.allocation, 1, [first]);
  const third = request(directorNarrativeScheduleScope(f.project, f.allocation, 2, [first, second], { contextTokens: 16384 }).messages).CURRENT;
  assert.deepEqual(third.actorIds, ['mara', 'jo']); assert.ok(third.sourceActorActivation.jo.length > 0);
  assert.deepEqual(third.startingState, second.continuity.end);
  assert.deepEqual(third.openingActorStates.jo, { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' },
    'a source-owned entrant has its exact literal absent START even though only present people belong in previous END');
  const thirdLiteral = JSON.parse(directorNarrativeScheduleScope(f.project, f.allocation, 2, [first, second], { contextTokens: 16384 }).messages[2].content).CURRENT;
  assert.deepEqual(thirdLiteral.openingActorStates.jo, third.openingActorStates.jo);
  assert.ok(third.sourceActorActivation.jo.every(index => third.sourceCues[index].text.includes('Jo appears')));
});

test('world geometry reads typed location description and literal opening while preserving complete authored material directions separately', () => {
  const f = preparedFixture(); f.project.story.locations[0].imagePrompt = 'Mara walks beside Jo in a two-panel character montage.';
  const scope = directorNarrativeWorldScope(f.project, f.task, { contextTokens: 16384 });
  const data = request(scope.messages);
  assert.deepEqual(data.physicalSet, { id: 'room', name: 'Room', description: f.project.story.locations[0].description });
  assert.equal(data.confirmedNarrative.locations[0].imagePrompt, undefined);
  const literal = JSON.parse(scope.messages[1].content).openingSource;
  assert.equal(literal.range.sourceText, f.project.story.storyboard.sourceRanges[0].sourceText);
  assert.equal(literal.range.factRef, undefined);
  f.project.story.manualStoryEdit = true;
  const manual = request(directorNarrativeWorldScope(f.project, f.task, { contextTokens: 16384 }).messages);
  assert.equal(manual.authoredMaterialDirections.locations[0].imagePrompt, f.project.story.locations[0].imagePrompt);
  const preserved = applyDirectorNarrativeWorlds(f.project.story, [f.world]);
  assert.equal(preserved.locations[0].imagePrompt, f.project.story.locations[0].imagePrompt);
});

test('the same participant in another set remains available to its current event and a checkpoint can repair the new-set START', () => {
  for (const place of [{ id: 'platform', name: 'Platform', description: 'An open railway platform with a path toward a signal.' },
    { id: 'courtyard', name: 'Courtyard', description: 'A stone courtyard with an open path toward an archway.' }]) {
    const f = fixture(), source = [...actions.slice(0, 3),
      'Mara follows the open path in the new place while carrying the red token.',
      'Mara stops at the far end of the new path.', 'Mara looks back along that path with the token still in her right hand.'];
    f.project.story.script = source.map(text => text.padEnd(180, ' ')).join('\n\n');
    f.project.story.locations.push({ ...place, imagePrompt: place.description, referenceIds: [] });
    f.storyboard.events.forEach((event, index) => { event.description = source[index]; if (index >= 3) event.locationId = place.id; });
    f.project.story = normalizeDirectorNarrativeStoryboard(f.storyboard, f.project, f.allocation);
    const tasks = directorNarrativeWorldTasks(f.project.story), ready = { presence: 'in-scene', ...states()[0].actors[0] };
    delete ready.id;
    const worlds = [];
    for (const [index, task] of tasks.entries()) {
      const value = { ...worldGeometry(f.project.story, task), props: [{ id: 'token', description: 'One small red token.', initialState: clone(token) }],
        initialActors: { mara: index ? { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '', sourceCueId: sourceCueId(f.project.story, source[0]) }
          : { ...ready, sourceCueId: sourceCueId(f.project.story, source[0]) } } };
      worlds.push(normalizeDirectorNarrativeWorld(value, f.project.story, task, { worlds }));
    }
    const draft = worlds[1];
    assert.equal(draft.initialActors.mara.presenceTiming, 'other-set', 'This metadata diagnoses the selected source location, not current absence.');
    f.project.story = applyDirectorNarrativeWorlds(f.project.story, worlds);
    f.world = worlds[0];
    const preceding = [];
    for (let index = 0; index < 3; index++) preceding.push(normalizeDirectorNarrativeShot(rawShot(f, index), f.project, f.allocation, index, preceding));
    prepareProductionFixtureSource(f); const before = clone(f.project), scope = directorNarrativeScheduleScope(f.project, f.allocation, 3, preceding, { contextTokens: 16384 });
    const data = request(scope.messages);
    assert.deepEqual(data.CURRENT.actorIds, ['mara'], 'An earlier appearance in another place cannot remove the participant named by this current event.');
    assert.equal(data.CURRENT.sourcePassage, f.project.story.storyboard.sourceRanges[3].sourceText);
    assert.equal(data.CURRENT.initialActorPlacements, undefined, 'A fallible new-set draft never freezes the expanded timed Plan opening.');
    assert.equal(data.completeContext.preparedOpeningProposal, undefined);
    assert.equal(data.CURRENT.startingState, undefined, 'A previous set contributes its prop END, not a competing actor START for this different place.');
    assert.deepEqual(data.completeContext.preparedPropStateProposals, { scope: 'automatic-world-film-start-proposals',
      semanticApproval: false, pixelApproval: false, props: [{ id: 'token', initialState: token }] });
    const previousPropEndContract = { scope: 'recorded-previous-shot-END', shotId: preceding.at(-1).id,
      groupId: preceding.at(-1).continuity.groupId, pixelObservation: false, props: preceding.at(-1).continuity.end.props };
    assert.deepEqual(data.completeContext.previousPropEndContract, previousPropEndContract,
      'The actual earlier carried prop END remains exact and separate from the old film-start registry proposal.');
    assert.equal(data.completeContext.previousPropEndContract.props[0].ownerId, 'mara');
    assert.equal(data.completeContext.preparedPropStateProposals.props[0].initialState.ownerId, '');
    assert.equal(data.completeContext.previousPropEndContract.actors, undefined);
    assert.equal(f.project.story.storyboard.initialStaging.sets[1].actors.mara.presence, 'not-yet-entered',
      'the rejected preparation stays inspectable in stored diagnostics, not repeated in the next writer packet');
    const repaired = request(directorNarrativeScheduleScope(f.project, f.allocation, 3, preceding, { contextTokens: 16384,
      automaticRepair: { source: 'shot-checkpoint-semantic-review', findings: [{ origin: 'shot_plan', reason: 'The current actor START does not match the current source event.' }] } }).messages);
    assert.deepEqual(repaired.CURRENT.actorIds, ['mara']);
    assert.equal(repaired.CURRENT.initialActorPlacements, undefined, 'Rejected new-set placement is not frozen into the replacement schema.');
    assert.equal(repaired.CURRENT.inheritedStart, false, 'A new-set draft START can be corrected; the preceding set is not inherited.');
    assert.equal(repaired.CURRENT.sourcePassage, data.CURRENT.sourcePassage);
    assert.deepEqual(repaired.completeContext.authority, data.completeContext.authority);
    assert.deepEqual(repaired.completeContext.preparedPropStateProposals, data.completeContext.preparedPropStateProposals);
    assert.deepEqual(repaired.completeContext.previousPropEndContract, previousPropEndContract);
    // Registry reuse fixes immutable film-start identity only. The new shot
    // still authors the object's actual carried state in this different set.
    const carried = { id: 'token', ...clone(token), location: 'In Mara right hand on the new path.', ownerId: 'mara' };
    const actor = { id: 'mara', position: 'At the near end of the new path.', facing: 'Toward its far end.',
      travel: 'Moving along the path.', pose: 'Walking with the token in her right hand.' };
    const schedule = normalizeDirectorNarrativeSchedule(directorTimelineScheduleFixture(scope, {
      openingActors: [actor], openingProps: [carried], endActors: [actor], endProps: [carried] }),
    f.project, f.allocation, 3, preceding);
    const pictureScope = productionDirectionScope(f.project, f.allocation, 3, preceding, { schedule, contextTokens: 16384 });
    const directed = productionNormalizeDirection(directorTimelineFixture(pictureScope), f.project, f.allocation, 3, preceding, { schedule });
    assert.deepEqual(directed.timeline.opening.props, [carried]);
    assert.deepEqual(directed.continuity.start.props, [carried]);
    assert.deepEqual(directed.continuity.end.props, [carried]);
    const direction = request(pictureScope.messages);
    assert.deepEqual(direction.completeContext.previousPropEndContract, previousPropEndContract);
    assert.deepEqual(direction.CURRENT.fixedSchedule.opening.props, [carried], 'The realized current START stays authoritative over a separate prepared-state proposal.');
    assert.deepEqual(f.project.story.continuity.groups[1].props[0].initialState, token);
    assert.equal(directed.timeline.semanticApproval, undefined);
    const worldInput = request(directorNarrativeWorldScope(f.project, tasks[1], { contextTokens: 16384 }).messages);
    assert.deepEqual(worldInput.currentSetEvents.map(event => event.id), f.project.story.beats.slice(3).map(event => event.id));
    assert.equal(worldInput.initialCastInterpretation, undefined);
    assert.deepEqual(f.project, before, 'Recovering staging never edits the story, actor identity, exact source or rejected world evidence.');
  }
});

test('world source cue IDs preserve repeated exact wording and reject shot/event IDs without demanding copied excerpts', () => {
  const f = fixture(); f.project.story.script = Array(6).fill(actions[0]).join('\n\n');
  f.project.story = normalizeDirectorNarrativeStoryboard(f.storyboard, f.project, f.allocation);
  const [task] = directorNarrativeWorldTasks(f.project.story), cues = directorNarrativeWorldSourceCues(f.project.story);
  assert.equal(cues.length, 6); assert.equal(new Set(cues.map(cue => cue.id)).size, 6);
  for (const cue of cues) assert.equal(directorProductionSourceText(f.project.story).slice(cue.startOffset, cue.endOffset), cue.text);
  const scope = directorNarrativeWorldScope(f.project, task, { contextTokens: 16384 });
  const literal = JSON.parse(scope.messages[1].content);
  assert.deepEqual(literal.sourceCues.map(cue => { const group = literal.sourceCueGroups[cue.group]; return { id: cue.id, shotId: group.shotId, eventId: group.eventId, locationId: group.locationId, startOffset: cue.span[0], endOffset: cue.span[1], text: cue.text }; }), cues); assert.ok(cues.every(cue => !Object.hasOwn(cue, 'factRef')));
  assert.deepEqual(literal.openingSource.openingCueIds, [cues[0].id],
    'identical later text is still identified as a later passage, rather than an opening cue');
  const branches = scope.schema.$defs.initialActor.oneOf;
  const schema = branches[0].properties;
  assert.deepEqual([...new Set(branches.flatMap(branch => branch.properties.sourceCueId.enum))], cues.map(cue => cue.id));
  assert.equal(schema.sourceEvidence, undefined);
  const value = { ...worldGeometry(f.project.story, task), initialActors: { mara: { presence: 'in-scene',
    position: 'At the doorway.', facing: 'Toward the table.', travel: 'stationary', pose: 'Standing with empty hands.', sourceCueId: cues[0].id } }, props: [] };
  const normalized = normalizeDirectorNarrativeWorld(value, f.project.story, task);
  assert.deepEqual(normalized.initialActors.mara.source, { cueId: cues[0].id, startOffset: cues[0].startOffset, endOffset: cues[0].endOffset, text: cues[0].text });
  const later = clone(value); later.initialActors.mara.sourceCueId = cues[2].id;
  const revealed = normalizeDirectorNarrativeWorld(later, f.project.story, task).initialActors.mara;
  assert.equal(revealed.presenceTiming, 'pre-existing-static', 'the server derives later source timing from the selected exact offset and actual stationary physical START');
  assert.deepEqual(revealed.source,
    { cueId: cues[2].id, startOffset: cues[2].startOffset, endOffset: cues[2].endOffset, text: cues[2].text });
  for (const foreign of [f.allocation.shots[0].id, f.allocation.shots[0].beatId, 'a copied source sentence']) {
    const invented = clone(value); invented.initialActors.mara.sourceCueId = foreign;
    assert.throws(() => normalizeDirectorNarrativeWorld(invented, f.project.story, task), { code: 'invalid-ai-output' });
  }
});

test('world fixed geometry copies complete typed Unicode description and uses only registered physical axis endpoints', () => {
  const f = preparedFixture(), source = '긴 복도와 문, 탁자가 있는 고요한 공간. '.repeat(28).trim();
  f.project.story.locations[0].description = source;
  f.project.story.locations[0].imagePrompt = 'Mara stands at the door while Jo walks toward her.';
  prepareProductionFixtureSource(f); const world = normalizeDirectorNarrativeWorld(f.worldValue, f.project.story, f.task);
  assert.equal(world.layout, source); assert.ok(world.layout.length > 360);
  assert.equal(world.axis, 'left side of the set to right side of the set');
  assert.equal(world.cameraSide, 'near side of the fixed set axis');
  const applied = applyDirectorNarrativeWorlds(f.project.story, [world]);
  assert.equal(applied.continuity.groups[0].layout, source); assert.equal(applied.locations[0].imagePrompt, source);
  const landmarks = directorNarrativeWorldLandmarks(f.project.story, f.task);
  for (const landmark of landmarks.filter(landmark => landmark.source === 'location-description'))
    assert.equal(source.slice(landmark.startOffset, landmark.endOffset), landmark.text);
  const actorLeak = clone(f.worldValue); actorLeak.axis.fromLandmarkId = 'Mara at dock, Jo approaching';
  assert.throws(() => normalizeDirectorNarrativeWorld(actorLeak, f.project.story, f.task), { code: 'invalid-ai-output' });
  const rawLeak = clone(f.worldValue); rawLeak.layout = f.project.story.locations[0].imagePrompt;
  assert.throws(() => normalizeDirectorNarrativeWorld(rawLeak, f.project.story, f.task), { code: 'invalid-ai-output' });
  assert.equal(f.project.story.locations[0].imagePrompt, 'Mara stands at the door while Jo walks toward her.', 'the source record is never rewritten by normalization');
});

test('timed performers receive complete current source and physical setup without the automatic future plot', () => {
  const f = preparedFixture(), before = clone(f.project), scope = directorNarrativeDirectionScope(f.project, f.allocation, 0);
  const payload = request(scope.messages), context = payload.completeContext;
  assert.equal(context.confirmedNarrative, undefined); assert.equal(context.allocation, undefined);
  assert.equal(context.previousPlannedShots, undefined); assert.equal(context.currentEventPlanningNotes, undefined);
  assert.equal(context.sourceInitialStaging, undefined, 'future source evidence stays in the saved app receipt rather than becoming an event to perform');
  assert.equal(context.currentEvent.cause, f.project.story.beats[0].cause);
  assert.equal(context.currentEvent.result, f.project.story.beats[0].result);
  assert.deepEqual(context.characters, f.project.story.characters.map(({ imagePrompt, ...identity }) => identity));
  assert.deepEqual(context.preparedSet, { ...f.project.story.continuity.groups[0],
    props: f.project.story.continuity.groups[0].props.map(({ initialState, ...definition }) => definition) });
  assert.equal(payload.CURRENT.sourceAction, f.project.story.beats[0].description);
  assert.equal(payload.CURRENT.sourcePassage, f.project.story.storyboard.sourceRanges[0].sourceText);
  assert.ok(!JSON.stringify(scope.messages).includes(actions[4]), 'a future placement event cannot leak into a cue-free current window');
  assert.deepEqual(f.project, before, 'routing changes no saved human/story/ledger authority');
  const human = clone(f.project); human.idea = 'Keep my exact complete authored idea, including the final delivery.';
  human.script = 'My exact full human screenplay and camera instruction.\nDo not shorten this later ending.';
  human.style = 'Keep my exact style and camera treatment.';
  human.comments = [{ id: 'global', text: 'Keep my full global direction.' }, { id: 'current', shotId: f.allocation.shots[0].id, text: 'Keep this complete shot direction.' },
    { id: 'later', shotId: f.allocation.shots[5].id, text: 'This explicit comment belongs only to the later shot.' }];
  const humanContext = request(directorNarrativeDirectionScope(human, f.allocation, 0, [], { contextTokens: 16384 }).messages).completeContext;
  for (const key of ['idea', 'script', 'style']) assert.equal(humanContext.authority[key], human[key]);
  assert.deepEqual(humanContext.authority.comments, human.comments.slice(0, 2));
  const initialAuthority = directorTimelineAuthorityDigest(f.project, { beatId: f.project.story.beats[0].id });
  const futureEdited = clone(f.project); futureEdited.story.script += '\nThe full authored later ending changes.';
  assert.notEqual(directorTimelineAuthorityDigest(futureEdited, { beatId: f.project.story.beats[0].id }), initialAuthority,
    'complete screenplay authority still invalidates the receipt even though the performer sees only current source');
});

test('creative new-set translation authors physical START from complete source while keeping the failed realization explicitly unapproved for comparison', () => {
  const f = preparedFixture(); prepareProductionFixtureSource(f);
  const group = f.project.story.continuity.groups[0], prepared = f.project.story.storyboard.initialStaging.sets[0];
  prepared.actors.mara = { ...prepared.actors.mara, presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' };
  prepared.openingStill.text = 'REJECTED FUTURE PICTURE: the token is already on the right shelf.';
  group.props[0].initialState = { exists: true, ownerId: 'mara', location: 'REJECTED WORLD HOLDER: already in her hand.', visibility: 'visible' };
  group.props[0].notes = 'Exact human object annotation Ω, including its original shape.';
  group.props[0].humanDirections = 'Keep this precise support and material instruction.';
  f.project.idea = 'Keep this exact human premise Ω.';
  f.project.comments = [{ id: 'global-note', text: 'Full global human direction Ω.' },
    { id: 'shot-note', shotId: f.allocation.shots[0].id, text: 'Full current shot instruction Ω.' }];
  const automaticRepair = { source: 'shot-checkpoint-semantic-review', attempt: 1,
    findings: [{ origin: 'shot_plan', reason: 'The performed source action is missing.', correction: 'Stage the complete allocated action from its ready-to-act instant.' }],
    failedContract: { id: f.allocation.shots[0].id, prompt: 'REJECTED OLD PROMPT',
      continuity: { start: clone({ actors: [prepared.actors.mara], props: [group.props[0].initialState] }) },
      timeline: { windows: ['REJECTED REPEATED ABSENCE'] } } };
  const before = clone({ project: f.project, automaticRepair });
  const scope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { automaticRepair, contextTokens: 16384 });
  const data = request(scope.messages);
  assert.equal(data.CURRENT.creativeSourceTiming, true);
  assert.equal(data.CURRENT.startingState, undefined);
  assert.equal(data.CURRENT.initialActorPlacements, undefined);
  assert.equal(data.CURRENT.physicalStartAuthority, 'author-from-current-event-and-human-directions');
  assert.equal(data.completeContext.preparedOpeningProposal, undefined);
  assert.deepEqual(data.completeContext.preparedPropStateProposals, { scope: 'automatic-world-film-start-proposals',
    semanticApproval: false, pixelApproval: false, props: [{ id: group.props[0].id, initialState: group.props[0].initialState }] });
  assert.equal(data.completeContext.previousPropEndContract, undefined);
  assert.deepEqual(data.completeContext.automaticRepair.findings, automaticRepair.findings);
  assert.equal(data.completeContext.automaticRepair.failedContract, undefined);
  assert.deepEqual(data.completeContext.automaticRepair.rejectedCandidate, { id: automaticRepair.failedContract.id,
    scope: 'previous-rejected-current-shot-realization', semanticApproval: false, pixelApproval: false, contract: automaticRepair.failedContract });
  for (const definition of [data.CURRENT.propDefinitions[0], data.completeContext.preparedSet.props[0]]) {
    assert.equal(definition.initialState, undefined);
    assert.equal(definition.description, group.props[0].description);
    assert.equal(definition.notes, group.props[0].notes);
    assert.equal(definition.humanDirections, group.props[0].humanDirections);
  }
  assert.equal(data.completeContext.preparedSet.layout, group.layout);
  assert.deepEqual(data.completeContext.characters, f.project.story.characters.map(({ imagePrompt, ...identity }) => identity));
  assert.equal(data.CURRENT.sourcePassage, f.project.story.storyboard.sourceRanges[0].sourceText);
  assert.equal(data.CURRENT.sourceAction, f.project.story.beats[0].description);
  assert.equal(data.completeContext.authority.idea, f.project.idea);
  assert.deepEqual(data.completeContext.authority.comments, f.project.comments);
  assert.deepEqual(data.completeContext.authority.references, f.project.references);
  assert.match(JSON.stringify(data.completeContext.preparedPropStateProposals), /REJECTED WORLD HOLDER/,
    'Even a mistaken object state remains exact inspectable source data under explicit fallible proposal flags.');
  const { preparedPropStateProposals, automaticRepair: repairHistory, ...withoutPropProposal } = data.completeContext;
  assert.ok(!JSON.stringify({ ...data, completeContext: withoutPropProposal }).includes('REJECTED WORLD HOLDER'),
    'The object state is supplied only once as a proposal, without a second hidden physical authority.');
  assert.ok(!JSON.stringify(data).includes('REJECTED FUTURE PICTURE'), 'unrelated future picture is not part of the current repair candidate');
  for (const rejected of ['REJECTED OLD PROMPT', 'REJECTED REPEATED ABSENCE']) {
    assert.ok(JSON.stringify(repairHistory.rejectedCandidate.contract).includes(rejected), 'failed candidate remains exact for self-comparison');
    assert.ok(!JSON.stringify({ ...data, completeContext: withoutPropProposal }).includes(rejected), 'failed facts never become current source or starting-state authority');
  }
  assert.deepEqual({ project: f.project, automaticRepair }, before, 'projection does not edit stored proposals, source or rejection evidence');
});

test('creative timing retains distinct complete current event outcomes without leaking automatic future events', () => {
  for (const outcome of ['Mara lowers her shoulders and gives a small smile.', 'Mara raises her eyebrows and tightens both hands into fists.']) {
    const f = preparedFixture();
    const event = f.project.story.beats[0];
    event.cause = 'Mara has paused after hearing an unexpected sound.';
    event.result = outcome;
    f.project.story.storyboard.generatedEvents[0] = clone(event);
    prepareProductionFixtureSource(f);
    const before = clone(f.project), scope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { contextTokens: 16384 });
    const data = request(scope.messages);
    assert.deepEqual(data.completeContext.currentEvent, event);
    assert.equal(data.completeContext.currentEvent.cause, event.cause);
    assert.equal(data.completeContext.currentEvent.result, outcome);
    assert.equal(data.CURRENT.sourceAction, event.description);
    assert.equal(data.CURRENT.sourcePassage, f.project.story.storyboard.sourceRanges[0].sourceText);
    assert.deepEqual(data.completeContext.authority.references, f.project.references);
    assert.ok(!JSON.stringify(data).includes(actions[4]), 'complete current context does not expose the automatic later plot');
    assert.ok(scope.inputTokens <= scope.inputBudget);
    assert.deepEqual(f.project, before);
  }
});

test('creative continuation preserves exact time-zero state and identity captions while independently authored subsequent reactions survive compilation', () => {
  const reactions = [
    { action: 'Mara hears a sudden crash, raises her eyebrows and grips the token.',
      result: 'Mara holds the token with widened eyes and raised eyebrows.',
      performance: 'Raises both eyebrows at the crash and grips the token in her right hand.',
      pose: 'Standing with raised eyebrows and the token gripped in her right hand.' },
    { action: 'Mara receives reassuring news, lowers her shoulders and smiles as she lifts the token.',
      result: 'Mara holds the token with lowered shoulders and a broad smile.',
      performance: 'Lowers her shoulders, lifts the token in her right hand and gives a broad smile.',
      pose: 'Standing with relaxed shoulders, a broad smile and the token in her right hand.' },
  ];
  for (const reaction of reactions) {
    const f = preparedFixture(), event = f.project.story.beats[1];
    f.project.story.characters[0].appearance = 'One woman in a red coat with an initially neutral expression.';
    f.project.story.characters[0].imagePrompt = f.project.story.characters[0].appearance;
    f.project.references[0].description = 'A portrait of Mara with a neutral expression and a red coat.';
    f.project.comments = [{ id: 'human-persistence', text: 'Keep the same red coat and both feet on the ground throughout this shot.', shotId: f.allocation.shots[1].id }];
    Object.assign(event, { description: reaction.action, cause: 'Mara has arrived at the table before the new stimulus.', result: reaction.result });
    f.project.story.storyboard.generatedEvents[1] = clone(event);
    prepareProductionFixtureSource(f);
    const previous = normalizeDirectorNarrativeShot(rawShot(f, 0), f.project, f.allocation, 0);
    const before = clone({ project: f.project, previous });
    const scope = directorNarrativeScheduleScope(f.project, f.allocation, 1, [previous], { contextTokens: 16384 });
    const data = request(scope.messages), final = states()[2];
    final.actors[0].pose = reaction.pose;
    assert.deepEqual(data.CURRENT.startingState, previous.continuity.end);
    assert.equal(data.CURRENT.physicalStartAuthority, 'accepted-previous-END');
    assert.equal(data.completeContext.characters[0].appearance, f.project.story.characters[0].appearance);
    assert.deepEqual(data.completeContext.authority.references, f.project.references);
    assert.deepEqual(data.completeContext.authority.comments, f.project.comments);
    assert.deepEqual(data.completeContext.currentEvent, event);
    const performances = data.CURRENT.ranges.map(() => ({ mara: reaction.performance }));
    const raw = directorTimelineScheduleFixture(scope, { openingActors: previous.continuity.end.actors,
      endActors: final.actors, openingProps: previous.continuity.end.props, endProps: final.props, windowPerformances: performances });
    const schedule = normalizeDirectorNarrativeSchedule(raw, f.project, f.allocation, 1, [previous]);
    const directionScope = productionDirectionScope(f.project, f.allocation, 1, [previous], { schedule, contextTokens: 16384 });
    const shot = productionNormalizeDirection(directorTimelineFixture(directionScope), f.project, f.allocation, 1, [previous], { schedule });
    assert.deepEqual(shot.continuity.start, previous.continuity.end);
    assert.equal(shot.continuity.end.actors[0].pose, reaction.pose);
    assert.equal(shot.timeline.segments.at(-1).actors.mara.action, reaction.performance);
    assert.equal(shot.timeline.segments.at(-1).actors.mara.endState.pose, reaction.pose);
    assert.equal(shot.action, reaction.action);
    assert.equal(shot.semanticReview, undefined); assert.equal(shot.review, undefined);
    assert.ok(scope.inputTokens <= scope.inputBudget); assert.ok(directionScope.inputTokens <= directionScope.inputBudget);
    assert.deepEqual({ project: f.project, previous }, before);
  }
});

test('creative repair carries the exact rejected timed candidate without replacing its inherited START or authored schedule', () => {
  const f = preparedFixture(); prepareProductionFixtureSource(f);
  const previous = normalizeDirectorNarrativeShot(rawShot(f, 0), f.project, f.allocation, 0);
  const failed = { id: f.allocation.shots[1].id, prompt: 'A rejected stationary hold despite the current pickup.',
    action: f.project.story.beats[1].description, camera: { movement: 'static' },
    continuity: { start: { actors: [{ id: 'mara', position: 'REJECTED different place' }], props: [] }, end: clone(previous.continuity.end) },
    timeline: { opening: { actors: { mara: { presence: 'not-yet-entered' } } },
      segments: [{ startSeconds: 0, endSeconds: 10, actors: { mara: { performed: 'Waits without lifting the token.' } } }] },
    priorRejection: 'Original rejected explanation Ω', review: { status: 'passed', semanticApproval: true } };
  const automaticRepair = { source: 'shot-checkpoint-semantic-review', failedContract: failed,
    findings: [{ origin: 'shot_plan', reason: 'Independent source interpretation.', correction: 'Realize the current pickup and its reached result.' }] };
  const before = clone({ project: f.project, previous, automaticRepair });
  const scope = directorNarrativeScheduleScope(f.project, f.allocation, 1, [previous], { automaticRepair, contextTokens: 16384 });
  const data = request(scope.messages), rejected = data.completeContext.automaticRepair.rejectedCandidate;
  assert.deepEqual(rejected.contract, failed);
  assert.equal(rejected.semanticApproval, false); assert.equal(rejected.pixelApproval, false);
  assert.deepEqual(data.CURRENT.startingState, previous.continuity.end);
  assert.equal(data.CURRENT.physicalStartAuthority, 'accepted-previous-END');
  assert.equal(data.completeContext.currentEvent.result, f.project.story.beats[1].result);
  const schedule = acceptedSchedule(f.project, f.allocation, 1, [previous], { automaticRepair, contextTokens: 16384 });
  const directionScope = productionDirectionScope(f.project, f.allocation, 1, [previous], { schedule, automaticRepair, contextTokens: 16384 });
  const direction = request(directionScope.messages);
  assert.deepEqual(direction.completeContext.automaticRepair.rejectedCandidate.contract, failed);
  assert.deepEqual(direction.CURRENT.fixedSchedule.opening, schedule.opening);
  assert.deepEqual(direction.CURRENT.fixedSchedule.windows, schedule.windows);
  assert.deepEqual(direction.CURRENT.startingState, previous.continuity.end);
  assert.deepEqual({ project: f.project, previous, automaticRepair }, before);
});

test('creative repair transmits native rejected findings and independent source advice as distinct fallible evidence within 16K', () => {
  const f = preparedFixture(); prepareProductionFixtureSource(f);
  const previous = normalizeDirectorNarrativeShot(rawShot(f, 0), f.project, f.allocation, 0);
  const failed = { id: f.allocation.shots[1].id,
    action: f.project.story.beats[1].description,
    continuity: { start: clone(previous.continuity.end), end: clone(previous.continuity.end) },
    timeline: { segments: [{ startSeconds: 0, endSeconds: 10, actors: { mara: { action: 'Keeps both hands empty.' } } }] } };
  const rejectedFindings = [{ shotIds: [failed.id], origin: 'shot_plan', objectEvidence: [],
    diagnosis: { authority: 'fallible-model-proposal', reason: 'The failed timed realization never reaches the allocated pickup result. Native witness Ω.',
      proposedRepairDirection: 'Turn the token into a different object.' }, semanticApproval: false, pixelApproval: false }];
  const advice = { source: 'independent-source-confirmation', sourceConfirmationId: 'source-check', origin: 'shot_plan',
    diagnosis: { authority: 'fallible-model-proposal', reason: 'The complete current event remains feasible.',
      proposedRepairDirection: 'Stage its actual pickup while preserving the original token identity.' },
    semanticApproval: false, pixelApproval: false };
  const automaticRepair = { source: 'shot-checkpoint-semantic-review', failedContract: failed,
    rejectedFindings, findings: [advice] };
  const before = clone({ project: f.project, previous, automaticRepair });
  const scope = directorNarrativeScheduleScope(f.project, f.allocation, 1, [previous], { automaticRepair, contextTokens: 16384 });
  const payload = request(scope.messages), repair = payload.completeContext.automaticRepair;
  assert.deepEqual(repair.rejectedFindings, rejectedFindings);
  assert.deepEqual(repair.findings, [advice]);
  assert.deepEqual(repair.rejectedCandidate.contract, failed);
  assert.deepEqual(payload.CURRENT.startingState, previous.continuity.end);
  assert.deepEqual(payload.completeContext.currentEvent, f.project.story.beats[1]);
  assert.equal(payload.CURRENT.sourceAction, f.project.story.beats[1].description);
  assert.match(scope.messages[0].content, /rejectedFindings retains the native critic's actual failure diagnosis/);
  assert.match(scope.messages[0].content, /Neither critic prescriptions nor feasibility advice changes human\/source authority/);
  assert.match(scope.messages[0].content, /rejected window START\/performed\/dialogue\/camera\/END/);
  assert.match(scope.messages[0].content, /schedule owns speech timing\/action\/result\/physical custody/);
  assert.match(scope.messages[0].content, /picture\/sound depicts illumination\/framing from fixedSchedule/);
  assert.match(scope.messages[0].content, /A feasible source does not approve a failed realization/);
  const schedule = acceptedSchedule(f.project, f.allocation, 1, [previous], { automaticRepair, contextTokens: 16384 });
  const directionScope = productionDirectionScope(f.project, f.allocation, 1, [previous], { schedule, automaticRepair, contextTokens: 16384 });
  const direction = request(directionScope.messages);
  assert.deepEqual(direction.completeContext.automaticRepair.rejectedFindings, rejectedFindings);
  assert.deepEqual(direction.completeContext.automaticRepair.findings, [advice]);
  assert.deepEqual(direction.CURRENT.fixedSchedule.windows, schedule.windows);
  for (const current of [scope, directionScope]) {
    assert.equal(current.contextTokens, 16384); assert.ok(current.inputTokens <= current.inputBudget);
  }
  const oversized = clone(automaticRepair); oversized.rejectedFindings[0].literalWitness = 'Ω'.repeat(10000);
  assert.throws(() => directorNarrativeScheduleScope(f.project, f.allocation, 1, [previous], { automaticRepair: oversized, contextTokens: 16384 }),
    error => error.code === 'director_narrative_plan_context_too_large' && /Nothing was truncated/.test(error.message));
  assert.deepEqual({ project: f.project, previous, automaticRepair }, before);
});

test('native 16K repair packing preserves the full rejected candidate and source while an irreducible witness still overflows honestly', () => {
  const f = preparedFixture(); prepareProductionFixtureSource(f);
  const line = 'The rejected realization kept the participant stationary at the doorway with both hands empty while the complete current event requires a different performed result.';
  const repeated = (line + '\n').repeat(120);
  const failed = { id: f.allocation.shots[0].id, prompt: repeated,
    originalPrompt: repeated + 'Distinct complete authored tail Ω.',
    continuity: { start: clone(states()[0]), end: clone(states()[0]) },
    timeline: { segments: [{ startSeconds: 0, endSeconds: 10, action: line }] } };
  const automaticRepair = { source: 'shot-checkpoint-semantic-review', failedContract: failed, findings: [] };
  const before = clone({ project: f.project, automaticRepair });
  const scope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { automaticRepair, contextTokens: 16384 });
  assert.ok(scope.messages.some(message => message.role === 'user' && JSON.parse(message.content).packing), 'complete repeated candidate needs exact sharing at native capacity');
  const data = request(scope.messages);
  assert.deepEqual(data.completeContext.automaticRepair.rejectedCandidate.contract, failed);
  assert.deepEqual(data.completeContext.currentEvent, f.project.story.beats[0]);
  assert.equal(data.CURRENT.sourceAction, f.project.story.beats[0].description);
  assert.equal(data.CURRENT.sourcePassage, f.project.story.storyboard.sourceRanges[0].sourceText);
  assert.equal(data.completeContext.automaticRepair.rejectedCandidate.semanticApproval, false);
  assert.equal(scope.contextTokens, 16384); assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.deepEqual({ project: f.project, automaticRepair }, before);
  const oversized = clone(automaticRepair);
  oversized.failedContract.literalWitness = 'Ω'.repeat(10000) + 'Final exact witness Ω.';
  const oversizedBefore = clone(oversized);
  assert.throws(() => directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { automaticRepair: oversized, contextTokens: 16384 }),
    error => error.code === 'director_narrative_plan_context_too_large' && error.inputTokens > error.inputBudget && /Nothing was truncated/.test(error.message));
  assert.deepEqual(oversized, oversizedBefore); assert.deepEqual(f.project, before.project);
});

test('creative translation keeps exact inherited previous END and authored fixed schedule while removing unrelated preparation', () => {
  const f = preparedFixture(); prepareProductionFixtureSource(f);
  const previous = normalizeDirectorNarrativeShot(rawShot(f, 0), f.project, f.allocation, 0);
  const scheduleScope = directorNarrativeScheduleScope(f.project, f.allocation, 1, [previous], { contextTokens: 16384 });
  const current = request(scheduleScope.messages).CURRENT;
  assert.equal(current.inheritedStart, true);
  assert.equal(current.physicalStartAuthority, 'accepted-previous-END');
  assert.deepEqual(current.startingState, previous.continuity.end);
  const previousPropEndContract = { scope: 'recorded-previous-shot-END', shotId: previous.id,
    groupId: previous.continuity.groupId, pixelObservation: false, props: previous.continuity.end.props };
  const scheduleContext = request(scheduleScope.messages).completeContext;
  assert.equal(scheduleContext.preparedPropStateProposals, undefined, 'A same-set inherited START needs no competing registry-state proposal.');
  assert.deepEqual(scheduleContext.previousPropEndContract, previousPropEndContract);
  const schedule = acceptedSchedule(f.project, f.allocation, 1, [previous], { contextTokens: 16384 });
  const direction = request(productionDirectionScope(f.project, f.allocation, 1, [previous], { schedule, contextTokens: 16384 }).messages);
  assert.deepEqual(direction.CURRENT.fixedSchedule.opening, schedule.opening);
  assert.deepEqual(direction.CURRENT.fixedSchedule.windows, schedule.windows);
  assert.deepEqual(direction.CURRENT.startingState, previous.continuity.end);
  assert.equal(direction.completeContext.preparedSet.props[0].initialState, undefined);
  assert.deepEqual(direction.completeContext.previousPropEndContract, previousPropEndContract);
  assert.equal(direction.completeContext.previousPropEndContract.pixelObservation, false, 'A recorded planned END is not inflated into observed generated pixels.');
  const newSchedule = acceptedSchedule(f.project, f.allocation, 0);
  const newDirection = request(productionDirectionScope(f.project, f.allocation, 0, [], { schedule: newSchedule }).messages);
  assert.equal(newDirection.CURRENT.startingState, undefined);
  assert.equal(newDirection.CURRENT.physicalStartAuthority, 'current-authored-schedule');
  assert.deepEqual(newDirection.CURRENT.fixedSchedule.opening, newSchedule.opening);
  assert.deepEqual(newDirection.CURRENT.fixedSchedule.windows, newSchedule.windows);
  assert.deepEqual(newDirection.completeContext.preparedPropStateProposals.props,
    f.project.story.continuity.groups[0].props.map(prop => ({ id: prop.id, initialState: prop.initialState })));
  assert.equal(newDirection.completeContext.preparedPropStateProposals.semanticApproval, false);
  assert.equal(newDirection.completeContext.preparedPropStateProposals.pixelApproval, false);
});

test('manual world and prop starting instructions retain literal authority through scheduling and directing', () => {
  const f = preparedFixture(); prepareProductionFixtureSource(f);
  f.project.story.manualStoryEdit = true; // Server autosave assigns this for human continuity edits.
  const group = f.project.story.continuity.groups[0];
  group.layout = 'Complete human layout Ω, keep the shelf beside the doorway.';
  group.props[0].initialState.location = 'On the manually chosen near shelf Ω.';
  group.props[0].initialState.ownerId = '';
  const before = clone(f.project), scope = directorNarrativeScheduleScope(f.project, f.allocation, 0);
  const data = request(scope.messages);
  assert.equal(data.CURRENT.creativeSourceTiming, undefined);
  assert.equal(data.completeContext.preparedPropStateProposals, undefined, 'Exact human START instructions are literal authority, not fallible automatic preparation.');
  assert.equal(data.completeContext.previousPropEndContract, undefined);
  assert.deepEqual(data.completeContext.preparedSet, group);
  assert.deepEqual(data.CURRENT.propDefinitions, group.props);
  assert.deepEqual(data.CURRENT.startingState.props, [{ id: group.props[0].id, ...group.props[0].initialState }]);
  const schedule = acceptedSchedule(f.project, f.allocation, 0);
  const direction = request(productionDirectionScope(f.project, f.allocation, 0, [], { schedule }).messages);
  assert.deepEqual(direction.completeContext.preparedSet, group);
  assert.deepEqual(direction.CURRENT.propDefinitions, group.props);
  assert.equal(direction.completeContext.preparedPropStateProposals, undefined);
  assert.deepEqual(f.project, before);
});

test('authored timed opening props remain identical through both continuity compilers and QA prompt transport', () => {
  const f = preparedFixture(); prepareProductionFixtureSource(f);
  const originalWorld = clone(f.project.story.continuity.groups[0].props);
  const scope = directorNarrativeScheduleScope(f.project, f.allocation, 0);
  // Deliberately contradict the source's empty hands. Compiler preservation is
  // not semantic approval: QA must see this authored defect, not a hidden world
  // replacement that makes the stored START appear correct.
  const authoredProps = [{ id: 'token', exists: true, location: 'In Mara left hand.', ownerId: 'mara', visibility: 'visible' }];
  const raw = directorTimelineScheduleFixture(scope, { openingActors: states()[0].actors,
    openingProps: authoredProps, endProps: authoredProps });
  const schedule = normalizeDirectorNarrativeSchedule(raw, f.project, f.allocation, 0);
  const detailScope = productionDirectionScope(f.project, f.allocation, 0, [], { schedule });
  const shot = productionNormalizeDirection(directorTimelineFixture(detailScope), f.project, f.allocation, 0, [], { schedule });
  assert.deepEqual(shot.timeline.opening.props, authoredProps);
  assert.deepEqual(shot.continuity.start.props, authoredProps);
  assert.deepEqual(shot.continuity.end.props, authoredProps);
  assert.equal(shot.continuity.start.props[0].ownerId, 'mara', 'a bad physical holder claim stays visible to the independent meaning reviewer');
  assert.ok(shot.startState.includes('In Mara left hand.'));
  assert.ok(shot.prompt.includes('In Mara left hand.'));
  assert.ok(directorNativeShotPrompt(shot, f.project.story).includes('In Mara left hand.'));
  assert.equal(shot.timeline.semanticApproval, undefined);
  assert.equal(directorTimelineCurrent(shot, { authorityDigest: directorTimelineAuthorityDigest(f.project, shot) }), true);
  assert.deepEqual(f.project.story.continuity.groups[0].props, originalWorld, 'the world draft itself remains unchanged');
  const saved = normalizeDirectorPlan({ shots: [shot] }, f.project.references, undefined,
    { ...f.project, plan: { shots: [shot] } }, { automaticTimelineAuthority: true });
  assert.deepEqual(saved.shots[0].continuity.start.props, authoredProps);
  assert.deepEqual(saved.shots[0].timeline.opening.props, authoredProps);
});

test('validated timed START is a transport witness while untimed world initialization and previous-END inheritance remain enforced', () => {
  const f = preparedFixture(), physical = rawShot(f, 0);
  const start = clone(states()[0]); start.props[0].location = 'On a separately authored starting support.';
  const end = clone(states()[1]); end.props = clone(start.props);
  const value = { groupId: physical.continuity.groupId, start, end, transitionReason: '' };
  const shot = { beatId: f.allocation.shots[0].beatId, locationId: f.project.story.beats[0].locationId, characterIds: ['mara'] };
  const preserved = normalizeDirectorShotContinuity(value, shot, f.project.story, { output: true, verifiedTimedStart: start });
  assert.deepEqual(preserved.start, start);
  const legacy = normalizeDirectorShotContinuity(value, shot, f.project.story, { output: true });
  assert.deepEqual(legacy.start.props, [{ id: 'token', ...token }]);
  const forged = clone(start); forged.props[0].ownerId = 'mara';
  assert.throws(() => normalizeDirectorShotContinuity(value, shot, f.project.story, { output: true, verifiedTimedStart: forged }), /exact complete physical START/);
  const previous = normalizeDirectorNarrativeShot(physical, f.project, f.allocation, 0);
  assert.throws(() => normalizeDirectorShotContinuity({ ...value, transitionReason: 'Continue the preceding endpoint.' },
    { ...shot, beatId: f.allocation.shots[1].beatId }, f.project.story,
    { output: true, previousShot: previous, verifiedTimedStart: start }), /exact inherited previous END/);
});

test('six single-shot contracts compile a continuous full minute with exact endpoints and only final-shot ending', () => {
  const f = plannedFixture();
  assert.deepEqual(f.shots.map(s => s.id), f.allocation.shots.map(s => s.id));
  assert.deepEqual(f.shots.map(s => s.beatId), f.allocation.shots.map(s => s.beatId));
  assert.deepEqual(f.shots.map(s => s.action), actions); assert.equal(f.shots.reduce((sum, s) => sum + s.duration, 0), 60);
  for (const [index, shot] of f.shots.entries()) {
    assert.ok(directorStructuredPromptCurrent(shot)); assert.deepEqual(shot.referenceIds, ['actor-ref', 'room-ref']);
    assert.equal(shot.promptProvenance.rawPrompt, actions[index]);
    if (index) assert.deepEqual(shot.continuity.start, f.shots[index - 1].continuity.end);
    const endingContext = 'Story ending summary (context for the scripted closing): ';
    assert.equal(shot.prompt.includes(endingContext), index === 5);
    assert.equal(shot.prompt.includes(f.project.story.endingPrompt), index === 5);
    assert.equal(shot.prompt.includes('Final outcome:'), false, 'the source-owned closure has no additional event after its action');
    if (index === 5) {
      assert.ok(shot.prompt.startsWith(endingContext + f.project.story.endingPrompt + '\n'));
      assert.ok(shot.prompt.indexOf(endingContext) < shot.prompt.indexOf('Only main action: ' + actions[index]));
    }
  }
  assert.equal(f.shots[1].continuity.end.props[0].ownerId, 'mara');
  assert.equal(f.shots[4].continuity.end.props[0].ownerId, '');
  assert.ok(f.shots.at(-1).prompt.includes(f.project.story.endingPrompt));
  const review = directorNarrativePlanReview(f.project, f.plan, f.allocation);
  assert.equal(review.status, 'passed'); assert.equal(review.semanticApproval, false); assert.equal(review.scope, 'preproduction-contract');
  assert.match(review.basis, /Actual visual\/cinematic quality requires generation and pixel review/);
  const changed = clone(f.plan); changed.shots[2].duration = 9;
  assert.equal(directorNarrativePlanReview(f.project, changed, f.allocation).status, 'needs_changes');
});

test('the app owns START and unchanged props while a small result delta advances the event; a quiet hold remains valid', () => {
  const f = plannedFixture();
  const raw = rawShot(f, 2); raw.continuity.endDelta = { actorChanges: [{ id: 'mara', position: 'At the room center.' }], removedActorIds: [], propChanges: [] };
  const inherited = normalizeDirectorNarrativeShot(raw, f.project, f.allocation, 2, f.shots.slice(0, 2));
  assert.deepEqual(inherited.continuity.start, f.shots[1].continuity.end);
  assert.equal(inherited.continuity.end.actors[0].position, 'At the room center.');
  assert.deepEqual(inherited.continuity.end.props, f.shots[1].continuity.end.props);
  assert.equal(inherited.continuity.end.actors[0].pose, f.shots[1].continuity.end.actors[0].pose);
  const echo = clone(raw); echo.continuity.openingActors = states()[0].actors;
  assert.throws(() => normalizeDirectorNarrativeShot(echo, f.project, f.allocation, 2, f.shots.slice(0, 2)), { code: 'invalid-ai-output' });
  const initial = rawShot(f, 0);
  const opening = normalizeDirectorNarrativeShot(initial, f.project, f.allocation, 0);
  assert.deepEqual(opening.continuity.start.props, [{ id: 'token', ...token }]);
  const quiet = rawShot(f, 3); f.project.story.beats[3].description = 'Mara quietly holds the token at the room center.';
  quiet.continuity.endDelta = { actorChanges: [], removedActorIds: [], propChanges: [] };
  const shot = normalizeDirectorNarrativeShot(quiet, f.project, f.allocation, 3, f.shots.slice(0, 3));
  assert.deepEqual(shot.continuity.start, shot.continuity.end); assert.equal(shot.action, f.project.story.beats[3].description);
});

test('END deltas preserve unchanged physical facts and reject missing entrant state, duplicate changes and fictitious removals', () => {
  const f = preparedFixture(), first = normalizeDirectorNarrativeShot(rawShot(f, 0), f.project, f.allocation, 0);
  const pickup = rawShot(f, 1);
  pickup.continuity.endDelta = { actorChanges: [{ id: 'mara', pose: 'Holding the token in her right hand.' }], removedActorIds: [],
    propChanges: [{ id: 'token', location: 'In Mara right hand.', ownerId: 'mara' }] };
  const held = normalizeDirectorNarrativeShot(pickup, f.project, f.allocation, 1, [first]);
  assert.deepEqual(held.continuity.start, first.continuity.end);
  assert.deepEqual(held.continuity.end.props[0], { id: 'token', ...token, location: 'In Mara right hand.', ownerId: 'mara' });
  for (const field of ['position', 'facing', 'travel']) assert.equal(held.continuity.end.actors[0][field], first.continuity.end.actors[0][field]);
  assert.equal(held.continuity.end.actors[0].pose, 'Holding the token in her right hand.');
  assert.equal(held.continuity.end.props.length, 1, 'the app maintains the complete ledger without repeated model rows');

  f.project.story.characters.push({ id: 'jo', name: 'Jo', appearance: 'One person in a blue coat.', referenceIds: [] });
  f.project.story.beats[1].characterIds.push('jo');
  const duplicate = clone(pickup); duplicate.continuity.endDelta.actorChanges.push({ id: 'mara', travel: 'Toward the shelf.' });
  assert.throws(() => normalizeDirectorNarrativeShot(duplicate, f.project, f.allocation, 1, [first]), /one meaningful typed change per actor ID/);
  const noFields = clone(pickup); noFields.continuity.endDelta.propChanges = [{ id: 'token' }];
  assert.throws(() => normalizeDirectorNarrativeShot(noFields, f.project, f.allocation, 1, [first]), /omit an unchanged row/);
  const incomplete = clone(pickup); incomplete.continuity.endDelta.actorChanges.push({ id: 'jo', pose: 'Standing inside the doorway.' });
  assert.throws(() => normalizeDirectorNarrativeShot(incomplete, f.project, f.allocation, 1, [first]), /newly visible actor needs its complete/);
  const fictitiousExit = clone(pickup); fictitiousExit.continuity.endDelta.removedActorIds = ['jo'];
  assert.throws(() => normalizeDirectorNarrativeShot(fictitiousExit, f.project, f.allocation, 1, [first]), /Remove only an existing opening actor/);
  const invalidExistence = clone(pickup); invalidExistence.continuity.endDelta.propChanges[0].exists = false;
  assert.throws(() => normalizeDirectorNarrativeShot(invalidExistence, f.project, f.allocation, 1, [first]), /nonexistent prop/);
});

test('narrative shots require complete typed endpoints and app-render long states without redundant prose fields', () => {
  const f = preparedFixture(), group = f.project.story.continuity.groups[0];
  group.props = Array.from({ length: 8 }, (_, index) => ({ id: index ? 'object_' + index : 'token', description: 'A separate numbered red token.',
    initialState: { ...token, location: 'Near the far side of the wooden workbench behind the glass barrier beside numbered tray 0' + (index + 1) } }));
  const raw = rawShot(f, 0);
  raw.continuity.endDelta.propChanges = [];
  const schema = directorNarrativeShotSchema(f.project, f.allocation, 0);
  assert.equal(schema.properties.startState, undefined); assert.equal(schema.properties.endState, undefined);
  assert.equal(schema.properties.action, undefined); assert.equal(schema.properties.title, undefined);
  assert.equal(raw.startState, undefined); assert.equal(raw.endState, undefined);
  const shot = normalizeDirectorNarrativeShot(raw, f.project, f.allocation, 0);
  for (const [field, boundary] of [['startState', 'start'], ['endState', 'end']]) {
    assert.ok(shot[field].length > 1200);
    assert.equal(shot[field], directorContinuityStateText(shot.continuity[boundary], { characterIds: shot.characterIds }));
  }
  assert.deepEqual(shot.continuity.end.props, group.props.map(prop => ({ id: prop.id, ...clone(prop.initialState) })));
  assert.doesNotThrow(() => normalizeDirectorShotStructure(shot, f.project.story, true));
  assert.throws(() => normalizeDirectorShotStructure({ ...shot, startState: shot.startState + ' Altered prose.' }, f.project.story, true),
    error => error.statusCode === 422 && error.retryableOutput === true && /invalid startState/.test(error.message));
  const missingEnd = clone(raw); delete missingEnd.continuity.endDelta;
  assert.throws(() => normalizeDirectorNarrativeShot(missingEnd, f.project, f.allocation, 0), { code: 'invalid-ai-output' });
  const unknownProp = clone(raw); unknownProp.continuity.endDelta.propChanges = [{ id: 'unknown-prop', ownerId: '' }];
  assert.throws(() => normalizeDirectorNarrativeShot(unknownProp, f.project, f.allocation, 0), { code: 'invalid-ai-output' });
});

test('typed actor rows own visible cast and camera focus without accepting unknown or implicit offscreen actors', () => {
  const f = preparedFixture(), raw = rawShot(f, 0), schema = directorNarrativeShotSchema(f.project, f.allocation, 0);
  assert.equal(schema.properties.characterIds, undefined); assert.equal(raw.characterIds, undefined);
  const shot = normalizeDirectorNarrativeShot(raw, f.project, f.allocation, 0);
  assert.deepEqual(shot.characterIds, ['mara']); assert.equal(shot.camera.focusEntityId, 'mara');
  assert.deepEqual(shot.referenceIds, ['actor-ref', 'room-ref']);
  for (const boundary of ['openingActors', 'actorChanges']) {
    const unknown = clone(raw); (boundary === 'openingActors' ? unknown.continuity.openingActors : unknown.continuity.endDelta.actorChanges)[0].id = 'unknown_actor';
    assert.throws(() => normalizeDirectorNarrativeShot(unknown, f.project, f.allocation, 0), { code: 'invalid-ai-output' });
  }
  const absent = clone(raw); absent.continuity.openingActors = []; absent.continuity.endDelta.actorChanges = [];
  assert.throws(() => normalizeDirectorNarrativeShot(absent, f.project, f.allocation, 0), /focusEntityId.*allowed choices/);
  absent.camera.focusEntityId = 'room'; Object.assign(absent.continuity.endDelta.propChanges[0], { ownerId: 'mara', location: 'Held beyond the visible frame.', visibility: 'offscreen' });
  absent.camera.frameCast = { startIds: [], endIds: [] };
  const offscreen = normalizeDirectorNarrativeShot(absent, f.project, f.allocation, 0);
  assert.deepEqual(offscreen.characterIds, []); assert.equal(offscreen.continuity.end.props[0].ownerId, 'mara');
  assert.deepEqual(offscreen.referenceIds, ['room-ref']);
  assert.equal(schema.properties.continuity.properties.openingActors.maxItems, 1);
  assert.equal(schema.properties.continuity.properties.endDelta.properties.propChanges.items.properties.ownerId.enum.includes('mara'), true,
    'ownership may refer to a known offscreen actor without making a visible actor row');
});

test('camera-visible subsets preserve scene actors and a camera-only closure has no invented physical delta', () => {
  const f = preparedFixture();
  f.project.story.characters.push({ id: 'jo', name: 'Jo', appearance: 'One woman in a blue coat.', referenceIds: [] });
  f.project.story.beats[0].characterIds.push('jo');
  f.project.story.beats[0].description = 'The camera moves closer to Mara face while Jo remains at the shelf.';
  const raw = rawShot(f, 0), jo = { id: 'jo', position: 'At the right shelf.', facing: 'Toward Mara.', travel: 'none', pose: 'Standing with empty hands.' };
  raw.continuity.openingActors.push(clone(jo));
  raw.continuity.endDelta = { actorChanges: [], removedActorIds: [], propChanges: [] };
  raw.camera = { shotSize: 'close-up', angle: 'eye-level', movement: 'slow-push-in', focusEntityId: 'mara', frameCast: { startIds: ['mara'], endIds: ['mara'] } };
  const original = clone(raw), schema = directorNarrativeShotSchema(f.project, f.allocation, 0);
  assert.ok(schema.properties.camera.required.includes('frameCast'));
  const shot = normalizeDirectorNarrativeShot(raw, f.project, f.allocation, 0);
  assert.deepEqual(shot.characterIds, ['mara', 'jo']); assert.deepEqual(shot.continuity.end, shot.continuity.start);
  assert.deepEqual(shot.continuity.start.actors[1], jo); assert.match(shot.startState, /Actor jo: position At the right shelf/);
  assert.deepEqual(directorCameraVisibleActorIds(shot, 'start'), ['mara']); assert.deepEqual(directorCameraVisibleActorIds(shot, 'end'), ['mara']);
  assert.match(shot.prompt, /Scene character identities: mara, jo/); assert.match(shot.prompt, /Camera-visible identities at opening: mara\. Camera-visible identities at ending: mara/);
  assert.match(shot.prompt, /the current action determines actor locations, facing and physical changes/);
  assert.doesNotMatch(shot.prompt, /Required physical changes still need visible evidence/); assert.deepEqual(raw, original);
  const twoShot = clone(raw); twoShot.camera.angle = 'over-shoulder'; twoShot.camera.frameCast = { startIds: ['mara', 'jo'], endIds: ['mara', 'jo'] };
  assert.deepEqual(directorCameraVisibleActorIds(normalizeDirectorNarrativeShot(twoShot, f.project, f.allocation, 0), 'start'), ['mara', 'jo'], 'focus never forces a single subject');
  const absent = clone(raw); absent.continuity.openingActors.pop(); absent.camera.frameCast.endIds = ['jo'];
  assert.throws(() => normalizeDirectorNarrativeShot(absent, f.project, f.allocation, 0), error => error.statusCode === 422
    && error.code === 'invalid-ai-output' && /camera.frameCast.endIds.*allowed choices/.test(error.message));
  const unknown = clone(raw); unknown.camera.frameCast.startIds = ['unknown'];
  assert.throws(() => normalizeDirectorNarrativeShot(unknown, f.project, f.allocation, 0), { code: 'invalid-ai-output' });
  const missing = clone(raw); delete missing.camera.frameCast;
  assert.throws(() => normalizeDirectorNarrativeShot(missing, f.project, f.allocation, 0), { code: 'invalid-ai-output' });
  const role = directorNarrativeShotMessages(f.project, f.allocation, 0)[0].content;
  assert.match(role, /Fixed-world positions follow the prepared set/); assert.match(role, /camera-only ending preserves actor location, facing, pose and props/);
  assert.match(role, /physical delta can be empty/); assert.match(role, /only physical exits, never crops or fades/);
});

test('event-scoped cast prevents early appearance, allows timed END entry and retains the actor until its later exit', () => {
  const f = preparedFixture();
  f.project.references.push({ id: 'jo-ref', sourceId: 'image_jo', label: 'Jo', role: 'character', description: 'One woman in a blue coat.' });
  f.project.story.characters.push({ id: 'jo', name: 'Jo', appearance: 'One woman in a blue coat.', referenceIds: ['jo-ref'] });
  f.project.story.beats[1].characterIds.push('jo');
  f.project.story.beats[1].description += ' Jo enters through the doorway and becomes visible.';
  f.project.story.beats[3].description += ' Jo exits through the doorway and is no longer visible.';
  prepareProductionFixtureSource(f);
  const jo = { id: 'jo', position: 'Inside the doorway.', facing: 'Toward Mara.', travel: 'From the hall into the doorway.', pose: 'Standing with empty hands.' };
  const premature = rawShot(f, 0); premature.continuity.endDelta.actorChanges.push(clone(jo));
  assert.throws(() => normalizeDirectorNarrativeShot(premature, f.project, f.allocation, 0), { code: 'invalid-ai-output' });
  const earlyFocus = rawShot(f, 0); earlyFocus.camera.focusEntityId = 'jo';
  assert.throws(() => normalizeDirectorNarrativeShot(earlyFocus, f.project, f.allocation, 0), { code: 'invalid-ai-output' });
  const opening = normalizeDirectorNarrativeShot(rawShot(f, 0), f.project, f.allocation, 0);
  const entering = rawShot(f, 1);
  entering.continuity.endDelta.actorChanges.push(clone(jo)); entering.camera.focusEntityId = 'jo';
  entering.camera.frameCast.endIds.push('jo');
  const first = normalizeDirectorNarrativeShot(entering, f.project, f.allocation, 1, [opening]);
  assert.deepEqual(first.characterIds, ['mara', 'jo']);
  assert.deepEqual(first.continuity.start.actors.map(actor => actor.id), ['mara']);
  assert.deepEqual(first.continuity.end.actors.map(actor => actor.id), ['mara', 'jo']);
  const next = rawShot(f, 2);
  next.camera.frameCast = { startIds: ['mara', 'jo'], endIds: ['mara', 'jo'] };
  const second = normalizeDirectorNarrativeShot(next, f.project, f.allocation, 2, [opening, first]);
  assert.deepEqual(second.continuity.start, first.continuity.end); assert.deepEqual(second.characterIds, ['mara', 'jo']);
  const exiting = rawShot(f, 3); exiting.camera.focusEntityId = 'jo'; exiting.continuity.endDelta.removedActorIds = ['jo'];
  exiting.camera.frameCast.startIds.push('jo');
  assert.deepEqual(exiting.continuity.openingActors, [], 'the writer does not re-emit an inherited START');
  const third = normalizeDirectorNarrativeShot(exiting, f.project, f.allocation, 3, [opening, first, second]);
  assert.deepEqual(third.continuity.start, second.continuity.end);
  assert.deepEqual(third.characterIds, ['mara', 'jo']); assert.deepEqual(third.continuity.end.actors.map(actor => actor.id), ['mara']);
  assert.ok(third.referenceIds.includes('jo-ref'), 'the inherited opening actor retains canonical identity input');
  assert.match(third.startState, /Actor jo:/); assert.match(third.prompt, /Scene character identities: mara, jo/);
  assert.deepEqual(directorCameraVisibleActorIds(first, 'start'), ['mara']);
  assert.deepEqual(directorCameraVisibleActorIds(first, 'end'), ['mara', 'jo']);
  assert.deepEqual(directorCameraVisibleActorIds(third, 'start'), ['mara', 'jo']);
  assert.deepEqual(directorCameraVisibleActorIds(third, 'end'), ['mara']);
  assert.ok(directorStructuredPromptCurrent(third), 'cast and rendered state compile together before generating the receipt');
  const followingSchema = directorNarrativeShotSchema(f.project, f.allocation, 4, [opening, first, second, third]);
  assert.deepEqual(followingSchema.properties.continuity.properties.endDelta.properties.actorChanges.items.properties.id.enum, ['mara']);
});

test('the app copies each exact event action and title while the writer supplies only staging', () => {
  const f = plannedFixture();
  for (let index = 0; index < f.shots.length; index++) {
    const shot = f.shots[index], event = f.project.story.beats[index];
    assert.equal(shot.action, event.description); assert.equal(shot.description, event.description); assert.equal(shot.title, event.title);
    const raw = rawShot(f, index); raw.action = 'Mara repeats the first pose.';
    assert.throws(() => normalizeDirectorNarrativeShot(raw, f.project, f.allocation, index, f.shots.slice(0, index)), { code: 'invalid-ai-output' });
  }
  const messages = directorNarrativeShotMessages(f.project, f.allocation, 5, f.shots.slice(0, 5), 'Keep every supplied state.');
  const payload = request(messages);
  assert.equal(Object.keys(payload).at(-1), 'currentEvent'); assert.deepEqual(payload.currentEvent, f.project.story.beats[5]);
  assert.equal(payload.correction, 'Keep every supplied state.');
  assert.equal(new Set(f.shots.map(shot => shot.action)).size, 6);
  const storyboardRole = directorNarrativeStoryboardMessages(f.project, f.allocation)[0].content;
  assert.match(storyboardRole, /complete story into an expanded production plan across ALL timed slots/);
  assert.match(storyboardRole, /Invent concrete compatible shot actions, reactions, visual progression and connecting transitions/);
  assert.match(storyboardRole, /Finish the last event at the story ending/);
  assert.match(storyboardRole, /independent continuity review decides approval/);
  assert.match(messages[0].content, /Pan turns the view laterally/);
  assert.match(messages[0].content, /slow-push-in\/slow-pull-out changes distance/);
  assert.match(messages[0].content, /Actors already present remain even off-camera/);
});

test('previous manual contracts remain full authority while app history does not repeat robot ledgers beside the immediate START', () => {
  const f = plannedFixture(), prior = f.shots.slice(0, 5);
  const scope = directorNarrativeShotScope(f.project, f.allocation, 5, prior, { contextTokens: 16384 }), payload = request(scope.messages);
  assert.equal(payload.previousPlannedShots.length, 5); assert.equal(payload.confirmedNarrative.script, f.project.story.script);
  for (const [index, projected] of payload.previousPlannedShots.entries()) {
    assert.equal(projected.prompt, undefined); assert.equal(projected.continuity, undefined);
    assert.equal(projected.action, prior[index].action); assert.equal(projected.title, prior[index].title);
  }
  assert.deepEqual(payload.startingState, prior.at(-1).continuity.end);
  const edited = clone(prior); edited[2].prompt += '\nManual full prompt: leave the door open. 한글 지시도 보존.';
  edited[2].characterIds = [];
  edited[2].action = 'Human direction: Mara waits with the token held.'; edited[2].title = 'Human kept title';
  const manual = request(directorNarrativeShotMessages(f.project, f.allocation, 5, edited));
  assert.deepEqual(manual.previousPlannedShots[2], edited[2]);
  assert.deepEqual(manual.previousPlannedShots[2].characterIds, edited[2].characterIds);
  assert.equal(manual.previousPlannedShots[2].action, edited[2].action); assert.equal(manual.previousPlannedShots[2].title, edited[2].title);
  assert.throws(() => directorNarrativeShotMessages(f.project, f.allocation, 5, prior.slice(1)), /every preceding/);
});

test('lossless fallback reconstructs exact Unicode, quoted content, whitespace and complete embedded strings', () => {
  const repeated = '完整한 원문 "factRef" \\ escaped.\n  All original space and punctuation remain exactly. '.repeat(4);
  const original = { bible: repeated, ending: repeated, prompt: 'prefix\n' + repeated + '\nending', nested: [{ source: repeated }], empty: '', truth: true };
  const packed = packDirectorNarrativePlanFacts(original);
  assert.equal(packed.packing, 'director-exact-strings-v1');
  assert.ok(JSON.stringify(packed).length < JSON.stringify(original).length);
  assert.deepEqual(unpackDirectorNarrativePlanFacts(packed), original);
  assert.equal(JSON.stringify(unpackDirectorNarrativePlanFacts(packed)), JSON.stringify(original));
  for (const literal of [{ factRef: 'f1' }, { textParts: ['literal'] }, { factRows: { columns: ['literal'], rows: [['exact']] } }]) {
    const collision = { ...original, literal };
    assert.deepEqual(packDirectorNarrativePlanFacts(collision), collision);
    assert.deepEqual(packDirectorNarrativePlanFacts(collision, { shareRecordRows: true }), collision);
  }
});

test('optional record-row sharing restores every ordered key, unknown field, nested value and exact source byte', () => {
  const exact = '完整 원문 "quoted" \\ escaped.\n  Keep original spaces and ordered speech. '.repeat(5);
  const records = Array.from({ length: 12 }, (_, index) => ({ evidenceReference: `P${index + 1}`,
    completeUnknownEvidencePath: `/shots/${index}/timeline`, ownerShotIdentifier: `shot-${Math.floor(index / 2)}`,
    exactOriginalSourceValue: index % 2 ? exact : { untouched: exact, arbitraryUnknownField: [index, false, null] },
    authoredUnknownDetails: { unknown: index, chronologicalList: [3, 1, 2] } }));
  const original = { human: { script: exact, optional: '' }, records, separateFinalWitness: records.at(-1),
    differentKeys: [{ alpha: 1, beta: 2 }, { beta: 2, alpha: 1 }, { alpha: 3, newUnknown: 4 }],
    identicalObjects: Array.from({ length: 4 }, () => ({ description: exact, held: true })),
    longKey: [{ [exact]: exact }, { [exact]: exact }],
    prototypeKey: Array.from({ length: 4 }, (_, index) => JSON.parse(`{"__proto__":${index},"unknownLongColumn":${index}}`)) };
  const before = structuredClone(original), packed = packDirectorNarrativePlanFacts(original, { shareExactSegments: true,
    minimumStringLength: 24, shareRecordRows: true });
  assert.equal(packed.packing, 'director-exact-strings-v1'); assert.match(JSON.stringify(packed), /"factRows"/);
  assert.ok(JSON.stringify(packed).length < JSON.stringify(original).length);
  const restored = unpackDirectorNarrativePlanFacts(packed);
  assert.deepEqual(restored, original); assert.equal(JSON.stringify(restored), JSON.stringify(original));
  assert.deepEqual(restored.records.map(row => row.evidenceReference), records.map(row => row.evidenceReference));
  assert.deepEqual(Object.keys(restored.records[0]), Object.keys(records[0]));
  assert.equal(restored.separateFinalWitness.exactOriginalSourceValue, records.at(-1).exactOriginalSourceValue);
  assert.deepEqual(original, before, 'optional transport does not mutate any source, witness or unknown value');
  const small = { rows: [{ a: 1 }, { a: 2 }] };
  assert.deepEqual(packDirectorNarrativePlanFacts(small), small);
  assert.deepEqual(packDirectorNarrativePlanFacts(small, { shareRecordRows: true }), small, 'a larger envelope is never chosen');
});

test('record-row decoder rejects incomplete, duplicate or surplus column contracts', () => {
  for (const factRows of [{ columns: ['x', 'x'], rows: [[1, 2]] }, { columns: ['x', 'y'], rows: [[1]] },
    { columns: [], rows: [[]] }, { columns: [7], rows: [[1]] },
    { columns: ['x'], rows: [[1]], extra: 'unmapped' }])
    assert.throws(() => unpackDirectorNarrativePlanFacts({ packing: 'director-exact-strings-v1', facts: { factRows }, sharedFacts: {} }),
      /complete distinct factRows columns/);
  const aliasRows = { packing: 'director-exact-strings-v1', facts: { factRows: { columns: ['unknown'], rows: [[{ factRef: 'o1' }], [{ factRef: 'o1' }]] } },
    sharedFacts: { o1: { source: 'exact\n  Unicode 한글' } } };
  assert.deepEqual(unpackDirectorNarrativePlanFacts(aliasRows), [{ unknown: { source: 'exact\n  Unicode 한글' } }, { unknown: { source: 'exact\n  Unicode 한글' } }]);
});

test('record rows never turn JSON-omitted object values into null evidence fields', () => {
  const rows = Array.from({ length: 8 }, (_, index) => ({ completeEvidenceIdentifier: index,
    completeSourceReferencePath: `/source/${index}`, omittedUndefinedValue: undefined }));
  const original = { rows }, expectedWire = JSON.parse(JSON.stringify(original));
  const packed = packDirectorNarrativePlanFacts(original, { shareRecordRows: true, minimumStringLength: 9999 });
  assert.doesNotMatch(JSON.stringify(packed), /"factRows"/);
  assert.deepEqual(unpackDirectorNarrativePlanFacts(JSON.parse(JSON.stringify(packed))), expectedWire);
  assert.equal(Object.hasOwn(expectedWire.rows[0], 'omittedUndefinedValue'), false);
  for (const unsupported of [() => 1, Symbol('unsupported')]) {
    const input = { rows: rows.map(row => ({ ...row, unsupported })) };
    assert.throws(() => packDirectorNarrativePlanFacts(input, { shareRecordRows: true, minimumStringLength: 9999 }),
      { name: 'DataCloneError' }, 'non-cloneable input retains the existing rejection instead of gaining a null field');
  }
});

test('six-shot scopes count complete authority, schema, previous history and actual corrections without truncation', t => {
  const f = plannedFixture(), budgets = [];
  for (let index = 0; index < 6; index++) {
    const scope = directorNarrativeShotScope(f.project, f.allocation, index, f.shots.slice(0, index), { contextTokens: 16384 });
    assert.ok(scope.inputTokens <= scope.inputBudget); assert.equal(scope.maxTokens, 2200);
    assert.equal(request(scope.messages).confirmedNarrative.script, f.project.story.script);
    budgets.push({ shot: index + 1, tokens: scope.inputTokens, budget: scope.inputBudget, packed: Boolean(JSON.parse(scope.messages.at(-1).content).packing) });
  }
  t.diagnostic('Six-shot conservative 16k full scope budgets: ' + JSON.stringify(budgets));
  const correction = 'Preserve the exact previous token custody and actor endpoint. Return every required field.';
  const corrected = directorNarrativeShotScope(f.project, f.allocation, 5, f.shots.slice(0, 5), { contextTokens: 16384, correction });
  assert.equal(request(corrected.messages).correction, correction);
  assert.ok(corrected.inputTokens <= corrected.inputBudget);
  const huge = clone(f.project); huge.idea = Array.from({ length: 7000 }, (_, index) => 'Unique authored fact ' + index + '.').join('\n');
  assert.throws(() => directorNarrativeStoryboardScope(huge, f.allocation), error => error.code === 'director_narrative_plan_context_too_large' && error.inputTokens > error.inputBudget);
  assert.throws(() => directorNarrativeShotScope(f.project, f.allocation, 5, f.shots.slice(0, 5), { correction: huge.idea }), { code: 'director_narrative_plan_context_too_large' });
  assert.equal(request(directorNarrativeStoryboardMessages(huge, f.allocation)).authority.idea, huge.idea, 'source remains complete even when scope cannot admit it');
});

test('compact 8k six-shot history fits without falsely promising arbitrary larger narratives will fit', t => {
  const f = preparedFixture();
  f.project.idea = 'An intentional quiet one-minute portrait. No speech.';
  Object.assign(f.project.story, { title: 'A quiet minute', bible: 'One woman, one room, no changing props.', synopsis: 'Mara waits quietly.',
    script: 'Mara waits still beside the shelf for one minute.', endingPrompt: 'Mara remains beside the shelf.' });
  f.project.story.continuity.objective = 'Wait quietly.'; f.project.story.continuity.groups[0].props = [];
  f.project.story.beats.forEach(beat => { beat.description = beat.cause = beat.result = 'Mara waits beside the shelf.'; });
  const shots = [];
  for (let index = 0; index < 6; index++) {
    const raw = rawShot(f, index);
    raw.continuity.endDelta.propChanges = [];
    for (const actors of [raw.continuity.openingActors, raw.continuity.endDelta.actorChanges]) {
      for (const actor of actors) {
        actor.position = 'At the shelf'; actor.facing = 'To shelf'; actor.travel = 'None'; actor.pose = 'Empty hands';
      }
    }
    const shot = normalizeDirectorNarrativeShot(raw, f.project, f.allocation, index, shots);
    shots.push(shot);
  }
  const scope = directorNarrativeShotScope(f.project, f.allocation, 5, shots.slice(0, 5));
  assert.ok(scope.inputTokens <= scope.inputBudget); assert.equal(scope.contextTokens, 8192);
  assert.equal(request(scope.messages).confirmedNarrative.script, f.project.story.script);
  assert.equal(request(scope.messages).previousPlannedShots.length, 5);
  t.diagnostic('Compact 8k final slot: ' + JSON.stringify({ tokens: scope.inputTokens, budget: scope.inputBudget, packed: Boolean(JSON.parse(scope.messages.at(-1).content).packing) }));
});

test('explicit no-speech policy constrains contract while audio effects and authored Unicode facts remain available', () => {
  const f = preparedFixture(); f.project.idea = 'No dialogue. Preserve 따뜻한 색감.';
  const scope = directorNarrativeStoryboardScope(f.project, f.allocation);
  assert.equal(scope.schema.properties.events.items.properties.dialogue.maxItems, 0);
  const speaking = clone(f.storyboard); speaking.events[0].dialogue = [{ characterId: 'mara', text: 'Hello', delivery: '' }];
  assert.throws(() => normalizeDirectorNarrativeStoryboard(speaking, f.project, f.allocation), { code: 'invalid-ai-output' });
  const schema = directorNarrativeShotSchema(f.project, f.allocation, 0); assert.equal(schema.properties.dialogue, undefined);
  const shot = normalizeDirectorNarrativeShot(rawShot(f, 0), f.project, f.allocation, 0);
  assert.match(shot.prompt, /No dialogue/); assert.match(shot.prompt, /Soft footsteps/);
  assert.equal(request(directorNarrativeShotMessages(f.project, f.allocation, 0)).authority.idea, f.project.idea);
});

test('storyboard allocates exact ordered speech and staging inherits intentional repetitions without rewriting it', () => {
  const f = fixture(), repeated = { characterId: 'mara', text: '  여기 있어.\n정말 여기 있어.  ', delivery: 'Quietly, while reaching toward the token.' };
  f.project.script = 'Mara says the same exact words twice, then repeats them during the following event.';
  f.storyboard.events[0].dialogue = [clone(repeated), clone(repeated), { characterId: '', text: 'The room stays quiet.', delivery: 'Neutral narration after her repeated words.' }];
  f.storyboard.events[1].dialogue = [clone(repeated)];
  const original = clone(f.storyboard), scoped = directorNarrativeStoryboardScope(f.project, f.allocation);
  assert.equal(scoped.schema.properties.events.items.properties.dialogue.uniqueItems, undefined);
  assert.match(scoped.messages[0].content, /chronological event order/); assert.match(scoped.messages[0].content, /once per original occurrence/);
  assert.equal(request(scoped.messages).authority.script, f.project.script);
  f.project.story = normalizeDirectorNarrativeStoryboard(f.storyboard, f.project, f.allocation);
  assert.deepEqual(f.project.story.beats.map(event => event.dialogue), original.events.map(event => event.dialogue));
  assert.deepEqual(f.project.story.storyboard.generatedEvents.map(event => event.dialogue), original.events.map(event => event.dialogue));
  const [task] = directorNarrativeWorldTasks(f.project.story), world = normalizeDirectorNarrativeWorld({ ...worldGeometry(f.project.story, task), initialActors: { mara: { presence: 'in-scene', position: 'At the doorway.', facing: 'Toward the right shelf.', travel: 'none', pose: 'Standing with both hands empty.', sourceCueId: sourceCueId(f.project.story, actions[0]) } },
    props: [{ id: 'token', description: 'One red token.', initialState: clone(token) }] }, f.project.story, task);
  f.project.story = applyDirectorNarrativeWorlds(f.project.story, [world]); f.world = world;
  const first = normalizeDirectorNarrativeShot(rawShot(f, 0), f.project, f.allocation, 0);
  const second = normalizeDirectorNarrativeShot(rawShot(f, 1), f.project, f.allocation, 1, [first]);
  assert.deepEqual(first.dialogue, original.events[0].dialogue); assert.deepEqual(second.dialogue, original.events[1].dialogue);
  assert.equal(first.action, original.events[0].description); assert.equal(first.locationId, original.events[0].locationId);
  assert.equal(first.prompt.split(JSON.stringify(repeated.text)).length - 1, 2, 'both exact repeated utterances are compiled, in their assigned event');
  assert.ok(first.prompt.lastIndexOf(JSON.stringify(repeated.text)) < first.prompt.indexOf(JSON.stringify(original.events[0].dialogue[2].text)), 'narration follows the two spoken repetitions');
  assert.equal(directorNarrativeShotSchema(f.project, f.allocation, 0).properties.dialogue, undefined);
  const attemptedRewrite = rawShot(f, 0); attemptedRewrite.dialogue = [{ characterId: 'mara', text: 'Different words.', delivery: '' }];
  assert.throws(() => normalizeDirectorNarrativeShot(attemptedRewrite, f.project, f.allocation, 0), { code: 'invalid-ai-output' });
  const unknown = clone(original); unknown.events[0].dialogue[0].characterId = 'unknown_speaker';
  assert.throws(() => normalizeDirectorNarrativeStoryboard(unknown, f.project, f.allocation), { code: 'invalid-ai-output' });
  assert.deepEqual(f.storyboard, original, 'speech routing never changes the source allocation');
});

test('first opening is ready before its event while manual starting facts remain authoritative', () => {
  const f = preparedFixture();
  f.project.idea = 'The opening must show Mara sitting with both hands on her knees.';
  f.project.story.beats[0].description = 'Mara rises from her chair and reaches the left table.';
  const messages = directorNarrativeShotMessages(f.project, f.allocation, 0), payload = request(messages);
  assert.match(messages[0].content, /BEFORE the first action/);
  assert.match(messages[0].content, /Write endDelta only for physical changes caused by the current action/);
  assert.match(messages[0].content, /Preserve the exact source\/human preparatory pose/);
  assert.equal(payload.authority.idea, f.project.idea); assert.equal(payload.currentEvent.description, f.project.story.beats[0].description);
  const raw = rawShot(f, 0); raw.continuity.openingActors[0].pose = 'Sitting with both hands resting on her knees.';
  const shot = normalizeDirectorNarrativeShot(raw, f.project, f.allocation, 0);
  assert.equal(shot.continuity.start.actors[0].pose, raw.continuity.openingActors[0].pose);
  assert.equal(shot.action, f.project.story.beats[0].description);
  assert.equal(shot.continuity.end.actors[0].pose, raw.continuity.endDelta.actorChanges[0].pose);
});

test('a camera reveal retains an already present actor in physical START while an empty opening crop remains explicit', () => {
  const f = preparedFixture(); f.project.idea = 'Preserve the standing pose and original room. 사람이 작성한 지시 그대로.';
  f.project.story.beats[0].description = 'The camera pans across the table to reveal Mara already standing by the doorway, holding still with empty hands.';
  prepareProductionFixtureSource(f); const before = clone(f.project), scope = directorNarrativeShotScope(f.project, f.allocation, 0), messages = scope.messages;
  assert.deepEqual(messages.map(message => message.role), ['system', 'user', 'user']);
  const context = JSON.parse(messages[1].content), current = JSON.parse(messages[2].content), complete = request(messages);
  assert.equal(context.authority.idea, before.idea); assert.equal(context.confirmedNarrative.script, before.story.script);
  assert.deepEqual(context.preparedSet, before.story.continuity.groups[0]); assert.deepEqual(context.allocation, f.allocation);
  for (const key of ['currentSlot', 'finalShot', 'startingState', 'openingActorsRequired', 'currentEvent']) assert.equal(Object.hasOwn(context, key), false);
  for (const key of ['authority', 'confirmedNarrative', 'preparedSet', 'allocation', 'previousPlannedShots']) assert.equal(Object.hasOwn(current, key), false);
  assert.deepEqual(current.currentEvent, before.story.beats[0]); assert.deepEqual(current.currentSlot, f.allocation.shots[0]);
  assert.deepEqual(complete.currentEvent, before.story.beats[0]); assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.match(messages[0].content, /openingActors gives every participant physically ready BEFORE the first action, including off-camera people/);
  assert.match(messages[0].content, /camera reveal is not a physical entrance/);
  assert.match(scope.schema.properties.continuity.properties.openingActors.description, /camera reveal is not a physical entrance/);
  const raw = rawShot(f, 0); raw.continuity.endDelta = { actorChanges: [], removedActorIds: [], propChanges: [] };
  raw.camera = { shotSize: 'wide', angle: 'eye-level', movement: 'pan-right', focusEntityId: 'mara', frameCast: { startIds: [], endIds: ['mara'] } };
  const shot = normalizeDirectorNarrativeShot(raw, f.project, f.allocation, 0);
  assert.deepEqual(shot.continuity.start.actors, raw.continuity.openingActors); assert.deepEqual(shot.continuity.end, shot.continuity.start);
  assert.deepEqual(directorCameraVisibleActorIds(shot, 'start'), []); assert.deepEqual(directorCameraVisibleActorIds(shot, 'end'), ['mara']);
  assert.deepEqual(shot.characterIds, ['mara']); assert.equal(shot.action, before.story.beats[0].description); assert.deepEqual(f.project, before);
});

test('an explicitly scripted completed black fade closes the picture while unchanged physical actors and props remain authoritative', () => {
  const f = plannedFixture(), prior = f.shots.slice(0, -1), index = prior.length;
  const action = 'The camera moves closer to Mara at the shelf, then the image fades completely to black as a clock chimes.';
  f.project.story.beats[index].description = action; f.project.script = 'Preserve every original closing word and the token on the shelf.';
  prepareProductionFixtureSource(f); const before = clone(f.project), scope = directorNarrativeShotScope(f.project, f.allocation, index, prior, { correction: 'Preserve the explicit completed fade, not just dim lighting.' });
  const context = unpackDirectorNarrativePlanFacts(JSON.parse(scope.messages[1].content)), current = unpackDirectorNarrativePlanFacts(JSON.parse(scope.messages[2].content));
  assert.equal(context.authority.script, before.script); assert.deepEqual(current.startingState, prior.at(-1).continuity.end);
  assert.equal(current.currentEvent.description, action); assert.equal(current.finalShot, true); assert.equal(current.correction, 'Preserve the explicit completed fade, not just dim lighting.');
  assert.equal(Object.hasOwn(context, 'startingState'), false); assert.equal(Object.hasOwn(context, 'currentEvent'), false);
  assert.match(scope.messages[0].content, /completed fade to black ends with frameCast.endIds:\[\].*all physical actors\/props persist/);
  assert.match(scope.messages[0].content, /dim\/night lighting alone is not a completed fade/);
  assert.match(scope.messages[0].content, /Actual changed physical results must be visible before the closure/);
  assert.match(scope.schema.properties.camera.properties.frameCast.properties.endIds.description, /Later camera prose must not replace an explicit scripted fade/);
  const raw = rawShot(f, index); raw.continuity.endDelta = { actorChanges: [], removedActorIds: [], propChanges: [] };
  raw.camera = { shotSize: 'close-up', angle: 'eye-level', movement: 'slow-push-in', focusEntityId: 'mara', frameCast: { startIds: ['mara'], endIds: [] } };
  const shot = normalizeDirectorNarrativeShot(raw, f.project, f.allocation, index, prior);
  assert.deepEqual(shot.continuity.start, prior.at(-1).continuity.end); assert.deepEqual(shot.continuity.end, shot.continuity.start);
  assert.deepEqual(shot.characterIds, ['mara']); assert.deepEqual(shot.camera.frameCast.endIds, []); assert.equal(shot.action, action);
  assert.equal(shot.continuity.end.props[0].exists, true); assert.equal(shot.continuity.end.props[0].visibility, 'visible');
  assert.deepEqual(f.project, before); assert.ok(scope.inputTokens <= scope.inputBudget);
});

test('native screenplay staging keeps completed arrivals, backward steps, hand posture and closing source audio without rewriting any event', () => {
  const f = preparedFixture();
  const passages = [
    'The camera pans across the room, revealing dark blue drapes, a patterned rug, and ornate gold decor. A young man (JAMES) stands center stage, dressed in a dark navy suit and a light-colored dress shirt with a tie. He has a neutral expression, hands at his sides.',
    'A door opens, and a tall, older man (ERIK) enters. He is dressed in a tailored black suit, his face lined with years of regret. James stiffens as he recognizes his father.',
    'Perform the allocated spoken exchange in its written order.',
    "They lock eyes. A heavy silence falls between them. The camera lingers on James's face as the truth begins to unravel.",
    'The room seems to darken as the weight of the revelation settles over James. He takes a step back, his expression shifting from calm to horror.',
    "The camera slowly zooms in on James's face as he realizes the full extent of his father's deception. The room fades to black as the sound of a distant clock chimes, marking the end of their final meeting.",
  ];
  const dialogue = [[], [], [{ characterId: 'erik', text: 'You never came back.', delivery: 'softly' },
    { characterId: 'james', text: 'I had to leave.', delivery: 'quietly' }],
    [{ characterId: 'erik', text: "Your mother... she wasn't sick. She was murdered.", delivery: '' }],
    [{ characterId: 'james', text: "Why didn't you tell me?", delivery: 'whispering' },
      { characterId: 'erik', text: "Because I was afraid of what you'd do.", delivery: '' }], []];
  f.project.story.characters = [{ id: 'james', name: 'James', appearance: 'A young man wearing a dark navy suit.', referenceIds: ['actor-ref'] },
    { id: 'erik', name: 'Erik', appearance: 'An older man wearing a black suit.', referenceIds: [] }];
  f.project.story.continuity.groups[0].props = [];
  f.project.story.script = passages.map((passage, i) => passage + '\n' + dialogue[i].map(line => line.characterId.toUpperCase() + '\n' + line.text).join('\n\n')).join('\n\n');
  f.project.story.beats.forEach((beat, i) => Object.assign(beat, { description: passages[i], characterIds: i ? ['james', 'erik'] : ['james'], dialogue: clone(dialogue[i]) }));
  f.project.story.storyboard.generatedEvents = clone(f.project.story.beats);
  prepareProductionFixtureSource(f); const before = clone(f.project), shots = [], james = { id: 'james', position: 'Room center.', facing: 'Toward the front of the room.', travel: 'Still.', pose: 'Standing neutrally with both hands at his sides.' },
    erik = { id: 'erik', position: 'Inside the doorway.', facing: 'Toward James.', travel: 'Still after arriving.', pose: 'Standing with both hands at his sides.' };
  for (let index = 0; index < 6; index++) {
    const scope = directorNarrativeShotScope(f.project, f.allocation, index, shots, { contextTokens: 16384 }), data = request(scope.messages), role = scope.messages[0].content;
    assert.equal(data.confirmedNarrative.script, before.story.script); assert.equal(data.currentEvent.description, passages[index]); assert.deepEqual(data.currentEvent.dialogue, dialogue[index]);
    assert.match(role, /END is the snapshot after completion: use settled travel\/posture after a completed arrival or step/);
    assert.match(role, /Dialogue and quiet holds can settle the prior arrival/);
    assert.match(role, /A backward step follows established facing\/path, not picture-left/);
    assert.match(role, /explicitly heard current source cues belong in effects at their source timing, including a closing clock chime after a fade/);
    assert.match(role, /Exact source and human action, posture, motion and audio override defaults/);
    assert.match(scope.schema.properties.continuity.properties.endDelta.properties.actorChanges.description, /settled motion and body posture/);
    const raw = { connection: index ? 'continue' : 'cut', continuity: { groupId: f.world.id,
      openingActors: index ? [] : [clone(james)], endDelta: { actorChanges: index === 1 ? [clone(erik)] : index === 4
        ? [{ id: 'james', position: 'One step backward along the room-center path.', travel: 'Still after the step.', pose: 'Standing in horror with both hands at his sides.' }] : [],
      removedActorIds: [], propChanges: [] }, transitionReason: '' },
      camera: { shotSize: index === 5 ? 'close-up' : 'wide', angle: 'eye-level', movement: index === 5 ? 'slow-push-in' : 'static', focusEntityId: 'james',
        frameCast: { startIds: index < 2 ? ['james'] : ['james', 'erik'], endIds: index === 5 ? [] : index ? ['james', 'erik'] : ['james'] } },
      sound: { ambience: 'Quiet room tone.', effects: index === 5 ? 'A distant clock chimes as the room fades to black.' : '', music: '' } };
    shots.push(normalizeDirectorNarrativeShot(raw, f.project, f.allocation, index, shots));
  }
  assert.match(shots[0].continuity.start.actors[0].pose, /hands at his sides/);
  assert.equal(shots[2].continuity.start.actors.find(actor => actor.id === 'erik').travel, 'Still after arriving.');
  assert.deepEqual(shots[2].continuity.end, shots[2].continuity.start);
  assert.equal(shots[4].continuity.end.actors[0].position, 'One step backward along the room-center path.');
  assert.deepEqual(shots[5].continuity.end, shots[5].continuity.start, 'a camera-only closing does not add the native prior center-return defect');
  assert.match(shots[5].sound.effects, /clock chimes/); assert.match(shots[5].prompt, /Sound effects: A distant clock chimes/);
  assert.deepEqual(f.project, before);
});

test('settled endpoint guidance preserves explicit ongoing authored motion and full manual audio direction', () => {
  const f = preparedFixture();
  f.project.idea = 'Keep her walking beyond the visible endpoint without stopping. The distant bell continues after the cut; no music.';
  f.project.story.beats[0].description = 'Mara walks past the table and keeps moving toward the shelf.';
  prepareProductionFixtureSource(f); const before = clone(f.project), scope = directorNarrativeShotScope(f.project, f.allocation, 0), data = request(scope.messages), raw = rawShot(f, 0);
  raw.continuity.endDelta.actorChanges[0].travel = 'Continuing toward the shelf.';
  raw.sound = { ambience: 'Quiet room tone.', effects: 'A distant bell continues after the cut.', music: '' };
  const shot = normalizeDirectorNarrativeShot(raw, f.project, f.allocation, 0);
  assert.equal(data.authority.idea, before.idea); assert.equal(data.currentEvent.description, before.story.beats[0].description);
  assert.match(scope.messages[0].content, /retain movement explicitly continuing in the source/);
  assert.equal(shot.continuity.end.actors[0].travel, raw.continuity.endDelta.actorChanges[0].travel);
  assert.deepEqual(shot.sound, raw.sound); assert.deepEqual(f.project, before); assert.ok(scope.inputTokens <= scope.inputBudget);
});

const physicalOnly = raw => Object.fromEntries(['connection', 'continuity', 'sound'].map(key => [key, clone(raw[key])]));

test('physical first/new-set resolves complete states before exact camera enums and prevents the native future-actor START defect', () => {
  const f = preparedFixture();
  f.project.story.characters.push({ id: 'jo', name: 'Jo', appearance: 'One woman in a blue coat.', referenceIds: [] });
  f.project.story.beats[0].characterIds.push('jo');
  const raw = physicalOnly(rawShot(f, 0)), before = clone(f.project), physicalSchema = directorNarrativePhysicalSchema(f.project, f.allocation, 0);
  assert.deepEqual(Object.keys(physicalSchema.properties), ['connection', 'continuity', 'sound']);
  assert.ok(physicalSchema.properties.continuity.properties.endDelta.properties.actorChanges.items.required.includes('travel'));
  const incomplete = clone(raw); delete incomplete.continuity.endDelta.actorChanges[0].travel;
  assert.throws(() => normalizeDirectorNarrativePhysical(incomplete, f.project, f.allocation, 0), { code: 'invalid-ai-output' });
  const physical = normalizeDirectorNarrativePhysical(raw, f.project, f.allocation, 0);
  assert.deepEqual(physical.continuity.start.actors.map(actor => actor.id), ['mara']);
  const cameraSchema = directorNarrativeCameraSchema(f.project, f.allocation, 0, physical), frame = cameraSchema.properties.camera.properties.frameCast.properties;
  const cameraData = request(directorNarrativeCameraScope(f.project, f.allocation, 0, physical).messages);
  assert.deepEqual(cameraData.startingState, physical.continuity.start);
  assert.deepEqual(cameraData.cameraCompositionContext.carriedStartActorIds, ['mara']);
  assert.equal(Object.hasOwn(cameraData, 'openingActorsRequired'), false);
  assert.deepEqual(cameraData.physicalStage.continuity.start, cameraData.startingState);
  assert.deepEqual(Object.keys(cameraSchema.properties), ['camera']);
  assert.deepEqual(frame.startIds.items.enum, ['mara']); assert.deepEqual(frame.endIds.items.enum, ['mara']);
  assert.deepEqual(cameraSchema.properties.camera.properties.focusEntityId.enum, ['', 'mara', 'room']);
  const wrong = { camera: clone(rawShot(f, 0).camera) }; wrong.camera.frameCast.startIds.push('jo');
  assert.throws(() => normalizeDirectorNarrativeCamera(wrong, physical, f.project, f.allocation, 0), { code: 'invalid-ai-output' });
  wrong.camera.frameCast.startIds = ['mara']; wrong.camera.frameCast.endIds = ['jo'];
  assert.throws(() => normalizeDirectorNarrativeCamera(wrong, physical, f.project, f.allocation, 0), { code: 'invalid-ai-output' });
  const shot = normalizeDirectorNarrativeCamera({ camera: rawShot(f, 0).camera }, physical, f.project, f.allocation, 0);
  assert.equal(shot.action, f.project.story.beats[0].description); assert.equal(shot.duration, f.allocation.shots[0].duration);
  assert.deepEqual(shot.continuity.start, physical.continuity.start); assert.deepEqual(shot.continuity.end, physical.continuity.end);
  assert.deepEqual(f.project, before);
});

test('inherited actors allow partial changes but a true entrant is complete before its END-only camera choice', () => {
  const f = preparedFixture(), firstPhysical = normalizeDirectorNarrativePhysical(physicalOnly(rawShot(f, 0)), f.project, f.allocation, 0);
  const first = normalizeDirectorNarrativeCamera({ camera: rawShot(f, 0).camera }, firstPhysical, f.project, f.allocation, 0);
  f.project.story.characters.push({ id: 'jo', name: 'Jo', appearance: 'One woman in a blue coat.', referenceIds: [] });
  f.project.story.beats[1].characterIds.push('jo');
  const raw = physicalOnly(rawShot(f, 1)); raw.continuity.endDelta.actorChanges = [{ id: 'mara', pose: 'Holding the token.' },
    { id: 'jo', position: 'At the doorway.', facing: 'Toward Mara.', travel: 'stationary', pose: 'Standing with empty hands.' }];
  const scope = directorNarrativePhysicalScope(f.project, f.allocation, 1, [first]), branches = scope.schema.properties.continuity.properties.endDelta.properties.actorChanges.items.oneOf;
  assert.deepEqual(branches[0].properties.id.enum, ['mara']); assert.deepEqual(branches[0].required, ['id']);
  assert.deepEqual(branches[1].properties.id.enum, ['jo']); assert.ok(branches[1].required.includes('travel'));
  const incomplete = clone(raw); delete incomplete.continuity.endDelta.actorChanges[1].travel;
  assert.throws(() => normalizeDirectorNarrativePhysical(incomplete, f.project, f.allocation, 1, [first]), { code: 'invalid-ai-output' });
  const physical = normalizeDirectorNarrativePhysical(raw, f.project, f.allocation, 1, [first]), before = clone(physical);
  assert.deepEqual(physical.continuity.start, first.continuity.end);
  const cameraScope = directorNarrativeCameraScope(f.project, f.allocation, 1, physical, [first]), frame = cameraScope.schema.properties.camera.properties.frameCast.properties;
  assert.deepEqual(frame.startIds.items.enum, ['mara']); assert.deepEqual(frame.endIds.items.enum, ['mara', 'jo']);
  assert.deepEqual(request(cameraScope.messages).physicalStage, physical);
  const camera = clone(rawShot(f, 1).camera); camera.frameCast.endIds.push('jo');
  const second = normalizeDirectorNarrativeCamera({ camera }, physical, f.project, f.allocation, 1, [first]);
  assert.deepEqual(second.continuity.start, first.continuity.end); assert.deepEqual(second.characterIds, ['mara', 'jo']);
  const altered = clone(camera); altered.frameCast.startIds.push('jo');
  assert.throws(() => normalizeDirectorNarrativeCamera({ camera: altered }, physical, f.project, f.allocation, 1, [first]), { code: 'invalid-ai-output' });
  assert.throws(() => normalizeDirectorNarrativeCamera({ camera, continuity: {} }, physical, f.project, f.allocation, 1, [first]), { code: 'invalid-ai-output' });
  assert.deepEqual(physical, before);
});

test('empty physical openings, actual entry, composition crops and fade remain distinct in two-stage compilation', () => {
  const f = preparedFixture(), raw = physicalOnly(rawShot(f, 0)); raw.continuity.openingActors = [];
  const physical = normalizeDirectorNarrativePhysical(raw, f.project, f.allocation, 0), schema = directorNarrativeCameraSchema(f.project, f.allocation, 0, physical);
  assert.equal(schema.properties.camera.properties.frameCast.properties.startIds.maxItems, 0);
  assert.deepEqual(schema.properties.camera.properties.frameCast.properties.endIds.items.enum, ['mara']);
  const camera = clone(rawShot(f, 0).camera); camera.frameCast = { startIds: [], endIds: ['mara'] };
  const entry = normalizeDirectorNarrativeCamera({ camera }, physical, f.project, f.allocation, 0);
  assert.deepEqual(entry.continuity.start.actors, []); assert.deepEqual(entry.continuity.end.actors.map(actor => actor.id), ['mara']);
  camera.frameCast.endIds = [];
  const black = normalizeDirectorNarrativeCamera({ camera }, physical, f.project, f.allocation, 0);
  assert.deepEqual(black.continuity.end, entry.continuity.end); assert.deepEqual(black.camera.frameCast.endIds, []);
  const wrongSlot = clone(physical); wrongSlot.shotId = f.allocation.shots[1].id;
  assert.throws(() => directorNarrativeCameraSchema(f.project, f.allocation, 0, wrongSlot), /exact allocated physical stage/);
});

test('setting-only opening and ending compile with an empty ledger and preserve it across continuation', () => {
  const f = preparedFixture();
  f.project.story.continuity.groups[0].props = [];
  const raw = physicalOnly(rawShot(f, 0));
  raw.continuity.openingActors = [];
  raw.continuity.endDelta = { actorChanges: [], removedActorIds: [], propChanges: [] };
  const camera = { ...rawShot(f, 0).camera, focusEntityId: 'room', frameCast: { startIds: [], endIds: [] } };
  const firstPhysical = normalizeDirectorNarrativePhysical(raw, f.project, f.allocation, 0);
  const first = normalizeDirectorNarrativeCamera({ camera }, firstPhysical, f.project, f.allocation, 0);
  assert.deepEqual(first.continuity.start, { actors: [], props: [] });
  assert.deepEqual(first.continuity.end, first.continuity.start);
  assert.equal(first.startState, 'Prepared setting as established by the scene layout.');
  assert.equal(first.endState, first.startState);
  assert.equal(first.action, f.project.story.beats[0].description, 'compilation retains source authority for the independent semantic checkpoint');
  const nextRaw = { ...clone(raw), connection: 'continue' };
  const nextPhysical = normalizeDirectorNarrativePhysical(nextRaw, f.project, f.allocation, 1, [first]);
  const next = normalizeDirectorNarrativeCamera({ camera }, nextPhysical, f.project, f.allocation, 1, [first]);
  assert.deepEqual(next.continuity.start, first.continuity.end);
  assert.deepEqual(next.continuity.end, first.continuity.end);
  assert.deepEqual(next.characterIds, []);
});

test('two native stages preserve full source/manual authority and all six exact endpoints within bounded 8K scopes', t => {
  const f = preparedFixture(), shots = [], budgets = [];
  f.project.idea = 'Preserve this complete human idea: 廊下で静かに進む.';
  f.project.comments = [{ id: 'human', status: 'pending', text: 'Keep every exact source utterance and this entire authored comment.' }];
  f.project.story.beats[0].dialogue = [{ characterId: 'mara', text: 'I will move it.', delivery: 'Quietly.' }];
  for (let index = 0; index < f.allocation.shots.length; index++) {
    const raw = rawShot(f, index), physicalScope = directorNarrativePhysicalScope(f.project, f.allocation, index, shots), p = request(physicalScope.messages);
    assert.equal(p.authority.idea, f.project.idea); assert.deepEqual(p.authority.comments, f.project.comments); assert.equal(p.confirmedNarrative.script, f.project.story.script);
    assert.deepEqual(p.currentEvent, f.project.story.beats[index]);
    const physical = normalizeDirectorNarrativePhysical(physicalOnly(raw), f.project, f.allocation, index, shots);
    const cameraScope = directorNarrativeCameraScope(f.project, f.allocation, index, physical, shots), c = request(cameraScope.messages);
    assert.equal(c.authority.idea, f.project.idea); assert.equal(c.confirmedNarrative.script, f.project.story.script);
    assert.deepEqual(c.currentEvent, f.project.story.beats[index]); assert.deepEqual(c.physicalStage.continuity, physical.continuity);
    assert.equal(cameraScope.schema.properties.continuity, undefined); assert.equal(physicalScope.schema.properties.camera, undefined);
    for (const [phase, scope] of [['physical', physicalScope], ['camera', cameraScope]]) {
      assert.ok(scope.inputTokens <= scope.inputBudget); budgets.push({ shot: index + 1, phase, input: scope.inputTokens, budget: scope.inputBudget });
    }
    shots.push(normalizeDirectorNarrativeCamera({ camera: raw.camera }, physical, f.project, f.allocation, index, shots));
    if (index) assert.deepEqual(shots[index].continuity.start, shots[index - 1].continuity.end);
    assert.equal(shots[index].action, f.project.story.beats[index].description); assert.deepEqual(shots[index].dialogue, f.project.story.beats[index].dialogue || []);
  }
  assert.equal(shots.reduce((sum, shot) => sum + shot.duration, 0), 60);
  t.diagnostic('Two-stage 8K complete authority budgets: ' + JSON.stringify(budgets));
  const huge = clone(f.project); huge.idea = 'Entire authored material. '.repeat(2200);
  assert.throws(() => directorNarrativePhysicalScope(huge, f.allocation, 0), { code: 'director_narrative_plan_context_too_large' });
  const physical = normalizeDirectorNarrativePhysical(physicalOnly(rawShot(f, 0)), f.project, f.allocation, 0);
  assert.throws(() => directorNarrativeCameraScope(huge, f.allocation, 0, physical), { code: 'director_narrative_plan_context_too_large' });
});

test('camera-only transport retains exact source movement binding while human camera overrides retain their full authority', () => {
  const f = sourceCameraFixture(), raw = physicalOnly(rawShot(f, 0)); raw.continuity.endDelta = { actorChanges: [], removedActorIds: [], propChanges: [] };
  const physical = normalizeDirectorNarrativePhysical(raw, f.project, f.allocation, 0), scope = directorNarrativeCameraScope(f.project, f.allocation, 0, physical);
  assert.equal(scope.schema.properties.camera.properties.movement.const, 'slow-push-in');
  assert.equal(request(scope.messages).sourceCameraMovement.evidence, f.project.story.beats[0].description);
  const wrong = { camera: { ...rawShot(f, 0).camera, movement: 'slow-pull-out' } };
  assert.throws(() => normalizeDirectorNarrativeCamera(wrong, physical, f.project, f.allocation, 0), { code: 'invalid-ai-output' });
  f.project.style = 'Use a human-authored static camera throughout.';
  const humanScope = directorNarrativeCameraScope(f.project, f.allocation, 0, physical);
  assert.equal(humanScope.schema.properties.camera.properties.movement.const, undefined);
  assert.equal(request(humanScope.messages).authority.style, f.project.style);
});

test('same-set physical continuation is the default choice while explicit source/human cuts remain supported', () => {
  const f = preparedFixture(), first = normalizeDirectorNarrativeShot(rawShot(f, 0), f.project, f.allocation, 0);
  const initial = directorNarrativePhysicalSchema(f.project, f.allocation, 0);
  assert.deepEqual(initial.properties.connection.enum, ['cut']);
  const continuation = directorNarrativePhysicalScope(f.project, f.allocation, 1, [first]);
  assert.deepEqual(continuation.schema.properties.connection.enum, ['continue', 'cut']);
  assert.match(continuation.messages[0].content, /default to continue and carry the actual previous image endpoint/);
  f.project.style = 'Cut to an intentional new view at this source event.';
  const manual = directorNarrativePhysicalScope(f.project, f.allocation, 1, [first]);
  assert.equal(request(manual.messages).authority.style, f.project.style); assert.ok(manual.schema.properties.connection.enum.includes('cut'));
  const raw = physicalOnly(rawShot(f, 1)); raw.connection = 'cut';
  assert.equal(normalizeDirectorNarrativePhysical(raw, f.project, f.allocation, 1, [first]).connection, 'cut');
  const changedSet = clone(f.project), group = clone(changedSet.story.continuity.groups[0]); group.id = 'next_set';
  changedSet.story.continuity.groups.push(group); changedSet.story.beats[1].groupId = group.id;
  assert.deepEqual(directorNarrativePhysicalSchema(changedSet, f.allocation, 1, [first]).properties.connection.enum, ['cut']);
});

test('a missing dialogue participant repairs from its first assigned source event with exact fallible contracts and findings', () => {
  const f = plannedFixture();
  f.project.story.characters.push({ id: 'jo', name: 'Jo', appearance: 'One older person.', referenceIds: [] });
  f.project.story.beats[1].characterIds.push('jo');
  f.project.story.beats[1].description = 'Jo enters the room while Mara remains at the table.';
  f.project.story.beats[2].characterIds.push('jo'); f.project.story.beats[2].dialogue = [{ characterId: 'jo', text: 'I am here.', delivery: 'Softly.' }];
  f.plan.shots[2].dialogue = clone(f.project.story.beats[2].dialogue);
  f.plan.review = directorNarrativePlanReview(f.project, f.plan, f.allocation);
  assert.equal(f.plan.review.status, 'needs_changes');
  const before = clone(f), repair = directorNarrativePlanRepair(f.project, f.plan, f.allocation);
  assert.equal(repair.startIndex, 1); assert.equal(repair.firstAffectedShotId, f.allocation.shots[1].id);
  assert.deepEqual(repair.sourceParticipants, [{ characterId: 'jo', firstEventId: f.allocation.shots[1].beatId, firstShotId: f.allocation.shots[1].id }]);
  assert.deepEqual(repair.findings, f.plan.review.issues.filter(issue => issue.severity === 'error'));
  assert.deepEqual(repair.failedContracts, f.plan.shots.slice(1));
  const automaticRepair = { source: repair.source, findings: repair.findings, firstAffectedShotId: repair.firstAffectedShotId,
    sourceParticipants: repair.sourceParticipants, failedContract: repair.failedContracts[0] };
  const scope = directorNarrativePhysicalScope(f.project, f.allocation, 1, f.plan.shots.slice(0, 1), { contextTokens: 16384, automaticRepair, correction: 'Return all required state fields.' });
  const data = request(scope.messages);
  assert.deepEqual(data.automaticRepair, automaticRepair); assert.equal(data.correction, 'Return all required state fields.');
  assert.equal(data.confirmedNarrative.script, f.project.story.script); assert.deepEqual(data.currentEvent, f.project.story.beats[1]);
  assert.match(scope.messages[0].content, /rejected automatic staging.*not new human direction/);
  assert.match(scope.messages[0].content, /never relabel an authored speaker as narration/);
  assert.deepEqual(f, before);
  assert.equal(directorNarrativePlanRepair(f.project, { ...f.plan, review: { status: 'passed' } }, f.allocation), undefined);
});

test('normal narrative direction consumes a separately accepted complete source schedule with no output timing maps', () => {
  const f = preparedFixture(), before = clone(f.project);
  assert.throws(() => productionDirectionScope(f.project, f.allocation, 0), /Allocate.*complete source timing/);
  const scope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { contextTokens: 8192 });
  assert.ok(scope.maxTokens >= 1024); assert.equal(scope.schema.properties.windows.minItems, 4);
  assert.ok(scope.schema.properties.openingPlacements);
  const schedule = acceptedSchedule(f.project, f.allocation, 0), detail = productionDirectionScope(f.project, f.allocation, 0, [], { schedule });
  assert.ok(detail.maxTokens >= 1536); assert.equal(detail.schema.properties.sourceWindows, undefined);
  assert.equal(detail.schema.properties.dialogueWindows, undefined);
  assert.equal(detail.schema.properties.connection, undefined); assert.equal(detail.schema.properties.openingPlacements, undefined);
  assert.equal(detail.schema.properties.windows.items.properties.propChanges, undefined);
  assert.equal(detail.schema.properties.windows.items.properties.actors, undefined);
  const scheduleInput = request(scope.messages), detailInput = request(detail.messages);
  assert.deepEqual(detailInput.CURRENT.fixedSchedule.windows, schedule.windows);
  for (const key of ['sourceAction', 'sourcePassage', 'startingState', 'dialogue', 'sourceCues'])
    assert.deepEqual(detailInput.CURRENT[key], scheduleInput.CURRENT[key]);
  assert.deepEqual(detailInput.completeContext.authority, scheduleInput.completeContext.authority);
  assert.equal(detailInput.completeContext.confirmedNarrative, undefined);
  assert.equal(detailInput.CURRENT.sourcePassage, f.project.story.storyboard.sourceRanges[0].sourceText);
  const shot = productionNormalizeDirection(directorTimelineFixture(detail), f.project, f.allocation, 0, [], { schedule });
  assert.deepEqual(shot.timeline.segments.map(segment => segment.sourceCues), schedule.windows.map(window => window.sourceCues));
  assert.deepEqual(shot.timeline.segments.map(segment => segment.dialogue), schedule.windows.map(window => window.dialogue));
  assert.equal(directorTimelineCurrent(shot), true); assert.deepEqual(f.project, before);
  const stateOverride = directorTimelineFixture(detail);
  stateOverride.windows[3].actors = { mara: { performance: 'Invents a different action.', placementChanges: { presence: 'in-scene', ...states()[1].actors[0] } } };
  assert.throws(() => productionNormalizeDirection(stateOverride, f.project, f.allocation, 0, [], { schedule }), { code: 'invalid-ai-output' });
  assert.deepEqual(shot.continuity.end.actors, schedule.windows.at(-1).actors.mara.presence === 'in-scene'
    ? [{ id: 'mara', ...Object.fromEntries(['position', 'facing', 'travel', 'pose'].map(key => [key, schedule.windows.at(-1).actors.mara[key]])) }] : []);
  const edited = clone(f.project); edited.comments = [{ id: 'manual-comment', shotId: '', text: 'Preserve my exact new direction.', status: 'pending' }];
  assert.throws(() => productionDirectionScope(edited, f.allocation, 0, [], { schedule }), /complete current source/);
});

test('joint physical authoring copies exact action and custody through creative picture rendering without granting another actor writer', () => {
  const f = preparedFixture();
  const firstScope = directorNarrativeDirectionScope(f.project, f.allocation, 0);
  const first = normalizeDirectorNarrativeDirection(timedRaw(firstScope, states()[1]), f.project, f.allocation, 0);
  const previous = [first], before = clone({ project: f.project, first });
  const scope = directorNarrativeScheduleScope(f.project, f.allocation, 1, previous, { contextTokens: 16384 });
  const performances = ['Mara extends her right hand toward the token on the table.',
    'Mara lifts the token from the table into her right hand.',
    'Mara keeps the token in her right hand while standing beside the table.',
    'Mara settles with the token held in her right hand.'];
  const opening = { presence: 'in-scene', ...clone(states()[1].actors[0]) }; delete opening.id;
  const held = { presence: 'in-scene', ...clone(states()[2].actors[0]) }; delete held.id;
  // Explicitly authored transport links the action and its actual physical
  // consequence in the same response. This is not native/pixel quality proof.
  const raw = directorTimelineScheduleFixture(scope, {
    windowActors: [{ mara: { ...opening, pose: 'Standing with her right hand extended toward the token.' } },
      { mara: held }, { mara: held }, { mara: held }],
    windowPerformances: performances.map(performance => ({ mara: performance })),
    windowPropChanges: [{}, { token: { ...clone(states()[2].props[0]) } }, {}, {}],
  }); delete raw.windows[1].propChanges.token.id;
  const requiredActorFields = ['performance', 'presence', 'position', 'facing', 'travel', 'pose'];
  assert.deepEqual(scope.schema.properties.windows.items.properties.actors.properties.mara.required, requiredActorFields);
  for (const field of requiredActorFields) {
    const missing = clone(raw); delete missing.windows[1].actors.mara[field];
    assert.throws(() => normalizeDirectorNarrativeSchedule(missing, f.project, f.allocation, 1, previous), { code: 'invalid-ai-output' });
  }
  const schedule = normalizeDirectorNarrativeSchedule(raw, f.project, f.allocation, 1, previous);
  assert.deepEqual(schedule.windows.map(window => window.performances.mara), performances);
  assert.ok(schedule.windows.every(window => !Object.hasOwn(window.actors.mara, 'performance')));
  const cameraScope = productionDirectionScope(f.project, f.allocation, 1, previous, { schedule, contextTokens: 16384 });
  assert.deepEqual(Object.keys(cameraScope.schema.properties.windows.items.properties), ['camera', 'sound']);
  const cameraSchema = cameraScope.schema.properties.windows.items.properties.camera;
  assert.equal(Object.keys(cameraSchema.properties)[0], 'viewInstruction');
  assert.equal(cameraSchema.required[0], 'viewInstruction');
  assert.equal(cameraSchema.properties.viewInstruction.maxLength, 120);
  assert.equal(cameraSchema.required.includes('viewInstruction'), true);
  assert.match(cameraScope.messages[0].content, /^First describe each window's source-prescribed visible content and change/);
  assert.deepEqual(request(cameraScope.messages).CURRENT.fixedSchedule.windows, schedule.windows);
  const cameraRaw = directorTimelineFixture(cameraScope), shot = productionNormalizeDirection(cameraRaw, f.project, f.allocation, 1, previous, { schedule });
  assert.ok(cameraRaw.windows.every(window => Object.hasOwn(window.camera, 'viewInstruction')));
  assert.deepEqual(shot.timeline.segments.map(segment => segment.camera.direction), cameraRaw.windows.map(window => window.camera.viewInstruction));
  for (const window of cameraRaw.windows) assert.ok(shot.prompt.includes(window.camera.viewInstruction),
    'The complete compiled narrative shot prompt preserves the observable picture clause.');
  assert.deepEqual(shot.timeline.segments.map(segment => segment.actors.mara.action), performances);
  assert.deepEqual(shot.timeline.segments.map(segment => segment.actors.mara.endState), schedule.windows.map(window => window.actors.mara));
  assert.deepEqual(shot.continuity.start, first.continuity.end);
  assert.deepEqual(shot.continuity.end, states()[2]);
  assert.equal(shot.timeline.segments[1].propChanges.token.ownerId, 'mara');
  const invented = clone(cameraRaw); invented.windows[1].actors = { mara: { performance: 'Mara drops the token.' } };
  assert.throws(() => productionNormalizeDirection(invented, f.project, f.allocation, 1, previous, { schedule }), { code: 'invalid-ai-output' });
  const caption = clone(cameraRaw); caption.windows[1].camera.viewInstruction = 'Mara drops the token while the camera watches.';
  const contradictory = productionNormalizeDirection(caption, f.project, f.allocation, 1, previous, { schedule });
  assert.deepEqual(contradictory.continuity, shot.continuity, 'Picture prose cannot rewrite the fixed physical ledger.');
  assert.equal(contradictory.timeline.segments[1].camera.direction, caption.windows[1].camera.viewInstruction);
  assert.equal(contradictory.semanticReview, undefined, 'A parsed picture clause never grants semantic approval.');
  const critique = directorPlanSemanticReviewCheckpointScope(f.project, { shots: [first, contradictory] }, f.allocation, 1, { contextTokens: 16384 });
  const critiqueData = unpackDirectorPlanSemanticReviewFacts(JSON.parse(critique.messages[1].content));
  assert.equal(critiqueData.completeShotDirections[0].timedDirection.segments[1].camera.direction, caption.windows[1].camera.viewInstruction,
    'The independent critic receives conflicting picture prose intact rather than silently accepting or deleting it.');
  assert.equal(shot.action, before.project.story.beats[1].description);
  assert.deepEqual({ project: f.project, first }, before);
});

test('physical camera rendering preserves exact source and human camera prose outside the generated camera response', () => {
  const source = 'The camera slowly zooms toward Mara at the doorway. Keep the red doorway at the frame edge.';
  for (const human of [false, true]) {
    const f = sourceCameraFixture(source);
    if (human) {
      f.project.style = 'Human camera direction: keep the full doorway visible.\n Exact final framing mark Ω.';
      f.project.comments = [{ id: 'human-camera', shotId: f.allocation.shots[0].id, status: 'pending',
        text: 'Keep this complete camera instruction: near wall left, doorway right.\n 最後の構図 Ω.' }];
    }
    const before = clone(f.project), schedule = acceptedSchedule(f.project, f.allocation, 0, [], { contextTokens: 16384 });
    const scope = productionDirectionScope(f.project, f.allocation, 0, [], { schedule, contextTokens: 16384 }), payload = request(scope.messages);
    const camera = scope.schema.properties.windows.items.properties.camera;
    assert.equal(camera.properties.viewInstruction.maxLength, 120);
    assert.equal(camera.required.includes('viewInstruction'), true);
    assert.equal(payload.CURRENT.sourceAction, source);
    assert.equal(payload.CURRENT.sourcePassage, before.story.storyboard.sourceRanges[0].sourceText);
    assert.equal(payload.completeContext.authority.style, before.style);
    assert.deepEqual(payload.completeContext.authority.comments, before.comments);
    if (human) assert.equal(payload.CURRENT.sourceCues, undefined, 'A pending authored comment retains the complete source rather than compiled automatic cue authority.');
    else assert.equal(payload.CURRENT.sourceCues.map(cue => cue.text).join(''), source);
    const shot = productionNormalizeDirection(directorTimelineFixture(scope), f.project, f.allocation, 0, [], { schedule, contextTokens: 16384 });
    assert.equal(shot.action, source);
    if (!human) assert.equal(shot.timeline.sourceCues.map(cue => cue.text).join(''), source);
    assert.ok(shot.timeline.segments.every(segment => segment.camera.direction === 'Frame the current timed scene.'));
    assert.deepEqual(f.project, before, 'Supplemental picture prose never edits literal source or authored camera instructions.');
  }
});

test('source-only timing retains the original joint direction response instead of using physical-schedule actor output', () => {
  const source = 'The traveler walks to the window.';
  const input = { duration: 10, characterIds: ['traveler'], locationId: 'room', inheritedStart: true,
    startingState: { actors: [{ id: 'traveler', position: 'Beside the doorway.', facing: 'Toward the window.', travel: 'Stopped.', pose: 'Standing with empty hands.' }], props: [] },
    dialogue: [], sourceAction: source, sourcePassage: source,
    sourceCues: [{ index: 0, startOffset: 0, endOffset: source.length, text: source }] };
  const before = clone(input), context = { humanAuthority: { script: 'Keep this exact authored direction Ω.' } };
  const scheduleScope = directorShotScheduleScope(input, { context });
  assert.equal(scheduleScope.maxTokens, 600); assert.equal(scheduleScope.schema.properties.windows, undefined);
  const schedule = normalizeDirectorShotSchedule(directorTimelineScheduleFixture(scheduleScope), input, { context });
  assert.ok(schedule.windows.every(window => !Object.hasOwn(window, 'actors') && !Object.hasOwn(window, 'performances')));
  const schema = directorShotTimelineSchema(input, { schedule, context }), messages = directorShotTimelineMessages(input, { schedule, context });
  assert.deepEqual(schema.properties.windows.items.properties.actors.properties.traveler.required, ['performance', 'placementChanges']);
  assert.ok(schema.properties.windows.items.properties.camera.properties.viewInstruction);
  assert.equal(schema.properties.windows.items.properties.camera.required.includes('viewInstruction'), true);
  const endActors = [{ id: 'traveler', position: 'Beside the window.', facing: 'Through the window.', travel: 'Stopped.', pose: 'Standing with empty hands.' }];
  const raw = directorTimelineFixture({ schema, messages }, { endActors }), directed = normalizeDirectorShotTimeline(raw, input, { schedule, context });
  assert.equal(directed.timeline.segments[0].actors.traveler.action, raw.windows[0].actors.traveler.performance);
  assert.deepEqual(directed.timeline.segments.map(segment => segment.camera.direction), raw.windows.map(window => window.camera.viewInstruction));
  assert.deepEqual(directed.continuity.end.actors, endActors);
  const missing = clone(raw); delete missing.windows[1].actors.traveler.performance;
  assert.throws(() => normalizeDirectorShotTimeline(missing, input, { schedule, context }), /complete timed performance/);
  const missingCamera = clone(raw); delete missingCamera.windows[1].camera.viewInstruction;
  assert.throws(() => normalizeDirectorShotTimeline(missingCamera, input, { schedule, context }), { code: 'director_shot_timeline_invalid_output' });
  assert.deepEqual(input, before);
});

test('expanded production keeps exact action and speech independent of storage ordering while human changes retain complete authority', () => {
  const f = fixture(); f.project.targetSeconds = 10; f.project.style = '';
  f.project.references.forEach(reference => { reference.description = ''; });
  const script = 'Mara stops beside the table.\n\nMARA\nWhy?\n\nMara steps back.';
  f.project.story.script = script; f.project.story.endingPrompt = 'Mara stands one step back from the table.';
  const allocation = directorNarrativePlanAllocation(f.project), slot = allocation.shots[0];
  const event = normalizeDirectorNarrativeEvent({ events: [{ id: slot.beatId, title: 'The question', cause: 'Mara is beside the table.', result: 'Mara is one step back.',
    description: 'Mara stops beside the table.\n\nMara steps back.', dialogue: [{ characterId: 'mara', text: 'Why?', delivery: '' }],
    characterIds: ['mara'], locationId: 'room' }] }, f.project, allocation, 0);
  f.project.story = normalizeDirectorNarrativeStoryboard({ events: [event] }, f.project, allocation);
  const [task] = directorNarrativeWorldTasks(f.project.story), world = normalizeDirectorNarrativeWorld({ ...worldGeometry(f.project.story, task), initialActors: { mara: { presence: 'in-scene', position: 'Beside the table.', facing: 'Toward the doorway.', travel: 'Stopped.', pose: 'Standing with empty hands.', sourceCueId: sourceCueId(f.project.story, 'Mara stops beside the table.') } }, props: [] }, f.project.story, task);
  f.project.story = applyDirectorNarrativeWorlds(f.project.story, [world]);
  const scope = directorNarrativeScheduleScope(f.project, allocation, 0), data = request(scope.messages);
  assert.equal(data.CURRENT.sourceSequence, undefined);
  assert.equal(data.CURRENT.sourceCues.map(cue => cue.text).join(''), event.description);
  assert.deepEqual(data.CURRENT.dialogue, [{ index: 0, characterId: 'mara', text: 'Why?', delivery: '' }]);
  assert.equal(data.CURRENT.compiledSourceTiming, undefined);
  const prepared = directorTimelineScheduleFixture(scope);
  prepared.sourceWindows = { 0: 0, 1: 2 }; prepared.dialogueWindows = { 0: 1 };
  const schedule = normalizeDirectorNarrativeSchedule(prepared, f.project, allocation, 0);
  const detail = productionDirectionScope(f.project, allocation, 0, [], { schedule });
  const shot = productionNormalizeDirection(directorTimelineFixture(detail), f.project, allocation, 0, [], { schedule });
  assert.equal(shot.timeline.segments[1].sourceSequence, undefined);
  assert.equal(shot.timeline.segments[1].dialogue[0].text, 'Why?');
  assert.equal(shot.timeline.segments[2].sourceCues[0].text.trim(), 'Mara steps back.');
  assert.equal(shot.action, event.description); assert.equal(f.project.story.script, script);
  const authored = clone(f.project); authored.script = 'At 7 seconds, Mara asks "Why?".\nKeep this complete authored timing and final line.';
  const authoredScope = directorNarrativeScheduleScope(authored, allocation, 0), authoredRequest = request(authoredScope.messages);
  assert.equal(authoredRequest.CURRENT.compiledSourceTiming, undefined, 'human script retains the existing writer timing path');
  assert.deepEqual(authoredScope.schema.properties.dialogueWindows.properties[0].enum, [0, 1, 2, 3]);
  assert.equal(authoredRequest.completeContext.authority.script, authored.script);
  for (const field of ['idea', 'style']) {
    const directed = clone(f.project); directed[field] = 'Hold the opening until 8 seconds.\nKeep the exact authored final line.';
    const directedScope = directorNarrativeScheduleScope(directed, allocation, 0), directedRequest = request(directedScope.messages);
    assert.equal(directedRequest.CURRENT.compiledSourceTiming, undefined, 'human ' + field + ' retains writer timing without keyword detection');
    assert.deepEqual(directedScope.schema.properties.dialogueWindows.properties[0].enum, [0, 1, 2, 3]);
    assert.equal(directedRequest.completeContext.authority[field], directed[field]);
  }
  const referenceDirected = clone(f.project); referenceDirected.references[0].description = 'Keep the first view still for 8 seconds.\nExact reference direction.';
  const referenceScope = directorNarrativeScheduleScope(referenceDirected, allocation, 0), referenceRequest = request(referenceScope.messages);
  assert.equal(referenceRequest.CURRENT.compiledSourceTiming, undefined);
  assert.deepEqual(referenceScope.schema.properties.dialogueWindows.properties[0].enum, [0, 1, 2, 3]);
  assert.deepEqual(referenceRequest.completeContext.authority.references, referenceDirected.references);
  const manualStory = clone(f.project); manualStory.story.manualStoryEdit = true;
  assert.equal(request(directorNarrativeScheduleScope(manualStory, allocation, 0).messages).CURRENT.compiledSourceTiming, undefined);
  const manual = clone(f.project); manual.story.beats[0].description += ' My exact new authored movement.';
  const manualScope = directorNarrativeScheduleScope(manual, allocation, 0), manualRequest = request(manualScope.messages);
  assert.equal(manualRequest.CURRENT.sourceSequence, undefined);
  assert.equal(manualRequest.CURRENT.compiledSourceTiming, undefined);
  assert.equal(manualRequest.CURRENT.sourceAction, manual.story.beats[0].description);
  assert.deepEqual(manualRequest.completeContext.humanEventDirections.events[0], manual.story.beats[0]);
});

test('silent expanded animal and inanimate sources retain complete cues with creative timing and no invented speech', () => {
  for (const animal of [true, false]) {
    const f = fixture(); f.project.targetSeconds = 10; f.project.style = '';
    f.project.references.forEach((reference, index) => { reference.description = ''; reference.label = index ? '' : 'source-image.png'; });
    const script = animal ? 'A dog sits on a wooden sled in the snow. The camera pans across the still sled.'
      : 'A glowing stone rests beside a quiet stream. Reflected light shimmers across the water.';
    f.project.story.script = script; f.project.story.characters = animal
      ? [{ id: 'dog', name: 'Dog', appearance: 'A small dog.', imagePrompt: 'A small dog.', referenceIds: [] }] : [];
    const allocation = directorNarrativePlanAllocation(f.project), slot = allocation.shots[0], characterIds = animal ? ['dog'] : [];
    const event = normalizeDirectorNarrativeEvent({ events: [{ id: slot.beatId, title: 'The current scene', cause: 'The scene is established.',
      result: 'Its current view is complete.', description: script, characterIds, locationId: 'room', dialogue: [] }] }, f.project, allocation, 0);
    f.project.story = normalizeDirectorNarrativeStoryboard({ events: [event] }, f.project, allocation);
    const [task] = directorNarrativeWorldTasks(f.project.story), world = normalizeDirectorNarrativeWorld({ ...worldGeometry(f.project.story, task),
      initialActors: animal ? { dog: { presence: 'in-scene', position: 'On the sled', facing: 'Toward the front of the set', travel: 'stationary',
        pose: 'Sitting with paws on the sled', sourceCueId: sourceCueId(f.project.story, 'A dog sits on a wooden sled in the snow.') } } : {}, props: [] }, f.project.story, task);
    f.project.story = applyDirectorNarrativeWorlds(f.project.story, [world]);
    f.allocation = allocation; prepareProductionFixtureSource(f); const before = clone(f.project), scope = directorNarrativeScheduleScope(f.project, allocation, 0), current = request(scope.messages).CURRENT;
    assert.deepEqual(current.dialogue, []); assert.deepEqual(scope.schema.properties.dialogueWindows.properties, {});
    assert.equal(current.sourceSequence, undefined);
    assert.equal(current.compiledSourceTiming, undefined);
    assert.equal(current.sourceCues.map(cue => cue.text).join(''), script);
    const raw = directorTimelineScheduleFixture(scope), accepted = normalizeDirectorNarrativeSchedule(raw, f.project, allocation, 0);
    assert.equal(accepted.windows.flatMap(window => window.sourceCues).map(cue => cue.text).join(''), script);
    assert.deepEqual(accepted.windows.flatMap(window => window.dialogue), []); assert.deepEqual(f.project, before);
    const described = clone(f.project); described.references[0].description = 'Keep this image for 8 seconds.';
    const authoredScope = directorNarrativeScheduleScope(described, allocation, 0), authored = request(authoredScope.messages);
    assert.equal(authored.CURRENT.compiledSourceTiming, undefined); assert.equal(authored.CURRENT.sourceSequence, undefined);
    assert.deepEqual(authoredScope.schema.properties.sourceWindows.properties[0].enum, [0, 1, 2, 3]);
    assert.deepEqual(authored.completeContext.authority.references, described.references);
    const quoted = clone(f.project); quoted.story.script = 'An unseen voice says "Keep this exact unknown speaker utterance."';
    quoted.story.beats[0].description = quoted.story.script;
    quoted.story.storyboard.generatedEvents[0].description = quoted.story.script;
    prepareProductionFixtureSource({ ...f, project: quoted });
    const unknown = request(directorNarrativeScheduleScope(quoted, allocation, 0).messages).CURRENT;
    assert.equal(unknown.compiledSourceTiming, undefined); assert.equal(unknown.sourceSequence, undefined);
    assert.equal(unknown.sourceAction, quoted.story.script, 'unresolved quoted words stay in the complete authored source, never suppressed as silent cues');
  }
});

function timedRaw(scope, desired, { finalBlack = false } = {}) {
  // Explicit transport for both provider stages: physical facts are validated
  // by the scheduling normalizer before the independent picture response.
  const current = request(scope.messages).CURRENT, actorRows = new Map(desired.actors.map(actor => [actor.id, actor]));
  const fields = ['position', 'facing', 'travel', 'pose'];
  const placed = actor => ({ presence: actor ? 'in-scene' : 'not-yet-entered', ...Object.fromEntries(fields.map(key => [key, actor?.[key] || ''])) });
  const opening = clone(current.initialActorPlacements || current.fixedSchedule.opening.actors);
  const physical = { connection: current.fixedSchedule.connection,
    ...(current.creativeSourceTiming && current.sourceCues?.length ? { sourceRoles: { cues: Object.fromEntries(current.sourceRolePartition.cues.map(cue =>
      [String(cue.index), { role: cue.parts[0].role, evidence: cue.parts[0].evidence }])) } } : {}),
    ...(current.sourceCues ? { sourceWindows: Object.fromEntries(current.fixedSchedule.windows.flatMap(window =>
      window.sourceCues.map(cue => [String(cue.index), window.index]))) } : {}),
    dialogueWindows: Object.fromEntries(current.fixedSchedule.windows.flatMap(window => window.dialogueIndices.map(index => [String(index), window.index]))),
    ...(!current.inheritedStart ? { openingPlacements: opening } : {}),
    ...(current.authorOpeningProps ? { openingProps: Object.fromEntries(current.fixedSchedule.opening.props.map(({ id, ...state }) => [id, clone(state)])) } : {}),
    windows: current.ranges.map((range, index) => ({ actors: Object.fromEntries(current.actorIds.map(id => {
      const initial = opening[id], final = actorRows.get(id);
      const onset = current.sourceActorActivation?.[id];
      const performance = current.fixedSchedule.windows[index].performances[id];
      if (onset && (!onset.length || index < Math.min(...onset.map(cue => current.fixedSchedule.windows.find(window => window.sourceCues?.some(item => item.index === cue))?.index))))
        return [id, { performance, ...clone(initial) }];
      return [id, { performance, ...(index === 3 ? placed(final) : !['in-scene', 'offscreen'].includes(initial.presence) && (index > 0 || onset?.length) ? placed(final) : clone(initial)) }];
    })), propChanges: index === 3 ? Object.fromEntries(desired.props.map(prop => [prop.id,
      Object.fromEntries(['exists', 'location', 'ownerId', 'visibility'].map(key => [key, prop[key]]))])) : {} })) };
  const result = { physical, firstPicture: 'A wide eye-level image of the established location and its camera-visible opening subjects, before any action begins.', windows: physical.windows.map((window, index) => {
    const framedActorIds = current.actorIds.filter(id => window.actors[id].presence === 'in-scene'
      && (!Object.hasOwn(current.sourceActorActivation || {}, id) || current.fixedSchedule.windows.some(prior => prior.index <= index
        && prior.sourceCues?.some(cue => current.sourceActorActivation[id].includes(cue.index)))));
    return { camera: { shotSize: 'wide', angle: 'eye-level', movement: current.sourceCamera.movement || 'static',
        focusEntityId: framedActorIds[0] || current.locationId, framedActorIds,
        ...(scope.schema.properties.windows.items.properties.camera.properties.framedPropIds ? { framedPropIds: [] } : {}),
        ...(scope.schema.properties.windows.items.properties.camera.properties.endPicture
          ? { endPicture: finalBlack && index === 3 ? 'black' : 'scene' } : {}),
        ...(!current.physicalSchedule || current.creativeSourceTiming ? { viewInstruction: 'Keep the current action readable.' } : {}) },
      sound: { ambience: 'Quiet room tone.', effects: '', music: '' } };
  }) };
  return result;
}

test('one timed directing contract compiles six exact inherited endpoints and preserves complete source authority within 8K', t => {
  const f = preparedFixture(), before = clone(f.project), shots = [], budgets = [];
  for (let index = 0; index < 6; index++) {
    const scope = directorNarrativeDirectionScope(f.project, f.allocation, index, shots), data = request(scope.messages);
    assert.ok(scope.maxTokens >= 1536); assert.equal(data.completeContext.confirmedNarrative, undefined); assert.equal(f.project.story.script, before.story.script);
    assert.deepEqual(data.completeContext.authority.references, before.references);
    assert.equal(data.CURRENT.sourceAction, before.story.beats[index].description);
    assert.equal(data.CURRENT.sourcePassage, before.story.storyboard.sourceRanges[index].sourceText);
    assert.deepEqual(data.CURRENT.ranges.map(range => [range.startSeconds, range.endSeconds]), [[0, 2], [2, 5], [5, 8], [8, 10]]);
    assert.equal(data.completeContext.previousPlannedShots, undefined);
    const shot = normalizeDirectorNarrativeDirection(timedRaw(scope, states()[index + 1]), f.project, f.allocation, index, shots);
    if (index) {
      assert.deepEqual(shot.continuity.start, shots[index - 1].continuity.end);
      assert.deepEqual(data.completeContext.immediatePreviousCamera, shots[index - 1].timeline.segments.at(-1).camera);
    }
    assert.deepEqual(shot.continuity.end, states()[index + 1]);
    assert.equal(shot.action, before.story.beats[index].description);
    assert.equal(directorTimelineCurrent(shot, { authorityDigest: directorTimelineAuthorityDigest(f.project, shot) }), true);
    assert.equal(directorStructuredPromptCurrent(shot), true);
    assert.match(shot.prompt, /Time-ranged shot direction/); assert.match(shot.prompt, /\[8-10s\]/);
    assert.equal(shot.timeline.semanticApproval, undefined);
    shots.push(shot); budgets.push({ shot: index + 1, input: scope.inputTokens, budget: scope.inputBudget });
  }
  assert.deepEqual(f.project, before); assert.deepEqual(shots.map(shot => shot.duration), Array(6).fill(10));
  t.diagnostic('Timed 8K complete source budgets: ' + JSON.stringify(budgets));
});

test('unchanged screenplay picture treatment is compiled per current passage while manual or edited directions retain full authority', () => {
  const f = preparedFixture(), evidence = 'The room fades to black as a distant bell rings.';
  f.project.story.beats[4].description += ' The room dissolves into light around her.';
  f.project.story.storyboard.generatedEvents[4] = clone(f.project.story.beats[4]);
  f.project.story.beats[5].description += ' ' + evidence;
  f.project.story.storyboard.generatedEvents[5] = clone(f.project.story.beats[5]);
  f.project.story.script = f.project.story.beats.map(event => event.description).join('\n\n');
  prepareProductionFixtureSource(f); const before = clone(f.project), shots = [];
  for (let index = 0; index < 6; index++) {
    const scope = directorNarrativeDirectionScope(f.project, f.allocation, index, shots, { contextTokens: 16384 });
    const current = request(scope.messages).CURRENT;
    assert.equal(request(scope.messages).completeContext.confirmedNarrative, undefined); assert.equal(f.project.story.script, before.story.script);
    assert.deepEqual(current.sourcePictureTreatment, index === 5 ? { kind: 'fade-to-black', evidence } : { kind: 'scene' });
    assert.equal(current.sourceCues.map(cue => cue.text).join(''), before.story.beats[index].description);
    assert.equal(scope.schema.properties.windows.items.properties.camera.properties.endPicture, undefined);
    const shot = normalizeDirectorNarrativeDirection(timedRaw(scope, states()[index + 1]), f.project, f.allocation, index, shots);
    assert.deepEqual(shot.timeline.segments.map(segment => segment.camera.endPicture), index === 5 ? ['scene', 'scene', 'scene', 'black'] : Array(4).fill('scene'));
    shots.push(shot);
  }
  assert.ok(shots[5].prompt.lastIndexOf(evidence) > shots[5].prompt.indexOf('[8-10s]'));
  assert.equal(shots[5].prompt.split(evidence).length - 1, 1, 'stored timed prompt contains the source cue once, while its complete action remains independently saved');
  const nativeClosing = directorNativeShotPrompt(shots[5], f.project.story);
  assert.equal(nativeClosing.split(evidence).length - 1, 1, 'native source-owned final action appears once; the full saved QA contract still preserves its independent action field');
  assert.equal(directorTimelineCurrent(shots[5]), true, 'the complete picture treatment participates in the saved timed receipt');
  const editedTreatment = clone(shots[5]); editedTreatment.timeline.sourcePictureTreatment.evidence += ' A human-added closing cue.';
  assert.equal(directorTimelineCurrent(editedTreatment), false, 'changing the exact closing clause cannot reuse its earlier timed authority');
  assert.deepEqual(f.project, before);
  f.project.plan = { storyId: f.project.story.id, shots: clone(shots) };
  f.project.plan.review = directorNarrativePlanReview(f.project, f.project.plan, f.allocation);
  f.project.plan.shots[4].prompt = 'Keep this complete authored shot and finish its picture in black.';
  const authoredBlack = directorNarrativeDirectionScope(f.project, f.allocation, 4, shots.slice(0, 4), { contextTokens: 16384 });
  assert.equal(request(authoredBlack.messages).CURRENT.sourcePictureTreatment, undefined);
  assert.deepEqual(request(authoredBlack.messages).completeContext.currentAuthoredShot, f.project.plan.shots[4]);
  assert.deepEqual(authoredBlack.schema.properties.windows.items.properties.camera.properties.endPicture.enum, ['scene', 'black']);
  const manualBlackShot = normalizeDirectorNarrativeDirection(timedRaw(authoredBlack, states()[5], { finalBlack: true }),
    f.project, f.allocation, 4, shots.slice(0, 4));
  assert.equal(manualBlackShot.timeline.segments.at(-1).camera.endPicture, 'black');
  f.project.plan.shots[5].prompt = 'My whole final video direction, including its exact authored picture treatment.';
  const manual = directorNarrativeDirectionScope(f.project, f.allocation, 5, shots.slice(0, 5), { contextTokens: 16384 });
  assert.equal(request(manual.messages).CURRENT.sourcePictureTreatment, undefined);
  assert.equal(request(manual.messages).CURRENT.sourceCues, undefined);
  assert.deepEqual(request(manual.messages).completeContext.currentAuthoredShot, f.project.plan.shots[5]);
  assert.deepEqual(manual.schema.properties.windows.items.properties.camera.properties.endPicture.enum, ['scene', 'black']);
  const edited = clone(before); edited.story.beats[5].description += ' My complete authored alternative picture treatment.';
  const editedScope = directorNarrativeDirectionScope(edited, f.allocation, 5, shots.slice(0, 5), { contextTokens: 16384 });
  assert.equal(request(editedScope.messages).CURRENT.sourcePictureTreatment, undefined);
  assert.equal(request(editedScope.messages).CURRENT.sourceCues, undefined);
  assert.deepEqual(request(editedScope.messages).completeContext.humanEventDirections.events, [edited.story.beats[5]]);
  const pending = clone(before); pending.comments = [{ id: 'closing-note', text: 'My complete new ending picture instruction.', status: 'pending' }];
  const pendingScope = directorNarrativeDirectionScope(pending, f.allocation, 5, shots.slice(0, 5), { contextTokens: 16384 });
  assert.equal(request(pendingScope.messages).CURRENT.sourcePictureTreatment, undefined);
  assert.equal(request(pendingScope.messages).CURRENT.sourceCues, undefined);
  assert.deepEqual(request(pendingScope.messages).completeContext.authority.comments, pending.comments);
});

test('same-set directing carries current timed offscreen presence instead of silently promoting it into the camera view', () => {
  const f = preparedFixture(); f.project.story.storyboard.initialStaging.sets[0].actors.mara.presence = 'offscreen';
  const firstScope = directorNarrativeDirectionScope(f.project, f.allocation, 0);
  const raw = timedRaw(firstScope, states()[1]); raw.physical.openingPlacements.mara.presence = 'offscreen';
  raw.physical.windows.forEach((window, index) => { window.actors.mara = { performance: '', ...raw.physical.openingPlacements.mara, presence: 'offscreen' }; raw.windows[index].camera.framedActorIds = []; });
  const first = normalizeDirectorNarrativeDirection(raw, f.project, f.allocation, 0), before = clone(first);
  assert.equal(first.timeline.segments[3].actors.mara.endState.presence, 'offscreen');
  assert.deepEqual(first.continuity.end.actors.map(actor => actor.id), ['mara']);
  const scope = directorNarrativeDirectionScope(f.project, f.allocation, 1, [first]);
  const current = request(scope.messages).CURRENT;
  assert.deepEqual(current.startingState, first.continuity.end); assert.deepEqual(current.startingPresence, { mara: 'offscreen' });
  const nextRaw = timedRaw(scope, first.continuity.end);
  nextRaw.physical.windows.forEach((window, index) => { window.actors.mara = { performance: '', ...raw.physical.openingPlacements.mara, presence: 'offscreen' }; nextRaw.windows[index].camera.framedActorIds = []; });
  const next = normalizeDirectorNarrativeDirection(nextRaw, f.project, f.allocation, 1, [first]);
  assert.deepEqual(next.continuity.start, first.continuity.end); assert.deepEqual(next.continuity.end, first.continuity.end);
  for (const segment of next.timeline.segments) assert.equal(segment.actors.mara.endState.presence, 'offscreen');
  assert.deepEqual(next.camera.frameCast, { startIds: [], endIds: [] }); assert.deepEqual(first, before);
  const changed = clone(first); changed.camera.shotSize = 'medium';
  const manual = request(directorNarrativeDirectionScope(f.project, f.allocation, 1, [changed], { contextTokens: 16384 }).messages);
  assert.equal(manual.CURRENT.startingPresence, undefined, 'edited contracts never inherit authority from the stale timed receipt');
  assert.deepEqual(manual.completeContext.previousAuthoredShot, changed, 'the whole changed human contract stays intact');
});

test('timed physical entry and simultaneous speech cannot omit a declared participant or relabel its exact dialogue', () => {
  const f = preparedFixture(), firstScope = directorNarrativeDirectionScope(f.project, f.allocation, 0);
  const first = normalizeDirectorNarrativeDirection(timedRaw(firstScope, states()[1]), f.project, f.allocation, 0);
  f.project.story.characters.push({ id: 'jo', name: 'Jo', appearance: 'An older woman in a gray coat.', referenceIds: [] });
  const event = f.project.story.beats[1]; event.characterIds.push('jo'); event.description = 'Jo enters the room and speaks while Mara waits.';
  event.dialogue = [{ characterId: 'jo', text: 'The token is yours.\nKeep it safe.', delivery: 'Softly.' }];
  prepareProductionFixtureSource(f); const scope = directorNarrativeDirectionScope(f.project, f.allocation, 1, [first], { contextTokens: 16384 });
  assert.equal(scope.schema.properties.windows.items.properties.actors, undefined);
  assert.deepEqual(directorNarrativeScheduleScope(f.project, f.allocation, 1, [first], { contextTokens: 16384 })
    .schema.properties.windows.items.properties.actors.required, ['mara', 'jo']);
  assert.equal(scope.schema.properties.openingPlacements, undefined);
  const jo = { id: 'jo', position: 'Beside the table.', facing: 'Toward Mara.', travel: 'Stopped.', pose: 'Standing with empty hands.' };
  const raw = timedRaw(scope, { actors: [states()[1].actors[0], jo], props: states()[1].props });
  raw.physical.windows[0].actors.jo = { performance: '', presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' };
  raw.windows[0].camera.framedActorIds = ['mara'];
  const missing = clone(raw); delete missing.physical.windows[1].actors.jo;
  assert.throws(() => normalizeDirectorNarrativeDirection(missing, f.project, f.allocation, 1, [first]), error => error.statusCode === 422);
  const absent = clone(raw); absent.physical.windows.forEach((window, index) => { window.actors.jo = clone(raw.physical.windows[0].actors.jo); absent.windows[index].camera.framedActorIds = ['mara']; });
  assert.throws(() => normalizeDirectorNarrativeDirection(absent, f.project, f.allocation, 1, [first]), /actual speaker/);
  const shot = normalizeDirectorNarrativeDirection(raw, f.project, f.allocation, 1, [first]);
  assert.deepEqual(shot.continuity.start.actors, first.continuity.end.actors);
  assert.deepEqual(shot.continuity.end.actors.map(actor => actor.id), ['mara', 'jo']);
  assert.deepEqual(shot.dialogue, event.dialogue); assert.equal(shot.timeline.segments[1].dialogue[0].text, event.dialogue[0].text);
  assert.equal(shot.timeline.segments[0].actors.jo.endState.presence, 'not-yet-entered');
});

test('an exact known source speaker belongs to the timed roster even when the coarse event cast omitted that speaker', () => {
  const f = preparedFixture(), initialScope = directorNarrativeDirectionScope(f.project, f.allocation, 0);
  const first = normalizeDirectorNarrativeDirection(timedRaw(initialScope, states()[1]), f.project, f.allocation, 0);
  f.project.story.characters.push({ id: 'jo', name: 'Jo', appearance: 'One older woman in a gray coat.', referenceIds: [] });
  const event = f.project.story.beats[1]; assert.deepEqual(event.characterIds, ['mara']);
  event.dialogue = [{ characterId: 'jo', text: '  Keep this exact line.\n그리고 이 말도.  ', delivery: 'Softly.' }];
  prepareProductionFixtureSource(f); const scope = directorNarrativeDirectionScope(f.project, f.allocation, 1, [first], { contextTokens: 16384 });
  assert.equal(scope.schema.properties.windows.items.properties.actors, undefined);
  assert.deepEqual(directorNarrativeScheduleScope(f.project, f.allocation, 1, [first], { contextTokens: 16384 })
    .schema.properties.windows.items.properties.actors.required, ['mara', 'jo']);
  assert.deepEqual(request(scope.messages).CURRENT.dialogue, event.dialogue.map((line, index) => ({ index, ...line })));
  assert.deepEqual(request(scope.messages).CURRENT.startingState, first.continuity.end);
  const jo = { id: 'jo', position: 'Outside the doorway.', facing: 'Toward Mara.', travel: 'Stopped.', pose: 'Standing with empty hands.' };
  const raw = timedRaw(scope, { actors: [states()[1].actors[0], jo], props: states()[1].props });
  raw.physical.windows[0].actors.jo = { performance: '', presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' };
  raw.windows[0].camera.framedActorIds = ['mara'];
  raw.physical.windows.slice(1).forEach((window, index) => { window.actors.jo = { performance: '', presence: 'offscreen', ...jo }; delete window.actors.jo.id; raw.windows[index + 1].camera.framedActorIds = ['mara']; });
  const shot = normalizeDirectorNarrativeDirection(raw, f.project, f.allocation, 1, [first]);
  assert.deepEqual(shot.dialogue, event.dialogue); assert.deepEqual(shot.characterIds, ['mara', 'jo']);
  assert.equal(shot.continuity.end.actors.find(actor => actor.id === 'jo').position, jo.position,
    'the model supplies the real placement; adding a known source speaker invents no position');
  const absent = clone(raw); delete absent.physical.windows[1].actors.jo;
  assert.throws(() => normalizeDirectorNarrativeDirection(absent, f.project, f.allocation, 1, [first]), { code: 'invalid-ai-output' });
  const unknown = clone(f.project); unknown.story.beats[1].dialogue[0].characterId = 'not_registered';
  assert.throws(() => directorNarrativeDirectionScope(unknown, f.allocation, 1, [first]), /known speakers/);
});

test('timed schedule survives internal compilation and exact autosave while edits revoke authority without erasing history', () => {
  const f = preparedFixture(), scope = directorNarrativeDirectionScope(f.project, f.allocation, 0), shot = normalizeDirectorNarrativeDirection(timedRaw(scope, states()[1]), f.project, f.allocation, 0);
  const value = { title: f.project.story.title, script: f.project.story.script, shots: [shot] };
  const compiled = normalizeDirectorPlan(value, f.project.references, {}, f.project, { automaticTimelineAuthority: true, automaticCameraAuthority: true });
  assert.deepEqual(compiled.shots[0].timeline, shot.timeline); assert.deepEqual(compiled.shots[0].timelineProvenance, shot.timelineProvenance);
  f.project.plan = clone(compiled);
  assert.deepEqual(normalizeDirectorPlan(clone(compiled), f.project.references, {}, f.project), compiled);
  for (const change of [value => { value.shots[0].camera.shotSize = 'medium'; }, value => { value.shots[0].action = 'Mara waits quietly at the doorway.'; },
    value => { value.shots[0].sound.effects = 'A distant clock chimes.'; }, value => { value.shots[0].timeline.segments[0].actors.mara.action = 'Mara waves.'; }]) {
    const changed = clone(compiled); change(changed);
    const saved = normalizeDirectorPlan(changed, f.project.references, {}, f.project);
    assert.deepEqual(saved.shots[0].timeline, changed.shots[0].timeline); assert.equal(saved.shots[0].timelineProvenance, undefined);
  }
  const manual = clone(compiled); manual.shots[0].prompt = 'My complete manually authored video direction.';
  const savedManual = normalizeDirectorPlan(manual, f.project.references, {}, f.project);
  assert.equal(savedManual.shots[0].prompt, manual.shots[0].prompt); assert.equal(savedManual.shots[0].timelineProvenance, undefined);
  const untrustedProject = { ...f.project, plan: undefined };
  assert.equal(normalizeDirectorPlan(compiled, f.project.references, {}, untrustedProject).shots[0].timelineProvenance, undefined);
  const forged = clone(compiled); forged.shots[0].timeline.segments[0].actors.mara.action = 'Mara waves.';
  forged.shots[0].timelineProvenance = directorTimelineProvenance(forged.shots[0], { authorityDigest: directorTimelineAuthorityDigest(f.project, forged.shots[0]) });
  assert.equal(normalizeDirectorPlan(forged, f.project.references, {}, f.project).shots[0].timelineProvenance, undefined);
  const sourceEdit = clone(f.project); sourceEdit.script = 'Keep this exact human-added instruction.';
  const stale = normalizeDirectorPlan(compiled, f.project.references, {}, sourceEdit);
  assert.equal(stale.shots[0].timelineProvenance, undefined); assert.deepEqual(stale.shots[0].timeline, shot.timeline);
});

test('a participant who enters, speaks and exits between boundaries remains in the verified timed shot cast and saved receipt', () => {
  const f = preparedFixture(), firstScope = directorNarrativeDirectionScope(f.project, f.allocation, 0);
  const first = normalizeDirectorNarrativeDirection(timedRaw(firstScope, states()[1]), f.project, f.allocation, 0);
  f.project.story.characters.push({ id: 'jo', name: 'Jo', appearance: 'One woman wearing a gray coat.', referenceIds: ['actor-ref'] });
  const event = f.project.story.beats[1]; event.characterIds.push('jo');
  event.description = 'Jo enters, tells Mara to keep the token, then leaves while Mara stays at the table.';
  event.dialogue = [{ characterId: 'jo', text: 'Keep the token.', delivery: 'Quietly.' }];
  prepareProductionFixtureSource(f); const scope = directorNarrativeDirectionScope(f.project, f.allocation, 1, [first], { contextTokens: 16384 });
  const jo = { id: 'jo', position: 'Beside the table.', facing: 'Toward Mara.', travel: 'Stopped.', pose: 'Standing with empty hands.' };
  const raw = timedRaw(scope, { actors: [states()[1].actors[0], jo], props: states()[1].props });
  raw.physical.windows[0].actors.jo = { performance: '', presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' };
  raw.windows[0].camera.framedActorIds = ['mara'];
  raw.physical.windows[3].actors.jo = { performance: '', presence: 'exited', position: 'Outside the doorway.', facing: 'Away from the room.', travel: 'Away from the doorway.', pose: 'Walking with empty hands.' };
  raw.windows[3].camera.framedActorIds = ['mara'];
  const shot = normalizeDirectorNarrativeDirection(raw, f.project, f.allocation, 1, [first]);
  assert.deepEqual(shot.characterIds, ['mara', 'jo']);
  assert.deepEqual(shot.continuity.start.actors.map(actor => actor.id), ['mara']);
  assert.deepEqual(shot.continuity.end.actors.map(actor => actor.id), ['mara']);
  assert.equal(shot.timeline.segments[1].actors.jo.endState.presence, 'in-scene');
  assert.deepEqual(shot.timeline.segments[1].dialogue, event.dialogue.map((line, index) => ({ index, ...line })));
  assert.equal(shot.timeline.segments[3].actors.jo.endState.presence, 'exited');
  const value = { title: f.project.story.title, shots: [first, shot] };
  const compiled = normalizeDirectorPlan(value, f.project.references, {}, f.project, { automaticTimelineAuthority: true, automaticCameraAuthority: true });
  f.project.plan = clone(compiled);
  assert.deepEqual(normalizeDirectorPlan(clone(compiled), f.project.references, {}, f.project), compiled);
  assert.equal(directorTimelineCurrent(compiled.shots[1]), true);
  const untrusted = clone(compiled); delete untrusted.shots[1].timelineProvenance;
  assert.throws(() => normalizeDirectorPlan(untrusted, f.project.references, {}, f.project), /every visible actor in at least one boundary/,
    'a caller cannot obtain boundary exceptions by sending an untrusted timeline');
});
