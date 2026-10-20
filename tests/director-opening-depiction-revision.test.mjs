import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createDirectorOpeningDepictionRevision, directorOpeningDepictionRevisionCurrent,
  directorOpeningDepictionRevisionSchema, directorOpeningDepictionRevisionScope,
  DIRECTOR_OPENING_DEPICTION_VERSION, DIRECTOR_OPENING_DEPICTION_MAX_LENGTH } from '../backend/director-opening-depiction-revision.mjs';
import { directorOpeningRequirementContext } from '../backend/director-opening-requirements.mjs';
import { directorContinuityStateDigest, directorTimelineProvenance, directorStructuredShotPrompt,
  directorPromptProvenance } from '../backend/director-shot-contract.mjs';
import { directorTimelineAuthorityDigest } from '../backend/director-plan.mjs';
import { normalizeDirectorShotSchedule, normalizeDirectorShotTimeline } from '../backend/director-shot-timeline.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { bindReviewedProductionFixture } from './helpers/director-reviewed-production-fixture.mjs';

const clone = value => structuredClone(value);
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const resealReceipt = receipt => { receipt.receiptDigest = createHash('sha256').update(JSON.stringify(canonical(
  Object.fromEntries(Object.entries(receipt).filter(([key]) => key !== 'receiptDigest'))))).digest('hex'); return receipt; };
const composition = openingState => ({ cameraPlacement: 'Viewed from a low side vantage beside the source-owned setting, the camera looks across the subject toward the relevant scene.',
  sceneArrangement: 'The subject and source-owned objects occupy one coherent starting-frame arrangement within the visible setting.', openingState });
const renderComposition = value => [value.cameraPlacement, value.sceneArrangement, value.openingState].join(' ');
function fixture(kind = 'human', { firstPicture, sceneActivity, sourceAction, framing, laterFraming } = {}) {
  const ids = kind === 'empty' ? [] : ['subject'];
  const action = sourceAction || (kind === 'animal' ? 'A small animal sits quietly on a wooden platform under soft morning light.'
    : kind === 'empty' ? 'An empty garden beneath a cloudy evening sky contains wet stone paving and flowering plants.'
      : 'A person stands beside a window at dusk, looking into the garden with both hands at their sides.');
  const state = { presence: 'in-scene', position: 'Beside the window.', facing: 'Toward the garden.', travel: 'stationary', pose: 'Standing with hands at sides.' };
  const placement = Object.fromEntries(ids.map(id => [id, clone(state)]));
  const start = { actors: ids.map(id => ({ id, ...clone(state) })), props: [] };
  const project = { id: 'director-fixture', environmentId: 'environment', language: 'English', modelId: 'writer', ai: { reviewModelId: 'reviewer' }, references: [],
    story: { id: 'story-fixture', pipeline: 'narrative-first-v1', status: 'confirmed', script: action + '\n',
      characters: ids.map(id => ({ id, name: kind === 'animal' ? 'Animal' : 'Person', appearance: kind === 'animal' ? 'A small striped animal.' : 'A person in a brown work jacket.', referenceIds: [] })),
      locations: [{ id: 'garden', name: 'Garden', description: 'An enclosed garden with a window and paving.', referenceIds: [] }],
      continuity: { version: 1, groups: [{ id: 'garden-world', locationId: 'garden', layout: 'A window opens onto the paved garden.', axis: 'Window to garden.', cameraSide: 'Near the window.', props: [] }] } },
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
  const directed = normalizeDirectorShotTimeline({ firstPicture: firstPicture || action, windows: [0, 1, 2, 3].map(index => ({
    camera: { shotSize: 'wide', angle: 'eye-level', movement: 'static', focusEntityId: ids[0] || 'garden', framedActorIds: ids,
      endPicture: 'scene', ...(framing !== undefined ? { framedPropIds: [], viewInstruction: index === 0 ? framing || '' : laterFraming || '' } : {}) },
    sound: { ambience: 'wind', effects: 'none', music: 'none' } })) }, input, { schedule });
  Object.assign(shot, { connection: directed.connection, timeline: directed.timeline, camera: directed.camera, sound: directed.sound,
    continuity: { ...shot.continuity, ...directed.continuity } });
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: directorTimelineAuthorityDigest(project, shot) });
  shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(action, shot.prompt);
  const requiredOpening = directorOpeningRequirementContext(project, shot), picture = requiredOpening.currentFirstFrame;
  assert.ok(picture, JSON.stringify(requiredOpening));
  const inspection = { passed: false, sourceId: 'rejected-image', sourceHash: 'a'.repeat(64),
    description: 'A fallible comparison rejected the previous candidate.', issues: [{ code: 'state', message: 'The observed composition differs from the source.' }], repairPrompt: 'Retain the source first instant.',
    candidateCastObservation: { visiblePeople: kind === 'human' ? 1 : 0, visibleAnimals: kind === 'animal' ? 1 : 0,
      description: 'Actual observed candidate facts remain independent of the target.', uncertainties: [] },
    openingStateGate: { sourceId: 'rejected-image', sourceHash: 'a'.repeat(64), expectedMatch: false,
      actorStates: ids.map(id => ({ id, verdict: 'contradicts', position: 'Middle of the frame.', facing: 'Toward the viewer.', pose: 'Standing.', hands: 'At sides.' })),
      propStates: [], sceneStates: [{ aspect: 'appearance', verdict: 'contradicts', reason: 'The independently observed light differs from the source.' }],
      observation: { frames: [{ facts: 'Bright midday lighting and a forward-facing subject were observed.' }] },
      independentCandidateInventory: { items: [{ category: 'image-appearance', kind: 'bright light', visibility: 'visible', facts: 'The old image has bright midday lighting.' }], limitations: '' },
      evidenceBindings: { 'scene:appearance': { observedFacts: [{ facts: 'The old image has bright midday lighting.' }], inventoryItemIndices: [0] } } } };
  return { project, task: { id: 'opening-task', shotId: shot.id, kind: 'opening', fingerprint: 'b'.repeat(64) }, picture, requiredOpening,
    inspection, references: [{ id: 'canonical-place', kind: 'location', sourceId: 'place-source', environmentId: 'environment', useFor: 'fixed geography', label: 'Garden' }], environmentId: 'environment' };
}
function port(generate, overrides = {}) {
  const requests = [];
  const runtime = { generate: async request => { requests.push(clone({ ...request, signal: undefined })); return generate(request, requests.length); } };
  const modelState = async () => ({ ready: true, models: [{ id: 'writer', installed: true, available: true, context: 8192 },
    { id: 'reviewer', name: 'Selected reviewer', installed: true, available: true, context: 8192 }] });
  return { requests, service: createDirectorOpeningDepictionRevision({ runtime, modelState, ...overrides }) };
}

