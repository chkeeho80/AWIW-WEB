import test from 'node:test';
import assert from 'node:assert/strict';
import { directorApprovedOpeningEvidence, directorOpeningRequirementContext, directorOpeningRequirementFingerprint,
  directorOpeningSourceBinding, directorOpeningObservableScope, directorOpeningReviewedPlanTarget } from '../backend/director-opening-requirements.mjs';
import { buildDirectorOpeningIntentReviewReceipt, directorOpeningIntentReviewInput } from '../backend/director-opening-intent-review.mjs';
import { directorOpeningIntentFixtureReply } from './helpers/director-opening-criteria-fixture.mjs';
import { directorContinuityStateDigest, directorTimelineProvenance, directorStructuredShotPrompt,
  directorPromptProvenance } from '../backend/director-shot-contract.mjs';
import { directorTimelineAuthorityDigest } from '../backend/director-plan.mjs';
import { normalizeDirectorShotSchedule, normalizeDirectorShotTimeline } from '../backend/director-shot-timeline.mjs';
import { DIRECTOR_OPENING_INSPECTION_VERSION, attachDirectorMaterials, directorMaterialTasks, directorMaterialArtifact,
  directorCurrentMaterials, directorMaterialState } from '../backend/director-materials.mjs';
import { bindReviewedProductionFixture } from './helpers/director-reviewed-production-fixture.mjs';

