import test from 'node:test';
import { directorProgressionReviewEvidenceFixture, directorProgressionSpeechTemporalFixture, directorProgressionSpeechTemporalEvidenceFixture,
  directorFocusedProgressionRepairFixture } from './helpers/director-progression-review-evidence-fixture.mjs';
import { directorSemanticComparisonEvidenceFixture } from './helpers/director-semantic-comparison-evidence-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import sharp from 'sharp';
import { createDirectorService, directorDeferredReferenceGroundingCoverage } from '../backend/director.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { directorStoryDirectionScopes, normalizeDirectorStoryDirection, directorStoryFingerprint, directorStoryInputFingerprint,
  directorGeneratedStorySourceCurrent, directorGeneratedStoryInputAuthorityDigest, directorGeneratedStoryScriptDigest } from '../backend/director-story.mjs';
import { directorReviewScopes, directorReviewMessages, directorReviewCategories } from '../backend/director-review.mjs';
import { directorMaterialTasks } from '../backend/director-production.mjs';
import { directorContinuityFixture } from './helpers/director-continuity-fixture.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { directorTimelineFixture, directorTimelineStartFixture, directorTimelineScheduleFixture, directorTimelineFixtureStage, directorFirstPictureFixture, readDirectorTimelineRequest } from './helpers/director-timeline-fixture.mjs';
import { directorTimelineAuthorityDigest } from '../backend/director-plan.mjs';
import { directorTimelineCurrent } from '../backend/director-shot-contract.mjs';
import { directorCameraAuthorityCurrent } from '../backend/director-camera-authority.mjs';
import { directorNativePropFixture, directorNativePropCoverageSchema } from './helpers/director-native-prop-fixture.mjs';

const state = { ready: true, selectedModelIds: ['writer'], runtime: { installed: true }, models: [
  { id: 'writer', name: 'Writer', installed: true, context: 16384 }, { id: 'vision', name: 'Analyst', installed: true, vision: { installed: true } },
] };
const pagingModelState = async () => ({ ...state, models: state.models.map(model => ({ ...model, context: 16384 })) });
const input = () => ({ environmentId: 'author-env', targetSeconds: 60, language: 'English', recipeId: 'minimax-h3', videoSettings: { generateAudio: true } });
const creativeReviewCall = call => Boolean(call.schema.properties?.issues && !call.schema.properties?.checks && !call.schema.properties?.passed);
const refs = () => [{ id: 'hero-image', sourceId: 'image-original', label: 'Unknown reference', role: 'character', description: '' }];
const story = referenceIds => ({ title: 'The letter', synopsis: 'Mara discovers a letter, carries it down the path and posts it.', bible: 'Mara keeps her red coat and the same letter. The station remains consistent.',
  script: 'Mara finds a paper letter on the station floor. She picks it up, carries it along the clear path and approaches the red postbox. She opens the postbox and places the letter inside, then closes it. The letter stays in the box.', endingPrompt: 'The letter rests inside the closed red postbox and Mara stands beside it with empty hands.',
  characters: [{ id: 'mara', name: 'Mara', appearance: 'A woman wearing a red coat.', imagePrompt: 'A full-body woman wearing a red coat, neutral standing pose.', referenceIds }],
  locations: [{ id: 'village', name: 'Station', description: 'A station with a clear path and a red postbox.', imagePrompt: 'An empty station with a clock, clear path and red postbox.', referenceIds: [] }],
  beats: [
    { id: 'discover', title: 'Discover', description: 'She picks up the letter.', cause: 'A paper letter lies on the station floor.', result: 'She holds the letter in her right hand.', weight: 1, characterIds: ['mara'], locationId: 'village', referenceIds },
    { id: 'follow', title: 'Follow', description: 'She carries the letter down the path.', cause: 'She holds the letter.', result: 'She reaches the red postbox.', weight: 4, characterIds: ['mara'], locationId: 'village', referenceIds },
    { id: 'deliver', title: 'Deliver', description: 'She places the letter inside and closes the postbox.', cause: 'She stands at the postbox holding the letter.', result: 'The letter rests inside the closed box.', weight: 1, characterIds: ['mara'], locationId: 'village', referenceIds },
  ],
});
const readRequest = args => {
  const data = readDirectorTimelineRequest(args);
  if (data.sourceCueGroups && data.sourceCues) data.sourceCues = data.sourceCues.map(cue => {
    const group = data.sourceCueGroups.find(candidate => candidate.id === cue.group);
    return group ? { ...cue, eventId: group.eventId, locationId: group.locationId,
      startOffset: cue.span[0], endOffset: cue.span[1] } : cue;
  });
  return data;
};
const semanticReviewKind = args => args.schema.properties?.passed ? readRequest(args).reviewScope.kind : undefined;
const narrativeCall = call => Boolean(call.schema.properties?.characters && !call.schema.properties.characters.items.properties.imagePrompt);
const reviewReply = (args, value) => args.schema.properties?.hasMore ? { ...value,
  issues: value.issues.map((issue, index) => ({ ...issue, id: args.schema.properties.issues.items.properties.id.enum[index] })), hasMore: value.hasMore ?? false,
} : value;
const incompatibleEnding = 'The letter remains in Mara\'s right hand after the film ends.';
function originalSourceConflictReply(args) {
  const request = readRequest(args);
  assert.equal(request.taskScope.kind, 'source-only-upstream-confirmation');
  assert.ok(request.originalStory.bible.includes(incompatibleEnding));
  assert.ok(request.originalStory.endingPrompt.includes('The letter rests inside the closed red postbox'));
  const sourcePath = path => Array.isArray(request.sourcePaths) ? path
    : Object.keys(request.sourcePaths).find(alias => request.sourcePaths[alias] === path);
  return { verdict: 'confirmed-source-conflict', reason: 'The explicit original-source fixture places the same final letter both in Mara\'s hand and inside the closed postbox.',
    shotRepairDirection: '', conflicts: [{
      left: { sourcePath: sourcePath('/originalStory/bible'), exactText: incompatibleEnding },
      right: { sourcePath: sourcePath('/originalStory/endingPrompt'), exactText: request.originalStory.endingPrompt },
      reason: 'One paper letter cannot simultaneously remain in her right hand and inside the closed postbox at the film ending.' }] };
}
function reply(args) {
  const props = args.schema.properties || {};
  if (props.passed) return { passed: true, summary: 'Explicit mocked current textual scope; no pixel approval.', issues: [] };
  if (props.subjects) return { description: 'A visible woman wearing a red coat.', subjects: ['One woman in a red coat'], setting: 'A station platform', style: 'Cinematic soft daylight', uncertainties: ['The hidden parts of the station are not observed.'] };
  const data = readRequest(args);
  if (props.entries?.type === 'object' && data.requestedEventIds)
    return directorFocusedProgressionRepairFixture(data);
  // Explicit lifecycle transport for the reviewed chronological outline. These
  // mock textual judgments grant no material, video or native semantic proof.
  if (props.entries && !props.sequence) {
    const speechOwnership = Object.fromEntries(data.sourceSpeech.map(line => [String(line.sourceIndex),
      { usage: 'spoken', eventId: data.slots.at(-1).eventId,
        characterId: line.characterId || data.originalStory.characters[0].id }]));
    return { speechOwnership, entries: data.requestedEntries.map(slot => {
      const index = data.slots.findIndex(item => item.eventId === slot.eventId), final = index === data.slots.length - 1;
      return { eventId: slot.eventId, incoming: index ? 'Mara carries the same letter from the previous event.' : 'The letter lies on the station floor.',
        development: index === 0 ? 'Mara picks up the letter.' : final ? 'Mara places the letter inside and closes the postbox.' : 'Mara carries the letter farther along the path.',
        result: final ? data.originalStory.endingPrompt : 'Mara holds the same letter at path position ' + (index + 1) + '.',
        characterIds: ['mara'], locationId: 'village', newDialogue: [] };
    }) };
  }
  if (props.sequence) {
    const judgment = () => ({ verdict: 'coherent', reason: 'Explicit lifecycle transport compares the complete proposed text; no native or pixel approval.', revisionInstructions: '' });
    return { ...directorProgressionReviewEvidenceFixture(data, judgment), sequence: judgment(), entries: data.proposedProgression.map((entry, index) => ({ eventId: entry.eventId,
      trace: { opening: entry.incoming, change: entry.development, closing: entry.result,
        nextOpening: data.proposedProgression[index + 1]?.incoming || 'The fixture ends.' },
      participantIds: structuredClone(entry.characterIds), progression: judgment(), casting: judgment() })),
      speech: Object.fromEntries(data.speechComparisons.map(line => ({ sourceIndex: line.sourceIndex,
        temporalEvidence: directorProgressionSpeechTemporalEvidenceFixture(data, line.sourceIndex),
        temporalTrace: directorProgressionSpeechTemporalFixture(data, line.sourceIndex),
        usage: line.proposedAssignment ? 'spoken' : 'context', speakerId: line.proposedAssignment?.characterId ?? null,
        eventId: line.proposedAssignment?.eventId ?? null, comparison: judgment() })).map(row => [String(row.sourceIndex), row])),
      summary: 'Explicit mocked original-story progression comparison for lifecycle propagation.' };
  }
  if (props.cues) {
    const source = data.currentAuthority || data;
    // This lifecycle transport fixture does not judge source semantics or
    // supply native-video approval.
    return { cues: Object.fromEntries(source.sourceCues.filter(cue => !source.requestedCueIndices
      || source.requestedCueIndices.includes(cue.index)).map(cue => [String(cue.index), { parts: [{
      startOffset: cue.startOffset, endOffset: cue.endOffset, role: 'performed-event',
      evidence: 'The lifecycle fixture supplies this complete source event.',
    }] }])) };
  }
  if (narrativeCall(args)) {
    const result = story((data.authority.references || []).filter(ref => ['character', 'auto'].includes(ref.role)).map(ref => ref.id));
    delete result.beats;
    for (const entity of [...result.characters, ...result.locations]) delete entity.imagePrompt;
    return result;
  }
  if (props.events) { const slot=data.currentSlot,index=slot.position-1,entry=data.currentProductionEntry,event = { id: slot.beatId, title: 'Event ' + (index + 1),
    description: entry.development, cause: entry.incoming, result: entry.result,
    characterIds: structuredClone(entry.characterIds), locationId: entry.locationId, dialogue: [],
    dialogueDelivery: Object.fromEntries(Object.keys(props.events.items.properties.dialogueDelivery?.properties || {}).map(key => [key, ''])) };
    return { events: [Object.fromEntries(Object.keys(props.events.items.properties).map(key => [key, event[key]]))] }; }
  if (props.causalProps) {
    const events = data.events || data.currentSetEvents;
    const covered = directorNativePropCoverageSchema(args.schema);
    const id = covered ? data.proposedRegistry[0].id : data.newIdentityIds[0];
    return directorNativePropFixture(args.schema, [{ id, description: 'One paper letter.',
      ...(covered ? { usedByEventIds: events.map(event => event.id) } : {}), kind: 'movable-object',
      origin: 'already-present-at-film-start', sourceEvidence: { eventId: (events.find(event => event.description.includes('letter')) || events[0]).id, field: 'description' },
      }]);
  }
  if (props.propStates) return {
    ...(props.registryChecks ? { registryChecks: data.props.map(prop => ({ propId: prop.id, verdict: 'independent',
      relatedPropIds: [], evidence: 'The explicit lifecycle source identifies one paper letter.', correction: '' })) } : {}),
    propStates: data.props.map(prop => ({ propId: prop.id, custody: 'unheld', holderId: '',
      location: 'On the station floor', visibility: 'visible', eventId: prop.eventId,
      evidence: 'The fixture source puts the letter on the station floor before Mara picks it up.' })) };
  if (props.actors && args.schema.$defs?.judgment) return { actors: Object.fromEntries(Object.entries(data.proposal.actors).map(([id, actor]) => {
    const judgment = { verdict: 'grounded', reason: 'The explicit lifecycle fixture ties the selected cue to this actor and starting mode.',
      correction: '' };
    return [id, { sourceCueId: actor.sourceCueId, cueOwnership: { ...judgment }, modeCompatibility: { ...judgment } }];
  })) };
  if (props.actors && args.schema.$defs?.initialCast) return { actors: Object.fromEntries(data.actors.map(actor => [actor.id, {
    mode: 'opening-present', sourceCueId: data.sourceCues.find(cue => cue.locationId === data.locationId
      && cue.startOffset >= data.openingRange.startOffset && cue.endOffset <= data.openingRange.endOffset).id,
    evidence: 'The lifecycle fixture establishes Mara already at the station before the letter action.',
  }])) };
  if (props.layoutSourceId) return { layoutSourceId: data.task.locationId, axis: { fromLandmarkId: 'set_left', toLandmarkId: 'set_right', filmingSide: 'near' },
    openingStill: 'Mara stands on the station floor beside a resting paper letter, hands empty, facing along the village path.',
    initialActors: { mara: { presence: 'in-scene', position: 'Station floor beside letter', facing: 'screen right', travel: 'none', pose: 'Standing with empty hands', sourceCueId: data.sourceCues.find(cue => cue.startOffset >= data.openingSource.range.startOffset && cue.endOffset <= data.openingSource.range.endOffset).id } },
    ...(props.props ? { props: [{ id: 'letter', description: 'One paper letter.', initialState: { exists: true, location: 'On the station floor', ownerId: '', visibility: 'visible' } }] } : {}) };
  if (props.dialogueWindows || directorTimelineFixtureStage(args) === 'physics') {
    const position = data.currentSlot.position, final = data.finalShot, start = directorTimelineStartFixture(args);
    if (data.openingActorsRequired) start.actors = [{ id: 'mara', position: 'Station floor beside letter', facing: 'screen right', travel: 'none', pose: 'Standing with empty hands' }];
    const end = { actors: [{ id: 'mara', position: final ? 'Beside closed postbox' : 'Path position ' + position, facing: 'screen right', travel: 'left to right', pose: final ? 'Standing with empty hands' : 'Standing holding letter in right hand' }],
      props: start.props.map(({ id }) => ({ id, exists: true, location: final ? 'Inside closed postbox' : 'In right hand', ownerId: final ? '' : 'mara', visibility: final ? 'hidden' : 'visible' })) };
    const result = { connection: 'cut', continuity: { groupId: data.currentEvent.groupId,
      openingActors: data.openingActorsRequired ? structuredClone(start.actors) : [],
      endDelta: { actorChanges: structuredClone(end.actors), removedActorIds: [], propChanges: structuredClone(end.props) },
      transitionReason: (data.currentSlot.position - 1) ? 'The next composition advances along the same path.' : '' },
      sound: { ambience: 'Quiet station ambience.', effects: 'Footsteps.', music: '' } };
    return directorTimelineScheduleFixture(args, { openingActors: start.actors, endActors: end.actors, endProps: end.props, connection: (data.currentSlot.position - 1) ? 'continue' : 'cut' });
  }
  if (props.firstPicture && !props.windows) return directorFirstPictureFixture(args);
  if (props.windows) return directorTimelineFixture(args, { sound: { ambience: 'Quiet station ambience.', effects: 'Footsteps.', music: '' } });
  if (props.camera && !props.continuity) {
    const physical = data.physicalStage;
    return { camera: { shotSize: 'medium', angle: 'eye-level', movement: props.camera.properties.movement.const || 'static', focusEntityId: 'mara',
      frameCast: { startIds: physical.continuity.start.actors.map(actor => actor.id), endIds: physical.continuity.end.actors.map(actor => actor.id) } } };
  }
  if (props.issues) return reviewReply(args, { summary: 'Explicit mocked optional editorial review, not pixel approval.', issues: [] });
  if (props.characters) return directorContinuityFixture(story((data.references || []).map(ref => ref.id)), args);
  if (props.shots) {
    const result = { shots: data.requestedShots.map(slot => {
      const original = data.currentShots?.find(shot => shot.id === slot.id);
      if (!original) throw new Error('This legacy revision fixture needs an exact existing authored shot.');
      const source = structuredClone(original);
      // The repair request projects app-rendered state prose out but retains
      // its complete typed ledger. Return brief summaries from that exact
      // state; normalization renders the ledger again without omitting facts.
      for (const [field, boundary] of [['startState', 'start'], ['endState', 'end']]) if (!source[field] && source.continuity?.[boundary]) {
        source[field] = source.continuity[boundary].actors.map(actor => `${actor.position}; ${actor.pose}.`).join(' ');
        assert.ok(source[field].length <= args.schema.properties.shots.items.properties[field].maxLength);
      }
      source.description ||= source.action;
      const allowed = args.schema.properties.shots.items.properties;
      const shot = Object.fromEntries(Object.keys(allowed).filter(key => source[key] !== undefined).map(key => [key, source[key]]));
      if (shot.continuity) shot.continuity = Object.fromEntries(Object.keys(allowed.continuity.properties).filter(key => shot.continuity[key] !== undefined).map(key => [key, shot.continuity[key]]));
      return { ...shot, title: original.title + ' repaired', duration: slot.duration, prompt: source.prompt || `${source.action} Static medium eye-level camera.` };
    }) };
    if (data.currentShots) result.appliedCommentIds = data.comments.map(comment => comment.id);
    return directorContinuityFixture(result, args);
  }
  return directorContinuityFixture(null, args);
}
async function fixture(t, { respond = reply, ...ports } = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-director-story-'));
  const runtime = { calls: [], async status() { return structuredClone(state); }, async generate(args) {
    this.calls.push(args);
    const result = directorSemanticComparisonEvidenceFixture({ resultSchema: args.schema }, await respond(args, this.calls));
    validateLocalAiOutput(result, args.schema); return result;
  } };
  let buffer = await sharp({ create: { width: 32, height: 48, channels: 3, background: '#ff2020' } }).png().toBuffer();
  const options = { dataDir, runtime, readSourceImage: async (env, id) => { assert.equal(env, 'author-env'); assert.equal(id, 'image-original'); return { buffer, name: 'reference.png' }; }, pollMs: 0, ...ports };
  let service = await createDirectorService(options);
  t.after(async () => { await service.close(); assert.ok(path.resolve(dataDir).startsWith(path.resolve(os.tmpdir()) + path.sep)); await rm(dataDir, { recursive: true, force: true }); });
  return { runtime, dataDir, get service() { return service; }, setBuffer(next) { buffer = next; }, async restart() { await service.close(); service = await createDirectorService(options); } };
}
async function finished(f, id, field = 'ai') {
  for (let count = 0; count < 1000; count++) { const project = await f.service.read(id); if (!['queued', 'running'].includes(project[field]?.status)) { await tick(); return f.service.read(id); } await tick(); }
  throw new Error('Director did not finish');
}
async function confirmed(f, body = input()) {
  let project = await f.service.create(body); await f.service.story(project.id, { revision: project.revision }); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); return f.service.confirmStory(project.id, { revision: project.revision, storyId: project.story.id });
}
async function planned(f, body = input()) {
  let project = await confirmed(f, body); await f.service.plan(project.id, { revision: project.revision });
  project = await finished(f, project.id); assert.equal(project.ai.status, 'complete', project.ai.error); return project;
}
async function reviewed(f, project) {
  await f.service.review(project.id, { revision: project.revision }); const result = await finished(f, project.id);
  assert.equal(result.ai.status, 'complete', result.ai.error); return result;
}