test('approved production Plan start drives depiction while later action and full original story remain separately bound', async () => {
  const args = fixture('human', { firstPicture: 'The person waits beside the closed window, looking toward its handle with an empty hand ready to reach it.' });
  args.project.story.script = 'A person discovers something in the garden. Original outline Ω.';
  bindReviewedProductionFixture(args.project);
  const shot = args.project.plan.shots[0];
  args.requiredOpening = directorOpeningRequirementContext(args.project, shot);
  args.picture = args.requiredOpening.currentFirstFrame;
  delete args.inspection; args.purpose = 'initial';
  const before = clone(args), f = port(() => composition('The person is ready beside the closed window before reaching for its handle.'));
  const receipt = await f.service.compose(args), data = JSON.parse(f.requests[0].messages[1].content);
  assert.equal(args.requiredOpening.requirementPolicy.mode, 'reviewed-production-plan');
  assert.deepEqual(data.reviewedPlanOpening.firstPicture, args.picture.firstPicture);
  assert.deepEqual(data.reviewedPlanOpening.actors, args.picture.actors);
  assert.deepEqual(data.reviewedPlanOpening.camera, args.picture.camera);
  assert.deepEqual(data.reviewedFirstWindow.sourceCues, before.project.plan.shots[0].timeline.segments[0].sourceCues);
  assert.equal(Object.hasOwn(data.reviewedFirstWindow, 'sceneActivity'), false);
  assert.deepEqual(data.sourceAuthority, { humanDirections: before.requiredOpening.humanDirections });
  assert.equal(receipt.input.target.allocatedSource.sourceText, args.project.story.productionScript);
  assert.deepEqual(data.shotContextArchive, { scope: 'complete-shot-context', inputPath: 'target',
    fields: ['allocatedSource', 'currentAction'], sha256: digest({ allocatedSource: receipt.input.target.allocatedSource,
      currentAction: receipt.input.target.currentAction }) });
  assert.equal(receipt.input.authorityArchive.requiredOpening.reviewedPlan.originalStory, before.project.story.script);
  assert.equal(receipt.input.authorityArchive.requiredOpening.reviewedPlan.reviewFingerprint, args.project.planSemanticReview.inputFingerprint);
  assert.ok(f.requests[0].messages[0].content.includes('ready to perform its allocated action'));
  assert.ok(f.requests[0].messages[0].content.includes('do not depict a later entrance, completed gesture'));
  assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
  assert.equal(directorOpeningDepictionRevisionCurrent(args, receipt), true);
  const unapproved = clone(args); unapproved.project.planSemanticReview.globalReview.passed = false;
  assert.equal(directorOpeningDepictionRevisionCurrent(unapproved, receipt), false);
  assert.deepEqual(args, before);
});

test('reviewed first-window narrative preserves exact spatial source meaning with varied inspiration while later windows remain archival', async () => {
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
    delete args.inspection; args.purpose = 'initial';
    const before = clone(args), f = port(() => composition('One ready-to-act first instant retains its exact subject and current place.'));
    const receipt = await f.service.compose(args), request = f.requests[0], data = JSON.parse(request.messages[1].content), first = before.project.plan.shots[0].timeline.segments[0];
    assert.deepEqual(data.reviewedFirstWindow, { scope: 'ready-to-perform-first-window', index: first.index,
      startSeconds: first.startSeconds, endSeconds: first.endSeconds, sourceCues: first.sourceCues, sceneActivity });
    assert.ok(data.reviewedFirstWindow.sourceCues.some(cue => sourceAction.includes(cue.text.trim())));
    assert.match(request.messages[0].content, /initial setting and already ongoing states or activity exist at START and must be meaningfully depicted/);
    assert.match(request.messages[0].content, /subsequent actions or results within the window, which remain later/);
    assert.equal(request.messages[1].content.includes('LATER_WINDOW_ONLY'), false);
    assert.ok(receipt.input.target.currentAction.includes('LATER_WINDOW_ONLY'));
    assert.deepEqual(data.sourceAuthority.humanDirections, before.requiredOpening.humanDirections);
    assert.deepEqual(data.reviewedPlanOpening, receipt.input.target.reviewedPlanOpening);
    assert.deepEqual(receipt.input.authorityArchive.requiredOpening, before.requiredOpening);
    assert.equal(directorOpeningDepictionRevisionCurrent(args, receipt), true);
    const tampered = clone(receipt); tampered.input.target.reviewedFirstWindow.sourceCues[0].text += ' Rewritten scene.';
    resealReceipt(tampered);
    assert.equal(directorOpeningDepictionRevisionCurrent(args, tampered), false);
    assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
    assert.deepEqual(args, before);
  }
});

test('reviewed initial and repair depiction preserve current open-air scene conditions without picturing subsequent first-window results', async () => {
  const oldWindowRole = "reviewedFirstWindow preserves the exact first timed window source narrative and optional sceneActivity, including its scene meaning. It is ready-to-perform context for this current START, not a request to picture the window's later actions or results.";
  const currentWindowRole = 'reviewedFirstWindow preserves the exact first timed window narrative and optional sceneActivity and framing. Its initial setting and already ongoing states or activity exist at START and must be meaningfully depicted. Distinguish these current scene conditions from subsequent actions or results within the window, which remain later. Preserve this distinction when revising from observed evidence.';
  for (const [kind, currentScene, laterResult] of [
    ['human', 'A person waits on an open shoreline as waves roll beside the wet sand.', 'Then the person begins walking toward the distant headland.'],
    ['animal', 'A striped animal rests on an exposed riverbank while water flows past.', 'Then the animal rises and enters the reeds.'],
    ['empty', 'An empty open sea rolls beneath drifting clouds and pale daylight.', 'Then the clouds part and the distant horizon brightens.'],
  ]) for (const purpose of ['initial', 'repair']) {
    const sourceAction = currentScene + ' ' + laterResult, sceneActivity = currentScene;
    const args = fixture(kind, { firstPicture: currentScene, sourceAction, sceneActivity }), shot = args.project.plan.shots[0];
    args.project.comments = [{ shotId: shot.id, text: 'Human timing and style remain literal. Ω', unknown: { keep: ['全', 3] } }];
    args.project.references = [{ id: 'unrelated-reference', description: 'A different enclosure and a different point in time.' }];
    bindReviewedProductionFixture(args.project);
    args.requiredOpening = directorOpeningRequirementContext(args.project, shot); args.picture = args.requiredOpening.currentFirstFrame;
    args.purpose = purpose; if (purpose === 'initial') delete args.inspection;
    const before = clone(args), f = port(() => composition(currentScene)), receipt = await f.service[purpose === 'initial' ? 'compose' : 'revise'](args);
    const request = f.requests[0], data = JSON.parse(request.messages[1].content);
    assert.ok(request.messages[0].content.includes(currentWindowRole));
    assert.deepEqual(data.reviewedFirstWindow.sourceCues, before.project.plan.shots[0].timeline.segments[0].sourceCues);
    assert.equal(data.reviewedFirstWindow.sceneActivity, currentScene);
    assert.ok(data.reviewedFirstWindow.sourceCues.some(cue => cue.text.includes(laterResult)), 'The complete first-window narrative stays exact; prose is not stripped by time-role clarification.');
    assert.deepEqual(data.sourceAuthority.humanDirections, before.requiredOpening.humanDirections);
    assert.deepEqual(data.sourceAuthority.humanDirections.comments[0].unknown, { keep: ['全', 3] });
    assert.deepEqual(receipt.input.authorityArchive, { picture: before.picture, requiredOpening: before.requiredOpening, references: before.references,
      ...(before.inspection ? { inspection: before.inspection } : {}) });
    assert.equal(receipt.pixelApproval, false); assert.equal(receipt.semanticApproval, false);
    assert.equal(directorOpeningDepictionRevisionCurrent(args, receipt), true);
    const prior = clone(receipt); prior.attempts.at(-1).request.messages[0].content = prior.attempts.at(-1).request.messages[0].content.replace(currentWindowRole, oldWindowRole);
    resealReceipt(prior);
    assert.deepEqual(prior.input, receipt.input); assert.deepEqual(prior.rawOutput, receipt.rawOutput);
    assert.equal(directorOpeningDepictionRevisionCurrent(args, prior), false, 'The old ambiguous temporal role cannot reuse an accepted direction under the new current system.');
    assert.deepEqual(args, before);
  }
});

