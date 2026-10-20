import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { createDirectorService } from '../backend/director.mjs';
import { directorRecipeDurationLimits } from '../backend/director-execution.mjs';
import { directorScaffold, directorRequestedShotCount, normalizeDirectorPlan, normalizeDirectorShots, normalizeDirectorReferences } from '../backend/director-plan.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { normalizeDirectorNarrative } from '../backend/director-narrative.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { unpackDirectorPlanSemanticReviewFacts } from '../backend/director-plan-semantic-review.mjs';
import { directorContinuityFixture } from './helpers/director-continuity-fixture.mjs';
import { directorStoryCoverageFixture } from './helpers/director-story-coverage-fixture.mjs';
import { directorNativePropFixture, directorNativePropCoverageSchema } from './helpers/director-native-prop-fixture.mjs';
import { directorProgressionReviewEvidenceFixture, directorProgressionSpeechTemporalEvidenceFixture,
  directorProgressionSpeechTemporalFixture, directorFocusedProgressionRepairFixture } from './helpers/director-progression-review-evidence-fixture.mjs';
import { directorTimelineFixture, directorTimelineScheduleFixture, directorTimelineStartFixture, directorFirstPictureFixture, readDirectorTimelineRequest } from './helpers/director-timeline-fixture.mjs';

const ready = { ready: true, selectedModelIds: ['writer'], runtime: { installed: true }, models: [{ id: 'writer', name: 'Local writer', installed: true, context: 16384 }] };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const opening = () => ({ name: 'A journey home', idea: 'A woman follows a lost cat home, finds its owner, and returns to the station.', targetSeconds: 60, language: 'English', environmentId: 'env-test', recipeId: 'minimax-h3', videoSettings: { width: 640, height: 360, fps: 24, steps: 12, models: { primary: 'test-model' } } });
const nativeLtxCatalog = { recipes: [{ id: 'ltx23', limits: { frames: { min: 9, max: 241, step: 8, offset: 1 } } }] };
const referenceInputs = () => [
  { id: 'mara', sourceId: 'image-mara', label: 'Mara', role: 'character', description: 'A woman in a red coat.' },
  { id: 'village', sourceId: 'image-village', label: 'Village', role: 'location', description: 'A quiet hillside village.' },
];
const isStagingRequest = args => Boolean(args.schema.properties?.windows && !args.schema.properties?.dialogueWindows);
const isPhysicalStagingRequest = args => isStagingRequest(args) && Boolean(args.schema.properties?.connection);
const isPictureDirectionRequest = args => isStagingRequest(args) && !args.schema.properties?.connection;
const isCameraRequest = args => Boolean(args.schema.properties?.camera && !args.schema.properties?.continuity);
const isStoryCoverageRequest = args => Boolean(args.schema.properties?.checks?.items?.properties?.sourceRef
  || args.schema.properties?.checks?.items?.oneOf?.some(branch => branch.properties?.sourceRef));
const isSemanticReviewRequest = args => Boolean(args.schema.properties?.passed || isStoryCoverageRequest(args));
const isProgressionRequest = args => Boolean(args.schema.properties?.entries && !args.schema.properties?.sequence);
const isProgressionReviewRequest = args => Boolean(args.schema.properties?.sequence && args.schema.properties?.entries);
const planningWriterCalls = calls => calls.filter(call => !isSemanticReviewRequest(call));
function assertPlanningStages(calls, shotCount) {
  // Each slot has independently bounded detail, timed performance/source allocation, physical
  // START/END, picture/sound direction and first-picture requests. Reviews stay separate.
  for (const matches of [call => Boolean(call.schema.properties?.events),
    call => Boolean(call.schema.properties?.dialogueWindows && call.schema.properties?.windows),
    isPhysicalStagingRequest, isPictureDirectionRequest, call => Boolean(call.schema.properties?.firstPicture)]) {
    assert.equal(calls.filter(matches).length, shotCount);
  }
  const progressionPages = calls.filter(isProgressionRequest).length;
  const progressionReviews = calls.filter(isProgressionReviewRequest).length;
  assert.equal(planningWriterCalls(calls).length, shotCount * 5 + 3 + progressionPages + progressionReviews,
    'Five slot writers (detail, performance/allocation, physics, picture/sound, first picture) plus inventory, set and progression calls');
}
const readRequest = readDirectorTimelineRequest;
function assertLocalPlanningSampling(calls) {
  for (const call of calls) {
    const meaningReview = isProgressionReviewRequest(call) || isSemanticReviewRequest(call);
    const physicalSchedule = Boolean(call.schema.properties?.dialogueWindows && call.schema.properties?.windows);
    const interactionInventory = Boolean(call.schema.properties?.causalProps || call.schema.properties?.propStates);
    const groundedTranslation = meaningReview || physicalSchedule || interactionInventory || isPhysicalStagingRequest(call);
    assert.equal(call.samplingProfile, groundedTranslation ? 'grounded' : 'default',
      `Sampling profile for ${Object.keys(call.schema.properties).join(',')}`);
    assert.equal(call.reasoningTokens, groundedTranslation ? 1024 : 0,
      `Reasoning budget for ${Object.keys(call.schema.properties).join(',')}`);
  }
}
// These are transport/lifecycle fixtures, not real semantic or visual approval.
// The compact map and its independent typed review are separate calls, just as
// event elaboration and the eventual timed-plan review are separate stages.
function progressionFixture(request, args) {
  if (args.schema.properties.entries?.type === 'object' && request.requestedEventIds)
    return directorFocusedProgressionRepairFixture(request);
  const participantIds = request.originalStory.characters.map(actor => actor.id);
  const locationId = request.originalStory.locations[0].id;
  const actions = ['Mara sees the lost gray cat beside the station.',
    'Mara follows the gray cat along the village path.',
    'Mara reaches the house with the gray cat.',
    'Mara hands the gray cat to its owner.',
    'Mara turns back toward the station.'];
  let preceding = request.previousEntries.at(-1)?.result || 'Mara is beside the station before seeing the lost cat.';
  const speechOwnership = Object.fromEntries(request.sourceSpeech.map(line => [String(line.sourceIndex),
    request.noSpeech || line.characterId === null ? { usage: 'context', eventId: null, characterId: null }
      : { usage: 'spoken', eventId: request.slots[Math.min(request.slots.length - 1,
        Math.floor(line.sourceIndex * request.slots.length / request.sourceSpeech.length))].eventId, characterId: line.characterId || '' }]));
  return { ...(args.schema.properties.speechOwnership ? { speechOwnership } : {}), entries: request.requestedEntries.map(slot => {
    const index = request.slots.findIndex(item => item.eventId === slot.eventId);
    const development = index === request.slots.length - 1 ? request.originalStory.endingPrompt
      : actions[Math.min(actions.length - 1, Math.floor(index * actions.length / Math.max(1, request.slots.length - 1)))];
    const speechAssignments = request.noSpeech ? [] : request.sourceSpeech.filter(line => line.characterId !== null
      && Math.min(request.slots.length - 1, Math.floor(line.sourceIndex * request.slots.length / request.sourceSpeech.length)) === index)
      .map(line => ({ sourceIndex: line.sourceIndex, characterId: line.characterId || '' }));
    const entry = { eventId: slot.eventId, incoming: preceding, development, result: development,
      characterIds: [...new Set([...participantIds, ...speechAssignments.map(line => line.characterId).filter(Boolean)])],
      locationId, newDialogue: [] };
    preceding = entry.result; return entry;
  }) };
}
function progressionReviewFixture(request) {
  const judgment = () => ({ verdict: 'coherent', reason: 'The explicit lifecycle map preserves this fixture source and preceding result.', revisionInstructions: '' });
  return { ...directorProgressionReviewEvidenceFixture(request, judgment), sequence: judgment(), entries: request.proposedProgression.map((entry, index) => ({ eventId: entry.eventId,
    trace: { opening: entry.incoming, change: entry.development, closing: entry.result,
      nextOpening: request.proposedProgression[index + 1]?.incoming || 'The fixture ends.' },
    participantIds: structuredClone(entry.characterIds), progression: judgment(), casting: judgment() })),
    speech: Object.fromEntries(request.speechComparisons.map(line => ({ sourceIndex: line.sourceIndex,
        temporalEvidence: directorProgressionSpeechTemporalEvidenceFixture(request, line.sourceIndex),
      temporalTrace: directorProgressionSpeechTemporalFixture(request, line.sourceIndex),
      usage: line.proposedAssignment ? 'spoken' : 'context', speakerId: line.proposedAssignment?.characterId ?? null,
      eventId: line.proposedAssignment?.eventId ?? null, comparison: judgment() })).map(row => [String(row.sourceIndex), row])),
    summary: 'Explicit mocked whole-film progression review; no native or pixel approval.' };
}
function outputFor(args) {
  const storyCoverage = directorStoryCoverageFixture(args); if (storyCoverage) return storyCoverage;
  if (args.schema.properties?.firstPicture && !args.schema.properties?.windows) return directorFirstPictureFixture(args);
  if (isSemanticReviewRequest(args)) return { passed: true, summary: 'Explicit mocked whole-plan text review; no pixel approval.', issues: [] };
  const request = readRequest(args);
  if (args.schema.properties?.causalProps) {
    const output = directorContinuityFixture(null, args);
    if (!request.newIdentityIds) return output;
    const coverage = directorNativePropCoverageSchema(args.schema);
    return directorNativePropFixture(args.schema, output.causalProps.map(({ description, ...prop }, index) => {
      delete prop.id;
      const retained = [...(request.proposedRegistry || []), ...request.previouslyBuiltProps].find(item => item.description === description);
      return { ...prop, id: retained?.id || request.newIdentityIds[index], description,
        ...(coverage ? { usedByEventIds: request.events.map(event => event.id) } : {}) };
    }));
  }
  if (args.schema.properties?.propStates) return directorContinuityFixture(null, args);
  if (isProgressionRequest(args)) return progressionFixture(request, args);
  if (isProgressionReviewRequest(args)) return progressionReviewFixture(request);
  if (args.schema.properties?.actors && args.schema.$defs?.judgment) return { actors: Object.fromEntries(Object.entries(request.proposal.actors).map(([id, actor]) => {
    const judgment = { verdict: 'grounded', reason: 'The explicit lifecycle fixture ties the selected cue to this actor and starting mode.',
      correction: '' };
    return [id, { sourceCueId: actor.sourceCueId, cueOwnership: { ...judgment }, modeCompatibility: { ...judgment } }];
  })) };
  if (args.schema.properties?.cues) return { cues: Object.fromEntries(request.sourceCues.filter(cue => !request.requestedCueIndices
    || request.requestedCueIndices.includes(cue.index)).map(cue => [String(cue.index), {
    parts: [{ startOffset: cue.startOffset, endOffset: cue.endOffset, role: 'performed-event',
      evidence: 'This lifecycle fixture preserves the exact cue without claiming semantic or pixel quality.' }],
  }])) };
  if (args.schema.properties?.actors && args.schema.$defs?.initialCast) { const openingCue=request.sourceCues.find(cue => cue.locationId === request.locationId
      && cue.startOffset >= request.openingRange.startOffset && cue.endOffset <= request.openingRange.endOffset);
    assert.ok(openingCue, JSON.stringify({locationId:request.locationId,openingRange:request.openingRange,sourceCues:request.sourceCues}));
    return { actors: Object.fromEntries(request.actors.map(actor => [actor.id, {
    mode: 'opening-present', sourceCueId: openingCue.id,
    evidence: 'The lifecycle fixture establishes this actor physically ready at its opening; no native quality is approved.',
  }])) }; }
  if (args.schema.properties?.dialogueWindows) {
    const start = directorTimelineStartFixture(args);
    // Independently author this lifecycle's new set; do not recover an
    // unapproved prepared START that the real writer was deliberately not sent.
    const actors = request.openingActorsRequired && (!request.startingState || !start.actors.length)
      ? request.currentEvent.characterIds.map(id => ({ id, position: 'Beside the station.',
        facing: 'Toward the doorway.', travel: 'Stopped.', pose: 'Standing upright.' })) : start.actors;
    return directorTimelineScheduleFixture(args, { openingActors: actors,
      endActors: actors.map(actor => ({ ...actor,
        position: request.finalShot ? 'Beside the station after returning.' : 'Along the path after event ' + request.currentSlot.position + '.' })),
      connection: request.openingActorsRequired ? 'cut' : 'continue' });
  }
  if (args.schema.properties?.issues) return { summary: 'The mocked plan follows its causal story.', issues: [], ...(args.schema.properties?.hasMore ? { hasMore: false } : {}) };
  if (args.schema.properties?.characters) return args.schema.properties.beats
    ? testStory(request.references || [], request.currentStory)
    : narrativeFixture(request.authority?.references || [], request.previousNarrative);
  if (args.schema.properties?.events) { const slot=request.currentSlot,index=slot.position-1,entry=request.currentProductionEntry,event = { id: slot.beatId,
    title: 'The next step ' + (index + 1), description: entry?.development || (request.finalSlot
      ? request.confirmedNarrative.endingPrompt : 'Mara follows the gray cat along the village path.'),
    cause: entry?.incoming || (index ? 'The preceding village action has finished.' : 'Mara sees the lost gray cat.'),
    result: entry?.result || (request.finalSlot ? request.confirmedNarrative.endingPrompt : 'Mara has reached the next point along the path.'),
    characterIds: entry?.characterIds || request.confirmedNarrative.characters.map(actor => actor.id),
    locationId: entry?.locationId || request.confirmedNarrative.locations[0].id, dialogue: [],
    dialogueDelivery: Object.fromEntries((entry?.dialogue || []).map((line,index) => [String(index),line.delivery])) };
    return { events: [Object.fromEntries(Object.keys(args.schema.properties.events.items.properties).map(key => [key, event[key]]))] }; }
  if (args.schema.properties?.layoutSourceId && args.schema.properties?.axis) { const cue=request.sourceCues.find(cue => request.openingSource.openingCueIds.includes(cue.id));
    assert.ok(cue, 'The prepared world fixture needs the actual source-bound opening cue.');
    return { layoutSourceId: request.task.locationId,
    openingStill: 'Mara in her red coat stands in the quiet hillside village, looking toward the gray cat before following it.',
    axis: { fromLandmarkId: request.setLandmarks[0].id, toLandmarkId: request.setLandmarks[1].id, filmingSide: 'near' },
    initialActors: Object.fromEntries(request.confirmedNarrative.characters.map(actor => [actor.id, {
      presence: 'in-scene', position: 'Beside the station.', facing: 'Toward the doorway.', travel: 'Stopped.', pose: 'Standing upright.',
      sourceCueId: cue.id,
    }])), ...(args.schema.properties.props ? { props: [] } : {}) }; }
  if (isStagingRequest(args)) return directorTimelineFixture(args);
  if (isCameraRequest(args)) {
    const physical = request.physicalStage;
    return { camera: { shotSize: 'medium', angle: 'eye-level', movement: args.schema.properties.camera.properties.movement.const || 'static',
      focusEntityId: physical.continuity.start.actors[0]?.id || physical.continuity.end.actors[0]?.id || physical.locationId,
      frameCast: { startIds: physical.continuity.start.actors.map(actor => actor.id), endIds: physical.continuity.end.actors.map(actor => actor.id) } } };
  }
  if (args.schema.properties?.scenes) {
    return { title: 'The way home', synopsis: 'A woman follows the cat to its owner and returns to the station.', bible: 'Mara wears a red coat throughout. The gray cat and village remain consistent.', script: 'Mara sees the gray cat, follows it to a nearby house, hands it to its owner, and returns to the station.', endingPrompt: 'Mara arrives back at the station and comes to rest beside the platform.', scenes: request.allocation.map(scene => ({ id: scene.id, title: 'Following the cat', description: 'Mara follows the cat through the village and reaches the owner.' })) };
  }
  const shots = request.requestedShots.map((shot, index) => ({ id: shot.id, duration: shot.duration, title: `The next step ${index + 1}`, description: 'Mara follows the cat to the next doorway, reaching the open gate.', prompt: 'Mara in her red coat walks toward the gray cat, follows it through the open gate and stops at the doorway. A medium tracking camera moves beside her until both come to rest.', connection: request.previousShot || index ? 'continue' : 'cut',
    beatId: shot.beatId || request.currentShots?.find(item => item.id === shot.id)?.beatId || 'home', startState: 'Mara waits beside the gate.', action: 'Mara follows the cat toward its owner.', endState: 'Mara stops at the owner doorway.', characterIds: ['mara'], locationId: 'village', dialogue: [], sound: { ambience: '', effects: '', music: '' }, ...(request.references.length ? { referenceIds: request.references.map(item => item.id) } : {}) }));
  for (const shot of shots) if (request.endingPrompt && shot.id === request.finalShotId) shot.prompt += ' ' + request.endingPrompt;
  if (request.currentShots) {
    shots.forEach(shot => { const original = request.currentShots.find(item => item.id === shot.id); shot.connection = original.connection; shot.title = original.title + ' revised'; shot.prompt = 'Mara follows the cat, then turns toward the owner before stopping. A medium tracking view follows the action.'; shot.action += ' She turns toward the owner before stopping.'; if (original.continuity) {
      shot.continuity = Object.fromEntries(['groupId','start','end','transitionReason'].map(key=>[key,structuredClone(original.continuity[key])]));
      const currentGroup = request.continuityContext?.groups?.find(group=>group.locationId===shot.locationId); if(currentGroup) shot.continuity.groupId=currentGroup.id;
    } if (original.camera) shot.camera = structuredClone(original.camera); });
    return { shots, appliedCommentIds: request.comments.map(comment => comment.id) };
  }
  return { shots };
}
function narrativeFixture(references = [], previous) {
  const full = testStory(references, previous);
  return { ...Object.fromEntries(['title', 'synopsis', 'bible', 'script', 'endingPrompt'].map(key => [key, full[key]])),
    characters: full.characters.map(({ id, name, appearance, referenceIds }) => ({ id, name, appearance, referenceIds })),
    locations: full.locations.map(({ id, name, description, referenceIds }) => ({ id, name, description, referenceIds })) };
}
function testStory(references = [], previous) {
  if (previous) return {
    ...Object.fromEntries(['title', 'synopsis', 'bible', 'script', 'endingPrompt', 'characters', 'locations', 'beats'].map(key => [key, structuredClone(previous[key])])),
    ...(previous.continuity ? { continuity: { objective: previous.continuity.objective, groups: structuredClone(previous.continuity.groups) } } : {}),
  };
  return { title: 'The way home', synopsis: 'A woman follows the cat to its owner and returns to the station.', bible: 'Mara wears a red coat throughout. The gray cat and village remain consistent.', script: 'Mara sees the gray cat, follows it to a nearby house, hands it to its owner, and returns to the station.', endingPrompt: 'Mara arrives back at the station and comes to rest beside the platform.',
    characters: [{ id: 'mara', name: 'Mara', appearance: 'A woman in a red coat.', imagePrompt: 'A full-body woman in a red coat.', referenceIds: references.filter(item => item.role === 'character').map(item => item.id) }],
    locations: [{ id: 'village', name: 'Village', description: 'A quiet hillside village.', imagePrompt: 'A quiet hillside village with a station.', referenceIds: references.filter(item => item.role === 'location').map(item => item.id) }],
    beats: [{ id: 'home', title: 'The journey home', description: 'Mara follows the gray cat to its owner and returns to the station.', cause: 'The lost cat needs to find its owner.', result: 'Mara finds the owner and returns to the station.', weight: 1, characterIds: ['mara'], locationId: 'village', referenceIds: references.map(item => item.id) }] };
}
// These lifecycle/admission tests isolate planning with a confirmed complete
// narrative fixture. It is a test setup, not semantic or native-film approval;
// public story creation is exercised by separate service and UI lifecycle tests.
async function seedConfirmedFixture(f, id) {
  let project = await f.service.read(id);
  if (!project.story || project.story.status !== 'confirmed') {
    project.story = { ...normalizeDirectorNarrative(narrativeFixture(project.references), project), status: 'confirmed', confirmedAt: new Date().toISOString() };
    const db = new DatabaseSync(path.join(f.dataDir, 'director', 'director.sqlite3'));
    db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(project), id); db.close();
  }
  return project;
}
async function planConfirmedFixture(f, id, body = {}) {
  await seedConfirmedFixture(f, id);
  return f.service.plan(id, body);
}
function runtimeFixture(respond = outputFor, state = ready) {
  return { calls: [], closeCalls: 0, async status() { return structuredClone(state); }, async generate(args) {
    this.calls.push(args);
    const properties = args.schema.properties || {}, scoped = args.schema.oneOf || properties.pairs
      || properties.locationRoles || properties.replacementPremise
      || (properties.ending && properties.objective) || properties.landmarks
      || (properties.imagePrompt && !properties.characters);
    const output = directorContinuityFixture(scoped || properties.passed || properties.checks
      || properties.progressChecks || properties.verdict ? null : await respond(args), args);
    validateLocalAiOutput(output, args.schema); return output;
  }, async close() { this.closeCalls++; } };
}
async function fixture(t, runtime = runtimeFixture(), options = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-director-test-'));
  let service = await createDirectorService({ dataDir, runtime, pollMs: 2, ...options });
  t.after(async () => { await service?.close(); assert.ok(path.resolve(dataDir).startsWith(path.resolve(os.tmpdir()) + path.sep)); await rm(dataDir, { recursive: true, force: true }); });
  // Execution-only fixtures below own manual directions, independently of the
  // sequential managed-film production service tested by the JIT fixtures.
  return { dataDir, runtime, manualExecution: Boolean(typeof options.execution?.generate === 'function' && !options.production), get service() { return service; }, async restart(change) { await service.close(); service = null; await change?.(); service = await createDirectorService({ dataDir, runtime, pollMs: 2, ...options }); } };
}
async function until(read, predicate = project => !['queued', 'running'].includes(project.ai?.status)) {
  for (let index = 0; index < 500; index++) { const project = await read(); if (predicate(project)) return project; await tick(); }
  throw new Error('Director did not reach the expected state.');
}
async function planned(f, body = opening()) {
  if (f.manualExecution) {
    const shots = directorScaffold(body.targetSeconds).flatMap(scene=>scene.shots).map(shot=>({id:shot.id,scene:shot.scene,duration:shot.duration,
      title:'Manual village action',description:'Mara follows the cat through the village.',prompt:'Mara in a red coat follows the gray cat through the village and stops beside the doorway.',connection:'cut',referenceIds:(body.references||[]).map(item=>item.id)}));
    const manual = await f.service.create({...body,plan:{title:'Manual journey',synopsis:'A manual journey home.',bible:'Mara wears a red coat.',shots}});
    assert.equal(manual.story,null);assert.equal(manual.plan.storyId,undefined);return manual;
  }
  const project = await f.service.create(body);
  const queued = await planConfirmedFixture(f, project.id, { revision: project.revision });
  let finished = await until(() => f.service.read(queued.id));
  assert.equal(finished.ai.status, 'complete', finished.ai.error);
  return finished;
}
test('Director saved work records automatic provenance and keeps a manual marker through later autosaves and restart', async t => {
  const f = await fixture(t); let project = await f.service.create(opening());
  assert.equal(project.saveKind, 'auto'); assert.equal(project.deletedAt, null);
  assert.equal(project.savedAt, project.updatedAt); assert.ok(Number.isFinite(Date.parse(project.savedAt)));
  const firstRevision = project.revision;
  project = await f.service.save(project.id, { revision: project.revision, saveKind: 'manual' });
  assert.equal(project.saveKind, 'manual'); assert.equal(project.revision, firstRevision + 1);
  project = await f.service.save(project.id, { revision: project.revision, saveKind: 'auto', idea: 'A traveler finds the cat and safely returns it to its owner.' });
  assert.equal(project.saveKind, 'manual'); assert.equal(project.savedAt, project.updatedAt);
  const saved = structuredClone(project);
  assert.deepEqual(await f.service.save(project.id, { revision: project.revision, saveKind: 'auto' }), saved);
  await assert.rejects(f.service.save(project.id, { revision: project.revision, saveKind: 'other', name: 'Must not save' }), { statusCode: 400 });
  await assert.rejects(f.service.create({ saveKind: null }), { statusCode: 400 });
  await f.restart();
  assert.deepEqual(await f.service.read(project.id), saved); assert.deepEqual(f.service.list().items, [saved]);
});