test('spoken language persists separately, invalidates confirmation, and preserves exact story and shot text', async t => {
  const f = await fixture(t);
  const defaults = await f.service.create(input()); assert.equal(defaults.spokenLanguage, 'English');
  let project = await planned(f, { ...input(), spokenLanguage: 'Korean' });
  assert.equal(project.language, 'English'); assert.equal(project.spokenLanguage, 'Korean');
  assert.equal(directorGeneratedStorySourceCurrent(project), true);
  const originalStory = structuredClone(project.story), originalPlan = structuredClone(project.plan);
  const creativePlan = plan => ({ ...plan, shots: plan.shots.map(shot => {
    const content = structuredClone(shot); delete content.timelineProvenance; delete content.cameraAuthority; return content;
  }), review: { ...plan.review, planFingerprint: undefined } });
  const originalInput = directorStoryInputFingerprint(project);
  project = await f.service.save(project.id, { revision: project.revision, spokenLanguage: 'English' });
  assert.equal(project.story.status, 'draft'); assert.equal(project.story.confirmedAt, undefined);
  assert.equal(project.story.directionReview, undefined);
  assert.equal(project.story.script, originalStory.script); assert.equal(project.story.fingerprint, originalStory.fingerprint);
  assert.deepEqual(creativePlan(project.plan), creativePlan(originalPlan)); assert.notEqual(directorStoryInputFingerprint(project), originalInput);
  assert.ok(originalPlan.shots.some(shot => shot.timelineProvenance), 'the original plan has genuine source authority to invalidate');
  assert.ok(project.plan.shots.every(shot => !directorTimelineCurrent(shot, { authorityDigest: directorTimelineAuthorityDigest(project, shot) })
    && !directorCameraAuthorityCurrent(project, shot)), 'changed language cannot reuse earlier source authority even when retained as history');
  assert.equal(directorGeneratedStorySourceCurrent(project), false);
  await f.restart(); const saved = await f.service.read(project.id);
  assert.equal(saved.spokenLanguage, 'English'); assert.equal(saved.language, 'English');
  assert.equal(saved.story.script, originalStory.script); assert.deepEqual(creativePlan(saved.plan), creativePlan(originalPlan));
  for (const value of ['Japanese', '', null, 1]) await assert.rejects(f.service.save(project.id,
    { revision: saved.revision, spokenLanguage: value }), { statusCode: 400 });
  await assert.rejects(f.service.create({ spokenLanguage: 'Japanese' }), { statusCode: 400 });
  assert.deepEqual(await f.service.read(project.id), saved);
});