test('reviewed person, animal and empty-scene depiction scopes the current START and full human directions while binding complete later source outside its active packet', async () => {
  for (const kind of ['human', 'animal', 'empty']) {
    const args = fixture(kind), shot = args.project.plan.shots[0];
    const fullSource = args.project.story.script + 'Later, the scene changes and a previously absent object is revealed. Final result: the scene settles. Ω\n';
    args.project.story.script = fullSource; shot.action = fullSource;
    args.project.story.storyboard.sourceRanges[0].endOffset = fullSource.length;
    args.project.story.storyboard.sourceRanges[0].sourceText = fullSource;
    args.project.comments = [{ shotId: shot.id, text: 'Human current direction Ω', unknown: { preserve: ['全', 2] } }];
    bindReviewedProductionFixture(args.project);
    args.requiredOpening = directorOpeningRequirementContext(args.project, shot); args.picture = args.requiredOpening.currentFirstFrame;
    delete args.inspection; args.purpose = 'initial';
    const before = clone(args), f = port(() => composition('The selected first instant preserves the subject and setting in their current starting arrangement.'));
    const receipt = await f.service.compose(args), request = f.requests[0], data = JSON.parse(request.messages[1].content);
    assert.match(request.messages[0].content, /Read complete sourceAuthority\.humanDirections and reviewedFirstWindow first/);
    assert.doesNotMatch(request.messages[0].content, /Read sourceAuthority first:.*define the starting moment/);
    assert.deepEqual(data.sourceAuthority, { humanDirections: before.requiredOpening.humanDirections });
    assert.deepEqual(data.sourceAuthority.humanDirections.comments[0].unknown, { preserve: ['全', 2] });
    assert.equal(receipt.input.target.allocatedSource.sourceText, args.project.story.productionScript);
    assert.ok(receipt.input.target.allocatedSource.sourceText.includes('previously absent object is revealed'));
    assert.equal(request.messages[1].content.includes('previously absent object is revealed'), false);
    assert.equal(data.shotContextArchive.sha256, digest({ allocatedSource: receipt.input.target.allocatedSource,
      currentAction: receipt.input.target.currentAction }));
    assert.deepEqual(data.reviewedPlanOpening.actors, before.picture.actors);
    assert.deepEqual(data.reviewedPlanOpening.props, before.picture.props);
    assert.deepEqual(data.reviewedPlanOpening.camera, before.picture.camera);
    assert.deepEqual(data.sceneContext.geometry, before.picture.geometry);
    assert.deepEqual(data.sceneContext.actors, receipt.input.target.actors);
    assert.deepEqual(data.sceneContext.location, receipt.input.target.location);
    assert.deepEqual(data.sceneContext.canonicalReferences, receipt.input.canonicalReferences);
    assert.deepEqual(receipt.input.authorityArchive.requiredOpening, before.requiredOpening);
    assert.deepEqual(request.schema, directorOpeningDepictionRevisionSchema);
    assert.equal(request.maxTokens, 640); assert.equal(request.reasoningTokens, 256);
    assert.equal(receipt.version, DIRECTOR_OPENING_DEPICTION_VERSION);
    assert.equal(directorOpeningDepictionRevisionCurrent(args, receipt), true);
    const legacy = clone(receipt);
    legacy.attempts.at(-1).request.messages[0].content = legacy.attempts.at(-1).request.messages[0].content.replace(
      "Read complete sourceAuthority.humanDirections and reviewedFirstWindow first: its opening scene narrative and framing define this START's scene meaning. reviewedPlanOpening completes that meaning with physical starting relationships and camera metadata. shotContextArchive binds unchanged full-shot context and later action, not another pictured instant.",
      'Read reviewedPlanOpening first: its firstPicture, current actors/props physicalStart and camera define this one starting instant. Complete sourceAuthority retains unchanged shot context, later progression and human direction. Compose this current START and its pictured relationships with a physically feasible camera.');
    resealReceipt(legacy);
    assert.deepEqual(legacy.input, receipt.input); assert.deepEqual(legacy.rawOutput, receipt.rawOutput);
    assert.equal(directorOpeningDepictionRevisionCurrent(args, legacy), false,
      'A genuine older instruction recipe cannot be reused under the current reviewed-only role, even with intact source and receipt digest.');
    assert.deepEqual(args, before);
  }
});