test('Director work written before provenance metadata reads as automatic without rewriting authored content', async t => {
  const f = await fixture(t); const project = await f.service.create({ ...opening(), references: referenceInputs() });
  let originalPayload;
  await f.restart(() => {
    const db = new DatabaseSync(path.join(f.dataDir, 'director', 'director.sqlite3'));
    const value = JSON.parse(db.prepare('SELECT payload FROM director_projects WHERE id=?').get(project.id).payload);
    delete value.saveKind; delete value.savedAt; delete value.deletedAt;
    originalPayload = JSON.stringify(value);
    db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(originalPayload, project.id); db.close();
  });
  const read = await f.service.read(project.id);
  assert.equal(read.saveKind, 'auto'); assert.equal(read.savedAt, project.updatedAt); assert.equal(read.deletedAt, null);
  assert.equal(read.revision, project.revision); assert.deepEqual(read.references, project.references);
  const db = new DatabaseSync(path.join(f.dataDir, 'director', 'director.sqlite3'), { readOnly: true });
  assert.equal(db.prepare('SELECT payload FROM director_projects WHERE id=?').get(project.id).payload, originalPayload); db.close();
});

test('Director soft delete and restore preserve authored work, completed takes and exports without consulting its old engine', async t => {
  let environmentChecks = 0;
  const execution = {
    async ensure(p) { return { ownerId: p.id, environmentId: p.environmentId, executionEnvironmentId: 'current-engine', videoProjectId: 'owned-video', status: 'ready' }; },
    async generate(p) { return { ...p.execution, status: 'complete', run: { status: 'complete' },
      shots: [{ id: p.plan.shots[0].id, takes: [{ promptId: 'saved-take', status: 'complete', files: [{ filename: 'clip.mp4' }] }] }],
      videoProject: { scenes: [{ candidates: [{ promptId: 'saved-take', status: 'complete' }] }], timeline: [{ source: { promptId: 'saved-take' } }] }, exports: [{ id: 'saved-export', status: 'complete', filename: 'movie.mp4' }] }; },
    async snapshot(p) { return p.execution; },
  };
  const f = await fixture(t, runtimeFixture(), { execution, getEnvironment: async id => { environmentChecks++; assert.equal(id, 'current-engine'); return { id }; } });
  let p = await planned(f, { ...opening(), references: referenceInputs() });
  p = await f.service.save(p.id, { revision: p.revision, saveKind: 'manual', comments: [{ shotId: p.plan.shots[0].id, text: 'Keep the red coat.' }] });
  p = await f.service.generate(p.id, { revision: p.revision, executionEnvironmentId: 'current-engine' }); p = await f.service.read(p.id);
  const before = structuredClone(p), checksBeforeDelete = environmentChecks;
  const removed = await f.service.delete(p.id, { revision: p.revision });
  assert.equal(removed.saveKind, 'manual'); assert.ok(Number.isFinite(Date.parse(removed.deletedAt)));
  assert.equal(removed.revision, before.revision + 1); assert.equal(removed.savedAt, before.savedAt);
  assert.deepEqual(f.service.list().items, []); assert.deepEqual(f.service.list({ includeDeleted: true }).items, [removed]);
  for (const request of [() => f.service.read(p.id), () => f.service.save(p.id, { revision: removed.revision, name: 'Changed' }), () => planConfirmedFixture(f, p.id, {}), () => f.service.generate(p.id, {}), () => f.service.export(p.id, {})]) await assert.rejects(request(), { code: 'director_project_deleted' });
  assert.deepEqual(await f.service.delete(p.id, { revision: removed.revision }), removed);
  await f.restart();
  assert.deepEqual(f.service.list().items, []); assert.deepEqual(f.service.list({ includeDeleted: true }).items, [removed]);
  const restored = await f.service.restore(p.id, { revision: removed.revision });
  assert.equal(restored.deletedAt, null); assert.equal(restored.revision, removed.revision + 1); assert.equal(environmentChecks, checksBeforeDelete);
  const content = item => { const { revision, updatedAt, deletedAt, ...kept } = item; return kept; };
  assert.deepEqual(content(restored), content(before)); assert.deepEqual(await f.service.read(p.id), restored);
  const db = new DatabaseSync(path.join(f.dataDir, 'director', 'director.sqlite3'), { readOnly: true });
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM director_projects').get().count, 1); db.close();
});