test('only server-generated stories own source receipts; exact saves retain them and authored script changes discard them', async t => {
  const f = await fixture(t); let project = await confirmed(f);
  const receipt = structuredClone(project.story.generatedSource);
  assert.deepEqual(receipt, { version: 1, scriptDigest: directorGeneratedStoryScriptDigest(project.story.script),
    inputAuthorityDigest: directorGeneratedStoryInputAuthorityDigest(project) });
  assert.equal(directorGeneratedStorySourceCurrent(project), true);
  project = await f.service.save(project.id, { revision: project.revision,
    story: { ...project.story, generatedSource: { ...receipt, scriptDigest: 'forged' } } });
  assert.deepEqual(project.story.generatedSource, receipt); assert.equal(directorGeneratedStorySourceCurrent(project), true);
  project = await f.service.save(project.id, { revision: project.revision,
    story: { ...project.story, script: project.story.script + ' She waves once.', generatedSource: receipt } });
  assert.equal(project.story.generatedSource, undefined); assert.equal(directorGeneratedStorySourceCurrent(project), false);
  const unchangedScript = project.story.script;
  const forged = { version: 1, scriptDigest: directorGeneratedStoryScriptDigest(unchangedScript),
    inputAuthorityDigest: directorGeneratedStoryInputAuthorityDigest(project) };
  project = await f.service.save(project.id, { revision: project.revision, story: { ...project.story, generatedSource: forged } });
  assert.equal(project.story.generatedSource, undefined, 'a valid-looking inbound receipt cannot restore ownership');
  await f.restart(); assert.equal((await f.service.read(project.id)).story.generatedSource, undefined);
  const unreceipted = { ...project.story }; delete unreceipted.generatedSource;
  assert.equal(directorGeneratedStorySourceCurrent({ ...project, story: unreceipted }), false);
  for (const change of [{ idea: 'Human camera direction.' }, { script: 'Human screenplay.' }, { style: 'Fixed view.' },
    { language: 'Korean' }, { spokenLanguage: 'Korean' }, { targetSeconds: 20 },
    { references: [{ id: 'human-ref', sourceId: 'source', role: 'auto', label: 'Person', description: 'New context.' }] }]) {
    assert.notEqual(directorGeneratedStoryInputAuthorityDigest({ ...project, ...change }), directorGeneratedStoryInputAuthorityDigest(project));
  }
});

test('source-prepared initial staging survives exact autosave and clients cannot replace its actor ledger', async t => {
  const f = await fixture(t); let project = await planned(f);
  const initial = structuredClone(project.story.storyboard.initialStaging), exactScript = project.story.script;
  assert.equal(initial.version, 2); assert.equal(initial.scriptDigest, directorGeneratedStoryScriptDigest(project.story.productionScript));
  const source = initial.sets[0].actors.mara.source;
  assert.equal(project.story.productionScript.slice(source.startOffset, source.endOffset), source.text);
  const forged = structuredClone(project.story); forged.storyboard.initialStaging.sets[0].actors.mara.position = 'At a client-invented trapdoor.';
  project = await f.service.save(project.id, { revision: project.revision, story: forged });
  assert.deepEqual(project.story.storyboard.initialStaging, initial);
  assert.equal(project.story.script, exactScript); assert.equal(project.plan.shots.length, 6);
  await f.restart(); const reopened = await f.service.read(project.id);
  assert.deepEqual(reopened.story.storyboard.initialStaging, initial);
  assert.deepEqual(reopened.plan, project.plan);
});
function resolvedReviewData(data) {
  const resolve = value => Array.isArray(value) ? value.map(resolve)
    : value && typeof value === 'object' ? Object.keys(value).length === 1 && typeof value.factRef === 'string'
      ? (assert.ok(Object.hasOwn(data.sharedFacts || {}, value.factRef)), data.sharedFacts[value.factRef])
      : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolve(item)])) : value;
  return resolve(data);
}

test('one narrative call creates a draft whole screenplay; production partitioning and pixel acceptance stay separate', async t => {
  const f = await fixture(t); let project = await f.service.create(input());
  await assert.rejects(f.service.plan(project.id, { revision: project.revision }), { code: 'director_story_confirmation_required' });
  const response = await f.service.handle({ method: 'POST', path: '/api/director/projects/' + project.id + '/story', body: { revision: project.revision } });
  assert.equal(response.status, 202); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.story.status, 'draft'); assert.equal(project.story.pipeline, 'narrative-first-v1');
  assert.equal(project.story.worldPrepared, false); assert.equal(project.story.beats.length, 1); assert.equal(project.story.beats[0].id, 'narrative_whole');
  assert.equal(project.story.directionReview, undefined); assert.equal(project.plan, null); assert.equal(f.runtime.calls.length, 1);
  assert.deepEqual(f.runtime.calls[0].schema.required, ['title', 'synopsis', 'bible', 'script', 'endingPrompt', 'characters', 'locations']);
  assert.equal(project.story.script, story([]).script); assert.equal(project.story.endingPrompt, story([]).endingPrompt);
  const screenplay = project.story.script;
  await f.service.plan(project.id, { revision: project.revision }); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.story.script, screenplay); assert.equal(project.story.worldPrepared, true);
  assert.equal(project.plan.shots.length, 6); assert.ok(project.plan.shots.every(shot => shot.duration === 10));
  assert.equal(project.plan.review.scope, 'preproduction-contract'); assert.equal(project.plan.review.semanticApproval, false);
  assert.equal(project.plan.storyFingerprint, project.story.fingerprint); assert.equal(f.runtime.calls.filter(creativeReviewCall).length, 0);
  const coverageCalls = f.runtime.calls.filter(call => call.schema.properties?.checks);
  assert.equal(coverageCalls.length, 1, 'complete original-story coverage is checked separately from material and video pixels');
  assert.equal(f.runtime.calls.filter(call => call.schema.properties?.verdict || call.schema.properties?.locationRoles).length, 0);
  await f.restart(); assert.equal((await f.service.read(project.id)).story.script, screenplay);
});

test('whole-story progression precedes scoped single-shot writers with exact allocation and complete preceding actor/prop endpoints', async t => {
  const f = await fixture(t); const project = await planned(f, { ...input(), references: refs(), idea: 'Use 3 shots to deliver the letter.', targetSeconds: 24 });
  const progression = f.runtime.calls.filter(call => call.schema.properties?.entries && !call.schema.properties.sequence);
  assert.equal(readRequest(progression[0]).originalStory.script, project.story.script);
  const events = f.runtime.calls.filter(call => call.schema.properties?.events); assert.equal(events.length, 3);
  for (const [index, call] of events.entries()) {
    const request=readRequest(call);assert.equal(request.confirmedNarrative, undefined);
    assert.equal(request.authority.idea,project.idea);assert.equal(request.currentSlot.id,project.plan.shots[index].id);
    assert.deepEqual(request.currentProductionEntry, project.story.storyboard.progressionPlan.entries[index]);
    assert.deepEqual(request.previousProductionEvent, index ? Object.fromEntries(['id', 'title', 'description', 'cause', 'result', 'characterIds', 'locationId', 'dialogue'].map(key => [key, project.story.beats[index - 1][key]])) : undefined);
    assert.equal(request.eventTaskProjection.semanticApproval, false); assert.equal(request.eventTaskProjection.pixelApproval, false);
    assert.ok(f.runtime.calls.indexOf(progression[0]) < f.runtime.calls.indexOf(call));
    assert.equal(call.schema.properties.events.minItems,1);assert.equal(call.schema.properties.events.maxItems,1);
    assert.deepEqual(call.schema.properties.events.items.properties.id.enum,[project.story.beats[index].id]);
    assert.equal(request.finalSlot,index===events.length-1);
  }
  const writers = f.runtime.calls.filter(call => call.schema.properties?.windows?.type === 'array' && !call.schema.properties?.dialogueWindows);
  assert.equal(f.runtime.calls.filter(call => call.schema.properties?.windows?.type === 'object' && !call.schema.properties?.dialogueWindows).length, 3,
    'Each shot has a separate physics writer before the picture-and-sound writer.');
  const pictures = f.runtime.calls.filter(call => call.schema.properties?.firstPicture && !call.schema.properties?.windows);
  assert.equal(writers.length, 3); assert.equal(project.plan.shots.reduce((sum, shot) => sum + shot.duration, 0), 24);
  assert.equal(pictures.length, 3);
  for (const [index, call] of writers.entries()) {
    const request = readRequest(call); assert.equal(request.confirmedNarrative, undefined); assert.equal(request.authority.idea, project.idea);
    assert.equal(request.allocation, undefined);
    assert.equal(request.currentSlot.id, project.plan.shots[index].id); assert.equal(request.previousPlannedShots, undefined);
    assert.equal(call.schema.properties.action, undefined); assert.equal(call.schema.properties.title, undefined);
    assert.equal(call.schema.properties.dialogue, undefined); assert.deepEqual(project.plan.shots[index].dialogue, request.currentEvent.dialogue);
    assert.deepEqual(project.plan.shots[index].camera.frameCast, { startIds: project.plan.shots[index].continuity.start.actors.map(actor => actor.id), endIds: project.plan.shots[index].continuity.end.actors.map(actor => actor.id) });
    assert.equal(call.schema.properties.continuity, undefined);
    assert.equal(call.schema.properties.firstPicture, undefined);
    assert.equal(call.schema.properties.windows.minItems, 4); assert.equal(call.schema.properties.windows.maxItems, 4);
    assert.equal(project.plan.shots[index].timeline.segments.length, 4);
    assert.equal(project.plan.shots[index].action, request.currentEvent.description);
    assert.equal(project.plan.shots[index].title, project.story.beats[index].title);
    assert.equal(request.currentEventPlanningNotes, undefined);
    assert.equal(request.currentEvent.cause, project.story.beats[index].cause);
    assert.equal(request.currentEvent.result, project.story.beats[index].result);
    assert.equal(request.currentScreenplayRange.sourceText, project.story.productionScript.slice(request.currentScreenplayRange.startOffset, request.currentScreenplayRange.endOffset));
    const preparedSet = structuredClone(project.story.continuity.groups[0]);
    for (const prop of preparedSet.props) delete prop.initialState;
    assert.deepEqual(request.preparedSet, preparedSet, 'geometry and prop identities cannot silently impose unreviewed preparation as current START');
    const pictureCall = pictures[index], picture = readRequest(pictureCall).CURRENT, firstCamera = project.plan.shots[index].timeline.segments[0].camera;
    assert.deepEqual(Object.keys(pictureCall.schema.properties), ['firstPicture']);
    assert.equal(picture.shotId, project.plan.shots[index].id);
    assert.deepEqual(picture.currentSource, project.story.storyboard.sourceRanges[index]);
    assert.deepEqual(picture.acceptedCamera, { shotSize: firstCamera.shotSize, angle: firstCamera.angle, framedActorIds: firstCamera.framedActorIds,
      framedPropIds: firstCamera.framedPropIds });
    assert.deepEqual(picture.visibleStartActors.map(actor => actor.id), firstCamera.framedActorIds);
    assert.equal(picture.humanAuthority.idea, project.idea);
    assert.equal(picture.openingStill, undefined); assert.equal(picture.confirmedNarrative, undefined);
    assert.ok(f.runtime.calls.indexOf(call) < f.runtime.calls.indexOf(pictureCall));
    assert.equal(project.plan.shots[index].timeline.firstPicture.text, directorFirstPictureFixture(pictureCall).firstPicture);
    if (index) {
      assert.deepEqual(request.startingState, project.plan.shots[index].continuity.start);
      assert.equal(request.openingActorsRequired, false);
      assert.equal(request.previousPlannedShots, undefined);
      assert.deepEqual(project.plan.shots[index - 1].continuity.end, project.plan.shots[index].continuity.start);
    } else assert.equal(request.openingActorsRequired, true);
  }
  assert.equal(project.plan.shots.at(-1).continuity.end.props[0].ownerId, '');
  assert.equal(project.plan.shots.at(-1).continuity.end.props[0].location, 'Inside closed postbox');
});