test('reviewed first-window exact framing completes primary scene meaning without importing later camera metadata or changing full authority', async () => {
  for (const [kind, framing] of [
    ['human', 'Wide view of the waiting person on the open shore as waves roll.'],
    ['animal', 'Close view of the resting animal under branches beside flowing water.'],
    ['empty', 'Wide view of moving clouds above the empty open sea.'],
  ]) {
    const args = fixture(kind, { framing, laterFraming: 'FUTURE_CAMERA_ONLY: reveal a different scene.' }), shot = args.project.plan.shots[0];
    args.project.comments = [{ shotId: shot.id, text: 'Preserve original human direction Ω', unknown: { keep: ['全', 7] } }];
    bindReviewedProductionFixture(args.project); args.requiredOpening = directorOpeningRequirementContext(args.project, shot); args.picture = args.requiredOpening.currentFirstFrame;
    delete args.inspection; args.purpose = 'initial';
    const before = clone(args), f = port(() => composition('The current first instant retains its source-owned scene.')),
      receipt = await f.service.compose(args), request = f.requests[0], data = JSON.parse(request.messages[1].content);
    assert.equal(data.reviewedFirstWindow.framing, before.project.plan.shots[0].timeline.segments[0].camera.direction);
    assert.equal(data.reviewedFirstWindow.framing, framing);
    assert.ok(Object.keys(data).indexOf('reviewedFirstWindow') < Object.keys(data).indexOf('reviewedPlanOpening'), 'Active JSON reads the scene meaning before the physical/camera metadata.');
    assert.deepEqual(Object.keys(data.reviewedFirstWindow).sort(), ['scope','index','startSeconds','endSeconds','framing'].sort());
    assert.match(request.messages[0].content, /humanDirections and reviewedFirstWindow first/);
    assert.match(request.messages[0].content, /reviewedPlanOpening completes that meaning with physical starting relationships and camera metadata/);
    assert.match(request.messages[0].content, /reference view supplies appearance context, not a replacement setting or scenario/);
    assert.equal(request.messages[1].content.includes('FUTURE_CAMERA_ONLY'), false);
    assert.deepEqual(receipt.input.authorityArchive.requiredOpening, before.requiredOpening);
    assert.deepEqual(data.sourceAuthority.humanDirections.comments[0].unknown, { keep: ['全', 7] });
    assert.equal(receipt.pixelApproval, false); assert.equal(directorOpeningDepictionRevisionCurrent(args, receipt), true);
    const tampered = clone(receipt); tampered.input.target.reviewedFirstWindow.framing += ' Changed meaning.'; resealReceipt(tampered);
    assert.equal(directorOpeningDepictionRevisionCurrent(args, tampered), false);
    assert.deepEqual(args, before);
  }
  for (const framing of [null, '']) {
    const args = fixture('empty', { framing }); bindReviewedProductionFixture(args.project);
    args.requiredOpening = directorOpeningRequirementContext(args.project, args.project.plan.shots[0]); args.picture = args.requiredOpening.currentFirstFrame;
    const scope = directorOpeningDepictionRevisionScope(args);
    assert.equal(Object.hasOwn(scope.input.target.reviewedFirstWindow, 'framing'), false, 'Absent or disabled camera prose inserts no invented framing.');
  }
});
for (const kind of ['human', 'animal', 'empty']) test(`initial ${kind} depiction composes exact source/camera/referent geometry before any candidate and grants no pixel approval`, async () => {
  const args = fixture(kind); delete args.inspection; args.purpose = 'initial'; const before = clone(args);
  const f = port(async () => composition('A complete ready-to-act scene composed from the exact source, camera and physical relationships.'));
  const receipt = await f.service.compose(args), data = JSON.parse(f.requests[0].messages[1].content);
  assert.deepEqual(Object.keys(data), ['sourceAuthority', 'sceneContext']);
  assert.deepEqual(data.sourceAuthority, { allocatedSource: before.requiredOpening.sourcePassage,
    currentAction: before.requiredOpening.currentAction, humanDirections: before.requiredOpening.humanDirections });
  assert.deepEqual(data.sceneContext.cameraProposal, { shotSize: before.picture.camera.shotSize, angle: before.picture.camera.angle });
  assert.deepEqual(data.sceneContext.geometry, before.picture.geometry);
  assert.deepEqual(receipt.input.target.firstPicture, before.picture.firstPicture);
  assert.deepEqual(receipt.input.authorityArchive.picture, before.picture);
  assert.equal(Object.hasOwn(data, 'background'), false);
  assert.equal(Object.hasOwn(receipt.input.authorityArchive, 'inspection'), false);
  assert.match(f.requests[0].messages[0].content, /physically feasible first-frame arrangement/);
  assert.match(f.requests[0].messages[0].content, /describe that concrete vantage and the pictured subject\/referent relationship/);
  assert.match(f.requests[0].messages[0].content, /choose the viewpoint freely around the set/);
  assert.match(f.requests[0].messages[0].content, /Location geometry defines the physical place, not a required reference camera position/);
  assert.match(f.requests[0].messages[0].content, /Read sourceAuthority first/);
  assert.match(f.requests[0].messages[0].content, /contextual proposals add no source duties/);
  assert.equal(f.requests[0].samplingProfile, 'grounded'); assert.equal(receipt.samplingProfile, 'grounded');
  assert.equal(receipt.attempts[0].request.samplingProfile, 'grounded'); assert.equal(receipt.input.samplingProfile, 'grounded');
  assert.equal(f.requests[0].reasoningTokens, 256); assert.equal(receipt.preflight.reasoningTokens, 256);
  assert.equal(receipt.preflight.reasoningOverheadTokens, 32); assert.equal(receipt.version, DIRECTOR_OPENING_DEPICTION_VERSION);
  assert.equal(receipt.input.purpose, 'initial'); assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
  assert.equal(directorOpeningDepictionRevisionCurrent(args, receipt), true);
  assert.equal(directorOpeningDepictionRevisionCurrent({ ...args, purpose: 'repair', inspection: fixture(kind).inspection }, receipt), false);
  assert.ok(receipt.preflight.totalTokens <= 8192); assert.deepEqual(args, before);
});

