import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { directorOpeningDetailReservation } from '../backend/director-opening-detail-images.mjs';
import { createDirectorOpeningIntentReview, directorOpeningIntentReviewCurrent, directorOpeningIntentReviewInput,
  directorOpeningIntentReviewReservation, directorOpeningIntentReviewMessages, directorOpeningIntentReviewBudget,
  directorOpeningIntentReviewSchema, normalizeDirectorOpeningIntentReviewResult, DIRECTOR_OPENING_INTENT_REVIEW_OUTPUT_TOKENS,
  buildDirectorOpeningIntentReviewReceipt } from '../backend/director-opening-intent-review.mjs';
import { directorOpeningRequirementContext } from '../backend/director-opening-requirements.mjs';
import { bindReviewedProductionFixture } from './helpers/director-reviewed-production-fixture.mjs';
import { directorContinuityStateDigest, directorTimelineProvenance, directorStructuredShotPrompt,
  directorPromptProvenance } from '../backend/director-shot-contract.mjs';
import { directorTimelineAuthorityDigest } from '../backend/director-plan.mjs';
import { normalizeDirectorShotSchedule, normalizeDirectorShotTimeline } from '../backend/director-shot-timeline.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';

const clone = value => structuredClone(value);
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const resealReceipt = receipt => { receipt.receiptDigest = createHash('sha256').update(JSON.stringify(canonical(
  Object.fromEntries(Object.entries(receipt).filter(([key]) => key !== 'receiptDigest'))))).digest('hex'); return receipt; };
const setups = () => ({ sourceSetup: { meaning: 'The literal source describes the opening subject and its arrangement in the place.' },
  observedSetup: { meaning: 'The independent image facts describe the actual subject and its arrangement in the pictured place.' } });
const positive = args => ({ ...setups(args), comparison: 'The frozen observations establish the meaningful requested first instant.', passed: true, neededChanges: [] });
const negative = args => ({ ...setups(args), comparison: 'The observed subject direction does not establish the required gaze relative to the garden.',
  passed: false, neededChanges: ['Show the subject looking toward the source-requested garden with its landmark relationship visibly established.'] });
const result = raw => ({ passed: raw.passed, reason: raw.comparison, neededChanges: clone(raw.neededChanges) });
function fixture(kind = 'human', { firstPicture, appearance = 'The complete confirmed appearance.', sceneActivity, sourceAction, framing, laterFraming } = {}) {
  const ids = kind === 'empty' ? [] : ['subject'];
  const action = sourceAction || (kind === 'animal' ? 'A small animal sits quietly on a wooden platform under soft morning light.'
    : kind === 'empty' ? 'An empty garden beneath a cloudy evening sky contains wet stone paving and flowering plants.'
      : 'A person stands beside a window at dusk, looking into the garden.');
  const state = { presence: 'in-scene', position: 'Beside the window.', facing: 'Toward the garden.', travel: 'stationary', pose: 'Standing.' };
  const placement = Object.fromEntries(ids.map(id => [id, clone(state)])), start = { actors: ids.map(id => ({ id, ...clone(state) })), props: [] };
  const project = { id: 'director-fixture', environmentId: 'environment', language: 'English', modelId: 'writer', analysisModelId: 'analyst',
    ai: { reviewModelId: 'reviewer' }, references: [], idea: 'Keep the exact first moment. 원문 Ω',
    story: { id: 'story-fixture', pipeline: 'narrative-first-v1', status: 'confirmed', script: action + '\n',
      characters: ids.map(id => ({ id, name: kind === 'animal' ? 'Animal' : 'Person', appearance, referenceIds: [] })),
      locations: [{ id: 'garden', name: 'Garden', description: 'An enclosed garden with a window and paving.', referenceIds: [] }],
      continuity: { version: 1, groups: [{ id: 'garden-world', locationId: 'garden', layout: 'A window opens onto the paved garden.',
        axis: 'Window to garden.', cameraSide: 'Near the window.', props: [] }] } },
    plan: { shots: [{ id: 'shot', beatId: 'beat', duration: 10, action, locationId: 'garden', characterIds: ids,
      startState: action, endState: action, continuity: { groupId: 'garden-world', cameraSide: 'Near the window.',
        start: clone(start), end: clone(start), transitionReason: '' } }] } };
  const shot = project.plan.shots[0];
  project.story.storyboard = { sourceRanges: [{ shotId: shot.id, eventId: shot.beatId, mode: 'temporal-source-coverage',
    startFraction: 0, endFraction: 1, startOffset: 0, endOffset: project.story.script.length, sourceText: project.story.script }] };
  const input = { duration: 10, characterIds: ids, locationId: 'garden', newSet: true, physicalSchedule: true,
    ...(framing !== undefined ? { creativeSourceTiming: true } : {}),
    startingState: clone(start), initialActorPlacements: placement, dialogue: [], sourceAction: action, sourcePassage: project.story.script,
    ...(sourceAction !== undefined ? { sourceCues: [{ index: 0, startOffset: 0, endOffset: action.length, text: action }] } : {}) };
  const schedule = normalizeDirectorShotSchedule({ connection: 'cut', dialogueWindows: {}, openingPlacements: placement,
    ...(sourceAction !== undefined ? { sourceWindows: { 0: 0 } } : {}),
    windows: [0, 1, 2, 3].map(() => ({ actors: Object.fromEntries(ids.map(id => [id, { performance: '', ...clone(placement[id]) }])), propChanges: {},
      ...(sceneActivity !== undefined ? { sceneActivity } : {}) })) }, input);
  const directed = normalizeDirectorShotTimeline({ firstPicture: firstPicture ?? action, windows: [0, 1, 2, 3].map(index => ({
    camera: { shotSize: 'wide', angle: 'eye-level', movement: 'static', focusEntityId: ids[0] || 'garden', framedActorIds: ids,
      endPicture: 'scene', ...(framing !== undefined ? { framedPropIds: [], viewInstruction: index === 0 ? framing || '' : laterFraming || '' } : {}) },
    sound: { ambience: 'wind', effects: 'none', music: 'none' } })) }, input, { schedule });
  Object.assign(shot, { connection: directed.connection, timeline: directed.timeline, camera: directed.camera, sound: directed.sound,
    continuity: { ...shot.continuity, ...directed.continuity } });
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: directorTimelineAuthorityDigest(project, shot) });
  shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(action, shot.prompt);
  const requiredOpening = directorOpeningRequirementContext(project, shot), picture = requiredOpening.currentFirstFrame;
  assert.ok(picture);
  const frame = { label: 'CANDIDATE', time: 0, subjectCount: ids.length, framing: ids.length ? 'head-and-shoulders' : 'no-subject',
    bodyRegions: Object.fromEntries(['head', 'shoulders', 'torso', 'hands', 'hips', 'legs', 'feet'].map(region => [region, ids.length ? 'occluded' : 'no-subject'])),
    facts: kind === 'animal' ? 'A small animal sits on the platform; its forepaws are occluded. Morning light covers the same garden.'
      : kind === 'empty' ? 'The empty garden has wet paving and flowering plants under a cloudy evening sky.'
        : 'The person faces the viewer by the window. The garden is visible behind the person; their hands are occluded.' };
  const inspection = { passed: null, sourceId: 'candidate-image', sourceHash: 'a'.repeat(64), description: 'The analyst describes the candidate image independently.',
    issues: [{ code: 'state', message: 'OBSOLETE REQUIRED HANDS DUTY' }], repairPrompt: 'OBSOLETE CORRECTION',
    candidateCastObservation: { visiblePeople: kind === 'human' ? 1 : 0, visibleAnimals: kind === 'animal' ? 1 : 0,
      description: 'Actual observed living figure count.', uncertainties: [] },
    openingStateGate: { sourceId: 'candidate-image', sourceHash: 'a'.repeat(64), authority: { projectId: project.id, shotId: shot.id, ...clone(requiredOpening) },
      observation: { frames: [frame], sourceHashes: [{ label: 'CANDIDATE', sha256: 'a'.repeat(64) }] },
      independentCandidateInventory: { items: [{ category: ids.length ? 'living-figure' : 'scene-setting', kind: kind,
        visibility: 'visible', region: 'center', facts: frame.facts }], limitations: 'Only the directly visible facts are established.' },
      actorStates: ids.map(id => ({ id, verdict: 'unverifiable', evidence: 'The actual subject is visible; its forelimbs are occluded.',
        reason: 'OBSOLETE REQUIRED FACET REASON', position: 'Beside the window.', facing: 'Toward the viewer.', pose: 'Still.', hands: 'Occluded.',
        aspectComparisons: { hands: { verdict: 'unverifiable', reason: 'OBSOLETE FACET VERDICT' } } })), propStates: [] } };
  return { project, task: { id: 'opening-task', shotId: shot.id, kind: 'opening', fingerprint: 'b'.repeat(64) }, picture, requiredOpening,
    inspection, candidateImage: { dataUrl: 'data:image/png;base64,QUJD', sourceId: inspection.sourceId, sourceHash: inspection.sourceHash },
    references: [{ id: 'canonical-place', kind: 'location', sourceId: 'place-source' }], environmentId: project.environmentId };
}
function port(generate, { context = 16384, mutateCatalog, models } = {}) {
  const requests = [], catalog = { ready: true, models: models || [
    { id: 'writer', installed: true, available: true, context },
    { id: 'reviewer', name: 'Exact selected screenplay reviewer', installed: true, available: true, context },
    { id: 'analyst', name: 'Exact selected image analyst', installed: true, available: true, context, canAnalyze: true, vision: { installed: true } },
  ] };
  const service = createDirectorOpeningIntentReview({ runtime: { async generate(request) {
    requests.push(clone({ ...request, signal: undefined })); const result = await generate(request, requests.length);
    mutateCatalog?.(catalog); return result;
  } }, modelState: async () => clone(catalog) });
  return { service, requests, catalog };
}
const packet = request => JSON.parse(Array.isArray(request.messages[1].content)
  ? request.messages[1].content.find(part => part.type === 'text').text : request.messages[1].content);