test('current-passage allocation keeps visual prose silent, exact speech in order and the screenplay closure in the final slot',async t=>{
  const passages=[
    'A camera pans across the station. Mara stands beside the clock with empty hands.',
    'Mara picks up a white letter from the station floor and looks toward the red postbox.',
    'MARA\n(softly)\nThe letter is still here.',
    'Mara walks along the station path toward the red postbox, carrying the letter.',
    'MARA\n(quietly)\nI will post it.',
    'She puts the letter into the postbox and closes it. The camera slowly moves closer to Mara. The station fades to black as a distant clock chimes.'
  ],script=passages.join('\n\n'),endingSummary='Mara stands alone in the station, reflecting on the letter after her decision.';
  const actions=[passages[0],passages[1],'Perform the allocated spoken exchange in its written order.',passages[3],'Perform the allocated spoken exchange in its written order.',passages[5]];
  const speech={2:[{characterId:'mara',text:'The letter is still here.',delivery:'softly'}],4:[{characterId:'mara',text:'I will post it.',delivery:'quietly'}]};
  const f=await fixture(t,{respond:args=>{
    if(narrativeCall(args)){const draft=reply(args);return {...draft,script,endingPrompt:endingSummary};}
    if(args.schema.properties.entries?.type === 'array' && !args.schema.properties.sequence) {
      const request = readRequest(args), result = reply(args);
      result.speechOwnership = Object.fromEntries(request.sourceSpeech.map(line => [String(line.sourceIndex), {
        usage: 'spoken', eventId: request.slots[line.text === 'The letter is still here.' ? 2 : 4].eventId, characterId: 'mara' }]));
      result.entries = request.requestedEntries.map(slot => {
        const index = request.slots.findIndex(item => item.eventId === slot.eventId);
        return { eventId: slot.eventId, incoming: index ? 'The preceding passage has completed.' : 'The station scene begins.',
          development: actions[index], result: index === 5 ? 'The image has faded to black and the clock has chimed.' : 'The current passage reaches its visible result.',
          characterIds: ['mara'], locationId: 'village', newDialogue: [] };
      });
      return result;
    }
    if(args.schema.properties.events){
      const request=readRequest(args),slot=request.currentSlot,index=slot.position-1;
      assert.equal(request.currentProductionEntry.development, actions[index]);
      assert.deepEqual(request.currentProductionEntry.dialogue, speech[index] || []);
      assert.equal(request.confirmedNarrative, undefined);
      const event={id:slot.beatId,title:'Passage '+slot.position,description:actions[index],cause:index?'The preceding passage has completed.':'The station scene begins.',
        result:index===5?'The image has faded to black and the clock has chimed.':'The current passage reaches its visible result.',characterIds:['mara'],locationId:'village',
        dialogueDelivery:Object.fromEntries((speech[index] || []).map((line, lineIndex) => [String(lineIndex), line.delivery]))};
      assert.equal(args.schema.properties.events.items.properties.dialogue,undefined);
      return {events:[Object.fromEntries(Object.keys(args.schema.properties.events.items.properties).map(key=>[key,event[key]]))]};
    }
    return reply(args);
  }});
  const project=await planned(f,{...input(),targetSeconds:60});
  assert.equal(project.story.script,script);assert.equal(project.story.endingPrompt,endingSummary);
  assert.deepEqual(project.plan.shots.map(shot=>shot.action),actions);
  assert.deepEqual(project.plan.shots.map(shot=>shot.dialogue),actions.map((_,index)=>speech[index]||[]));
  assert.deepEqual(project.plan.shots.flatMap(shot=>shot.dialogue.map(line=>line.text)),['The letter is still here.','I will post it.']);
  assert.equal(project.plan.shots.at(-1).action,passages.at(-1));assert.notEqual(project.plan.shots.at(-1).action,endingSummary);
  assert.equal(project.plan.shots.at(-1).camera.movement,'slow-push-in');
  const finalStage = f.runtime.calls.filter(call=>call.schema.properties.windows).at(-1);
  assert.deepEqual(readRequest(finalStage).CURRENT.sourceCamera,{movement:'slow-push-in',evidence:'The camera slowly moves closer to Mara.'});
  assert.equal(project.plan.shots.length,6);assert.equal(f.runtime.calls.filter(call=>call.schema.properties.events).length,6);
  const roleCalls = f.runtime.calls.filter(call => call.schema.properties.cues);
  assert.equal(roleCalls.length, 0, 'expanded events classify their complete current source in the existing schedule call');
  const schedules = f.runtime.calls.filter(call => call.schema.properties.dialogueWindows);
  assert.equal(schedules.length, 6);
  assert.deepEqual(schedules.map(call => readRequest(call).currentEvent.description), actions);
  assert.ok(schedules.every(call => call.schema.properties.sourceRoles));
  assert.equal(project.plan.review.semanticApproval,false,'Explicit transport replies prove scope and inheritance, not native screenplay quality.');
});

test('an 8K planning overflow fails honestly and preserves the entire saved screenplay and plan without truncating authority', async t => {
  // Synthetic larger-context setup establishes a complete prior plan for the
  // long authored source; it does not change production model defaults.
  let context = 16384;
  // The compact ordinary six-shot flow now fits 8K. Exercise a genuinely
  // larger authored screenplay, rather than demanding obsolete duplicated
  // app staging consume the smaller model's input budget.
  const authoredScript = Array.from({ length: 88 }, (_, index) => `Authored detail ${index + 1}: Mara carries the same letter along the station path, preserving its crease and red postbox delivery.`).join('\n');
  const f = await fixture(t, { modelState: async () => ({ ...state, models: state.models.map(model => ({ ...model, context })) }), respond(args) {
    const result = reply(args);
    if (narrativeCall(args)) result.script = authoredScript;
    return result;
  } });
  let project = await confirmed(f, { ...input(), script: authoredScript, idea: 'Keep every letter action and its completed delivery.', style: 'Natural daylight with the unchanged red coat.' });
  context = 32768;
  await f.service.plan(project.id, { revision: project.revision }); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error);
  assert.equal(project.script, authoredScript); assert.equal(project.story.script, authoredScript);
  const before = structuredClone({ story: project.story, plan: project.plan }), callsBefore = f.runtime.calls.length;
  context = 8192;
  await f.service.plan(project.id, { revision: project.revision }); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'failed'); assert.equal(project.ai.errorCode, 'director_film_progression_context_too_large');
  assert.match(project.ai.error, /8192-token model[\s\S]*Nothing was truncated/);
  assert.deepEqual({ story: project.story, plan: project.plan }, before);
  for (const call of f.runtime.calls.slice(callsBefore)) {
    const request = readRequest(call);
    assert.equal(request.originalStory.script, before.story.script);
    assert.equal(request.humanAuthority.script, authoredScript);
    assert.equal(request.humanAuthority.idea, project.idea); assert.equal(request.humanAuthority.style, project.style);
  }
  await f.restart(); const saved = await f.service.read(project.id);
  assert.deepEqual({ story: saved.story, plan: saved.plan }, before);
});

test('rejected narrative JSON preserves exact raw output and syntax evidence before one bounded complete retry', async t => {
  let attempts = 0; const rejectedOutput = '  ```json\n{"title":"The letter",""script":"Broken"}\n```  ', syntaxDetail = "Expected ':' after property name in JSON at position 24";
  const f = await fixture(t, { respond(args) {
    if (narrativeCall(args) && ++attempts === 1) throw Object.assign(new Error('The native text encoder returned invalid JSON. ' + syntaxDetail), { code: 'invalid-ai-output', rejectedOutput, syntaxDetail });
    if (narrativeCall(args)) assert.ok(readRequest(args).correction.includes(syntaxDetail));
    return reply(args);
  } });
  let project = await f.service.create(input()); await f.service.story(project.id, { revision: project.revision }); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(attempts, 2);
  assert.equal(project.ai.outputRepairs[0].rejectedOutput, rejectedOutput); assert.equal(project.ai.outputRepairs[0].syntaxDetail, syntaxDetail);
  assert.equal(project.ai.outputRepairs[0].output, undefined); assert.equal(project.idea, ''); assert.equal(project.script, '');
});

test('failed or late canceled narrative creation never replaces an already saved story or production plan', async t => {
  let mode = 'okay', release, entered;
  const gate = new Promise(resolve => { entered = resolve; });
  const f = await fixture(t, { async respond(args) {
    if (narrativeCall(args) && mode === 'failed') throw Object.assign(new Error('Repeated malformed complete response.'), { code: 'invalid-ai-output', rejectedOutput: '{broken'});
    if (narrativeCall(args) && mode === 'blocked') { entered(); await new Promise(resolve => { release = resolve; }); }
    return reply(args);
  } });
  let project = await planned(f), before = structuredClone({ story: project.story, plan: project.plan });
  mode = 'failed'; await f.service.story(project.id, { revision: project.revision }); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'failed'); assert.deepEqual({ story: project.story, plan: project.plan }, before);
  mode = 'blocked'; await f.service.story(project.id, { revision: project.revision }); await gate;
  project = f.service.cancelAi(project.id); release(); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'canceled'); assert.deepEqual({ story: project.story, plan: project.plan }, before);
  await f.restart(); assert.deepEqual({ story: (await f.service.read(project.id)).story, plan: (await f.service.read(project.id)).plan }, before);
});

test('draft story publication cannot manufacture semantic approval, and clients cannot forge story or structural-plan review receipts', async t => {
  const f = await fixture(t); let project = await confirmed(f);
  project = await f.service.save(project.id, { revision: project.revision, story: { ...project.story, directionReview: { status: 'passed', modelId: 'forged' } } });
  assert.equal(project.story.directionReview, undefined);
  await f.service.plan(project.id, { revision: project.revision }); project = await finished(f, project.id);
  const receipt = structuredClone(project.plan.review);
  project = await f.service.save(project.id, { revision: project.revision, plan: { ...project.plan, review: { status: 'passed', semanticApproval: true, modelId: 'forged' } } });
  assert.deepEqual(project.plan.review, receipt); assert.equal(project.plan.review.semanticApproval, false);
  const edited = structuredClone(project.plan); edited.shots[0].prompt += ' Manual authored camera change.'; edited.review = receipt;
  project = await f.service.save(project.id, { revision: project.revision, plan: edited }); assert.equal(project.plan.review, undefined);
});

test('semantic plan receipts are server-owned, survive exact saves, and become stale after human changes before any generation', async t => {
  let submissions = 0;
  const f = await fixture(t, { execution: { async generate() { submissions++; throw new Error('No GPU submission should reach this stale receipt.'); } } });
  let project = await planned(f), receipt = structuredClone(project.planSemanticReview);
  assert.equal(receipt.status, 'passed');
  project = await f.service.save(project.id, { revision: project.revision, plan: project.plan,
    planSemanticReview: { ...receipt, inputFingerprint: 'forged', reviewer: { id: 'forged' } } });
  assert.deepEqual(project.planSemanticReview, receipt);
  project = await f.service.save(project.id, { revision: project.revision, comments: [{ text: 'Keep the final physical pause unchanged.' }] });
  assert.equal(project.planSemanticReview.status, 'stale'); assert.equal(project.story.script, story([]).script);
  await assert.rejects(f.service.generate(project.id, { revision: project.revision }), { code: 'director_semantic_plan_review_required' });
  assert.equal(submissions, 0);
  await f.restart(); assert.equal((await f.service.read(project.id)).planSemanticReview.status, 'stale');
});