test('literal source leads composition while automatic picture and camera prose remain exact archived proposals', async () => {
  const inventedPicture = 'The person has folded hands beside an automatically proposed brass railing.';
  const inventedCamera = 'Favor the automatically proposed brass railing behind the person.';
  // Framing prose is a fallible first-picture proposal, not a second physical
  // camera action channel. Keep both invented facts in its exact archive.
  const args = fixture('human', { firstPicture: `${inventedPicture} ${inventedCamera}` });
  assert.equal(args.project.plan.shots[0].timeline.segments[0].camera.direction, '');
  assert.equal(JSON.stringify(args.picture).includes(inventedPicture), true);
  assert.equal(JSON.stringify(args.picture).includes(inventedCamera), true);
  const before = clone(args), scope = directorOpeningDepictionRevisionScope(args);
  const f = port(async () => composition('The person looks through the window into the garden with hands at their sides.'));
  const receipt = await f.service.revise(args), data = JSON.parse(f.requests[0].messages[1].content);
  assert.equal(Object.keys(data)[0], 'sourceAuthority');
  assert.deepEqual(data.sourceAuthority, { allocatedSource: before.requiredOpening.sourcePassage,
    currentAction: before.requiredOpening.currentAction, humanDirections: before.requiredOpening.humanDirections });
  assert.equal(data.sourceAuthority.allocatedSource.sourceText, before.project.story.script);
  assert.equal(JSON.stringify(data).includes(inventedPicture), false);
  assert.equal(JSON.stringify(data).includes(inventedCamera), false);
  assert.deepEqual(data.sceneContext.actors, before.picture.actors.map(({ id, name, appearance }) => ({ id, name, appearance })));
  assert.deepEqual(data.sceneContext.cameraProposal, { shotSize: 'wide', angle: 'eye-level' });
  assert.deepEqual(data.sceneContext.canonicalReferences[0].useFor, before.references[0].useFor);
  assert.deepEqual(receipt.input.target.firstPicture, before.picture.firstPicture);
  assert.deepEqual(receipt.input.authorityArchive.picture, before.picture);
  assert.deepEqual(receipt.input.authorityArchive.requiredOpening, before.requiredOpening);
  assert.deepEqual(receipt.input.authorityArchive.inspection, before.inspection);
  assert.equal(scope.samplingProfile, 'grounded'); assert.equal(scope.input.samplingProfile, 'grounded');
  assert.equal(f.requests[0].samplingProfile, scope.samplingProfile);
  assert.equal(receipt.preflight.totalTokens, scope.reservedBudget.totalTokens);
  assert.equal(directorOpeningDepictionRevisionCurrent(args, receipt), true);
  assert.deepEqual(args, before);
});
for (const kind of ['human', 'animal', 'empty']) test(`positive ${kind} opening revision preserves exact authority and raw independent evidence without granting approval`, async () => {
  const args = fixture(kind), before = clone(args);
  const depiction = 'A corrected single first-instant composition in the source light and place.';
  const raw = composition(depiction), f = port(async () => raw), receipt = await f.service.revise(args);
  const request = f.requests[0], data = JSON.parse(request.messages[1].content), background = unpackDirectorNarrativePlanFacts(data.background);
  assert.equal(request.modelId, 'reviewer'); assert.equal(request.maxTokens, 640); assert.equal(request.reasoningTokens, 256);
  assert.deepEqual(receipt.input.target.firstPicture, args.picture.firstPicture);
  assert.deepEqual(data.sourceAuthority.allocatedSource, args.requiredOpening.sourcePassage); assert.deepEqual(data.sourceAuthority.humanDirections, args.requiredOpening.humanDirections);
  assert.deepEqual(background.currentImageFindings.actual.openingState.independentCandidateInventory, args.inspection.openingStateGate.independentCandidateInventory);
  assert.deepEqual(background.currentImageFindings.actual.openingState.evidenceBindings, args.inspection.openingStateGate.evidenceBindings);
  assert.deepEqual(receipt.input.authorityArchive.inspection, args.inspection);
  assert.deepEqual(data.sceneContext.canonicalReferences[0].useFor, args.references[0].useFor);
  assert.match(request.messages[0].content, /Unknown clothing function, material subtype or scene inference supplies no new source requirement/);
  assert.equal(Object.hasOwn(data.sceneContext.actors[0] || {}, 'physicalStart'), false, 'Source-unspecified automatic coordinates are not corrective requirements.');
  assert.equal(request.samplingProfile, 'grounded'); assert.equal(receipt.samplingProfile, 'grounded');
  assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false); assert.equal(receipt.depiction, renderComposition(raw));
  assert.deepEqual(receipt.rawOutput, raw); assert.deepEqual(receipt.attempts[0].rawOutput, raw);
  assert.equal(receipt.attempts[0].budget.contextTokens, 8192); assert.ok(receipt.attempts[0].budget.totalTokens <= 8192);
  assert.equal(receipt.attempts[0].budget.totalTokens, receipt.attempts[0].budget.inputTokens + receipt.attempts[0].budget.schemaTokens + 640 + 256 + 32 + 256);
  assert.equal(directorOpeningDepictionRevisionCurrent(args, receipt), true); assert.deepEqual(args, before);
});

test('complete non-English human timing/style/reference instructions remain literal language input, never hidden translation or repair', async () => {
  const args = fixture(); args.project.idea = '0–2초 그대로 창가에 서 있어. Ω'; args.project.style = '푸른 저녁빛. 원문 끝 🌌';
  args.project.references = [{ id: 'ref', label: 'portrait', description: '바다를 보고 있어야 해. "그대로"', notes: '손 위치 유지.' }];
  const shot = args.project.plan.shots[0]; shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: directorTimelineAuthorityDigest(args.project, shot) });
  args.requiredOpening = directorOpeningRequirementContext(args.project, shot); args.picture = args.requiredOpening.currentFirstFrame;
  const before = clone(args), f = port(async () => composition('A source-faithful dusk composition preserving the authored still posture.'));
  const receipt = await f.service.revise(args), data = JSON.parse(f.requests[0].messages[1].content);
  assert.deepEqual(data.sourceAuthority.humanDirections, args.requiredOpening.humanDirections);
  assert.ok(f.requests[0].messages[1].content.includes(args.project.idea)); assert.ok(f.requests[0].messages[1].content.includes(args.project.style));
  assert.equal(receipt.input.target.humanDirections.references[0].description, args.project.references[0].description);
  assert.deepEqual(args, before);
});

test('unresolved comparison preserves both rejected raw judgments and errors as diagnostics without manufacturing observations or approval', async () => {
  const args = fixture(), gate = args.inspection.openingStateGate;
  delete gate.actorStates; delete gate.propStates; delete gate.sceneStates;
  gate.unresolvedJudgment = { version: 1, status: 'unresolved', phase: 'opening-state',
    model: { id: 'reviewer', name: 'Selected reviewer', provider: 'managed', role: 'screenplay-reviewer' },
    attempts: [1, 2].map(attempt => ({ attempt, phase: 'opening-state', status: 'rejected', sourceId: gate.sourceId,
      sourceHash: gate.sourceHash, role: 'screenplay-reviewer', model: { id: 'reviewer', provider: 'managed' },
      output: { actorStates: [{ id: 'subject', verdict: 'matches', facing: 'A rejected expected-state claim.', inventoryItemIndices: [0] }] },
      errorStage: 'normalizer', error: { code: 'director_material_inspection_invalid', message: 'Positive actor evidence requires a directly visible living figure.', retryableOutput: true },
      ...(attempt === 2 ? { correction: 'Use only exact inventory coordinates. 原文 Ω' } : {}) })),
    informedComparison: { model: { id: 'analyst', provider: 'managed', role: 'image-analyst' },
      rawOutput: { passed: true, description: 'An optimistic informed visual comparison.', issues: [], repairPrompt: '' },
      normalizedResult: { passed: true, description: 'An optimistic informed visual comparison.', issues: [], repairPrompt: '' } },
    semanticApproval: false, pixelApproval: false };
  args.inspection.issues = [{ code: 'uncertain', message: 'The text judgment remains unresolved.' }];
  const before = clone(args), f = port(async () => composition('A source-faithful garden opening under dusk light.'));
  const receipt = await f.service.revise(args), data = JSON.parse(f.requests[0].messages[1].content);
  const findings = unpackDirectorNarrativePlanFacts(data.background).currentImageFindings, evidence = findings.actual.openingState;
  assert.deepEqual(findings.requiredDefects.unresolvedJudgment.errors, gate.unresolvedJudgment.attempts.map(attempt => ({ attempt: attempt.attempt, error: attempt.error })));
  assert.equal(JSON.stringify(findings).includes('A rejected expected-state claim.'), false);
  assert.deepEqual(evidence.observation, gate.observation); assert.deepEqual(evidence.independentCandidateInventory, gate.independentCandidateInventory);
  for (const field of ['actorStates', 'propStates', 'sceneStates', 'acceptedOpeningEvidence']) assert.equal(Object.hasOwn(evidence, field), false);
  assert.deepEqual(receipt.input.rejectedEvidence.openingState.unresolvedJudgment, gate.unresolvedJudgment);
  assert.match(f.requests[0].messages[0].content, /rejected text-comparison outputs and exact format errors, not valid observed facts/);
  assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false); assert.equal(args.inspection.passed, false);
  assert.equal(directorOpeningDepictionRevisionCurrent(args, receipt), true);
  const stale = clone(args); stale.inspection.openingStateGate.unresolvedJudgment.attempts[1].output.actorStates[0].facing += ' Changed diagnostic.';
  assert.equal(directorOpeningDepictionRevisionCurrent(stale, receipt), false);
  assert.deepEqual(args, before);
});