const language = request => ({ ...packet(request), observedEvidence: unpackDirectorNarrativePlanFacts(packet(request).observedEvidence) });
function attachClarification(args, initialReview = buildDirectorOpeningIntentReviewReceipt(args,
  { id: 'analyst', name: 'Selected image analyst', context: 8192, vision: { installed: true } }, negative(args))) {
  const observations = [{ changeIndex: 0, facts: 'The subject is visibly directed toward the garden; the window and garden are adjacent in this same pictured setup.' }];
  const visualProof = directorOpeningDetailReservation().proof;
  Object.assign(visualProof, { sourceId: args.inspection.sourceId, sourceHash: args.inspection.sourceHash });
  visualProof.images.forEach(view => view.sha256 = createHash('sha256').update(Buffer.from('ABC')).digest('hex'));
  args.candidateImage.detailImages = { proof: visualProof, dataUrls: Array(5).fill(args.candidateImage.dataUrl) };
  const gate = args.inspection.openingStateGate, frame = gate.observation.frames[0];
  const independentObservations = { frame: Object.fromEntries(['label', 'time', 'subjectCount', 'framing', 'facts'].map(key => [key, clone(frame[key])])), inventory: clone(gate.independentCandidateInventory) };
  args.inspection.openingStateGate.intentClarification = { version: 2, status: 'complete', visualProof, independentObservations,
    sourceId: args.inspection.sourceId, sourceHash: args.inspection.sourceHash,
    model: { id: args.project.analysisModelId, name: 'Selected image analyst', provider: 'managed' }, samplingProfile: 'grounded',
    initialReview: clone(initialReview), questions: [{ changeIndex: 0, requestedChange: 'DESIRED STATE QUERY, NOT AN OBSERVATION.' }],
    observations, limitations: 'The targeted visible relationship is limited to this exact still frame.',
    rawOutput: { observations: clone(observations), limitations: 'Raw visual limitations.' },
    attempts: [{ rawDiagnostic: 'ARCHIVED TARGETED QUERY HISTORY, NOT A PIXEL FACT.' }] };
  return args;
}

function reviewedOpeningFixture(kind = 'human') {
  const args = fixture(kind, { firstPicture: 'The reviewed first instant places the subject beside the window, with an empty hand ready to reach the latch.' });
  bindReviewedProductionFixture(args.project);
  const shot = args.project.plan.shots[0];
  args.requiredOpening = directorOpeningRequirementContext(args.project, shot);
  args.picture = args.requiredOpening.currentFirstFrame;
  args.inspection.openingStateGate.authority = { projectId: args.project.id, shotId: shot.id, ...clone(args.requiredOpening) };
  return args;
}

test('whole-plan-approved first-instant meaning is active pixel authority with source and human records unchanged', async () => {
  const args = reviewedOpeningFixture(), before = clone(args), f = port(() => negative(args));
  const receipt = await f.service.review(args), data = language(f.requests[0]);
  assert.equal(args.requiredOpening.requirementPolicy.mode, 'reviewed-production-plan');
  assert.deepEqual(data.reviewedPlanOpening.firstPicture, args.picture.firstPicture);
  assert.deepEqual(data.reviewedPlanOpening.actors, args.picture.actors);
  assert.deepEqual(data.reviewedPlanOpening.props, args.picture.props);
  assert.deepEqual(data.reviewedPlanOpening.camera, args.picture.camera);
  assert.deepEqual(data.reviewedFirstWindow.sourceCues, before.project.plan.shots[0].timeline.segments[0].sourceCues);
  assert.equal(Object.hasOwn(data.reviewedFirstWindow, 'sceneActivity'), false);
  assert.equal(data.reviewedPlanOpening.reviewFingerprint, args.project.planSemanticReview.inputFingerprint);
  assert.equal(receipt.input.target.sourcePassage.sourceText, args.project.story.productionScript);
  assert.deepEqual(data.sourceAuthority, { humanDirections: before.requiredOpening.humanDirections });
  assert.deepEqual(data.shotContextArchive, { scope: 'complete-shot-context', inputPath: 'target',
    fields: ['sourcePassage', 'currentAction'], sha256: digest({ sourcePassage: receipt.input.target.sourcePassage,
      currentAction: receipt.input.target.currentAction }) });
  assert.equal(receipt.input.originalInspection.openingStateGate.authority.reviewedPlan.originalStory, args.project.story.script);
  assert.deepEqual(data.sourceAuthority.humanDirections, before.requiredOpening.humanDirections);
  assert.ok(f.requests[0].messages[0].content.includes('Do not ignore a reviewed starting relationship'));
  assert.ok(f.requests[0].messages[0].content.includes('Later motion, entrances, speech and outcomes remain later'));
  assert.equal(receipt.passed, false, 'A current Plan target never substitutes for actual matching pixels.');
  assert.equal(directorOpeningIntentReviewCurrent(args, receipt), true);
  const changed = clone(args); changed.project.planSemanticReview.checkpoints[0].passed = false;
  assert.equal(directorOpeningIntentReviewCurrent(changed, receipt), false);
  const changedFirstPicture = clone(args); changedFirstPicture.project.plan.shots[0].timeline.firstPicture.text += ' Changed first instant.';
  assert.equal(directorOpeningIntentReviewCurrent(changedFirstPicture, receipt), false);
  assert.deepEqual(args, before);
});

test('reviewed first-window intent compares exact current spatial narrative under unrelated inspiration without future duties or changed pixel evidence', async () => {
  for (const kind of ['human', 'animal', 'empty']) {
    const sourceAction = kind === 'human' ? 'A person waits inside the shelter beside the window, ready to look at the garden.'
      : kind === 'animal' ? 'A striped animal sits within the wooden shelter, resting quietly on the platform.'
        : 'Within an empty enclosed garden, wet paving and flowering plants glisten beneath a cloudy sky.';
    const sceneActivity = kind === 'empty' ? 'Rain rests on the garden paving under soft light. Ω' : 'The subject waits in the current sheltered setting. Ω';
    const args = fixture(kind, { sourceAction, sceneActivity }), shot = args.project.plan.shots[0];
    shot.action += ' LATER_WINDOW_ONLY: another action occurs and reaches a different final state.';
    shot.timeline.segments[1].sceneActivity = 'LATER_WINDOW_ONLY: a subsequent event changes the scene.';
    args.project.references = [{ id: 'unrelated-' + kind, sourceId: 'inspiration-' + kind,
      label: 'Different reference', description: kind === 'empty' ? 'An open sea.' : 'A different subject outside a forest.' }];
    bindReviewedProductionFixture(args.project);
    args.requiredOpening = directorOpeningRequirementContext(args.project, shot); args.picture = args.requiredOpening.currentFirstFrame;
    args.inspection.openingStateGate.authority = { projectId: args.project.id, shotId: shot.id, ...clone(args.requiredOpening) };
    const before = clone(args), f = port(() => negative(args));
    const receipt = await f.service.review(args), request = f.requests[0], data = language(request), first = before.project.plan.shots[0].timeline.segments[0];
    assert.deepEqual(data.reviewedFirstWindow, { scope: 'ready-to-perform-first-window', index: first.index,
      startSeconds: first.startSeconds, endSeconds: first.endSeconds, sourceCues: first.sourceCues, sceneActivity });
    assert.ok(data.reviewedFirstWindow.sourceCues.some(cue => sourceAction.includes(cue.text.trim())));
    assert.match(request.messages[0].content, /initial setting and already ongoing states or activity exist at START and must be meaningfully depicted/);
    assert.match(request.messages[0].content, /subsequent actions or results within the window, which remain later/);
    assert.equal(request.messages[1].content[0].text.includes('LATER_WINDOW_ONLY'), false);
    assert.ok(receipt.input.target.currentAction.includes('LATER_WINDOW_ONLY'));
    assert.deepEqual(data.sourceAuthority.humanDirections, before.requiredOpening.humanDirections);
    assert.deepEqual(data.observedEvidence.frame.facts, before.inspection.openingStateGate.observation.frames[0].facts);
    assert.deepEqual(data.observedEvidence.inventory, before.inspection.openingStateGate.independentCandidateInventory);
    assert.deepEqual(request.messages[1].content.filter(part => part.type === 'image_url'),
      [{ type: 'image_url', image_url: { url: before.candidateImage.dataUrl } }]);
    assert.deepEqual(receipt.input.originalInspection, before.inspection);
    assert.deepEqual(receipt.rawOutput, negative(args)); assert.equal(receipt.passed, false);
    assert.equal(directorOpeningIntentReviewCurrent(args, receipt), true);
    const tampered = clone(receipt); tampered.input.target.reviewedFirstWindow.sceneActivity += ' Altered instant.';
    resealReceipt(tampered);
    assert.equal(directorOpeningIntentReviewCurrent(args, tampered), false);
    assert.deepEqual(directorOpeningIntentReviewReservation(args).target.reviewedFirstWindow, data.reviewedFirstWindow);
    assert.deepEqual(args, before);
  }
});