test('a genuine generated-source contradiction receives one bounded story revision with immutable human direction and complete rejected evidence', async t => {
  let reviewCalls = 0, revisedOutput;
  const f = await fixture(t, { respond(args) {
    if (args.schema.oneOf && readRequest(args).taskScope?.kind === 'source-only-upstream-confirmation') return originalSourceConflictReply(args);
    if (args.schema.properties?.passed && semanticReviewKind(args) !== 'shot-checkpoint' && ++reviewCalls === 1) return { passed: false, summary: '  The generated proposal needs a causal repair.  ',
      issues: [{ shotIds: [], objectEvidence: [], origin: 'source_story', reason: 'The original bible and ending place the same letter in incompatible final locations.',
        repairDirection: 'Preserve the quiet letter delivery and clarify its completed consequence.' }] };
    const result = reply(args);
    if (narrativeCall(args) && readRequest(args).previousNarrative) {
      revisedOutput = { ...result, script: result.script + ' Mara waits quietly beside the closed postbox.' };
      return revisedOutput;
    }
    if (narrativeCall(args)) result.bible += ' ' + incompatibleEnding;
    return result;
  } });
  const human = { ...input(), idea: 'Keep the delivery quiet.', style: 'Watercolor; no extra spoken words.',
    references: refs().map(reference => ({ ...reference, description: 'Keep the red coat unchanged.' })) };
  let project = await confirmed(f, human), original = structuredClone(project.story);
  await f.service.plan(project.id, { revision: project.revision }); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error);
  assert.equal(project.ai.semanticReviews.length, 2); assert.equal(project.ai.semanticStoryRepairs.length, 1);
  assert.equal(reviewCalls, 2);
  assert.equal(f.runtime.calls.filter(call => semanticReviewKind(call) === 'shot-checkpoint').length, 12,
    'both full storyboard attempts explicitly approve all six current-shot checkpoints before their global judgment');
  assert.equal(project.ai.semanticRepairs, undefined); assert.equal(project.story.id, original.id);
  assert.equal(project.story.script, revisedOutput.script); assert.equal(directorGeneratedStorySourceCurrent(project), true);
  assert.equal(project.idea, human.idea); assert.equal(project.script, ''); assert.equal(project.style, human.style);
  assert.deepEqual(project.references, human.references);
  const diagnostic = project.ai.semanticStoryRepairs[0], request = readRequest(f.runtime.calls.filter(narrativeCall).at(-1));
  assert.equal(diagnostic.previousStory.script, original.script); assert.equal(diagnostic.previousPlan.script, original.script);
  assert.equal(diagnostic.rejectedReview.status, 'needs_changes'); assert.deepEqual(diagnostic.rawRevisionOutput, revisedOutput);
  assert.equal(diagnostic.rejectedReview.reviews[0].rawOutput.summary, '  The generated proposal needs a causal repair.  ');
  assert.equal(diagnostic.rejectedReview.reviews[0].summary, 'The generated proposal needs a causal repair.');
  for (const review of project.planSemanticReview.reviews) assert.deepEqual(review.rawOutput,
    { passed: true, summary: 'Explicit mocked current textual scope; no pixel approval.', issues: [] });
  assert.equal(request.previousNarrative.script, original.script); assert.equal(request.authority.idea, human.idea);
  assert.equal(request.authority.style, human.style); assert.equal(request.authority.references[0].description, human.references[0].description);
  assert.deepEqual(project.plan.shots.map(shot => shot.id), diagnostic.previousPlan.shots.map(shot => shot.id));
  assert.equal(project.ai.completedStages, project.ai.totalStages); assert.equal(project.planSemanticReview.status, 'passed');
});

test('source-story review never automatically rewrites a supplied screenplay or a manually edited story', async t => {
  for (const kind of ['supplied-screenplay', 'manual-story', 'manual-bible']) await t.test(kind, async t => {
    let reject = false, revisions = 0;
    const f = await fixture(t, { respond(args) {
      if (args.schema.oneOf && readRequest(args).taskScope?.kind === 'source-only-upstream-confirmation') return originalSourceConflictReply(args);
      if (args.schema.properties?.passed && semanticReviewKind(args) !== 'shot-checkpoint' && reject) return { passed: false, summary: 'An immutable source contradiction was reported.',
        issues: [{ shotIds: [], objectEvidence: [], origin: 'source_story', reason: 'The original bible and ending assign incompatible final letter locations.',
          repairDirection: 'Do not change human source facts automatically.' }] };
      if (narrativeCall(args) && readRequest(args).previousNarrative) revisions++;
      const result = reply(args);
      if (narrativeCall(args)) result.bible += ' ' + incompatibleEnding;
      return result;
    } });
    let project = await planned(f, { ...input(), ...(kind === 'supplied-screenplay' ? { script: story([]).script } : {}) });
    if (kind !== 'supplied-screenplay') {
      project = await f.service.save(project.id, { revision: project.revision,
        story: { ...project.story, ...(kind === 'manual-story' ? { script: project.story.script + ' She remains there quietly.' }
          : { bible: project.story.bible + ' Preserve this exact manually authored quiet ending.' }) } });
      assert.equal(project.story.manualStoryEdit, true);
      project = await f.service.save(project.id, { revision: project.revision, story: { ...project.story, manualStoryEdit: false } });
      assert.equal(project.story.manualStoryEdit, true, 'the client cannot erase server-known manual authorship');
      project = await f.service.confirmStory(project.id, { revision: project.revision, storyId: project.story.id });
      if (kind === 'manual-story') assert.equal(project.story.generatedSource, undefined);
      else assert.equal(directorGeneratedStorySourceCurrent(project), true, 'the camera receipt can remain current without authorizing story rewriting');
    }
    const before = structuredClone({ story: project.story, plan: project.plan, script: project.script });
    reject = true; await f.service.plan(project.id, { revision: project.revision }); project = await finished(f, project.id);
    assert.equal(project.ai.status, 'failed'); assert.equal(project.ai.errorCode, 'director_semantic_story_revision_required');
    assert.deepEqual({ story: project.story, plan: project.plan, script: project.script }, before);
    assert.equal(revisions, 0); assert.equal(project.ai.semanticStoryRepairs, undefined);
    assert.equal(project.ai.rejectedSemanticPlan.review.reviews[0].issues[0].origin, 'source_story');
  });
});

test('exact saves, confirmation and material resource preparation do not mark a story manually edited, while a new Story action resets authorship', async t => {
  const f = await fixture(t); let project = await planned(f);
  assert.equal(project.story.manualStoryEdit, undefined);
  const originalStory = structuredClone(project.story);
  project = await f.service.save(project.id, { revision: project.revision, story: { ...project.story, manualStoryEdit: true } });
  for (const key of ['mode', 'title', 'synopsis', 'bible', 'script', 'endingPrompt', 'characters', 'locations', 'beats', 'continuity']) assert.deepEqual(project.story[key], originalStory[key], key);
  assert.equal(project.story.manualStoryEdit, undefined, 'clients cannot manufacture the server marker either');
  const resourceStory = structuredClone(project.story); resourceStory.characters[0].imagePrompt += ' Prepared visual material description.';
  project = await f.service.save(project.id, { revision: project.revision, story: resourceStory });
  assert.equal(project.story.manualStoryEdit, undefined);
  project = await f.service.confirmStory(project.id, { revision: project.revision, storyId: project.story.id });
  assert.equal(project.story.manualStoryEdit, undefined);
  project = await f.service.save(project.id, { revision: project.revision, story: { ...project.story, title: 'A human title' } });
  assert.equal(project.story.manualStoryEdit, true);
  await f.restart(); project = await f.service.read(project.id); assert.equal(project.story.manualStoryEdit, true);
  await f.service.story(project.id, { revision: project.revision }); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.story.manualStoryEdit, undefined);
});

test('typed suffix repairs and generated-story revisions share the same two-repair whole-plan budget', async t => {
  let rounds = 0;
  const f = await fixture(t, { respond(args) {
    if (args.schema.oneOf && readRequest(args).taskScope?.kind === 'source-only-upstream-confirmation' && rounds >= 2) return originalSourceConflictReply(args);
    if (args.schema.properties?.passed && semanticReviewKind(args) !== 'shot-checkpoint') {
      const scope = readRequest(args).reviewScope;
      if (['whole-plan', 'story-overview', 'narrative-overview'].includes(scope.kind)) rounds++;
      if (rounds <= 2) return { passed: false, summary: 'A bounded causal defect needs repair.',
        issues: [{ shotIds: rounds === 1 ? [args.schema.$defs.issue.properties.shotIds.items.enum.at(-1)] : [], objectEvidence: [],
          origin: rounds === 1 ? 'shot_plan' : 'source_story', reason: 'The stated outcome needs a faithful causal repair.',
          repairDirection: 'Keep the authored letter delivery and make its current outcome consistent.' }] };
    }
    const result = reply(args);
    if (narrativeCall(args) && readRequest(args).previousNarrative) result.script += ' Mara waits quietly beside the closed postbox.';
    else if (narrativeCall(args)) result.bible += ' ' + incompatibleEnding;
    return result;
  } });
  let project = await planned(f);
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(rounds, 3);
  assert.deepEqual(project.ai.semanticReviews.map(review => review.attempt), [1, 2, 3]);
  assert.equal(project.ai.semanticRepairs.length, 1); assert.equal(project.ai.semanticStoryRepairs.length, 1);
  assert.equal(project.ai.semanticRepairs[0].attempt, 1); assert.equal(project.ai.semanticStoryRepairs[0].attempt, 2);
  assert.equal(project.ai.completedStages, project.ai.totalStages); assert.equal(project.planSemanticReview.status, 'passed');
});

test('complete human screenplay, descriptions, language and style reach narrative creation without being replaced by reference captions', async t => {
  const f = await fixture(t), suppliedScript = 'Mara says "안녕". She sits quietly, leaves the letter unopened, and returns home.';
  let project = await f.service.create({ ...input(), references: refs(), script: suppliedScript, style: 'Watercolor; do not open the letter.', idea: 'Keep the quiet ending.' });
  await f.service.story(project.id, { revision: project.revision }); project = await finished(f, project.id);
  const request = readRequest(f.runtime.calls.find(narrativeCall));
  assert.equal(request.mode, 'script'); assert.equal(request.authority.suppliedScript, suppliedScript); assert.equal(request.authority.style, project.style);
  assert.equal(request.authority.idea, project.idea); assert.deepEqual(request.authority.references[0].observed.uncertainties, ['The hidden parts of the station are not observed.']);
  assert.equal(project.script, suppliedScript);
  project = await f.service.save(project.id, { revision: project.revision, script: '', idea: 'A lost letter finds its way home.' });
  await f.service.story(project.id, { revision: project.revision }); project = await finished(f, project.id); assert.equal(project.story.mode, 'idea');
});

test('new reference-only autosaves preserve absent story and reject invented/deleted identities, then create one complete narrative', async t => {
  const f = await fixture(t); let project = await f.service.create(input());
  project = await f.service.save(project.id, { revision: project.revision, references: refs(), story: null, plan: null });
  assert.equal(project.story, null); assert.equal(f.runtime.calls.length, 0); const absent = structuredClone(project);
  await assert.rejects(f.service.save(project.id, { revision: project.revision, story: { ...story([]), id: 'forged' } }), { statusCode: 400 });
  await assert.rejects(f.service.create({ ...input(), story: { ...story([]), id: 'forged' } }), { statusCode: 400 });
  assert.deepEqual(await f.service.read(project.id), absent);
  await f.service.story(project.id, { revision: project.revision }); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.story.mode, 'references');
  assert.equal(f.runtime.calls.filter(narrativeCall).length, 1); assert.equal(f.runtime.calls.filter(call => call.schema.properties?.subjects).length, 1);
  const created = structuredClone(project);
  for (const value of [null, { ...project.story, id: 'replacement' }]) await assert.rejects(f.service.save(project.id, { revision: project.revision, story: value }), { statusCode: 400 });
  assert.deepEqual(await f.service.read(project.id), created);
});