test('large nested historical raw judgments remain exact bound archives without crowding out current-image correction facts', async () => {
  const args = fixture(), tail = 'DIAGNOSTIC TAIL Ω';
  args.inspection.openingStateGate.unresolvedJudgment = { version: 1, status: 'unresolved', phase: 'opening-state',
    model: { id: 'reviewer', provider: 'managed', role: 'screenplay-reviewer' }, semanticApproval: false, pixelApproval: false,
    attempts: [1, 2].map(attempt => ({ attempt, status: 'rejected', output: { malformed: ('完全な未検証診断' + attempt).repeat(180) + tail },
      error: { code: 'director_material_inspection_invalid', message: 'Return complete grounded rows.' } })) };
  const before = clone(args), f = port(async () => composition('A complete positive first picture in the original light and physical scene.'));
  const receipt = await f.service.revise(args), language = JSON.stringify(f.requests[0].messages);
  assert.deepEqual(receipt.input.authorityArchive.inspection, args.inspection);
  assert.deepEqual(receipt.input.rejectedEvidence.openingState.unresolvedJudgment, args.inspection.openingStateGate.unresolvedJudgment);
  assert.ok(receipt.input.authorityArchive.inspection.openingStateGate.unresolvedJudgment.attempts[1].output.malformed.endsWith(tail));
  assert.equal(language.includes(tail), false); assert.ok(language.includes('Bright midday lighting'));
  assert.ok(receipt.preflight.totalTokens <= 8192); assert.equal(receipt.preflight.outputTokens, 640);
  assert.equal(f.requests.length, 1); assert.deepEqual(args, before);
  const changed = clone(args); changed.inspection.openingStateGate.unresolvedJudgment.attempts[1].output.malformed += ' Changed archive.';
  assert.equal(directorOpeningDepictionRevisionCurrent(changed, receipt), false);
});

test('observation-only rows remain actual findings without fabricated defects while independent intent changes stay complete', async () => {
  const args = fixture('animal'), gate = args.inspection.openingStateGate;
  gate.actorStates = [{ id: 'subject', verdict: 'observed', evidence: 'The animal is seated on the wooden platform with its paws partly concealed.' }];
  gate.propStates = [{ id: 'platform', verdict: 'observed', evidence: 'A wooden platform supports the seated animal.' }];
  gate.sceneStates = [{ aspect: 'setting', verdict: 'observed', evidence: 'A garden surrounds the platform.' },
    { aspect: 'appearance', verdict: 'observed', evidence: 'Bright midday light covers the garden.' }];
  gate.intentReview = { passed: false, reason: 'The observed bright midday light differs from the source-owned soft morning light.',
    neededChanges: ['Show the same animal and platform in the source-requested soft morning light.'],
    input: { archived: 'Complete prior source and raw review archive Ω.' } };
  const before = clone(args), f = port(async () => composition('The same seated animal rests on the platform under soft morning light.'));
  const receipt = await f.service.revise(args), language = JSON.parse(f.requests[0].messages[1].content);
  const findings = unpackDirectorNarrativePlanFacts(language.background).currentImageFindings;
  assert.deepEqual(findings.actual.openingState.actorStates, gate.actorStates.map(({ verdict, ...row }) => row));
  assert.deepEqual(findings.actual.openingState.propStates, gate.propStates.map(({ verdict, ...row }) => row));
  assert.deepEqual(findings.actual.openingState.sceneStates, gate.sceneStates.map(({ verdict, ...row }) => row));
  for (const field of ['actorStates', 'propStates', 'sceneStates']) assert.deepEqual(findings.requiredDefects[field], []);
  assert.deepEqual(findings.requiredDefects.intentReview, { passed: false, reason: gate.intentReview.reason, neededChanges: gate.intentReview.neededChanges });
  assert.deepEqual(receipt.input.authorityArchive.inspection, before.inspection);
  assert.deepEqual(receipt.input.rejectedEvidence.openingState.intentReview, gate.intentReview);
  assert.deepEqual(language.sourceAuthority.allocatedSource, args.requiredOpening.sourcePassage);
  assert.deepEqual(receipt.input.target.firstPicture, args.picture.firstPicture);
  assert.equal(directorOpeningDepictionRevisionCurrent(args, receipt), true);
  const changed = clone(args); changed.inspection.openingStateGate.actorStates[0].evidence += ' Changed observed evidence.';
  assert.equal(directorOpeningDepictionRevisionCurrent(changed, receipt), false);
  assert.deepEqual(args, before);
});

test('legacy concrete negative row judgments remain defects instead of becoming observation-only acceptance', async () => {
  const args = fixture(), gate = args.inspection.openingStateGate;
  gate.actorStates[0].reason = 'The source-requested garden relationship is not established.';
  gate.propStates = [{ id: 'support', verdict: 'unverifiable', evidence: 'The supporting object is occluded.', reason: 'Its required supporting relationship remains unseen.' },
    { id: 'unchanged', verdict: 'matches', evidence: 'An unchanged object is directly visible.', reason: 'The required fact matches.' }];
  const f = port(async () => composition('A positive scene establishing the original subject and visible support relationship.'));
  await f.service.revise(args);
  const defects = unpackDirectorNarrativePlanFacts(JSON.parse(f.requests[0].messages[1].content).background).currentImageFindings.requiredDefects;
  assert.deepEqual(defects.actorStates, [{ id: 'subject', verdict: 'contradicts', reason: gate.actorStates[0].reason }]);
  assert.deepEqual(defects.propStates, [{ id: 'support', verdict: 'unverifiable', reason: gate.propStates[0].reason }]);
  assert.deepEqual(defects.sceneStates, [{ aspect: 'appearance', verdict: 'contradicts', reason: gate.sceneStates[0].reason }]);
});