test('reviewed open-air first-window initial conditions remain current pixel duties while later results and genuine negatives stay distinct', async () => {
  const oldWindowRole = "reviewedFirstWindow preserves the exact first timed window source narrative and optional sceneActivity, including its scene meaning. It is ready-to-perform context for this current START, not a request to picture the window's later actions or results.";
  const currentWindowRole = 'reviewedFirstWindow preserves the exact first timed window narrative and optional sceneActivity and framing. Its initial setting and already ongoing states or activity exist at START and must be meaningfully depicted. Distinguish these current scene conditions from subsequent actions or results within the window, which remain later. Preserve this distinction when revising from observed evidence.';
  for (const [kind, currentScene, laterResult] of [
    ['human', 'A person waits on an open shoreline as waves roll beside the wet sand.', 'Then the person begins walking toward the distant headland.'],
    ['animal', 'A striped animal rests on an exposed riverbank while water flows past.', 'Then the animal rises and enters the reeds.'],
    ['empty', 'An empty open sea rolls beneath drifting clouds and pale daylight.', 'Then the clouds part and the distant horizon brightens.'],
  ]) {
    const sourceAction = currentScene + ' ' + laterResult, args = fixture(kind, { firstPicture: currentScene, sourceAction, sceneActivity: currentScene }), shot = args.project.plan.shots[0];
    args.project.comments = [{ shotId: shot.id, text: 'Human timing and style remain literal. Ω', unknown: { keep: ['全', 3] } }];
    args.project.references = [{ id: 'unrelated-reference', description: 'A different enclosure and a different point in time.' }];
    bindReviewedProductionFixture(args.project);
    args.requiredOpening = directorOpeningRequirementContext(args.project, shot); args.picture = args.requiredOpening.currentFirstFrame;
    args.inspection.openingStateGate.authority = { projectId: args.project.id, shotId: shot.id, ...clone(args.requiredOpening) };
    const before = clone(args), raw = negative(args), f = port(() => clone(raw)), receipt = await f.service.review(args), request = f.requests[0], data = language(request);
    assert.ok(request.messages[0].content.includes(currentWindowRole));
    assert.deepEqual(data.reviewedFirstWindow.sourceCues, before.project.plan.shots[0].timeline.segments[0].sourceCues);
    assert.equal(data.reviewedFirstWindow.sceneActivity, currentScene);
    assert.ok(data.reviewedFirstWindow.sourceCues.some(cue => cue.text.includes(laterResult)), 'The complete first-window narrative remains exact, including subsequent developments.');
    assert.deepEqual(data.sourceAuthority.humanDirections, before.requiredOpening.humanDirections);
    assert.deepEqual(data.sourceAuthority.humanDirections.comments[0].unknown, { keep: ['全', 3] });
    assert.deepEqual(receipt.input.originalInspection, before.inspection);
    assert.deepEqual(data.observedEvidence.frame.facts, before.inspection.openingStateGate.observation.frames[0].facts);
    assert.deepEqual(request.messages[1].content.filter(row => row.type === 'image_url'), [{ type: 'image_url', image_url: { url: before.candidateImage.dataUrl } }]);
    assert.deepEqual(receipt.rawOutput, raw); assert.equal(receipt.passed, false);
    assert.equal(directorOpeningIntentReviewCurrent(args, receipt), true);
    const prior = clone(receipt); prior.attempts.at(-1).request.messages[0].content = prior.attempts.at(-1).request.messages[0].content.replace(currentWindowRole, oldWindowRole);
    resealReceipt(prior);
    assert.deepEqual(prior.input, receipt.input); assert.deepEqual(prior.rawOutput, receipt.rawOutput); assert.equal(prior.passed, false);
    assert.equal(directorOpeningIntentReviewCurrent(args, prior), false, 'Old ambiguous temporal interpretation is stale without changing its native negative.');
    assert.deepEqual(args, before);
  }
});

test('reviewed first-instant comparison archives complete later source and compares full current START, human authority and unchanged actual evidence', async () => {
  for (const kind of ['human', 'animal', 'empty']) {
    const args = reviewedOpeningFixture(kind), shot = args.project.plan.shots[0];
    shot.action += ' Later, a previously absent object is revealed and the scene reaches its final result. Ω';
    args.project.comments = [{ shotId: shot.id, text: 'Human current direction Ω', unknown: { preserve: ['全', 2] } }];
    bindReviewedProductionFixture(args.project);
    args.requiredOpening = directorOpeningRequirementContext(args.project, shot); args.picture = args.requiredOpening.currentFirstFrame;
    args.inspection.openingStateGate.authority = { projectId: args.project.id, shotId: shot.id, ...clone(args.requiredOpening) };
    const before = clone(args), f = port(() => negative(args));
    const receipt = await f.service.review(args), request = f.requests[0], data = language(request);
    assert.match(request.messages[0].content, /Read complete sourceAuthority\.humanDirections and reviewedFirstWindow first/);
    assert.doesNotMatch(request.messages[0].content, /Read the complete sourceAuthority\.sourcePassage, currentAction and humanDirections\. sourceSetup\.meaning describes their positive first-instant/);
    assert.equal(receipt.input.target.sourcePassage.sourceText, args.project.story.productionScript);
    assert.ok(receipt.input.target.sourcePassage.sourceText.includes('previously absent object is revealed'));
    assert.deepEqual(Object.keys(data.sourceAuthority), ['humanDirections']);
    assert.equal(request.messages[1].content[0].text.includes('previously absent object is revealed'), false);
    assert.equal(data.shotContextArchive.sha256, digest({ sourcePassage: receipt.input.target.sourcePassage,
      currentAction: receipt.input.target.currentAction }));
    assert.deepEqual(data.sourceAuthority.humanDirections, before.requiredOpening.humanDirections);
    assert.deepEqual(data.sourceAuthority.humanDirections.comments[0].unknown, { preserve: ['全', 2] });
    assert.deepEqual(data.reviewedPlanOpening.actors, before.picture.actors);
    assert.deepEqual(data.reviewedPlanOpening.props, before.picture.props);
    assert.deepEqual(data.reviewedPlanOpening.camera, before.picture.camera);
    assert.deepEqual(request.messages[1].content.filter(part => part.type === 'image_url'),
      [{ type: 'image_url', image_url: { url: args.candidateImage.dataUrl } }]);
    assert.deepEqual(data.observedEvidence.frame.facts, before.inspection.openingStateGate.observation.frames[0].facts);
    assert.deepEqual(data.observedEvidence.inventory, before.inspection.openingStateGate.independentCandidateInventory);
    assert.deepEqual(receipt.input.originalInspection, before.inspection);
    assert.deepEqual(request.schema, directorOpeningIntentReviewSchema);
    assert.equal(receipt.passed, false); assert.deepEqual(receipt.rawOutput, negative(args));
    assert.equal(directorOpeningIntentReviewCurrent(args, receipt), true, 'Freshness preserves a real negative result.');
    const legacy = clone(receipt);
    legacy.attempts.at(-1).request.messages[0].content = legacy.attempts.at(-1).request.messages[0].content.replace(
      "Read complete sourceAuthority.humanDirections and reviewedFirstWindow first: its opening scene narrative and framing define this START's scene meaning. reviewedPlanOpening completes that meaning with physical starting relationships and camera metadata. shotContextArchive binds unchanged full-shot context and later action, not another pictured instant. sourceSetup.meaning describes this current scene in English <=300 characters.",
      'Read reviewedPlanOpening first: its firstPicture, current actors/props physicalStart and camera define this one starting instant. Complete sourceAuthority retains unchanged shot context, later progression and human direction. sourceSetup.meaning describes this current START and its pictured relationships in English <=300 characters.');
    resealReceipt(legacy);
    assert.deepEqual(legacy.input, receipt.input); assert.deepEqual(legacy.rawOutput, receipt.rawOutput);
    assert.equal(directorOpeningIntentReviewCurrent(args, legacy), false,
      'Old full-shot-as-start judgment recipes must become stale without changing their original native verdict.');
    assert.equal(legacy.passed, false); assert.deepEqual(args, before);
  }
});