test('deferred grounding coverage requires every complete current source and target, rejecting missing, stale and failed receipts', () => {
  const project = { ...input(), idea: 'Keep the full observed coat and place.', style: 'Natural realism.', references: refs(),
    referenceAnalysis: [{ referenceId: 'hero-image', sourceId: 'image-original', sha256: 'a'.repeat(64), description: 'A woman in a red coat on a station platform.',
      subjects: ['one woman in a red coat'], setting: 'A station platform.', style: 'Natural daylight.', uncertainties: ['The distant doorway is unseen.'] }] };
  const currentStory = { ...story([]), mode: 'references' }, ids = ['hero-image'];
  const scopes = directorStoryDirectionScopes(project, currentStory, { partition: true });
  const reviews = scopes.filter(scope => scope.kind === 'reference-grounding').map(scope => ({ scope, modelId: 'writer',
    storyFingerprint: directorStoryFingerprint(currentStory), inputFingerprint: directorStoryInputFingerprint(project),
    result: normalizeDirectorStoryDirection({ checks: [{ criterion: 'reference_grounding', passed: true, evidence: 'The full observed source and both candidate declarations were compared.', correction: '' }] }, scope) }));
  const coverage = (source = project, draft = currentStory, records = reviews) => directorDeferredReferenceGroundingCoverage(source, draft, ids, records, { reviewerModelId: 'writer' });
  const accepted = coverage(); assert.equal(accepted.passed, true); assert.equal(accepted.references[0].passed, true);
  assert.deepEqual(accepted.references[0].checkedEntities.map(({ role, id }) => ({ role, id })), [{ role: 'character', id: 'mara' }, { role: 'location', id: 'village' }]);
  assert.match(accepted.references[0].sourceFingerprint, /^[0-9a-f]{64}$/); assert.equal(accepted.references[0].sha256, project.referenceAnalysis[0].sha256);
  assert.equal(coverage(project, currentStory, []).passed, false);
  const mutations = [
    review => review.scope.payload.story.locations = [],
    review => review.scope.payload.story.characters[0].appearance = 'A shortened appearance.',
    review => review.scope.payload.authority.references[0].observed.uncertainties = [],
    review => review.scope.payload.authority.references[0].observed.description = 'A shorter source caption.',
    review => review.scope.payload.authority.idea = 'A different human request.',
    review => review.modelId = 'another-reviewer',
    review => review.storyFingerprint = 'old-story',
    review => review.inputFingerprint = 'old-source',
    review => review.result.checks[0].passed = false,
    review => review.result.checks = [],
  ];
  for (const mutate of mutations) { const changed = structuredClone(reviews); mutate(changed[0]); assert.equal(coverage(project, currentStory, changed).passed, false); }
  const changedStory = structuredClone(currentStory); changedStory.locations[0].description += ' A newly authored doorway.';
  assert.equal(coverage(project, changedStory).passed, false);
  const changedSource = structuredClone(project); changedSource.referenceAnalysis[0].description += ' A complete newly verified source fact.';
  assert.equal(coverage(changedSource).passed, false, 'Changed observation prose cannot reuse old evidence even when its image hash is unchanged.');
  const noAnalysis = structuredClone(project); noAnalysis.referenceAnalysis = [];
  assert.equal(coverage(noAnalysis).passed, false);
  const emptyGraph = { ...currentStory, characters: [], locations: [] };
  assert.equal(coverage(project, emptyGraph, []).passed, false, 'An empty graph still needs an actual complete-source review.');
  const emptyScope = directorStoryDirectionScopes(project, emptyGraph, { partition: true }).find(scope => scope.kind === 'reference-grounding');
  const emptyReview = { ...reviews[0], scope: emptyScope, storyFingerprint: directorStoryFingerprint(emptyGraph) };
  assert.equal(coverage(project, emptyGraph, [emptyReview]).passed, true);
});


test('reference-only story analyzes actual pixels with a separate vision model, caches the source hash and invalidates changed pixels', async t => {
  const f = await fixture(t); let project = await f.service.create({ ...input(), references: refs() });
  await f.service.story(project.id, { revision: project.revision, analysisModelId: 'vision' }); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.story.mode, 'references');
  const analysisCall = f.runtime.calls.find(call => call.schema.properties?.subjects);
  assert.equal(analysisCall.modelId, 'vision'); assert.match(analysisCall.messages[1].content[1].image_url.url, /^data:image\/jpeg;base64,/);
  const writerCall = f.runtime.calls.find(call => call.schema.properties?.characters), writerData = JSON.parse(writerCall.messages[1].content);
  assert.equal(writerCall.modelId, 'writer'); assert.equal(writerData.authority.references[0].observed.description, 'A visible woman wearing a red coat.');
  const receipt = project.referenceAnalysis[0]; assert.equal(receipt.width, 32); assert.equal(receipt.height, 48); assert.equal(receipt.sourceId, 'image-original'); assert.match(receipt.sha256, /^[0-9a-f]{64}$/); assert.equal('dataUrl' in receipt, false);
  const analyses = () => f.runtime.calls.filter(call => call.schema.properties?.subjects).length;
  await f.service.story(project.id, { revision: project.revision }); project = await finished(f, project.id); assert.equal(analyses(), 1);
  f.setBuffer(await sharp({ create: { width: 32, height: 48, channels: 3, background: '#2040ff' } }).png().toBuffer());
  await f.service.story(project.id, { revision: project.revision }); project = await finished(f, project.id); assert.equal(analyses(), 2); assert.notEqual(project.referenceAnalysis[0].sha256, receipt.sha256);
});


test('bounded continuity pages retain every finding and apply all targeted repairs before approval', async t => {
  let repaired = false, findings;
  const repairRequests = [], pages = [];
  const f = await fixture(t, { modelState: pagingModelState, respond(args) {
    if (args.schema.properties?.appliedCommentIds) { repaired = true; repairRequests.push(JSON.parse(args.messages.at(-1).content)); return reply(args); }
    if (!args.schema.properties?.issues || args.schema.properties?.passed) return reply(args);
    const data = JSON.parse(args.messages.at(-1).content);
    assert.deepEqual(data.outputPolicy, { paged: true, pageSize: 2 });
    assert.equal(args.schema.properties?.issues.maxItems, 2); assert.equal(args.schema.properties?.summary.maxLength, 120);
    assert.equal(args.schema.properties?.issues.items.properties.message.maxLength, 120); assert.equal(args.schema.properties?.issues.items.properties.suggestion.maxLength, 160);
    assert.equal(args.maxTokens, 2400);
    findings ||= [
      { id: 'pickup', severity: 'error', category: 'causality', shotIds: [data.shots[0].id], message: 'Clarify the visible letter pickup.', suggestion: 'Show the letter lifting off the platform.' },
      { id: 'coat', severity: 'error', category: 'identity', shotIds: [data.shots[1].id], message: 'Keep the same red coat.', suggestion: 'State that the red coat remains unchanged.' },
      { id: 'walk', severity: 'warning', category: 'timing', shotIds: [data.shots[1].id], message: 'The walk needs a deliberate pace.', suggestion: 'Keep the action brief enough for this shot.' },
      { id: 'delivery', severity: 'error', category: 'ending', shotIds: [data.shots[2].id], message: 'Make the delivery visibly complete.', suggestion: 'End with the owner holding the letter.' },
    ];
    const start = data.alreadyReportedIssues.length;
    assert.ok(start === 0 || start === 2); pages.push({ repaired, start });
    return reviewReply(args, { summary: 'The next bounded findings are listed.', issues: findings.slice(start, start + 2).map(issue => ({ ...issue, severity: repaired ? 'warning' : issue.severity })), hasMore: start === 0 });
  } });
  let project = await planned(f, { ...input(), targetSeconds: 24, idea: 'Use 3 shots to show the letter delivery.' });
  assert.deepEqual(pages, []); assert.deepEqual(repairRequests, []);
  project = await reviewed(f, project);
  assert.equal(project.plan.review.status, 'passed'); assert.equal(project.plan.review.repairAttempts, 1);
  assert.deepEqual(project.plan.review.issues.map(issue => issue.message), findings.map(issue => issue.message));
  assert.equal(new Set(project.plan.review.issues.map(issue => issue.id)).size, 4);
  assert.deepEqual(pages, [{ repaired: false, start: 0 }, { repaired: false, start: 2 }, { repaired: true, start: 0 }, { repaired: true, start: 2 }]);
  assert.deepEqual(repairRequests.flatMap(data => data.currentShots.map(shot => shot.id)), findings.filter(issue => issue.severity === 'error').flatMap(issue => issue.shotIds));
  for (const issue of findings.filter(issue => issue.severity === 'error')) assert.ok(repairRequests.some(data => data.comments.some(comment => comment.text.includes(issue.message) && comment.text.includes(issue.suggestion))));
  assert.equal(project.ai.completedStages, project.ai.totalStages);
});


test('truncated continuity output falls back to every category with unchanged full story and shot context', async t => {
  let enabled = false, broadPages = 0, broadContext, accepted;
  const categoryCalls = [];
  const f = await fixture(t, { modelState: pagingModelState, respond(args) {
    if (!enabled || !args.schema.properties?.issues) return reply(args);
    const data = JSON.parse(args.messages.at(-1).content), categories = data.outputPolicy.categories;
    const { outputPolicy, alreadyReportedIssues, ...context } = data;
    if (!categories) {
      broadContext ||= structuredClone(context);
      if (++broadPages >= 2) throw Object.assign(new Error('The AI answer reached its token limit.'), { code: 'ai-output-truncated' });
      accepted = { id: 'cause', severity: 'warning', category: 'causality', shotIds: [data.shots[0].id], message: 'Preserve the completed pickup.', suggestion: 'Keep the hand holding the letter.' };
      return reviewReply(args, { summary: 'One finding precedes another page.', issues: [accepted], hasMore: true });
    }
    assert.equal(categories.length, 1); assert.equal(outputPolicy.pageSize, 1); assert.equal(args.schema.properties?.issues.maxItems, 1);
    assert.deepEqual(context, broadContext, 'Fallback must narrow only output and preserve the complete authoritative context.');
    assert.deepEqual(alreadyReportedIssues.map(issue => issue.message), categories[0] === 'causality' ? [accepted.message] : []);
    categoryCalls.push(categories[0]);
    return reviewReply(args, { summary: 'This category is fully reviewed.', issues: [{ id: 'extra', severity: 'warning', category: categories[0], shotIds: [data.shots.at(-1).id], message: 'Checked ' + categories[0] + ' consequence.', suggestion: 'Retain the relevant visible story detail.' }], hasMore: false });
  } });
  let project = await planned(f, { ...input(), targetSeconds: 24, idea: 'Use 3 shots to show the letter delivery.' });
  const oldShots = structuredClone(project.plan.shots), oldStory = structuredClone(project.story); enabled = true;
  await f.service.review(project.id, { revision: project.revision }); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.plan.review.status, 'passed');
  assert.deepEqual(categoryCalls, directorReviewCategories); assert.equal(broadPages, 3);
  assert.equal(project.ai.outputRepairs.filter(item => item.incomplete).length, 2);
  assert.equal(project.plan.review.issues.length, 8); assert.equal(project.plan.review.issues[0].message, accepted.message);
  assert.equal(new Set(project.plan.review.issues.map(issue => issue.id)).size, 8);
  assert.deepEqual(project.plan.shots, oldShots); assert.deepEqual(project.story, oldStory);
});