test('Director delete and restore require the current revision and accept only the explicit saved work action', async t => {
  const f = await fixture(t); let p = await f.service.create(opening());
  for (const body of [{}, { revision: p.revision - 1 }]) await assert.rejects(f.service.delete(p.id, body), { code: 'director_revision_conflict' });
  await assert.rejects(f.service.delete(p.id, { revision: p.revision, deletedAt: '2026-01-01' }), { statusCode: 400 });
  assert.deepEqual(await f.service.read(p.id), p);
  const route = `/api/director/projects/${p.id}`;
  p = (await f.service.handle({ method: 'POST', path: route + '/delete', body: { revision: p.revision } })).data;
  await assert.rejects(f.service.restore(p.id, {}), { code: 'director_revision_conflict' });
  await assert.rejects(f.service.restore(p.id, { revision: p.revision - 1 }), { code: 'director_revision_conflict' });
  await assert.rejects(f.service.restore(p.id, { revision: p.revision, name: 'Forged' }), { statusCode: 400 });
  assert.equal((await f.service.handle({ method: 'GET', path: '/api/director/projects', query: new URLSearchParams('includeDeleted=true') })).data.items[0].deletedAt, p.deletedAt);
  assert.equal((await f.service.handle({ method: 'GET', path: '/api/director/projects', query: { includeDeleted: 'false' } })).data.items.length, 0);
  for (const query of [new URLSearchParams('includeDeleted=1'), { unrelated: 'true' }]) await assert.rejects(f.service.handle({ method: 'GET', path: '/api/director/projects', query }), { statusCode: 400 });
  assert.throws(() => f.service.list({ includeDeleted: 1 }), { statusCode: 400 });
  p = (await f.service.handle({ method: 'POST', path: route + '/restore', body: { revision: p.revision } })).data;
  assert.equal(p.deletedAt, null); assert.equal(f.service.list().items.length, 1);
});

test('Director deleted work remains recoverable beyond the active project limit and does not consume active capacity', async t => {
  const f = await fixture(t);
  const first = await f.service.create({ name: 'Recover this work' });
  const deleted = await f.service.delete(first.id, { revision: first.revision });
  let last;
  for (let index = 0; index < 300; index++) last = await f.service.create({ name: 'Active work ' + index });
  assert.equal(f.service.list().items.length, 300); assert.equal(f.service.list({ includeDeleted: true }).items.length, 301);
  assert.deepEqual(f.service.list({ includeDeleted: true }).items.find(item => item.id === first.id), deleted);
  await assert.rejects(f.service.create({ name: 'Beyond the active limit' }), { statusCode: 409 });
  await assert.rejects(f.service.restore(first.id, { revision: deleted.revision }), { statusCode: 409 });
  assert.equal(f.service.list({ includeDeleted: true }).items.find(item => item.id === first.id).revision, deleted.revision);
  await f.service.delete(last.id, { revision: last.revision });
  const restored = await f.service.restore(first.id, { revision: deleted.revision });
  assert.equal(restored.name, first.name); assert.equal(restored.deletedAt, null); assert.equal(f.service.list().items.length, 300);
});

test('Director deleting is guarded during AI admission, inference and cancellation until its worker has stopped', async t => {
  const catalog = deferred(), inference = deferred();
  const f = await fixture(t, runtimeFixture(async args => { await inference.promise; return outputFor(args); }), { modelState: async () => { await catalog.promise; return ready; } });
  let p = await f.service.create(opening());
  const starting = planConfirmedFixture(f, p.id, { revision: p.revision }); await tick();
  await assert.rejects(f.service.delete(p.id, { revision: p.revision }), { code: 'director_project_active' });
  catalog.resolve(); p = await starting; await tick(); assert.equal(f.runtime.calls.length, 1);
  p = await f.service.read(p.id);
  await assert.rejects(f.service.delete(p.id, { revision: p.revision }), { code: 'director_project_active' });
  p = f.service.cancelAi(p.id);
  await assert.rejects(f.service.delete(p.id, { revision: p.revision }), { code: 'director_project_active' });
  inference.resolve(); await tick(); p = await f.service.read(p.id);
  const deleted = await f.service.delete(p.id, { revision: p.revision }); assert.ok(deleted.deletedAt); assert.equal(deleted.ai.status, 'canceled');
});

test('Director deleting protects pending video admission, running generation, active exports and queued takes', async t => {
  const admission = deferred(), exportStarted = deferred(); let finishExport = false, queuedTake = true;
  const execution = {
    async ensure(p) { await admission.promise; return { ownerId: p.id, environmentId: p.environmentId, videoProjectId: 'owned-video', status: 'ready' }; },
    async generate(p) { return { ...p.execution, status: 'running', run: { status: 'running' } }; },
    async stop(p) { return { ...p.execution, status: 'canceled', run: { status: 'canceled' } }; },
    async export(p) { await exportStarted.promise; return { ...p.execution, status: 'exporting', exports: [{ status: 'exporting' }] }; },
    async snapshot(p) { return finishExport ? { ...p.execution, status: 'complete', exports: [{ status: 'complete' }], videoProject: { scenes: [{ candidates: [{ promptId: 'orphaned-take', status: queuedTake ? 'queued' : 'complete' }] }] } } : p.execution; },
  };
  const f = await fixture(t, runtimeFixture(), { execution, pollMs: 10000 }); let p = await planned(f);
  const generating = f.service.generate(p.id, { revision: p.revision }); await tick();
  await assert.rejects(f.service.delete(p.id, { revision: p.revision }), { code: 'director_project_active' });
  admission.resolve(); p = await generating;
  await assert.rejects(f.service.delete(p.id, { revision: p.revision }), { code: 'director_project_active' });
  p = await f.service.stop(p.id, { revision: p.revision });
  const exporting = f.service.export(p.id, { revision: p.revision }); await tick();
  await assert.rejects(f.service.delete(p.id, { revision: p.revision }), { code: 'director_project_active' });
  exportStarted.resolve(); p = await exporting;
  await assert.rejects(f.service.delete(p.id, { revision: p.revision }), { code: 'director_project_active' });
  finishExport = true; p = await f.service.read(p.id); assert.equal(p.execution.status, 'complete');
  await assert.rejects(f.service.delete(p.id, { revision: p.revision }), { code: 'director_project_active' });
  queuedTake = false; p = await f.service.read(p.id);
  assert.ok((await f.service.delete(p.id, { revision: p.revision })).deletedAt);
});

test('a pending Director execution snapshot cannot change or revive deleted saved work', async t => {
  let hold = null;
  const execution = {
    async ensure(p) { return { ownerId: p.id, environmentId: p.environmentId, videoProjectId: 'owned-video', status: 'ready' }; },
    async generate(p) { return { ...p.execution, status: 'complete' }; },
    async snapshot(p) { if (hold) { const pending = hold; hold = null; await pending.promise; return { ...p.execution, planChanged: true }; } return p.execution; },
  };
  const f = await fixture(t, runtimeFixture(), { execution }); let p = await planned(f);
  p = await f.service.generate(p.id, { revision: p.revision }); p = await f.service.read(p.id);
  hold = deferred(); const pending = hold, reading = f.service.read(p.id); await tick();
  const deleted = await f.service.delete(p.id, { revision: p.revision });
  pending.resolve(); await assert.rejects(reading, { code: 'director_project_deleted' });
  assert.deepEqual(f.service.list({ includeDeleted: true }).items, [deleted]);
  await f.restart(); assert.deepEqual(f.service.list({ includeDeleted: true }).items, [deleted]);
});

test('Director story planning catalogs and invokes the current Comfy engine without changing saved ownership', async t => {
  const catalogCalls = [], encoder = runtimeFixture(), engine = 'live-engine';
  const managed = runtimeFixture();
  Object.defineProperty(managed, 'contextAdmission', { get() { throw new Error('A Comfy writer cannot claim the managed native tokenizer capability.'); } });
  const f = await fixture(t, managed, {
    textEncoderRuntime: encoder,
    modelState: async env => {
      catalogCalls.push(env);
      return { ready: true, models: [{ id: 'live-encoder', provider: 'comfy', environmentId: engine, context: 16384, available: true, installed: true, compatibility: 'supported' }] };
    },
  });
  const p = await f.service.create(opening());
  await planConfirmedFixture(f, p.id, { revision: p.revision, executionEnvironmentId: engine, modelId: 'live-encoder' });
  const finished = await until(() => f.service.read(p.id));
  assert.equal(finished.ai.status, 'complete', finished.ai.error); assert.equal(finished.environmentId, 'env-test');
  assert.equal(finished.ai.executionEnvironmentId, engine);
  assert.deepEqual(catalogCalls, [engine]); assert.ok(encoder.calls.every(call => call.environmentId === engine));
  assert.equal(managed.calls.length, 0, 'The exact Comfy writer and reviewers never substitute the managed runtime.');
  assert.equal(f.service.activityJobs()[0].input.environmentId, engine);
  await assert.rejects(planConfirmedFixture(f, p.id, { executionEnvironmentId: '../../unsafe' }), error => error.statusCode === 400);
});

test('references enter bounded story and shot calls with stable selected identities, and scoped revisions preserve the remaining draft', async t => {
  const runtime = runtimeFixture(args => {
    const result = outputFor(args), request = readRequest(args);
    if (result.shots) for (const shot of result.shots) {
      shot.referenceIds = ['village', 'mara'];
      shot.prompt = '<Picture 1> walks through <Picture 2>, opens the gate and stops beside the cat. The camera follows her.' + (shot.id === request.finalShotId ? ' ' + request.endingPrompt : '');
    }
    if (result.events && args.schema.properties.events.items.properties.description) for (const event of result.events) event.description = '<Reference mara> follows the cat through <Reference village> and stops at the next point.';
    assert.equal((request.authority?.references || request.userAuthority?.references || request.references || request.humanAuthority?.references || request.CURRENT?.humanAuthority?.references)[0].label, 'Mara');
    if (result.shots) assert.equal(request.references[0].token, '<Reference mara>');
    return result;
  });
  const f = await fixture(t, runtime);
  let p = await f.service.create({ ...opening(), references: referenceInputs() });
  await planConfirmedFixture(f, p.id, { revision: p.revision }); p = await until(() => f.service.read(p.id));
  assert.equal(p.ai.status, 'complete', p.ai.error); assertPlanningStages(runtime.calls, p.plan.shots.length);
  assert.equal(p.plan.review.semanticApproval, false); assert.equal(runtime.calls.filter(call => call.schema.properties?.issues && !call.schema.properties?.checks && !isSemanticReviewRequest(call)).length, 0);
  assert.ok(runtime.calls.some(isSemanticReviewRequest), 'Automatic planning must inspect textual meaning, independently of structural validation.');
  assert.equal(p.planSemanticReview?.status, 'passed');
  assert.deepEqual(p.plan.shots[0].referenceIds, ['mara', 'village']);
  assert.match(p.plan.shots[0].prompt, /Scene character identities: mara/);
  assert.match(p.plan.shots[0].prompt, /Camera-visible identities at opening: mara\. Camera-visible identities at ending: mara\./);
  assert.match(p.plan.shots[0].prompt, /Current location identity: village/);
  assert.match(p.plan.shots[0].promptProvenance.rawPrompt, /^<Reference mara> follows the cat through <Reference village>/);
  p.plan.shots[1].sourceId = 'manual-start';
  p = await f.service.save(p.id, { revision: p.revision, plan: p.plan, comments: [{ shotId: p.plan.shots[1].id, text: 'Keep the cat at the gate.' }] });
  const original = structuredClone(p.plan);
  await f.service.revise(p.id, { revision: p.revision }); p = await until(() => f.service.read(p.id));
  assert.equal(p.ai.status, 'complete', p.ai.error); assert.equal(p.plan.shots[1].sourceId, 'manual-start');
  for (const index of [0, 2, 3, 4, 5]) assert.deepEqual(p.plan.shots[index], original.shots[index]);
  assert.equal(p.ai.role, 'shot-reviser'); assert.equal(p.ai.completedStages, p.ai.totalStages);
  await assert.rejects(f.service.save(p.id, { revision: p.revision, references: referenceInputs().slice(0, 1) }), { statusCode: 400 });
  assert.deepEqual((await f.service.read(p.id)).references, referenceInputs());
});