test('reviewed intent and reservation carry exact primary first-window framing while real pixels, negatives and missing-framing compatibility remain intact', async () => {
  for (const [kind, framing] of [
    ['human', 'Wide view of the waiting person on the open shore as waves roll.'],
    ['animal', 'Close view of the resting animal under branches beside flowing water.'],
    ['empty', 'Wide view of moving clouds above the empty open sea.'],
  ]) {
    const args = fixture(kind, { framing, laterFraming: 'FUTURE_CAMERA_ONLY: reveal a different scene.' }), shot = args.project.plan.shots[0];
    args.project.comments = [{ shotId: shot.id, text: 'Preserve original human direction Ω', unknown: { keep: ['全', 7] } }];
    bindReviewedProductionFixture(args.project); args.requiredOpening = directorOpeningRequirementContext(args.project, shot); args.picture = args.requiredOpening.currentFirstFrame;
    args.inspection.openingStateGate.authority = { projectId: args.project.id, shotId: shot.id, ...clone(args.requiredOpening) };
    const before = clone(args), raw = negative(args), f = port(() => clone(raw)), receipt = await f.service.review(args), request = f.requests[0], data = language(request);
    assert.equal(data.reviewedFirstWindow.framing, before.project.plan.shots[0].timeline.segments[0].camera.direction);
    assert.equal(data.reviewedFirstWindow.framing, framing);
    assert.ok(Object.keys(data).indexOf('reviewedFirstWindow') < Object.keys(data).indexOf('reviewedPlanOpening'), 'Active JSON reads the scene meaning before the physical/camera metadata.');
    assert.deepEqual(directorOpeningIntentReviewReservation(args).target.reviewedFirstWindow, data.reviewedFirstWindow);
    assert.deepEqual(Object.keys(data.reviewedFirstWindow).sort(), ['scope','index','startSeconds','endSeconds','framing'].sort());
    assert.match(request.messages[0].content, /humanDirections and reviewedFirstWindow first/);
    assert.match(request.messages[0].content, /reviewedPlanOpening completes that meaning with physical starting relationships and camera metadata/);
    assert.match(request.messages[0].content, /Canonical appearance references implement this scene, not a replacement setting or scenario/);
    assert.equal(request.messages[1].content[0].text.includes('FUTURE_CAMERA_ONLY'), false);
    assert.deepEqual(data.sourceAuthority.humanDirections.comments[0].unknown, { keep: ['全', 7] });
    assert.deepEqual(receipt.input.originalInspection, before.inspection);
    assert.deepEqual(data.observedEvidence.frame.facts, before.inspection.openingStateGate.observation.frames[0].facts);
    assert.deepEqual(request.messages[1].content.filter(row => row.type === 'image_url'), [{ type: 'image_url', image_url: { url: before.candidateImage.dataUrl } }]);
    assert.deepEqual(receipt.rawOutput, raw); assert.equal(receipt.passed, false); assert.equal(directorOpeningIntentReviewCurrent(args, receipt), true);
    const tampered = clone(receipt); tampered.input.target.reviewedFirstWindow.framing += ' Changed meaning.'; resealReceipt(tampered);
    assert.equal(directorOpeningIntentReviewCurrent(args, tampered), false);
    assert.deepEqual(args, before);
  }
  for (const framing of [null, '']) {
    const args = fixture('empty', { framing }); bindReviewedProductionFixture(args.project);
    args.requiredOpening = directorOpeningRequirementContext(args.project, args.project.plan.shots[0]); args.picture = args.requiredOpening.currentFirstFrame;
    args.inspection.openingStateGate.authority = { projectId: args.project.id, shotId: args.task.shotId, ...clone(args.requiredOpening) };
    assert.equal(Object.hasOwn(directorOpeningIntentReviewInput(args).target.reviewedFirstWindow, 'framing'), false);
    assert.equal(Object.hasOwn(directorOpeningIntentReviewReservation(args).target.reviewedFirstWindow, 'framing'), false);
  }
});

test('literal source and human directions own active comparison while complete automatic staging stays archival', async () => {
  const args = fixture('animal'), before = clone(args), f = port(async () => positive(args));
  const receipt = await f.service.review(args), data = language(f.requests[0]);
  assert.deepEqual(data.sourceAuthority.sourcePassage, args.requiredOpening.sourcePassage);
  assert.equal(data.sourceAuthority.currentAction, args.requiredOpening.currentAction);
  assert.deepEqual(data.sourceAuthority.humanDirections, args.requiredOpening.humanDirections);
  assert.deepEqual(Object.keys(data.sourceAuthority), ['sourcePassage', 'currentAction', 'humanDirections']);
  assert.equal(Object.hasOwn(data, 'target'), false);
  assert.deepEqual(receipt.input.target.firstPicture, args.picture.firstPicture);
  assert.deepEqual(receipt.input.target.camera, args.picture.camera);
  assert.deepEqual(receipt.input.target.actors.map(actor => actor.appearance), args.picture.actors.map(actor => actor.appearance));
  const { bodyRegions, ...frameFacts } = args.inspection.openingStateGate.observation.frames[0];
  assert.deepEqual(data.observedEvidence.frame, frameFacts);
  assert.deepEqual(data.observedEvidence.inventory, args.inspection.openingStateGate.independentCandidateInventory);
  assert.equal(Object.hasOwn(data.observedEvidence, 'analystFindings'), false);
  assert.equal(receipt.input.observedEvidence.analystFindings.observedActors[0].evidence, args.inspection.openingStateGate.actorStates[0].evidence);
  assert.equal(f.requests[0].messages[1].content.includes('OBSOLETE'), false);
  assert.deepEqual(receipt.input.originalInspection, before.inspection);
  assert.equal(Object.hasOwn(data.observedEvidence.frame, 'bodyRegions'), false);
  assert.equal(receipt.passed, true); assert.equal(receipt.pixelApproval, false);
  assert.equal(f.requests.length, 1); assert.equal(directorOpeningIntentReviewCurrent(args, receipt), true);
  assert.deepEqual(args, before);
});

test('meaningful source gaze and unresolved referent evidence retain a complete independent negative decision', async () => {
  const args = fixture(), before = clone(args), raw = negative(args), f = port(async () => raw);
  const receipt = await f.service.review(args), data = language(f.requests[0]);
  assert.ok(data.sourceAuthority.sourcePassage.sourceText.includes('looking into the garden'));
  assert.ok(data.observedEvidence.frame.facts.includes('garden is visible behind'));
  assert.equal(receipt.passed, false); assert.deepEqual(receipt.rawOutput, raw);
  assert.deepEqual(receipt.attempts[0].rawOutput, raw); assert.equal(f.requests.length, 1);
  assert.equal(directorOpeningIntentReviewCurrent(args, receipt), true, 'Freshness never promotes a negative semantic decision.');
  assert.deepEqual(args, before);
});

test('automatic appearance and first-picture requirements cannot overshadow conflicting actual observations', async () => {
  const proposal = 'Proposed portrait: the person wears velvet shoes and has a triangular cheek mark while looking toward the garden.';
  const appearance = 'Automatic appearance: velvet shoes and a triangular cheek mark.';
  const args = fixture('human', { firstPicture: proposal, appearance }), before = clone(args), f = port(() => negative(args));
  const receipt = await f.service.review(args), data = language(f.requests[0]);
  assert.deepEqual(Object.keys(packet(f.requests[0])), ['observedEvidence', 'sourceAuthority']);
  assert.deepEqual(data.sourceAuthority, { sourcePassage: args.requiredOpening.sourcePassage,
    currentAction: args.requiredOpening.currentAction, humanDirections: args.requiredOpening.humanDirections });
  assert.equal(JSON.stringify(f.requests[0].messages).includes('velvet shoes'), false);
  assert.equal(JSON.stringify(f.requests[0].messages).includes('triangular cheek mark'), false);
  assert.ok(data.observedEvidence.frame.facts.includes('faces the viewer'));
  assert.ok(data.sourceAuthority.sourcePassage.sourceText.includes('looking into the garden'));
  assert.equal(receipt.input.target.firstPicture.text, proposal);
  assert.equal(receipt.input.target.actors[0].appearance, appearance);
  assert.deepEqual(receipt.input.originalInspection, before.inspection);
  assert.equal(receipt.input.version, 10);
  assert.equal(receipt.version, 10);
  assert.equal(receipt.passed, false); assert.equal(directorOpeningIntentReviewCurrent(args, receipt), true);
  const archivedMutation = clone(receipt); archivedMutation.input.target.firstPicture.text += ' Changed automatic proposal.';
  assert.equal(directorOpeningIntentReviewCurrent(args, archivedMutation), false);
  const legacyInput = clone(receipt); legacyInput.input.version = 1;
  assert.equal(directorOpeningIntentReviewCurrent(args, legacyInput), false);
  const legacyReceipt = clone(receipt); legacyReceipt.version = 1;
  assert.equal(directorOpeningIntentReviewCurrent(args, legacyReceipt), false);
  const earlierClarificationContract = clone(receipt); earlierClarificationContract.version = 7;
  assert.equal(directorOpeningIntentReviewCurrent(args, earlierClarificationContract), false);
  assert.deepEqual(args, before);
});

test('a source-informed comparison summary cannot become independent observed evidence or conceal conflicting pixel facts', async () => {
  const args = fixture(), gate = args.inspection.openingStateGate;
  const comparisonSummary = 'The candidate successfully depicts the requested person looking into the garden at dusk, exactly as the requested first picture describes.';
  args.inspection.description = comparisonSummary;
  args.inspection.candidateCastObservation = { visiblePeople: 1, visibleAnimals: 0,
    description: 'One person faces the viewer by the window, with the garden behind them.', uncertainties: [], framing: 'full-body' };
  args.inspection.openingFramingObservation = { framing: 'full-body', description: args.inspection.candidateCastObservation.description,
    sourceId: args.inspection.sourceId, sourceHash: args.inspection.sourceHash };
  gate.actorStates = [{ id: 'subject', verdict: 'observed', evidence: 'The person faces the viewer, with the garden behind their back.' }];
  const before = clone(args), f = port(() => negative(args));
  const receipt = await f.service.review(args), data = language(f.requests[0]);
  assert.equal(Object.hasOwn(data.observedEvidence, 'analystFindings'), false);
  assert.equal(JSON.stringify(f.requests[0].messages).includes(comparisonSummary), false);
  assert.deepEqual(data.observedEvidence.frame.facts, gate.observation.frames[0].facts);
  assert.deepEqual(data.observedEvidence.inventory, gate.independentCandidateInventory);
  assert.deepEqual(receipt.input.observedEvidence.analystFindings.candidateCastObservation, args.inspection.candidateCastObservation);
  assert.deepEqual(receipt.input.observedEvidence.analystFindings.openingFramingObservation, args.inspection.openingFramingObservation);
  assert.deepEqual(receipt.input.observedEvidence.analystFindings.observedActors, [{ id: 'subject', evidence: gate.actorStates[0].evidence }]);
  assert.deepEqual(data.sourceAuthority.sourcePassage, args.requiredOpening.sourcePassage);
  assert.deepEqual(receipt.input.target.firstPicture, args.picture.firstPicture);
  assert.deepEqual(data.sourceAuthority.humanDirections, args.requiredOpening.humanDirections);
  assert.equal(receipt.input.originalInspection.description, comparisonSummary);
  assert.deepEqual(receipt.input.originalInspection, before.inspection);
  assert.equal(receipt.passed, false); assert.equal(directorOpeningIntentReviewCurrent(args, receipt), true);
  const changed = clone(args); changed.inspection.description += ' Changed archived judgment.';
  assert.equal(directorOpeningIntentReviewCurrent(changed, receipt), false);
  assert.deepEqual(args, before);
});