test('a terminal echoed finding retains its strongest warning or error and does not erase a new terminal finding', async t => {
  for (const mode of ['warning', 'error', 'promote', 'demote']) {
    await t.test(mode, async st => {
      const initialSeverity = mode === 'warning' || mode === 'promote' ? 'warning' : 'error';
      const terminalSeverity = mode === 'error' || mode === 'promote' ? 'error' : 'warning';
      const severity = initialSeverity === 'error' || terminalSeverity === 'error' ? 'error' : 'warning';
      let enabled = false, reviews = 0, repairs = 0, known;
      const f = await fixture(st, { modelState: pagingModelState, respond(args) {
        if (!enabled) return reply(args);
        if (args.schema.properties?.appliedCommentIds) { repairs++; return reply(args); }
        if (!args.schema.properties?.issues) return reply(args);
        const data = JSON.parse(args.messages.at(-1).content); reviews++;
        known ||= { id: 'known', severity: initialSeverity, category: 'causality', shotIds: [data.shots[0].id], message: 'Keep the letter pickup visibly complete.', suggestion: 'Show the hand holding the lifted letter.' };
        const terminal = data.alreadyReportedIssues.length > 0;
        const issues = terminal ? [{ ...known, severity: terminalSeverity }, { id: 'new', severity: 'warning', category: 'timing', shotIds: [data.shots[1].id], message: 'Keep the walk pace deliberate.', suggestion: 'Use a short steady walk toward the doorway.' }] : [known];
        return reviewReply(args, { summary: terminal ? 'All requested categories are now reviewed.' : 'Another finding remains.', hasMore: !terminal, issues });
      } });
      let project = await planned(f, { ...input(), targetSeconds: 24, idea: 'Use 3 shots to show the letter delivery.' });
      const oldStory = structuredClone(project.story); enabled = true;
      await f.service.review(project.id, { revision: project.revision }); project = await finished(f, project.id);
      assert.equal(project.ai.status, 'complete', project.ai.error);
      assert.equal(project.plan.review.status, severity === 'error' ? 'needs_changes' : 'passed');
      assert.equal(project.plan.review.issues.length, 2);
      assert.equal(project.plan.review.issues[0].severity, severity); assert.equal(project.plan.review.issues[0].message, known.message);
      assert.equal(project.plan.review.issues[1].message, 'Keep the walk pace deliberate.');
      assert.equal(reviews, severity === 'error' ? 4 : 2); assert.equal(repairs, severity === 'error' ? 1 : 0);
      assert.deepEqual(project.story, oldStory);
    });
  }
});


test('non-progressing broad pages receive one correction and recover through every category without losing known findings', async t => {
  for (const mode of ['repeat', 'empty']) {
    await t.test(mode, async st => {
      let enabled = false, broadCalls = 0, known;
      const categoryCalls = [], corrections = [];
      const f = await fixture(st, { modelState: pagingModelState, respond(args) {
        if (!enabled || !args.schema.properties?.issues) return reply(args);
        const data = JSON.parse(args.messages.at(-1).content), category = data.outputPolicy.categories?.[0];
        known ||= { id: 'known', severity: 'warning', category: 'causality', shotIds: [data.shots[0].id], message: 'Retain the completed pickup.', suggestion: 'The lifted letter stays in her hand.' };
        if (!category) {
          broadCalls++; if (data.correction) corrections.push(data.correction);
          return reviewReply(args, { summary: 'More findings remain.', hasMore: true, issues: mode === 'empty' ? [] : [known] });
        }
        categoryCalls.push(category);
        assert.equal(data.outputPolicy.pageSize, 1);
        return reviewReply(args, { summary: 'This category is now complete.', hasMore: false, issues: mode === 'repeat' && category === 'causality' ? [known] : [] });
      } });
      let project = await planned(f, { ...input(), targetSeconds: 24, idea: 'Use 3 shots to show the letter delivery.' });
      const oldShots = structuredClone(project.plan.shots), oldStory = structuredClone(project.story); enabled = true;
      await f.service.review(project.id, { revision: project.revision }); project = await finished(f, project.id);
      assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.plan.review.status, 'passed');
      assert.equal(broadCalls, mode === 'repeat' ? 3 : 2); assert.equal(corrections.length, 1);
      assert.deepEqual(categoryCalls, directorReviewCategories);
      assert.equal(project.plan.review.issues.length, mode === 'repeat' ? 1 : 0);
      if (mode === 'repeat') assert.equal(project.plan.review.issues[0].message, known.message);
      assert.deepEqual(project.plan.shots, oldShots); assert.deepEqual(project.story, oldStory);
    });
  }
});


test('same-page duplicate findings preserve an error escalation without duplicate repair comments', async t => {
  let enabled = false;
  const repairs = [];
  const f = await fixture(t, { modelState: pagingModelState, respond(args) {
    if (!enabled) return reply(args);
    if (args.schema.properties?.appliedCommentIds) { repairs.push(JSON.parse(args.messages.at(-1).content)); return reply(args); }
    if (!args.schema.properties?.issues) return reply(args);
    const data = JSON.parse(args.messages.at(-1).content), issue = { id: 'finding', category: 'ending', shotIds: [data.shots.at(-1).id], message: 'The final delivery must be visible.', suggestion: 'Show the owner holding the letter at the end.' };
    return reviewReply(args, { summary: 'Every category is now reviewed.', hasMore: false, issues: [{ ...issue, severity: 'warning' }, { ...issue, severity: 'error' }] });
  } });
  let project = await planned(f, { ...input(), targetSeconds: 24, idea: 'Use 3 shots to show the letter delivery.' }); enabled = true;
  await f.service.review(project.id, { revision: project.revision }); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.plan.review.status, 'needs_changes');
  assert.equal(project.plan.review.issues.length, 1); assert.equal(project.plan.review.issues[0].severity, 'error');
  assert.equal(repairs.length, 1); assert.equal(repairs[0].comments.length, 1);
});


test('non-progressing category pages or exhausted page limits fail explicitly and preserve the saved plan', async t => {
  for (const mode of ['repeat', 'empty', 'page-cap']) {
    await t.test(mode, async st => {
      let enabled = false, reviews = 0;
      const f = await fixture(st, { ...(mode === 'page-cap' ? { modelState: async () => ({ ...state, models: state.models.map(model => ({ ...model, context: 16384 })) }) } : {}), respond(args) {
        if (!enabled || !args.schema.properties?.issues) return reply(args);
        const data = JSON.parse(args.messages.at(-1).content); reviews++;
        return reviewReply(args, { summary: 'More findings remain.', hasMore: true, issues: mode === 'empty' ? [] : [{ id: 'finding', severity: 'warning', category: 'causality', shotIds: [data.shots[0].id],
          message: mode === 'repeat' ? 'This is the same already reported finding.' : 'Unresolved finding number ' + reviews + '.', suggestion: 'Clarify the next visible consequence.' }] });
      } });
      let project = await planned(f, { ...input(), targetSeconds: 24, idea: 'Use 3 shots to show the letter delivery.' });
      const old = structuredClone(project.plan), oldStory = structuredClone(project.story); enabled = true;
      await f.service.review(project.id, { revision: project.revision }); project = await finished(f, project.id);
      assert.equal(project.ai.status, 'failed'); assert.equal(project.ai.errorCode, 'director_review_incomplete');
      assert.match(project.ai.error, /could not finish the continuity review/); assert.deepEqual(project.plan, old); assert.deepEqual(project.story, oldStory);
      assert.equal(reviews, mode === 'repeat' ? 5 : mode === 'empty' ? 4 : 16);
      await f.restart(); assert.deepEqual((await f.service.read(project.id)).plan, old);
    });
  }
});


test('category fallback cannot turn more than 32 retained findings into a successful incomplete review', async t => {
  let enabled = false, broadPages = 0;
  const categoryCalls = [];
  const f = await fixture(t, {
    modelState: async () => ({ ...state, models: state.models.map(model => ({ ...model, context: 16384 })) }),
    respond(args) {
      if (!enabled || !args.schema.properties?.issues) return reply(args);
      const data = JSON.parse(args.messages.at(-1).content), category = data.outputPolicy.categories?.[0];
      const finding = (category, index) => ({ id: 'finding', severity: 'warning', category, shotIds: [data.shots[0].id], message: 'Visible issue ' + index + '.', suggestion: 'Keep distinct visible action ' + index + '.' });
      if (!category) {
        if (++broadPages >= 16) throw Object.assign(new Error('The continuation reached its token limit.'), { code: 'ai-output-truncated' });
        return reviewReply(args, { summary: 'Additional findings remain.', hasMore: true, issues: [finding('causality', broadPages * 2 - 1), finding('causality', broadPages * 2)] });
      }
      categoryCalls.push(category);
      return reviewReply(args, { summary: 'This category is fully reviewed.', hasMore: false, issues: [finding(category, 30 + categoryCalls.length)] });
    },
  });
  let project = await planned(f, { ...input(), targetSeconds: 24, idea: 'Use 3 shots to show the letter delivery.' });
  const old = structuredClone(project.plan), oldStory = structuredClone(project.story); enabled = true;
  await f.service.review(project.id, { revision: project.revision }); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'failed'); assert.equal(project.ai.errorCode, 'director_review_incomplete');
  assert.equal(broadPages, 17); assert.deepEqual(categoryCalls, directorReviewCategories.slice(0, 3));
  assert.equal(project.ai.outputRepairs.filter(item => item.incomplete).length, 2);
  assert.deepEqual(project.plan, old); assert.deepEqual(project.story, oldStory);
});


test('canceling a pending continuity continuation preserves the old plan and ignores its late page result', async t => {
  let enabled = false, reviews = 0, release, entered;
  const secondPage = new Promise(resolve => { entered = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { async respond(args) {
    if (!enabled || !args.schema.properties?.issues) return reply(args);
    const data = JSON.parse(args.messages.at(-1).content);
    if (++reviews === 2) { entered(); await blocked; }
    return reviewReply(args, { summary: 'A bounded continuation finding.', hasMore: reviews === 1, issues: [{ id: 'finding', severity: 'warning', category: 'causality', shotIds: [data.shots[0].id], message: 'Visible result number ' + reviews + '.', suggestion: 'Keep its completed visible state.' }] });
  } });
  let project = await planned(f, { ...input(), targetSeconds: 24, idea: 'Use 3 shots to show the letter delivery.' });
  const old = structuredClone(project.plan), oldStory = structuredClone(project.story); enabled = true;
  await f.service.review(project.id, { revision: project.revision }); await secondPage;
  project = f.service.cancelAi(project.id); release(); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'canceled'); assert.deepEqual(project.plan, old); assert.deepEqual(project.story, oldStory);
  await f.restart(); assert.deepEqual((await f.service.read(project.id)).plan, old);
});