test('reference-profile planning preserves logical continuity and inspiration identities before film materials are prepared', async t => {
  const runtime = runtimeFixture(args => {
    const result = outputFor(args);
    if (result.shots) {
      assert.deepEqual(args.schema.properties?.shots.items.properties.connection.enum, ['cut', 'continue']);
      const request = JSON.parse(args.messages.at(-1).content);
      if (request.references.length) {
        assert.equal(args.schema.properties?.shots.items.properties.referenceIds.minItems, 1);
        for (const shot of result.shots) { shot.referenceIds = ['mara', 'village']; shot.prompt = '<Reference mara> opens the gate in <Reference village> and stops beside the cat.' + (shot.id === request.finalShotId ? ' ' + request.endingPrompt : ''); }
      } else assert.equal(args.schema.properties?.shots.items.properties.referenceIds, undefined);
    }
    return result;
  });
  const f = await fixture(t, runtime, { execution: { durationLimits: p => directorRecipeDurationLimits({ recipeId: p.recipeId, fps: p.videoSettings.fps }) } });
  let p = await f.service.create({ ...opening(), recipeId: 'minimax-h3-ref2va' });
  await planConfirmedFixture(f, p.id, { revision: p.revision }); p = await until(() => f.service.read(p.id));
  assert.equal(p.ai.status, 'complete', p.ai.error); assert.ok(p.plan.shots.some(shot => shot.connection === 'continue'));
  assert.ok(p.plan.shots.every(shot => !shot.sourceId && !shot.referenceIds.length));
  p = await f.service.save(p.id, { revision: p.revision, references: referenceInputs() });
  await planConfirmedFixture(f, p.id, { revision: p.revision }); p = await until(() => f.service.read(p.id));
  assert.equal(p.ai.status, 'complete', p.ai.error); assert.equal(p.plan.shots[0].connection, 'cut');
  assert.ok(p.plan.shots.slice(1).every(shot => shot.connection === 'continue' && shot.referenceIds[0] === 'mara'));
});

test('reference identities and AI-selected cast reject unknown IDs without replacing an existing plan', async t => {
  assert.throws(() => normalizeDirectorReferences([{ ...referenceInputs()[0], sourceId: '../image.png' }]), { statusCode: 400 });
  assert.throws(() => normalizeDirectorReferences([referenceInputs()[0], referenceInputs()[0]]), { statusCode: 400 });
  assert.throws(() => normalizeDirectorReferences(Array.from({ length: 10 }, (_, i) => ({ ...referenceInputs()[0], id: 'ref-' + i }))), { statusCode: 400 });
  const selected = normalizeDirectorPlan({ shots: [{ id: 'one', duration: 8, prompt: '<Picture 1> fills the background.', referenceIds: ['village'] }] }, referenceInputs());
  assert.equal(selected.shots[0].prompt, '<Reference village> fills the background.');
  const f = await fixture(t, runtimeFixture(args => {
    const result = outputFor(args);
    if (args.schema.properties?.dialogueWindows) result.windows[0].actors.invented = result.windows[0].actors.mara;
    return result;
  }));
  let p = await f.service.create({ ...opening(), references: referenceInputs(), plan: { title: 'Saved draft', shots: [{ id: 'saved-shot', duration: 8, prompt: 'Mara opens the door.', referenceIds: ['mara'] }] } });
  const original = structuredClone(p.plan);
  await planConfirmedFixture(f, p.id, { revision: p.revision }); p = await until(() => f.service.read(p.id));
  assert.equal(p.ai.status, 'failed'); assert.deepEqual(p.plan, original);
  assert.equal(f.runtime.calls.length, 13); // map + map review + six events + extraction + independent coverage + set + two bounded invalid joint action/cast schedule attempts
  assert.equal(f.runtime.calls.filter(isProgressionRequest).length, 1);
  assert.equal(f.runtime.calls.filter(isProgressionReviewRequest).length, 1);
  assert.equal(f.runtime.calls.filter(call => call.schema.properties?.dialogueWindows).length, 2);
  assert.equal(f.runtime.calls.filter(isStagingRequest).length, 0, 'camera writing starts only after an accepted joint action/cast schedule');
  assert.match(p.ai.error, /actors\.invented is not expected/);
});

test('select-take HTTP admission requires the latest revision and forwards only a shot-owned take', async t => {
  const calls = [], execution = {
    ensure: async p => ({ ownerId: p.id, environmentId: p.environmentId, videoProjectId: 'child-video', status: 'ready' }),
    generate: async p => ({ ...p.execution, status: 'complete' }), snapshot: async p => p.execution,
    selectTake: async (p, options) => { calls.push(options); return { ...p.execution, selectedPromptId: options.promptId }; },
  };
  const f = await fixture(t, runtimeFixture(), { execution }); let p = await planned(f);
  p = await f.service.generate(p.id, { revision: p.revision });
  const route = `/api/director/projects/${p.id}/select-take`, shotId = p.plan.shots[0].id;
  await assert.rejects(f.service.handle({ method: 'POST', path: route, body: { shotId, promptId: 'take-one' } }), { code: 'director_revision_conflict' });
  await assert.rejects(f.service.handle({ method: 'POST', path: route, body: { revision: p.revision, shotId: 'other-shot', promptId: 'take-one' } }), { statusCode: 400 });
  const selected = await f.service.handle({ method: 'POST', path: route, body: { revision: p.revision, shotId, promptId: 'take-one' } });
  assert.equal(selected.data.execution.selectedPromptId, 'take-one'); assert.deepEqual(calls, [{ shotId, promptId: 'take-one' }]);
});

test('native Director admission pins one immutable binding through story, shots, repairs and comment revision',async t=>{
  const binding={adapterId:'comfy',environmentId:'live-engine',registryId:'comfy:live-engine',identity:'original',profile:{version:'one'}},validations=[];
  const native=runtimeFixture(args=>{if(native.calls.length===1)throw Object.assign(new Error('Repair this output.'),{code:'invalid-ai-output',retryableOutput:true});return outputFor(args);});
  native.captureExecutionBinding=async(id,provided)=>{assert.equal(id,'live-engine');if(provided)assert.deepEqual(provided,binding);validations.push(provided?structuredClone(provided):null);return binding;};
  const f=await fixture(t,runtimeFixture(),{textEncoderRuntime:native,modelState:async()=>({ready:true,models:[{id:'native-writer',provider:'comfy',environmentId:'live-engine',context:16384,available:true,installed:true,compatibility:'supported'}]})});
  let project=await f.service.create(opening());const queued=await planConfirmedFixture(f, project.id,{revision:project.revision,executionEnvironmentId:'live-engine',modelId:'native-writer'});
  assert.deepEqual(queued.ai.executionBinding,binding);queued.ai.executionBinding.profile.version='caller edit';
  project=await until(()=>f.service.read(project.id));assert.equal(project.ai.status,'complete',project.ai.error);assert.deepEqual(project.ai.executionBinding,binding);assertPlanningStages(native.calls, project.plan.shots.length);
  project=await f.service.save(project.id,{revision:project.revision,comments:[{text:'Keep the red coat through every scene.'}]});
  await f.service.revise(project.id,{revision:project.revision,executionEnvironmentId:'live-engine',modelId:'native-writer'});project=await until(()=>f.service.read(project.id));
  assert.equal(project.ai.status,'complete',project.ai.error);assert.equal(native.calls.filter(call=>!isSemanticReviewRequest(call)&&!call.schema.properties?.checks&&!call.schema.properties?.progressChecks&&!call.schema.properties?.verdict).length,43);assert.equal(validations.filter(value=>value===null).length,2);
  assert.equal(native.calls.filter(call=>call.schema.properties?.issues&&!call.schema.properties?.checks&&!isSemanticReviewRequest(call)).length,0);
  for(const call of native.calls){assert.equal(call.environmentId,'live-engine');assert.deepEqual(call.executionBinding,binding);assert.equal(Object.isFrozen(call.executionBinding),true);assert.equal(Object.isFrozen(call.executionBinding.profile),true);}
  assert.equal(f.runtime.calls.length,0);
});

test('a native Director installation change between story and shots fails without replacing the earlier plan',async t=>{
  let identity='original', callsAtChange;const binding=()=>({adapterId:'comfy',environmentId:'live-engine',registryId:'comfy:live-engine',identity}),native=runtimeFixture();
  const validations=[],f=await fixture(t,runtimeFixture(),{textEncoderRuntime:native,
    modelState:async()=>({ready:true,models:[{id:'native-writer',provider:'comfy',environmentId:'live-engine',context:16384,available:true,installed:true,compatibility:'supported'}]}),
    validateExecutionBinding:async(id,provided)=>{assert.equal(id,'live-engine');validations.push(provided?structuredClone(provided):null);if(provided?.identity&&provided.identity!==identity)throw Object.assign(new Error('This Comfy registration changed.'),{code:'execution_binding_changed',statusCode:409});return binding();},
    onActivity:event=>{if(event.data.phase==='directing-shot'){callsAtChange=native.calls.length;identity='replacement';}},
  });
  let project=await f.service.create(opening());project=await f.service.save(project.id,{revision:project.revision,plan:{title:'Keep the earlier plan',synopsis:'An earlier saved story.',bible:'Keep every saved detail.',shots:[{title:'Old shot',scene:1,duration:8,description:'The woman opens the gate.',prompt:'The woman opens the red gate and stops in the village.',connection:'cut',sourceId:'saved-image'}]}});const previous=structuredClone(project.plan);
  await planConfirmedFixture(f, project.id,{revision:project.revision,executionEnvironmentId:'live-engine',modelId:'native-writer'});project=await until(()=>f.service.read(project.id));
  assert.equal(project.ai.status,'failed');assert.equal(project.ai.errorCode,'execution_binding_changed');assert.equal(project.ai.completedStages,14);assert.equal(native.calls.length,13);assert.equal(native.calls.length,callsAtChange,'A changed installation cannot admit another inference after the phase boundary.');assert.deepEqual(project.plan,previous);assert.equal(project.environmentId,'env-test');assert.equal(project.ai.executionBinding.identity,'original');
  assert.ok(validations.slice(1).every(value=>value.identity==='original'));assert.equal(f.runtime.calls.length,0);
});

test('an independently rejected whole-film progression preserves saved work before any detailed event or image call', async t => {
  const runtime = runtimeFixture(args => {
    const output = outputFor(args);
    if (isProgressionReviewRequest(args)) output.sequence = { verdict: 'needs-revision',
      reason: 'This explicit negative lifecycle fixture rejects the proposed narrative progression.',
      revisionInstructions: 'Revise the progression to connect each incoming situation with the preceding result.' };
    return output;
  });
  const f = await fixture(t, runtime);
  let project = await f.service.create({ ...opening(), plan: { title: 'Keep the earlier draft',
    shots: [{ id: 'kept', duration: 8, prompt: 'Mara waits by the village doorway.', connection: 'cut' }] } });
  project = await seedConfirmedFixture(f, project.id);
  const before = structuredClone({ story: project.story, plan: project.plan });
  await f.service.plan(project.id, { revision: project.revision }); project = await until(() => f.service.read(project.id));
  assert.equal(project.ai.status, 'failed'); assert.equal(project.ai.errorCode, 'director_progression_revision_failed');
  assert.deepEqual({ story: project.story, plan: project.plan }, before);
  assert.equal(runtime.calls.filter(isProgressionRequest).length, 3);
  assert.equal(runtime.calls.filter(isProgressionReviewRequest).length, 3);
  assert.ok(runtime.calls.every(call => isProgressionRequest(call) || isProgressionReviewRequest(call)));
  assertLocalPlanningSampling(runtime.calls);
  assert.deepEqual(project.ai.progressionReviews.map(item => item.review.verdict), ['needs-revision', 'needs-revision', 'needs-revision']);
  for (const call of runtime.calls) {
    const request = readRequest(call);
    assert.equal(request.originalStory.script, before.story.script);
    assert.equal(request.userAuthority.idea, opening().idea);
  }
});