test('source scenes with no actors remain meaningful reviews and do not introduce an anatomical schema', async () => {
  const args = fixture('empty'), f = port(async () => ({ ...negative(args),
    comparison: 'The source requests wet paving but the frozen scene facts cannot establish it.', neededChanges: ['Depict the source-required wet paving in the evening garden.'] }));
  const receipt = await f.service.review(args), data = language(f.requests[0]);
  assert.deepEqual(receipt.input.target.visibleActorIds, []); assert.deepEqual(receipt.input.observedEvidence.analystFindings.observedActors, []);
  const orderedKeys = ['sourceSetup', 'observedSetup', 'comparison', 'passed', 'neededChanges'];
  assert.deepEqual(Object.keys(f.requests[0].schema.properties), orderedKeys);
  assert.deepEqual(f.requests[0].schema.required, orderedKeys);
  assert.equal(receipt.passed, false); assert.equal(f.requests.length, 1);
});

test('structured meanings preserve independent semantic decisions without an exact-copy response gate', async () => {
  const args = fixture(), input = directorOpeningIntentReviewInput(args), raw = negative(args);
  assert.deepEqual(normalizeDirectorOpeningIntentReviewResult(raw, input), result(raw));
  const f = port(() => raw), receipt = await f.service.review(args);
  assert.deepEqual(receipt.rawOutput, raw); assert.deepEqual(receipt.attempts[0].rawOutput, raw);
  assert.equal(receipt.reason, raw.comparison);
  assert.equal(Object.hasOwn(receipt, 'sourceSetup'), false, 'The public result remains reason/neededChanges/passed.');
  assert.deepEqual(Object.keys(language(f.requests[0]).observedEvidence), ['frame', 'inventory']);
  assert.equal(Object.hasOwn(packet(f.requests[0]).observedEvidence, 'packing'), false);
  assert.deepEqual(Object.keys(f.requests[0].schema.properties.sourceSetup.properties), ['meaning']);
  assert.deepEqual(Object.keys(f.requests[0].schema.properties.observedSetup.properties), ['meaning']);
  assert.deepEqual(language(f.requests[0]).sourceAuthority.sourcePassage, args.requiredOpening.sourcePassage);
  assert.deepEqual(language(f.requests[0]).sourceAuthority.humanDirections, args.requiredOpening.humanDirections);
  assert.deepEqual(language(f.requests[0]).observedEvidence.inventory, args.inspection.openingStateGate.independentCandidateInventory);
  assert.deepEqual(receipt.input.originalInspection, args.inspection);
  assert.equal(f.requests[0].messages[0].content.includes('quotes'), false);
  assert.equal(receipt.passed, false, 'A meaningful negative remains negative after removing exact-copy fields.');
  for (const invalid of [
    { ...clone(raw), sourceSetup: { ...raw.sourceSetup, quotes: ['Old exact-copy field.'] } },
    { ...clone(raw), observedSetup: { ...raw.observedSetup, quotes: ['Old exact-copy field.'] } },
  ]) {
    const before = clone(invalid);
    assert.throws(() => normalizeDirectorOpeningIntentReviewResult(invalid, input), { code: 'director_opening_intent_output_invalid' });
    assert.deepEqual(invalid, before, 'An obsolete or malformed raw field is never rewritten.');
  }
  assert.throws(() => normalizeDirectorOpeningIntentReviewResult(raw, {}), { code: 'director_opening_intent_input_invalid' });
  assert.equal(directorOpeningIntentReviewCurrent(args, receipt), true);
});

test('literal source and independent observations can use different vocabulary without a string-equality quality gate', () => {
  const args = fixture('empty'), input = directorOpeningIntentReviewInput(args);
  input.target.sourcePassage.sourceText = 'The courtyard has wet stone paving under an overcast evening sky.';
  input.observedEvidence.frame.facts = 'Damp cobblestones cover the enclosed outdoor space below cloudy late-day light.';
  const raw = { sourceSetup: { meaning: 'Wet stone paving in a courtyard beneath cloudy evening light.' },
    observedSetup: { meaning: 'Damp stone ground in the enclosed place beneath cloudy late-day light.' },
    comparison: 'The differently worded facts describe the same damp ground and cloudy evening setup.', neededChanges: [], passed: true };
  assert.deepEqual(normalizeDirectorOpeningIntentReviewResult(raw, input), result(raw));
  const instruction = directorOpeningIntentReviewMessages(input)[0].content;
  assert.match(instruction, /only necessary visual corrections to implement source-required relationships in this image/);
  assert.match(instruction, /never edits to captions or observations or additions to the source/);
  assert.match(instruction, /compatible depicted meaning is a ready opening with no changes/);
  assert.match(instruction, /actual incompatibility or unresolved evidence remains negative/);
  assert.match(instruction, /Source-unspecified attributes may vary without becoming new duties/);
  assert.match(instruction, /Decide passed from the comparison before proposing neededChanges/);
  assert.match(instruction, /sourceSetup,observedSetup,comparison,passed,neededChanges/);
});

test('source interpretation distinguishes an action-ready opening from later motion without new fixed bodily duties', () => {
  for (const [source, observed, meaning] of [
    ['A person waits at a doorway before walking outside.', 'A person stands by the doorway.', 'The doorway setup prepares the later walk.'],
    ['An animal rests on a platform before moving along it.', 'An animal sits still on the platform.', 'The platform setup prepares the later movement.'],
    ['An empty room is quiet before a sound begins.', 'An empty room is visible.', 'The empty room prepares the later sound.'],
  ]) {
    const args = fixture('empty'), input = directorOpeningIntentReviewInput(args);
    input.target.sourcePassage.sourceText = source; input.observedEvidence.frame.facts = observed;
    const raw = { sourceSetup: { meaning }, observedSetup: { meaning: observed },
      comparison: meaning, neededChanges: [], passed: true };
    assert.deepEqual(normalizeDirectorOpeningIntentReviewResult(raw, input), result(raw));
  }
});

test('complete structured meanings fit the unchanged output reserve and preserve full Unicode source and observed facts', () => {
  const args = fixture(), input = directorOpeningIntentReviewInput(args);
  input.target.humanDirections.script = 'Exact human text: ' + 'Π'.repeat(128) + '\nWhole human suffix 🌌';
  input.observedEvidence.inventory.items[0].facts += '\nActual visible annotation: ' + '漢'.repeat(128);
  const raw = { sourceSetup: { meaning: 'The source relationship. ' + 'Π'.repeat(275) },
    observedSetup: { meaning: 'The observed arrangement. ' + '漢'.repeat(274) }, comparison: 'R'.repeat(600),
    neededChanges: Array.from({ length: 4 }, () => 'C'.repeat(220)), passed: false }, before = clone(input);
  assert.deepEqual(normalizeDirectorOpeningIntentReviewResult(raw, input), result(raw));
  let ascii = 0, unicode = 0;
  for (const character of JSON.stringify(raw)) character.codePointAt(0) < 128 ? ascii++
    : unicode += Math.max(2, Math.ceil(Buffer.byteLength(character) / 2));
  const tokens = Math.ceil(ascii / 3 + unicode);
  assert.equal(DIRECTOR_OPENING_INTENT_REVIEW_OUTPUT_TOKENS, 2048);
  assert.ok(tokens <= DIRECTOR_OPENING_INTENT_REVIEW_OUTPUT_TOKENS);
  assert.deepEqual(input, before);
  for (const mutate of [value => value.sourceSetup.meaning += 'Ω', value => value.observedSetup.meaning += '漢',
    value => value.comparison += 'R', value => value.neededChanges[0] += 'C']) {
    const invalid = clone(raw); mutate(invalid);
    assert.throws(() => normalizeDirectorOpeningIntentReviewResult(invalid, input), { code: 'director_opening_intent_output_invalid' });
  }
});

test('a malformed semantic setup retains the raw negative and cannot become approval on its bounded retry', async () => {
  const args = fixture(), invalid = negative(args); invalid.sourceSetup.meaning = 'Incomplete output. '.repeat(25);
  const before = clone(invalid), f = port((request, attempt) => attempt === 1 ? invalid : negative(args));
  const receipt = await f.service.review(args);
  assert.equal(receipt.passed, false); assert.equal(f.requests.length, 2);
  assert.deepEqual(receipt.attempts[0].rawOutput, before); assert.deepEqual(invalid, before);
  assert.match(packet(f.requests[1]).correction, /Preserve passed=false/);
  assert.equal(packet(f.requests[1]).correction.includes('quotes'), false);
  const g = port((request, attempt) => attempt === 1 ? invalid : positive(args));
  await assert.rejects(g.service.review(args), error => error.code === 'director_opening_intent_output_invalid'
    && error.openingIntentReview.attempts.length === 2 && error.openingIntentReview.attempts[0].rawOutput.passed === false);
  assert.equal(g.requests.length, 2);
});