const copy = value => structuredClone(value);
function fixture({ kind = 'human', framedPropIds = ['pot'], emptyIndices = false, materialPassed = true, intentPassed = true, preIntentMatch = false, reviewed = false, readyMaterials = false } = {}) {
  const ids = kind === 'empty' ? [] : ['subject'];
  const action = kind === 'animal' ? 'A small animal rests on a wooden platform in a softly lit garden.'
    : kind === 'empty' ? 'The empty garden has stone paving and a flower pot beneath soft evening light.'
      : 'A person stands beside the flower pot in a softly lit garden.';
  const state = { presence: 'in-scene', position: 'Beside the flower pot.', facing: 'Toward the garden.', travel: 'stationary', pose: 'At rest.' };
  const prop = { id: 'pot', exists: true, location: 'On the garden paving.', ownerId: '', visibility: 'visible' };
  const placement = Object.fromEntries(ids.map(id => [id, copy(state)]));
  const start = { actors: ids.map(id => ({ id, ...copy(state) })), props: [copy(prop)] };
  const project = { id: 'bound-project', environmentId: 'environment', language: 'English', modelId: 'writer', analysisModelId: 'analyst',
    ai: { reviewModelId: 'reviewer' }, idea: 'Preserve this exact scene. 사람의 원문 Ω', references: [],
    story: { id: 'story', pipeline: 'narrative-first-v1', status: 'confirmed', script: action + '\n',
      characters: ids.map(id => ({ id, name: kind === 'animal' ? 'Animal' : 'Person', appearance: 'The complete confirmed appearance.', referenceIds: [] })),
      locations: [{ id: 'garden', name: 'Garden', description: 'A paved garden with flowering plants.', referenceIds: [] }],
      continuity: { version: 1, groups: [{ id: 'world', locationId: 'garden', layout: 'The flower pot rests on garden paving.',
        axis: 'Paving toward plants.', cameraSide: 'Near the paving.', props: [{ id: 'pot', description: 'A clay flower pot.' }] }] } },
    plan: { shots: [{ id: 'shot', beatId: 'event', duration: 10, action, locationId: 'garden', characterIds: ids,
      startState: action, endState: action, continuity: { groupId: 'world', cameraSide: 'Near the paving.',
        start: copy(start), end: copy(start), transitionReason: '' } }] } };
  let shot = project.plan.shots[0];
  project.story.storyboard = { sourceRanges: [{ shotId: shot.id, eventId: shot.beatId, mode: 'temporal-source-coverage',
    startFraction: 0, endFraction: 1, startOffset: 0, endOffset: project.story.script.length, sourceText: project.story.script }] };
  const input = { duration: 10, characterIds: ids, locationId: 'garden', newSet: true, physicalSchedule: true,
    startingState: copy(start), initialActorPlacements: placement, dialogue: [], sourceAction: action, sourcePassage: project.story.script };
  const schedule = normalizeDirectorShotSchedule({ connection: 'cut', dialogueWindows: {}, openingPlacements: placement,
    windows: [0, 1, 2, 3].map(() => ({ actors: Object.fromEntries(ids.map(id => [id, { performance: '', ...copy(placement[id]) }])), propChanges: {} })) }, input);
  const directed = normalizeDirectorShotTimeline({ firstPicture: action, windows: [0, 1, 2, 3].map(() => ({
    camera: { shotSize: 'wide', angle: 'eye-level', movement: 'static', focusEntityId: ids[0] || 'garden', framedActorIds: ids, framedPropIds,
      endPicture: 'scene' }, sound: { ambience: 'wind', effects: 'none', music: 'none' } })) }, input, { schedule });
  Object.assign(shot, { connection: directed.connection, timeline: directed.timeline, camera: directed.camera, sound: directed.sound,
    continuity: { ...shot.continuity, ...directed.continuity } });
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: directorTimelineAuthorityDigest(project, shot) });
  shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(action, shot.prompt);
  if (readyMaterials) project.videoSettings = { width: 512, height: 768 };
  if (reviewed) {
    project.story.script = 'An encounter unfolds in a garden. 원본 줄거리 Ω';
    bindReviewedProductionFixture(project);
  }
  const imageSettings = { recipeId: 'krea2', width: 1024, height: 1024, generation: { seed: 0, steps: 8, cfg: 1 } };
  if (readyMaterials) {
    shot.sourceId = ''; shot.generatedReferenceIds = [];
    for (const id of directorMaterialTasks(project, { imageSettings }).filter(task => task.kind !== 'opening').map(task => task.id)) {
      const task = directorMaterialTasks(project, { imageSettings, includeComplete: true }).find(task => task.id === id);
      const artifact = directorMaterialArtifact(project, task, { id: `owned-${task.kind}`, width: 1024, height: 1024 },
        { promptId: `canonical-${task.kind}`, settings: imageSettings, inspection: { passed: true, sourceHash: 'c'.repeat(64) } });
      Object.assign(project, attachDirectorMaterials(project, [artifact], imageSettings));
    }
    shot = project.plan.shots[0];
  }
  const task = readyMaterials ? directorMaterialTasks(project, { imageSettings }).find(task => task.kind === 'opening')
    : { id: 'task', fingerprint: 'b'.repeat(64), kind: 'opening', shotId: shot.id };
  const context = directorOpeningRequirementContext(project, shot);
  assert.ok(context.currentFirstFrame);
  const authority = { projectId: project.id, shotId: shot.id, ...copy(context) };
  const items = [{ category: 'scene-setting', kind: 'garden', region: 'whole frame', visibility: 'visible', facts: 'A flower pot rests on stone paving surrounded by plants.' },
    { category: 'image-appearance', kind: 'evening light', region: 'whole frame', visibility: 'visible', facts: 'Soft evening light covers the garden.' },
    ...ids.map(() => ({ category: 'living-figure', kind, region: 'beside the flower pot', visibility: 'visible', facts: 'The subject is at rest beside the flower pot.' })),
    { category: 'other-object', kind: 'flower pot', region: 'paving', visibility: 'visible', facts: 'A clay flower pot is visible on the paving.' }];
  const binding = index => ({ inventoryItemIndices: emptyIndices ? [] : [index], observedFacts: emptyIndices ? [] : [copy(items[index])] });
  const evidence = { version: 3, policy: copy(context.requirementPolicy), requirementFingerprint: directorOpeningRequirementFingerprint(project, shot),
    sourceId: 'owned-candidate', sourceHash: 'a'.repeat(64), sourceBinding: directorOpeningSourceBinding(project, shot),
    actualComparison: { version: 1, model: { id: project.analysisModelId, name: 'Selected analyst', provider: 'managed' },
      role: 'image-analyst', visualInputFormat: 'direct', sourceId: 'owned-candidate', sourceHash: 'a'.repeat(64) },
    observation: { label: 'CANDIDATE', time: 0, subjectCount: ids.length, framing: ids.length ? 'full-body' : 'no-subject',
      facts: action, bodyRegions: {} }, independentCandidateInventory: { items, limitations: 'The complete frame is directly observed.' },
    actorStates: ids.map(id => ({ id, verdict: 'observed', evidence: 'The subject is at rest beside the flower pot.' })),
    propStates: framedPropIds.map(id => ({ id, verdict: 'observed', evidence: 'A clay flower pot is visible on the paving.' })),
    sceneStates: ['setting', 'appearance'].map((aspect, index) => ({ aspect, verdict: 'observed', evidence: emptyIndices ? '' : items[index].facts })),
    evidenceBindings: { 'scene:setting': binding(0), 'scene:appearance': binding(1), ...Object.fromEntries(ids.map(id => [id, binding(2)])),
      ...Object.fromEntries(framedPropIds.map(id => [id, binding(items.length - 1)])) }, observableScope: directorOpeningObservableScope({ ...context, start }) };
  const gate = { expectedMatch: preIntentMatch, authority, sourceId: evidence.sourceId, sourceHash: evidence.sourceHash,
    ...Object.fromEntries(['sourceBinding', 'actualComparison', 'actorStates', 'propStates', 'sceneStates', 'evidenceBindings', 'independentCandidateInventory', 'observableScope']
      .map(key => [key, copy(evidence[key])])), observation: { frames: [copy(evidence.observation)] },
    model: { ...copy(evidence.actualComparison.model), role: 'image-analyst' } };
  const originalInspection = { passed: materialPassed, sourceId: evidence.sourceId, sourceHash: evidence.sourceHash,
    description: 'Synthetic independent material comparison, not an actual media acceptance.', model: copy(evidence.actualComparison.model), openingStateGate: copy(gate),
    rawDiagnostics: { originalObservation: 'Preserved complete raw pixel description Ω.', comparisonOutput: { passed: materialPassed } } };
  const reviewArgs = { project, task,
    picture: context.currentFirstFrame, requiredOpening: authority, inspection: originalInspection, references: [], environmentId: project.environmentId,
    candidateImage: { sourceId: evidence.sourceId, sourceHash: evidence.sourceHash } };
  evidence.intentReview = buildDirectorOpeningIntentReviewReceipt(reviewArgs,
  { id: project.analysisModelId, name: 'Selected image analyst', context: 16384, vision: { installed: true }, canAnalyze: true }, directorOpeningIntentFixtureReply(directorOpeningIntentReviewInput(reviewArgs), { passed: intentPassed,
    reason: 'A synthetic independent review of full source and current observed facts.', neededChanges: intentPassed ? [] : ['Establish the source-required subject relationship in the first frame.'] }));
  gate.expectedMatch = intentPassed;
  gate.intentReview = copy(evidence.intentReview); gate.acceptedOpeningEvidence = copy(evidence);
  const inspection = { ...copy(originalInspection), passed: materialPassed && intentPassed, taskFingerprint: task.fingerprint,
    inspectionVersion: DIRECTOR_OPENING_INSPECTION_VERSION, openingStateGate: gate };
  const artifact = readyMaterials ? directorMaterialArtifact(project, task, { id: evidence.sourceId, width: 1024, height: 1024 },
    { promptId: 'opening-job', settings: imageSettings, inspection })
    : { id: 'artifact', kind: 'opening', shotId: shot.id, sourceId: evidence.sourceId, fingerprint: task.fingerprint, inspection };
  return { project, shot, artifact, evidence, imageSettings, task };
}