test('Director plans a bounded screenplay and stable short shots without requiring Comfy', async t => {
  const environmentCalls = [];
  const f = await fixture(t, runtimeFixture(), { getEnvironment: async id => { environmentCalls.push(id); throw new Error('Comfy offline'); }, validateExecutionBinding: async id => { environmentCalls.push(id); throw new Error('Comfy offline'); } });
  const created = await f.service.handle({ method: 'POST', path: '/api/director/projects', body: opening() });
  assert.equal(created.status, 201); assert.equal(created.data.plan, null);
  await seedConfirmedFixture(f, created.data.id);
  const action = await f.service.handle({ method: 'POST', path: `/api/director/projects/${created.data.id}/plan`, body: { revision: created.data.revision } });
  assert.equal(action.status, 202); assert.equal(action.data.ai.status, 'queued');
  const project = await until(() => f.service.read(action.data.id));
  assert.equal(project.ai.status, 'complete'); assert.equal(project.plan.shots.length, 6);
  assert.equal(project.plan.shots.reduce((sum, shot) => sum + shot.duration, 0), 60);
  assert.ok(project.plan.script.includes('Mara')); assert.ok(project.plan.bible.includes('red coat'));
  assert.ok(project.plan.shots.every(shot => /^shot_[a-f0-9-]{36}$/.test(shot.id)));
  assert.equal(project.plan.shots[0].connection, 'cut'); assert.equal(project.ai.completedStages, project.ai.totalStages);
  assertPlanningStages(f.runtime.calls, project.plan.shots.length); assert.deepEqual(environmentCalls, []);
  assert.equal(project.plan.review.semanticApproval, false); assert.equal(f.runtime.calls.filter(call => call.schema.properties?.issues && !call.schema.properties?.checks && !isSemanticReviewRequest(call)).length, 0);
  assert.ok(f.runtime.calls.some(isSemanticReviewRequest));
  assert.equal(project.planSemanticReview?.status, 'passed');
  const progressionCall = f.runtime.calls[0], progressionRequest = readRequest(progressionCall);
  assert.ok(isProgressionRequest(progressionCall));
  assert.equal(progressionRequest.originalStory.script, testStory().script);
  assert.equal(progressionRequest.userAuthority.idea, opening().idea);
  assert.deepEqual(progressionRequest.requestedEntries, progressionRequest.slots);
  assert.deepEqual(progressionRequest.slots.map(slot => [slot.shotId, slot.duration]), project.plan.shots.map(shot => [shot.id, shot.duration]));
  const progressionReviewCall = f.runtime.calls.find(isProgressionReviewRequest), progressionReview = readRequest(progressionReviewCall);
  assert.equal(progressionReview.originalStory.script, testStory().script);
  assert.equal(progressionReview.userAuthority.idea, opening().idea);
  assert.deepEqual(progressionReview.proposedProgression.map(entry => entry.eventId), progressionRequest.slots.map(slot => slot.eventId));
  const semanticCalls = f.runtime.calls.filter(isSemanticReviewRequest);
  const semanticScope = call => unpackDirectorPlanSemanticReviewFacts(JSON.parse(call.messages.find(message => message.role === 'user').content)).reviewScope;
  const focusedCalls = semanticCalls.filter(call => semanticScope(call)?.purpose === 'focused-source-and-state');
  const globalCalls = semanticCalls.filter(call => semanticScope(call)?.purpose === 'global-narrative');
  assert.equal(focusedCalls.length, 6, 'Every compiled shot gets its own meaning review with the reviewer options.');
  assert.ok(focusedCalls.every(call => semanticScope(call).kind === 'shot-checkpoint'));
  assert.equal(globalCalls.length, 1, 'The full-film narrative gets a separate global meaning review.');
  const coverageCalls = semanticCalls.filter(isStoryCoverageRequest);
  assert.equal(coverageCalls.length, 1, 'The full original story and ending get a bound source-to-Plan comparison.');
  assert.equal(semanticCalls.length, focusedCalls.length + globalCalls.length + coverageCalls.length);
  assert.equal(project.planSemanticReview.sourceCoverage.passed, true);
  const semanticFacts = call => Object.assign({}, ...call.messages.filter(message => message.role === 'user')
    .map(message => unpackDirectorPlanSemanticReviewFacts(JSON.parse(message.content))));
  const globalFacts = semanticFacts(globalCalls[0]);
  assert.equal(globalFacts.confirmedStory.script, testStory().script);
  assert.equal(globalFacts.expandedProductionPlan.productionScript, project.story.productionScript);
  assert.equal(globalFacts.reviewScope.completeStory, true);
  assert.deepEqual(globalFacts.reviewScope.chronologicalShotIds, project.plan.shots.map(shot => shot.id));
  assert.deepEqual(globalFacts.plan.shots.map(shot => shot.timedEventRealization.length), Array(6).fill(4));
  for (const [index, call] of focusedCalls.entries()) {
    const facts = semanticFacts(call), shot = project.plan.shots[index];
    assert.equal(facts.confirmedStory, undefined); assert.equal(facts.expandedProductionPlan, undefined); assert.equal(facts.plan, undefined);
    assert.equal(facts.reviewScope.completeStory, false);
    assert.deepEqual(facts.reviewScope.chronologicalShotIds, [shot.id]);
    assert.equal(facts.currentShotFocus.allocatedSource.sourceText, project.story.storyboard.sourceRanges[index].sourceText);
    assert.deepEqual(facts.completeShotDirections.map(direction => direction.id), [shot.id]);
    assert.equal(facts.completeShotDirections[0].timedDirection.segments.length, 4);
    assert.equal(facts.adjacentPhysicalEndpoints.previousEnd?.id || null, index ? project.plan.shots[index - 1].id : null);
  }
  assertLocalPlanningSampling(f.runtime.calls);
  const eventCalls = f.runtime.calls.filter(call => call.schema.properties?.events);
  assert.equal(eventCalls.length, 6);
  assert.ok(f.runtime.calls.indexOf(progressionReviewCall) < f.runtime.calls.indexOf(eventCalls[0]), 'Compare the complete proposed progression before elaborating its first shot.');
  for (const [index, call] of eventCalls.entries()) {
    const request = readRequest(call), entry = request.currentProductionEntry;
    assert.equal(request.eventTaskProjection.scope, 'assigned-production-event');
    assert.equal(request.eventTaskProjection.semanticApproval, false);
    assert.equal(request.eventTaskProjection.pixelApproval, false);
    assert.deepEqual(request.eventTaskProjection.wholeSourceReviewOwners, ['film-progression-review', 'global-plan-semantic-review']);
    assert.equal(request.confirmedNarrative, undefined); assert.equal(request.filmProgression, undefined);
    assert.equal(request.currentScreenplayRange, undefined); assert.equal(request.previousEvents, undefined);
    assert.deepEqual(request.materialIdentities.characters.map(actor => actor.id), testStory().characters.map(actor => actor.id));
    assert.equal(entry.eventId, progressionRequest.slots[index].eventId);
    assert.equal(entry.development, progressionReview.proposedProgression[index].development);
    assert.equal(project.story.beats[index].description, entry.development);
    if (index) {
      assert.equal(entry.incoming, request.previousProductionEvent.result);
      assert.equal(request.previousProductionEvent.description, project.story.beats[index - 1].description);
      assert.deepEqual(request.previousProductionEvent.dialogue, project.story.beats[index - 1].dialogue);
    } else assert.equal(request.previousProductionEvent, undefined);
    if (index < eventCalls.length - 1) assert.equal(request.nextIncoming.incoming, progressionReview.proposedProgression[index + 1].incoming);
    else assert.equal(request.nextIncoming, undefined);
  }
  assert.equal(project.story.script, testStory().script);
  assert.notEqual(project.story.productionScript, project.story.script);
  assert.equal(project.story.storyboard.progressionPlan.semanticApproval, false);
  const stagingCalls = f.runtime.calls.filter(isPhysicalStagingRequest);
  const cameraCalls = f.runtime.calls.filter(isCameraRequest);
  assert.equal(stagingCalls.length, 6); assert.equal(cameraCalls.length, 0);
  assert.equal(f.runtime.calls.filter(isPictureDirectionRequest).length, 6);
  for (const [index, call] of stagingCalls.entries()) {
    const request = readRequest(call);
    assert.equal(request.confirmedNarrative, undefined);
    assert.equal(request.previousPlannedShots, undefined);
    assert.equal(request.currentScreenplayRange.source, 'expanded-shot-plan');
    assert.equal(request.currentScreenplayRange.sourceText, project.story.productionScript.slice(request.currentScreenplayRange.startOffset, request.currentScreenplayRange.endOffset));
    assert.equal(request.openingActorsRequired, index === 0);
    assert.equal(call.schema.properties.dialogue, undefined);
    assert.deepEqual(project.plan.shots[index].dialogue, request.currentEvent.dialogue);
    assert.deepEqual(project.plan.shots[index].camera.frameCast, {
      startIds: project.plan.shots[index].continuity.start.actors.map(actor => actor.id),
      endIds: project.plan.shots[index].continuity.end.actors.map(actor => actor.id),
    });
    assert.equal(call.schema.properties.continuity, undefined);
    assert.equal(call.schema.properties.windows.type, 'object');
    assert.deepEqual(Object.keys(call.schema.properties.windows.properties), ['0', '1', '2', '3']);
    assert.deepEqual(call.schema.properties.windows.required, ['0', '1', '2', '3']);
    assert.equal(call.schema.properties.windows.additionalProperties, false);
    const modeledEnd = directorTimelineFixture(call).windows['3'].actors.mara;
    const { presence, ...physicalEnd } = modeledEnd;
    assert.deepEqual(project.plan.shots[index].continuity.end.actors[0], { id: 'mara', ...physicalEnd }, 'The accepted physical END preserves the actual synthetic model reply.');
    const { stateDigest } = project.plan.shots[index].continuity;
    assert.match(stateDigest, /^[a-f0-9]{64}$/);
    assert.equal(project.plan.shots[index].timeline.segments.length, 4);
    assert.equal(project.plan.shots[index].timeline.duration, project.plan.shots[index].duration);
    assert.deepEqual(request.CURRENT.dialogue.map(({ index: sourceIndex, ...line }) => line), project.plan.shots[index].dialogue);
    if (index < 5) assert.ok(f.runtime.calls.indexOf(call) < f.runtime.calls.indexOf(stagingCalls[index + 1]));
    if (index) {
      assert.deepEqual(request.startingState, project.plan.shots[index - 1].continuity.end);
      assert.deepEqual(project.plan.shots[index].continuity.start, request.startingState);
      assert.equal(call.schema.properties.openingPlacements, undefined);
    }
  }
  const status = (await f.service.handle({ method: 'GET', path: '/api/director/status', query: new URLSearchParams({ environmentId: 'env-test' }) })).data;
  assert.equal(status.ready, true); assert.equal(status.textModelId, 'writer');
  assert.deepEqual((await f.service.handle({ method: 'GET', path: '/api/director/projects' })).data.items.map(item => item.id), [project.id]);
  assert.equal((await f.service.handle({ method: 'GET', path: `/api/director/projects/${project.id}` })).data.id, project.id);
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/video/projects' }), null);
  const jobs = f.service.activityJobs(); assert.equal(jobs[0].kind, 'director-ai'); assert.equal(jobs[0].projectId, project.id);
  await f.restart(); assert.deepEqual((await f.service.read(project.id)).plan, project.plan); assert.equal(f.runtime.closeCalls, 0);
});
test('offline manual plans and scoped comments persist; stale revisions and unsafe inputs are rejected', async t => {
  const f = await fixture(t, runtimeFixture(undefined, { ready: false, models: [] }));
  let project = await f.service.create({ name: 'Offline plan' });
  const plan = { title: 'A door', synopsis: 'The door opens.', bible: '', shots: [{ scene: 1, title: 'Open', description: 'A woman opens the door.', prompt: 'A woman opens the red door and steps through it while a still camera holds the frame.', duration: 8, connection: 'cut' }] };
  project = await f.service.save(project.id, { revision: project.revision, plan });
  project = await f.service.save(project.id, { revision: project.revision, comments: [{ text: 'Keep the camera still.', shotId: project.plan.shots[0].id, status: 'applied' }] });
  assert.equal(project.comments[0].status, 'pending');
  await assert.rejects(f.service.save(project.id, { revision: project.revision - 1, name: 'Stale' }), error => error.statusCode === 409 && error.code === 'director_revision_conflict');
  await assert.rejects(planConfirmedFixture(f, project.id), error => error.statusCode === 409);
  await assert.rejects(f.service.save(project.id, { revision: project.revision, videoSettings: { graph: { attack: true } } }), error => error.statusCode === 400);
  await assert.rejects(f.service.save(project.id, { revision: project.revision, execution: { ownerId: 'other' }, plan: { ...plan, shots: [{ ...plan.shots[0], sourceId: '../../other.png' }] } }), error => error.statusCode === 400);
  await assert.rejects(f.service.read('comfy-project-other'), error => error.statusCode === 404);
  await f.restart(); assert.equal((await f.service.read(project.id)).comments[0].text, 'Keep the camera still.');
});
test('scoped AI revisions retain unaffected shots and image IDs, marking only selected applied comments', async t => {
  const f = await fixture(t); let project = await planned(f);
  project.plan.shots[1].sourceId = 'saved-image'; project.plan.shots[1].lastSourceId = 'ending-image';
  project = await f.service.save(project.id, { revision: project.revision, plan: project.plan, comments: [{ shotId: project.plan.shots[1].id, text: 'Turn toward the owner.' }, { shotId: project.plan.shots[3].id, text: 'Wait longer at the doorway.' }] });
  const before = structuredClone(project);
  project = await f.service.revise(project.id, { revision: project.revision, commentIds: [project.comments[0].id] });
  project = await until(() => f.service.read(project.id));
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.comments[0].status, 'applied'); assert.equal(project.comments[1].status, 'pending');
  assert.equal(project.plan.shots[1].id, before.plan.shots[1].id); assert.equal(project.plan.shots[1].sourceId, 'saved-image'); assert.equal(project.plan.shots[1].lastSourceId, 'ending-image');
  assert.ok(project.plan.shots[1].prompt.includes('turns toward the owner'));
  for (const index of [0, 2, 3, 4, 5]) assert.deepEqual(project.plan.shots[index], before.plan.shots[index]);
});
function globalRevisionRuntimeFixture() {
  return runtimeFixture(args => {
    const output = outputFor(args), request = JSON.parse(args.messages.at(-1).content);
    if (request.currentStory) { output.bible = 'Mara wears a blue coat throughout. The same cat and village remain consistent.'; output.script = 'Mara in a blue coat follows the cat to its owner and returns to the station.'; output.characters[0].appearance = 'A woman in a blue coat.'; }
    if (request.currentShots) output.shots.forEach(shot => { shot.prompt = 'Mara in a blue coat follows the cat to its owner.'; });
    return output;
  });
}

test('oversized complete plans fail without replacement or truncating saved authority', async t => {
  const runtime = globalRevisionRuntimeFixture();
  const f = await fixture(t, runtime);
  let project = await f.service.create({ ...opening(), targetSeconds: 240 });
  const confirmed = await seedConfirmedFixture(f, project.id), previous = structuredClone({ story: confirmed.story, plan: confirmed.plan });
  project = await planConfirmedFixture(f, project.id, { revision: project.revision }); project = await until(() => f.service.read(project.id));
  assert.equal(project.ai.status, 'failed');
  assert.match(project.ai.errorCode, /^director_plan_(semantic_review|story_coverage)_context_too_large$/);
  assert.match(project.ai.error, /16384-token.*Nothing was truncated/);
  assert.deepEqual({ story: project.story, plan: project.plan }, previous, 'A complete timed candidate cannot replace saved authority without the required global review.');
  assert.equal(runtime.calls.filter(isPhysicalStagingRequest).length, 24);
  assert.equal(runtime.calls.filter(isPictureDirectionRequest).length, 24);
  assert.ok(runtime.calls.filter(isProgressionRequest).every(call => readRequest(call).originalStory.script === confirmed.story.script));
  assert.ok(runtime.calls.filter(isStagingRequest).every(call => readRequest(call).CURRENT.duration === 10));
  assert.equal(runtime.calls.filter(call => call.schema.properties?.issues && !call.schema.properties?.checks && !isSemanticReviewRequest(call)).length, 0);
});