test('new same-image facts permit a separate fresh semantic review while its prior negative and desired query remain archival', async () => {
  const args = fixture();
  const ambiguous = 'One person stands by a window with the garden visible nearby; their gaze cannot be determined from this frame description.';
  args.inspection.openingStateGate.observation.frames[0].facts = ambiguous;
  args.inspection.openingStateGate.independentCandidateInventory.items[0].facts = ambiguous;
  const f = port((request, count) => count === 1 ? negative(args) : positive(args), { context: 16384 });
  const initial = await f.service.review(args);
  assert.equal(initial.passed, false);
  attachClarification(args, initial);
  const before = clone(args), receipt = await f.service.review(args), data = language(f.requests[1]);
  assert.equal(f.requests.length, 2, 'Two distinct reviews each used one well-formed response.');
  assert.equal(receipt.passed, true, 'Fresh observations are new review evidence, not a formatting repair of the original negative.');
  assert.deepEqual(data.observedEvidence.clarification, {
    observations: args.inspection.openingStateGate.intentClarification.observations,
    limitations: args.inspection.openingStateGate.intentClarification.limitations,
    visualProof: args.candidateImage.detailImages.proof });
  assert.deepEqual(data.observedEvidence.frame.facts, ambiguous);
  assert.deepEqual(data.observedEvidence.inventory, args.inspection.openingStateGate.independentCandidateInventory);
  assert.deepEqual(data.sourceAuthority.sourcePassage, args.requiredOpening.sourcePassage);
  assert.deepEqual(data.sourceAuthority.humanDirections, args.requiredOpening.humanDirections);
  assert.equal(JSON.stringify(f.requests[1].messages).includes('DESIRED STATE QUERY'), false);
  assert.equal(JSON.stringify(f.requests[1].messages).includes('ARCHIVED TARGETED QUERY HISTORY'), false);
  assert.equal(Object.hasOwn(data.observedEvidence.clarification, 'initialReview'), false);
  assert.match(f.requests[1].messages[0].content, /fallible targeted observations/);
  assert.match(f.requests[1].messages[0].content, /unresolved conflicting observations remain unresolved/);
  assert.deepEqual(receipt.input.originalInspection.openingStateGate.intentClarification.initialReview, initial);
  assert.deepEqual(receipt.input.originalInspection, before.inspection);
  assert.deepEqual(initial.rawOutput, negative(args));
  assert.equal(directorOpeningIntentReviewCurrent(args, receipt), true);
  assert.deepEqual(args, before);
});

test('targeted observations require exact candidate ownership, current original review and immutable original blind facts', async () => {
  for (const mutate of [
    value => value.sourceId = 'other-candidate', value => value.sourceHash = 'c'.repeat(64),
    value => value.status = 'failed', value => value.model.id = 'other-analyst', value => value.model.provider = 'comfy',
    value => value.samplingProfile = 'default', value => value.initialReview.passed = true,
    value => value.initialReview.rawOutput.comparison += ' altered raw', value => value.initialReview.version = 7,
    value => value.observations[0].facts = ' ', value => value.observations[0].facts = 'F'.repeat(241),
    value => value.observations.push(clone(value.observations[0])), value => value.observations[0].changeIndex = 4,
    value => value.limitations = 'L'.repeat(161),
  ]) {
    const args = attachClarification(fixture()); mutate(args.inspection.openingStateGate.intentClarification);
    const f = port(() => positive(args));
    await assert.rejects(f.service.review(args), { code: 'director_opening_intent_observation_invalid' });
    assert.equal(f.requests.length, 0);
  }
  for (const mutate of [args => args.inspection.openingStateGate.observation.frames[0].facts += ' replaced blind fact',
    args => args.inspection.openingStateGate.independentCandidateInventory.items[0].facts += ' replaced inventory fact',
    args => args.references[0].sourceId = 'changed-reference']) {
    const args = attachClarification(fixture()); mutate(args); const f = port(() => positive(args));
    await assert.rejects(f.service.review(args), { code: 'director_opening_intent_observation_invalid' });
    assert.equal(f.requests.length, 0);
  }
});

test('complete targeted raw histories and initial decisions remain bound even when absent from the active factual projection', async () => {
  const args = attachClarification(fixture()), f = port(() => negative(args)), receipt = await f.service.review(args);
  assert.equal(receipt.passed, false);
  for (const mutate of [value => value.rawOutput.limitations += ' archive changed',
    value => value.questions[0].requestedChange += ' query changed',
    value => value.attempts[0].rawDiagnostic += ' trace changed',
    value => value.observations[0].facts += ' actual fact changed', value => value.limitations += ' uncertainty changed']) {
    const changed = clone(args); mutate(changed.inspection.openingStateGate.intentClarification);
    assert.equal(directorOpeningIntentReviewCurrent(changed, receipt), false);
  }
  const changed = clone(receipt); changed.input.originalInspection.openingStateGate.intentClarification.initialReview.rawOutput.passed = true;
  assert.equal(directorOpeningIntentReviewCurrent(args, changed), false);
});

test('format retries within a fresh clarified review still preserve its own raw negative decision', async () => {
  const args = attachClarification(fixture()), invalid = negative(args); invalid.comparison = ' ';
  const f = port((request, count) => count === 1 ? invalid : positive(args));
  await assert.rejects(f.service.review(args), error => error.code === 'director_opening_intent_output_invalid'
    && error.openingIntentReview.attempts.length === 2
    && error.openingIntentReview.attempts[0].rawOutput.passed === false
    && error.openingIntentReview.input.originalInspection.openingStateGate.intentClarification.initialReview.passed === false);
  assert.deepEqual(language(f.requests[0]).observedEvidence, language(f.requests[1]).observedEvidence);
  assert.match(packet(f.requests[1]).correction, /Preserve passed=false/);
});

test('clarified review directly receives all five bound views and measures their real context before inference', async () => {
  const args = attachClarification(fixture()), f = port(() => negative(args));
  const receipt = await f.service.review(args), images = f.requests[0].messages[1].content.filter(part => part.type === 'image_url');
  assert.deepEqual(images.map(part => part.image_url.url), args.candidateImage.detailImages.dataUrls);
  assert.equal(receipt.preflightBudget.imageTokens, 5120);
  assert.equal(receipt.attempts[0].budget.imageTokens, 5120);
  assert.deepEqual(receipt.input.binding.actualImage.detailProof, args.candidateImage.detailImages.proof);
  assert.equal(receipt.passed, false, 'More detailed pixels cannot automatically approve a negative decision.');
  assert.equal(JSON.stringify(receipt).includes('data:image'), false);
  const smaller = port(() => { throw Error('Forbidden inference'); }, { context: 8192 });
  await assert.rejects(smaller.service.review(args), error => error.code === 'director_opening_intent_context_too_large' && error.imageTokens === 5120);
  assert.equal(smaller.requests.length, 0);
});

test('an omitted, replaced or mismatched detail cannot enter the clarified review or preserve its current receipt', async () => {
  const original = attachClarification(fixture()), f = port(() => negative(original)), receipt = await f.service.review(original);
  for (const mutate of [
    args => args.candidateImage.detailImages.dataUrls.pop(),
    args => args.candidateImage.detailImages.dataUrls[2] = 'data:image/png;base64,REVG',
    args => args.candidateImage.detailImages.proof.images[1].rect.left++,
    args => args.inspection.openingStateGate.intentClarification.visualProof.images[1].sha256 = 'c'.repeat(64),
    args => args.inspection.openingStateGate.intentClarification.independentObservations.inventory.items[0].facts += ' changed',
  ]) {
    const changed = clone(original); mutate(changed);
    const g = port(() => { throw Error('Forbidden inference'); });
    await assert.rejects(g.service.review(changed));
    assert.equal(g.requests.length, 0);
    assert.equal(directorOpeningIntentReviewCurrent(changed, receipt), false);
  }
});

test('preflight reserves complete independent future facts on the selected catalog context without inference or media', async () => {
  for (const kind of ['human', 'animal', 'empty']) {
    const args = fixture(kind), before = clone(args), f = port(() => { throw Error('Forbidden inference'); }, { context: 16384 });
    const reservation = directorOpeningIntentReviewReservation(args);
    assert.equal(reservation.originalInspection.passed, null);
    assert.deepEqual(reservation.observedEvidence.frame, { status: 'not-yet-observed' });
    assert.deepEqual(reservation.observedEvidence.inventory, { status: 'not-yet-observed' });
    assert.equal(reservation.observedEvidence.clarification.status, 'not-yet-observed');
    assert.equal(reservation.binding.actualImage.detailProof.imageCount, 5);
    assert.equal(reservation.observedEvidence.clarification.observations, undefined);
    assert.deepEqual(reservation.target.sourcePassage, args.requiredOpening.sourcePassage);
    const preflight = await f.service.preflight({ ...args, inspection: undefined });
    assert.equal(preflight.reserved, true); assert.equal(preflight.model.id, 'analyst');
    assert.equal(preflight.budget.contextTokens, 16384); assert.ok(preflight.budget.totalTokens < 16384);
    assert.equal(preflight.budget.imageTokens, 5120);
    const smaller = port(() => { throw Error('Forbidden inference'); }, { context: 8192 });
    await assert.rejects(smaller.service.preflight({ ...args, inspection: undefined }), error => error.code === 'director_opening_intent_context_too_large'
      && error.imageTokens === 5120 && error.reasoningTokens === 1024 && error.totalTokens > 8192);
    assert.equal(smaller.requests.length, 0);
    assert.equal(f.requests.length, 0); assert.deepEqual(args, before);
  }
});