test('opening pixel duties follow the selected camera crop while the full world and original source remain intact', () => {
  for (const kind of ['human', 'animal', 'empty']) {
    const f = fixture({ kind, framedPropIds: [], reviewed: true }), before = copy(f);
    const context = directorOpeningRequirementContext(f.project, f.shot);
    assert.deepEqual(context.currentFirstFrame.props, []);
    assert.deepEqual(context.currentFirstFrame.camera.framedPropIds, []);
    assert.equal(f.shot.timeline.opening.props[0].id, 'pot');
    assert.equal(f.shot.timeline.opening.props[0].exists, true);
    assert.equal(f.shot.timeline.opening.props[0].visibility, 'visible');
    assert.equal(f.project.story.continuity.groups[0].props[0].description, 'A clay flower pot.');
    assert.equal(context.reviewedPlan.originalStory, 'An encounter unfolds in a garden. 원본 줄거리 Ω');
    assert.deepEqual(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), f.evidence);
    assert.deepEqual(f, before, 'crop projection never removes a real world object or rewrites source authority');
  }
});

test('attaching inspected film materials preserves opening semantic authority and current independent pixel proof', () => {
  for (const kind of ['human', 'animal', 'empty']) {
    const f = fixture({ kind, reviewed: true, readyMaterials: true }), before = copy(f);
    const authority = directorOpeningRequirementContext(f.project, f.shot), fingerprint = directorOpeningRequirementFingerprint(f.project, f.shot);
    assert.equal(f.shot.sourceId, '');
    assert.ok(!authority.reviewedPlan.shot.sourceId && !authority.reviewedPlan.shot.generatedReferenceIds);
    assert.deepEqual(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), f.evidence);
    const ready = { ...f.project, ...attachDirectorMaterials(f.project, [f.artifact], f.imageSettings) }, shot = ready.plan.shots[0];
    assert.equal(shot.sourceId, f.artifact.sourceId);
    assert.ok(shot.generatedReferenceIds.includes(f.artifact.id));
    assert.deepEqual(directorOpeningRequirementContext(ready, shot), authority);
    assert.equal(directorOpeningRequirementFingerprint(ready, shot), fingerprint);
    assert.deepEqual(directorApprovedOpeningEvidence(ready, shot, f.artifact), f.evidence);
    const task = directorMaterialTasks(ready, { includeComplete: true }).find(task => task.id === f.task.id);
    assert.equal(task.status, 'complete'); assert.equal(task.artifact.id, f.artifact.id);
    assert.ok(directorCurrentMaterials(ready).some(artifact => artifact.id === f.artifact.id));
    assert.deepEqual(directorMaterialState(ready).missingShotIds, []);
    assert.deepEqual(f, before, 'semantic projection and attachment do not alter the inspected source or receipt');
  }
});

