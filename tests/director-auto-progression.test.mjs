import test from 'node:test';
import { directorSemanticComparisonEvidenceFixture, directorSemanticComparisonRuntimeFixture } from './helpers/director-semantic-comparison-evidence-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { createDirectorService, directorShotStateReviewInputFingerprint } from '../backend/director.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { unpackDirectorPlanSemanticReviewFacts } from '../backend/director-plan-semantic-review.mjs';
import { directorShotStateReviewScopes, directorShotStateReviewMessages } from '../backend/director-shot-state-review.mjs';
import { directorShotProgressScopes, directorShotProgressMessages, directorShotProgressSchema, normalizeDirectorShotProgress } from '../backend/director-shot-progress.mjs';
import { directorTimelineFixture, directorTimelineScheduleFixture, directorFirstPictureFixture, readDirectorTimelineRequest, directorTimelineFixtureStage, directorTimelineFixtureWindows } from './helpers/director-timeline-fixture.mjs';
import { directorStoryCoverageFixture } from './helpers/director-story-coverage-fixture.mjs';
import { directorSourceInterpretationFixture } from './helpers/director-continuity-fixture.mjs';
import { directorFocusedProgressionRepairFixture } from './helpers/director-progression-review-evidence-fixture.mjs';
import { directorNativePropFixture, directorNativePropCoverageSchema } from './helpers/director-native-prop-fixture.mjs';

// Explicit transport fixtures do not claim native semantic or pixel quality.
const copy = value => structuredClone(value);
const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
async function waitForFixturePromise(promise, { signal, label, timeoutMs = 5000 }) {
  // Keep deliberately late runtime replies possible after an AI cancellation,
  // but never let a canceled test or missing fixture callback hold teardown.
  signal.throwIfAborted();
  let timer, abort;
  const deadline = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`Director fixture timed out waiting for ${label}.`)), timeoutMs);
    abort = () => reject(signal.reason || Object.assign(new Error('Director fixture canceled.'), { name: 'AbortError' }));
    signal.addEventListener('abort', abort, { once: true });
  });
  try { return await Promise.race([promise, deadline]); }
  finally { clearTimeout(timer); signal.removeEventListener('abort', abort); }
}
async function waitForFixtureGate(f, gate, t) {
  let arrived = false;
  void gate.arrived.promise.then(() => { arrived = true; });
  const deadline = Date.now() + 5000;
  while (!arrived) {
    t.signal.throwIfAborted();
    const project = await f.read();
    if (arrived) return;
    if (!['queued', 'running'].includes(project.ai?.status))
      throw new Error(`Director fixture gate was not reached before planning ${project.ai?.status}: ${project.ai?.error || 'no planning error'}`);
    if (Date.now() >= deadline) throw new Error('Director fixture timed out waiting for the mocked response to arrive.');
    await tick(undefined, { signal: t.signal });
  }
}
const actions = ['Clara approaches the bench.', 'Clara lifts the letter into her right hand.', 'Clara carries the letter toward the house.', 'Clara enters the house holding the letter.'];
const narrative = { title: 'Return home', synopsis: 'Clara retrieves a letter and returns home.', bible: 'Clara keeps her red coat and the same letter.', script: actions.join(' '), endingPrompt: actions.at(-1),
  characters: [{ id: 'clara', name: 'Clara', appearance: 'Woman in a red coat.', referenceIds: [] }], locations: [{ id: 'yard', name: 'Yard and house entrance', description: 'Gate, bench, path and doorway.', referenceIds: [] }] };