test('actual preflight and pure receipt builder bind the exact same source, candidate, model and complete verdict', async () => {
  const args = fixture(), f = port(() => positive(args)), admission = await f.service.preflight(args);
  const receipt = await f.service.review(args), built = buildDirectorOpeningIntentReviewReceipt(args, receipt.model, positive(args));
  assert.equal(admission.reserved, false); assert.equal(admission.inputFingerprint, receipt.inputFingerprint);
  assert.deepEqual(admission.budget, receipt.preflightBudget);
  assert.equal(directorOpeningIntentReviewCurrent(args, built), true);
  assert.deepEqual(normalizeDirectorOpeningIntentReviewResult(negative(args), directorOpeningIntentReviewInput(args)), result(negative(args)));
  assert.equal(f.requests[0].modelId, 'analyst'); assert.equal(f.requests[0].reasoningTokens, 1024);
  assert.equal(f.requests[0].samplingProfile, 'grounded');
  assert.equal(receipt.attempts[0].request.samplingProfile, 'grounded');
  assert.equal(built.attempts[0].request.samplingProfile, 'grounded');
  assert.equal(f.requests[0].maxTokens, 2048); assert.equal(f.requests[0].unloadAfter, true);
  assert.deepEqual(f.requests[0].schema, directorOpeningIntentReviewSchema);
});

test('the selected image analyst compares exactly one current candidate while encoded pixels never enter its receipt', async () => {
  const args = fixture('animal'), before = clone(args), f = port(() => negative(args));
  const receipt = await f.service.review(args), request = f.requests[0];
  assert.equal(request.modelId, args.project.analysisModelId); assert.equal(receipt.model.role, 'image-analyst');
  assert.deepEqual(request.messages[1].content.filter(part => part.type === 'image_url'),
    [{ type: 'image_url', image_url: { url: args.candidateImage.dataUrl } }]);
  assert.deepEqual(language(request).sourceAuthority, { sourcePassage: args.requiredOpening.sourcePassage,
    currentAction: args.requiredOpening.currentAction, humanDirections: args.requiredOpening.humanDirections });
  assert.deepEqual(receipt.input.binding.actualImage, { sourceId: args.inspection.sourceId,
    sourceHash: args.inspection.sourceHash, visualInputFormat: 'direct' });
  assert.deepEqual(receipt.attempts[0].request.visualInput, receipt.input.binding.actualImage);
  assert.equal(JSON.stringify(receipt).includes('data:image/'), false);
  assert.equal(typeof receipt.attempts[0].request.messages[1].content, 'string');
  assert.match(request.messages[0].content, /Inspect the single supplied CANDIDATE image directly/);
  assert.match(request.messages[0].content, /neither the source nor a caption establishes what the image depicts/);
  assert.deepEqual(receipt.input.originalInspection, before.inspection); assert.deepEqual(args, before);
  assert.equal(receipt.passed, false, 'Changing the observation path never manufactures approval.');
  assert.equal(directorOpeningIntentReviewCurrent({ ...args, candidateImage: undefined }, receipt), true,
    'Saved proof validates source-bound metadata; inspector owns the before/after native byte reads.');
  const altered = clone(receipt); altered.input.binding.actualImage.sourceHash = 'c'.repeat(64);
  assert.equal(directorOpeningIntentReviewCurrent(args, altered), false);
});

test('actual review requires bound local pixels and stops if its in-flight pixel argument changes', async () => {
  for (const mutate of [args => delete args.candidateImage, args => delete args.candidateImage.dataUrl,
    args => args.candidateImage.sourceId = 'another-source', args => args.candidateImage.sourceHash = 'c'.repeat(64),
    args => args.candidateImage.dataUrl = 'https://example.invalid/image.png',
    args => args.candidateImage.dataUrl = 'data:image/png;base64,' + 'A'.repeat(3 * 1024 * 1024)]) {
    const args = fixture(); mutate(args); const f = port(() => positive(args));
    await assert.rejects(f.service.review(args), { code: 'director_opening_intent_observation_invalid' });
    assert.equal(f.requests.length, 0);
  }
  const args = fixture(), f = port(() => { args.candidateImage.dataUrl = 'data:image/png;base64,REVG'; return positive(args); });
  await assert.rejects(f.service.review(args), error => error.code === 'director_opening_intent_authority_stale'
    && error.openingIntentReview.status === 'failed' && !JSON.stringify(error.openingIntentReview).includes('data:image/'));
  assert.equal(f.requests.length, 1);
});

test('image intent requires the current analyst vision package and never depends on screenplay writer readiness', async () => {
  const args = fixture();
  for (const model of [
    { id: 'analyst', installed: true, context: 16384 },
    { id: 'analyst', installed: true, context: 16384, vision: { installed: false } },
    { id: 'analyst', installed: true, context: 16384, vision: { installed: true }, canAnalyze: false },
  ]) {
    const f = port(() => positive(args), { models: [model] });
    await assert.rejects(f.service.preflight(args), { code: 'director_opening_intent_model_unavailable' });
    assert.equal(f.requests.length, 0);
  }
  const f = port(() => positive(args), { models: [{ id: 'analyst', installed: true, context: 16384, vision: { installed: true } }] });
  const receipt = await f.service.review(args); assert.equal(receipt.model.id, 'analyst'); assert.equal(f.requests.length, 1);
  const changed = clone(args); changed.project.analysisModelId = 'another-analyst';
  assert.equal(directorOpeningIntentReviewCurrent(changed, receipt), false);
  const g = port(() => positive(args), { mutateCatalog: catalog => catalog.models[2].vision.installed = false });
  await assert.rejects(g.service.review(args), { code: 'director_opening_intent_model_unavailable' });
  assert.equal(g.requests.length, 1);
});

test('direct image admission reserves native image tokens separately and gives the same text budget as the archive', () => {
  const args = fixture(), input = directorOpeningIntentReviewInput(args), model = { id: 'analyst', context: 16384 };
  const archive = directorOpeningIntentReviewMessages(input, 'X'.repeat(500));
  const native = directorOpeningIntentReviewMessages(input, 'X'.repeat(500), args.candidateImage.dataUrl);
  const budget = directorOpeningIntentReviewBudget(model, native);
  assert.deepEqual(budget, directorOpeningIntentReviewBudget(model, archive));
  assert.equal(budget.imageTokens, 1024); assert.equal(budget.reasoningTokens, 1024); assert.equal(budget.outputTokens, 2048);
  assert.equal(directorOpeningIntentReviewBudget({ ...model, context: budget.totalTokens }, native).totalTokens, budget.totalTokens);
  assert.throws(() => directorOpeningIntentReviewBudget({ ...model, context: budget.totalTokens - 1 }, native),
    error => error.code === 'director_opening_intent_context_too_large' && error.totalTokens === budget.totalTokens);
});

test('a later source-owned new set uses its own current opening while inherited same-set ownership remains strict', async () => {
  const args = fixture('empty'), shot = args.project.plan.shots[0];
  args.project.plan.shots.unshift({ id: 'previous-shot', locationId: 'another-place', continuity: { groupId: 'another-world' } });
  shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: directorTimelineAuthorityDigest(args.project, shot) });
  args.requiredOpening = directorOpeningRequirementContext(args.project, shot); args.picture = args.requiredOpening.currentFirstFrame;
  args.inspection.openingStateGate.authority = { projectId: args.project.id, shotId: shot.id, ...clone(args.requiredOpening) };
  assert.equal(args.requiredOpening.requirementPolicy.mode, 'source-grounded-new-set');
  const f = port(() => positive(args)), receipt = await f.service.review(args);
  assert.equal(receipt.input.binding.shotId, shot.id); assert.equal(directorOpeningIntentReviewCurrent(args, receipt), true);
  const inherited = clone(args); inherited.project.plan.shots[0].continuity.groupId = shot.continuity.groupId;
  assert.throws(() => directorOpeningIntentReviewInput(inherited), { code: 'director_opening_intent_authority_stale' });
});

test('unchanged full Unicode human instructions and reference metadata remain bound through the source-only review', async () => {
  const args = fixture(); args.project.script = 'Do not alter this whole human passage. 원문 전체 🌌';
  args.project.references = [{ id: 'ref', label: 'portrait', description: '시선은 정원. Ω', notes: '전체 유지.' }];
  const shot = args.project.plan.shots[0];
  shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: directorTimelineAuthorityDigest(args.project, shot) });
  args.requiredOpening = directorOpeningRequirementContext(args.project, shot); args.picture = args.requiredOpening.currentFirstFrame;
  args.inspection.openingStateGate.authority = { projectId: args.project.id, shotId: shot.id, ...clone(args.requiredOpening) };
  const f = port(() => negative(args)), receipt = await f.service.review(args), data = language(f.requests[0]);
  assert.equal(data.sourceAuthority.humanDirections.script, args.project.script);
  assert.deepEqual(data.sourceAuthority.humanDirections.references, args.requiredOpening.humanDirections.references);
  const changed = clone(args); changed.project.references[0].notes += ' changed';
  assert.equal(directorOpeningIntentReviewCurrent(changed, receipt), false);
});

test('currentness rejects changed full source/human/candidate/raw archive and cannot turn a stored negative into positive', async () => {
  const args = fixture(), f = port(() => negative(args)), receipt = await f.service.review(args);
  for (const mutate of [value => value.project.idea += ' changed', value => value.project.story.script += ' changed',
    value => value.inspection.openingStateGate.observation.frames[0].facts += ' changed',
    value => value.inspection.openingStateGate.observation.sourceHashes[0].sha256 = 'c'.repeat(64), value => value.inspection.description += ' changed',
    value => value.inspection.repairPrompt += ' archival-only change', value => value.project.analysisModelId = 'another-analyst',
    value => value.references[0].sourceId = 'changed-reference']) {
    const changed = clone(args); mutate(changed); assert.equal(directorOpeningIntentReviewCurrent(changed, receipt), false);
  }
  const changed = clone(receipt); changed.passed = true; assert.equal(directorOpeningIntentReviewCurrent(args, changed), false);
});