test('opening authority excludes only actual owned automatic links and keeps authored choices and directions bound', () => {
  const f = fixture({ reviewed: true, readyMaterials: true });
  const ready = { ...f.project, ...attachDirectorMaterials(f.project, [f.artifact], f.imageSettings) };
  const baseline = directorOpeningRequirementFingerprint(ready, ready.plan.shots[0]);
  for (const change of [p => { p.plan.shots[0].sourceId = 'film_external-authored-start'; },
    p => { p.plan.shots[0].generatedReferenceIds.push('film_external-authored-reference'); },
    p => { p.plan.shots[0].referenceIds = ['authored-reference']; },
    p => { p.plan.shots[0].timeline.firstPicture.text += ' Authored new framing.'; },
    p => { p.plan.shots[0].camera.angle = 'Authored higher angle.'; },
    p => { p.plan.shots[0].continuity.start.actors[0].pose += ' Authored new pose.'; },
    p => { p.idea += ' Keep the new exact direction.'; },
    p => { p.story.script += ' A different authored ending.'; }]) {
    const changed = copy(ready); change(changed);
    assert.notEqual(directorOpeningRequirementFingerprint(changed, changed.plan.shots[0]), baseline);
    assert.equal(directorApprovedOpeningEvidence(changed, changed.plan.shots[0], f.artifact), null);
  }
  for (const change of [p => { p.materials.artifacts.find(artifact => artifact.id === f.artifact.id).shotId = 'other-shot'; },
    p => { p.materials.artifacts.find(artifact => artifact.id === f.artifact.id).environmentId = 'other-environment'; },
    p => { p.plan.shots[0].generatedReferenceIds = p.plan.shots[0].generatedReferenceIds.filter(id => id !== f.artifact.id); }]) {
    const changed = copy(ready); change(changed);
    assert.notEqual(directorOpeningRequirementFingerprint(changed, changed.plan.shots[0]), baseline,
      'a generated-looking name or unrelated artifact never proves automatic source ownership');
  }
});

test('observed rows need no semantic reasons and current independent intent approves the bound first instant', () => {
  for (const kind of ['human', 'animal', 'empty']) {
    const f = fixture({ kind }), before = copy(f);
    assert.deepEqual(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), f.evidence);
    assert.equal(f.evidence.intentReview.input.originalInspection.openingStateGate.expectedMatch, false);
    assert.equal(f.evidence.intentReview.input.originalInspection.passed, true);
    const { input, rawOutput } = f.evidence.intentReview;
    assert.equal(f.evidence.intentReview.model.id, f.project.analysisModelId);
    assert.equal(f.evidence.intentReview.model.role, 'image-analyst');
    assert.deepEqual(input.binding.actualImage, { sourceId: f.evidence.sourceId, sourceHash: f.evidence.sourceHash, visualInputFormat: 'direct' });
    assert.deepEqual(Object.keys(rawOutput.sourceSetup), ['meaning']);
    assert.deepEqual(Object.keys(rawOutput.observedSetup), ['meaning']);
    assert.equal(input.target.sourcePassage.sourceText, f.project.story.script);
    assert.equal(input.target.currentAction, f.shot.action);
    assert.deepEqual(input.target.humanDirections, directorOpeningRequirementContext(f.project, f.shot).humanDirections);
    assert.equal(input.observedEvidence.frame.facts, f.shot.action);
    assert.deepEqual(input.observedEvidence.inventory, input.originalInspection.openingStateGate.independentCandidateInventory);
    assert.equal(f.evidence.intentReview.reason, rawOutput.comparison);
    assert.deepEqual(f.evidence.intentReview.neededChanges, rawOutput.neededChanges);
    assert.deepEqual(f, before);
  }
});