const readRequest = args => {
  const input = readDirectorTimelineRequest(args);
  const request = input.reviewScope ? unpackDirectorPlanSemanticReviewFacts(input) : input;
  if (request.sourceCueGroups && request.sourceCues) request.sourceCues = request.sourceCues.map(cue => {
    const group = request.sourceCueGroups.find(group => group.id === cue.group);
    return { ...cue, startOffset: cue.span[0], endOffset: cue.span[1],
      eventId: group.eventId, locationId: group.locationId };
  });
  return request;
};
async function fixture(t, { idea = 'Make 4 shots showing Clara returning home with a letter.' } = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'director-auto-progression-'));
  const calls = [], gates = new Set(), controls = { truncated: 0, malformed: 0, gate: null, repeated: false, endpoint: 'Path position ', semantic: null, wrongFirstEnd: false };
  const createGate = () => { const gate = { arrived: deferred(), release: deferred() }; gates.add(gate); return gate; };
  let letterId;
  const runtime = { async status() { return { ready: true, runtime: { installed: true }, selectedModelIds: ['writer'], models: [{ id: 'writer', installed: true, context: 16384 }] }; }, async generate(args) {
    calls.push(args); const data = readRequest(args), props = args.schema.properties || {}; let value;
    const sourceInterpretation = directorSourceInterpretationFixture(args);
    const sourceCoverage = directorStoryCoverageFixture(args);
    if (sourceInterpretation) value = sourceInterpretation;
    else if (sourceCoverage) value = sourceCoverage;
    else if (props.entries?.type === 'object' && data.requestedEventIds) value = directorFocusedProgressionRepairFixture(data);
    else if (props.entries && !props.sequence) value = { ...(props.speechOwnership ? { speechOwnership: {} } : {}),
      entries: data.requestedEntries.map(slot => { const i = data.slots.findIndex(item => item.eventId === slot.eventId);
        return { eventId: slot.eventId, incoming: i ? actions[i - 1] : 'Clara waits beside the gate before moving toward the letter.',
          development: actions[i], result: actions[i], characterIds: ['clara'], locationId: 'yard', newDialogue: [] }; }) };
    else if (props.sequence) { const judgment = () => ({ verdict: 'coherent', reason: 'The explicit transport fixture follows its authored chronology.', revisionInstructions: '' });
      value = { sequence: judgment(), sequenceTrace: { sourceProgression: narrative.script,
        proposedProgression: data.proposedProgression.map(entry => entry.development).join(' '), endingComparison: narrative.endingPrompt },
        deliveries: data.performedDeliveries.map(row => ({ deliveryRef: row.deliveryRef,
          evidence: 'Explicit transport fixture compares this complete delivered line with its source narrative moment.', comparison: judgment(),
          editPlan: { operation: row.origin === 'source-occurrence' ? 'retain-source' : 'keep' } })),
        entries: data.proposedProgression.map((entry, i) => ({ eventId: entry.eventId,
        trace: { opening: entry.incoming, change: entry.development, closing: entry.result, nextOpening: data.proposedProgression[i + 1]?.incoming || 'The film ends.' },
        participantIds: copy(entry.characterIds), progression: judgment(), casting: judgment() })), speech: {}, summary: 'Explicit transport fixture; no native or pixel approval.' }; }
    else if (props.characters) value = copy(narrative);
    else if (props.causalProps) { const event = data.events.find(event => event.description === actions[1]);
      assert.ok(event, JSON.stringify(data.events));
      const covered = directorNativePropCoverageSchema(args.schema);
      letterId = covered ? data.proposedRegistry[0].id : data.newIdentityIds[0];
      value = directorNativePropFixture(args.schema, [{ id: letterId, description: 'One white letter.',
        ...(covered ? { usedByEventIds: data.events.map(event => event.id) } : {}), kind: 'movable-object', origin: 'already-present-at-film-start',
        sourceEvidence: { eventId: event.id, field: 'description' } }]); }
    else if (props.propStates) value = { ...(data.registryIdentityReview ? { registryChecks: data.props.map(prop => ({ propId: prop.id,
      verdict: 'independent', relatedPropIds: [], evidence: 'Explicit fixture models one distinct paper letter.', correction: '' })) } : {}),
      propStates: data.props.map(prop => ({ propId: prop.id, custody: 'unheld', holderId: '', location: 'On the bench', visibility: 'visible',
        eventId: prop.eventId, evidence: 'The fixture letter lies on the bench before Clara lifts it.' })) };
    else if (props.events) { const slot=data.currentSlot,i=slot.position-1,event = { id: slot.beatId, title: 'Progress ' + (i + 1), description: actions[i], cause: i ? 'The preceding transfer step is complete.' : 'The letter lies on the bench.', result: i === 3 ? narrative.endingPrompt : 'Transfer step ' + (i + 1) + ' is complete.', characterIds: ['clara'], locationId: 'yard', dialogue: [], dialogueDelivery: {} };
      value = { events: [Object.fromEntries(Object.keys(props.events.items.properties).map(key => [key, event[key]]))] }; }
    else if (props.actors && args.schema.$defs?.initialCast) {
      assert.deepEqual(data.actors.map(actor => actor.id), ['clara']); assert.equal(data.locationId, 'yard');
      const cue = data.sourceCues.find(item => item.locationId === data.locationId
        && item.startOffset >= data.openingRange.startOffset && item.endOffset <= data.openingRange.endOffset
        && item.text.trim() === actions[0]);
      assert.ok(cue, 'Clara starts present in this exact opening source cue.');
      value = { actors: { clara: { mode: 'opening-present', sourceCueId: cue.id,
        evidence: 'Clara is already present and ready to approach the bench at the opening instant.' } } };
    }
    else if (props.actors && args.schema.$defs?.judgment) value = { actors: Object.fromEntries(Object.entries(data.proposal.actors).map(([id, actor]) => {
      const judgment = { verdict: 'grounded', reason: 'The explicit lifecycle fixture ties the selected cue to this actor and starting mode.',
        correction: '' };
      return [id, { sourceCueId: actor.sourceCueId, cueOwnership: { ...judgment }, modeCompatibility: { ...judgment } }];
    })) };
    else if (props.cues) value = { cues: Object.fromEntries(data.sourceCues.filter(cue => !data.requestedCueIndices
      || data.requestedCueIndices.includes(cue.index)).map(cue => [String(cue.index), {
      role: 'performed-event', evidence: 'This lifecycle fixture preserves the exact cue without claiming semantic or pixel quality.',
    }])) };
    else if (props.layoutSourceId) value = { layoutSourceId: data.task.locationId,
      axis: { fromLandmarkId: data.setLandmarks[0].id, toLandmarkId: data.setLandmarks[1].id, filmingSide: 'near' },
      openingStill: 'Clara stands at the gate in her red coat with empty hands; one white letter rests on the bench beside the path to the house.',
      initialActors: { clara: { presence: 'in-scene', position: 'Gate', facing: 'Toward house', travel: 'none', pose: 'Standing with empty hands',
        sourceCueId: data.sourceCues.find(cue => cue.startOffset >= data.openingSource.range.startOffset && cue.endOffset <= data.openingSource.range.endOffset).id } },
      ...(props.props ? { props: [{ id: letterId, description: 'One white letter.', initialState: { exists: true, location: 'On the bench', ownerId: '', visibility: 'visible' } }] } : {}) };
    else if (directorTimelineFixtureStage(args) === 'performance') value = directorTimelineScheduleFixture(args);
    else if (directorTimelineFixtureStage(args) === 'physics' || props.dialogueWindows) {
      const i = data.currentSlot.position - 1, start = copy(data.startingState || { actors: [],
        props: [{ id: letterId, exists: true, location: 'On the bench', ownerId: '', visibility: 'visible' }] });
      if (data.openingActorsRequired) start.actors = [{ id: 'clara', position: 'Gate', facing: 'Toward house', travel: 'none', pose: 'Standing with empty hands' }];
      const end = copy(start); end.actors[0].position = controls.endpoint + (i + 1); end.actors[0].pose = i ? 'Holding the letter in her right hand' : 'Standing with empty hands';
      if (controls.wrongFirstEnd && i === 0) end.actors[0].position = 'Wrong uncaused place';
      if (i) Object.assign(end.props[0], { location: 'In Clara right hand', ownerId: 'clara' });
      value = directorTimelineScheduleFixture(args, { openingActors: start.actors, endActors: end.actors, endProps: end.props, connection: i ? 'continue' : 'cut' });
    } else if (directorTimelineFixtureStage(args) === 'direction') {
      if (controls.gate) { controls.gate.arrived.resolve(); await waitForFixturePromise(controls.gate.release.promise, { signal: t.signal, label: 'shot response release' }); }
      if (controls.truncated-- > 0) throw Object.assign(new Error('The AI answer reached its token limit.'), { code: 'ai-output-truncated', partialOutput: '{"action":"Incomplete', reasoningCharacters: 0 });
      if (controls.malformed-- > 0) throw Object.assign(new Error('Invalid complete JSON: trailing comma.'), { code: 'invalid-ai-output', rejectedOutput: '  {"action":"invalid",}  ', syntaxDetail: 'Unexpected trailing comma' });
      value = directorTimelineFixture(args, { sound: { ambience: 'Soft wind', effects: 'Footsteps', music: '' } });
      // Intentionally return malformed raw model output to the real service's
      // admission, rather than pre-validating away the forged action here.
      if (controls.repeated) return { ...value, action: actions[0] };
    } else if (props.firstPicture && !props.windows) {
      value = directorFirstPictureFixture(args);
    } else if (props.passed !== undefined) {
      value = controls.semantic ? await controls.semantic(args, data) : { passed: true, summary: 'Explicit mocked whole-plan text review; no pixel approval.', issues: [] };
    } else if (props.camera && !props.continuity) {
      const physical = data.physicalStage;
      value = { camera: { shotSize: 'wide', angle: 'eye-level', movement: props.camera.properties.movement.const || 'static', focusEntityId: 'clara',
        frameCast: { startIds: physical.continuity.start.actors.map(actor => actor.id), endIds: physical.continuity.end.actors.map(actor => actor.id) } } };
    } else throw new Error('Automatic planning must not invoke a retired publication critic.');
    value = directorSemanticComparisonEvidenceFixture(args, value);
    validateLocalAiOutput(value, args.schema); return value;
  } };
  const options = { dataDir, runtime: directorSemanticComparisonRuntimeFixture(runtime), pollMs: 0 }; let service = await createDirectorService(options), project;
  t.after(async () => { for (const gate of gates) gate.release.resolve(); controls.gate?.release.resolve(); await service.close(); assert.ok(path.resolve(dataDir).startsWith(path.resolve(os.tmpdir()) + path.sep)); await rm(dataDir, { recursive: true, force: true }); });
  project = await service.create({ idea, environmentId: 'env', recipeId: 'minimax-h3', targetSeconds: 40, language: 'English', videoSettings: { generateAudio: false } });
  const f = { get service() { return service; }, calls, controls, createGate, get project() { return project; }, async read() { return project = await service.read(project.id); }, async restart() { await service.close(); service = await createDirectorService(options); return this.read(); } };
  await service.story(project.id, { revision: project.revision }); project = await finish(f); assert.equal(project.ai.status, 'complete', project.ai.error);
  project = await service.confirmStory(project.id, { revision: project.revision, storyId: project.story.id }); return f;
}
async function finish(f) { for (let i = 0; i < 1000; i++) { const p = await f.read(); if (!['queued', 'running'].includes(p.ai?.status)) { await tick(); return f.read(); } await tick(); } throw new Error('Automatic planning did not finish.'); }
async function plan(f) { const p = await f.read(); await f.service.plan(p.id, { revision: p.revision }); return finish(f); }