test('current independent intent findings inform correction while its full nested request and raw review remain exact archival diagnostics', async () => {
  const args = fixture(), intentReview = { version: 1, status: 'complete', passed: false,
    reason: 'The observed actor relationship differs from the source first instant.',
    neededChanges: 'Compose the camera and subject so the source-requested referent and gaze are consistent.',
    pixelApproval: false, model: { id: 'reviewer', role: 'screenplay-reviewer', provider: 'managed' },
    input: { originalInspection: { rawArchive: 'ARCHIVED INTENT REQUEST Ω'.repeat(1000) },
      target: { source: args.requiredOpening.sourcePassage } },
    attempts: [{ rawOutput: { passed: false, reason: 'Historical raw review.' } }], receiptDigest: 'e'.repeat(64) };
  args.inspection.openingStateGate.intentReview = intentReview;
  const before = clone(args), f = port(async () => composition('A source-consistent first-instant camera and subject arrangement.'));
  const receipt = await f.service.revise(args), data = JSON.parse(f.requests[0].messages[1].content);
  const active = unpackDirectorNarrativePlanFacts(data.background).currentImageFindings;
  assert.deepEqual(active.requiredDefects.intentReview, { passed: intentReview.passed,
    reason: intentReview.reason, neededChanges: intentReview.neededChanges });
  assert.equal(JSON.stringify(f.requests[0].messages).includes('ARCHIVED INTENT REQUEST'), false);
  assert.deepEqual(receipt.input.rejectedEvidence.openingState.intentReview, intentReview);
  assert.deepEqual(receipt.input.authorityArchive.inspection, args.inspection);
  assert.deepEqual(data.sourceAuthority.allocatedSource, args.requiredOpening.sourcePassage);
  assert.deepEqual(data.sourceAuthority.humanDirections, args.requiredOpening.humanDirections);
  assert.deepEqual(active.actual.openingState.observation, args.inspection.openingStateGate.observation);
  const changed = clone(args); changed.inspection.openingStateGate.intentReview.attempts[0].rawOutput.reason += ' Changed archive.';
  assert.equal(directorOpeningDepictionRevisionCurrent(changed, receipt), false);
  assert.ok(receipt.preflight.totalTokens <= 8192); assert.deepEqual(args, before);
});

test('a malformed depiction gets one complete format retry with immutable inputs and both raw attempts retained', async () => {
  const args = fixture(), raw = { ...composition('The same ready-to-act scene.'), cameraPlacement: 'X'.repeat(301), approved: true }, f = port(async (request, count) => count === 1 ? raw : composition('A complete corrected scene in the same source-owned first instant.'));
  const receipt = await f.service.revise(args); assert.equal(f.requests.length, 2);
  assert.deepEqual(receipt.attempts[0].rawOutput, raw); assert.equal(receipt.attempts[0].status, 'rejected');
  assert.equal(receipt.attempts[1].status, 'accepted'); assert.match(JSON.parse(f.requests[1].messages[1].content).correction, /Generate a fresh complete answer/);
  const first = JSON.parse(f.requests[0].messages[1].content), second = JSON.parse(f.requests[1].messages[1].content); delete second.correction;
  assert.deepEqual(first, second); assert.equal(args.inspection.passed, false);
  assert.ok(f.requests.every(request => request.samplingProfile === 'grounded'));
});

test('two invalid outputs stop with full diagnostics instead of field repair, truncation or implicit image submission', async () => {
  const args = fixture(), f = port(async () => composition('First line\nSecond line'));
  await assert.rejects(f.service.revise(args), error => {
    assert.equal(error.code, 'director_opening_depiction_output_invalid'); assert.equal(error.openingDepictionRevision.status, 'failed');
    assert.equal(error.openingDepictionRevision.attempts.length, 2);
    assert.ok(error.openingDepictionRevision.attempts.every(attempt => attempt.rawOutput.openingState === 'First line\nSecond line'));
    return true;
  }); assert.equal(f.requests.length, 2);
});

test('camera placement is mandatory independently of a desired-state description and no missing composition field is manufactured', async () => {
  for (const absent of ['cameraPlacement', 'sceneArrangement', 'openingState']) {
    const args = fixture(), raw = composition('The subject is in the unchanged source-owned ready-to-act state.'); delete raw[absent];
    const before = clone(args), f = port(async () => clone(raw));
    await assert.rejects(f.service.revise(args), error => {
      assert.equal(error.code, 'director_opening_depiction_output_invalid');
      assert.equal(error.openingDepictionRevision.status, 'failed'); assert.equal(error.openingDepictionRevision.attempts.length, 2);
      assert.ok(error.openingDepictionRevision.attempts.every(attempt => assert.deepEqual(attempt.rawOutput, raw) === undefined));
      assert.equal(error.openingDepictionRevision.depiction, undefined); return true;
    });
    assert.deepEqual(args, before);
  }
});

test('structured composition renders each exact positive field once with no labels, source rewrite or clipping at the existing paragraph cap', async () => {
  for (const purpose of ['initial', 'repair']) {
    const args = fixture('empty'); args.purpose = purpose; if (purpose === 'initial') delete args.inspection;
    const before = clone(args), raw = { cameraPlacement: 'V'.repeat(300), sceneArrangement: 'S'.repeat(450), openingState: 'O'.repeat(448) };
    const f = port(async () => clone(raw)), receipt = await f.service[purpose === 'initial' ? 'compose' : 'revise'](args);
    assert.equal(receipt.depiction, renderComposition(raw)); assert.equal(receipt.depiction.length, 1200);
    assert.deepEqual(receipt.rawOutput, raw); assert.deepEqual(receipt.attempts[0].rawOutput, raw);
    assert.equal(receipt.depiction.includes('cameraPlacement'), false); assert.equal(receipt.depiction.includes('sceneArrangement'), false);
    assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
    assert.equal(directorOpeningDepictionRevisionCurrent(args, receipt), true);
    assert.deepEqual(receipt.input.target.allocatedSource, before.requiredOpening.sourcePassage); assert.deepEqual(args, before);
  }
});

test('old single-field depiction output cannot bypass the structured composition contract', async () => {
  const args = fixture(), raw = { depiction: 'A complete positive description that names a desired state but omits the camera arrangement.' };
  const f = port(async () => clone(raw));
  await assert.rejects(f.service.revise(args), error => {
    assert.equal(error.code, 'director_opening_depiction_output_invalid');
    assert.ok(error.openingDepictionRevision.attempts.every(attempt => assert.deepEqual(attempt.rawOutput, raw) === undefined)); return true;
  });
  assert.equal(f.requests.length, 2);
});