// These independent projects each retain the normal 120s per-test CI bound.
// A slower hosted runner must not add their complete lifecycle times together.
test('bounded plans retain full context through global revisions and replanning', async t => {
  const runtime = globalRevisionRuntimeFixture(), f = await fixture(t, runtime);
  const earlierCalls=runtime.calls.length;let project=await f.service.create({...opening(),targetSeconds:120});await planConfirmedFixture(f,project.id,{revision:project.revision});project=await until(()=>f.service.read(project.id));
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.plan.shots.length, 12);
  const currentPlanCalls = runtime.calls.slice(earlierCalls), progressionPages = currentPlanCalls.filter(isProgressionRequest),
    progressionReviews = currentPlanCalls.filter(isProgressionReviewRequest);
  for(const call of currentPlanCalls.filter(isPhysicalStagingRequest)){
    const request=readRequest(call), shot=project.plan.shots[request.currentSlot.position-1];
    assert.equal(request.confirmedNarrative,undefined);assert.equal(request.previousPlannedShots,undefined);assert.equal(request.allocation,undefined);
    assert.equal(request.currentEvent.description,shot.action);
    assert.equal(request.currentScreenplayRange.source, 'expanded-shot-plan');
    assert.equal(request.currentScreenplayRange.sourceText,project.story.productionScript.slice(request.currentScreenplayRange.startOffset,request.currentScreenplayRange.endOffset));
    assert.equal(request.authority.idea,opening().idea);
    if(request.currentSlot.position>1){
      assert.deepEqual(request.startingState,project.plan.shots[request.currentSlot.position-2].continuity.end);
      assert.deepEqual(request.immediatePreviousCamera,project.plan.shots[request.currentSlot.position-2].timeline.segments.at(-1).camera);
    }
  }
  assert.ok(progressionPages.length >= 1); assert.equal(progressionReviews.length, 1);
  assert.deepEqual(progressionPages.flatMap(call => readRequest(call).requestedEntries.map(slot => slot.eventId)),
    progressionReviews.map(readRequest)[0].slots.map(slot => slot.eventId), 'Bounded native pages cover every allocated event once, in order.');
  assertPlanningStages(currentPlanCalls, project.plan.shots.length);
  assert.equal(currentPlanCalls.filter(isPhysicalStagingRequest).length, 12);
  assert.ok(runtime.calls.filter(isStagingRequest).every(call => readRequest(call).CURRENT.duration === 10));
  const originalIds = project.plan.shots.map(shot => shot.id);
  project = await f.service.save(project.id, { revision: project.revision, comments: [{ shotId: '', text: 'Change her coat to blue throughout the story.' }] });
  project = await f.service.revise(project.id, { revision: project.revision }); project = await until(() => f.service.read(project.id));
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.comments[0].status, 'applied');
  assert.ok(project.plan.bible.includes('blue coat')); assert.ok(project.plan.script.includes('blue coat')); assert.ok(project.story.characters[0].appearance.includes('blue coat'));
  assert.ok(project.plan.shots.every(shot => shot.promptProvenance.rawPrompt.includes('blue coat') && shot.prompt.includes('Scene character identities: mara') && shot.prompt.includes('Camera-visible identities at opening: mara. Camera-visible identities at ending: mara.')));
  assert.deepEqual(project.plan.shots.map(shot => shot.id), originalIds); assert.equal(project.ai.completedStages, 13);
  assert.equal(project.story.pipeline, 'narrative-first-v1'); assert.equal(project.story.worldPrepared, true);
  assert.equal(runtime.calls.filter(call => call.schema.properties?.issues && !call.schema.properties?.checks && !isSemanticReviewRequest(call)).length, 0);
  const revisedScript = project.story.script, beforeReplan = runtime.calls.length;
  project = await f.service.plan(project.id, { revision: project.revision }); project = await until(() => f.service.read(project.id));
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.story.pipeline, 'narrative-first-v1'); assert.equal(project.story.worldPrepared, true);
  const replannedCalls = runtime.calls.slice(beforeReplan);
  assert.equal(replannedCalls.filter(call => call.schema.properties?.events).length, 12);
  assert.equal(replannedCalls.filter(call => call.schema.properties?.layoutSourceId).length, 1);
  assert.equal(replannedCalls.filter(isPhysicalStagingRequest).length, 12);
  assert.equal(replannedCalls.filter(call => call.schema.properties?.scenes || call.schema.properties?.beats).length, 0);
  assert.ok(replannedCalls.some(isSemanticReviewRequest));
  assert.equal(project.planSemanticReview.status, 'passed');
  for (const call of replannedCalls) {
    // Complete semantic-review transport has its own exact-source coverage
    // tests; this assertion concerns the narrower narrative writer requests.
    if (isSemanticReviewRequest(call)) continue;
    const request = readRequest(call);
    if (isProgressionRequest(call) || isProgressionReviewRequest(call)) {
      assert.equal(request.originalStory.script, revisedScript);
      assert.equal(request.userAuthority.idea, opening().idea);
    } else if (call.schema.properties?.causalProps || call.schema.properties?.propStates) {
      assert.equal(request.originalStory.script, revisedScript);
      assert.equal(request.productionScript, project.story.productionScript);
      assert.equal(request.humanAuthority.idea, opening().idea);
      assert.deepEqual(request.completeCurrentEvents, project.story.beats);
    } else if (call.schema.properties?.actors && (call.schema.$defs?.initialCast || call.schema.$defs?.judgment)) {
      assert.equal(request.confirmedNarrative, undefined);
      assert.equal(request.openingRange.sourceText, project.story.productionScript.slice(request.openingRange.startOffset, request.openingRange.endOffset));
      for (const cue of request.sourceCues) assert.equal(cue.text, project.story.productionScript.slice(cue.startOffset, cue.endOffset));
      assert.equal(request.humanAuthority.idea, opening().idea);
    } else if (call.schema.properties?.firstPicture && !call.schema.properties?.windows) {
      assert.equal(request.confirmedNarrative, undefined);
      assert.equal(request.CURRENT.currentSource.sourceText, project.story.productionScript.slice(request.CURRENT.currentSource.startOffset, request.CURRENT.currentSource.endOffset));
      assert.equal(request.CURRENT.humanAuthority.idea, opening().idea);
    } else if (isStagingRequest(call) || call.schema.properties?.dialogueWindows) {
      assert.equal(request.confirmedNarrative, undefined);
      assert.equal(request.currentScreenplayRange.sourceText, project.story.productionScript.slice(request.currentScreenplayRange.startOffset, request.currentScreenplayRange.endOffset));
    } else if (call.schema.properties?.events && request.eventTaskProjection.scope === 'assigned-production-event') {
      assert.equal(request.confirmedNarrative, undefined); assert.equal(request.currentScreenplayRange, undefined);
      assert.equal(request.filmProgression, undefined); assert.equal(request.previousEvents, undefined);
      assert.equal(request.authority.idea, opening().idea);
      assert.equal(request.currentProductionEntry.eventId, request.currentSlot.beatId);
      assert.equal(request.currentProductionEntry.shotId, request.currentSlot.id);
    } else assert.equal(request.confirmedNarrative.script, revisedScript);
  }
});
test('AI failure and cancellation leave the old plan unchanged, and new comments survive an in-flight revision', async t => {
  let hold = null, bad = false;
  const runtime = runtimeFixture(async args => { if (bad) throw new Error('Writer unavailable'); if (hold && args.schema.properties?.appliedCommentIds) { const item = hold; hold = null; return item.promise; } return outputFor(args); });
  const f = await fixture(t, runtime); let project = await planned(f), before = structuredClone(project.plan);
  bad = true; project = await planConfirmedFixture(f, project.id, { revision: project.revision }); project = await until(() => f.service.read(project.id));
  assert.equal(project.ai.status, 'failed'); assert.deepEqual(project.plan, before); bad = false;
  project = await f.service.save(project.id, { revision: project.revision, comments: [{ shotId: project.plan.shots[0].id, text: 'Turn toward the owner.' }] });
  hold = deferred(); const held = hold;
  project = await f.service.revise(project.id, { revision: project.revision });
  await until(() => f.service.read(project.id), value => value.ai.status === 'running' && runtime.calls.at(-1).schema.properties?.appliedCommentIds);
  project = await f.service.read(project.id);
  await assert.rejects(f.service.save(project.id, { revision: project.revision, idea: 'Replace the story.' }), error => error.statusCode === 409);
  project = await f.service.save(project.id, { revision: project.revision, name: 'New name', comments: [...project.comments, { text: 'Add a longer pause at the ending.', shotId: project.plan.shots.at(-1).id }] });
  held.resolve(outputFor(runtime.calls.at(-1)));
  project = await until(() => f.service.read(project.id));
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.name, 'New name'); assert.equal(project.comments.length, 2); assert.equal(project.comments[1].status, 'pending');
  before = structuredClone(project.plan); hold = deferred(); const canceledHold = hold;
  project = await f.service.revise(project.id, { revision: project.revision });
  await until(() => f.service.read(project.id), value => value.ai.status === 'running' && hold === null);
  project = f.service.cancelAi(project.id); assert.equal(project.ai.status, 'canceled');
  canceledHold.resolve(outputFor(runtime.calls.at(-1))); await tick(); await tick();
  project = await f.service.read(project.id); assert.deepEqual(project.plan, before); assert.equal(project.comments[1].status, 'pending');
});
test('restart marks an orphaned AI request interrupted while retaining the authored project', async t => {
  const f = await fixture(t); const project = await f.service.create(opening());
  await f.restart(() => {
    const db = new DatabaseSync(path.join(f.dataDir, 'director', 'director.sqlite3'));
    const row = db.prepare('SELECT payload FROM director_projects WHERE id=?').get(project.id), value = JSON.parse(row.payload);
    value.ai = { id: 'orphan_ai', status: 'running', operation: 'plan', error: '' };
    db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), project.id); db.close();
  });
  const recovered = await f.service.read(project.id); assert.equal(recovered.ai.status, 'interrupted'); assert.equal(recovered.idea, project.idea); assert.equal(recovered.plan, null);
});
test('Director persists execution ownership before submission and polls/assembles without an open browser', async t => {
  let f, snapshots = 0, observedReceipt = false;
  const execution = {
    async ensure(project) { return { ownerId: project.id, environmentId: project.environmentId, videoProjectId: 'child-video', status: 'ready', shots: [], exports: [] }; },
    async generate(project) {
      const db = new DatabaseSync(path.join(f.dataDir, 'director', 'director.sqlite3'), { readOnly: true });
      const saved = JSON.parse(db.prepare('SELECT payload FROM director_projects WHERE id=?').get(project.id).payload); db.close();
      observedReceipt = saved.execution?.videoProjectId === 'child-video';
      return { ...project.execution, status: 'running', run: { status: 'running' } };
    },
    async snapshot(project) { snapshots++; return snapshots > 1 ? { ...project.execution, status: 'complete', run: { status: 'complete' }, videoProject: { timeline: [{ name: 'Completed shot' }] } } : project.execution; },
    async stop(project) { return { ...project.execution, status: 'canceled', run: { status: 'canceled' } }; },
    async export(project, { format }) { return { ...project.execution, status: 'exporting', exports: [{ status: 'exporting', format }] }; },
  };
  f = await fixture(t, runtimeFixture(), { execution, getEnvironment: async id => ({ id }) });
  let project = await planned(f);
  project = await f.service.generate(project.id, { revision: project.revision });
  assert.equal(observedReceipt, true); assert.equal(project.execution.status, 'running');
  await assert.rejects(f.service.save(project.id, { revision: project.revision, style: 'Replace the style' }), error => error.statusCode === 409);
  // Wait for the service-owned poll, without invoking read() to drive it.
  await new Promise(resolve => setTimeout(resolve, 35));
  const listed = f.service.list().items[0];
  assert.equal(listed.execution.status, 'complete'); assert.equal(listed.execution.videoProject.timeline.length, 1); assert.ok(snapshots > 1);
  await assert.rejects(f.service.save(listed.id, { revision: listed.revision, environmentId: 'different-env' }), error => error.code === 'director_environment_changed');
  const exported = await f.service.export(listed.id, { revision: listed.revision, format: 'webm' }); assert.equal(exported.execution.exports[0].format, 'webm');
});
test('a failed submission leaves the durable owned execution receipt available for recovery', async t => {
  const execution = { async ensure(project) { return { ownerId: project.id, environmentId: project.environmentId, videoProjectId: 'child-video', status: 'ready' }; }, async generate() { throw new Error('Offline before submission'); }, async snapshot(project) { return project.execution; } };
  const f = await fixture(t, runtimeFixture(), { execution }); const project = await planned(f);
  await assert.rejects(f.service.generate(project.id, { revision: project.revision }), /Offline before submission/);
  assert.equal((await f.service.read(project.id)).execution.videoProjectId, 'child-video');
});