test('whole-plan-approved openings compare the reviewed first instant for all subject kinds and preserve the original story', () => {
  for (const kind of ['human', 'animal', 'empty']) {
    const f = fixture({ kind, reviewed: true }), before = copy(f), context = directorOpeningRequirementContext(f.project, f.shot);
    assert.equal(context.requirementPolicy.mode, 'reviewed-production-plan');
    assert.equal(context.reviewedPlan.originalStory, 'An encounter unfolds in a garden. 원본 줄거리 Ω');
    assert.equal(context.sourcePassage.sourceText, f.shot.action);
    assert.equal(context.reviewedPlan.sourcePassage, f.shot.action);
    const target = directorOpeningReviewedPlanTarget(context);
    assert.deepEqual(target.actors, context.currentFirstFrame.actors);
    assert.deepEqual(target.props, context.currentFirstFrame.props);
    assert.deepEqual(target.firstPicture, f.shot.timeline.firstPicture);
    assert.equal(target.reviewFingerprint, f.project.planSemanticReview.inputFingerprint);
    assert.equal(target.productionScript, undefined, 'whole source archives do not become time-zero depiction duties');
    assert.deepEqual(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), f.evidence);
    assert.deepEqual(f.evidence.intentReview.input.target.reviewedPlanOpening, target);
    assert.deepEqual(f, before);
  }
});

test('Plan approval never supplies pixel proof or allows stale passed openings to remain ready', () => {
  for (const options of [{ intentPassed: false }, { materialPassed: false }]) {
    const f = fixture({ reviewed: true, ...options });
    f.artifact.inspection.passed = true;
    f.artifact.inspection.openingStateGate.expectedMatch = true;
    assert.equal(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), null);
  }
  for (const change of [f => { f.project.planSemanticReview.checkpoints[0].passed = false; },
    f => { f.project.planSemanticReview.globalReview.passed = false; },
    f => { f.project.plan.shots[0].timeline.firstPicture.text += ' New intended start.'; },
    f => { f.project.story.productionScript += ' Forged extra source.'; },
    f => { f.project.idea += ' New exact human direction.'; }]) {
    const f = fixture({ reviewed: true }); change(f);
    assert.equal(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), null);
  }
  const prior = fixture();
  bindReviewedProductionFixture(prior.project);
  assert.equal(directorOpeningRequirementContext(prior.project, prior.shot).requirementPolicy.mode, 'reviewed-production-plan');
  assert.equal(directorApprovedOpeningEvidence(prior.project, prior.shot, prior.artifact), null,
    'saved source-only approval cannot impersonate a current reviewed Plan comparison');
});

test('approved Plan does not relax actual incoming endpoint or same-set physical continuity', () => {
  const f = fixture({ reviewed: true });
  f.project.materials = { openingCanvases: { [f.shot.id]: { version: 1, previousShotId: 'previous', sourceHash: 'c'.repeat(64) } } };
  assert.equal(directorOpeningRequirementContext(f.project, f.shot).requirementPolicy.mode, 'continuity-locked');
  assert.equal(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), null);
  const g = fixture({ reviewed: true }), later = copy(g.shot);
  later.id = 'later-shot'; later.beatId = 'later-event';
  g.project.plan.shots.push(later);
  g.project.targetSeconds = 20;
  bindReviewedProductionFixture(g.project);
  assert.equal(directorOpeningRequirementContext(g.project, later).requirementPolicy.mode, 'continuity-locked');
  assert.equal(directorOpeningReviewedPlanTarget(directorOpeningRequirementContext(g.project, later)), null);
  later.continuity.groupId = 'new-set';
  later.continuity.stateDigest = directorContinuityStateDigest(later);
  bindReviewedProductionFixture(g.project);
  assert.equal(directorOpeningRequirementContext(g.project, later).requirementPolicy.mode, 'reviewed-production-plan');
});