test('automatic planning preserves the whole screenplay and consecutive typed endpoints without hidden critic or pixel-approval claims', async t => {
  const f = await fixture(t), script = f.project.story.script, p = await plan(f); assert.equal(p.ai.status, 'complete', p.ai.error);
  assert.equal(p.plan.shots.length, 4); assert.equal(p.plan.shots.reduce((sum, shot) => sum + shot.duration, 0), 40); assert.equal(p.story.script, script);
  assert.deepEqual(p.story.storyboard.initialStaging.sets[0].openingStill, { version: 1, text: 'Clara stands at the gate in her red coat with empty hands; one white letter rests on the bench beside the path to the house.' });
  assert.equal(p.plan.review.scope, 'preproduction-contract'); assert.equal(p.plan.review.semanticApproval, false); assert.equal(p.plan.progressReview, undefined);
  assert.equal(f.calls.filter(call => call.schema.properties?.verdict || call.schema.properties?.progressChecks).length, 0);
  const initialCasts = f.calls.filter(call => call.schema.properties?.actors && call.schema.$defs?.initialCast);
  assert.equal(initialCasts.length, 0, 'World preparation reads its exact source cues directly; the first physical schedule authors START.');
  assert.equal(p.ai.initialCastInterpretations?.length || 0, 0);
  const worldInput = readRequest(f.calls.find(call => call.schema.properties?.layoutSourceId));
  assert.equal(worldInput.initialCastInterpretation, undefined);
  assert.equal(worldInput.confirmedNarrative.script, script);
  assert.ok(worldInput.sourceCues.some(cue => cue.locationId === 'yard'
    && cue.startOffset >= worldInput.openingSource.range.startOffset && cue.endOffset <= worldInput.openingSource.range.endOffset));
  assert.equal(p.story.storyboard.progressionPlan.version, 2);
  assert.deepEqual(p.story.storyboard.progressionPlan.speechOwnership, {});
  const schedules = f.calls.filter(call => directorTimelineFixtureStage(call) === 'physics'); assert.equal(schedules.length, 4);
  const writers = f.calls.filter(call => directorTimelineFixtureStage(call) === 'direction'); assert.equal(writers.length, 4);
  const reviews = f.calls.filter(call => call.schema.properties?.passed !== undefined);
  assert.equal(reviews.length, 5, 'one focused checkpoint per shot plus one final global review');
  const pictures = f.calls.filter(call => call.schema.properties?.firstPicture && !call.schema.properties?.windows); assert.equal(pictures.length, 4);
  const compilation = f.calls.filter(call => directorTimelineFixtureStage(call) === 'physics' || call.schema.properties?.windows || call.schema.properties?.firstPicture || call.schema.properties?.passed !== undefined);
  assert.deepEqual(compilation.map(call => call.schema.properties?.passed !== undefined ? readRequest(call).reviewScope.kind : directorTimelineFixtureStage(call)),
    [...Array.from({ length: 4 }, () => ['performance', 'physics', 'direction', 'first-picture', 'shot-checkpoint']).flat(), readRequest(reviews.at(-1)).reviewScope.kind]);
  assert.notEqual(readRequest(reviews.at(-1)).reviewScope.kind, 'shot-checkpoint');
  assert.equal(p.planSemanticReview.version, 2); assert.equal(p.planSemanticReview.checkpoints.length, 4);
  assert.equal(p.planSemanticReview.globalReview.passed, true); assert.ok(p.planSemanticReview.checkpoints.every(receipt => receipt.coverage.wholePlanApproval === false));
  assert.equal(p.planSemanticReview.scope, 'whole-plan-preproduction'); assert.equal(p.planSemanticReview.status, 'passed');
  assert.equal(p.planSemanticReview.reviews.length, reviews.length);
  assert.ok(p.planSemanticReview.reviews.every(review => review.passed && review.summary === 'Explicit mocked whole-plan text review; no pixel approval.' && review.issues.length === 0));
  assert.equal(p.ai.semanticReviews.length, 1); assert.equal(p.ai.semanticReviews[0].attempt, 1);
  assert.deepEqual(p.ai.semanticReviews[0].reviews, p.planSemanticReview.reviews);
  for (const [i, call] of writers.entries()) {
    const data = readRequest(call); assert.equal(data.confirmedNarrative, undefined); assert.equal(data.previousPlannedShots, undefined);
    assert.equal(data.allocation, undefined); assert.equal(data.currentSlot.position, i + 1);
    assert.equal(call.schema.properties?.action, undefined); assert.equal(call.schema.properties?.title, undefined);
    assert.equal(call.schema.properties?.dialogue, undefined); assert.deepEqual(p.plan.shots[i].dialogue, data.currentEvent.dialogue);
    assert.deepEqual(p.plan.shots[i].camera.frameCast, { startIds: p.plan.shots[i].continuity.start.actors.map(actor => actor.id), endIds: p.plan.shots[i].continuity.end.actors.map(actor => actor.id) });
    assert.equal(call.schema.properties?.continuity, undefined);
    assert.equal(call.schema.properties?.windows.items.properties.propChanges, undefined);
    assert.equal(call.schema.properties?.windows.items.properties.actors, undefined);
    assert.equal(call.schema.properties?.windows.minItems, 4); assert.equal(call.schema.properties?.windows.maxItems, 4);
    assert.equal(p.plan.shots[i].timeline.segments.length, 4);
    assert.equal(data.CURRENT.physicalSchedule, true);
    assert.equal(schedules[i].schema.properties?.windows.properties['0'].properties.actors.properties.clara.properties.presence.type, 'string');
    assert.deepEqual(data.CURRENT.fixedSchedule.windows.map(window => window.actors.clara), p.plan.shots[i].timeline.segments.map(window => window.actors.clara.endState));
    assert.deepEqual(data.CURRENT.fixedSchedule.windows.map(window => window.performances.clara), p.plan.shots[i].timeline.segments.map(window => window.actors.clara.action));
    assert.deepEqual(data.CURRENT.ranges.map(range => [range.startSeconds, range.endSeconds]), p.plan.shots[i].timeline.segments.map(range => [range.startSeconds, range.endSeconds]));
    assert.equal(p.plan.shots[i].action, data.currentEvent.description);
    assert.equal(p.plan.shots[i].title, p.story.beats[i].title);
    assert.equal(data.currentEventPlanningNotes, undefined);
    assert.equal(data.currentEvent.cause, p.story.beats[i].cause);
    assert.equal(data.currentEvent.result, p.story.beats[i].result);
    assert.deepEqual(data.currentScreenplayRange, p.story.storyboard.sourceRanges[i],
      'Each focused range belongs to its allocated production event; the complete original story remains independently reviewed.');
    assert.deepEqual(data.preparedSet, { ...p.story.continuity.groups[0],
      props: p.story.continuity.groups[0].props.map(({ initialState, ...identity }) => identity) },
    'Unapproved preparation state stays out of the language task; identity definitions remain exact.');
    if (i) {
      assert.deepEqual(data.startingState, p.plan.shots[i - 1].continuity.end);
      assert.deepEqual(p.plan.shots[i].continuity.start, p.plan.shots[i - 1].continuity.end);
      assert.equal(data.openingActorsRequired, false);
      assert.deepEqual(data.immediatePreviousCamera, p.plan.shots[i - 1].timeline.segments.at(-1).camera);
      assert.equal(data.previousAuthoredShot, undefined);
    } else assert.equal(data.openingActorsRequired, true);
  }
  assert.equal(p.ai.completedStages, p.ai.totalStages);
  assert.equal(p.ai.totalStages, 36, 'progression plus independent review, four events, registry plus coverage/start/world, separate performance/physics/picture/still/checkpoint stages per shot, final global and source-coverage reviews');
  assert.equal(f.calls.filter(call => call.schema.properties?.cues).length, 0, 'Authored idea directions retain their existing timing without automatic source-role inference.');
});