test('Director keeps observed run progress through a failed read and clears the connection error after recovery', async t => {
  let offline = false;
  const progress = { environmentId: 'admitted-engine', sceneId: 'clip-one', promptId: 'owned-job', stage: { id: 'sampling' },
    job: { status: 'running', progress: { node: { value: 3, max: 8, percent: 37.5 } } }, completed: 0, total: 6 };
  const execution = {
    async ensure(project) { return { ownerId: project.id, environmentId: project.environmentId, executionEnvironmentId: 'admitted-engine', videoProjectId: 'owned-video', status: 'ready' }; },
    async generate(project) { return { ...project.execution, status: 'running', progress: structuredClone(progress), run: { status: 'running', executionEnvironmentId: 'admitted-engine' } }; },
    async snapshot(project) { if (offline) throw Error('The admitted engine is temporarily unreachable.'); return project.execution; },
  };
  const f = await fixture(t, runtimeFixture(), { execution, pollMs: 10000 });
  let project = await planned(f);
  project = await f.service.generate(project.id, { revision: project.revision });
  offline = true;
  project = await f.service.read(project.id);
  assert.match(project.execution.pollError, /temporarily unreachable/);
  assert.deepEqual(project.execution.progress, progress);
  assert.equal(project.execution.run.executionEnvironmentId, 'admitted-engine');
  offline = false;
  project = await f.service.read(project.id);
  assert.equal(project.execution.pollError, null);
  assert.deepEqual(project.execution.progress, progress);
});
test('Director admission checks the live target and preserves the owner receipt for generation and stopping', async t => {
  const calls = [], environments = [];
  const execution = {
    async ensure(project, options) { calls.push(['ensure', project.environmentId, options]); return { ownerId: project.id, environmentId: project.environmentId, executionEnvironmentId: options.executionEnvironmentId, videoProjectId: 'child-video', status: 'ready' }; },
    async generate(project, options) { calls.push(['generate', project.environmentId, options]); return { ...project.execution, status: 'running', run: { status: 'running' } }; },
    async stop(project, options) { calls.push(['stop', project.environmentId, options]); return { ...project.execution, status: 'canceled', run: { status: 'canceled' } }; },
    async snapshot(project) { return project.execution; },
    async export(project) { return project.execution; },
  };
  const f = await fixture(t, runtimeFixture(), { execution, getEnvironment: async id => { environments.push(id); if (id === 'env-test') throw Error('Old engine offline'); return { id }; } });
  let p = await planned(f);
  p = await f.service.generate(p.id, { revision: p.revision, executionEnvironmentId: 'current-engine' });
  assert.equal(p.environmentId, 'env-test'); assert.equal(p.execution.environmentId, 'env-test');
  assert.equal(p.execution.executionEnvironmentId, 'current-engine');
  assert.deepEqual(environments, ['current-engine']);
  assert.deepEqual(calls.slice(0, 2), [['ensure', 'env-test', { executionEnvironmentId: 'current-engine' }], ['generate', 'env-test', { executionEnvironmentId: 'current-engine' }]]);
  p = await f.service.stop(p.id, { revision: p.revision, executionEnvironmentId: 'unrelated-engine' });
  assert.deepEqual(calls[2], ['stop', 'env-test', undefined]);
  await f.service.export(p.id, { revision: p.revision });
  assert.deepEqual(environments, ['current-engine']);
});
test('an old pending execution snapshot cannot overwrite a newer plan or execution receipt', async t => {
  let hold = null;
  const execution = {
    async ensure(project) { return { ownerId: project.id, environmentId: project.environmentId, videoProjectId: 'child-video', status: 'ready' }; },
    async generate(project) { return project.execution; },
    async snapshot(project) { if (hold) { const item = hold; hold = null; await item.promise; return { ...project.execution, planChanged: false }; } return { ...project.execution, planChanged: project.plan.title === 'Edited after snapshot' }; },
  };
  const f = await fixture(t, runtimeFixture(), { execution }); let project = await planned(f);
  project = await f.service.generate(project.id, { revision: project.revision });
  hold = deferred(); const item = hold, reading = f.service.read(project.id);
  await tick();
  project = await f.service.save(project.id, { revision: project.revision, plan: { ...project.plan, title: 'Edited after snapshot' } });
  item.resolve(); const after = await reading;
  assert.equal(after.plan.title, 'Edited after snapshot'); assert.equal(after.execution.planChanged, undefined);
  assert.equal((await f.service.read(project.id)).execution.planChanged, true);
});
test('native text encoders remain explicit and scoped; local planning works even if Comfy status is unavailable', async t => {
  const nativeCalls = [], local = runtimeFixture(undefined, { ready: false, models: [], runtime: { installed: false } });
  const model = { id: 'comfy-te-test', provider: 'comfy', context: 16384, installed: true, available: true, compatibility: 'unverified', environmentId: 'env-test' };
  const textEncoderRuntime = { async status() { return { ready: true, models: [model] }; }, async generate(args) { nativeCalls.push(args); const properties = args.schema.properties||{}, scoped = args.schema.oneOf || properties.pairs || properties.locationRoles || properties.replacementPremise || (properties.ending && properties.objective) || properties.landmarks || (properties.imagePrompt && !properties.characters); return directorContinuityFixture(scoped || properties.passed || properties.checks || properties.progressChecks || properties.verdict ? null : outputFor(args),args); } };
  const f = await fixture(t, local, { textEncoderRuntime });
  let project = await f.service.create({ ...opening(), modelId: model.id });
  project = await planConfirmedFixture(f, project.id, { revision: project.revision }); project = await until(() => f.service.read(project.id));
  assert.equal(project.ai.status, 'complete'); assert.equal(local.calls.length, 0); assert.ok(nativeCalls.every(call => call.environmentId === 'env-test' && call.sourceId === ''));
  const offline = await fixture(t, runtimeFixture(), { textEncoderRuntime: { async status() { throw new Error('Offline'); }, async generate() { throw new Error('Must not run'); } } });
  assert.equal((await offline.service.status('env-test')).ready, true); assert.equal((await planned(offline)).ai.status, 'complete');
});
test('shared catalog discovery omits an empty environment so local planning works before choosing Comfy', async t => {
  const scopes = [], f = await fixture(t, runtimeFixture(), { modelState: async environmentId => { assert.notEqual(environmentId, ''); scopes.push(environmentId); return { runtime: ready, textModelId: 'writer', textReady: true }; } });
  let project = await f.service.create({ ...opening(), environmentId: '' });
  assert.equal((await f.service.status('')).ready, true);
  project = await planConfirmedFixture(f, project.id, { revision: project.revision }); project = await until(() => f.service.read(project.id));
  assert.equal(project.ai.status, 'complete'); assert.ok(scopes.every(scope => scope === undefined));
});
test('recipe/FPS limits split AI planning into executable LTX shots and reject impossible targets before inference', async t => {
  const durationCalls = [], execution = { durationLimits(project) { durationCalls.push([project.recipeId, project.videoSettings.fps]); return directorRecipeDurationLimits({ recipeId: project.recipeId, fps: project.videoSettings.fps, catalog: nativeLtxCatalog }); } };
  const f = await fixture(t, runtimeFixture(), { execution });
  let project = await f.service.create({ ...opening(), recipeId: 'ltx23', targetSeconds: 60, videoSettings: { fps: 30 } });
  project = await planConfirmedFixture(f, project.id, { revision: project.revision }); project = await until(() => f.service.read(project.id));
  assert.equal(project.ai.status, 'complete'); assert.equal(project.plan.shots.length, 8);
  assert.ok(project.plan.shots.every(shot => shot.duration >= 4 && shot.duration <= 8.03));
  assert.equal(project.plan.shots.reduce((sum, shot) => sum + shot.duration, 0), 60);
  assert.deepEqual(durationCalls[0], ['ltx23', 30]);
  const shotCalls = f.runtime.calls.filter(isPhysicalStagingRequest);
  assert.equal(shotCalls.length, 8); assert.ok(shotCalls.every(call => call.schema.properties.duration === undefined));
  assert.ok(shotCalls.map(call => readRequest(call).CURRENT).every(shot => shot.duration >= 4 && shot.duration <= 8.03));
  const allocationCall = f.runtime.calls.find(call => call.schema.properties?.events);
  assert.equal(readRequest(allocationCall).eventTaskProjection.scope, 'assigned-production-event');
  assert.equal(readRequest(allocationCall).allocation, undefined);
  assert.deepEqual(f.runtime.calls.filter(call => call.schema.properties?.events).map(call => readRequest(call).currentSlot.duration),
    project.plan.shots.map(shot => shot.duration), 'Detail writers receive the exact app slots already split to this recipe/FPS limit.');
  assert.ok(shotCalls.every(call => readRequest(call).allocation === undefined));
  const calls = f.runtime.calls.length;
  const impossible = await f.service.create({ ...opening(), recipeId: 'ltx23', targetSeconds: 900, videoSettings: { fps: 30 } });
  await assert.rejects(planConfirmedFixture(f, impossible.id, { revision: impossible.revision }), error => error.code === 'director_duration_requires_split' && /770.88/.test(error.message));
  assert.equal(f.runtime.calls.length, calls); assert.equal((await f.service.read(impossible.id)).ai, null);
  const short = await f.service.create({ ...opening(), targetSeconds: 4, videoSettings: { fps: 24 } });
  await planConfirmedFixture(f, short.id, { revision: short.revision });
  const plannedShort = await until(() => f.service.read(short.id));
  assert.equal(plannedShort.ai.status, 'complete'); assert.deepEqual(plannedShort.plan.shots.map(shot => shot.duration), [4]);
});

test('explicit shot counts preserve three five-second shots without counting people, props or incidental scene mentions', async t => {
  for (const idea of ['Three calm five-second shots of a paper boat.', '3 quiet 5-second clips of a pond.', '세 개의 장면으로 종이배를 보여줘.']) assert.equal(directorRequestedShotCount({ idea }), 3);
  for (const idea of ['Two people sit in a scene.', 'Three boats cross the pond in a single continuous scene.', 'A five-second shot of two people in a scene.']) assert.equal(directorRequestedShotCount({ idea }), null);
  assert.throws(() => directorRequestedShotCount({ idea: 'Three shots.', script: 'Four shots.' }), { code: 'director_shot_count_ambiguous' });
  const f = await fixture(t, runtimeFixture(), { execution: { durationLimits: p => directorRecipeDurationLimits({ recipeId: p.recipeId, fps: p.videoSettings.fps }) } });
  let p = await f.service.create({ ...opening(), idea: 'Three calm five-second shots of a paper boat that comes to rest beside a lantern. No people.', targetSeconds: 15 });
  await planConfirmedFixture(f, p.id, { revision: p.revision }); p = await until(() => f.service.read(p.id));
  assert.equal(p.ai.status, 'complete'); assert.deepEqual(p.plan.shots.map(shot => shot.duration), [5, 5, 5]);
  assertPlanningStages(f.runtime.calls, p.plan.shots.length); assert.deepEqual(f.runtime.calls.filter(isPhysicalStagingRequest).map(call=>readRequest(call).CURRENT.duration), [5,5,5]);
  const impossible = await f.service.create({ ...opening(), idea: 'Four shots of a boat.', targetSeconds: 15 });
  await assert.rejects(planConfirmedFixture(f, impossible.id, { revision: impossible.revision }), { code: 'director_duration_requires_split' });
  assertPlanningStages(f.runtime.calls, p.plan.shots.length);
});

test('the compiler adds the canonical final outcome without rejecting paraphrases, and failed writing preserves the prior plan', async t => {
  const endpoint = 'The paper boat comes to rest beside the glowing lantern at the shore.';
  let writerCalls = 0, broken = false;
  const runtime = runtimeFixture(args => {
    const output = outputFor(args), request = JSON.parse(args.messages.at(-1).content);
    if (output.characters) {
      output.endingPrompt = endpoint; output.script = 'The paper boat leaves the reeds, crosses the pond and stops beside the lantern.';
      return output;
    }
    if (output.events) {
      output.events.at(-1).description = 'The small boat glides ashore and settles by the lantern light.';
      return output;
    }
    if (!isPhysicalStagingRequest(args)) return output;
    if (broken) throw new Error('Writer unavailable during the next plan.');
    writerCalls++;
    assert.equal(args.schema.properties.action, undefined);
    assert.equal(args.schema.properties.title, undefined);
    if (unpackDirectorNarrativePlanFacts(request).finalShot) assert.equal(unpackDirectorNarrativePlanFacts(request).currentEvent.description, 'The small boat glides ashore and settles by the lantern light.');
    return output;
  });
  const f = await fixture(t, runtime);
  let p = await f.service.create({ ...opening(), idea: 'Three five-second shots of a paper boat that stops beside a lantern.', targetSeconds: 15 });
  await f.service.story(p.id, { revision: p.revision }); p = await until(() => f.service.read(p.id));
  p = await f.service.confirmStory(p.id, { revision: p.revision, storyId: p.story.id });
  await planConfirmedFixture(f, p.id, { revision: p.revision }); p = await until(() => f.service.read(p.id));
  assert.equal(p.ai.status, 'complete', p.ai.error); assert.equal(runtime.calls.filter(call => call.schema.properties?.characters || isPhysicalStagingRequest(call)).length, 4); assert.equal(writerCalls, 3);
  assert.equal(p.plan.endingPrompt, endpoint); assert.ok(p.plan.shots.at(-1).prompt.includes(endpoint));
  assert.match(p.plan.shots.at(-1).prompt, /Source cue: The small boat glides ashore/);
  assert.equal(p.plan.shots.at(-1).promptProvenance.rawPrompt, 'The small boat glides ashore and settles by the lantern light.');
  assert.ok(runtime.calls.filter(isStagingRequest).every(call => !unpackDirectorNarrativePlanFacts(JSON.parse(call.messages.at(-1).content)).correction));
  const saved = structuredClone(p.plan); broken = true;
  await planConfirmedFixture(f, p.id, { revision: p.revision }); p = await until(() => f.service.read(p.id));
  assert.equal(p.ai.status, 'failed'); assert.equal(runtime.calls.filter(call => call.schema.properties?.characters || isPhysicalStagingRequest(call)).length, 5); assert.deepEqual(p.plan, saved);
  await f.restart(); assert.deepEqual((await f.service.read(p.id)).plan, saved);
});