test('currentness rejects changed source, human input, references, candidate hash, selected writer or tampered receipt', async () => {
  const args = fixture(), f = port(async () => composition('A complete source-preserving first picture.')), receipt = await f.service.revise(args);
  for (const mutate of [a => a.project.story.script += 'Changed source.', a => a.project.idea = 'New human timing.',
    a => a.requiredOpening.currentAction += 'Changed action.', a => a.picture.firstPicture.text += 'Different target.',
    a => a.references[0].sourceId = 'different-reference', a => a.inspection.sourceHash = 'c'.repeat(64),
    a => a.project.ai.reviewModelId = 'writer', a => a.task.fingerprint = 'd'.repeat(64)]) {
    const changed = clone(args); mutate(changed); assert.equal(directorOpeningDepictionRevisionCurrent(changed, receipt), false);
  }
  for (const mutate of [r => r.depiction += 'Tampered.', r => r.model.id = 'writer', r => r.rawOutput.cameraPlacement = 'Tampered.',
    r => r.input.target.allocatedSource.sourceText += 'Changed source.', r => r.semanticApproval = true]) {
    const changed = clone(receipt); mutate(changed); assert.equal(directorOpeningDepictionRevisionCurrent(args, changed), false);
  }
});

test('authority changes during the writer call fail closed with the actual raw output preserved', async () => {
  const args = fixture(), f = port(async () => { args.project.idea = 'A new instruction during generation.'; return composition('A now stale direction.'); });
  await assert.rejects(f.service.revise(args), error => {
    assert.equal(error.code, 'director_opening_depiction_authority_stale'); assert.equal(error.openingDepictionRevision.attempts.length, 1);
    assert.deepEqual(error.openingDepictionRevision.attempts[0].rawOutput, composition('A now stale direction.')); return true;
  });
});

test('unavailable selected writer and Comfy providers are never substituted', async () => {
  for (const models of [[], [{ id: 'reviewer', installed: true, available: true, provider: 'comfy' }]]) {
    const f = port(async () => assert.fail('Unavailable selected model must not generate'), { modelState: async () => ({ ready: true, models }) });
    await assert.rejects(f.service.revise(fixture()), { code: 'director_opening_depiction_model_unavailable' }); assert.equal(f.requests.length, 0);
  }
});

test('honest 8K preflight includes correction, schema and output and fails before inference without shortening human/source text', async () => {
  const args = fixture(); args.project.idea = 'Complete original direction. '.repeat(1200) + 'AUTHOR TAIL Ω';
  const shot = args.project.plan.shots[0]; shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: directorTimelineAuthorityDigest(args.project, shot) });
  args.requiredOpening = directorOpeningRequirementContext(args.project, shot); args.picture = args.requiredOpening.currentFirstFrame;
  const f = port(async () => assert.fail('Oversized request must not generate'));
  await assert.rejects(f.service.revise(args), error => {
    assert.equal(error.code, 'director_opening_depiction_context_too_large'); assert.equal(error.contextTokens, 8192);
    assert.ok(error.totalTokens > 8192); assert.equal(error.outputTokens, 640);
    assert.ok(error.openingDepictionRevision.input.target.humanDirections.idea.endsWith('AUTHOR TAIL Ω')); return true;
  }); assert.equal(f.requests.length, 0);
  assert.equal(DIRECTOR_OPENING_DEPICTION_MAX_LENGTH, 1200);
  assert.deepEqual(directorOpeningDepictionRevisionSchema.required, ['cameraPlacement', 'sceneArrangement', 'openingState']);
});

test('initial and repair reserve bounded composition reasoning plus native overhead before any model call and reject old-version receipts', async () => {
  for (const purpose of ['initial', 'repair']) {
    const args = fixture(); args.purpose = purpose; if (purpose === 'initial') delete args.inspection;
    const before = clone(args), scope = directorOpeningDepictionRevisionScope(args), complete = scope.reservedBudget.totalTokens;
    assert.equal(scope.reasoningTokens, 256); assert.equal(scope.reservedBudget.reasoningTokens, 256);
    assert.equal(scope.reservedBudget.reasoningOverheadTokens, 32);
    assert.ok(complete < 8192);
    const modelState = context => async () => ({ ready: true, models: [{ id: 'reviewer', installed: true, available: true, context }] });
    // Source, correction, JSON and the previous safety pool fit this smaller
    // context, but the complete additional 288 tokens cannot be waived.
    const short = port(async () => assert.fail('Incomplete reasoning reservation must stop before inference'), { modelState: modelState(complete - 256) });
    await assert.rejects(short.service[purpose === 'initial' ? 'compose' : 'revise'](args), error => {
      assert.equal(error.code, 'director_opening_depiction_context_too_large'); assert.equal(error.totalTokens, complete);
      assert.equal(error.reasoningTokens, 256); assert.equal(error.reasoningOverheadTokens, 32);
      assert.deepEqual(error.openingDepictionRevision.input, scope.input); return true;
    });
    assert.equal(short.requests.length, 0);
    const exact = port(async () => composition('Seen from a low side viewpoint beside the window, the person looks past the open sill into the visible garden.'), { modelState: modelState(complete) });
    const receipt = await exact.service[purpose === 'initial' ? 'compose' : 'revise'](args);
    assert.equal(receipt.preflight.totalTokens, complete); assert.equal(receipt.preflight.contextTokens, complete);
    assert.equal(exact.requests[0].reasoningTokens, scope.reasoningTokens); assert.equal(exact.requests[0].maxTokens, 640);
    assert.equal(receipt.version, DIRECTOR_OPENING_DEPICTION_VERSION); assert.equal(directorOpeningDepictionRevisionCurrent(args, receipt), true);
    for (const version of [3, 4, 5]) {
      const old = clone(receipt); old.version = version; assert.equal(directorOpeningDepictionRevisionCurrent(args, old), false);
    }
    assert.equal(exact.requests[0].samplingProfile, scope.samplingProfile);
    assert.deepEqual(args, before);
  }
});

test('cancellation before and after runtime prevents acceptance and preserves any returned raw output', async () => {
  const first = new AbortController(); first.abort(); const f = port(async () => assert.fail('Canceled request must not generate'));
  await assert.rejects(f.service.revise({ ...fixture(), signal: first.signal }), error => error.name === 'AbortError' && error.openingDepictionRevision.status === 'canceled');
  const last = new AbortController(), args = fixture(), g = port(async () => { last.abort(); return composition('A returned but canceled direction.'); });
  await assert.rejects(g.service.revise({ ...args, signal: last.signal }), error => {
    assert.equal(error.name, 'AbortError'); assert.equal(error.openingDepictionRevision.status, 'canceled');
    assert.deepEqual(error.openingDepictionRevision.attempts[0].rawOutput, composition('A returned but canceled direction.')); return true;
  }); assert.equal(g.requests.length, 1);
});