test('a blank brief interprets exact source roles within each physical schedule and retains full literal receipts', async t => {
  const f = await fixture(t, { idea: '' }), before = copy(f.project), p = await plan(f);
  assert.equal(p.ai.status, 'complete', p.ai.error);
  const roles = f.calls.filter(call => call.schema.properties?.cues);
  assert.equal(roles.length, 0); assert.equal(p.ai.sourceRoleInterpretations?.length || 0, 0);
  const compilation = f.calls.filter(call => call.schema.properties?.cues || directorTimelineFixtureStage(call) === 'physics'
    || call.schema.properties?.windows || call.schema.properties?.firstPicture || call.schema.properties?.passed !== undefined);
  assert.deepEqual(compilation.map(call => call.schema.properties?.cues ? 'source-roles'
    : directorTimelineFixtureStage(call) || readRequest(call).reviewScope.kind),
  [...Array.from({ length: 4 }, () => ['performance', 'physics', 'direction', 'shot-checkpoint']).flat(),
    readRequest(compilation.at(-1)).reviewScope.kind]);
  assert.equal(p.ai.firstPictureRenderings.length, 4);
  for (const [index, rendering] of p.ai.firstPictureRenderings.entries()) {
    assert.equal(rendering.renderer, 'physical-start-projection'); assert.equal(rendering.semanticApproval, false); assert.equal(rendering.pixelApproval, false);
    assert.deepEqual(rendering.opening, p.plan.shots[index].timeline.opening);
    assert.deepEqual(rendering.firstPicture, p.plan.shots[index].timeline.firstPicture);
    assert.ok(Date.parse(rendering.completedAt) <= Date.parse(p.ai.semanticCheckpoints[index].reviewedAt));
  }
  const schedules = f.calls.filter(call => directorTimelineFixtureStage(call) === 'physics');
  assert.equal(schedules.length, 4);
  for (const [index, call] of schedules.entries()) {
    const data = readRequest(call).CURRENT, receipt = p.ai.shotSchedules[index];
    assert.equal(receipt.shotId, p.plan.shots[index].id); assert.equal(receipt.modelId, 'writer');
    const performance = f.calls.find(candidate => directorTimelineFixtureStage(candidate) === 'performance'
      && readRequest(candidate).currentSlot.position === index + 1);
    assert.ok(performance.schema.properties?.sourceRoles, 'Only the bound performance stage authors source timing/role selectors.');
    assert.equal(receipt.schedule.sourceRoles.semanticApproval, false);
    assert.deepEqual(receipt.schedule.sourceRoles.cues.map(cue => cue.text), data.sourceCues.map(cue => cue.text));
    for (const cue of data.sourceCues) {
      assert.deepEqual(receipt.schedule.sourceRoles.cues[cue.index].parts.map(part => [part.startOffset, part.endOffset]), [[cue.startOffset, cue.endOffset]]);
      assert.equal(receipt.schedule.sourceRoles.cues[cue.index].parts[0].text, cue.text);
    }
  }
  assert.equal(p.idea, before.idea); assert.equal(p.script, before.script); assert.equal(p.style, before.style);
  assert.equal(p.story.script, before.story.script); assert.equal(p.ai.completedStages, 36);
});