test('manual shot edits invalidate server-owned review even when the client supplies a fabricated passed receipt', async t => {
  const f = await fixture(t), project = await reviewed(f, await planned(f)), plan = structuredClone(project.plan); plan.shots[0].prompt += ' An unrelated spaceship appears.';
  plan.review = { ...plan.review, status: 'passed', planFingerprint: 'forged' };
  const saved = await f.service.save(project.id, { revision: project.revision, plan }); assert.equal(saved.plan.review, undefined);
});


test('partial material results persist despite a later failure, preserving confirmed story and production history', async t => {
  const production = { async catalog() { return { images: { recipes: [] }, music: { recipes: [] } }; }, async start(project, body, { onUpdate }) {
    const reference = { id: 'generated-mara', sourceId: 'image-generated', label: 'Mara', role: 'character', description: 'Generated red-coated character' };
    const nextStory = structuredClone(project.story); nextStory.characters[0].referenceIds = [reference.id];
    await onUpdate({ state: { id: 'production-test', status: 'running', phase: 'images', tasks: [{ id: 'mara', status: 'complete', promptId: 'verified-prompt', sourceId: reference.sourceId }] }, result: { references: [reference], story: nextStory } });
    throw new Error('The next material failed.');
  } };
  const f = await fixture(t, { production }); let project = await confirmed(f);
  await f.service.production(project.id, { revision: project.revision, action: 'images' }); project = await finished(f, project.id, 'production');
  assert.equal(project.production.status, 'failed'); assert.equal(project.production.tasks[0].status, 'complete'); assert.equal(project.references[0].sourceId, 'image-generated');
  assert.equal(project.story.status, 'confirmed'); assert.deepEqual(project.story.characters[0].referenceIds, ['generated-mara']); assert.deepEqual(project.referenceAnalysis, []);
  const first = structuredClone(project.production); await f.service.production(project.id, { revision: project.revision, action: 'images' }); project = await finished(f, project.id, 'production');
  assert.deepEqual(project.productionHistory, [first]); await f.restart(); assert.equal((await f.service.read(project.id)).references[0].sourceId, 'image-generated');
});


test('film library lifecycle endpoints pass current revisions and exact export identity to execution', async t => {
  const calls = [], execution = Object.fromEntries(['saveFilm', 'deleteFilm', 'restoreFilm'].map(action => [action, async (project, options) => { calls.push({ action, options }); return { ownerId: project.id, environmentId: project.environmentId }; }]));
  const f = await fixture(t, { execution }); let project = await f.service.create(input());
  for (const action of ['save', 'delete', 'restore']) {
    await assert.rejects(f.service.handle({ method: 'POST', path: `/api/director/projects/${project.id}/films/export-known/${action}`, body: {} }), { code: 'director_revision_conflict' });
    const result = await f.service.handle({ method: 'POST', path: `/api/director/projects/${project.id}/films/export-known/${action}`, body: { revision: project.revision, ...(action === 'save' ? { saveFolder: 'D:/Films' } : {}) } }); project = result.data;
  }
  assert.deepEqual(calls.map(call => call.action), ['saveFilm', 'deleteFilm', 'restoreFilm']); assert.deepEqual(calls[0].options, { exportId: 'export-known', saveFolder: 'D:/Films' });
});


test('native pixel analysis clones only the image source to the selected environment and pins its installation', async t => {
  const binding = { adapterId: 'comfy', environmentId: 'live-env', registryId: 'comfy:live-env', identity: 'native-one' }, calls = [], clones = [], validations = [];
  const native = { async generate(args) { calls.push(args); return reply(args); } };
  const f = await fixture(t, { textEncoderRuntime: native,
    modelState: async () => ({ runtime: { ...state, models: [...state.models, { id: 'native-vision', name: 'Native vision', provider: 'comfy', environmentId: 'live-env', installed: true, available: true, vision: { available: true } }] } }),
    validateExecutionBinding: async (env, provided) => { assert.equal(env, 'live-env'); if (provided) assert.deepEqual(provided, binding); validations.push(provided); return binding; },
    cloneSourceImage: async (from, id, to) => { clones.push([from, id, to]); return { id: 'target-owned-image' }; },
  });
  let project = await f.service.create({ ...input(), references: refs() });
  await f.service.story(project.id, { revision: project.revision, executionEnvironmentId: 'live-env', analysisModelId: 'native-vision', modelId: 'writer' }); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.deepEqual(clones, [['author-env', 'image-original', 'live-env']]);
  assert.equal(calls[0].sourceId, 'target-owned-image'); assert.equal(calls[0].environmentId, 'live-env'); assert.deepEqual(calls[0].executionBinding, binding); assert.equal(Object.isFrozen(calls[0].executionBinding), true);
  assert.equal(project.environmentId, 'author-env'); assert.equal(project.references[0].sourceId, 'image-original'); assert.equal(project.referenceAnalysis[0].sourceId, 'image-original');
  assert.ok(validations.filter(Boolean).length >= 3); assert.equal(f.runtime.calls.filter(call => call.schema.properties?.subjects).length, 0);
});


test('switching material type cannot hide an unacknowledged submission or permit a duplicate after restart', async t => {
  const inputs = [];
  const production = { async start(project, body, { onUpdate }) {
    inputs.push(structuredClone(project));
    const unresolved = [...(project.productionHistory || []), project.production].filter(Boolean).find(receipt => receipt.storyId === project.story.id && receipt.action === body.action && receipt.tasks?.some(task => task.status === 'unknown'));
    if (unresolved) throw Object.assign(new Error('Check the earlier unacknowledged submission.'), { code: 'director_material_submission_unknown', statusCode: 409 });
    const receipt = { id: 'receipt-' + body.action, status: body.action === 'images' ? 'failed' : 'complete', action: body.action, storyId: project.story.id,
      tasks: body.action === 'images' ? [{ id: 'mara', status: 'unknown', promptId: '' }] : [], createdAt: new Date().toISOString() };
    await onUpdate({ state: receipt }); return { production: receipt };
  } };
  const f = await fixture(t, { production }); let project = await confirmed(f);
  await f.service.production(project.id, { revision: project.revision, action: 'images' }); project = await finished(f, project.id, 'production'); const unknown = structuredClone(project.production);
  await f.service.production(project.id, { revision: project.revision, action: 'music' }); project = await finished(f, project.id, 'production'); assert.equal(project.production.action, 'music');
  await f.service.production(project.id, { revision: project.revision, action: 'images' }); project = await finished(f, project.id, 'production');
  assert.equal(project.production.id, unknown.id); assert.equal(project.production.tasks[0].status, 'unknown'); assert.equal(project.production.admissionErrorCode, 'director_material_submission_unknown');
  assert.equal(inputs[2].production.action, 'music'); assert.ok(inputs[2].productionHistory.some(receipt => receipt.id === unknown.id));
  await f.restart(); project = await f.service.read(project.id);
  await f.service.production(project.id, { revision: project.revision, action: 'images' }); project = await finished(f, project.id, 'production'); assert.equal(project.production.tasks[0].status, 'unknown');
});


test('long detailed plans retain every full prompt in bounded reviews with global causal and adjacent-state context', () => {
  const shots = Array.from({ length: 48 }, (_, index) => ({ id: 'shot-' + index, beatId: 'follow', duration: 10, characterIds: ['mara'], locationId: 'village', referenceIds: [], prompt: 'Detailed movement. '.repeat(200),
    startState: 'Mara waits at gate ' + index, action: 'Mara walks through gate ' + index, endState: 'Mara reaches gate ' + (index + 1), dialogue: [], sound: { ambience: '', effects: '', music: '' } }));
  const project = { ...input(), story: story([]), references: [], referenceAnalysis: [] }, plan = { ...project.story, shots };
  const scopes = directorReviewScopes(project, plan); assert.ok(scopes.length >= 8);
  assert.deepEqual(scopes.flatMap(scope => scope.shots.map(shot => shot.id)), shots.map(shot => shot.id));
  for (const scope of scopes) {
    const messages = directorReviewMessages(project, plan, undefined, scope), data = resolvedReviewData(JSON.parse(messages[1].content));
    assert.ok(messages.reduce((sum, message) => sum + Buffer.byteLength(message.content), 0) <= 58000);
    assert.equal(data.narrativeOverview.length, 48); assert.deepEqual(data.shots, scope.shots); assert.equal(data.finalShotId, shots.at(-1).id);
    if (scope.start) assert.equal(data.previousShot.id, shots[scope.start - 1].id);
  }
});


test('changing the selected image analyst invalidates a previous model cache without changing source ownership', async t => {
  const f = await fixture(t, { modelState: async () => ({ runtime: { ...state, models: [...state.models, { id: 'other-vision', name: 'Other analyst', installed: true, vision: { installed: true } }] } }) });
  let project = await f.service.create({ ...input(), references: refs(), analysisModelId: 'vision' });
  await f.service.story(project.id, { revision: project.revision }); project = await finished(f, project.id); assert.equal(project.referenceAnalysis[0].model.id, 'vision');
  project = await f.service.save(project.id, { revision: project.revision, analysisModelId: 'other-vision' });
  await f.service.story(project.id, { revision: project.revision }); project = await finished(f, project.id);
  assert.equal(project.referenceAnalysis[0].model.id, 'other-vision'); assert.equal(f.runtime.calls.filter(call => call.schema.properties?.subjects).length, 2); assert.equal(project.references[0].sourceId, 'image-original');
});


test('canceling after verified pixel analysis preserves the old story and plan while keeping the completed observations', { timeout: 120000 }, async t => {
  let release, waiting, enterStory;
  const storyEntered = new Promise(resolve => { enterStory = resolve; });
  t.after(() => release?.());
  const f = await fixture(t, { respond(args) { if (waiting && args.schema.properties?.characters) return new Promise(resolve => { release = () => resolve(reply(args)); enterStory(); }); return reply(args); } });
  let project = await planned(f), oldStory = structuredClone(project.story), oldPlan = structuredClone(project.plan);
  project = await f.service.save(project.id, { revision: project.revision, references: refs() }); oldStory = structuredClone(project.story);
  for (let index = 0; index < oldPlan.shots.length; index++) {
    assert.ok(oldPlan.shots[index].cameraAuthority);
    const { cameraAuthority, timelineProvenance, prompt, promptProvenance, ...prior } = oldPlan.shots[index];
    const { prompt: recompiled, promptProvenance: recompiledProvenance, ...current } = project.plan.shots[index];
    assert.ok(timelineProvenance);
    assert.equal(current.cameraAuthority, undefined); assert.equal(current.timelineProvenance, undefined);
    assert.deepEqual(current, prior, 'reference authority changes revoke automatic camera/timed freshness while preserving the entire saved timeline, source and physical directions');
    assert.equal(recompiledProvenance.rawPrompt, promptProvenance.rawPrompt);
    assert.ok(recompiled.includes(oldPlan.shots[index].action));
  }
  oldPlan = structuredClone(project.plan); waiting = true;
  await f.service.story(project.id, { revision: project.revision });
  await storyEntered; assert.equal(typeof release, 'function');
  project = f.service.cancelAi(project.id); release(); project = await finished(f, project.id);
  assert.equal(project.ai.status, 'canceled'); assert.deepEqual(project.story, oldStory); assert.deepEqual(project.plan, oldPlan);
  assert.equal(project.referenceAnalysis.length, 1); assert.equal(project.referenceAnalysis[0].description, 'A visible woman wearing a red coat.');
  await f.restart(); project = await f.service.read(project.id); assert.deepEqual(project.plan, oldPlan); assert.equal(project.referenceAnalysis.length, 1);
});