test('empty inventory mappings retain observations and delegate meaningful evidence comparison to current intent', () => {
  const f = fixture({ emptyIndices: true });
  assert.equal(f.evidence.actorStates[0].evidence, 'The subject is at rest beside the flower pot.');
  assert.deepEqual(f.evidence.evidenceBindings.subject, { inventoryItemIndices: [], observedFacts: [] });
  assert.deepEqual(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), f.evidence);
  assert.equal(f.evidence.intentReview.input.observedEvidence.frame.facts, f.shot.action);
  assert.deepEqual(f.evidence.intentReview.input.target.humanDirections, directorOpeningRequirementContext(f.project, f.shot).humanDirections);
});

test('negative independent intent, negative material comparison and premature pre-intent approval provide no approved evidence', () => {
  for (const options of [{ intentPassed: false }, { materialPassed: false }, { preIntentMatch: true }]) {
    const f = fixture(options);
    // A final boolean cannot promote a negative independent judgment or a
    // negative original material comparison into approved evidence.
    f.artifact.inspection.passed = true;
    f.artifact.inspection.openingStateGate.expectedMatch = true;
    assert.equal(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), null);
  }
  const f = fixture(); delete f.artifact.inspection.openingStateGate.intentReview;
  assert.equal(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), null);
});

test('a prior matches verdict cannot impersonate an observation-only receipt', () => {
  const f = fixture(), gate = f.artifact.inspection.openingStateGate;
  gate.actorStates[0].verdict = 'matches'; gate.acceptedOpeningEvidence.actorStates[0].verdict = 'matches';
  assert.equal(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), null);
});

test('current source, human input, selected roles and image provenance remain hard receipt ownership', () => {
  const changes = [f => f.project.idea += ' New exact instruction.', f => f.project.story.script += 'New source.',
    f => f.project.analysisModelId = 'different-analyst',
    f => f.artifact.inspection.openingStateGate.acceptedOpeningEvidence.intentReview.model.id = 'different-analyst',
    f => f.artifact.inspection.openingStateGate.acceptedOpeningEvidence.intentReview.model.role = 'screenplay-reviewer',
    f => f.artifact.inspection.openingStateGate.acceptedOpeningEvidence.intentReview.input.binding.actualImage.sourceId = 'different-image',
    f => f.artifact.inspection.openingStateGate.acceptedOpeningEvidence.intentReview.input.binding.actualImage.sourceHash = 'c'.repeat(64),
    f => f.artifact.inspection.openingStateGate.acceptedOpeningEvidence.intentReview.input.binding.actualImage.visualInputFormat = 'observations',
    f => f.artifact.inspection.sourceHash = 'c'.repeat(64), f => f.artifact.inspection.taskFingerprint = 'different-task',
    f => f.artifact.inspection.inspectionVersion -= 1, f => f.artifact.inspection.openingStateGate.expectedMatch = false,
    f => f.artifact.inspection.openingStateGate.acceptedOpeningEvidence.actualComparison.visualInputFormat = 'observations'];
  for (const change of changes) { const f = fixture(); change(f); assert.equal(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), null); }
});

test('inventory bindings remain exact even though category and omitted detail are not duplicate semantic gates', () => {
  for (const change of [f => f.artifact.inspection.openingStateGate.acceptedOpeningEvidence.evidenceBindings.pot.inventoryItemIndices = [999],
    f => f.artifact.inspection.openingStateGate.acceptedOpeningEvidence.evidenceBindings.pot.observedFacts[0].facts = 'Invented pixels.',
    f => f.artifact.inspection.openingStateGate.acceptedOpeningEvidence.evidenceBindings.pot.inventoryItemIndices.push(3)]) {
    const f = fixture(); change(f); assert.equal(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), null);
  }
});

test('complete archived diagnostics and actual observation rows stay bound to the independent intent receipt', () => {
  for (const change of [f => f.artifact.inspection.openingStateGate.acceptedOpeningEvidence.intentReview.input.originalInspection.rawDiagnostics.originalObservation += ' Changed.',
    f => f.artifact.inspection.openingStateGate.actorStates[0].evidence = 'Different current observed pixels.',
    f => delete f.artifact.inspection.openingStateGate.acceptedOpeningEvidence.sourceBinding]) {
    const f = fixture(); change(f); assert.equal(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), null);
  }
});