test('a rejected current endpoint is repaired before the next shot inherits it without adding normal-path review calls', async t => {
  const f = await fixture(t), script = f.project.story.script; f.controls.wrongFirstEnd = true; let acceptedFirst = false;
  const poisonedPrescription = 'Move the source-owned bench letter outside before Clara arrives.';
  f.controls.semantic = (args, data) => {
    if (data.reviewScope.kind === 'shot-checkpoint' && data.currentShotFocus.position === 1) {
      const current = data.completeShotDirections[0], end = current.timedDirection.segments.at(-1).END.actors.clara.position;
      if (end === 'Wrong uncaused place') {
        f.controls.wrongFirstEnd = false;
        return { passed: false, summary: 'Explicit mocked missing source result; no pixel claim.', issues: [{ objectEvidence: [], shotIds: [current.id],
          reason: 'The current source approach ends in an unrelated uncaused place.', repairDirection: poisonedPrescription, origin: 'shot_plan' }] };
      }
      assert.equal(end, 'Path position 1'); acceptedFirst = true;
    }
    if (data.reviewScope.kind === 'shot-checkpoint' && data.currentShotFocus.position > 1) assert.equal(acceptedFirst, true);
    return { passed: true, summary: 'Explicit mocked whole-plan text review; no pixel approval.', issues: [] };
  };
  const p = await plan(f); assert.equal(p.ai.status, 'complete', p.ai.error); assert.equal(p.story.script, script);
  const schedules = f.calls.filter(call => directorTimelineFixtureStage(call) === 'physics'), details = f.calls.filter(call => directorTimelineFixtureStage(call) === 'direction');
  assert.equal(schedules.length, 5); assert.equal(details.length, 5);
  assert.deepEqual(schedules.map(call => readRequest(call).currentSlot.position), [1, 1, 2, 3, 4]);
  assert.equal(readRequest(schedules[2]).startingState.actors[0].position, 'Path position 1');
  assert.equal(f.calls.filter(call => call.schema.properties?.passed !== undefined).length, 6, 'only the rejected checkpoint adds a review');
  assert.deepEqual(p.ai.semanticCheckpoints.map(receipt => receipt.status), ['needs_changes', 'passed', 'passed', 'passed', 'passed']);
  assert.equal(p.ai.semanticRepairs.length, 1); assert.equal(p.ai.semanticRepairs[0].status, 'passed');
  assert.equal(p.ai.semanticRepairs[0].rejectedReview.reviews[0].rawOutput.passed, false);
  assert.equal(p.ai.semanticRepairs[0].rejectedReview.reviews[0].rawOutput.issues[0].repairDirection, poisonedPrescription);
  const interpretations = f.calls.filter(call => readRequest(call).taskScope?.kind === 'source-only-upstream-confirmation');
  assert.equal(interpretations.length, 1, 'one independent interpretation is added only for the rejected checkpoint');
  const source = readRequest(interpretations[0]);
  assert.equal(source.originalStory.script, script);
  assert.equal(source.currentEvent.description, actions[0]);
  assert.equal(source.previousEvent, null);
  assert.equal(source.currentSlot.eventId, source.currentEvent.id);
  assert.ok(!JSON.stringify(source).includes(poisonedPrescription), 'a critic prescription is not original-source evidence');
  const advice = readRequest(schedules[1]).completeContext.automaticRepair;
  assert.equal(advice.findings[0].diagnosis.proposedRepairDirection, directorSourceInterpretationFixture(interpretations[0]).shotRepairDirection);
  assert.equal(advice.findings[0].semanticApproval, false);
  assert.equal(advice.findings[0].pixelApproval, false);
  assert.ok(!JSON.stringify(advice.findings).includes(poisonedPrescription));
  assert.equal(p.ai.sourceConfirmations.length, 1);
  assert.equal(p.ai.sourceConfirmations[0].originalIssues[0].repairDirection, poisonedPrescription);
  assert.equal(p.ai.sourceConfirmations[0].semanticApproval, false);
  assert.equal(p.ai.sourceConfirmations[0].pixelApproval, false);
  assert.equal(p.planSemanticReview.checkpoints.length, 4); assert.ok(p.planSemanticReview.checkpoints.every(receipt => receipt.passed));
  assert.equal(p.plan.shots.some(shot => shot.continuity.end.actors.some(actor => actor.position === 'Wrong uncaused place')), false);
});