test('unbound candidate facts, stale target, another shot and unavailable selected image analyst fail before inference', async () => {
  for (const mutate of [args => args.inspection.openingStateGate.sourceHash = 'c'.repeat(64),
    args => args.inspection.openingStateGate.observation.sourceHashes[0].sha256 = 'not-a-sha',
    args => delete args.inspection.openingStateGate.authority,
    args => args.inspection.openingStateGate.authority.currentAction += ' rewritten',
    args => args.picture.firstPicture.text += ' rewritten', args => args.task.shotId = 'second-shot']) {
    const args = fixture(); mutate(args); const f = port(() => positive(args));
    await assert.rejects(f.service.review(args)); assert.equal(f.requests.length, 0);
  }
  const args = fixture(), f = port(() => positive(args), { models: [{ id: 'writer', installed: true, context: 16384 }] });
  await assert.rejects(f.service.review(args), { code: 'director_opening_intent_model_unavailable' });
  assert.equal(f.requests.length, 0);
});

test('rendered observation hashes remain independently bound without being confused with the original candidate bytes', async () => {
  const args = fixture(); args.inspection.openingStateGate.observation.sourceHashes[0].sha256 = 'c'.repeat(64);
  const f = port(() => positive(args)), receipt = await f.service.review(args);
  assert.equal(receipt.input.binding.sourceHash, 'a'.repeat(64));
  assert.deepEqual(receipt.input.originalInspection.openingStateGate.observation.sourceHashes,
    [{ label: 'CANDIDATE', sha256: 'c'.repeat(64) }]);
  assert.equal(directorOpeningIntentReviewCurrent(args, receipt), true);
  const changed = clone(args); changed.inspection.openingStateGate.observation.sourceHashes[0].sha256 = 'd'.repeat(64);
  assert.equal(directorOpeningIntentReviewCurrent(changed, receipt), false);
});

test('bounded formatting retries preserve an original negative or unresolved judgment and all actual evidence', async () => {
  const args = fixture(), raw = negative(args); raw.comparison = ' ';
  const f = port((request, attempt) => attempt === 1 ? raw : negative(args));
  const receipt = await f.service.review(args);
  assert.equal(f.requests.length, 2); assert.equal(receipt.passed, false);
  assert.deepEqual(receipt.attempts[0].rawOutput, raw);
  assert.match(packet(f.requests[1]).correction, /Preserve passed=false/);
  assert.deepEqual(language(f.requests[0]).sourceAuthority, language(f.requests[1]).sourceAuthority);
  assert.deepEqual(language(f.requests[0]).observedEvidence, language(f.requests[1]).observedEvidence);
  const g = port((request, attempt) => attempt === 1 ? raw : positive(args));
  await assert.rejects(g.service.review(args), error => error.code === 'director_opening_intent_output_invalid'
    && error.openingIntentReview.attempts.length === 2 && error.openingIntentReview.attempts[0].rawOutput.passed === false);
  assert.equal(g.requests.length, 2);
});

test('invalid nominal passes with concrete needed changes preserve unresolved findings and cannot retry into approval', async () => {
  const args = fixture(), invalid = { ...positive(args), neededChanges: negative(args).neededChanges }, before = clone(invalid);
  const f = port((request, attempt) => attempt === 1 ? invalid : negative(args));
  const receipt = await f.service.review(args);
  assert.equal(receipt.passed, false); assert.equal(f.requests.length, 2);
  assert.deepEqual(receipt.attempts[0].rawOutput, before);
  assert.deepEqual(invalid, before, 'No invalid raw boolean or findings are post-edited.');
  assert.match(packet(f.requests[1]).correction, /Preserve passed=false and every original negative or unresolved finding/);
  assert.deepEqual(language(f.requests[0]).sourceAuthority, language(f.requests[1]).sourceAuthority);
  assert.deepEqual(language(f.requests[0]).observedEvidence, language(f.requests[1]).observedEvidence);
  const g = port((request, attempt) => attempt === 1 ? invalid : positive(args));
  await assert.rejects(g.service.review(args), error => error.code === 'director_opening_intent_output_invalid'
    && error.openingIntentReview.attempts.length === 2
    && error.openingIntentReview.attempts[0].rawOutput.passed === true
    && error.openingIntentReview.attempts[0].rawOutput.neededChanges.length === 1
    && error.openingIntentReview.attempts[1].rawOutput.passed === true
    && error.openingIntentReview.status === 'failed');
  assert.equal(g.requests.length, 2);
});

test('runtime rejectedValue findings stay archival and preserve unresolved decisions through the same bounded format retry', async () => {
  const args = fixture(), rejectedValue = { ...positive(args), neededChanges: negative(args).neededChanges };
  const makeError = () => Object.assign(new Error('Runtime rejected the structured response.'), { code: 'invalid-ai-output',
    rejectedOutput: JSON.stringify(rejectedValue), rejectedValue: clone(rejectedValue) });
  const f = port((request, attempt) => { if (attempt === 1) throw makeError(); return negative(args); });
  const receipt = await f.service.review(args);
  assert.equal(receipt.passed, false); assert.equal(f.requests.length, 2);
  assert.deepEqual(receipt.attempts[0].rejectedValue, rejectedValue);
  assert.equal(receipt.attempts[0].rejectedOutput, JSON.stringify(rejectedValue));
  assert.match(packet(f.requests[1]).correction, /Preserve passed=false/);
  const g = port((request, attempt) => { if (attempt === 1) throw makeError(); return positive(args); });
  await assert.rejects(g.service.review(args), error => error.code === 'director_opening_intent_output_invalid'
    && error.openingIntentReview.attempts.length === 2
    && error.openingIntentReview.attempts[0].rejectedValue.neededChanges.length === 1);
  assert.equal(g.requests.length, 2);
});

test('parser failures retain exact diagnostic raw and never create approval; transport errors do not retry', async () => {
  const args = fixture(), f = port(() => { throw Object.assign(new Error('Malformed JSON'), { code: 'invalid-ai-output',
    rejectedOutput: '{"passed":false, broken', rejectedValue: { passed: false } }); });
  await assert.rejects(f.service.review(args), error => error.openingIntentReview.status === 'failed'
    && error.openingIntentReview.attempts.length === 2
    && error.openingIntentReview.attempts.every(trace => trace.rejectedOutput === '{"passed":false, broken'));
  for (const code of ['network-error', 'ai-context-too-large', 'ai-model-unavailable']) {
    const g = port(() => { throw Object.assign(new Error('Actual runtime failure'), { code }); });
    await assert.rejects(g.service.review(args), { code }); assert.equal(g.requests.length, 1);
  }
});

test('cancellation, source mutation and catalog change cannot publish a completed judgment', async () => {
  const args = fixture(), controller = new AbortController();
  const f = port(() => { controller.abort(); return positive(args); });
  await assert.rejects(f.service.review({ ...args, signal: controller.signal }), error => error.name === 'AbortError'
    && error.openingIntentReview.status === 'canceled');
  const changed = fixture(), g = port(() => { changed.inspection.openingStateGate.observation.frames[0].facts += ' changed'; return positive(args); });
  await assert.rejects(g.service.review(changed), { code: 'director_opening_intent_authority_stale' });
  const h = port(() => positive(args), { mutateCatalog: catalog => catalog.models[2].context = 8192 });
  await assert.rejects(h.service.review(fixture()), { code: 'director_opening_intent_model_changed' });
  assert.equal(f.requests.length, 1); assert.equal(g.requests.length, 1); assert.equal(h.requests.length, 1);
});

test('full output bounds and upfront complete retry budget fail honestly instead of clipping source or using another context', async () => {
  const args = fixture(), input = directorOpeningIntentReviewInput(args), model = { id: 'analyst', context: 16384 };
  const maximum = { ...negative(args), sourceSetup: { meaning: 'S'.repeat(300) },
    observedSetup: { meaning: 'O'.repeat(300) },
    comparison: 'R'.repeat(600), neededChanges: Array.from({ length: 4 }, () => 'C'.repeat(220)) };
  assert.deepEqual(normalizeDirectorOpeningIntentReviewResult(maximum, input), result(maximum));
  const complete = directorOpeningIntentReviewMessages(input, 'X'.repeat(500)), budget = directorOpeningIntentReviewBudget(model, complete);
  assert.equal(budget.reasoningTokens, 1024); assert.equal(budget.reasoningOverheadTokens, 32);
  assert.equal(budget.imageTokens, 1024);
  assert.equal(budget.totalTokens, budget.inputTokens + budget.schemaTokens + budget.imageTokens + budget.outputTokens + 1024 + 32 + 256);
  assert.throws(() => directorOpeningIntentReviewBudget({ ...model, context: budget.totalTokens - 1 }, complete),
    error => error.code === 'director_opening_intent_context_too_large' && error.totalTokens === budget.totalTokens);
  const f = port(() => positive(args), { context: budget.totalTokens - 1 });
  await assert.rejects(f.service.review(args), error => error.code === 'director_opening_intent_context_too_large'
    && error.openingIntentReview.budgetFailure.totalTokens === budget.totalTokens);
  assert.equal(f.requests.length, 0);
  const oversized = fixture(); oversized.inspection.openingStateGate.observation.frames[0].facts += ' Exact observed relation. '.repeat(6000);
  const g = port(() => positive(args));
  await assert.rejects(g.service.review(oversized), { code: 'director_opening_intent_context_too_large' });
  assert.equal(g.requests.length, 0); assert.ok(oversized.inspection.openingStateGate.observation.frames[0].facts.endsWith(' Exact observed relation. '));
});