test('global story revision can replace the ending while scoped revisions preserve its established outcome', async t => {
  const changedEnding = 'Mara finds the owner at the lighthouse and rests beside the open door.';
  const runtime = runtimeFixture(args => {
    const request = JSON.parse(args.messages.at(-1).content), output = outputFor(args);
    if (output.characters && request.currentStory) output.endingPrompt = changedEnding;
    if (output.shots) {
      const final = output.shots.find(shot => shot.id === request.finalShotId);
      if (final && request.endingPrompt === changedEnding) final.prompt = 'Mara walks up the path. ' + changedEnding;
    }
    return output;
  });
  const f = await fixture(t, runtime); let p = await planned(f);
  const firstEnding = p.plan.endingPrompt;
  p = await f.service.save(p.id, { revision: p.revision, comments: [{ shotId: p.plan.shots[0].id, text: 'Let her pause before following the cat.' }] });
  await f.service.revise(p.id, { revision: p.revision }); p = await until(() => f.service.read(p.id));
  assert.equal(p.ai.status, 'complete', p.ai.error); assert.equal(p.plan.endingPrompt, firstEnding);
  p = await f.service.save(p.id, { revision: p.revision, comments: [{ text: 'Change the entire story ending: she finds the owner at the lighthouse and rests there.' }] });
  await f.service.revise(p.id, { revision: p.revision }); p = await until(() => f.service.read(p.id));
  assert.equal(p.ai.status, 'complete', p.ai.error); assert.equal(p.plan.endingPrompt, changedEnding);
  assert.ok(p.plan.shots.at(-1).prompt.includes(changedEnding)); assert.ok(!p.plan.shots.at(-1).prompt.includes(firstEnding));
  assert.equal(runtime.calls.filter(call => !isSemanticReviewRequest(call) && !call.schema.properties?.checks && !call.schema.properties?.progressChecks && !call.schema.properties?.verdict).length, 43); // map/review + six five-stage slots + extraction/coverage/set, scoped revision, canonical story + six event-owned revision calls
  assert.equal(runtime.calls.filter(call => call.schema.properties?.issues && !call.schema.properties?.checks && !isSemanticReviewRequest(call)).length, 0);
});
test('an 8K narrative planning overflow preserves the prior plan and every complete earlier input without truncation', async t => {
  const runtime=runtimeFixture(outputFor,{...ready,models:[{...ready.models[0],context:8192}]}),f=await fixture(t,runtime);
  const authoredIdea=opening().idea+' '+('마을의 모든 장소와 인물의 행동을 빠짐없이 그대로 보존해 주세요. '.repeat(180));
  let project=await f.service.create({...opening(),idea:authoredIdea,targetSeconds:240,plan:{title:'Keep the manual directions',shots:[{id:'kept',duration:8,prompt:'Mara opens the station door and waits.',connection:'cut'}]}});
  project=await seedConfirmedFixture(f,project.id);
  const original=structuredClone({story:project.story,plan:project.plan});await f.service.plan(project.id,{revision:project.revision});project=await until(()=>f.service.read(project.id));
  assert.equal(project.ai.status,'failed');assert.equal(project.ai.errorCode,'director_film_progression_context_too_large');assert.match(project.ai.error,/complete original story.*8192-token.*Nothing was truncated/);assert.deepEqual({story:project.story,plan:project.plan},original);
  assert.equal(project.idea,authoredIdea);
  assert.equal(runtime.calls.length,0,'The first progression scope refuses the complete oversized human authority before any inference.');
  assert.equal(project.ai.completedStages,0,'Initial full-source preflight rejection starts no inference.');
  assert.ok(project.ai.completedStages<project.ai.totalStages,'Budget failure must not report a completed production plan.');
});

test('shot/time boundaries and English compiler output are validated before any project mutation', () => {
  for (const seconds of [4, 4.01, 16, 60, 97, 1440]) {
    const shots = directorScaffold(seconds).flatMap(scene => scene.shots);
    assert.ok(shots.length <= 96 && shots.every(shot => shot.duration >= 4 && shot.duration <= 15));
    assert.ok(Math.abs(shots.reduce((sum, shot) => sum + shot.duration, 0) - seconds) < .011);
  }
  assert.throws(() => normalizeDirectorPlan({ shots: [{ duration: 20 }] }), error => error.statusCode === 400);
  const expected = [{ id: 'shot1', duration: 8 }];
  const shot = { id: 'shot1', title: '문을 열기', description: '문을 열고 안으로 들어가요.', prompt: '여자가 문을 열어요.', duration: 8, connection: 'cut' };
  assert.throws(() => normalizeDirectorShots({ shots: [shot] }, expected, { language: 'Korean' }), error => error.statusCode === 422 && /English/.test(error.message));
  shot.prompt = 'A woman opens the door, says "안녕하세요" and walks inside.';
  assert.equal(normalizeDirectorShots({ shots: [shot] }, expected, { language: 'Korean', authored: '대사 "안녕하세요"' }).shots[0].prompt, shot.prompt);
  const ltx30 = directorRecipeDurationLimits({ recipeId: 'ltx23', fps: 30, catalog: nativeLtxCatalog });
  for (const seconds of [8.03, 60, 400.5, 769.92, 770, 770.88]) {
    const shots = directorScaffold(seconds, ltx30).flatMap(scene => scene.shots);
    assert.ok(shots.length <= 96 && shots.every(shot => shot.duration >= 4 && shot.duration <= 8.03));
    assert.ok(Math.abs(shots.reduce((sum, shot) => sum + shot.duration, 0) - seconds) < .0001);
  }
  assert.throws(() => directorScaffold(770.89, ltx30), error => error.code === 'director_duration_requires_split');
});

test('one Generate action preflights, prepares missing film images and then admits owned video work', async t => {
  const calls = [], hold = deferred();
  const production = { async start(project, options, { signal, onUpdate }) {
    calls.push(['images', options.action, options.executionEnvironmentId]);
    await onUpdate({ state: { id: 'images-owned', status: 'running', phase: 'images', tasks: [] } });
    await hold.promise; signal.throwIfAborted();
    return { references: [{ id: 'prepared-opening', sourceId: 'image-prepared', label: 'Prepared opening', role: 'auto', description: 'Film material from the confirmed story.' }], production: { id: 'images-owned', status: 'complete', phase: 'complete', tasks: [] } };
  } };
  const execution = {
    async preflight(project, options) { calls.push(['preflight', options.executionEnvironmentId]); assert.ok(project.materialState.missingShotIds.length); assert.equal(options.shotIds, undefined); },
    async previousEndpoint(project, options) { calls.push(['endpoint',options.shotId]);return {sourceId:'previous-successful-endpoint',shotId:options.shotId}; },
    async ensure(project, options) { calls.push(['ensure', options.executionEnvironmentId]); assert.ok(project.references.some(item => item.id === 'prepared-opening')); return { ownerId: project.id, environmentId: project.environmentId, videoProjectId: 'owned-video', status: 'ready' }; },
    async generate(project, options) { calls.push(['generate', options.executionEnvironmentId]); assert.equal(options.signal.aborted, false); return { ...project.execution, status: 'complete', run: { status: 'complete' },shots:[...(project.execution.shots||[]),{id:options.shotIds[0],status:'complete'}] }; },
    async snapshot(project) { return project.execution; },
  };
  const f = await fixture(t, runtimeFixture(), { production, execution }); let project = await planned(f);
  project = await f.service.generate(project.id, { revision: project.revision, executionEnvironmentId: 'live-engine' });
  assert.equal(project.production.nextAction, 'generate');
  await until(() => f.service.read(project.id), p => p.production.phase === 'images');
  await assert.rejects(f.service.generate(project.id, { revision: project.revision }), { statusCode: 409 });
  hold.resolve(); project = await until(() => f.service.read(project.id), p => p.production.status === 'complete');
  assert.deepEqual(calls.slice(0,4), [['preflight','live-engine'],['images','images','live-engine'],['ensure','live-engine'],['generate','live-engine']]);
  assert.equal(calls.filter(call=>call[0]==='images').length,6);assert.equal(calls.filter(call=>call[0]==='generate').length,6);assert.equal(calls.filter(call=>call[0]==='endpoint').length,5);
  assert.equal(project.production.completedShots,6);assert.equal(project.production.sequential,true);
  assert.equal(project.execution.videoProjectId, 'owned-video'); assert.equal(project.execution.status, 'complete');
});

test('failed video preflight starts no film-image work and leaves the draft unchanged', async t => {
  let imageCalls = 0;
  const f = await fixture(t, runtimeFixture(), { production: { async start() { imageCalls++; } }, execution: { async previousEndpoint(){throw new Error('Must not read an endpoint');},async preflight() { throw new Error('The guide node is unavailable.'); }, async generate() { throw new Error('Must not submit'); } } });
  const project = await planned(f);
  await assert.rejects(f.service.generate(project.id, { revision: project.revision }), /guide node is unavailable/);
  assert.equal(imageCalls, 0); assert.deepEqual(await f.service.read(project.id), project);
});

test('sequential first-only and later-selected preparation scopes admission to unfinished prerequisites while keeping the full plan', async t => {
  const admissions = [], submitted = [], materials = [];
  const execution = {
    async preflight(project, options) {
      admissions.push({ shotIds: [...options.shotIds], plan: structuredClone(project.plan), story: structuredClone(project.story) });
      assert.equal(project.plan.shots.length, 6);
      if (options.shotIds.includes(project.plan.shots[3].id)) throw new Error('A future inspection budget must not block this selected prefix.');
    },
    async previousEndpoint(project, options) { return { shotId: options.shotId, sourceId: 'passed-prerequisite-endpoint' }; },
    async ensure(project) { return { ...(project.execution || {}), ownerId: project.id, environmentId: project.environmentId, status: 'ready', shots: project.execution?.shots || [] }; },
    async generate(project, options) { submitted.push(options.shotIds[0]); return { ...project.execution, status: 'complete', run: { status: 'complete' },
      shots: [...project.execution.shots.filter(shot => shot.id !== options.shotIds[0]), { id: options.shotIds[0], status: 'complete' }] }; },
    async snapshot(project) { return project.execution; },
  };
  const production = { async start(project, options) { materials.push(options.shotIds[0]); return { production: { status: 'complete', phase: 'complete', tasks: [] } }; } };
  const f = await fixture(t, runtimeFixture(), { execution, production }); let project = await planned(f);
  const plan = structuredClone(project.plan), story = structuredClone(project.story), ids = plan.shots.map(shot => shot.id);
  await f.service.generate(project.id, { revision: project.revision, shotIds: [ids[0]] });
  project = await until(() => f.service.read(project.id), value => value.production.status === 'complete');
  assert.deepEqual(admissions[0], { shotIds: [ids[0]], plan, story });
  assert.deepEqual(submitted, [ids[0]]); assert.deepEqual(materials, [ids[0]]);
  await f.service.generate(project.id, { revision: project.revision, shotIds: [ids[2]] });
  project = await until(() => f.service.read(project.id), value => value.production.status === 'complete');
  assert.deepEqual(admissions[1], { shotIds: [ids[1], ids[2]], plan, story }, 'the passed first shot stays available as context without being budgeted or regenerated');
  assert.deepEqual(submitted, ids.slice(0, 3)); assert.deepEqual(materials, ids.slice(0, 3));
  assert.deepEqual(project.plan, plan); assert.deepEqual(project.story, story);
});

test('a failed requested regeneration preserves its earlier selected take without advancing the film', async t => {
  let submitted = 0;
  const production = { async start() { return { production: { status: 'complete', phase: 'complete', tasks: [] } }; } };
  const execution = {
    async previousEndpoint() { throw new Error('A failed regeneration cannot advance to another shot.'); },
    async ensure(project) { return { ownerId: project.id, environmentId: project.environmentId, status: 'complete',
      shots: [{ id: project.plan.shots[0].id, status: 'complete', selectedTakeId: 'earlier-good-take' }] }; },
    async generate(project) { submitted++; return { ...project.execution, run: { status: 'failed', error: 'New native take failed.' } }; },
    async snapshot(project) { return project.execution; },
  };
  const f = await fixture(t, runtimeFixture(), { production, execution }); let project = await planned(f);
  await f.service.generate(project.id, { revision: project.revision, shotIds: project.plan.shots.slice(0, 2).map(shot => shot.id) });
  project = await until(() => f.service.read(project.id), p => p.production.status === 'failed');
  assert.equal(submitted, 1); assert.equal(project.production.completedShots, 0);
  assert.match(project.production.error, /New native take failed/);
  assert.equal(project.execution.shots[0].selectedTakeId, 'earlier-good-take');
});

test('stopping automatic image preparation during execution ensure cannot admit video afterward', async t => {
  const ensuring = deferred(), release = deferred(); let submitted = 0;
  const production = { async start() { return { production: { status: 'complete', phase: 'complete', tasks: [] } }; } };
  const execution = {
    async previousEndpoint(){throw new Error('The canceled first shot has no approved endpoint.');},
    async ensure(project) { ensuring.resolve(); await release.promise; return { ownerId: project.id, environmentId: project.environmentId, videoProjectId: 'owned-video', status: 'ready' }; },
    async generate(project) { submitted++; return project.execution; },
    async stop(project) { return project.execution; }, async snapshot(project) { return project.execution; },
  };
  const f = await fixture(t, runtimeFixture(), { production, execution }); let project = await planned(f);
  await f.service.generate(project.id, { revision: project.revision }); await ensuring.promise;
  project = await f.service.read(project.id); await f.service.stop(project.id, { revision: project.revision }); release.resolve();
  project = await until(() => f.service.read(project.id), p => p.production.status === 'canceled');
  assert.equal(submitted, 0); assert.equal(project.execution.videoProjectId, 'owned-video');
});