test('three current-shot rejections stop before later compilation and preserve the prior complete reviewed plan', async t => {
  const f = await fixture(t), prior = await plan(f); assert.equal(prior.ai.status, 'complete', prior.ai.error);
  const before = copy({ story: prior.story, plan: prior.plan, review: prior.planSemanticReview }), offset = f.calls.length;
  f.controls.semantic = (args, data) => ({ passed: false, summary: 'Explicit mocked unresolved current source result.', issues: [{ objectEvidence: [],
    shotIds: [data.completeShotDirections[0].id], reason: 'The current source approach result is not established.',
    repairDirection: 'Establish the allocated approach result before carrying it into the next event.', origin: 'shot_plan' }] });
  const p = await plan(f); assert.equal(p.ai.status, 'failed'); assert.equal(p.ai.errorCode, 'director_semantic_plan_repair_failed', p.ai.error);
  assert.deepEqual({ story: p.story, plan: p.plan, review: p.planSemanticReview }, before);
  const newCalls = f.calls.slice(offset), schedules = newCalls.filter(call => directorTimelineFixtureStage(call) === 'physics'), details = newCalls.filter(call => directorTimelineFixtureStage(call) === 'direction');
  assert.equal(schedules.length, 3); assert.equal(details.length, 3); assert.ok(schedules.every(call => readRequest(call).currentSlot.position === 1));
  const reviews = newCalls.filter(call => call.schema.properties?.passed !== undefined);
  assert.equal(reviews.length, 3); assert.ok(reviews.every(call => readRequest(call).reviewScope.kind === 'shot-checkpoint'));
  assert.equal(p.ai.semanticCheckpoints.length, 3); assert.ok(p.ai.semanticCheckpoints.every(receipt => !receipt.passed));
  assert.equal(p.ai.semanticRepairs.length, 2); assert.ok(p.ai.semanticRepairs.every(receipt => receipt.status === 'failed'));
  assert.equal(p.ai.sourceConfirmations.length, 3, 'each rejection is diagnosed independently, but the third cannot submit a third repair');
  assert.ok(p.ai.sourceConfirmations.every(receipt => receipt.target === 'repair-current-shot' && !receipt.semanticApproval && !receipt.pixelApproval));
});

test('global and nested checkpoint repairs remain independently bounded and retain all raw diagnostic receipts', async t => {
  const f = await fixture(t), prior = await plan(f); assert.equal(prior.ai.status, 'complete', prior.ai.error);
  const before = copy({ story: prior.story, plan: prior.plan, review: prior.planSemanticReview }), offset = f.calls.length;
  let globalReviews = 0, checkpointRejected = false;
  f.controls.semantic = (args, data) => {
    const local = data.reviewScope.kind === 'shot-checkpoint';
    if (!local) globalReviews++;
    if (!local || (globalReviews === 1 && !checkpointRejected && data.currentShotFocus.position === 1)) {
      if (local) checkpointRejected = true;
      const shotId = local ? data.completeShotDirections[0].id : args.schema.$defs.issue.properties.shotIds.items.enum[0];
      return { passed: false, summary: local ? 'Explicit nested current-shot source defect.' : 'Explicit unresolved whole-story source defect.',
        issues: [{ objectEvidence: [], shotIds: [shotId], reason: 'The current approach result is not established.',
          repairDirection: 'Establish this allocated source result before accepting its endpoint.', origin: 'shot_plan' }] };
    }
    return { passed: true, summary: 'Explicit mocked current text pass; no pixel approval.', issues: [] };
  };
  const p = await plan(f); assert.equal(p.ai.status, 'failed'); assert.equal(p.ai.errorCode, 'director_semantic_plan_repair_failed', p.ai.error);
  assert.deepEqual({ story: p.story, plan: p.plan, review: p.planSemanticReview }, before);
  const newCalls = f.calls.slice(offset), schedules = newCalls.filter(call => directorTimelineFixtureStage(call) === 'physics');
  assert.deepEqual(schedules.map(call => readRequest(call).currentSlot.position), [1, 2, 3, 4, 1, 1, 2, 3, 4, 1, 2, 3, 4]);
  assert.equal(newCalls.filter(call => directorTimelineFixtureStage(call) === 'direction').length, 13);
  assert.equal(newCalls.filter(call => call.schema.properties?.passed !== undefined).length, 16);
  assert.equal(globalReviews, 3); assert.equal(p.ai.semanticReviews.length, 3);
  assert.equal(p.ai.semanticCheckpoints.filter(receipt => !receipt.passed).length, 1);
  assert.equal(p.ai.semanticRepairs.length, 3, 'both global repairs must preserve the nested checkpoint repair receipt');
  assert.deepEqual(p.ai.semanticRepairs.map(receipt => receipt.repairNumber), [1, 1, 2]);
  assert.deepEqual(p.ai.semanticRepairs.map(receipt => receipt.source), ['whole-plan-semantic-review', 'shot-checkpoint-semantic-review', 'whole-plan-semantic-review']);
  assert.ok(p.ai.semanticRepairs.every(receipt => receipt.status === 'passed' && receipt.finishedAt));
  assert.equal(p.ai.semanticRepairs[0].rejectedReview.globalReview.rawOutput.passed, false);
  assert.equal(p.ai.semanticRepairs[1].rejectedReview.reviews[0].rawOutput.passed, false);
  assert.equal(p.ai.semanticRepairs[2].rejectedReview.globalReview.rawOutput.passed, false);
  assert.ok(p.ai.semanticReviews.every(receipt => receipt.globalReview.rawOutput.passed === false));
  assert.equal(p.ai.semanticReviews.at(-1).status, 'needs_changes');
});

test('canceling a provisional checkpoint rejects its late pass and never compiles a future shot or publishes partial approval', async t => {
  const f = await fixture(t), prior = await plan(f); assert.equal(prior.ai.status, 'complete', prior.ai.error);
  const before = copy({ story: prior.story, plan: prior.plan, review: prior.planSemanticReview }), offset = f.calls.length;
  const gate = f.createGate();
  f.controls.semantic = async () => { gate.arrived.resolve(); await waitForFixturePromise(gate.release.promise, { signal: t.signal, label: 'checkpoint response release' }); return { passed: true, summary: 'Late synthetic checkpoint pass.', issues: [] }; };
  try {
    await f.service.plan(prior.id, { revision: prior.revision }); await waitForFixtureGate(f, gate, t);
    const running = await f.read(); assert.deepEqual({ story: running.story, plan: running.plan, review: running.planSemanticReview }, before);
    f.service.cancelAi(prior.id); gate.release.resolve(); const p = await finish(f);
    assert.equal(p.ai.status, 'canceled'); assert.deepEqual({ story: p.story, plan: p.plan, review: p.planSemanticReview }, before);
    const newCalls = f.calls.slice(offset); assert.equal(newCalls.filter(call => directorTimelineFixtureStage(call) === 'physics').length, 1);
    assert.equal(newCalls.filter(call => directorTimelineFixtureStage(call) === 'direction').length, 1);
    assert.equal(newCalls.filter(call => call.schema.properties?.passed !== undefined).length, 1);
    assert.equal(p.ai.semanticCheckpoints?.length || 0, 0);
  } finally { gate.release.resolve(); }
});
test('a forged raw action in timed direction is rejected twice and cannot replace the previous complete plan or exact original story', async t => {
  const f = await fixture(t), prior = await plan(f); assert.equal(prior.ai.status, 'complete', prior.ai.error);
  const before = copy({ story: prior.story, plan: prior.plan, review: prior.planSemanticReview }), offset = f.calls.length;
  f.controls.repeated = true; const p = await plan(f);
  assert.equal(p.ai.status, 'failed'); assert.match(p.ai.error, /action.*not expected/);
  const writers = f.calls.slice(offset).filter(call => directorTimelineFixtureStage(call) === 'direction');
  assert.equal(writers.length, 2); assert.ok(writers.every(call => call.schema.properties?.action === undefined));
  assert.equal(p.ai.outputRepairs.length, 2);
  assert.ok(p.ai.outputRepairs.every(item => item.output.action === actions[0]));
  assert.equal(f.calls.slice(offset).filter(call => call.schema.properties?.firstPicture).length, 0);
  assert.deepEqual({ story: p.story, plan: p.plan, review: p.planSemanticReview }, before);
  assert.equal(p.plan.review.semanticApproval, false); assert.equal(p.plan.progressReview, undefined); assert.equal(p.execution, null);
});
test('one incomplete shot answer retries the same full scope once and retains its exact discarded partial output', async t => {
  const f = await fixture(t); f.controls.truncated = 1; const p = await plan(f); assert.equal(p.ai.status, 'complete', p.ai.error);
  const calls = f.calls.filter(call => directorTimelineFixtureStage(call) === 'direction'); assert.equal(calls.length, 5); assert.equal(calls[0].maxTokens, calls[1].maxTokens);
  const original = readRequest(calls[0]), retry = readRequest(calls[1]); assert.match(retry.correction, /discarded.*complete requested JSON.*Preserve all supplied facts/); delete retry.correction; assert.deepEqual(retry, original);
  assert.equal(p.ai.outputRepairs[0].partialOutput, '{"action":"Incomplete'); assert.equal(p.ai.outputRepairs[0].incomplete, true);
});
test('two malformed shot answers preserve raw witnesses without replacing the saved story or plan', async t => {
  const f = await fixture(t), prior = await plan(f), before = copy({ story: prior.story, plan: prior.plan }); f.controls.malformed = 2; const p = await plan(f);
  assert.equal(p.ai.status, 'failed'); assert.equal(p.ai.errorCode, 'invalid-ai-output'); assert.deepEqual({ story: p.story, plan: p.plan }, before);
  assert.equal(p.ai.outputRepairs.length, 2); assert.ok(p.ai.outputRepairs.every(item => item.rejectedOutput === '  {"action":"invalid",}  ' && item.syntaxDetail === 'Unexpected trailing comma'));
  const saved = await f.restart(); assert.deepEqual({ story: saved.story, plan: saved.plan }, before);
});
test('a late successful shot answer after cancellation cannot replace the saved production directions', async t => {
  const f = await fixture(t), prior = await plan(f), before = copy({ story: prior.story, plan: prior.plan }), gate = f.controls.gate = f.createGate();
  try {
    await f.service.plan(prior.id, { revision: prior.revision }); await waitForFixtureGate(f, gate, t); f.service.cancelAi(prior.id); gate.release.resolve(); const p = await finish(f);
    assert.equal(p.ai.status, 'canceled'); assert.deepEqual({ story: p.story, plan: p.plan }, before);
  } finally { gate.release.resolve(); }
});
test('saved passed text receipts cannot manufacture pixel approval or approve edited production directions', async t => {
  const f = await fixture(t); let p = await plan(f); const receipt = copy(p.plan.review), supplied = { ...copy(p.plan), progressReview: { status: 'passed', scope: 'preproduction-text', checks: [{ ending: true }] }, review: { ...receipt, semanticApproval: true, scope: 'sampled-video-pixels' } };
  p = await f.service.save(p.id, { revision: p.revision, plan: supplied }); assert.equal(p.plan.progressReview, undefined); assert.deepEqual(p.plan.review, receipt);
  const edited = copy(p.plan); edited.shots[1].action = 'Clara leaves the letter on the bench.'; edited.review = { ...receipt, semanticApproval: true }; p = await f.service.save(p.id, { revision: p.revision, plan: edited }); assert.equal(p.plan.review, undefined); assert.equal(p.plan.shots[1].action, edited.shots[1].action);
});
test('regeneration uses fresh writer endpoints instead of saved text-review receipts', async t => {
  const f = await fixture(t), first = await plan(f); f.controls.endpoint = 'Revised path position '; const second = await plan(f); assert.equal(second.ai.status, 'complete', second.ai.error);
  assert.ok(second.plan.shots.every(shot => !first.plan.shots.some(old => old.id === shot.id))); assert.equal(second.plan.shots[0].continuity.end.actors[0].position, 'Revised path position 1'); assert.deepEqual(second.plan.shots[1].continuity.start, second.plan.shots[0].continuity.end); assert.equal(second.plan.progressReview, undefined);
});
test('independent text progression helpers retain full 8K authorities and scoped states without claiming rendered quality', async t => {
  const f = await fixture(t), p = await plan(f), scopes = directorShotProgressScopes(p, p.plan, { contextTokens: 8192, separateChecks: true }); assert.equal(scopes.length, 10);
  for (const scope of scopes) { const messages = directorShotProgressMessages(p, p.plan, scope), data = JSON.parse(messages[1].content), schema = directorShotProgressSchema(scope);
    assert.equal(data.approvedStory.script, p.story.script); assert.equal(data.approvedStory.bible, p.story.bible); assert.equal(data.approvedStory.endingPrompt, p.story.endingPrompt); assert.equal(data.shots.length, 2); assert.equal(schema.properties?.progressChecks.required.length, 1); assert.match(messages[0].content, /not rendered film quality/);
    const raw = { progressChecks: Object.fromEntries(schema.properties?.progressChecks.required.map(category => [category, { verdict: 'passed', shotIds: [], correction: '' }])) }, result = normalizeDirectorShotProgress(validateLocalAiOutput(raw, schema), scope); assert.deepEqual(result.issues, []); assert.equal(result.filmPassed, undefined);
  }
});
test('independent state-review fingerprints require exact dependencies, model, scope and complete authored tail', async t => {
  const f = await fixture(t), p = await plan(f), reviewer = { id: 'writer', context: 8192, modelPath: 'writer.gguf' }, scope = directorShotStateReviewScopes(p, p.plan, { separateChecks: true, contextTokens: 8192 })[0], fingerprint = directorShotStateReviewInputFingerprint(p, p.plan, scope, reviewer);
  assert.equal(directorShotStateReviewInputFingerprint(copy(p), copy(p.plan), copy(scope), copy(reviewer)), fingerprint);
  for (const field of ['bible', 'script']) { const changed = copy(p); changed.story[field] += ' Keep the coat collar raised.'; assert.notEqual(directorShotStateReviewInputFingerprint(changed, p.plan, scope, reviewer), fingerprint); }
  for (const changed of [{ ...reviewer, id: 'another' }, { ...reviewer, context: 16384 }, { ...reviewer, modelPath: 'other.gguf' }]) assert.notEqual(directorShotStateReviewInputFingerprint(p, p.plan, scope, changed), fingerprint);
  assert.notEqual(directorShotStateReviewInputFingerprint(p, p.plan, { ...scope, id: scope.id + '_changed' }, reviewer), fingerprint);
  const authored = copy(p.plan); authored.shots[0].prompt = 'Preserve the complete authored direction. '.repeat(40) + 'Keep the distinctive hand placement.';
  const authoredScope = directorShotStateReviewScopes(p, authored, { separateChecks: true })[0], before = directorShotStateReviewInputFingerprint(p, authored, authoredScope, reviewer); assert.equal(JSON.parse(directorShotStateReviewMessages(p, authored, authoredScope)[1].content).shot.authoredPrompt, authored.shots[0].prompt);
  authored.shots[0].prompt = authored.shots[0].prompt.replace('hand placement.', 'foot placement.'); const tail = directorShotStateReviewScopes(p, authored, { separateChecks: true })[0]; assert.notEqual(directorShotStateReviewInputFingerprint(p, authored, tail, reviewer), before);
});
