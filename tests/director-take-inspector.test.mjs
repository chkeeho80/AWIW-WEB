import { directorTypedPairFixture, directorTypedBlindFrameFixture, directorFrozenTypedFrameFixture, directorSourceExecutionFixture } from './helpers/director-typed-take-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { createDirectorTakeInspector, normalizeDirectorTakeInspection, directorInspectionContactSheet, directorTakeInspectionSchema, directorTakeOpeningEvidenceReservation, directorTakeVisualRequest } from '../backend/director-take-inspector.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { directorContinuityStateDigest, directorContinuityStateText, directorPromptProvenance, directorTimelineProvenance, directorStructuredShotPrompt } from '../backend/director-shot-contract.mjs';
import { normalizeDirectorShotTimeline } from '../backend/director-shot-timeline.mjs';
import { directorGeneratedStoryInputAuthorityDigest, directorGeneratedStoryScriptDigest, directorStoryFingerprint } from '../backend/director-story.mjs';
import { directorTimelineAuthorityDigest } from '../backend/director-plan.mjs';
import { directorAutomaticCameraAuthority } from '../backend/director-camera-authority.mjs';
import { directorCameraReviewPolicy } from '../backend/director-review-policy.mjs';
import { directorNarrativeSourceCues } from '../backend/director-narrative-source.mjs';
import { directorOpeningRequirementPolicy, directorOpeningRequirementFingerprint, directorOpeningRequirementContext, directorOpeningSourceBinding, directorOpeningSourceBindingCurrent } from '../backend/director-opening-requirements.mjs';
import { DIRECTOR_OPENING_INSPECTION_VERSION, directorOpeningCharacterIds } from '../backend/director-materials.mjs';
import { bindDirectorOpeningProofFixture } from './helpers/director-opening-criteria-fixture.mjs';
import { bindReviewedProductionFixture } from './helpers/director-reviewed-production-fixture.mjs';
import { packDirectorNarrativePlanFacts, unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { inspectDirectorTakeBoundary, inspectDirectorBlindFrames, directorTakeBoundaryObservationSchema, directorTakeBoundaryJudgmentSchema, directorTakeSemanticJudgmentSchema, normalizeDirectorTakeBoundaryObservation, normalizeDirectorTakeBoundaryJudgment, directorTakeBoundaryAuthority, preflightDirectorTakeBoundary, directorTakeFramePairObservationSchema, observeDirectorTakeFramePairs, preflightDirectorTakeFramePairs, directorTakeRequestTransport, directorTakeSourceSemanticRequest, directorTakeOpeningEvidenceLanguageProjection } from '../backend/director-take-boundary-inspector.mjs';

// These provider replies isolate extraction/ownership/timing/inspection
// contracts. Synthetic colored frames are not proof of native film quality.
const qaCalls = f => f.calls.filter(call => call.schema.properties.verdicts);
const judgeCall = f => f.calls.findLast(call => call.schema.properties.requiredEndVisibility);
const blindCalls = f => f.calls.filter(call => call.schema === directorTakeFramePairObservationSchema);
const hash = value => createHash('sha256').update(value).digest('hex');
const parseTransport = text => unpackDirectorNarrativePlanFacts(JSON.parse(text));
const visualProof = evidence => directorTakeVisualRequest({ expected: { approvedOpeningEvidence: evidence,
  physicalRequirementAuthority: { requirementPolicy: evidence.policy } } }).expected.approvedOpeningEvidence;
const checks = () => ({ identity: true, cast: true, causal_action: true, end_state: true, transition: true, ending: true, camera: true });
const pass = () => ({ verdicts: Object.fromEntries(Object.keys(checks()).map(category => [category, { verdict: 'passed', evidence: 'The explicitly mocked sampled pixels support this criterion.', correction: '' }])), description: 'Explicit mocked sample verdict for the contract test.' });
const failedReply = (defects, description = pass().description) => ({ verdicts: { ...pass().verdicts, ...defects }, description });

test('an advisory cinematic mismatch retains its failed verdict while only essential checks own approval and repair', () => {
  const raw = failedReply({ camera: { verdict: 'failed', evidence: 'The same-place smooth orbit departs from the proposed left pan.',
    correction: 'Use the proposed left pan while retaining all physical results.' } });
  const before = structuredClone(raw), cameraReviewPolicy = { version: 1, camera: 'advisory', reason: 'verified-automatic-camera' };
  const result = normalizeDirectorTakeInspection(raw, { cameraReviewPolicy });
  assert.equal(result.passed, true); assert.equal(result.checks.camera, false); assert.equal(result.checks.transition, true);
  assert.equal(result.requiredChecks.includes('camera'), false); assert.deepEqual(result.issues, []); assert.equal(result.repairPrompt, '');
  assert.deepEqual(result.verdicts, raw.verdicts); assert.deepEqual(result.cameraReviewPolicy, cameraReviewPolicy);
  assert.deepEqual(result.warnings, [{ code: 'camera', verdict: 'failed', message: raw.verdicts.camera.evidence,
    correction: raw.verdicts.camera.correction, source: 'sample-inspection' }]);
  assert.deepEqual(raw, before, 'the application neither edits the AI verdict nor the authored direction');
});

test('unknown or required camera authority cannot use an advisory result and malformed policy stays strict', () => {
  const raw = failedReply({ camera: { verdict: 'uncertain', evidence: 'The required static view cannot be established.', correction: 'Show the specified static view.' } });
  for (const cameraReviewPolicy of [undefined, { camera: 'advisory' }, { version: 0, camera: 'advisory' }, { version: 1, camera: 'required', reason: 'human-camera' }]) {
    const result = normalizeDirectorTakeInspection(raw, { cameraReviewPolicy });
    assert.equal(result.passed, false); assert.equal(result.checks.camera, false); assert.equal(result.checks.transition, true);
    assert.equal(result.requiredChecks.includes('camera'), true); assert.deepEqual(result.warnings, []);
    assert.equal(result.issues[0].code, 'camera'); assert.equal(result.repairPrompt, raw.verdicts.camera.correction);
  }
});

test('advisory cinematography never waives wrong action, reset, teleport, identity, custody or physical ending findings', () => {
  const cameraReviewPolicy = { version: 1, camera: 'advisory', reason: 'verified-automatic-camera' };
  for (const [category, evidence] of [
    ['identity', 'The recurring actor changes into a different person.'], ['cast', 'An unintended distinct second person appears.'],
    ['causal_action', 'The already completed note pickup repeats from its initial state.'],
    ['transition', 'The subject teleports from the room into an unrelated outdoor place.'],
    ['end_state', 'The required note remains held instead of being placed on the table.'],
    ['ending', 'The final physical story result is missing.'],
  ]) {
    const raw = failedReply({ [category]: { verdict: 'failed', evidence, correction: 'Restore the required physical result without resetting the event.' },
      camera: { verdict: 'uncertain', evidence: 'The proposed camera refinement is not established.', correction: 'Use the proposed camera refinement.' } });
    const result = normalizeDirectorTakeInspection(raw, { cameraReviewPolicy });
    assert.equal(result.passed, false, category); assert.equal(result.checks[category], false); assert.equal(result.checks.camera, false);
    assert.deepEqual(result.issues.map(issue => issue.code), [category]); assert.equal(result.warnings.length, 1);
    assert.equal(result.repairPrompt, raw.verdicts[category].correction); assert.equal(result.verdicts.camera.verdict, 'uncertain');
  }
});
const boundaryObservation = () => ({ first: { subjectCount: 1, framing: 'waist-up', bodyRegions: { head: 'visible', shoulders: 'visible', torso: 'visible', hands: 'visible', hips: 'visible', legs: 'outside-frame', feet: 'outside-frame' }, facts: 'Clara holds the folded note in her visible hands by the table.' },
  last: { subjectCount: 1, framing: 'waist-up', bodyRegions: { head: 'visible', shoulders: 'visible', torso: 'visible', hands: 'visible', hips: 'visible', legs: 'outside-frame', feet: 'outside-frame' }, facts: 'Clara stands by the table with her visible hands above the note resting on the tabletop.' }, framingChange: 'unchanged', evidence: 'The window, table and subject have the same scale and framing in both frames.' });
const boundaryPass = () => Object.fromEntries(['camera', 'requiredEndVisibility', 'endState'].map(name => [name, { verdict: 'passed', evidence: 'The isolated mocked boundary evidence supports this current-shot check.', correction: '', ...(name === 'requiredEndVisibility' ? { requiredBodyRegions: ['hands'] } : {}) }]));
const semanticPass = finalShot => Object.fromEntries(['causal_action', 'transition', ...(finalShot ? ['ending'] : [])].map(category => [category, {
  verdict: 'passed', evidence: 'The explicitly mocked source and C1 to C6 relation evidence establish this current-shot result.', correction: '',
}]));
const sourceCoveragePass = schema => schema.properties.cueExecutions.items.oneOf[0].properties.cueIndex.enum.map(cueIndex => ({
  cueIndex, verdict: 'passed', evidence: 'The explicitly mocked current cue is supported by the frozen sampled frame facts.',
  correction: '', frameIndices: [0], pairIndices: [],
}));
const executionRow = row => directorSourceExecutionFixture({ cueIndex: row.cueIndex, verdict: row.verdict, correction: row.correction,
  expectedVisualResult: 'The mocked source specifies the visible current action and result.', observedVisualResult: row.evidence,
  frameIndices: row.frameIndices, pairIndices: row.pairIndices });
const planExecutionReply = (input, select = () => null) => ({ requirementExecutions: Object.fromEntries(input.requirements.map(item => {
  const defect = select(item), { cueIndex, ...row } = executionRow({ cueIndex: item.requirementIndex,
    verdict: defect?.verdict || 'passed', correction: defect?.correction || '',
    evidence: defect?.evidence || 'The explicitly mocked actual relation supports this complete approved item.',
    frameIndices: [item.temporalEvidence.directFrameIndices[0]], pairIndices: [] });
  const { frameIndices, ...native } = row;
  return [`requirement_${item.requirementIndex}`, { ...native, ...Object.fromEntries(['evidenceRefs', 'beforeEvidence', 'afterEvidence'].map(key => [key, row[key].map(ref => String(ref.frameIndex) + ref.factIndex)])), contextEvidenceRefs: [], contextPairIndices: [] }];
})) });

test('reviewed timed execution remains an independent hard gate when aggregate source and endpoint judgments pass', async () => {
  const f = automaticShot(await fixture(), 'Keep all approved current action and physical results.');
  bindReviewedProductionFixture(f.project, { reviewer: f.reviewModel }); approvedOpening(f);
  f.controls.planExecution = (args, input) => planExecutionReply(input, item => ({
    verdict: item.kind === 'endpoint' ? 'failed' : 'passed',
    evidence: item.kind === 'endpoint' ? 'The actual final contact relation contradicts the approved resulting condition.' : 'The mocked actual relation supports this complete approved item.',
    correction: item.kind === 'endpoint' ? 'Depict the approved resulting contact relation in the last displayed frame.' : '',
  }));
  const before = structuredClone(f.project), result = await f.inspector.inspect({ ...f, previousTake: undefined });
  assert.equal(result.verdicts.end_state.verdict, 'passed', 'aggregate boundary pass is retained as an independent judgment');
  assert.equal(result.verdicts.planExecution.verdict, 'failed'); assert.equal(result.checks.planExecution, false);
  assert.equal(result.passed, false); assert.equal(result.visualQualityPassed, false);
  assert.equal(result.requiredChecks.includes('planExecution'), true); assert.equal(result.completeSourceVerified, false);
  assert.equal(result.issues.some(issue => issue.code === 'planExecution' && issue.path === 'shot.endState'), true);
  assert.match(result.repairPrompt, /approved resulting contact relation/);
  assert.ok(result.boundaryInspection.reviewedPlanExecution.batches.length >= 1);
  assert.equal(result.boundaryInspection.reviewedPlanExecution.coverage.length, result.boundaryInspection.reviewedPlanExecution.requirements.length);
  assert.deepEqual(f.project, before, 'take verification never edits the approved Story/Plan to adopt footage');
});
async function fixture() {
  const colored = await Promise.all(['#cd4020', '#30a050', '#4050bf', '#e0b840', '#30a0bf', '#9c60c0'].map(background => sharp({ create: { width: 36, height: 54, channels: 3, background } }).png().toBuffer()));
  const original = { id: 'first', beatId: 'find', characterIds: ['clara'], locationId: 'room', startState: 'Clara approaches dog.', action: 'Clara uncovers a folded note.', endState: 'Clara holds the folded note.', continuity: { groupId: 'group', start: { actors: [], props: [] }, end: { actors: [], props: [] } } };
  const shot = { id: 'second', beatId: 'read', characterIds: ['clara'], locationId: 'room', startState: 'Clara holds the folded note.', action: 'Clara opens and reads the note once.', endState: 'Clara sets the read note on the table.', connection: 'continue', camera: { shotSize: 'medium', angle: 'eye-level', movement: 'static' }, continuity: { groupId: 'group', start: { actors: [], props: [] }, end: { actors: [], props: [] } }, generatedReferenceIds: ['film_clara', 'film_room', 'film_opening'] };
  const project = { environmentId: 'author', modelId: 'writer', analysisModelId: 'analyst', style: 'Naturalistic', story: { endingPrompt: 'Clara sets the read note on the table.', characters: [{ id: 'clara', name: 'Clara', appearance: 'Short wavy bob, gray ribbed pullover' }], locations: [{ id: 'room', name: 'Room', description: 'Table on the right, window on the left' }], continuity: { groups: [{ id: 'group', layout: 'Window left, table right', axis: 'Left to right', cameraSide: 'Near side', props: [{ id: 'note', description: 'Folded cream note' }] }] }, beats: [{ id: 'find', cause: 'Dog wears sweater', result: 'Clara holds folded note' }, { id: 'read', description: 'Open and read note', cause: 'Clara has folded note', result: 'Note read once and set down' }] }, plan: { shots: [original, shot] }, execution: { executionEnvironmentId: 'native' }, materials: { artifacts: [
    { id: 'film_clara', kind: 'character', entityId: 'clara', sourceId: 'image_clara', environmentId: 'author' }, { id: 'film_room', kind: 'location', entityId: 'room', sourceId: 'image_room', environmentId: 'author' }, { id: 'film_opening', kind: 'opening', shotId: 'second', sourceId: 'image_opening', environmentId: 'author' },
  ] } };
  const take = { status: 'complete', source: { kind: 'job', promptId: 'native_current', fileIndex: 2, environmentId: 'native' }, trimStart: .25, trimEnd: 8.77 };
  const previousTake = { status: 'complete', source: { kind: 'job', promptId: 'native_previous', fileIndex: 0, environmentId: 'old_native' }, trimStart: 0, trimEnd: 7.01 };
  const model = { id: 'analyst', name: '16K vision analyst', installed: true, vision: { installed: true }, context: 16384 };
  const reviewModel = { id: 'writer', name: '16K selected screenplay reviewer', installed: true, context: 16384 };
  const state = { runtime: { ready: true, runtime: { installed: true }, models: [model, reviewModel] } }, calls = [], modalityCalls = [], executionCalls = [], probes = [], frames = [], sources = [], controls = { swapped: false, mismatch: false, provider: () => pass(), observe: () => boundaryObservation(), judge: () => boundaryPass(), semantic: null, visualResult: null };
  const probeTake = async (environmentId, value) => {
    probes.push({ environmentId, ...value }); const previous = value.source.promptId === 'native_previous', revision = hash(previous ? 'previous original media' : controls.swapped ? 'replacement media' : 'current original media');
    assert.equal(environmentId, previous ? 'old_native' : 'native'); if (value.sourceRevision && value.sourceRevision !== revision) throw Object.assign(new Error('Owned source revision changed'), { statusCode: 409, code: 'director_take_inspection_source_changed' });
    return { duration: previous ? 14 : 12, fps: 24, width: controls.invalidProbe ? -1 : 512, height: 768, revision };
  };
  const inspector = createDirectorTakeInspector({ runtime: { async generate(args) {
    // The source-only prepass has its own request log. Existing calls is the
    // media-inspection request log, preserving tests of exact pixel evidence.
    if (args.schema.properties.sourceModalities) {
      modalityCalls.push(args); if (modalityCalls.length === 1) assert.equal(frames.length, 0);
      const input = parseTransport(args.messages[1].content);
      return controls.modalities ? controls.modalities(input) : { sourceModalities: input.cues.map(cue => ({ cueIndex: cue.cueIndex,
        modality: 'visual' })) };
    }
    if (args.schema.properties.cueExecutions || args.schema.properties.requirementExecutions) {
      executionCalls.push(args);
      const input = parseTransport(args.messages[1].content);
      if (input.scope === 'approved-timed-plan-visual-execution') {
        if (controls.planExecution) return controls.planExecution(args, input);
        return planExecutionReply(input);
      }
      if (controls.execution) return controls.execution(args);
      const rows = controls.coverage ? await controls.coverage(args) : sourceCoveragePass(args.schema);
      return { cueExecutions: rows.map(executionRow) };
    }
    calls.push(args);
    assert.equal(args.samplingProfile, 'grounded', 'Every fresh blind observation, take verdict and source/boundary review uses grounded sampling.');
    if (args.schema === directorTakeBoundaryObservationSchema) return controls.observe(args);
    if (args.schema === directorTakeFramePairObservationSchema) return directorTypedPairFixture(await controls.observe(args));
    if (args.schema.properties.sourceSemantics) {
      const value = await controls.judge(args);
      if (!value?.camera) return value;
      // Explicit data-only replies for the server-bound timed endpoint schema.
      // The referenced actual synthetic facts still own every negative test.
      if (args.schema.$defs.endpointVerdict && !controls.exactEndpointResponse) {
        value.requiredEndVisibility.requiredBodyRegions = [];
        for (const name of ['requiredEndVisibility', 'endState']) value[name].evidenceRefs = [{ frameIndex: 5, factIndex: 2 }];
      }
      const semantics = controls.semantic ? await controls.semantic(args) : Object.fromEntries(Object.keys(args.schema.properties.sourceSemantics.properties).map(key => [key, structuredClone(controls.visualResult.verdicts[key])]));
      if (!controls.semantic && value.endState.verdict === 'passed' && controls.visualResult.verdicts.end_state.verdict !== 'passed') value.endState = structuredClone(controls.visualResult.verdicts.end_state);
      if (args.schema.$defs.endpointVerdict && !controls.exactEndpointResponse && !value.endState.evidenceRefs)
        value.endState.evidenceRefs = [{ frameIndex: 5, factIndex: 2 }];
      return { ...value, sourceSemantics: semantics };
    }
    if (args.schema === directorTakeBoundaryJudgmentSchema) return controls.judge(args);
    const raw = await controls.provider(args);
    controls.visualResult = structuredClone(raw);
    if (!controls.exactResponse && !args.schema.properties.verdicts.properties.ending && raw?.verdicts) { const scoped = structuredClone(raw); delete scoped.verdicts.ending; return scoped; }
    return raw;
  } }, modelState: async () => structuredClone(state), probeTake,
    extractFrame: async (environmentId, value) => { frames.push({ environmentId, ...value }); const previous = value.source.promptId === 'native_previous', index = previous ? 5 : (frames.filter(frame => frame.source.promptId === 'native_current').length - 1) % 6;
      assert.equal(value.sourceRevision, hash(previous ? 'previous original media' : 'current original media')); return { dataUrl: 'data:image/png;base64,' + colored[index].toString('base64'), time: value.time + (controls.mismatch ? .5 : 0) }; },
    readSourceImage: async (environmentId, sourceId) => { sources.push({ environmentId, sourceId }); assert.equal(environmentId, 'author'); return { buffer: sourceId === 'image_clara' ? colored[0] : colored[2] }; },
  });
  return { inspector, project, shot, take, previousTake, calls, modalityCalls, executionCalls, probes, frames, sources, controls, model, reviewModel, state, colored };
}

function automaticShot(f, humanDirection = '', { empty = false, props = [], cameraCast, cameraProps, sourceAction } = {}) {
  const { project, shot } = f, action = sourceAction || (empty ? 'The camera pans across the room. Daylight illuminates the empty table and doorway.' : 'The camera pans across the room. Clara stands with her hands at her sides.');
  const actor = { presence: 'in-scene', position: 'beside the window', facing: 'toward the doorway', travel: 'still', pose: 'standing with hands at sides' };
  const input = { duration: 10, characterIds: empty ? [] : ['clara'], locationId: 'room', newSet: true,
    startingState: { actors: [], props: props.map(prop => ({ id: prop.id, ...prop.initialState })) }, dialogue: [], sourceAction: action, sourcePassage: action,
    sourceCues: directorNarrativeSourceCues({ version: 1, source: 'current-screenplay-passage', actionOwned: true, actionText: action }) };
  const raw = { connection: 'cut', openingPlacements: empty ? {} : { clara: actor }, dialogueWindows: {}, sourceWindows: { '0': 0, '1': 0 },
    windows: [0, 1, 2, 3].map(index => ({ actors: empty ? {} : { clara: { performance: 'Waits by the window with hands at sides.', placementChanges: { ...actor } } },
      propChanges: {}, camera: { shotSize: 'medium', angle: 'eye-level', movement: 'pan-left', focusEntityId: cameraCast ? cameraCast[index][0] || 'room' : empty ? 'room' : 'clara', framedActorIds: cameraCast ? cameraCast[index] : empty ? [] : ['clara'],
        endPicture: 'scene', viewInstruction: 'Reveal the room while the same actor waits.' }, sound: { ambience: 'Quiet room tone', effects: '', music: '' } })) };
  const directed = normalizeDirectorShotTimeline(raw, input);
  // These legacy-scheduler fixtures predate physicalSchedule's crop output.
  // Declare their tested normalized camera crop explicitly; do not pretend
  // the legacy raw model schema selected objects or infer all scene props.
  if (cameraProps) {
    for (const segment of directed.timeline.segments) segment.camera.framedPropIds = [...cameraProps];
    const { timelineDigest, ...timeline } = directed.timeline;
    directed.timeline.timelineDigest = hash(JSON.stringify(timeline));
  }
  Object.assign(project, { language: 'English', spokenLanguage: 'English', targetSeconds: 10, idea: humanDirection, script: '', references: [], comments: [] });
  Object.assign(shot, { action, characterIds: input.characterIds, duration: 10, connection: directed.connection, timeline: directed.timeline, camera: directed.camera,
    dialogue: [], sound: directed.sound, continuity: { groupId: 'group', ...directed.continuity, transitionReason: '' } });
  shot.timeline.firstPicture = { version: 1, text: empty || cameraCast?.[0]?.length === 0
    ? 'A daylight room with an empty table and doorway, without a visible living figure.'
    : 'A daylight room with Clara standing near the doorway, her empty hands at her sides.' };
  const { timelineDigest, ...timelineBody } = shot.timeline;
  shot.timeline.timelineDigest = hash(JSON.stringify(timelineBody));
  shot.startState = directorContinuityStateText(shot.continuity.start); shot.endState = directorContinuityStateText(shot.continuity.end);
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  Object.assign(project.story, { id: 'story', status: 'confirmed', pipeline: 'narrative-first-v1', script: action,
    title: 'The waiting room', synopsis: 'Clara waits in one room.', bible: 'Keep Clara and the same room.', endingPrompt: 'Clara waits with her hands at her sides.',
    beats: [{ id: shot.beatId, description: action, characterIds: shot.characterIds, locationId: 'room', dialogue: [] }] });
  project.story.continuity.groups[0].props = props;
  project.story.storyboard = { generatedEvents: structuredClone(project.story.beats), sourceRanges: [{ eventId: shot.beatId, shotId: shot.id,
    mode: 'temporal-source-coverage', startOffset: 0, endOffset: action.length, sourceText: action }] };
  project.story.generatedSource = { version: 1, scriptDigest: directorGeneratedStoryScriptDigest(action), inputAuthorityDigest: directorGeneratedStoryInputAuthorityDigest(project) };
  project.story.fingerprint = directorStoryFingerprint(project.story);
  shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: directorTimelineAuthorityDigest(project, shot) });
  shot.prompt = directorStructuredShotPrompt(shot, project.story, { audioEnabled: true }); shot.promptProvenance = directorPromptProvenance('', shot.prompt);
  shot.cameraAuthority = directorAutomaticCameraAuthority(project, shot);
  project.plan = { storyId: project.story.id, storyFingerprint: project.story.fingerprint, shots: [shot] };
  return f;
}

function openingSourceAuthority(f) {
  const { project, shot } = f;
  return { projectId: project.id || '', shotId: shot.id, ...directorOpeningRequirementContext(project, shot),
    start: shot.continuity.start, visibleActorIds: directorOpeningCharacterIds(project, shot),
    actorLabels: shot.continuity.start.actors.map(actor => {
      const { id, name } = project.story.characters.find(character => character.id === actor.id);
      return { id, name };
    }) };
}
function approvedOpening(f) {
  const { project, shot } = f, artifact = project.materials.artifacts.find(item => item.kind === 'opening');
  const observation = { ...boundaryObservation().first, label: 'CANDIDATE', time: 0,
    facts: 'Clara stands near the right doorway, facing camera left, with both hands visible at her sides.' };
  const actorStates = [{ id: 'clara', verdict: 'matches', evidence: observation.facts,
    reason: 'Explicit synthetic source comparison; no native quality approval.' }], propStates = [];
  const independentCandidateInventory = { items: [
    { category: 'scene-setting', kind: 'room with a doorway', region: 'the whole visible room', visibility: 'visible', facts: 'A room has a doorway on the right and a window on the left.' },
    { category: 'image-appearance', kind: 'natural photographic daylight', region: 'throughout the image', visibility: 'visible', facts: 'The image has neutral natural daylight and photographic texture.' },
    { category: 'living-figure', kind: 'standing woman', region: 'near the right doorway', visibility: 'visible', facts: observation.facts },
  ], limitations: '' };
  const sceneStates = ['setting', 'appearance'].map((aspect, index) => ({ aspect, verdict: 'matches', reason: 'The independent visible inventory supports this opening aspect.', evidence: independentCandidateInventory.items[index].facts }));
  const binding = index => ({ inventoryItemIndices: [index], observedFacts: [structuredClone(independentCandidateInventory.items[index])] });
  const evidenceBindings = { clara: binding(2), 'scene:setting': binding(0), 'scene:appearance': binding(1) };
  const evidence = { version: 3, requirementFingerprint: directorOpeningRequirementFingerprint(project, shot),
    policy: directorOpeningRequirementPolicy(project, shot), sourceId: artifact.sourceId, sourceHash: hash(f.colored[2]),
    observation, actorStates, propStates, independentCandidateInventory, sceneStates, evidenceBindings };
  bindDirectorOpeningProofFixture(project, shot, evidence, { authority: openingSourceAuthority(f) });
  const model = structuredClone(evidence.actualComparison.model);
  artifact.fingerprint = 'owned_current_opening_task';
  artifact.inspection = { passed: true, inspectionVersion: DIRECTOR_OPENING_INSPECTION_VERSION, taskFingerprint: artifact.fingerprint,
    sourceId: artifact.sourceId, sourceHash: evidence.sourceHash, model,
    openingStateGate: { expectedMatch: true, sourceId: artifact.sourceId, sourceHash: evidence.sourceHash,
      observation: { frames: [structuredClone(observation)] }, actorStates: structuredClone(actorStates), propStates: [],
      sceneStates: structuredClone(sceneStates), evidenceBindings: structuredClone(evidenceBindings), independentCandidateInventory: structuredClone(independentCandidateInventory),
      model: { ...model, role: 'image-analyst' }, actualComparison: structuredClone(evidence.actualComparison),
      authority: openingSourceAuthority(f), sourceBinding: structuredClone(evidence.sourceBinding),
      intentReview: structuredClone(evidence.intentReview), acceptedOpeningEvidence: structuredClone(evidence) } };
  f.take.settings = { mode: 'reference', guideSourceId: artifact.sourceId };
  shot.sourceId = artifact.sourceId;
  return evidence;
}

test('an automatic all-window empty view requires only location canon while preserving its invisible physical actor and full source authority', async () => {
  const sourceAction = 'The camera pans across the empty room. Daylight illuminates the table and doorway.';
  const f = automaticShot(await fixture(), '', { cameraCast: [[], [], [], []], sourceAction });
  f.project.materials.artifacts = f.project.materials.artifacts.filter(item => item.kind !== 'character');
  f.shot.generatedReferenceIds = f.shot.generatedReferenceIds.filter(id => id !== 'film_clara');
  const empty = { subjectCount: 0, framing: 'no-subject', bodyRegions: Object.fromEntries(Object.keys(boundaryObservation().first.bodyRegions).map(region => [region, 'no-subject'])),
    facts: 'The same daylight room, table and doorway remain visible without any living figure.' };
  f.controls.observe = () => ({ first: empty, last: empty, framingChange: 'different-view', evidence: 'The view changes across the same empty room.' });
  f.controls.judge = () => { const value = boundaryPass(); value.requiredEndVisibility.requiredBodyRegions = []; return value; };
  f.controls.provider = args => {
    const data = parseTransport(args.messages[1].content[0].text);
    assert.deepEqual(data.canonicalReferences.map(item => [item.kind, item.entityId]), [['location', 'room']]);
    assert.deepEqual(data.expected.cast, []); assert.equal(data.expected.requiredCastCount, 0);
    assert.deepEqual(data.expected.shot.characterIds, ['clara']);
    assert.equal(data.expected.physicalRequirementAuthority.sourcePassage.sourceText, sourceAction);
    assert.equal(data.expected.physicalRequirementAuthority.currentAction, sourceAction);
    assert.equal(data.expected.stagingProposal.shot.continuity.start.actors[0].id, 'clara');
    assert.equal(data.expected.stagingProposal.shot.continuity.start.actors[0].pose, 'standing with hands at sides');
    assert.deepEqual(data.castCountLedger, { requiredIds: { union: [], start: [], end: [] }, requiredCounts: { union: 0, start: 0, end: 0 },
      observedC1ToC6: [0, 0, 0, 0, 0, 0], endpointDifferences: { start: 0, end: 0 } });
    assert.deepEqual(data.expected.boundaryRequirements.castTiming.physicalStartIds, ['clara']);
    assert.match(args.messages[0].content, /including 0 observed\/0 required/);
    assert.match(args.messages[0].content, /union comes from expected.cast, not physical scene IDs/);
    return pass();
  };
  const before = structuredClone(f.project);
  await f.inspector.preflight(f.project, 'native', { shotIds: [f.shot.id] });
  assert.equal(f.calls.length, 0); assert.equal(f.frames.length, 0); assert.equal(f.sources.length, 0);
  const result = await f.inspector.inspect({ ...f, previousTake: undefined });
  assert.equal(result.passed, true, 'explicit mock verdicts test routing, not native empty-scene quality');
  assert.deepEqual(f.sources.map(item => item.sourceId), ['image_room']); assert.equal(f.calls.length, 5);
  assert.deepEqual(f.project, before);
});

test('count-compatible empty samples never turn a raw uncertain cast judgment into approval', async () => {
  const sourceAction = 'An empty courtyard remains in steady morning light. The camera pans across its still stone floor and closed gate.';
  const human = 'Preserve this complete opening before the later visitor enters. 원문과 시간을 보존한다.';
  const f = automaticShot(await fixture(), human, { cameraCast: [[], [], [], []], sourceAction }), before = structuredClone(f.project);
  const empty = { subjectCount: 0, framing: 'no-subject', bodyRegions: Object.fromEntries(Object.keys(boundaryObservation().first.bodyRegions).map(region => [region, 'no-subject'])),
    facts: 'Morning light falls on the empty courtyard, still stone floor and closed gate; no figure is established.' };
  f.controls.observe = () => ({ first: empty, last: empty, framingChange: 'different-view', evidence: 'The courtyard view changes without an established living figure.' });
  f.controls.judge = () => { const value = boundaryPass(); value.requiredEndVisibility.requiredBodyRegions = []; return value; };
  const raw = failedReply({ cast: { verdict: 'uncertain', evidence: 'Zero figures appear in six frames; zero are required.',
    correction: 'No figure is observed and the required visible count is zero, which is count-compatible.' } });
  f.controls.provider = request => {
    const data = parseTransport(request.messages[1].content[0].text);
    assert.deepEqual(data.castCountLedger.observedC1ToC6, [0, 0, 0, 0, 0, 0]);
    assert.deepEqual(data.castCountLedger.requiredCounts, { union: 0, start: 0, end: 0 });
    assert.deepEqual(data.castCountLedger.endpointDifferences, { start: 0, end: 0 });
    assert.equal(data.expected.physicalRequirementAuthority.currentAction, sourceAction);
    assert.equal(data.expected.physicalRequirementAuthority.sourcePassage.sourceText, sourceAction);
    assert.equal(data.expected.physicalRequirementAuthority.humanDirections.idea, human);
    assert.match(request.messages[0].content, /Equal counts alone cannot fail cast or prove identity/);
    assert.match(request.messages[0].content, /actual missing, extra or unresolved figure and its C frame\(s\)/);
    assert.match(request.messages[0].content, /unknown evidence remains uncertain/);
    return structuredClone(raw);
  };
  const result = await f.inspector.inspect({ ...f, previousTake: undefined });
  assert.equal(result.passed, false); assert.equal(result.checks.cast, false);
  assert.deepEqual(result.verdicts.cast, raw.verdicts.cast);
  assert.deepEqual(result.sampleInspectionAttempts[0].raw.verdicts.cast, raw.verdicts.cast);
  assert.equal(result.sampleInspectionAttempts.length, 1); assert.equal(f.calls.length, 5);
  assert.equal(Object.hasOwn(result.reviewInputDiagnostics, 'castCountLedger'), false, 'The arithmetic summary is request-only; original observation/archive keys remain unchanged.');
  assert.deepEqual(f.project, before);
});

test('an automatic middle-window reveal still requires its canonical identity despite empty opening and ending views', async () => {
  const f = automaticShot(await fixture(), '', { cameraCast: [[], ['clara'], [], []] });
  f.controls.judge = () => { const value = boundaryPass(); value.requiredEndVisibility.requiredBodyRegions = []; return value; };
  f.project.materials.artifacts = f.project.materials.artifacts.filter(item => item.kind !== 'character');
  await assert.rejects(f.inspector.inspect({ ...f, previousTake: undefined }), { code: 'director_take_inspection_materials_required' });
  assert.equal(f.calls.length, 0);
  f.project.materials.artifacts.push({ id: 'film_clara', kind: 'character', entityId: 'clara', sourceId: 'image_clara', environmentId: 'author' });
  f.controls.provider = args => {
    const data = parseTransport(args.messages[1].content[0].text);
    assert.deepEqual(data.expected.cast.map(item => item.id), ['clara']); assert.equal(data.expected.requiredCastCount, 1);
    assert.ok(data.canonicalReferences.some(item => item.kind === 'character' && item.entityId === 'clara'));
    return pass();
  };
  await f.inspector.inspect({ ...f, previousTake: undefined });
  assert.ok(f.sources.some(item => item.sourceId === 'image_clara'));
});

test('manual story, authored prompt and stale timeline authority retain complete explicit canonical requirements', async () => {
  for (const edit of [f => f.project.story.manualStoryEdit = true, f => f.shot.prompt += ' Show Clara at the doorway.',
    f => f.shot.timeline.segments[0].camera.viewInstruction = 'A newly edited room view.']) {
    const f = automaticShot(await fixture(), '', { cameraCast: [[], [], [], []] }); edit(f);
    f.project.materials.artifacts = f.project.materials.artifacts.filter(item => item.kind !== 'character');
    await assert.rejects(f.inspector.inspect({ ...f, previousTake: undefined }), { code: 'director_take_inspection_materials_required' });
    assert.equal(f.calls.length, 0);
  }
});

test('a source-grounded first take compares its actual approved opening without imposing an invented facing or coordinate', async () => {
  const f = automaticShot(await fixture(), '손에 다른 물건을 추가하지 마세요.');
  f.project.comments = [{ text: 'Keep the source action complete.', shotId: f.shot.id }];
  f.shot.timelineProvenance = directorTimelineProvenance(f.shot, { authorityDigest: directorTimelineAuthorityDigest(f.project, f.shot) });
  f.shot.cameraAuthority = directorAutomaticCameraAuthority(f.project, f.shot);
  const evidence = approvedOpening(f), before = structuredClone(f.project);
  const { stateDigest, ...originalContinuity } = f.shot.continuity;
  f.controls.provider = request => {
    const expected = parseTransport(request.messages[1].content[0].text).expected;
    assert.equal(expected.physicalRequirementAuthority.requirementPolicy.mode, 'source-grounded-new-set');
    assert.equal(expected.physicalRequirementAuthority.sourcePassage.sourceText, f.project.story.script);
    assert.equal(expected.physicalRequirementAuthority.currentAction, f.shot.action);
    assert.equal(expected.physicalRequirementAuthority.humanDirections.idea, f.project.idea);
    assert.deepEqual(expected.physicalRequirementAuthority.humanDirections.comments, f.project.comments);
    assert.deepEqual(unpackDirectorNarrativePlanFacts(expected.approvedOpeningEvidence), visualProof(evidence));
    assert.equal(expected.stagingProposal, undefined, 'automatic staging proposals stay in diagnostics, outside the pixel comparison');
    assert.equal(unpackDirectorNarrativePlanFacts(expected.approvedOpeningEvidence).actorStates[0].evidence, evidence.actorStates[0].evidence,
      'the exact holistic observed first image owns the actual starting relationship');
    for (const key of ['startState', 'endState', 'continuity']) assert.equal(Object.hasOwn(expected.shot, key), false, key + ' cannot masquerade as required source authority');
    assert.equal(expected.endingPrompt, undefined);
    assert.equal(expected.geometry, undefined); assert.equal(expected.beat, undefined);
    assert.ok(expected.shot.timedDirection.segments.every(segment => !Object.hasOwn(segment, 'actors') && !Object.hasOwn(segment, 'propChanges')));
    assert.deepEqual(expected.shot.timedDirection.segments.map(segment => segment.sourceCues), f.shot.timeline.segments.map(segment => segment.sourceCues));
    assert.deepEqual(expected.sourceTimingAuthority, { version: 1, mode: 'source-and-human-whole-shot',
      automaticWindows: 'planning-context', shotRange: { startSeconds: 0, endSeconds: 10 } });
    assert.match(request.messages[0].content, /not a new deadline inferred from an automatic source window/);
    assert.match(request.messages[0].content, /lighting\/state proposals cannot overrule an authored change/);
    assert.match(request.messages[0].content, /Explicit timing or ordering stated in the original source or humanDirections remains required/);
    assert.match(request.messages[0].content, /those labels alone do not create a new visual costume/);
    assert.match(request.messages[0].content, /preserve their stated uncertainty/);
    assert.doesNotMatch(request.messages[0].content, /Physical state changes remain required|current START\/action\/END owns it/);
    assert.match(request.messages[0].content, /No physical quality category is advisory/);
    assert.match(request.messages[0].content, /compare the first video frame with its frozen observed posture/);
    return pass();
  };
  const result = await f.inspector.inspect({ ...f, previousTake: undefined });
  const endpoint = parseTransport(judgeCall(f).messages[1].content).currentAuthority;
  assert.deepEqual(unpackDirectorNarrativePlanFacts(endpoint.approvedOpeningEvidence), directorTakeOpeningEvidenceLanguageProjection(evidence));
  assert.deepEqual(endpoint.physicalRequirementAuthority, directorTakeSourceSemanticRequest({ scope: 'current-shot-source-chronology',
    currentAuthority: { physicalRequirementAuthority: result.physicalRequirementAuthority } }).currentAuthority.physicalRequirementAuthority);
  assert.equal(endpoint.physicalRequirementAuthority.sourcePassage.sourceText, result.physicalRequirementAuthority.sourcePassage.sourceText);
  assert.deepEqual(endpoint.physicalRequirementAuthority.humanDirections, result.physicalRequirementAuthority.humanDirections);
  const originalAuthority = result.boundaryInspection.reviewInputDiagnostics.currentAuthority;
  assert.equal(originalAuthority.stagingProposal.shot.continuity.start.actors[0].facing, 'toward the doorway');
  assert.deepEqual(originalAuthority.stagingProposal.geometry.props, f.project.story.continuity.groups[0].props);
  assert.equal(originalAuthority.stagingProposal.endingPrompt, f.project.story.endingPrompt);
  assert.deepEqual(originalAuthority.stagingProposal.shot.timedDirection.segments[0].actors, f.shot.timeline.segments[0].actors);
  assert.equal(endpoint.stagingProposal, undefined, 'the source-only writer does not reread generated physical proposals as requirements');
  assert.deepEqual(originalAuthority.stagingProposal.shot.continuity, originalContinuity);
  for (const key of ['startState', 'endState', 'continuity']) assert.equal(Object.hasOwn(endpoint.shot, key), false);
  assert.equal(originalAuthority.stagingProposal.shot.endState, f.shot.endState);
  assert.deepEqual(result.boundaryInspection.stagingProposal, originalAuthority.stagingProposal);
  assert.match(judgeCall(f).messages[0].content, /prior physical interpretations are retained separately in diagnostics/);
  assert.doesNotMatch(judgeCall(f).messages[0].content, /Full current start\/action\/end and continuity remain authority|Camera visibility never waives required actorChanges/);
  assert.deepEqual(result.approvedOpeningEvidence, evidence);
  assert.deepEqual(result.sourceHashes.opening, { sourceId: evidence.sourceId, sha256: evidence.sourceHash, requirementFingerprint: evidence.requirementFingerprint });
  assert.deepEqual(f.sources.map(source => source.sourceId), ['image_opening', 'image_clara', 'image_room', 'image_opening']);
  assert.equal(result.passed, true, 'explicit provider mocks exercise authority transport, not native video quality');
  assert.equal(f.calls.length, 5, 'existing three blind pairs plus sample and boundary judges; no new AI request');
  assert.deepEqual(result.stagingProposal.shot.continuity, originalContinuity);
  assert.ok(['identity', 'cast', 'causal_action', 'end_state', 'transition', 'ending'].every(category => result.requiredChecks.includes(category)));
  assert.deepEqual(f.project, before);
});

test('source-grounded staging cannot clear missing required source action, uncertain ending or an actual initial-image reset', async () => {
  for (const [category, evidence] of [
    ['causal_action', 'The required source action is not established by the sampled pixels.'],
    ['end_state', 'The required source ending posture cannot be seen.'],
    ['transition', 'The first video sample contradicts the exact approved starting image.'],
  ]) {
    const f = automaticShot(await fixture()); approvedOpening(f);
    const negative = { verdict: 'uncertain', evidence, correction: 'Show the required source result and preserve the actual approved opening.' };
    f.controls.provider = () => failedReply({ [category]: negative });
    const result = await f.inspector.inspect({ ...f, previousTake: undefined });
    assert.equal(result.passed, false, category); assert.equal(result.checks[category], false); assert.deepEqual(result.verdicts[category], negative);
    assert.deepEqual(result.issues.map(issue => issue.code), category === 'end_state' ? ['end_state', 'ending'] : [category]); assert.equal(result.repairPrompt, negative.correction);
    assert.equal(f.calls.length, 5, 'a valid negative is retained without an optimistic retry');
  }
  const f = automaticShot(await fixture()); approvedOpening(f);
  f.controls.judge = () => ({ ...boundaryPass(), requiredEndVisibility: { verdict: 'uncertain',
    evidence: 'The explicitly required hands-at-sides result is outside the final picture.', correction: 'Visibly establish the source-required hands at the sides.', requiredBodyRegions: ['hands'] } });
  const result = await f.inspector.inspect({ ...f, previousTake: undefined });
  assert.equal(result.passed, false); assert.equal(result.checks.end_state, false);
  assert.equal(result.boundaryInspection.verdicts.requiredEndVisibility.verdict, 'uncertain');
  assert.match(result.repairPrompt, /source-required hands/); assert.equal(f.calls.length, 5);
});

test('a selected wrong, failed, old or edited opening receipt cannot provide first-video authority', async () => {
  const changes = [
    f => { f.take.settings.guideSourceId = 'another_unapproved_image'; },
    f => { f.project.materials.artifacts.find(item => item.kind === 'opening').inspection.passed = false; },
    f => { f.project.materials.artifacts.find(item => item.kind === 'opening').inspection.inspectionVersion--; },
    f => { f.project.comments.push({ shotId: f.shot.id, text: 'Face the opposite way at the start.' }); },
    f => { f.project.materials.artifacts.find(item => item.kind === 'opening').inspection.openingStateGate.acceptedOpeningEvidence.actorStates[0].evidence = 'forged replacement'; },
    f => { const gate = f.project.materials.artifacts.find(item => item.kind === 'opening').inspection.openingStateGate;
      delete gate.actualComparison; delete gate.acceptedOpeningEvidence.actualComparison; },
    f => { const gate = f.project.materials.artifacts.find(item => item.kind === 'opening').inspection.openingStateGate;
      gate.actualComparison.model.id = gate.acceptedOpeningEvidence.actualComparison.model.id = f.reviewModel.id; },
    f => { const gate = f.project.materials.artifacts.find(item => item.kind === 'opening').inspection.openingStateGate;
      gate.actualComparison.sourceHash = gate.acceptedOpeningEvidence.actualComparison.sourceHash = hash('unobserved candidate'); },
    f => { const gate = f.project.materials.artifacts.find(item => item.kind === 'opening').inspection.openingStateGate;
      gate.sourceBinding.targetDigest = gate.acceptedOpeningEvidence.sourceBinding.targetDigest = hash('other source target'); },
    f => { f.project.materials.artifacts.find(item => item.kind === 'opening').inspection.openingStateGate.authority.humanDirections.idea += ' Changed full human authority.'; },
    f => { const gate = f.project.materials.artifacts.find(item => item.kind === 'opening').inspection.openingStateGate;
      delete gate.intentReview; delete gate.acceptedOpeningEvidence.intentReview; },
    f => { const gate = f.project.materials.artifacts.find(item => item.kind === 'opening').inspection.openingStateGate;
      gate.intentReview.passed = gate.acceptedOpeningEvidence.intentReview.passed = false; },
  ];
  for (const change of changes) {
    const f = automaticShot(await fixture()); approvedOpening(f); change(f);
    await assert.rejects(f.inspector.inspect({ ...f, previousTake: undefined }), { code: 'director_take_inspection_opening_unverified', statusCode: 409 });
    assert.equal(f.calls.length, 0); assert.equal(f.probes.length, 0); assert.equal(f.frames.length, 0); assert.equal(f.sources.length, 0);
  }
});

test('approved opening bytes are checked before and after video QA and cannot silently change', async () => {
  const before = automaticShot(await fixture()); approvedOpening(before);
  before.project.materials.artifacts.find(item => item.kind === 'opening').inspection.sourceHash = hash('other bytes');
  const gate = before.project.materials.artifacts.find(item => item.kind === 'opening').inspection.openingStateGate;
  gate.sourceHash = gate.acceptedOpeningEvidence.sourceHash = hash('other bytes');
  gate.actualComparison.sourceHash = gate.acceptedOpeningEvidence.actualComparison.sourceHash = hash('other bytes');
  bindDirectorOpeningProofFixture(before.project, before.shot, gate.acceptedOpeningEvidence, { authority: gate.authority });
  gate.intentReview = structuredClone(gate.acceptedOpeningEvidence.intentReview);
  await assert.rejects(before.inspector.inspect({ ...before, previousTake: undefined }), { code: 'director_take_inspection_source_changed', statusCode: 409 });
  assert.equal(before.calls.length, 0); assert.equal(before.probes.length, 0);

  const after = automaticShot(await fixture()); approvedOpening(after);
  after.controls.provider = () => { after.colored[2] = after.colored[1]; return pass(); };
  await assert.rejects(after.inspector.inspect({ ...after, previousTake: undefined }), { code: 'director_take_inspection_source_changed', statusCode: 409 });
  assert.equal(after.calls.length, 5, 'no new AI pass is requested after source mutation');
});

test('manual and inherited same-set authority remain strict and a standalone boundary cannot accept forged opening evidence', async () => {
  const automatic = automaticShot(await fixture()), unknown = structuredClone(automatic.shot);
  unknown.prompt += '\nHuman override: keep the exact initial facing.';
  assert.equal(directorTakeBoundaryAuthority(automatic.project, unknown).physicalRequirementAuthority.requirementPolicy.mode, 'planned-contract-required');
  const inherited = automaticShot(await fixture());
  inherited.project.plan.shots.unshift({ ...structuredClone(inherited.shot), id: 'approved_previous' });
  const authority = directorTakeBoundaryAuthority(inherited.project, inherited.shot);
  assert.equal(authority.physicalRequirementAuthority.requirementPolicy.mode, 'continuity-locked');
  assert.equal(authority.boundaryRequirements.changeAuthority, undefined);
  assert.equal(authority.stagingProposal, undefined); assert.deepEqual(authority.shot.continuity, { groupId: inherited.shot.continuity.groupId, start: inherited.shot.continuity.start, end: inherited.shot.continuity.end, transitionReason: inherited.shot.continuity.transitionReason });
  await assert.rejects(inherited.inspector.inspect({ ...inherited, previousTake: undefined }), { code: 'director_take_inspection_previous_required' });

  const f = automaticShot(await fixture()), evidence = approvedOpening(f); evidence.actorStates[0].evidence = 'forged replacement';
  let calls = 0;
  await assert.rejects(inspectDirectorTakeBoundary({ runtime: { generate() { calls++; throw new Error('Must not call'); } }, model: f.model,
    project: f.project, shot: f.shot, firstImage: { buffer: f.colored[0], time: 0 }, lastImage: { buffer: f.colored[5], time: 9 },
    approvedOpeningEvidence: evidence }), { code: 'director_take_boundary_source_invalid', statusCode: 409 });
  assert.equal(calls, 0);
});

test('an actual approved preceding endpoint stays a hard continuity requirement under the common physical policy', async () => {
  const f = automaticShot(await fixture());
  f.project.plan.shots.unshift({ ...structuredClone(f.shot), id: 'approved_previous' });
  const negative = { verdict: 'failed', evidence: 'The actor resets from the actual preceding displayed endpoint.',
    correction: 'Continue from the exact actual preceding endpoint without resetting the actor.' };
  f.controls.provider = () => failedReply({ transition: negative });
  const result = await f.inspector.inspect(f), expected = parseTransport(qaCalls(f)[0].messages[1].content[0].text).expected;
  assert.equal(expected.physicalRequirementAuthority.requirementPolicy.mode, 'continuity-locked');
  assert.equal(expected.approvedOpeningEvidence, undefined);
  assert.equal(result.passed, false); assert.equal(result.checks.transition, false); assert.deepEqual(result.verdicts.transition, negative);
  assert.equal(result.previousEndpointTime, 7); assert.equal(result.sourceHashes.previousRevision, hash('previous original media'));
  assert.equal(f.frames.at(-1).environmentId, 'old_native'); assert.equal(f.frames.at(-1).time, 7);
  assert.equal(f.calls.length, 5); assert.equal(result.repairPrompt, negative.correction);
});

test('first-image evidence is fully budgeted before native admission without preparing media or inventing approval', async () => {
  const f = automaticShot(await fixture());
  await f.inspector.preflight(f.project, 'native');
  assert.equal(f.calls.length, 0); assert.equal(f.probes.length, 0); assert.equal(f.frames.length, 0); assert.equal(f.sources.length, 0);
  const evidence = approvedOpening(f);
  await f.inspector.preflight(f.project, 'native');
  assert.equal(f.calls.length, 0); assert.equal(f.sources.length, 0); assert.deepEqual(f.project.materials.artifacts.find(item => item.kind === 'opening').inspection.openingStateGate.acceptedOpeningEvidence, evidence);
});

test('staged admission budgets current source before preparation and rechecks complete actual opening proof without inference', async () => {
  const f = automaticShot(await fixture(), 'Keep the complete authored instruction.  원문 그대로\n마지막 문장까지 보존한다.');
  const before = structuredClone(f.project), options = { shotIds: [f.shot.id] };
  const minimumContext = async required => {
    let low = 1, high = 16384;
    while (low < high) {
      f.reviewModel.context = Math.floor((low + high) / 2);
      try { await f.inspector.preflight(f.project, 'native', { ...options, requirePreparedOpening: required }); high = f.reviewModel.context; }
      catch (error) { assert.equal(error.code, 'director_take_inspection_context_too_large'); low = f.reviewModel.context + 1; }
    }
    f.reviewModel.context = low; return low;
  };
  await f.inspector.preflight(f.project, 'native', options);
  assert.deepEqual(f.project, before, 'Current admission keeps every full source/human fact without installing a future proof.');
  await assert.rejects(f.inspector.preflight(f.project, 'native', { ...options, requirePreparedOpening: true }),
    { code: 'director_take_inspection_opening_unverified', statusCode: 409 });
  const evidence = approvedOpening(f), prepared = structuredClone(f.project), actualBudget = await minimumContext(true);
  assert.ok(actualBudget < 16384, 'The complete fixture proof fits, with an independently measured exact boundary.');
  f.reviewModel.context = actualBudget - 1;
  for (const requirePreparedOpening of [false, true]) await assert.rejects(f.inspector.preflight(f.project, 'native', { ...options, requirePreparedOpening }),
    { code: 'director_take_inspection_context_too_large', statusCode: 413 }, 'Existing actual proof is measured even during initial admission.');
  f.reviewModel.context = actualBudget;
  await f.inspector.preflight(f.project, 'native', { ...options, requirePreparedOpening: true });
  assert.deepEqual(f.project, prepared); assert.deepEqual(directorTakeOpeningEvidenceReservation(f.project, f.shot), evidence);
  assert.equal(f.calls.length, 0); assert.equal(f.probes.length, 0); assert.equal(f.frames.length, 0); assert.equal(f.sources.length, 0);
});

test('full v3 evidence reservation keeps independent maximum items and exact bound clones at 16K for an empty four-prop opening', async () => {
  const props = ['table', 'lamp', 'book', 'vase'].map(id => ({ id, description: 'The visible ' + id,
    initialState: { exists: true, ownerId: '', location: 'in the room', visibility: 'visible' } }));
  const f = automaticShot(await fixture(), '', { empty: true, props, cameraProps: props.map(prop => prop.id) }), before = structuredClone(f.project);
  const evidence = directorTakeOpeningEvidenceReservation(f.project, f.shot);
  assert.equal(evidence.version, 3); assert.equal(evidence.actorStates.length, 0); assert.equal(evidence.propStates.length, 4);
  assert.deepEqual(evidence.sourceBinding, directorOpeningSourceBinding(f.project, f.shot));
  assert.equal(directorOpeningSourceBindingCurrent(f.project, f.shot, evidence.sourceBinding, openingSourceAuthority(f)), true);
  assert.equal(evidence.independentCandidateInventory.items.length, 16, 'reserve the primary eight plus the optional independent clarification eight');
  assert.equal(evidence.independentCandidateInventory.limitations.length, 321);
  assert.equal(new Set(evidence.independentCandidateInventory.items.map(item => item.facts)).size, 16, 'unrelated observed facts cannot gain fictitious duplicate savings');
  for (const item of evidence.independentCandidateInventory.items) {
    assert.equal(item.kind.length, 64); assert.equal(item.region.length, 48); assert.equal(item.facts.length, 160);
  }
  assert.equal(evidence.observation.facts.length, 700);
  assert.deepEqual(evidence.sceneStates.map(row => row.aspect), ['setting', 'appearance']);
  for (const row of evidence.sceneStates) {
    assert.equal(row.reason.length, 200);
    const binding = evidence.evidenceBindings['scene:' + row.aspect];
    assert.equal(row.evidence, binding.observedFacts.map(item => item.facts).join('\n'));
  }
  for (const binding of Object.values(evidence.evidenceBindings)) {
    assert.equal(binding.inventoryItemIndices.length, 8);
    assert.deepEqual(binding.observedFacts, binding.inventoryItemIndices.map(index => evidence.independentCandidateInventory.items[index]));
  }
  for (const row of evidence.propStates) { assert.equal(row.evidence.length, 240); assert.equal(row.reason.length, 200); }
  const request = { scope: 'current-shot-source-chronology', currentAuthority: { approvedOpeningEvidence: evidence,
    currentSource: f.shot.action, physicalStart: f.shot.continuity.start }, correction: 'Preserve the complete current source.' };
  const packed = directorTakeRequestTransport(request);
  assert.equal(packed.packing, 'director-exact-strings-v1'); assert.deepEqual(unpackDirectorNarrativePlanFacts(packed),
    { ...request, currentAuthority: { ...request.currentAuthority, approvedOpeningEvidence: directorTakeOpeningEvidenceLanguageProjection(evidence) } });
  assert.ok(JSON.stringify(packed).length < JSON.stringify(request).length);
  await f.inspector.preflight(f.project, 'native');
  assert.equal(f.model.context, 16384); assert.equal(f.reviewModel.context, 16384);
  assert.equal(f.calls.length, 0); assert.equal(f.probes.length, 0); assert.equal(f.frames.length, 0); assert.equal(f.sources.length, 0);
  assert.deepEqual(f.project, before, 'a size reservation cannot install an invented approval or mutate authored data');
});

test('future opening proof reserves complete holistic observations and admits only its complete language size', async () => {
  const f = automaticShot(await fixture()), before = structuredClone(f.project);
  const evidence = directorTakeOpeningEvidenceReservation(f.project, f.shot), actor = evidence.actorStates[0];
  assert.equal(actor.id, 'clara'); assert.equal(actor.evidence.length, 300); assert.equal(actor.reason.length, 200);
  assert.deepEqual(Object.keys(actor), ['id', 'verdict', 'evidence', 'reason']);
  assert.notEqual(actor.evidence, actor.reason); assert.equal(Object.hasOwn(actor, 'aspectComparisons'), false);
  assert.equal(directorOpeningSourceBindingCurrent(f.project, f.shot, evidence.sourceBinding, openingSourceAuthority(f)), true);
  const transported = { currentAuthority: { approvedOpeningEvidence: evidence }, fullHuman: '  그대로 보존.\n' };
  assert.deepEqual(unpackDirectorNarrativePlanFacts(directorTakeRequestTransport(transported)),
    { ...transported, currentAuthority: { approvedOpeningEvidence: directorTakeOpeningEvidenceLanguageProjection(evidence) } });
  await f.inspector.preflight(f.project, 'native', { shotIds: [f.shot.id] });
  assert.deepEqual(f.project, before); assert.equal(f.calls.length, 0); assert.equal(f.probes.length, 0); assert.equal(f.frames.length, 0); assert.equal(f.sources.length, 0);

  approvedOpening(f);
  await f.inspector.inspect({ ...f, previousTake: undefined });
  const request = f.calls.at(-1), original = parseTransport(request.messages[1].content);
  const fullAuthority = { ...original.currentAuthority, approvedOpeningEvidence: evidence };
  const options = { frameObservations: original.frameObservations, approvedOpeningEvidence: evidence,
    comparisonModel: f.reviewModel, semanticAuthority: fullAuthority, visualInspection: original.visualInspection };
  const minimumContext = candidate => {
    let low = 1, high = 16384;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      try { preflightDirectorTakeBoundary(f.model, f.project, f.shot, { ...candidate, comparisonModel: { ...f.reviewModel, context: middle } }); high = middle; }
      catch (error) { assert.equal(error.code, 'director_take_inspection_context_too_large'); low = middle + 1; }
    }
    return low;
  };
  const requiredBudget = minimumContext(options);
  assert.doesNotThrow(() => preflightDirectorTakeBoundary(f.model, f.project, f.shot, { ...options, comparisonModel: { ...f.reviewModel, context: requiredBudget } }));
  assert.throws(() => preflightDirectorTakeBoundary(f.model, f.project, f.shot,
    { ...options, comparisonModel: { ...f.reviewModel, context: requiredBudget - 1 } }), { code: 'director_take_inspection_context_too_large', statusCode: 413 });
  const missingObservation = structuredClone(evidence); delete missingObservation.actorStates[0].evidence;
  assert.ok(minimumContext({ ...options, approvedOpeningEvidence: missingObservation,
    semanticAuthority: { ...fullAuthority, approvedOpeningEvidence: missingObservation } }) < requiredBudget,
  'The complete new pixel evidence consumes a real reservation; deleting it would falsely admit a smaller context.');
  assert.deepEqual(directorTakeOpeningEvidenceReservation(before, before.plan.shots[0]), evidence, 'All maximum fields remain complete; no source or proof is clipped to fit.');
});

test('future proof binds the complete literal authority without a fallible cue selector or source model verdict', async () => {
  const human = Array.from({ length: 24 }, (_, index) => `Source clause ${index}: ${index % 2 ? '관계 그대로 '.repeat(index + 1) : 'Original relation '.repeat(index + 1)}.`).join(' ');
  const f = automaticShot(await fixture(), human), before = structuredClone(f.project);
  const comparisonModel = { id: f.model.id, name: f.model.name, provider: 'managed' };
  const evidence = directorTakeOpeningEvidenceReservation(f.project, f.shot, { comparisonModel });
  const authority = openingSourceAuthority(f), binding = evidence.sourceBinding;
  assert.deepEqual(binding, directorOpeningSourceBinding(f.project, f.shot));
  assert.deepEqual(Object.keys(binding), ['version', 'requirementFingerprint', 'targetDigest']);
  assert.equal(binding.requirementFingerprint, evidence.requirementFingerprint);
  assert.match(binding.targetDigest, /^[a-f0-9]{64}$/u);
  assert.equal(Object.hasOwn(evidence, 'sourceCriteria'), false, 'No model-selected cue, applicability or source support assertion can narrow the full target.');
  assert.deepEqual(evidence.actualComparison, { version: 1, model: comparisonModel, role: 'image-analyst', visualInputFormat: 'direct',
    sourceId: evidence.sourceId, sourceHash: evidence.sourceHash });
  assert.equal(directorOpeningSourceBindingCurrent(f.project, f.shot, binding, authority), true);
  assert.equal(evidence.actorStates[0].evidence.length, 300); assert.equal(evidence.actorStates[0].reason.length, 200);
  assert.equal(Object.hasOwn(evidence.actorStates[0], 'aspectComparisons'), false);
  assert.deepEqual(evidence.intentReview, { version: 1, status: 'complete', passed: true,
    receiptDigest: evidence.intentReview.receiptDigest, model: { id: f.project.modelId } });
  const payload = { completeOriginalSource: f.shot.action, fullHuman: human, authority, evidence };
  assert.deepEqual(unpackDirectorNarrativePlanFacts(directorTakeRequestTransport(payload)), payload, 'No envelope is applied when there is no approvedOpeningEvidence key.');
  const changed = structuredClone(authority); changed.humanDirections.idea += ' New human direction at the very end.';
  assert.equal(directorOpeningSourceBindingCurrent(f.project, f.shot, binding, changed), false, 'The complete human authority, including its last clause, remains bound.');
  const changedSource = structuredClone(authority); changedSource.sourcePassage.sourceText += ' Changed final source sentence.';
  assert.equal(directorOpeningSourceBindingCurrent(f.project, f.shot, binding, changedSource), false);
  assert.deepEqual(f.project, before); assert.equal(f.calls.length, 0); assert.equal(f.sources.length, 0);
});

test('future proof reserves exactly current visible props while retaining the complete latent physical ledger', async () => {
  const props = [
    { id: 'current_note', description: 'A note on the table', initialState: { exists: true, ownerId: '', location: 'on the table', visibility: 'visible' } },
    { id: 'future_clothing', description: 'Later clothing', initialState: { exists: true, ownerId: '', location: 'inside the drawer', visibility: 'hidden' } },
  ];
  const f = automaticShot(await fixture(), '', { props, cameraProps: ['current_note'], sourceAction: 'Clara stands with both hands at her sides. A note rests on the table.' });
  f.shot.timeline.firstPicture = { version: 1, text: 'Clara stands in the daylight room with both hands at her sides; a note rests on the table.' };
  f.shot.timelineProvenance = directorTimelineProvenance(f.shot, { authorityDigest: directorTimelineAuthorityDigest(f.project, f.shot) });
  const before = structuredClone(f.project);
  const evidence = directorTakeOpeningEvidenceReservation(f.project, f.shot);
  assert.deepEqual(evidence.observableScope, { version: 1, propIds: ['current_note'] });
  assert.deepEqual(evidence.propStates.map(row => row.id), ['current_note'], 'The START ledger must be supplied to the scope helper; a bare context would reserve no current note.');
  assert.equal(evidence.evidenceBindings.future_clothing, undefined); assert.ok(evidence.evidenceBindings.current_note);
  assert.deepEqual(f.shot.continuity.start.props.map(row => row.id), ['current_note', 'future_clothing']);
  await f.inspector.preflight(f.project, 'native', { shotIds: [f.shot.id] });
  assert.deepEqual(f.project, before); assert.equal(f.calls.length, 0); assert.equal(f.probes.length, 0); assert.equal(f.frames.length, 0); assert.equal(f.sources.length, 0);
});

test('source-grounded visual requests retain actual observed evidence while independent review prose and raw archive remain bound diagnostics', async () => {
  const f = automaticShot(await fixture()), evidence = approvedOpening(f);
  const data = { expected: { physicalRequirementAuthority: openingSourceAuthority(f), approvedOpeningEvidence: evidence },
    blindFrameObservations: { frames: [{ label: 'C1', facts: 'The note remains on the table.' }] } };
  const before = structuredClone(data), projected = directorTakeVisualRequest(data), expected = structuredClone(before);
  const proof = expected.expected.approvedOpeningEvidence;
  delete proof.actorStates[0].reason;
  for (const row of proof.propStates) delete row.reason;
  for (const row of proof.sceneStates) delete row.reason;
  assert.equal(evidence.intentReview.model.id, f.project.analysisModelId);
  proof.intentReview = { version: evidence.intentReview.version, status: 'complete', passed: true, receiptDigest: evidence.intentReview.receiptDigest, modelId: f.project.analysisModelId };
  assert.deepEqual(projected, expected); assert.deepEqual(data, before);
  assert.equal(projected.expected.approvedOpeningEvidence.actorStates[0].evidence, evidence.actorStates[0].evidence);
  assert.equal(Object.hasOwn(projected.expected.approvedOpeningEvidence.intentReview, 'reason'), false);
  assert.equal(Object.hasOwn(projected.expected.approvedOpeningEvidence.intentReview, 'input'), false);
  assert.ok(evidence.intentReview.input.originalInspection.openingStateGate.independentCandidateInventory);
  assert.deepEqual(projected.expected.approvedOpeningEvidence.actualComparison, before.expected.approvedOpeningEvidence.actualComparison, 'Exact direct comparison model and candidate bytes remain visible bindings.');
  assert.deepEqual(projected.expected.approvedOpeningEvidence.sourceBinding, before.expected.approvedOpeningEvidence.sourceBinding, 'Complete app-owned target provenance remains bound without source interpretation prose.');
  assert.deepEqual(unpackDirectorNarrativePlanFacts(directorTakeRequestTransport(projected)), projected);
  for (const mode of ['continuity-locked', 'planned-contract-required']) {
    const strict = structuredClone(data); strict.expected.physicalRequirementAuthority.requirementPolicy.mode = mode;
    assert.strictEqual(directorTakeVisualRequest(strict), strict, 'Strict/manual/inherited input retains every original field.');
  }
});

test('actual visual inspection archives the complete independent opening review and preserves a genuine negative canonical verdict', async () => {
  const f = automaticShot(await fixture()), evidence = approvedOpening(f), artifact = f.project.materials.artifacts.find(row => row.kind === 'opening');
  const before = structuredClone(f.project), defect = { verdict: 'failed', evidence: 'The mocked candidate differs from its canonical identity.', correction: 'Preserve the canonical identity throughout the same shot.' };
  f.controls.provider = () => failedReply({ identity: defect });
  const result = await f.inspector.inspect({ ...f, previousTake: undefined });
  const visual = parseTransport(qaCalls(f)[0].messages[1].content[0].text);
  assert.deepEqual(visual.expected.approvedOpeningEvidence, visualProof(evidence));
  assert.equal(Object.hasOwn(visual.expected.approvedOpeningEvidence.actorStates[0], 'reason'), false);
  assert.equal(Object.hasOwn(visual.expected.approvedOpeningEvidence, 'sourceCriteria'), false);
  assert.equal(Object.hasOwn(visual.expected.approvedOpeningEvidence.intentReview, 'input'), false);
  assert.equal(Object.hasOwn(visual.expected.approvedOpeningEvidence.intentReview, 'reason'), false);
  assert.deepEqual(result.reviewInputDiagnostics.expected.approvedOpeningEvidence, evidence);
  assert.deepEqual(result.approvedOpeningEvidence, evidence); assert.deepEqual(f.project, before);
  assert.equal(result.passed, false); assert.deepEqual(result.sampleInspection.verdicts.identity, defect); assert.deepEqual(result.verdicts.identity, defect);
});

test('packed opening transport roundtrips complete Unicode values and falls back safely on literal codec-shaped data', async () => {
  const f = automaticShot(await fixture()), evidence = directorTakeOpeningEvidenceReservation(f.project, f.shot);
  const literal = '  한국어 대사: “그 편지는 누구 거야?”\n이모지 🐶 / combining e\u0301 / quote " / slash \\  ';
  const request = { expected: { approvedOpeningEvidence: evidence, humanDirections: { script: literal }, currentSource: literal }, correction: literal };
  const before = structuredClone(request), packed = directorTakeRequestTransport(request);
  assert.equal(packed.packing, 'director-exact-strings-v1');
  const language = { ...before, expected: { ...before.expected, approvedOpeningEvidence: directorTakeOpeningEvidenceLanguageProjection(evidence) } };
  assert.deepEqual(unpackDirectorNarrativePlanFacts(packed), language); assert.deepEqual(request, before);
  for (const value of [{ factRef: 'literal human data' }, { textParts: [literal, 'literal source array'] }]) {
    const collision = { ...structuredClone(request), literalUserValue: value };
    const transport = directorTakeRequestTransport(collision);
    const projected = { ...collision, expected: { ...collision.expected, approvedOpeningEvidence: directorTakeOpeningEvidenceLanguageProjection(evidence) } };
    assert.equal(transport.packing, undefined); assert.deepEqual(transport, projected);
    assert.deepEqual(unpackDirectorNarrativePlanFacts(transport), projected);
  }
  const strict = { expected: { currentSource: literal }, correction: literal };
  assert.strictEqual(directorTakeRequestTransport(strict), strict, 'strict/no-proof requests keep their existing transport');
});

test('source-grounded visual comparison uses source and actual opening rather than automatic staging proposals', async () => {
  const f = automaticShot(await fixture(), 'Keep the exact human direction. 대사는 그대로.'), evidence = approvedOpening(f);
  const authority = directorTakeBoundaryAuthority(f.project, f.shot, { approvedOpeningEvidence: evidence });
  const request = { expected: { ...authority, stagingProposal: { shot: structuredClone(f.shot), diagnostic: 'Automatic suggestions are not observed pixels.' } } };
  const before = structuredClone(request), projected = directorTakeVisualRequest(request);
  assert.equal(Object.hasOwn(projected.expected, 'stagingProposal'), false);
  assert.deepEqual(projected.expected.physicalRequirementAuthority, before.expected.physicalRequirementAuthority);
  assert.deepEqual(projected.expected.shot, before.expected.shot);
  assert.deepEqual(projected.expected.approvedOpeningEvidence, visualProof(evidence));
  assert.deepEqual(request, before, 'The complete diagnostic and source stay unchanged.');
  for (const mode of ['continuity-locked', 'planned-contract-required']) {
    const strict = structuredClone(request); strict.expected.physicalRequirementAuthority.requirementPolicy.mode = mode;
    assert.strictEqual(directorTakeVisualRequest(strict), strict, 'Inherited and human/unknown contracts retain every required field.');
  }
});

test('a complete scenery-only first view budgets independent maximum evidence while retaining its unframed physical participant', async () => {
  const sourceAction = 'A broad paved courtyard is bounded by a stone wall, a closed doorway, a shaded table and a freestanding lamp, with fine surface texture visible under steady cool illumination and clear dry air across the full established space. Across the same floor the visible color grades from neutral gray beneath the wall to pale blue beside the table without a change of time, weather or physical arrangement.';
  const props = ['wall', 'doorway', 'table', 'lamp'].map(id => ({ id, description: 'The visible ' + id,
    initialState: { exists: true, ownerId: '', location: 'in the courtyard', visibility: 'visible' } }));
  const f = automaticShot(await fixture(), '', { props, sourceAction, cameraCast: [[], [], [], []], cameraProps: props.map(prop => prop.id) });
  const before = structuredClone(f.project), reservation = directorTakeOpeningEvidenceReservation(f.project, f.shot);
  assert.equal(reservation.actorStates.length, 0);
  assert.equal(reservation.propStates.length, 4);
  assert.equal(reservation.independentCandidateInventory.items.length, 16);
  assert.deepEqual(f.shot.characterIds, ['clara'], 'physical inventory remains available without requiring early camera visibility');
  await f.inspector.preflight(f.project, 'native', { shotIds: [f.shot.id] });
  assert.equal(f.model.context, 16384); assert.equal(f.reviewModel.context, 16384);
  assert.deepEqual(f.project, before);
  assert.equal(f.calls.length, 0); assert.equal(f.frames.length, 0); assert.equal(f.probes.length, 0); assert.equal(f.sources.length, 0);
});

test('the consolidated source review preserves complete authority and mandatory uncertainty without duplicating physical-policy duties', async () => {
  const sourceAction = 'The room remains under steady cool light. Clara stands with both hands at her sides.';
  const humanDirection = 'Keep the exact authored instruction: 0–8 seconds, retain the established room and waiting pose. “대사는 그대로.”';
  const f = automaticShot(await fixture(), humanDirection, { sourceAction }), opening = approvedOpening(f), before = structuredClone(f.project);
  const defect = { verdict: 'uncertain', evidence: 'The explicitly mocked samples do not establish the required uninterrupted waiting pose.',
    correction: 'Show the source waiting pose continuously within the authored time range.' };
  f.controls.provider = request => {
    const data = parseTransport(request.messages[1].content[0].text), system = request.messages[0].content;
    assert.equal(data.expected.physicalRequirementAuthority.currentAction, sourceAction);
    assert.equal(data.expected.physicalRequirementAuthority.sourcePassage.sourceText, sourceAction);
    assert.equal(data.expected.physicalRequirementAuthority.humanDirections.idea, humanDirection);
    assert.deepEqual(data.expected.approvedOpeningEvidence, visualProof(opening));
    for (const duty of ['identity:', 'cast:', 'causal_action:', 'end_state:', 'transition:', 'camera:',
      'No physical quality category is advisory', 'never inflate camera to passed because it is advisory',
      'Source-defined scene conditions remain required with zero figures and no action',
      'Spatial descriptions and allocated source timestamps do not imply temporal evolution',
      'matching endpoints cannot prove intervening movement', 'reconstruct its facts with sharedFacts']) assert.ok(system.includes(duty), duty);
    assert.equal(system.split('physicalRequirementAuthority.sourcePassage/currentAction').length - 1, 1, 'source ownership is stated once');
    return failedReply({ causal_action: defect });
  };
  const result = await f.inspector.inspect({ ...f, previousTake: undefined });
  assert.equal(result.passed, false); assert.equal(result.checks.causal_action, false);
  assert.deepEqual(result.sampleInspection.verdicts.causal_action, defect);
  assert.deepEqual(result.approvedOpeningEvidence, opening); assert.deepEqual(f.project, before);
  assert.equal(f.calls.length, 5, 'valid uncertainty is preserved without optimistic retry or another inference stage');
});

test('actual sheet and final source judge use identical compact proof transport while returned full v3 proof and schemas remain original', async () => {
  const f = automaticShot(await fixture()), evidence = approvedOpening(f), before = structuredClone(evidence);
  const result = await f.inspector.inspect({ ...f, previousTake: undefined });
  const visual = f.calls[3], final = f.calls[4];
  const rawVisual = JSON.parse(visual.messages[1].content[0].text), rawFinal = JSON.parse(final.messages[1].content);
  assert.equal(rawVisual.packing, 'director-exact-strings-v1'); assert.equal(rawFinal.packing, 'director-exact-strings-v1');
  const visualData = unpackDirectorNarrativePlanFacts(rawVisual), finalData = unpackDirectorNarrativePlanFacts(rawFinal);
  assert.deepEqual(visualData.expected.approvedOpeningEvidence, visualProof(before));
  assert.deepEqual(finalData.currentAuthority.approvedOpeningEvidence, directorTakeOpeningEvidenceLanguageProjection(before));
  assert.deepEqual(finalData.currentAuthority, unpackDirectorNarrativePlanFacts(directorTakeRequestTransport(
    directorTakeSourceSemanticRequest({ scope: 'current-shot-source-chronology', currentAuthority: result.reviewInputDiagnostics.expected }))).currentAuthority);
  assert.deepEqual(result.boundaryInspection.reviewInputDiagnostics.currentAuthority, result.reviewInputDiagnostics.expected);
  const { castCountLedger, ...visualAuthority } = visualData;
  assert.deepEqual(unpackDirectorNarrativePlanFacts(directorTakeRequestTransport(directorTakeVisualRequest(result.reviewInputDiagnostics))), visualAuthority);
  assert.deepEqual(castCountLedger.observedC1ToC6, result.frameObservations.frames.map(frame => frame.subjectCount));
  for (const request of [visual, final]) assert.match(request.messages[0].content, /reconstruct its facts with sharedFacts/);
  assert.deepEqual(visual.schema, directorTakeInspectionSchema); assert.deepEqual(final.schema, directorTakeSemanticJudgmentSchema(true, result.reviewInputDiagnostics.expected));
  assert.equal(visual.maxTokens, 2100); assert.equal(final.maxTokens, 1700); assert.equal(f.calls.length, 5);
  assert.deepEqual(result.approvedOpeningEvidence, before);
  assert.equal(result.sourceHashes.opening.sha256, evidence.sourceHash);
  assert.deepEqual(directorTakeOpeningEvidenceReservation(f.project, f.shot), before, 'current admitted proof is reused exactly rather than reserved or edited');
});

test('boundary preflight reserves its actual frozen C1/C6 reuse rather than a second independent observation', async () => {
  const f = automaticShot(await fixture(), 'Preserve the scene and every exact source condition. 대사는 그대로 둔다.'), opening = approvedOpening(f);
  const before = structuredClone(f.project);
  await f.inspector.inspect({ ...f, previousTake: undefined });
  const request = f.calls.at(-1), original = parseTransport(request.messages[1].content);
  const estimate = value => {
    let ascii = 0, unicode = 0;
    for (const char of String(value)) char.codePointAt(0) < 128 ? ascii++ : unicode += Math.max(2, Math.ceil(Buffer.byteLength(char) / 2));
    return Math.ceil(ascii / 3 + unicode);
  };
  const reserved = { ...original, correction: 'X'.repeat(500) };
  const budget = estimate(request.messages[0].content) + estimate(JSON.stringify(directorTakeRequestTransport(reserved)))
    + estimate(JSON.stringify(request.schema)) + request.maxTokens + 256;
  assert.ok(budget < 16384, 'the exact unchanged source, human directions, opening proof and negative-verdict reserve fit the current context');
  const options = { frameObservations: original.frameObservations, approvedOpeningEvidence: opening,
    comparisonModel: { ...f.reviewModel, context: budget }, semanticAuthority: original.currentAuthority, visualInspection: original.visualInspection };
  assert.doesNotThrow(() => preflightDirectorTakeBoundary(f.model, f.project, f.shot, options));
  assert.throws(() => preflightDirectorTakeBoundary(f.model, f.project, f.shot,
    { ...options, comparisonModel: { ...f.reviewModel, context: budget - 1 } }), { code: 'director_take_inspection_context_too_large', statusCode: 413 },
  'the aligned reserve remains honest, rather than bypassing the context check');
  const frameFields = row => Object.fromEntries(['subjectCount', 'framing', 'bodyRegions', 'facts'].map(key => [key, row[key]]));
  assert.deepEqual(original.observations.first, frameFields(original.frameObservations.frames[0]));
  assert.deepEqual(original.observations.last, frameFields(original.frameObservations.frames[5]));
  assert.equal(f.calls.length, 5, 'existing three observations, visual comparison and source judgment remain unchanged');
  assert.deepEqual(f.project, before); assert.deepEqual(original.currentAuthority.approvedOpeningEvidence, directorTakeOpeningEvidenceLanguageProjection(opening));
});

test('standalone boundary preflight still reserves complete independent 700-character endpoint facts', async () => {
  const f = await fixture(), before = structuredClone(f.project);
  const model = { ...f.model, context: 16384 };
  assert.equal(directorTakeBoundaryObservationSchema.properties.first.properties.facts.maxLength, 700);
  assert.equal(directorTakeBoundaryObservationSchema.properties.last.properties.facts.maxLength, 700);
  assert.doesNotThrow(() => preflightDirectorTakeBoundary(model, f.project, f.shot));
  assert.throws(() => preflightDirectorTakeBoundary(model, f.project, f.shot, { frameObservations: { frames: [] } }),
    { code: 'director_take_boundary_source_invalid', statusCode: 409 });
  assert.equal(f.calls.length, 0); assert.equal(f.frames.length, 0); assert.equal(f.sources.length, 0);
  assert.deepEqual(f.project, before);
});

test('first-shot preflight excludes an unrequested oversized future direction while preserving full plan and current ending scope', async () => {
  const f = await fixture(), before = structuredClone(f.project);
  f.project.plan.shots[0].generatedReferenceIds = ['film_clara', 'film_room'];
  f.shot.prompt = 'Complete future manual direction. '.repeat(2500);
  f.shot.promptProvenance = { source: 'manual' };
  const saved = structuredClone(f.project);
  await f.inspector.preflight(f.project, 'native', { shotIds: ['first'] });
  await assert.rejects(f.inspector.preflight(f.project, 'native'), { code: 'director_take_inspection_context_too_large', statusCode: 413 });
  assert.deepEqual(f.project, saved); assert.equal(f.project.plan.shots.length, before.plan.shots.length);
  for (const shotIds of [[], ['unknown'], ['first', 'first'], [null], 'first'])
    await assert.rejects(f.inspector.preflight(f.project, 'native', { shotIds }), { code: 'director_take_inspection_shot_invalid', statusCode: 400 });
  assert.equal(f.calls.length, 0); assert.equal(f.probes.length, 0); assert.equal(f.frames.length, 0); assert.equal(f.sources.length, 0);
  const first = await f.inspector.inspect({ ...f, shot: f.project.plan.shots[0], previousTake: undefined });
  const request = parseTransport(qaCalls(f)[0].messages[1].content[0].text);
  assert.equal(request.expected.finalShot, false); assert.equal(request.expected.nextShot.id, f.shot.id);
  assert.deepEqual(first.endingApplicability, { applicable: false, reason: 'not-final-shot' });
  assert.equal(f.calls.length, 5); assert.deepEqual(f.project, saved);
});

test('the complete inspector keeps both automatic camera departures visible without mixing them into physical checks or regeneration', async () => {
  const f = automaticShot(await fixture()), before = structuredClone(f.project);
  assert.equal(directorCameraReviewPolicy(f.project, f.shot).camera, 'advisory');
  const sampleCamera = { verdict: 'failed', evidence: 'The mocked smooth same-room orbit differs from the proposed left pan.', correction: 'Use the proposed left pan.' };
  const boundaryCamera = { verdict: 'uncertain', evidence: 'The mocked endpoint framing does not establish the exact left pan.', correction: 'Show the proposed left-pan endpoint.' };
  f.controls.provider = () => failedReply({ camera: sampleCamera }); f.controls.judge = () => ({ ...boundaryPass(), camera: boundaryCamera });
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, true); assert.equal(result.checks.camera, false); assert.equal(result.checks.transition, true); assert.equal(result.checks.end_state, true);
  assert.deepEqual(result.issues, []); assert.equal(result.repairPrompt, ''); assert.equal(result.requiredChecks.includes('camera'), false);
  assert.deepEqual(result.verdicts.camera, sampleCamera); assert.deepEqual(result.boundaryInspection.rawJudgment.camera, boundaryCamera);
  assert.equal(result.boundaryInspection.checks.camera, false); assert.equal(result.boundaryInspection.passed, true);
  assert.deepEqual(result.warnings.map(warning => [warning.source, warning.verdict]), [['sample-inspection', 'failed'], ['boundary-inspection', 'uncertain']]);
  assert.deepEqual(parseTransport(qaCalls(f)[0].messages[1].content[0].text).expected.cameraReviewPolicy, result.cameraReviewPolicy);
  assert.match(qaCalls(f)[0].messages[0].content, /never inflate camera to passed because it is advisory/);
  assert.match(judgeCall(f).messages[0].content, /Viewpoint, crop or scale changes alone cannot fail visibly satisfied physical results/);
  assert.equal(f.calls.length, 5); assert.deepEqual(f.project, before);
});

test('the same camera departure blocks a human-directed shot and cannot clear a genuine automatic physical defect', async () => {
  const strict = automaticShot(await fixture(), '카메라는 고정 샷으로 촬영하세요.'), automatic = automaticShot(await fixture());
  const camera = { verdict: 'failed', evidence: 'The mocked view orbits instead of holding the required camera.', correction: 'Hold the required camera view.' };
  strict.controls.provider = () => failedReply({ camera }); strict.controls.judge = () => ({ ...boundaryPass(), camera });
  const strictResult = await strict.inspector.inspect(strict);
  assert.equal(strictResult.passed, false); assert.equal(strictResult.cameraReviewPolicy.camera, 'required'); assert.deepEqual(strictResult.warnings, []);
  assert.equal(strictResult.checks.transition, true); assert.equal(strictResult.checks.camera, false); assert.deepEqual(strictResult.issues.map(issue => issue.code), ['camera']);
  assert.match(strictResult.repairPrompt, /required camera view/);
  automatic.controls.provider = () => failedReply({ camera, transition: { verdict: 'failed', evidence: 'The actor resets to the opening after the completed event.', correction: 'Continue from the actual preceding result without resetting.' } });
  automatic.controls.judge = () => ({ ...boundaryPass(), camera, endState: { verdict: 'failed', evidence: 'The actor leaves the room instead of ending beside the window.', correction: 'Finish beside the required window in the same room.' } });
  const physicalResult = await automatic.inspector.inspect(automatic);
  assert.equal(physicalResult.passed, false); assert.equal(physicalResult.checks.camera, false); assert.equal(physicalResult.checks.transition, false); assert.equal(physicalResult.checks.end_state, false);
  assert.deepEqual(physicalResult.issues.map(issue => issue.code), ['end_state', 'transition', 'ending']); assert.equal(physicalResult.warnings.length, 2);
  assert.match(physicalResult.repairPrompt, /without resetting/); assert.match(physicalResult.repairPrompt, /required window/);
  assert.equal(physicalResult.repairPrompt.includes(camera.correction), false, 'camera fidelity cannot consume physical repair attempts when advisory');
});

test('take preflight uses the selected ready managed image analyst and never extracts or generates a frame', async () => {
  const f = await fixture(); assert.deepEqual(await f.inspector.preflight(f.project, 'native'), { model: { id: 'analyst', name: '16K vision analyst', provider: 'managed' }, semanticModel: { id: 'writer', name: '16K selected screenplay reviewer', provider: 'managed' } });
  f.model.vision.installed = false; await assert.rejects(f.inspector.preflight(f.project, 'native'), { code: 'director_take_analysis_model_unavailable' });
  assert.equal(f.calls.length, 0); assert.equal(f.probes.length, 0); assert.equal(f.frames.length, 0);
});

test('five existing calls separate blind pixels and canonical identity from the selected text-only screenplay reviewer', async () => {
  const f = await fixture(), explicitReviewer = { id: 'reviewer', name: 'Selected review model', installed: true, context: 16384 };
  f.state.runtime.models.push(explicitReviewer); f.project.ai = { reviewModelId: 'reviewer' };
  const admitted = await f.inspector.preflight(f.project, 'native');
  assert.deepEqual(admitted.semanticModel, { id: 'reviewer', name: 'Selected review model', provider: 'managed' });
  assert.equal(f.calls.length, 0); assert.equal(f.frames.length, 0);
  const before = structuredClone(f.project), result = await f.inspector.inspect(f);
  assert.deepEqual(f.calls.map(call => call.modelId), ['analyst', 'analyst', 'analyst', 'analyst', 'reviewer']);
  for (const call of f.calls.slice(0, 4)) assert.equal(call.messages[1].content.some(part => part.type === 'image_url'), true);
  const visual = parseTransport(f.calls[3].messages[1].content[0].text), final = parseTransport(f.calls[4].messages[1].content);
  assert.deepEqual(visual.canonicalReferences.map(row => row.entityId), ['clara', 'room']);
  assert.equal(typeof f.calls[4].messages[1].content, 'string'); assert.equal(JSON.stringify(final).includes('data:image/'), false);
  assert.deepEqual(final.frameObservations, { frames: result.frameObservations.frames, pairs: result.frameObservations.pairs, displayedTrim: result.displayedTrim });
  assert.deepEqual(final.currentAuthority, visual.expected, 'all source, authored direction and complete chronology reach the writer unchanged');
  assert.deepEqual(final.visualInspection.verdicts, result.sampleInspection.verdicts);
  assert.equal(final.visualInspection.description, result.sampleInspection.description);
  assert.deepEqual(result.inspectionRoles, { observation: 'analyst', visualComparison: 'analyst', sourceChronology: 'reviewer' });
  assert.deepEqual(result.semanticModel, admitted.semanticModel); assert.equal(result.boundaryInspection.model.id, 'reviewer');
  assert.equal(result.boundaryInspection.role, 'source-chronology-reviewer'); assert.equal(result.boundaryInspection.version, 11);
  assert.deepEqual(f.project, before);
});

test('missing or undersized selected reviewer fails before any pixels or requests without borrowing the image analyst', async () => {
  for (const selection of ['missing', 'uninstalled', 'small']) {
    const f = await fixture(); f.project.ai = { reviewModelId: selection };
    if (selection !== 'missing') f.state.runtime.models.push({ id: selection, installed: selection !== 'uninstalled', context: selection === 'small' ? 2048 : 16384 });
    const code = selection === 'small' ? 'director_take_inspection_context_too_large' : 'director_take_review_model_unavailable';
    await assert.rejects(f.inspector.preflight(f.project, 'native'), { code });
    await assert.rejects(f.inspector.inspect(f), { code });
    assert.equal(f.calls.length, 0); assert.equal(f.probes.length, 0); assert.equal(f.frames.length, 0); assert.equal(f.sources.length, 0);
    assert.equal(f.project.ai.reviewModelId, selection); assert.equal(f.project.analysisModelId, 'analyst');
  }
});

test('writer can distinguish optical view change from unsupported physical rotation while retaining the complete negative visual interpretation', async () => {
  const f = automaticShot(await fixture()); approvedOpening(f);
  f.controls.observe = request => {
    const pair = parseTransport(request.messages[1].content[0].text).frames, observation = boundaryObservation();
    for (const [index, frame] of [observation.first, observation.last].entries()) frame.facts = `Picture view: ${index ? 'side' : 'front'} view in ${pair[index].label}. Fixed landmark/contact: Clara remains planted by the right doorway, hands visibly at her sides.`;
    observation.framingChange = 'different-view'; observation.evidence = 'View change: front to side. Physical change: no displacement of feet relative to the doorway; hands remain at sides.';
    return observation;
  };
  const physicalGuess = { verdict: 'failed', evidence: 'The picture changes from front to side so the actor physically turned.', correction: 'Restore the invented original facing.' };
  f.controls.provider = () => failedReply({ causal_action: physicalGuess });
  f.controls.semantic = request => {
    const input = parseTransport(request.messages[1].content);
    assert.equal(input.currentAuthority.physicalRequirementAuthority.currentAction, f.shot.action);
    assert.equal(input.visualInspection.verdicts.causal_action, undefined, 'physical interpretations are not source proof for the independent writer');
    assert.deepEqual(Object.keys(input.visualInspection.verdicts), ['identity', 'cast']);
    assert.equal(input.frameObservations.frames.length, 6); assert.ok(input.frameObservations.pairs.every(pair => pair.evidence.includes('no displacement')));
    assert.match(request.messages[0].content, /front\/side\/back views alone establish a view change/);
    assert.doesNotMatch(request.messages[0].content, /Do not judge audio or all intervening motion/);
    return { ...semanticPass(true), causal_action: { verdict: 'passed', evidence: 'The source stages a pan with Clara waiting; C1 to C6 preserve doorway contact and hands at sides despite front/side viewpoint changes.', correction: '' } };
  };
  const result = await f.inspector.inspect({ ...f, previousTake: undefined });
  assert.equal(f.calls.length, 5); assert.equal(result.passed, true, 'only explicit independent mock evidence approves this synthetic case, not native pixels');
  assert.equal(result.sampleInspection.passed, false); assert.deepEqual(result.sampleInspection.verdicts.causal_action, physicalGuess);
  assert.deepEqual(result.sampleInspectionAttempts[0].raw.verdicts.causal_action, physicalGuess);
  assert.deepEqual(result.boundaryInspection.reviewInputDiagnostics.visualInspection.verdicts.causal_action, physicalGuess);
  assert.equal(result.verdicts.causal_action.verdict, 'passed'); assert.equal(result.repairPrompt, '');
  assert.deepEqual(result.boundaryInspection.rawJudgment.sourceSemantics.causal_action, result.verdicts.causal_action);
});

test('independent writer rejection of real intermediate movement or a reset blocks a visually positive take with its exact source-faithful correction', async () => {
  for (const [category, verdict] of [['causal_action', 'failed'], ['transition', 'failed'], ['ending', 'uncertain']]) {
    const f = automaticShot(await fixture()); approvedOpening(f);
    const defect = { verdict, evidence: 'The source stages waiting, but C3 to C4 show feet leaving the doorway and C5 returns to the original position.', correction: 'Keep the source waiting event continuous; establish the required ending from the actual preceding moment.' };
    f.controls.semantic = () => ({ ...semanticPass(true), [category]: defect });
    const result = await f.inspector.inspect({ ...f, previousTake: undefined });
    assert.equal(result.sampleInspection.passed, true); assert.equal(result.passed, false); assert.equal(result.checks[category], false);
    assert.deepEqual(result.verdicts[category], defect); assert.deepEqual(result.issues.map(row => row.code), [category]);
    assert.equal(result.repairPrompt, defect.correction); assert.equal(f.calls.length, 5, 'valid negative decisions never get an optimistic metadata retry');
  }
});

test('positive writer physical review cannot erase failed or uncertain canonical identity and cast decisions', async () => {
  for (const category of ['identity', 'cast']) for (const verdict of ['failed', 'uncertain']) {
    const f = await fixture(), defect = { verdict, evidence: 'The canonical comparison shows a different identity or an unresolved distinct extra visible figure.', correction: 'Preserve the exact canonical identity and source-required visible cast.' };
    f.controls.provider = () => failedReply({ [category]: defect }); f.controls.semantic = () => semanticPass(true);
    const result = await f.inspector.inspect(f), final = parseTransport(judgeCall(f).messages[1].content);
    assert.equal(result.passed, false); assert.equal(result.checks[category], false); assert.deepEqual(result.verdicts[category], defect);
    assert.deepEqual(result.sampleInspection.verdicts[category], defect); assert.deepEqual(final.visualInspection.verdicts[category], defect);
    assert.deepEqual(result.issues.map(row => row.code), [category]); assert.equal(result.repairPrompt, defect.correction); assert.equal(f.calls.length, 5);
  }
});

test('reviewed visual instruction consolidation preserves full source, timed directions, frozen facts and prepared opening in a nonfinal take', async () => {
  const f = automaticShot(await fixture(), 'Keep the required static camera and all authored context.');
  const future = structuredClone(f.shot);
  Object.assign(future, { id: 'future', beatId: 'future-beat', action: 'The later event remains future film context.' });
  f.project.story.beats.push({ id: future.beatId, description: future.action, characterIds: ['clara'], locationId: 'room', dialogue: [] });
  f.project.story.endingPrompt = 'FUTURE_END_SENTINEL The later film conclusion must remain complete.';
  f.project.targetSeconds = 20; f.project.plan.shots.push(future);
  bindReviewedProductionFixture(f.project, { reviewer: f.reviewModel }); const opening = approvedOpening(f);
  const before = structuredClone(f.project);
  await f.inspector.preflight(f.project, 'native', { shotIds: [f.shot.id], requirePreparedOpening: true });
  assert.equal(f.calls.length, 0); assert.equal(f.frames.length, 0);
  const result = await f.inspector.inspect({ ...f, previousTake: undefined });
  const call = qaCalls(f)[0], packet = parseTransport(call.messages[1].content[0].text);
  assert.match(call.messages[0].content, /^Inspect chronological displayed-trim C1\.\.C6/);
  assert.match(call.messages[0].content, /exact preceding P END/);
  assert.match(call.messages[0].content, /Ending is not applicable to this earlier shot; no ending verdict/);
  assert.match(call.messages[0].content, /verified immutable whole-Plan archive, never current visual requirements/);
  assert.equal(packet.expected.finalShot, false); assert.equal(call.schema.properties.verdicts.properties.ending, undefined);
  assert.equal(Object.hasOwn(packet.expected, 'endingPrompt'), false);
  assert.equal(result.reviewInputDiagnostics.expected.endingPrompt, before.story.endingPrompt,
    'the complete original film ending remains bound on the immutable input archive');
  assert.deepEqual(packet.expected.shot.timedDirection, result.reviewInputDiagnostics.expected.shot.timedDirection);
  const physical = packet.expected.physicalRequirementAuthority, original = result.reviewInputDiagnostics.expected.physicalRequirementAuthority;
  for (const key of ['requirementPolicy', 'currentAction', 'sourcePassage', 'currentFirstFrame'])
    assert.deepEqual(physical[key], original[key], key);
  const currentHuman = structuredClone(original.humanDirections); delete currentHuman.script;
  assert.deepEqual(physical.humanDirections, currentHuman);
  assert.equal(physical.reviewedPlan.scopeCertificate.scope, 'current-reviewed-shot');
  assert.equal(physical.reviewedPlan.sourceCoverage.inputFingerprint, before.planSemanticReview.sourceCoverage.inputFingerprint);
  assert.deepEqual(original.reviewedPlan.sourceCoverage, before.planSemanticReview.sourceCoverage);
  for (const key of ['sourceRange', 'event', 'provenanceDigest', 'reviewFingerprint'])
    assert.deepEqual(physical.reviewedPlan[key], original.reviewedPlan[key], key);
  assert.deepEqual(physical.reviewedPlan.shot.timeline, before.plan.shots[0].timeline);
  assert.deepEqual(packet.expected.approvedOpeningEvidence,
    directorTakeVisualRequest({ expected: result.reviewInputDiagnostics.expected }).expected.approvedOpeningEvidence);
  assert.deepEqual(result.approvedOpeningEvidence, opening, 'the original complete intent receipt remains unchanged on the result');
  assert.equal(packet.expected.approvedOpeningEvidence.intentReview.receiptDigest, opening.intentReview.receiptDigest);
  assert.equal(packet.expected.approvedOpeningEvidence.intentReview.attempts, undefined, 'recursive receipt archives are not additional pixel facts');
  assert.deepEqual(packet.blindFrameObservations, { frames: result.frameObservations.frames, pairs: result.frameObservations.pairs, displayedTrim: result.displayedTrim });
  assert.equal(packet.expected.physicalRequirementAuthority.currentAction, f.shot.action);
  assert.equal(packet.expected.physicalRequirementAuthority.requirementPolicy.mode, 'reviewed-production-plan');
  assert.equal(result.passed, true, 'synthetic replies exercise routing; they are not native quality evidence');
  assert.deepEqual(f.project, before);
});

test('reviewed visual consolidation still blocks observed resets, missing action and required camera defects without erasing original evidence', async () => {
  for (const category of ['causal_action', 'transition', 'camera']) {
    const f = automaticShot(await fixture(), 'Keep the required static camera.');
    bindReviewedProductionFixture(f.project, { reviewer: f.reviewModel }); approvedOpening(f);
    const defect = { verdict: 'failed', evidence: category === 'causal_action'
      ? 'C1 to C6 omit the current required action and substitute camera movement.'
      : category === 'transition' ? 'C4 visibly resets to the initial position after C3 has completed the movement.'
      : 'The sampled camera moves instead of preserving the human-required static view.',
      correction: 'Depict the complete current required result continuously with the required camera.' };
    f.controls.provider = () => failedReply({ [category]: defect });
    if (category !== 'camera') f.controls.semantic = () => ({ ...semanticPass(true), [category]: defect });
    const before = structuredClone(f.project), result = await f.inspector.inspect({ ...f, previousTake: undefined });
    assert.equal(result.passed, false); assert.equal(result.checks[category], false);
    assert.deepEqual(result.verdicts[category], defect); assert.deepEqual(result.sampleInspection.verdicts[category], defect);
    assert.deepEqual(result.sampleInspectionAttempts[0].raw.verdicts[category], defect);
    assert.deepEqual(result.boundaryInspection.reviewInputDiagnostics.visualInspection.verdicts[category], defect);
    assert.ok(result.issues.some(issue => issue.code === category)); assert.ok(result.repairPrompt.includes(defect.correction));
    assert.equal(result.cameraReviewPolicy.camera, 'required'); assert.equal(qaCalls(f).length, 1);
    assert.deepEqual(f.project, before);
  }
});

test('reviewed visual consolidation does not replace manual or unreviewed source-grounded instruction branches', async () => {
  const manual = await fixture(), unreviewed = automaticShot(await fixture()); approvedOpening(unreviewed);
  await manual.inspector.inspect(manual);
  await unreviewed.inspector.inspect({ ...unreviewed, previousTake: undefined });
  assert.match(qaCalls(manual)[0].messages[0].content, /^Inspect the actual labeled image sheet of a video take/);
  assert.match(qaCalls(unreviewed)[0].messages[0].content, /^Inspect actual chronological C1\.\.C6; P END/);
  assert.equal(parseTransport(qaCalls(unreviewed)[0].messages[1].content[0].text).expected.physicalRequirementAuthority.requirementPolicy.mode, 'source-grounded-new-set');
});

test('reviewed instruction compaction retains complete timed source, frozen facts, output reserves and genuine canonical uncertainty', async () => {
  const f = automaticShot(await fixture(), 'Keep this literal human direction and its quiet hold. 한글 Ω');
  bindReviewedProductionFixture(f.project, { reviewer: f.reviewModel }); approvedOpening(f);
  const negative = { verdict: 'uncertain', evidence: 'C4 has an unresolved living figure beside the required participant.',
    correction: 'Keep the complete source-required cast and clarify that unresolved current figure.' };
  f.controls.provider = () => failedReply({ cast: negative });
  const before = structuredClone(f.project), result = await f.inspector.inspect({ ...f, previousTake: undefined });
  const request = qaCalls(f)[0], data = parseTransport(request.messages[1].content[0].text);
  const full = result.reviewInputDiagnostics.expected;
  assert.deepEqual(data.expected.shot.timedDirection, full.shot.timedDirection);
  for (const key of ['requirementPolicy', 'sourcePassage', 'currentAction', 'currentFirstFrame'])
    assert.deepEqual(data.expected.physicalRequirementAuthority[key], full.physicalRequirementAuthority[key]);
  const human = structuredClone(full.physicalRequirementAuthority.humanDirections); delete human.script;
  assert.deepEqual(data.expected.physicalRequirementAuthority.humanDirections, human);
  assert.deepEqual(data.expected.physicalRequirementAuthority.reviewedPlan.shot.timeline, before.plan.shots[0].timeline);
  assert.deepEqual(data.blindFrameObservations, { frames: result.frameObservations.frames,
    pairs: result.frameObservations.pairs, displayedTrim: result.displayedTrim });
  assert.deepEqual(data.expected.approvedOpeningEvidence, directorTakeOpeningEvidenceLanguageProjection(full.approvedOpeningEvidence));
  assert.equal(request.maxTokens, 2100); assert.equal(request.modelId, f.model.id);
  assert.equal(f.model.context, 16384); assert.equal(request.contextTokens, undefined, 'use the unchanged selected runtime context, without a caller override');
  assert.deepEqual(request.schema, directorTakeInspectionSchema);
  assert.equal(result.passed, false); assert.equal(result.checks.cast, false);
  assert.deepEqual(result.sampleInspection.verdicts.cast, negative);
  assert.deepEqual(result.sampleInspectionAttempts[0].raw.verdicts.cast, negative);
  assert.deepEqual(result.boundaryInspection.reviewInputDiagnostics.visualInspection.verdicts.cast, negative);
  assert.deepEqual(f.project, before, 'instruction-only compression cannot change source, Plan or native evidence');
});

test('reviewed advisory cast transport names whole-shot registration separately without changing native negative evidence', async () => {
  const f = automaticShot(await fixture());
  bindReviewedProductionFixture(f.project, { reviewer: f.reviewModel });
  // This data-only fixture expanded its production-source metadata after the
  // initial automatic receipt. Refresh that receipt before its mocked review.
  f.shot.cameraAuthority = directorAutomaticCameraAuthority(f.project, f.shot);
  bindReviewedProductionFixture(f.project, { reviewer: f.reviewModel }); approvedOpening(f);
  f.take.trimStart = 0; f.take.trimEnd = 10;
  const empty = { subjectCount: 0, framing: 'no-subject', bodyRegions: Object.fromEntries(
    ['head', 'shoulders', 'torso', 'hands', 'hips', 'legs', 'feet'].map(region => [region, 'no-subject'])),
  facts: 'The room alone is visible in this changed camera crop.' };
  f.controls.observe = request => parseTransport(request.messages[1].content[0].text).frames[0].label === 'C3'
    ? { first: empty, last: empty, framingChange: 'different-view', evidence: 'The two sampled views show the room without a figure.' }
    : boundaryObservation();
  const defect = { verdict: 'uncertain', evidence: 'A required later appearance cannot be established from the actual sequence.',
    correction: 'Show the required appearance and resulting state clearly.' };
  f.controls.provider = () => failedReply({ cast: defect });
  const before = structuredClone(f.project), result = await f.inspector.inspect({ ...f, previousTake: undefined });
  const call = qaCalls(f)[0], packet = parseTransport(call.messages[1].content[0].text), original = result.reviewInputDiagnostics.expected;
  assert.equal(original.cameraReviewPolicy.camera, 'advisory'); assert.equal(original.requiredCastCount, 1);
  assert.equal(packet.expected.registeredCastCount, 1); assert.equal(Object.hasOwn(packet.expected, 'requiredCastCount'), false);
  assert.deepEqual(packet.expected.cast, original.cast); assert.deepEqual(packet.expected.boundaryRequirements.castTiming, original.boundaryRequirements.castTiming);
  assert.deepEqual(packet.expected.shot.timedDirection, original.shot.timedDirection);
  assert.deepEqual(packet.castCountLedger, { registeredUnion: { ids: ['clara'], count: 1 }, requiredIds: { start: ['clara'], end: ['clara'] },
    requiredCounts: { start: 1, end: 1 }, observedC1ToC6: [1, 1, 0, 0, 1, 1], endpointDifferences: { start: 0, end: 0 } });
  assert.deepEqual(packet.blindFrameObservations, result.reviewInputDiagnostics.blindFrameObservations);
  assert.match(call.messages[0].content, /whole-shot (?:identities,|cast registry\/union is) not a sample minimum/);
  assert.match(call.messages[0].content, /even when requested framing includes an actor|View-only crops\/reframing do not prove actor travel\/replacement\/disappearance\/reset/);
  assert.match(call.messages[0].content, /neither zero nor matching counts alone proves a pass|Zero\/equal counts or keywords alone prove no approval/);
  assert.equal(result.passed, false); assert.equal(result.checks.cast, false);
  assert.deepEqual(result.sampleInspectionAttempts[0].raw.verdicts.cast, defect);
  assert.deepEqual(result.boundaryInspection.verdicts.cast, defect); assert.deepEqual(result.verdicts.cast, defect);
  assert.deepEqual(f.project, before, 'The request-only naming cannot rewrite the approved Plan, source or verdict archive.');
});

test('cast registration request naming leaves manual, unreviewed and human-required camera contracts strict', async () => {
  const manual = await fixture(), unreviewed = automaticShot(await fixture()), human = automaticShot(await fixture(), 'Keep the required static camera.');
  approvedOpening(unreviewed); bindReviewedProductionFixture(human.project, { reviewer: human.reviewModel }); approvedOpening(human);
  for (const f of [manual, unreviewed, human]) {
    const result = await f.inspector.inspect({ ...f, previousTake: f === manual ? f.previousTake : undefined });
    const packet = parseTransport(qaCalls(f)[0].messages[1].content[0].text);
    assert.equal(packet.expected.requiredCastCount, result.reviewInputDiagnostics.expected.requiredCastCount);
    assert.equal(Object.hasOwn(packet.expected, 'registeredCastCount'), false);
    assert.deepEqual(packet.castCountLedger.requiredIds.union, packet.expected.cast.map(actor => actor.id));
    assert.equal(packet.castCountLedger.requiredCounts.union, packet.expected.cast.length);
    assert.equal(Object.hasOwn(packet.castCountLedger, 'registeredUnion'), false);
    assert.match(qaCalls(f)[0].messages[0].content, /current required START\/END\/union IDs|camera-visible castTiming START\/END IDs and physicalStartIds\/physicalEndIds differ/);
  }
  assert.equal(qaCalls(human)[0].schema.properties.verdicts.properties.camera.$ref, '#/$defs/cameraVerdict');
});

test('reviewed Plan take QA keeps negative canonical gates, complete physical diagnostics and observed facts after scoped semantic comparison', async () => {
  for (const category of ['identity', 'cast']) for (const verdict of ['failed', 'uncertain']) {
    const f = automaticShot(await fixture());
    bindReviewedProductionFixture(f.project, { reviewer: f.reviewModel }); approvedOpening(f);
    const canonical = { verdict, evidence: 'An actual independent canonical comparison has an unresolved visible discrepancy.',
      correction: 'Keep the original canonical subject and source-required cast throughout the same take.' };
    const physical = { verdict: 'failed', evidence: 'The earlier image analyst independently recorded a possible physical reset.',
      correction: 'Maintain continuous physical progression from the actual approved opening.' };
    f.controls.provider = () => failedReply({ [category]: canonical, causal_action: physical });
    f.controls.semantic = () => semanticPass(true);
    const before = structuredClone(f.project);
    await f.inspector.preflight(f.project, 'native', { shotIds: [f.shot.id], requirePreparedOpening: true });
    assert.equal(f.calls.length, 0); assert.equal(f.frames.length, 0);
    const result = await f.inspector.inspect({ ...f, previousTake: undefined }), request = parseTransport(judgeCall(f).messages[1].content);
    assert.equal(result.passed, false); assert.equal(result.checks[category], false);
    assert.deepEqual(result.verdicts[category], canonical); assert.deepEqual(result.sampleInspection.verdicts[category], canonical);
    assert.deepEqual(request.visualInspection.verdicts, {
      identity: result.sampleInspection.verdicts.identity, cast: result.sampleInspection.verdicts.cast });
    assert.deepEqual(result.sampleInspection.verdicts.causal_action, physical);
    assert.deepEqual(result.sampleInspectionAttempts[0].raw.verdicts.causal_action, physical);
    assert.deepEqual(result.boundaryInspection.reviewInputDiagnostics.visualInspection.verdicts.causal_action, physical);
    assert.deepEqual(result.boundaryInspection.verdicts[category], canonical);
    assert.deepEqual(request.frameObservations, { frames: result.frameObservations.frames, pairs: result.frameObservations.pairs, displayedTrim: result.displayedTrim });
    assert.deepEqual(f.project, before); assert.equal(f.calls.length, 5);
  }
});

test('source-semantic formatting recovery preserves negative verdicts and all frozen evidence rather than upgrading a malformed result', async () => {
  for (const keepVerdict of [true, false]) {
    const f = await fixture(); let attempts = 0;
    const defect = { verdict: 'failed', evidence: 'C3 repeats the completed note pickup instead of performing the current source reading action.', correction: 'Read the already held note once and visibly place it on the table.' };
    f.controls.semantic = () => ({ ...semanticPass(true), causal_action: ++attempts === 1 ? { ...defect, correction: '' } : keepVerdict ? defect : semanticPass(true).causal_action });
    if (!keepVerdict) {
      await assert.rejects(f.inspector.inspect(f), error => error.code === 'director_take_boundary_invalid'
        && /preserve the observed sourceSemantics.causal_action verdict failed/.test(error.message)
        && error.boundaryInspectionAttempts.length === 2);
    } else {
      const result = await f.inspector.inspect(f);
      assert.equal(result.passed, false); assert.deepEqual(result.verdicts.causal_action, defect);
      assert.equal(result.boundaryInspection.judgmentAttempts[0].raw.sourceSemantics.causal_action.correction, '');
      assert.equal(result.boundaryInspection.judgmentAttempts[1].raw.sourceSemantics.causal_action.verdict, 'failed');
      const requests = f.calls.filter(call => call.schema.properties.sourceSemantics), inputs = requests.map(request => parseTransport(request.messages[1].content));
      assert.match(inputs[1].correction, /sourceSemantics.causal_action=failed/); delete inputs[1].correction;
      assert.deepEqual(inputs[1], inputs[0]); assert.equal(requests[1].modelId, 'writer');
    }
    assert.equal(attempts, 2); assert.equal(f.calls.length, 6, 'one bounded same-evidence metadata recovery, no extra visual or generation request');
  }
});

test('a complete six-frame audit is budgeted at 8K and 16K without dropping authority or frozen observations', async () => {
  const f = await fixture(), before = structuredClone(f.project);
  f.model.context = 8192;
  await assert.rejects(f.inspector.preflight(f.project, 'native'), { code: 'director_take_inspection_context_too_large', statusCode: 413 });
  assert.equal(f.calls.length, 0); assert.equal(f.frames.length, 0); assert.equal(f.probes.length, 0);
  f.model.context = 16384;
  await f.inspector.preflight(f.project, 'native'); const result = await f.inspector.inspect(f);
  assert.equal(result.frameObservations.frames.length, 6); assert.equal(result.frameObservations.pairs.length, 3);
  const data = parseTransport(qaCalls(f)[0].messages[1].content[0].text);
  assert.equal(data.expected.shot.action, f.shot.action); assert.equal(data.expected.endingPrompt, f.project.story.endingPrompt);
  assert.deepEqual(data.blindFrameObservations.frames, result.frameObservations.frames); assert.deepEqual(f.project, before);
});

test('the actual inspector receives all four timed actor directions and exact allocations without an extra critic call', async () => {
  const f = await fixture();
  const state = { presence: 'in-scene', position: 'beside the table', facing: 'toward the note', travel: 'still', pose: 'standing with a folded note' };
  const input = { duration: 10, characterIds: ['clara'], locationId: 'room', newSet: true,
    startingState: { actors: [], props: [] }, dialogue: [], sourceAction: f.shot.action, sourcePassage: f.shot.action };
  const actions = ['Looks at the folded note.', 'Opens the folded note once.', 'Reads the open note.', 'Sets the read note on the table and settles.'];
  const settledPoses = [state.pose, 'standing with an open note', 'standing with an open note', 'standing with empty hands beside the table'];
  const raw = { connection: 'cut', openingPlacements: { clara: state }, dialogueWindows: {}, windows: actions.map((action, index) => ({
    actors: { clara: { performance: action, placementChanges: { ...state, pose: settledPoses[index] } } }, propChanges: {},
    camera: { shotSize: 'medium', angle: 'eye-level', movement: 'static', focusEntityId: 'clara', framedActorIds: ['clara'], endPicture: 'scene', viewInstruction: 'Hold the table view.' },
    sound: { ambience: 'Quiet room tone', effects: '', music: '' },
  })) };
  const directed = normalizeDirectorShotTimeline(raw, input);
  Object.assign(f.shot, { duration: 10, timeline: directed.timeline, camera: directed.camera, connection: directed.connection,
    dialogue: [], sound: directed.sound, continuity: { ...f.shot.continuity, ...directed.continuity } });
  f.shot.startState = directorContinuityStateText(f.shot.continuity.start); f.shot.endState = directorContinuityStateText(f.shot.continuity.end);
  f.shot.continuity.stateDigest = directorContinuityStateDigest(f.shot);
  f.shot.timelineProvenance = directorTimelineProvenance(f.shot);
  f.shot.prompt = directorStructuredShotPrompt(f.shot, f.project.story); f.shot.promptProvenance = directorPromptProvenance('', f.shot.prompt);
  await f.inspector.preflight(f.project, 'native'); await f.inspector.inspect(f);
  const call = qaCalls(f)[0], data = parseTransport(call.messages[1].content[0].text);
  assert.deepEqual(data.expected.shot.timedDirection.segments.map(segment => segment.actors.clara.action), actions);
  assert.deepEqual(data.expected.shot.timedDirection.segments.map(segment => [segment.startSeconds, segment.endSeconds]), [[0, 2], [2, 5], [5, 8], [8, 10]]);
  assert.match(call.messages[0].content, /Match C sample times to the corresponding ranges/);
  assert.equal(f.calls.length, 5, 'three blind pairs, one main current-take review and one boundary comparison');
});

test('six actual chronological frames cover the displayed fractional trim and exclude native padding, with the exact previous endpoint', async () => {
  const f = await fixture(), before = structuredClone(f.project), result = await f.inspector.inspect(f);
  assert.equal(result.passed, true); assert.equal(result.scope, 'sampled-video-pixels');
  assert.deepEqual(result.sampleTimestamps, [6, 47, 88, 128, 169, 210].map(index => index / 24)); assert.equal(result.previousEndpointTime, 7);
  assert.deepEqual(result.displayedTrim, { start: .25, end: 8.77 }); assert.equal(f.frames.length, 7); assert.ok(f.frames.slice(0, 6).every(frame => frame.time < f.take.trimEnd));
  assert.equal(f.frames.at(-1).environmentId, 'old_native'); assert.equal(f.frames.at(-1).time, 7); assert.equal(f.probes.length, 4, 'both source revisions are revalidated after AI returns');
  assert.deepEqual(f.sources.map(source => source.sourceId), ['image_clara', 'image_room']); assert.equal(result.sourceHashes.materials.length, 2); assert.equal(result.sourceHashes.frames.length, 9);
  assert.equal(result.sourceHashes.takeRevision, hash('current original media')); assert.equal(result.sourceHashes.previousRevision, hash('previous original media')); assert.deepEqual(f.project, before);
});

test('one bounded sheet carries all chronological frames, previous endpoint and canonical pixels with clear distinct labels', async () => {
  const f = await fixture(); await f.inspector.inspect(f); const request = f.calls.find(call => call.schema.properties.verdicts), content = request.messages[1].content, data = parseTransport(content[0].text);
  assert.equal(content.filter(item => item.type === 'image_url').length, 1); assert.equal(request.maxTokens, 2100); assert.equal(request.unloadAfter, true);
  assert.deepEqual(data.sheet.labels.map(image => image.kind), ['sample', 'sample', 'sample', 'sample', 'sample', 'sample', 'previous', 'reference', 'reference']);
  assert.equal(data.sheet.labels[0].label, 'C1 0.250s'); assert.equal(data.sheet.labels[5].label, 'C6 8.750s'); assert.equal(data.sheet.labels[6].label, 'P END 7.000s');
  assert.equal(data.expected.shot.action, f.shot.action); assert.equal(data.expected.shot.camera.movement, 'static'); assert.equal(data.expected.cast[0].appearance, f.project.story.characters[0].appearance);
  assert.equal(data.expected.finalShot, true); assert.equal(data.expected.endingPrompt, f.project.story.endingPrompt); assert.equal(data.expected.requiredCastCount, 1);
  assert.equal(data.sourceRevision, undefined); assert.deepEqual(data.previousEndpoint, { time: 7 }); assert.equal(JSON.stringify(data).includes(hash('current original media')), false);
  const buffer = Buffer.from(content[1].image_url.url.split(',')[1], 'base64'), meta = await sharp(buffer).metadata(); assert.equal(meta.width, 960); assert.ok(meta.height <= 1024); assert.ok(buffer.length < 2 * 1024 * 1024);
  const pixels = await sharp(buffer).raw().toBuffer({ resolveWithObject: true }); const color = (x, y) => Array.from(pixels.data.subarray((y * pixels.info.width + x) * pixels.info.channels, (y * pixels.info.width + x) * pixels.info.channels + 3));
  assert.ok(color(160, 150)[0] > 170); assert.ok(color(480, 150)[1] > 120); assert.ok(color(800, 150)[2] > 130, 'three first-row sample pixels are represented in chronological order');
});

test('frozen empty intermediate views reach the full cast/action comparison without a universal one-person-per-frame rule', async () => {
  const f = await fixture(), empty = { subjectCount: 0, framing: 'no-subject', bodyRegions: Object.fromEntries(['head', 'shoulders', 'torso', 'hands', 'hips', 'legs', 'feet'].map(region => [region, 'no-subject'])), facts: 'The empty room is visible without a living subject in this crop.' };
  f.controls.observe = request => parseTransport(request.messages[1].content[0].text).frames[0].label === 'C3'
    ? { first: empty, last: empty, framingChange: 'different-view', evidence: 'The actual two images show the room alone during the view change.' } : boundaryObservation();
  f.controls.provider = request => {
    const data = parseTransport(request.messages[1].content[0].text);
    assert.deepEqual(data.blindFrameObservations.frames.map(row => row.subjectCount), [1, 1, 0, 0, 1, 1]);
    assert.deepEqual(data.castCountLedger.observedC1ToC6, [1, 1, 0, 0, 1, 1]);
    assert.deepEqual(data.castCountLedger.requiredCounts, { union: 1, start: 0, end: 0 });
    assert.deepEqual(data.castCountLedger.endpointDifferences, { start: 1, end: 1 });
    assert.deepEqual(data.castCountLedger.requiredIds.start, data.expected.boundaryRequirements.castTiming.startIds);
    assert.deepEqual(data.castCountLedger.requiredIds.end, data.expected.boundaryRequirements.castTiming.endIds);
    assert.equal(data.expected.shot.action, f.shot.action, 'the observer cannot remove the complete action or manufacture its satisfaction');
    assert.match(request.messages[0].content, /Count differences alone are not defects/);
    return pass();
  };
  const result = await f.inspector.inspect(f), boundary = parseTransport(judgeCall(f).messages[1].content);
  assert.deepEqual(boundary.frameObservations.frames.map(row => row.subjectCount), [1, 1, 0, 0, 1, 1]);
  assert.equal(result.frameObservations.frames[2].bodyRegions.hands, 'no-subject');
  assert.equal(result.passed, true, 'synthetic semantic replies pass; transport adds no universal cast-count condition');
});

test('zero-cast observation and source review retain continuing visual conditions rather than treating source coverage as scene evolution', async () => {
  const sourceAction = 'An empty hall stays under steady pale overhead light with dry air and a closed doorway. Across the same floor its colors grade from gray near the doorway to pale blue beneath the window.';
  for (const state of ['unchanged', 'contradicted', 'unobserved']) {
    const f = automaticShot(await fixture(), '', { empty: true, sourceAction }), before = structuredClone(f.project), observedRows = [];
    f.controls.judge = () => { const value = boundaryPass(); value.requiredEndVisibility.requiredBodyRegions = []; return value; };
    f.controls.observe = request => {
      const input = parseTransport(request.messages[1].content[0].text), system = request.messages[0].content;
      assert.match(system, /EACH facts, first describe visible place, light, weather\/atmosphere and objects/);
      assert.match(system, /even with zero subjects/); assert.match(system, /An empty cast is not an empty scene observation/);
      assert.match(system, /scene-condition and object changes as well as view change/);
      assert.equal(JSON.stringify(request.messages).includes(sourceAction), false, 'the observer never receives desired conditions or source prose');
      const rows = input.frames.map(({ label }) => ({ subjectCount: 0, framing: 'no-subject',
        bodyRegions: Object.fromEntries(Object.keys(boundaryObservation().first.bodyRegions).map(region => [region, 'no-subject'])),
        facts: state === 'unobserved' ? { scene: 'The current setting is not established.', subjects: 'No living figures are visible in this image.', relations: 'The object relations are not established.' }
          : state === 'contradicted' && Number(label.slice(1)) > 2
            ? { scene: 'An empty hall now has harsh orange light.', subjects: 'No living figure is visible.', relations: 'The floor is wet and the doorway is open.' }
            : { scene: 'An empty hall has steady pale overhead light and dry air.', subjects: 'No living figure is visible.', relations: 'The door is closed; floor colors grade from gray to pale blue across its width.' } }));
      observedRows.push(...rows.map((row, index) => ({ label: input.frames[index].label, facts: Object.values(row.facts).join(' ') })));
      return { first: rows[0], last: rows[1], framingChange: 'unchanged', evidence: state === 'unobserved'
        ? 'Scene conditions are not established by these observation facts.'
        : state === 'contradicted' ? 'The observed scene changes illumination, floor wetness and doorway state between early and later pairs.'
          : 'The same pale light, dry floor and closed doorway remain visible; the gray-to-blue floor variation is spatial.' };
    };
    const defect = { verdict: state === 'unobserved' ? 'uncertain' : 'failed', evidence: state === 'unobserved'
      ? 'The source requires stable hall conditions, but C1 to C6 facts only count figures and cannot establish those conditions.'
      : 'C3 to C6 change the written pale light, dry floor and closed doorway without a source event authorizing those changes.',
      correction: 'Preserve the written steady hall light, dry floor and closed doorway throughout the visible clip.' };
    f.controls.provider = request => {
      const data = parseTransport(request.messages[1].content[0].text);
      assert.equal(data.expected.physicalRequirementAuthority.currentAction, sourceAction);
      assert.deepEqual(data.blindFrameObservations.frames.map(frame => frame.subjectCount), [0, 0, 0, 0, 0, 0]);
      assert.match(request.messages[0].content, /Source-defined scene conditions remain required with zero figures and no action/);
      assert.match(request.messages[0].content, /allocation alone does not instruct scene evolution/);
      return pass();
    };
    f.controls.semantic = request => {
      const data = parseTransport(request.messages[1].content);
      assert.equal(data.currentAuthority.physicalRequirementAuthority.currentAction, sourceAction);
      assert.match(request.messages[0].content, /timestamp\/sourceSequence position alone is not temporal change/);
      assert.match(request.messages[0].content, /Missing scene evidence remains uncertain, never no-action approval/);
      assert.deepEqual(data.frameObservations.frames.map(frame => ({ label: frame.label, facts: frame.facts })), observedRows,
        'all six exact independent observations reach the source reviewer without being rewritten from the intended conditions');
      return { ...semanticPass(true), ...(state === 'unchanged' ? {} : { transition: defect }) };
    };
    const result = await f.inspector.inspect({ ...f, previousTake: undefined });
    assert.equal(f.calls.length, 5); assert.deepEqual(f.calls.map(call => call.maxTokens), [1200, 1200, 1200, 2100, 1700]);
    assert.equal(result.passed, state === 'unchanged', 'explicit mock decisions test unchanged gates and transport, not native image quality');
    assert.equal(result.sampleInspection.passed, true);
    if (state !== 'unchanged') { assert.deepEqual(result.verdicts.transition, defect); assert.equal(result.issues[0].code, 'transition'); assert.equal(result.repairPrompt, defect.correction); }
    assert.equal(result.boundaryInspection.version, 11); assert.deepEqual(f.project, before);
  }
});

test('an explicit source-authored environmental change remains allowed and reaches source review without rewritten conditions', async () => {
  const sourceAction = 'An empty hall begins under pale light with a dry floor. Rain enters through the open roof and drenches the floor as the lights turn amber.';
  const f = automaticShot(await fixture(), '', { empty: true, sourceAction }), before = structuredClone(f.project);
  f.controls.judge = () => { const value = boundaryPass(); value.requiredEndVisibility.requiredBodyRegions = []; return value; };
  f.controls.observe = request => {
    const input = parseTransport(request.messages[1].content[0].text);
    const rows = input.frames.map(({ label }) => ({ subjectCount: 0, framing: 'no-subject',
      bodyRegions: Object.fromEntries(Object.keys(boundaryObservation().first.bodyRegions).map(region => [region, 'no-subject'])),
      facts: label === 'C1' ? 'An empty hall has pale light and a dry floor beneath an open roof.'
        : 'Rain is visible falling through the open roof onto a wet floor under amber light; the same hall remains empty.' }));
    return { first: rows[0], last: rows[1], framingChange: 'unchanged', evidence: 'The hall remains in the same view while visible rain, floor wetness and illumination change.' };
  };
  f.controls.semantic = request => {
    const data = parseTransport(request.messages[1].content);
    assert.match(request.messages[0].content, /unless explicitly changed by current source\/human directions/);
    assert.match(request.messages[0].content, /An authored temporal change is valid when pixels establish it/);
    assert.equal(data.currentAuthority.physicalRequirementAuthority.currentAction, sourceAction);
    assert.match(data.frameObservations.frames[0].facts, /dry floor/);
    assert.ok(data.frameObservations.frames.slice(1).every(frame => frame.facts.includes('Rain is visible')));
    return { ...semanticPass(true), transition: { verdict: 'passed', evidence: 'C1 begins dry under pale light; C2 to C6 show the source-written rain, wet floor and amber illumination in the same hall.', correction: '' } };
  };
  const result = await f.inspector.inspect({ ...f, previousTake: undefined });
  assert.equal(result.passed, true); assert.equal(result.verdicts.transition.verdict, 'passed'); assert.equal(result.repairPrompt, '');
  assert.equal(f.calls.length, 5); assert.deepEqual(f.calls.map(call => call.maxTokens), [1200, 1200, 1200, 2100, 1700]);
  assert.equal(result.boundaryInspection.version, 11); assert.deepEqual(f.project, before);
});

test('an introductory shot retains the complete future film ending as context without demanding its later revelation or face close-up', async () => {
  const f = await fixture();
  Object.assign(f.shot, { action: 'The camera pans across the room while Clara waits neutrally with hands at her sides.', endState: 'Clara remains centered and neutral beside the window.', connection: 'cut', camera: { shotSize: 'wide', angle: 'eye-level', movement: 'pan-left' } });
  const futureEnding = 'After the later confrontation, Clara understands the concealed truth and stands alone in emotional turmoil as the camera lingers on her face.';
  f.project.story.endingPrompt = futureEnding;
  f.project.plan.shots = [f.shot, ...Array.from({ length: 5 }, (_, index) => ({ ...structuredClone(f.shot), id: `later_${index + 1}`, action: `Later authored event ${index + 1}.`, endState: `Later authored result ${index + 1}.` }))];
  f.controls.provider = request => {
    const expected = parseTransport(request.messages[1].content[0].text).expected;
    assert.equal(expected.finalShot, false); assert.equal(expected.endingScope, 'current-shot-endpoint'); assert.equal(expected.finalShotId, 'later_5');
    assert.equal(expected.endingPrompt, futureEnding, 'future human/story authority remains complete');
    assert.equal(expected.shot.action, f.shot.action); assert.equal(expected.shot.endState, f.shot.endState); assert.equal(expected.nextShot.action, 'Later authored event 1.');
    assert.match(request.messages[0].content, /Full-film ending inspection is NOT APPLICABLE \(expected.finalShot=false\)/);
    assert.match(request.messages[0].content, /No ending verdict is requested/);
    assert.match(request.messages[0].content, /preserved FUTURE FILM CONTEXT, not a visible result required now/);
    assert.match(request.messages[0].content, /must not be demanded or inserted as a correction in this earlier shot/);
    assert.doesNotMatch(request.messages[0].content, /ending: do not contradict the film ending/);
    assert.deepEqual(Object.keys(request.schema.properties.verdicts.properties), ['identity', 'cast', 'causal_action', 'end_state', 'transition', 'camera']);
    const raw = pass(); delete raw.verdicts.ending; assert.equal(validateLocalAiOutput(raw, request.schema), raw); return raw;
  };
  const result = await f.inspector.inspect({ ...f, previousTake: undefined });
  assert.equal(result.passed, true); assert.equal(result.sampleInspection.verdicts.ending, undefined); assert.equal(result.repairPrompt, '');
  assert.deepEqual(result.endingApplicability, { applicable: false, reason: 'not-final-shot' });
  assert.ok(result.sampleInspectionAttempts.every(attempt => !Object.hasOwn(attempt.raw.verdicts, 'ending')), 'N/A is application metadata, not invented model approval');
  const boundary = parseTransport(judgeCall(f).messages[1].content);
  assert.equal(boundary.currentAuthority.shot.endState, f.shot.endState); assert.equal(boundary.currentAuthority.endingPrompt, futureEnding, 'the screenplay reviewer retains the whole ending as context, without requiring it in this introductory shot');
  assert.deepEqual(judgeCall(f).schema, directorTakeSemanticJudgmentSchema(false, result.reviewInputDiagnostics.expected));
  assert.equal(Object.hasOwn(boundary.visualInspection.verdicts, 'ending'), false);
});

test('non-final ending scoping cannot waive an actually missing current-shot result or alter a complete manual prompt', async () => {
  const f = await fixture(), human = 'Clara places the read note on the table, then waits for the later visitor; keep her hands visible.';
  f.shot.prompt = human; f.shot.promptProvenance = directorPromptProvenance('Old draft.', 'Old compiled direction.');
  f.project.plan.shots.push({ ...structuredClone(f.shot), id: 'true_final', action: 'The later visitor arrives.' });
  f.controls.provider = () => failedReply({ end_state: { verdict: 'failed', evidence: 'C6 still shows the note held above the table.', correction: 'Finish with the read note visibly resting on the table.' } });
  const result = await f.inspector.inspect(f);
  const expected = parseTransport(f.calls.find(call => call.schema.properties.verdicts).messages[1].content[0].text).expected;
  assert.equal(expected.finalShot, false); assert.equal(expected.shot.authoredPrompt, human);
  assert.equal(result.passed, false); assert.equal(result.checks.end_state, false); assert.match(result.repairPrompt, /note visibly resting on the table/);
});

test('the true final shot still requires the complete film ending and preserves a failed ending verdict', async () => {
  const f = await fixture(), ending = 'Clara visibly places the read note on the table and turns toward the arriving visitor.';
  f.project.story.endingPrompt = ending;
  f.controls.provider = request => {
    const expected = parseTransport(request.messages[1].content[0].text).expected;
    assert.equal(expected.finalShot, true); assert.equal(expected.finalShotId, f.shot.id); assert.equal(expected.endingScope, 'final-film-ending'); assert.equal(expected.endingPrompt, ending);
    assert.match(request.messages[0].content, /this is the true final shot \(expected.finalShot=true\)/);
    assert.match(request.messages[0].content, /requires the visible completed film ending/);
    return failedReply({ ending: { verdict: 'uncertain', evidence: 'C6 does not establish the required turn toward the visitor.', correction: 'Visibly complete the authored turn toward the arriving visitor after placing the note.' } });
  };
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, false); assert.equal(result.checks.ending, false); assert.equal(result.sampleInspectionAttempts.length, 1, 'a valid semantic failure is not reformatted');
  assert.match(result.repairPrompt, /complete the authored turn/);
});

test('scoped reviewed final pixels judge current closing while preserving original ending and all genuine negatives', async () => {
  const original = 'Earlier Clara looks up and smiles as she accepts the journey. The closing view shows her continuing calmly.',
    current = 'Clara stands with her hands at her sides. The camera pans across the same room.';
  const f = automaticShot(await fixture(), '', { sourceAction: current });
  f.project.story.endingPrompt = original;
  bindReviewedProductionFixture(f.project, { originalStory: original, reviewer: f.reviewModel }); approvedOpening(f);
  const negative = { verdict: 'uncertain', evidence: 'C6 does not establish the approved current closing result.',
    correction: 'Show the approved lasting closing result in the current final picture.' };
  f.controls.provider = request => {
    const data = parseTransport(request.messages[1].content[0].text), expected = data.expected;
    assert.equal(expected.finalShot, true); assert.equal(expected.endingPrompt, original);
    assert.equal(expected.physicalRequirementAuthority.sourcePassage.sourceText, current);
    assert.equal(expected.physicalRequirementAuthority.reviewedPlan.sourceCoverage.canonicalEnding.sourceEndingPrompt, original);
    assert.match(request.messages[0].content, /transient gestures allocated to earlier shots need not replay here/);
    assert.match(request.messages[0].content, /Earlier acts require their own actual take QA, never textual approval or this verdict/);
    assert.match(request.messages[0].content, /C6 must establish required current END picture\/results/);
    assert.doesNotMatch(request.messages[0].content, /require the original expected\.endingPrompt/);
    return failedReply({ ending: structuredClone(negative) });
  };
  const before = structuredClone(f.project), result = await f.inspector.inspect({ ...f, previousTake: undefined });
  assert.equal(result.passed, false); assert.equal(result.checks.ending, false);
  assert.deepEqual(result.sampleInspection.verdicts.ending, negative);
  assert.deepEqual(result.sampleInspectionAttempts[0].raw.verdicts.ending, negative);
  assert.equal(result.sampleInspectionAttempts.length, 1);
  assert.equal(result.reviewInputDiagnostics.expected.physicalRequirementAuthority.reviewedPlan.originalStory, original);
  assert.deepEqual(f.project, before, 'scope instructions cannot revise source, approved Plan or receipts to adopt footage');
});

test('a non-final contract records N/A without converting any old raw ending failure into approval', async () => {
  const raw = failedReply({ end_state: { verdict: 'uncertain', evidence: 'C6 cannot establish the note placed on the table.', correction: 'Show the note visibly resting on the table at the current ending.' } });
  delete raw.verdicts.ending;
  const result = normalizeDirectorTakeInspection(raw, { finalShot: false });
  assert.equal(result.passed, false); assert.equal(result.checks.end_state, false); assert.equal(result.checks.ending, true);
  assert.equal(result.verdicts.ending, undefined); assert.deepEqual(result.endingApplicability, { applicable: false, reason: 'not-final-shot' });
  for (const oldRaw of [pass(), failedReply({ ending: { verdict: 'uncertain', evidence: 'The first clip does not yet show the later film revelation.', correction: 'Show the future revelation now.' } })]) {
    const original = structuredClone(oldRaw);
    assert.throws(() => normalizeDirectorTakeInspection(oldRaw, { finalShot: false }), { code: 'director_take_inspection_invalid' });
    assert.deepEqual(oldRaw, original);
  }
  const f = await fixture(); f.project.plan.shots.push({ ...structuredClone(f.shot), id: 'true_final' });
  f.controls.exactResponse = true;
  const rejectedOldRaw = failedReply({ ending: { verdict: 'uncertain', evidence: 'The first clip does not yet show the later film revelation.', correction: 'Show the future revelation now.' } });
  f.controls.provider = () => rejectedOldRaw;
  await assert.rejects(f.inspector.inspect(f), error => {
    assert.equal(error.code, 'director_take_inspection_invalid'); assert.equal(error.takeInspectionAttempts.length, 2);
    assert.ok(error.takeInspectionAttempts.every(attempt => attempt.raw.verdicts.ending.verdict === 'uncertain'));
    return true;
  });
  assert.equal(f.calls.length, 5); assert.match(parseTransport(qaCalls(f)[1].messages[1].content[0].text).correction, /all 6 requested visual verdicts/);
});

test('matching previous boundaries cannot hide wardrobe drift, inherited extra cast, repeated action or a missing physical ending', async () => {
  const f = await fixture(); f.controls.provider = () => failedReply({
    identity: { verdict: 'failed', evidence: 'Bob and gray pullover change into long hair and beige cardigan.', correction: 'Keep canonical bob and gray pullover.' },
    cast: { verdict: 'failed', evidence: 'An unlisted animal persists even though the boundary matches.', correction: 'Show only the authored person and her canonical reflection.' },
    causal_action: { verdict: 'failed', evidence: 'The completed note reveal is repeated instead of reading once.', correction: 'Open and read the already held note once.' },
    ending: { verdict: 'failed', evidence: 'The physical note set-down is absent.', correction: 'Finish by setting the read note on the table in the static medium shot.' },
  }, 'The sampled actor changes cardigan, an extra animal persists, the note is raised again, and the last frame lacks the set-down.');
  const result = await f.inspector.inspect(f); assert.equal(result.passed, false); assert.equal(result.checks.transition, true); assert.equal(result.issues.length, 4); assert.match(result.repairPrompt, /already held/);
  assert.match(f.calls.find(call => call.schema.properties.verdicts).messages[0].content, /matching boundary alone cannot pass an inherited defect/); assert.match(f.calls.find(call => call.schema.properties.verdicts).messages[0].content, /cannot prove every intervening frame or audio/);
});

test('identity prompt follows front-side-back visibility while genuine wardrobe drift, extra cast and uncertainty remain negative', async () => {
  const defects = {
    identity: { verdict: 'failed', evidence: 'C4 has a different visible coat shape and long hair rather than the canonical short bob.', correction: 'Restore the canonical coat shape and short bob throughout the current action.' },
    cast: { verdict: 'failed', evidence: 'A distinct extra body stands beside the actor in C3; it is not that actor turning.', correction: 'Depict the current planned actor without the unplanned separate body.' },
    causal_action: { verdict: 'uncertain', evidence: 'The required note-opening action is occluded and cannot be established from the sampled frames.', correction: 'Make the required note-opening action visibly established in the current shot.' },
  };
  const f = await fixture(), before = structuredClone(f.project);
  f.controls.provider = () => failedReply(defects);
  const result = await f.inspector.inspect(f), request = qaCalls(f)[0], expected = parseTransport(request.messages[1].content[0].text).expected;
  assert.match(request.messages[0].content, /Follow each actor through front, side and back views/);
  assert.match(request.messages[0].content, /Inner coat panels or a shirt can become occluded as that person turns/);
  assert.match(request.messages[0].content, /visible hairstyle, coat shape and chronological evidence/);
  assert.match(request.messages[0].content, /rather than treating that occlusion alone as a new actor or wardrobe replacement/);
  assert.match(request.messages[0].content, /persistent changes to canonical identity, wardrobe, species or markings/);
  assert.match(request.messages[0].content, /Unintended extra people\/animals or inherited artifacts fail cast/);
  assert.match(request.messages[0].content, /if a REQUIRED action\/identity\/state cannot be established from these pixels, return verdict uncertain/);
  assert.match(request.messages[0].content, /passed has correction empty; failed or uncertain has a positive concrete correction/);
  assert.deepEqual(expected.cast[0].appearance, before.story.characters[0].appearance);
  assert.equal(result.passed, false); assert.deepEqual(result.issues.map(issue => issue.code), ['identity', 'cast', 'causal_action']);
  for (const [category, verdict] of Object.entries(defects)) {
    assert.deepEqual(result.verdicts[category], verdict); assert.equal(result.checks[category], false);
    assert.ok(result.repairPrompt.includes(verdict.correction));
  }
  assert.equal(qaCalls(f).length, 1, 'clarification adds no correction call or verdict override');
  assert.deepEqual(f.project, before);
});

test('inspection compares planned reflections and quiet camera reveals faithfully while unintended extra actors remain failed cast', async () => {
  const f = await fixture();
  const authored = 'Clara waits motionless beside the glass. A slow lateral camera reveal shows her reflection with the same short bob and gray pullover.';
  Object.assign(f.shot, { prompt: authored, promptProvenance: directorPromptProvenance('Earlier generated direction.', 'Earlier compiled direction.'),
    action: 'Clara waits motionless as the camera reveals her reflected face.', endState: 'The glass shows the same Clara beside the window.',
    camera: { shotSize: 'medium', angle: 'eye-level', movement: 'pan' } });
  f.project.story.endingPrompt = f.shot.endState;
  f.controls.provider = () => ({ ...pass(), description: 'Explicit mocked fidelity verdict for the authored quiet reflection and camera reveal.' });
  const valid = await f.inspector.inspect(f);
  assert.equal(valid.passed, true);
  const request = f.calls.find(call => call.schema.properties.verdicts), expected = parseTransport(request.messages[1].content[0].text).expected;
  assert.equal(expected.shot.authoredPrompt, authored); assert.equal(expected.requiredCastCount, 1);
  assert.equal(expected.shot.action, f.shot.action); assert.equal(expected.shot.camera.movement, 'pan');
  assert.match(request.messages[0].content, /planned reflection or repeated appearance depicts that same canonical identity/);
  assert.match(request.messages[0].content, /Planned quiet behavior and camera reveals are valid when they fulfill the authored shot/);
  assert.match(request.messages[0].content, /required physical action must visibly progress and cannot be replaced by a camera-only substitute/);
  assert.doesNotMatch(request.messages[0].content, /exact listed identities once each/);
  f.controls.provider = () => failedReply({ cast: { verdict: 'failed', evidence: 'An unintended second identity appears beside Clara.', correction: 'Render the planned Clara and her glass reflection with the same identity.' } }, 'The mock observes another unplanned actor next to Clara, separate from the authored glass reflection.');
  const invalid = await f.inspector.inspect(f);
  assert.equal(invalid.passed, false); assert.equal(invalid.checks.cast, false); assert.equal(invalid.issues[0].code, 'cast');
});

test('every visual authority branch preserves represented figures while unresolved physical roles remain a hard cast rejection', async () => {
  for (const mode of ['manual-story', 'source-grounded-new-set', 'reviewed-production-plan']) {
    const action = 'Clara stands beside a wall display showing an image of her earlier self. The camera reveals the display.';
    const f = mode === 'manual-story' ? await fixture() : automaticShot(await fixture(), '', { sourceAction: action });
    if (mode === 'manual-story') f.shot.action = action;
    if (mode === 'reviewed-production-plan') bindReviewedProductionFixture(f.project, { reviewer: f.reviewModel });
    if (mode !== 'manual-story') approvedOpening(f);
    let pairIndex = 0;
    f.controls.observe = () => { const value = boundaryObservation();
      for (const [key, index] of [['first', pairIndex * 2], ['last', pairIndex * 2 + 1]]) {
        value[key].subjectCount = index === 3 ? 2 : 1;
        value[key].facts = { scene: 'The same room and wall display are visible.',
          subjects: index === 3 ? 'Two figures are visible in the current picture.' : 'One figure is visible in the current picture.',
          relations: index === 3 ? 'The second figure has no clear visible link to the display.' : 'The figure stands beside the wall display.' };
      }
      pairIndex++; return value; };
    const defect = { verdict: 'uncertain', evidence: 'C4 shows a second figure with no established representational relationship.',
      correction: 'Show the authored display image with a clear surface relationship while preserving Clara.' };
    f.controls.provider = () => failedReply({ cast: defect });
    const before = structuredClone(f.project), result = await f.inspector.inspect({ ...f, ...(mode !== 'manual-story' ? { previousTake: undefined } : {}) });
    const call = qaCalls(f)[0], packet = parseTransport(call.messages[1].content[0].text);
    assert.match(call.messages[0].content, /Distinguish physical participants from source-authored reflections|Interpret reflections\/photos\/screens\/visions\/repeated appearances through canonical identity/);
    assert.match(call.messages[0].content, /reflections, photographs, screens or visions|reflections\/photos\/screens\/visions/);
    assert.match(call.messages[0].content, /source wording alone is not pixel proof|Expected text\/R tiles supply no unseen hands, figures or events/);
    assert.match(call.messages[0].content, /Keywords\/count equality cannot approve them|Zero\/equal counts or keywords alone prove no approval/);
    assert.equal(packet.expected.shot.action, action); assert.equal(packet.expected.requiredCastCount, 1);
    assert.deepEqual(packet.castCountLedger.observedC1ToC6, [1, 1, 1, 2, 1, 1]);
    assert.deepEqual(packet.blindFrameObservations, { frames: result.frameObservations.frames, pairs: result.frameObservations.pairs, displayedTrim: result.displayedTrim });
    assert.equal(result.passed, false); assert.equal(result.checks.cast, false); assert.deepEqual(result.verdicts.cast, defect);
    assert.deepEqual(result.sampleInspectionAttempts[0].raw.verdicts.cast, defect);
    assert.ok(result.issues.some(issue => issue.code === 'cast')); assert.ok(result.repairPrompt.includes(defect.correction));
    assert.equal(qaCalls(f).length, 1, 'a representation word cannot trigger a retry for approval');
    assert.deepEqual(f.project, before);
  }
});

test('temporal cast boundaries preserve a planned entrance instead of requiring the whole-shot union in every frame', async () => {
  const f = await fixture(), clara = { id: 'clara', position: 'beside the table', facing: 'toward the window', travel: 'none', pose: 'standing still' }, visitor = { id: 'visitor', position: 'beside the doorway', facing: 'toward Clara', travel: 'into the room', pose: 'standing' };
  f.project.story.characters.push({ id: 'visitor', name: 'Visitor', appearance: 'Close-cropped hair and a navy jacket' });
  f.project.materials.artifacts.push({ id: 'film_visitor', kind: 'character', entityId: 'visitor', sourceId: 'image_visitor', environmentId: 'author' });
  f.shot.generatedReferenceIds.push('film_visitor');
  Object.assign(f.shot, { characterIds: ['clara', 'visitor'], action: 'A visitor enters through the doorway while the camera reveals the doorway.',
    camera: { shotSize: 'medium', angle: 'eye-level', movement: 'pan' }, continuity: { groupId: 'group', start: { actors: [clara], props: [] }, end: { actors: [clara, visitor], props: [] }, transitionReason: 'The visitor visibly enters through the doorway.' } });
  f.shot.startState = directorContinuityStateText(f.shot.continuity.start); f.shot.endState = directorContinuityStateText(f.shot.continuity.end); f.project.story.endingPrompt = f.shot.endState;
  f.controls.observe = () => { const value = boundaryObservation(); value.last.subjectCount = 2; value.last.facts = 'Clara remains beside the table while the visitor is visible beside the doorway.'; return value; };
  const result = await f.inspector.inspect(f), expected = parseTransport(f.calls.find(call => call.schema.properties.verdicts).messages[1].content[0].text).expected;
  assert.equal(result.passed, true, 'mocked verdict isolates temporal contract delivery, not native quality');
  assert.equal(expected.requiredCastCount, 2); assert.deepEqual(expected.boundaryRequirements.castTiming, { wholeShotIds: ['clara', 'visitor'], startIds: ['clara'], endIds: ['clara', 'visitor'] });
  const ledger = parseTransport(f.calls.find(call => call.schema.properties.verdicts).messages[1].content[0].text).castCountLedger;
  assert.deepEqual(ledger.requiredIds, { union: ['clara', 'visitor'], start: ['clara'], end: ['clara', 'visitor'] });
  assert.deepEqual(ledger.requiredCounts, { union: 2, start: 1, end: 2 });
  assert.deepEqual(ledger.observedC1ToC6, [1, 2, 1, 2, 1, 2]);
  assert.deepEqual(ledger.endpointDifferences, { start: 0, end: 0 });
  assert.deepEqual(expected.boundaryRequirements.actorChanges, [{ id: 'clara', changedFields: [] }, { id: 'visitor', changedFields: ['position', 'facing', 'travel', 'pose'] }]);
  assert.deepEqual(expected.shot.continuity, f.shot.continuity); assert.deepEqual(parseTransport(judgeCall(f).messages[1].content).currentAuthority.boundaryRequirements, expected.boundaryRequirements);
  assert.match(f.calls.find(call => call.schema.properties.verdicts).messages[0].content, /whole-shot union, not a count required in ALL six frames/); assert.match(judgeCall(f).messages[0].content, /whole-shot identity union need not appear in both endpoints/);
  const exited = structuredClone(f.shot); exited.continuity.end.actors = []; exited.endState = directorContinuityStateText(exited.continuity.end);
  assert.deepEqual(directorTakeBoundaryAuthority(f.project, exited).boundaryRequirements.departedActorIds, ['clara']);
});

test('a planned close-up keeps the complete unchanged world ledger without making offscreen body parts final visual requirements', async () => {
  const f = await fixture(), actor = { id: 'clara', position: 'beside the table', facing: 'toward the window', travel: 'none', pose: 'standing with hands at sides' }, prop = { id: 'note', exists: true, location: 'on the table', ownerId: '', visibility: 'offscreen' };
  f.shot.continuity = { groupId: 'group', start: { actors: [actor], props: [prop] }, end: { actors: [structuredClone(actor)], props: [structuredClone(prop)] }, transitionReason: 'The camera moves closer to the visible face.' };
  Object.assign(f.shot, { action: 'Clara remains still while the camera moves from medium framing to a close view of her face.', camera: { shotSize: 'close-up', angle: 'eye-level', movement: 'push-in' } });
  f.shot.startState = directorContinuityStateText(f.shot.continuity.start); f.shot.endState = directorContinuityStateText(f.shot.continuity.end); f.project.story.endingPrompt = f.shot.endState;
  f.controls.observe = () => { const value = boundaryObservation(); value.last.framing = 'face-close-up'; value.last.bodyRegions = Object.fromEntries(Object.keys(value.last.bodyRegions).map(region => [region, region === 'head' ? 'visible' : 'outside-frame'])); value.last.facts = 'Clara has the same face and facing direction in a close-up; hands and legs are outside the crop.'; value.framingChange = 'closer'; return value; };
  f.controls.judge = () => ({ ...boundaryPass(), requiredEndVisibility: { ...boundaryPass().requiredEndVisibility, requiredBodyRegions: ['head'] } });
  const result = await f.inspector.inspect(f), authority = parseTransport(judgeCall(f).messages[1].content).currentAuthority;
  assert.equal(result.passed, true, 'the supplied mock explicitly judges only the required face cue');
  assert.equal(authority.boundaryRequirements.endStateOrigin, 'rendered-ledger'); assert.deepEqual(authority.boundaryRequirements.actorChanges, [{ id: 'clara', changedFields: [] }]); assert.deepEqual(authority.boundaryRequirements.propChanges, [{ id: 'note', changedFields: [] }]);
  assert.deepEqual(authority.shot.continuity, f.shot.continuity); assert.equal(authority.shot.endState, f.shot.endState); assert.match(authority.shot.endState, /standing with hands at sides/);
  assert.match(judgeCall(f).messages[0].content, /planned close-up need not reprove unchanged offscreen/); assert.match(f.calls.find(call => call.schema.properties.verdicts).messages[0].content, /initialState is the historical film-start state/);
  const explicit = structuredClone(f.shot); explicit.endState += '\nBoth hands must remain visible at the sides.';
  const complete = directorTakeBoundaryAuthority(f.project, explicit); assert.equal(complete.boundaryRequirements.endStateOrigin, 'explicit-prose'); assert.equal(complete.shot.endState, explicit.endState);
});

test('new hidden custody cannot borrow the unchanged-pose allowance or a false passed boundary verdict', async () => {
  const f = await fixture(), actor = { id: 'clara', position: 'beside the table', facing: 'toward the window', travel: 'none', pose: 'standing' }, prop = { id: 'note', exists: true, location: 'on the table', ownerId: '', visibility: 'offscreen' };
  f.shot.continuity = { groupId: 'group', start: { actors: [actor], props: [prop] }, end: { actors: [structuredClone(actor)], props: [{ ...prop, location: 'in Clara hand', ownerId: 'clara' }] } };
  f.shot.startState = directorContinuityStateText(f.shot.continuity.start); f.shot.endState = directorContinuityStateText(f.shot.continuity.end); f.shot.action = 'Clara picks up the note from the table.';
  f.controls.observe = () => { const value = boundaryObservation(); value.last.framing = 'head-and-shoulders'; value.last.bodyRegions.hands = value.last.bodyRegions.hips = value.last.bodyRegions.legs = value.last.bodyRegions.feet = 'outside-frame'; value.last.facts = 'Only Clara head and shoulders are visible; neither hands nor the note can be seen.'; return value; };
  f.controls.judge = request => {
    const authority = parseTransport(request.messages[1].content).currentAuthority;
    assert.deepEqual(authority.boundaryRequirements.propChanges, [{ id: 'note', changedFields: ['location', 'ownerId'] }]); assert.deepEqual(authority.shot.continuity.end.props, f.shot.continuity.end.props);
    assert.match(request.messages[0].content, /hidden changed facts cannot pass by assuming continuity/); return boundaryPass();
  };
  const result = await f.inspector.inspect(f); assert.equal(result.passed, false); assert.equal(result.checks.end_state, false); assert.equal(result.boundaryInspection.verdicts.requiredEndVisibility.verdict, 'uncertain');
  assert.equal(result.boundaryInspection.rawJudgment.requiredEndVisibility.verdict, 'passed'); assert.equal(f.calls.length, 5); assert.deepEqual(result.boundaryInspection.verdicts.requiredEndVisibility.requiredBodyRegions, ['hands']);
});

async function visibleCastFixture() {
  const f = await fixture(), clara = { id: 'clara', position: 'at the window', facing: 'toward Erik', travel: 'none', pose: 'standing with hands relaxed' }, erik = { id: 'erik', position: 'at the table', facing: 'toward Clara', travel: 'none', pose: 'standing with hands at sides' };
  f.project.story.characters.push({ id: 'erik', name: 'Erik', appearance: 'Short brown hair and a dark blue sweater' });
  f.project.materials.artifacts.push({ id: 'film_erik', kind: 'character', entityId: 'erik', sourceId: 'image_erik', environmentId: 'author' });
  f.shot.generatedReferenceIds.push('film_erik');
  Object.assign(f.shot, { characterIds: ['clara', 'erik'], action: 'Clara waits while the camera holds her face in close-up.', camera: { shotSize: 'close-up', angle: 'eye-level', movement: 'static', focusEntityId: 'clara', frameCast: { startIds: ['clara'], endIds: ['clara'] } },
    continuity: { groupId: 'group', start: { actors: [clara, erik], props: [] }, end: { actors: [structuredClone(clara), structuredClone(erik)], props: [] }, transitionReason: '' } });
  f.shot.startState = directorContinuityStateText(f.shot.continuity.start); f.shot.endState = directorContinuityStateText(f.shot.continuity.end);
  f.shot.prompt = 'Current compiled close-up directions.'; f.shot.promptProvenance = directorPromptProvenance(f.shot.prompt, f.shot.prompt);
  f.controls.observe = () => {
    const value = boundaryObservation();
    for (const frame of [value.first, value.last]) { frame.framing = 'face-close-up'; frame.bodyRegions = Object.fromEntries(Object.keys(frame.bodyRegions).map(region => [region, region === 'head' ? 'visible' : 'outside-frame'])); frame.facts = 'Clara alone is visible in a face close-up facing the right; the other scene actor is outside the crop.'; }
    return value;
  };
  f.controls.judge = () => ({ ...boundaryPass(), requiredEndVisibility: { ...boundaryPass().requiredEndVisibility, requiredBodyRegions: [] } });
  return f;
}

test('explicit camera-visible boundary cast preserves two physical actors without requiring the unchanged offscreen actor in a close-up', async () => {
  const f = await visibleCastFixture(), before = structuredClone(f.project), result = await f.inspector.inspect(f), authority = parseTransport(judgeCall(f).messages[1].content).currentAuthority;
  assert.equal(result.passed, true, 'mocked endpoint verdict tests the camera-scope contract, not native image quality');
  assert.deepEqual(authority.boundaryRequirements.castTiming, { wholeShotIds: ['clara', 'erik'], startIds: ['clara'], endIds: ['clara'], physicalStartIds: ['clara', 'erik'], physicalEndIds: ['clara', 'erik'] });
  assert.deepEqual(authority.boundaryRequirements.offscreenChangedActorIds, []); assert.deepEqual(authority.shot.continuity, f.shot.continuity); assert.equal(authority.cast.length, 2); assert.deepEqual(f.project, before);
  const overShoulder = structuredClone(f.shot); overShoulder.camera.frameCast = { startIds: ['clara', 'erik'], endIds: ['clara', 'erik'] }; overShoulder.camera.angle = 'over-shoulder';
  const sharedView = directorTakeBoundaryAuthority(f.project, overShoulder);
  assert.deepEqual(sharedView.boundaryRequirements.castTiming.startIds, ['clara', 'erik'], 'focus on Clara does not infer a single visible actor');
  assert.deepEqual(sharedView.boundaryRequirements.castTiming.endIds, ['clara', 'erik']);
});

test('camera-visible subsets cannot conceal changed offscreen actor state or newly acquired custody behind a nominal passed judgment', async () => {
  for (const changedFact of ['actor', 'custody']) {
    const f = await visibleCastFixture();
    if (changedFact === 'actor') { f.shot.continuity.end.actors[1].pose = 'holding both hands above his head'; f.shot.action = 'Erik raises both hands while Clara waits.'; }
    else { f.shot.continuity.start.props = [{ id: 'note', exists: true, location: 'on the table', ownerId: '', visibility: 'visible' }]; f.shot.continuity.end.props = [{ id: 'note', exists: true, location: 'in Erik hand', ownerId: 'erik', visibility: 'visible' }]; f.shot.action = 'Erik picks up the note while Clara waits.'; }
    f.shot.startState = directorContinuityStateText(f.shot.continuity.start); f.shot.endState = directorContinuityStateText(f.shot.continuity.end);
    const result = await f.inspector.inspect(f), authority = parseTransport(judgeCall(f).messages[1].content).currentAuthority;
    assert.deepEqual(authority.boundaryRequirements.offscreenChangedActorIds, ['erik']); assert.deepEqual(authority.shot.continuity, f.shot.continuity);
    assert.equal(result.passed, false); assert.equal(result.checks.end_state, false); assert.equal(result.boundaryInspection.verdicts.requiredEndVisibility.verdict, 'uncertain');
    assert.deepEqual(result.boundaryInspection.verdicts.requiredEndVisibility.requiredBodyRegions, [], 'actor-specific evidence cannot be waived by an empty generic body-region answer');
    assert.equal(result.boundaryInspection.rawJudgment.requiredEndVisibility.verdict, 'passed'); assert.equal(result.boundaryInspection.rawJudgment.endState.verdict, 'passed');
    assert.match(result.repairPrompt, /changed actor or custody result/); assert.equal(f.calls.length, 5);
  }
});

test('whole manual video prompt keeps its authority over generated camera-visible actor subsets', async () => {
  const f = await visibleCastFixture(), originalLedger = structuredClone(f.shot.continuity); f.shot.prompt = 'Authored override: show Clara and Erik together, both faces visible.\nKeep this complete human instruction.';
  const authority = directorTakeBoundaryAuthority(f.project, f.shot);
  assert.equal(authority.shot.authoredPrompt, f.shot.prompt); assert.deepEqual(f.shot.continuity, originalLedger, 'the saved source ledger is preserved even when it no longer owns an edited whole prompt');
  assert.equal(authority.shot.continuity, undefined); assert.equal(authority.boundaryRequirements, undefined, 'generated visible-subset requirements do not overrule the whole manual instruction');
  assert.deepEqual(authority.shot.characterIds, ['clara', 'erik']); assert.equal(authority.cast.length, 2);
});

test('a nominal composition cut cannot approve indoor-to-outdoor teleport while valid pose and expression changes remain admissible', async () => {
  const f = await fixture(); f.shot.connection = 'cut'; f.controls.provider = () => failedReply({
    transition: { verdict: 'failed', evidence: 'The take changes the planned interior into outdoor sunset without a visible bridge.', correction: 'Stay in the established room with a static medium view.' },
    ending: { verdict: 'failed', evidence: 'The required note set-down in the room is absent.', correction: 'Finish by placing the read note on the same table.' },
  }, 'C1 Clara holds the note in the room; C3 she reads it; C6 the room has dissolved into an unrelated outdoor sunset without the required set-down.');
  const failed = await f.inspector.inspect(f); assert.equal(failed.passed, false); assert.equal(failed.checks.identity, true); assert.equal(failed.issues.length, 2);
  const instruction = f.calls.find(call => call.schema.properties.verdicts).messages[0].content; assert.match(instruction, /C1→C6 evidence/); assert.match(instruction, /pose, expression, light\/perspective changes and minor texture noise alone are not identity drift/); assert.match(instruction, /an unplanned setting or physical time change remains a continuity defect even when connection says cut/);
  f.controls.provider = () => ({ ...pass(), description: 'C1 Clara holds the folded note; C3 her pose and expression change as she reads; C6 the read note rests on the table. Gray pullover, short bob and room persist.' });
  const valid = await f.inspector.inspect(f); assert.equal(valid.passed, true); assert.equal(valid.issues.length, 0);
});

test('same-group inspection cannot approve a missing prior endpoint, missing canonical identity, wrong timestamp or incomplete actual probe', async () => {
  const f = await fixture(); await assert.rejects(f.inspector.inspect({ ...f, previousTake: undefined }), { code: 'director_take_inspection_previous_required' });
  f.project.materials.artifacts = f.project.materials.artifacts.filter(item => item.kind !== 'character'); await assert.rejects(f.inspector.inspect(f), { code: 'director_take_inspection_materials_required' });
  const other = await fixture(); other.controls.mismatch = true; await assert.rejects(other.inspector.inspect(other), { code: 'director_take_inspection_frame_mismatch' });
  const invalid = await fixture(); invalid.controls.invalidProbe = true; await assert.rejects(invalid.inspector.inspect(invalid), { code: 'director_take_inspection_probe_invalid' });
  assert.equal(f.calls.length, 0); assert.equal(other.calls.length, 0); assert.equal(invalid.calls.length, 0); assert.equal(invalid.frames.length, 0);
});

test('manual state edits do not give an obsolete continuity ledger authority over the new video direction', async () => {
  for (const editedIndex of [0, 1]) {
    const f = await fixture(), edited = f.project.plan.shots[editedIndex];
    edited.continuity.stateDigest = directorContinuityStateDigest(edited);
    edited.endState = 'Clara leaves the room through a visible doorway.';
    await f.inspector.inspect({ ...f, previousTake: undefined });
    const expected = parseTransport(f.calls.find(call => call.schema.properties.verdicts).messages[1].content[0].text).expected;
    assert.equal(expected.sameGroup, false, 'both adjacent ledgers must still describe their authored states');
    assert.equal(expected[editedIndex ? 'shot' : 'previousShot'].endState, edited.endState);
    if (editedIndex) { assert.equal(expected.shot.continuity, undefined); assert.equal(expected.geometry, undefined); }
  }
});

test('source changes or cancellation during the verdict cannot yield an accepted take inspection', async () => {
  const f = await fixture(); f.controls.provider = () => { f.controls.swapped = true; return pass(); };
  await assert.rejects(f.inspector.inspect(f), { code: 'director_take_inspection_source_changed' });
  const other = await fixture(), controller = new AbortController(); other.controls.provider = () => { controller.abort(); return pass(); };
  await assert.rejects(other.inspector.inspect({ ...other, signal: controller.signal }), { name: 'AbortError' });
});

test('missing failed-verdict correction is retried once and does not count as visual approval', async () => {
  const f = await fixture(); let count = 0;
  f.controls.provider = () => failedReply({ identity: { verdict: 'failed', evidence: 'The wardrobe changes.', correction: ++count === 1 ? '' : 'Keep the canonical gray pullover throughout this take.' } });
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, false); assert.equal(result.checks.identity, false); assert.equal(result.verdicts.identity.verdict, 'failed');
  assert.equal(result.repairPrompt, 'Keep the canonical gray pullover throughout this take.');
  assert.equal(f.calls.length, 6); assert.match(parseTransport(qaCalls(f)[1].messages[1].content[0].text).correction, /failed or uncertain/);
  assert.match(parseTransport(qaCalls(f)[1].messages[1].content[0].text).correction, /identity=failed/);
  for (const value of [{ ...pass(), issues: [{ code: 'identity', message: 'Unknown' }] }, { ...pass(), repairPrompt: 'Change it' }, { ...pass(), nativeFilmQuality: 'passed' }, failedReply({ ending: { verdict: true, evidence: 'Visible result.', correction: '' } })]) assert.throws(() => normalizeDirectorTakeInspection(value), { retryableOutput: true });
});

test('a same-pixel formatting retry cannot upgrade an already observed failed or uncertain category to passed', async () => {
  for (const verdict of ['failed', 'uncertain']) {
    const f = await fixture(); let count = 0;
    f.controls.provider = () => ++count === 1 ? failedReply({ causal_action: { verdict, evidence: 'C2 shows unplanned walking while the actor should remain standing.', correction: '' } }) : pass();
    await assert.rejects(f.inspector.inspect(f), error => {
      assert.equal(error.code, 'director_take_inspection_invalid'); assert.match(error.message, /formatting retry must preserve/);
      assert.equal(error.takeInspectionAttempts.length, 2); assert.equal(error.takeInspectionAttempts[0].raw.verdicts.causal_action.verdict, verdict);
      assert.ok(error.takeInspectionAttempts.every(attempt => attempt.samplingProfile === 'grounded'));
      assert.equal(error.takeInspectionAttempts[1].raw.verdicts.causal_action.verdict, 'passed'); return true;
    });
    assert.equal(count, 2); assert.equal(f.frames.length, 7); assert.equal(qaCalls(f).length, 2);
    assert.equal(qaCalls(f)[0].messages[1].content[1].image_url.url, qaCalls(f)[1].messages[1].content[1].image_url.url);
  }
});

test('runtime parse or missing-evidence metadata is reformatted once from the same completed video, pixels and complete authority', async () => {
  for (const runtimeFailure of [false, true]) {
    const f = await fixture(), original = structuredClone(f.project); let count = 0;
    const malformed = pass(); delete malformed.verdicts.identity.evidence;
    f.controls.provider = () => {
      if (++count > 1) return failedReply({ cast: { verdict: 'failed', evidence: 'C4 visibly contains an unplanned second face.', correction: 'Render the planned actor with the canonical identity throughout the take.' } });
      if (runtimeFailure) throw Object.assign(new Error('The local AI model returned invalid structured output.'), { code: 'invalid-ai-output', statusCode: 422 });
      return malformed;
    };
    const result = await f.inspector.inspect(f);
    assert.equal(result.passed, false); assert.equal(result.checks.cast, false, 'a valid negative reformat remains a semantic rejection');
    assert.equal(count, 2); assert.equal(f.calls.length, 6); assert.equal(f.frames.length, 7, 'the completed take and preceding endpoint are extracted only once');
    const [first, second] = qaCalls(f), firstData = parseTransport(first.messages[1].content[0].text), retryData = parseTransport(second.messages[1].content[0].text);
    assert.ok(retryData.correction); delete retryData.correction;
    assert.deepEqual(retryData, firstData); assert.deepEqual(second.messages[0], first.messages[0]);
    assert.equal(second.messages[1].content[1].image_url.url, first.messages[1].content[1].image_url.url);
    assert.equal(second.schema, first.schema); assert.equal(second.modelId, first.modelId); assert.equal(second.maxTokens, first.maxTokens);
    assert.deepEqual(f.project, original); assert.equal(result.sampleInspectionAttempts.length, 2);
    assert.ok(f.calls.every(request => request.samplingProfile === 'grounded'));
    assert.ok(result.sampleInspectionAttempts.every(attempt => attempt.samplingProfile === 'grounded'));
    assert.ok(result.frameObservations.attempts.every(pair => pair.attempts.every(attempt => attempt.samplingProfile === 'grounded')));
    assert.ok(result.boundaryInspection.judgmentAttempts.every(attempt => attempt.samplingProfile === 'grounded'));
    assert.equal(result.sampleInspectionAttempts[1].raw.verdicts.cast.verdict, 'failed');
    if (runtimeFailure) assert.equal(result.sampleInspectionAttempts[0].error.code, 'invalid-ai-output');
    else assert.deepEqual(result.sampleInspectionAttempts[0].raw, { verdicts: malformed.verdicts }, 'the relevant malformed verdict metadata remains inspectable without recording unrelated output');
  }
});

test('two malformed QA responses fail without a third request or invented approval', async () => {
  const f = await fixture(), malformed = pass(); delete malformed.verdicts.identity.evidence;
  f.controls.provider = () => malformed;
  await assert.rejects(f.inspector.inspect(f), error => {
    assert.equal(error.code, 'director_take_inspection_invalid'); assert.equal(error.takeInspectionAttempts.length, 2);
    assert.ok(error.takeInspectionAttempts.every(attempt => attempt.raw.verdicts.identity.evidence === undefined));
    return true;
  });
  assert.equal(f.calls.length, 5); assert.equal(f.frames.length, 7);
});

test('network, timeout, unavailable model and cancellation errors cannot enter the QA metadata reformat loop', async () => {
  for (const cause of [
    { code: 'ai-generation-failed', statusCode: 503 }, { code: 'ai-generation-timeout', statusCode: 408 },
    { code: 'model-not-installed', statusCode: 409 }, { code: 'ai-context-too-large', statusCode: 400 },
    { code: 'generation-cancelled', statusCode: 499 }, { name: 'AbortError' },
  ]) {
    const f = await fixture(), failure = Object.assign(new Error('The analysis operation cannot continue.'), cause, { retryableOutput: true });
    f.controls.provider = () => { throw failure; };
    await assert.rejects(f.inspector.inspect(f), error => error === failure);
    assert.equal(f.calls.length, 4, `${cause.code || cause.name} is not malformed output`);
  }
});

test('reformat reserves the complete schema, correction and authored facts or fails before a second model request', async () => {
  const baseline = await fixture(); await baseline.inspector.inspect(baseline);
  const estimate = value => { let ascii = 0, unicode = 0; for (const char of String(value)) char.codePointAt(0) < 128 ? ascii++ : unicode += Math.max(2, Math.ceil(Buffer.byteLength(char) / 2)); return Math.ceil(ascii / 3 + unicode); };
  const initial = baseline.calls.find(call => call.schema.properties.verdicts), initialBudget = estimate(initial.messages[0].content) + estimate(initial.messages[1].content[0].text) + estimate(JSON.stringify(initial.schema)) + 1024 + initial.maxTokens + 256;
  const f = await fixture(), original = structuredClone(f.project); f.model.context = initialBudget;
  f.controls.provider = () => { throw Object.assign(new Error('Invalid evidence field. '.padEnd(500, 'x')), { code: 'invalid-ai-output', statusCode: 422 }); };
  await assert.rejects(f.inspector.inspect(f), { code: 'director_take_inspection_context_too_large', statusCode: 413 });
  assert.equal(f.calls.length, 4); assert.deepEqual(f.project, original); assert.equal(f.shot.action, original.plan.shots[1].action);
});

test('each stable raw verdict preserves every failed or uncertain fact while the app enforces conditional correction semantics', () => {
  assert.deepEqual(Object.keys(directorTakeInspectionSchema.properties), ['verdicts', 'description']);
  const raw = failedReply({
    identity: { verdict: 'failed', evidence: 'C4 changes the canonical short gray hair into long black hair.', correction: 'Preserve the canonical short gray hair in all six displayed states.' },
    end_state: { verdict: 'uncertain', evidence: 'C6 crops out the newly held note, so its changed custody cannot be verified.', correction: 'Finish with the acquired note visibly held in the required hand.' },
  });
  assert.equal(validateLocalAiOutput(raw, directorTakeInspectionSchema), raw);
  const normalized = normalizeDirectorTakeInspection(raw);
  assert.equal(normalized.passed, false); assert.equal(normalized.checks.identity, false); assert.equal(normalized.checks.end_state, false); assert.equal(normalized.checks.cast, true);
  assert.deepEqual(normalized.issues, [{ code: 'identity', message: raw.verdicts.identity.evidence }, { code: 'end_state', message: raw.verdicts.end_state.evidence }]);
  assert.equal(normalized.repairPrompt, raw.verdicts.identity.correction + '\n' + raw.verdicts.end_state.correction);
  assert.deepEqual(normalized.verdicts, raw.verdicts); assert.equal(normalized.verdicts.end_state.verdict, 'uncertain');
  for (const invalid of [
    failedReply({ cast: { verdict: 'passed', evidence: 'The single planned identity is visible.', correction: 'Add another actor.' } }),
    failedReply({ cast: { verdict: 'passed', evidence: 'The single planned identity is visible.', correction: 'None' } }),
    failedReply({ cast: { verdict: 'passed', evidence: 'The single planned identity is visible.', correction: ' ' } }),
    failedReply({ cast: { verdict: 'failed', evidence: 'A distinct second face is visible.', correction: '' } }),
    failedReply({ cast: { verdict: 'uncertain', evidence: 'The apparent extra face cannot be resolved.', correction: ' ' } }),
  ]) {
    assert.throws(() => validateLocalAiOutput(invalid, directorTakeInspectionSchema), { code: 'invalid-ai-output' });
    assert.throws(() => normalizeDirectorTakeInspection(invalid), { code: 'director_take_inspection_invalid', retryableOutput: true });
  }
  for (const invalid of [
    failedReply({ cast: { verdict: 'failed', evidence: ' ', correction: 'Show the canonical actor clearly.' } }),
    failedReply({ cast: { verdict: 'failed', evidence: 'A distinct second face is visible.', correction: 'x'.repeat(221) } }),
    failedReply({ cast: { verdict: 'failed', evidence: 'A distinct second face is visible.', correction: 'Show the canonical actor clearly.', passed: true } }),
    { ...pass(), verdicts: Object.fromEntries(Object.entries(pass().verdicts).filter(([category]) => category !== 'ending')) },
  ]) {
    assert.throws(() => validateLocalAiOutput(invalid, directorTakeInspectionSchema), { code: 'invalid-ai-output' });
    assert.throws(() => normalizeDirectorTakeInspection(invalid), { code: 'director_take_inspection_invalid', retryableOutput: true });
  }
});

test('shared complete native verdict branches enforce correction metadata while retaining every evidence and correction bound', () => {
  assert.deepEqual(Object.keys(directorTakeInspectionSchema.$defs), ['takeVerdict', 'cameraVerdict']);
  for (const [category, reference] of Object.entries(directorTakeInspectionSchema.properties.verdicts.properties)) {
    assert.deepEqual(Object.keys(reference), ['$ref']);
    const union = directorTakeInspectionSchema.$defs[category === 'camera' ? 'cameraVerdict' : 'takeVerdict'];
    assert.deepEqual(Object.keys(union), ['oneOf']); assert.equal(union.oneOf.length, 2);
    for (const schema of union.oneOf) {
      assert.equal(schema.type, 'object'); assert.deepEqual(schema.required, ['verdict', 'evidence', 'correction']);
      assert.equal(schema.additionalProperties, false); assert.deepEqual(Object.keys(schema.properties), ['verdict', 'evidence', 'correction']);
      assert.match(schema.properties.evidence.pattern, /\{0,199\}/);
      assert.equal(schema.properties.evidence.maxLength, 200);
      if (schema.properties.verdict.enum[0] === 'passed') assert.deepEqual(schema.properties.correction.enum, ['']);
      else { assert.deepEqual(schema.properties.verdict.enum, ['failed', 'uncertain']); assert.equal(schema.properties.correction.maxLength, category === 'camera' ? 160 : 220); assert.equal(schema.properties.correction.minLength, 1); }
    }
    for (const verdict of ['passed', 'failed', 'uncertain']) {
        const schema = { ...reference, $defs: directorTakeInspectionSchema.$defs };
        const record = { verdict, evidence: 'C6 visibly retains the canonical actor and required physical result.', correction: verdict === 'passed' ? '' : 'Show the required physical result clearly at the displayed ending.' };
        assert.equal(validateLocalAiOutput(record, schema), record);
        assert.equal(normalizeDirectorTakeInspection(failedReply({ [category]: record })).verdicts[category].verdict, verdict);
        for (const invalid of [
          { verdict: record.verdict, correction: record.correction },
          { ...record, evidence: ' ' },
          { ...record, evidence: 'x'.repeat(201) },
          { ...record, correction: null },
          { ...record, passed: true },
        ]) assert.throws(() => validateLocalAiOutput(invalid, schema), { code: 'invalid-ai-output' });
    }
  }
});

test('recorded take10 incompatible metadata remains rejected with both unchanged raw attempts and no approval', async () => {
  const raw = [
    failedReply({ end_state: { verdict: 'uncertain', evidence: 'The final required state or action is not specified for C6.', correction: '' } }),
    failedReply({ identity: { verdict: 'passed', evidence: 'Subject maintains consistent appearance (f15) across C1-C6, showing weathered fisherman with scar, short light-colored hair, and dark jacket. Wardrobe is consistent despite framing changes (o22 -> o20', correction: 'The identity is preserved across all frames.' },
      end_state: { verdict: 'uncertain', evidence: 'The provided data does not establish a clear ending state, only the final sampled frame C6. The expected state mentions a future event (dawn, smile, turn), which is not present in the sampled frames.', correction: 'end_state=uncertain' } }),
  ];
  const before = structuredClone(raw);
  for (const value of raw) {
    assert.throws(() => validateLocalAiOutput(value, directorTakeInspectionSchema), { code: 'invalid-ai-output' });
    assert.throws(() => normalizeDirectorTakeInspection(value), { code: 'director_take_inspection_invalid', retryableOutput: true });
  }
  const f = await fixture(); let count = 0; f.controls.provider = () => raw[count++];
  await assert.rejects(f.inspector.inspect(f), error => {
    assert.equal(error.code, 'director_take_inspection_invalid'); assert.equal(error.takeInspectionAttempts.length, 2);
    for (const [index, attempt] of error.takeInspectionAttempts.entries()) assert.deepEqual(attempt.raw.verdicts, raw[index].verdicts);
    return true;
  });
  assert.equal(count, 2); assert.equal(qaCalls(f).length, 2); assert.equal(judgeCall(f), undefined);
  assert.equal(qaCalls(f)[0].messages[1].content[1].image_url.url, qaCalls(f)[1].messages[1].content[1].image_url.url);
  assert.deepEqual(raw, before);
});

test('the recorded f997 branch-format error gets only one complete same-pixel retry and preserves a resulting real rejection', async () => {
  const f = await fixture(); let count = 0;
  f.controls.provider = () => {
    if (++count === 1) throw Object.assign(new Error('AI output $.verdicts.causal_action must match exactly one allowed response branch.'), { code: 'invalid-ai-output', statusCode: 422 });
    return failedReply({ causal_action: { verdict: 'uncertain', evidence: 'C2 shows unplanned walking instead of the required neutral standing pose.', correction: 'Keep the actor standing neutrally during the room pan with the authored hands at sides.' } });
  };
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, false); assert.equal(result.verdicts.causal_action.verdict, 'uncertain');
  assert.equal(qaCalls(f).length, 2); assert.equal(f.frames.length, 7); assert.equal(result.sampleInspectionAttempts.length, 2);
  const [first, retry] = qaCalls(f), initialData = parseTransport(first.messages[1].content[0].text), retryData = parseTransport(retry.messages[1].content[0].text);
  assert.match(retryData.correction, /causal_action.*response branch/); delete retryData.correction;
  assert.deepEqual(retryData, initialData); assert.equal(retry.schema, first.schema); assert.equal(JSON.stringify(first.schema).includes('oneOf'), true);
  assert.equal(retry.messages[1].content[1].image_url.url, first.messages[1].content[1].image_url.url);
});

test('malformed app metadata diagnostics retain only relevant verdict fields, not echoed authored text or unrelated payloads', async () => {
  const f = await fixture(); let count = 0;
  f.controls.provider = () => {
    const reply = failedReply({ causal_action: { verdict: 'failed', evidence: 'The actual sampled actor walks instead of standing.', correction: ++count === 1 ? '' : 'Keep the actor standing during the authored room pan.' } }, 'PRIVATE_DESCRIPTION_SENTINEL');
    if (count === 1) reply.privateHumanScript = 'PRIVATE_HUMAN_SCRIPT_SENTINEL';
    return reply;
  };
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, false); assert.equal(result.sampleInspectionAttempts[0].raw.verdicts.causal_action.verdict, 'failed');
  assert.deepEqual(Object.keys(result.sampleInspectionAttempts[0].raw), ['verdicts']);
  assert.equal(JSON.stringify(result.sampleInspectionAttempts).includes('PRIVATE_'), false);
});

test('seven maximal complete corrections fit the public repair limit and semantic uncertainty is not retried for a pass', async () => {
  const categories = Object.keys(checks()), raw = failedReply(Object.fromEntries(categories.map((category, index) => [category, {
    verdict: index % 2 ? 'uncertain' : 'failed', evidence: `${category} actual defect `.padEnd(200, 'e'), correction: `Restore ${category} required visible result `.padEnd(category === 'camera' ? 160 : 220, 'c'),
  }])), 'The observed description is complete. '.padEnd(1000, 'd'));
  const result = normalizeDirectorTakeInspection(raw);
  assert.equal(result.issues.length, 7); assert.ok(Object.values(result.checks).every(value => value === false));
  assert.equal(result.repairPrompt.length, 1486); assert.equal(result.repairPrompt, categories.map(category => raw.verdicts[category].correction).join('\n'));
  assert.deepEqual(result.verdicts, raw.verdicts); assert.equal(result.description, raw.description);
  const f = await fixture(); f.controls.provider = () => raw;
  const inspected = await f.inspector.inspect(f); assert.equal(inspected.passed, false); assert.equal(f.calls.length, 5, 'semantic defects continue to the existing independent boundary gate, with no optimistic output retry');
  assert.equal(inspected.sampleInspection.repairPrompt, result.repairPrompt); assert.deepEqual(inspected.sampleInspection.verdicts, raw.verdicts);
  assert.ok(Math.ceil(JSON.stringify(raw).length / 3) + 256 < f.calls.find(call => call.schema.properties.verdicts).maxTokens, 'the complete bounded English response plus serialization allowance fits the reserved output');
});

test('failed or uncertain literal source coverage cannot borrow an aggregate causal pass and keeps exact cue evidence for repair', async () => {
  for (const verdict of ['failed', 'uncertain']) {
    const sourceAction = 'Pale window light fills the room. The light gradually changes to amber.';
    const f = automaticShot(await fixture(), '', { sourceAction }), before = structuredClone(f.project);
    const defect = { verdict, evidence: 'The sampled frames do not establish the written change to amber light.',
      correction: 'Show the gradual written change from pale light to amber within this shot.' };
    f.controls.semantic = () => semanticPass(true);
    f.controls.coverage = request => sourceCoveragePass(request.schema).map((row, index) => index === 1
      ? { ...row, ...defect, frameIndices: [], pairIndices: [] } : row);
    const result = await f.inspector.inspect({ ...f, previousTake: undefined });
    assert.equal(result.sampleInspection.passed, true); assert.equal(result.checks.causal_action, true);
    assert.deepEqual(result.verdicts.causal_action, semanticPass(true).causal_action);
    assert.equal(result.requiredChecks.includes('sourceCoverage'), true); assert.equal(result.checks.sourceCoverage, false);
    assert.equal(result.passed, false); assert.equal(result.verdicts.sourceCoverage.verdict, verdict);
    const cue = result.boundaryInspection.sourceCoverage[1];
    assert.equal(cue.source.text, 'The light gradually changes to amber.');
    assert.deepEqual(cue.frameEvidence, []); assert.deepEqual(cue.pairEvidence, []);
    assert.deepEqual(result.issues, [{ code: 'sourceCoverage', cueIndex: cue.cueIndex, cueId: cue.cueId, verdict, message: defect.evidence }]);
    assert.equal(result.repairPrompt, defect.correction);
    assert.equal(result.boundaryInspection.rawJudgment.sourceCoverage, undefined);
    assert.deepEqual(result.boundaryInspection.sourceExecution.batches[0].raw.cueExecutions[1], executionRow({
      cueIndex: cue.cueIndex, ...defect, frameIndices: [], pairIndices: [],
    }));
    assert.equal(f.calls.length, 5, 'semantic uncertainty does not request an optimistic replacement verdict');
    assert.deepEqual(f.project, before);
  }
});

test('manual current-source coverage remains complete and a required missing cue is not waived by raw whole-shot passes', async () => {
  const f = await fixture(), source = 'Clara opens and reads the note once. She places the read note on the table.';
  f.shot.action = source; f.shot.prompt = 'Keep the complete authored source action. 한글 사람 지시를 보존한다.';
  const before = structuredClone(f.project);
  f.controls.semantic = () => semanticPass(true);
  f.controls.coverage = request => sourceCoveragePass(request.schema).map(row => ({ ...row, verdict: 'uncertain',
    evidence: 'The sampled facts cannot establish that the note was read before placement.',
    correction: 'Establish reading the note before placing the read note on the table.', frameIndices: [], pairIndices: [] }));
  const result = await f.inspector.inspect(f), cue = result.boundaryInspection.sourceCoverage[0];
  assert.equal(result.passed, false); assert.equal(result.checks.identity, true); assert.equal(result.checks.cast, true);
  assert.equal(result.checks.causal_action, true); assert.equal(result.checks.end_state, true); assert.equal(result.checks.sourceCoverage, false);
  assert.equal(cue.source.text, source); assert.equal(result.boundaryInspection.sourceCoverage.length, 1);
  assert.equal(result.reviewInputDiagnostics.expected.shot.authoredPrompt, f.shot.prompt);
  assert.match(result.repairPrompt, /reading the note before/); assert.deepEqual(f.project, before);
});

test('source cue corrections share the unchanged complete 1500-character take repair limit', async () => {
  const f = await fixture(), categories = Object.keys(checks());
  const raw = failedReply(Object.fromEntries(categories.map(category => [category, {
    verdict: 'failed', evidence: `${category} actual defect.`, correction: `Restore ${category} visible result. `.padEnd(category === 'camera' ? 160 : 220, 'c'),
  }])));
  f.controls.provider = () => raw;
  f.controls.judge = () => ({ ...boundaryPass(), endState: structuredClone(raw.verdicts.end_state) });
  f.controls.coverage = request => sourceCoveragePass(request.schema).map(row => ({ ...row, verdict: 'uncertain',
    evidence: 'The complete source action remains unproved.', correction: 'Show the complete source action with its written chronology.'.padEnd(119, 'c') + '.', frameIndices: [], pairIndices: [] }));
  const before = structuredClone(raw);
  await assert.rejects(f.inspector.inspect(f), error => error.code === 'director_take_inspection_repair_too_large'
    && error.statusCode === 413 && /Nothing was truncated/.test(error.message));
  assert.deepEqual(raw, before); assert.equal(f.calls.length, 5);
});

test('camera-only defects stay camera judgments while independently wrong actor and prop endings still fail', async () => {
  const f = await fixture(); f.controls.provider = () => failedReply({ camera: { verdict: 'failed', evidence: 'The required pan-left remains static across the sampled views.', correction: 'Execute the authored slow pan-left while retaining the planned physical ending.' } });
  f.controls.judge = () => ({ ...boundaryPass(), camera: { verdict: 'failed', evidence: 'The two blind boundary views retain the same composition instead of the authored pan-left.', correction: 'Execute the specified slow pan-left.' } });
  const result = await f.inspector.inspect(f);
  assert.equal(result.checks.transition, true); assert.equal(result.checks.camera, false); assert.equal(result.checks.end_state, true); assert.equal(result.checks.ending, true); assert.equal(result.passed, false);
  assert.match(f.calls.find(call => call.schema.properties.verdicts).messages[0].content, /camera-only size, angle, movement or framing defect belongs ONLY to camera/);
  assert.match(judgeCall(f).messages[0].content, /Camera-only size, movement or framing defects belong to camera/);
  f.controls.judge = () => ({ ...boundaryPass(), endState: { verdict: 'failed', evidence: 'The note is still visibly in Clara hand instead of placed on the table.', correction: 'Finish with the note visibly resting on the table.' } });
  const wrongResult = await f.inspector.inspect(f); assert.equal(wrongResult.checks.end_state, false); assert.equal(wrongResult.checks.ending, false); assert.match(wrongResult.repairPrompt, /note visibly resting on the table/);
});

test('full over-budget take directions fail rather than shortening an authored action or choosing another analyst', async () => {
  const f = await fixture(); f.shot.action = 'Complete requested physical action. '.repeat(1000);
  const original = f.shot.action;
  await assert.rejects(f.inspector.inspect(f), { code: 'director_take_inspection_context_too_large' }); assert.equal(f.calls.length, 0); assert.equal(f.shot.action, original);
});

test('take preflight sizes every complete scoped shot before frame extraction or native video generation', async () => {
  const f = await fixture(); await f.inspector.preflight(f.project, 'native');
  f.shot.action = 'Complete requested physical action and exact resulting prop ownership. '.repeat(700); const before = structuredClone(f.project);
  await assert.rejects(f.inspector.preflight(f.project, 'native'), { code: 'director_take_inspection_context_too_large', statusCode: 413 });
  assert.equal(f.calls.length, 0); assert.equal(f.probes.length, 0); assert.equal(f.frames.length, 0); assert.equal(f.sources.length, 0); assert.deepEqual(f.project, before);
});

test('take preflight enforces the existing nine-canonical-image limit before any native generation or frame extraction', async () => {
  const f = await fixture();
  for (let index = 2; index <= 8; index++) f.project.story.characters.push({ id: `actor_${index}`, name: `Actor ${index}`, appearance: 'A distinct recurring adult wearing a simple coat.' });
  f.shot.characterIds = f.project.story.characters.map(entity => entity.id);
  await f.inspector.preflight(f.project, 'native'); // Eight cast identities plus one location fit nine references.
  f.project.story.characters.push({ id: 'actor_9', name: 'Actor 9', appearance: 'A distinct adult wearing a dark coat.' }); f.shot.characterIds.push('actor_9');
  const before = structuredClone(f.project);
  await assert.rejects(f.inspector.preflight(f.project, 'native'), { code: 'director_take_inspection_materials_required', statusCode: 409 });
  assert.equal(f.calls.length, 0); assert.equal(f.probes.length, 0); assert.equal(f.frames.length, 0); assert.equal(f.sources.length, 0); assert.deepEqual(f.project, before);
});

test('contact sheets preserve all sixteen selected pixels with escaped labels and bounded memory', async () => {
  const f = await fixture(); const images = Array.from({ length: 16 }, (_, index) => ({ buffer: f.colored[index % 6], kind: index < 6 ? 'sample' : index === 6 ? 'previous' : 'reference', label: index < 6 ? `C${index + 1}` : `REF ${index} <&>` }));
  const sheet = await directorInspectionContactSheet(images, { kind: 'take' }); assert.equal(sheet.tiles.length, 16); assert.equal(sheet.sourceHashes.length, 16); assert.equal(sheet.height, 1024); assert.equal(sheet.width, 960);
  assert.equal(sheet.tiles.at(-1).label, 'REF 15 <&>'); assert.ok(sheet.dataUrl.length < 3 * 1024 * 1024);
  await assert.rejects(directorInspectionContactSheet([...images, images[0]], { kind: 'take' }), { code: 'director_inspection_sheet_invalid' });
});

test('blind larger endpoint observations cannot borrow next-shot action, expected pose or a six-frame approval', async () => {
  const f = await fixture();
  f.project.plan.shots.push({ id: 'future', startState: 'Future stage begins.', action: 'FUTURE_SENTINEL Remove both hands from the pockets.', endState: 'Future result.' });
  f.project.story.endingPrompt = 'ENDING_SENTINEL Place the bouquet much later.';
  f.shot.prompt = 'Full human camera override: hold the wide view, preserve "both hands".\n한글로 추가한 전체 요구 사항.';
  f.controls.provider = () => ({ ...pass(), description: 'SAMPLE_SENTINEL Prior unchecked approval says hands are at sides.' });
  const result = await f.inspector.inspect(f);
  assert.equal(f.calls.length, 5, 'three blind pairs, one main audit and one current-shot judgment');
  const blind = blindCalls(f)[0], blindData = parseTransport(blind.messages[1].content[0].text), judgment = judgeCall(f), judged = parseTransport(judgment.messages[1].content);
  assert.equal(blind.schema, directorTakeFramePairObservationSchema);assert.deepEqual(judgment.schema, directorTakeSemanticJudgmentSchema(false, result.reviewInputDiagnostics.expected));
  assert.deepEqual(Object.keys(blindData), ['scope', 'frames']); assert.deepEqual(blindData.frames, [{ label: 'C1', time: .25 }, { label: 'C2', time: 47 / 24 }]);
  for (const sentinel of ['FUTURE_SENTINEL', 'ENDING_SENTINEL', 'SAMPLE_SENTINEL', 'Full human camera override', f.shot.startState, f.shot.endState]) assert.equal(JSON.stringify(blind.messages).includes(sentinel), false);
  assert.match(blind.messages[0].content, /prioritize visible support surfaces, their intersection\/occlusion/);
  assert.match(blind.messages[0].content, /A vague near relation does not establish contact/);
  assert.match(blind.messages[0].content, /metadata record pixels only, never a duty to show the whole body/);
  assert.equal(blind.messages[1].content.filter(item => item.type === 'image_url').length, 2, 'support/contact observations use both actual direct frames');
  assert.equal(judged.currentAuthority.shot.authoredPrompt, f.shot.prompt); assert.equal(judged.currentAuthority.shot.startState, f.shot.startState); assert.equal(judged.currentAuthority.shot.action, f.shot.action); assert.equal(judged.currentAuthority.shot.endState, f.shot.endState);
  assert.equal(judged.currentAuthority.nextShot.action, f.project.plan.shots[2].action);
  assert.equal(judged.currentAuthority.endingPrompt, f.project.story.endingPrompt);
  assert.equal(judged.visualInspection.description, 'SAMPLE_SENTINEL Prior unchecked approval says hands are at sides.');
  assert.match(judgment.messages[0].content, /remain context, not proof or an event required in an earlier shot/);
  assert.equal(parseTransport(f.calls.find(call => call.schema.properties.verdicts).messages[1].content[0].text).expected.nextShot.action, f.project.plan.shots[2].action, 'the complete main scope retains adjacent provenance');
  assert.equal(parseTransport(f.calls.find(call => call.schema.properties.verdicts).messages[1].content[0].text).expected.shot.authoredPrompt, f.shot.prompt);
  const pixels = Buffer.from(blind.messages[1].content[1].image_url.url.split(',')[1], 'base64'), meta = await sharp(pixels).metadata(); assert.equal(meta.width, 36); assert.equal(meta.height, 54);
  for (const endpoint of ['first', 'last']) { const expected = directorFrozenTypedFrameFixture(boundaryObservation()[endpoint]); delete expected.observedFacts; assert.deepEqual(result.boundaryInspection.rawObservations[endpoint], expected); }
  assert.equal(result.boundaryInspection.rawObservations.framingChange, 'uncertain'); assert.equal(result.boundaryInspection.observationReused, true);
  assert.deepEqual(judged.frameObservations, { frames: result.frameObservations.frames, pairs: result.frameObservations.pairs, displayedTrim: result.displayedTrim });
  assert.deepEqual(result.boundaryInspection.rawJudgment, { ...boundaryPass(), sourceSemantics: { causal_action: pass().verdicts.causal_action, transition: pass().verdicts.transition } });
  assert.deepEqual(result.boundaryInspection.sampleTimestamps, [.25, 8.75]); assert.equal(result.boundaryInspection.sourceHashes.frames[0].sha256, result.sourceHashes.frames[0].sha256); assert.equal(result.boundaryInspection.sourceHashes.frames[1].sha256, result.sourceHashes.frames[5].sha256);
  assert.match(result.boundaryInspection.inputFingerprint, /^[a-f0-9]{64}$/u); assert.equal(JSON.stringify(result).includes('base64'), false, 'receipts store provenance, not embedded image payloads');
});

test('an independently rejected push-in and cropped required hands block an otherwise fully approved take', async () => {
  const f = await fixture(); f.shot.startState = 'Clara stands with both hands in pockets.'; f.shot.endState = 'Clara still stands with both hands in pockets.'; f.shot.action = 'Clara shifts her weight slightly left only.';
  const cropped = boundaryObservation(); cropped.first.framing = 'full-body'; cropped.first.bodyRegions.legs = cropped.first.bodyRegions.feet = 'visible'; cropped.first.facts = 'Clara is fully visible with her hands at her pockets.';
  cropped.last.framing = 'head-and-shoulders'; cropped.last.bodyRegions = { head: 'visible', shoulders: 'visible', torso: 'outside-frame', hands: 'outside-frame', hips: 'outside-frame', legs: 'outside-frame', feet: 'outside-frame' };
  cropped.last.facts = 'Clara is shown from the head to shoulders only; neither hand nor the pockets are visible.'; cropped.framingChange = 'closer'; cropped.evidence = 'The final frame loses the torso and hands while the curtain pattern is much larger.';
  f.controls.observe = () => cropped; f.controls.judge = () => ({ camera: { verdict: 'failed', evidence: 'The full-body first view becomes head-and-shoulders despite the static weight-shift camera.', correction: 'Keep the planned static camera without a push-in.' },
    requiredEndVisibility: { verdict: 'uncertain', evidence: 'The required pocketed hands are outside the last frame, not visibly at the sides.', correction: 'Keep both hands and the pockets visible at the end.', requiredBodyRegions: ['hands'] },
    endState: { verdict: 'uncertain', evidence: 'The cropped last frame cannot establish the required hands-in-pockets ending.', correction: 'Show the complete required ending state in the fixed view.' } });
  const result = await f.inspector.inspect(f); assert.equal(result.sampleInspection.passed, true); assert.equal(result.passed, false); assert.equal(result.checks.transition, true); assert.equal(result.checks.camera, false); assert.equal(result.checks.end_state, false); assert.equal(result.checks.ending, false);
  assert.deepEqual(result.issues.map(issue => issue.code), ['end_state', 'camera', 'ending']); assert.equal(result.boundaryInspection.verdicts.requiredEndVisibility.verdict, 'uncertain'); assert.equal(result.boundaryInspection.observations.last.bodyRegions.hands, 'outside-frame');
  assert.match(result.repairPrompt, /static camera/); assert.match(result.repairPrompt, /hands and the pockets visible/); assert.equal(f.calls.length, 5);
});

test('the boundary gate still runs after a failed six-frame audit and preserves both complete corrections', async () => {
  const f = await fixture(); f.controls.provider = () => failedReply({ identity: { verdict: 'failed', evidence: 'The wardrobe changes.', correction: 'Preserve the gray pullover throughout every sampled frame.' } });
  f.controls.judge = () => ({ ...boundaryPass(), camera: { verdict: 'failed', evidence: 'The last view is a closer crop without a planned camera move.', correction: 'Restore the same static framing at the endpoint.' } });
  const result = await f.inspector.inspect(f); assert.equal(result.passed, false); assert.equal(result.checks.identity, false); assert.equal(result.checks.transition, true); assert.equal(result.checks.camera, false); assert.equal(result.boundaryInspection.passed, false); assert.equal(f.calls.length, 5);
  assert.equal(result.repairPrompt, 'Preserve the gray pullover throughout every sampled frame.\nRestore the same static framing at the endpoint.');
  assert.equal(result.sampleInspection.issues[0].message, 'The wardrobe changes.');
});

test('boundary observation grammar excludes JSON delimiters and normalization cannot approve unobservable required endings', () => {
  for (const badFacts of ['The actor "hidden"', 'The actor \\ hidden', 'The actor\nhidden', 'The' + 'x'.repeat(698)]) {
    const value = boundaryObservation(); value.last.facts = badFacts; assert.throws(() => normalizeDirectorTakeBoundaryObservation(value), { code: 'director_take_boundary_invalid', retryableOutput: true });
  }
  const noActor = boundaryObservation(); noActor.last.subjectCount = 0; assert.throws(() => normalizeDirectorTakeBoundaryObservation(noActor), { code: 'director_take_boundary_invalid' });
  const uncertain = { ...boundaryPass(), requiredEndVisibility: { verdict: 'uncertain', evidence: 'The required hands cannot be seen.', correction: 'Keep the required hands visible.', requiredBodyRegions: ['hands'] } };
  assert.equal(normalizeDirectorTakeBoundaryJudgment(uncertain).endState.verdict, 'uncertain', 'a contradictory pass is downgraded; it does not invite an optimistic model retry');
  for (const value of [{ ...boundaryPass(), camera: { ...boundaryPass().camera, correction: 'Unrequested alteration.' } }, { ...boundaryPass(), camera: { verdict: 'failed', evidence: 'The framing changes.', correction: '' } }]) assert.throws(() => normalizeDirectorTakeBoundaryJudgment(value), { code: 'director_take_boundary_invalid' });
  assert.deepEqual(normalizeDirectorTakeBoundaryObservation(boundaryObservation()), boundaryObservation()); assert.deepEqual(normalizeDirectorTakeBoundaryJudgment(boundaryPass()), boundaryPass());
});

test('empty cropped samples repair visibility metadata from the same pixels without erasing a failed physical action', async () => {
  const f = await fixture(), empty = { subjectCount: 0, framing: 'no-subject', bodyRegions: Object.fromEntries(Object.keys(boundaryObservation().first.bodyRegions).map(region => [region, 'no-subject'])), facts: 'The room crop is empty; the actor and note are not visible in either image.' };
  let middleCalls = 0;
  f.controls.observe = request => {
    const data = parseTransport(request.messages[1].content[0].text);
    assert.match(request.messages[0].content, /subjectCount=0.*EVERY bodyRegions value must be no-subject/);
    if (data.frames[0].label !== 'C3') return boundaryObservation();
    const value = { first: structuredClone(empty), last: structuredClone(empty), framingChange: 'different-view', evidence: 'The middle crops show only the room without a living figure.' };
    if (++middleCalls === 1) { value.first.bodyRegions.hands = 'outside-frame'; value.last.framing = 'other'; }
    else {
      assert.match(data.correction, /zero observed living subjects.*every bodyRegions value and framing to no-subject/);
      assert.deepEqual(data.frozenObservationFacts, { first: { subjectCount: 0, facts: directorTypedBlindFrameFixture(empty).facts }, last: { subjectCount: 0, facts: directorTypedBlindFrameFixture(empty).facts } });
    }
    return value;
  };
  const negative = { verdict: 'failed', evidence: 'The actor disappears and returns before visibly completing the required note reading.', correction: 'Keep the actor present and visibly open and read the note once without an unexplained disappearance.' };
  f.controls.provider = request => {
    const data = parseTransport(request.messages[1].content[0].text);
    assert.deepEqual(data.blindFrameObservations.frames.map(row => row.subjectCount), [1, 1, 0, 0, 1, 1]);
    return failedReply({ causal_action: negative });
  };
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, false); assert.deepEqual(result.verdicts.causal_action, negative);
  assert.equal(result.checks.causal_action, false); assert.match(result.repairPrompt, /without an unexplained disappearance/);
  assert.equal(result.sampleInspectionAttempts.length, 1, 'a real negative reaches the existing video repair policy without an optimistic semantic retry');
  assert.equal(middleCalls, 2); assert.equal(f.calls.length, 6, 'only the existing single same-pixel metadata retry is used');
  const pairCalls = blindCalls(f).filter(request => parseTransport(request.messages[1].content[0].text).frames[0].label === 'C3');
  assert.deepEqual(pairCalls[0].messages[1].content.slice(1), pairCalls[1].messages[1].content.slice(1));
  assert.equal(result.frameObservations.attempts[1].attempts[0].raw.first.bodyRegions.hands, 'outside-frame');
  assert.equal(result.frameObservations.frames[2].facts, directorFrozenTypedFrameFixture(empty).facts); assert.equal(result.frameObservations.frames[3].facts, directorFrozenTypedFrameFixture(empty).facts);
});

test('recorded zero-cast full-body label derives only empty-crop metadata and reaches a real negative action judgment', async () => {
  const raw = { first: { subjectCount: 1, framing: 'full-body', bodyRegions: Object.fromEntries(Object.keys(boundaryObservation().first.bodyRegions).map(region => [region, 'visible'])),
    facts: "A dog wearing a patterned sweater is riding a sled across a snowy landscape. The dog is facing forward, seated on the sled. The dog's paws are visible on the sled. The sled has runners and a wooden frame. The dog has brown and white fur. The background shows snow-covered hills and trees under a cloudy sky." },
    last: { subjectCount: 0, framing: 'full-body', bodyRegions: Object.fromEntries(Object.keys(boundaryObservation().last.bodyRegions).map(region => [region, 'no-subject'])),
      facts: 'The image shows a snowy landscape with hills and trees, but there are no visible living subjects.' },
    framingChange: 'unchanged', evidence: 'The subject count changed from 1 in the first frame to 0 in the last frame. The framing remained full-body in both images.' };
  const before = structuredClone(raw), normalized = normalizeDirectorTakeBoundaryObservation(raw);
  assert.deepEqual(raw, before, 'the exact model response remains unchanged');
  assert.deepEqual(normalized, { ...before, last: { ...before.last, framing: 'no-subject' } }, 'only the informational empty-crop label is derived from the consistent observed absence');
  for (const framing of directorTakeBoundaryObservationSchema.properties.last.properties.framing.enum) {
    const value = structuredClone(raw); value.last.framing = framing;
    assert.equal(normalizeDirectorTakeBoundaryObservation(value).last.framing, 'no-subject');
  }
  const inconsistent = structuredClone(raw); inconsistent.last.bodyRegions.hands = 'uncertain';
  assert.throws(() => normalizeDirectorTakeBoundaryObservation(inconsistent), { code: 'director_take_boundary_invalid' }, 'conflicting count/body observations still require repair; no visibility evidence is invented');
  const f = await fixture(); f.controls.observe = () => structuredClone(raw);
  const failure = { verdict: 'failed', evidence: 'The dog starts sledding and disappears instead of remaining seated for the introductory landscape pan.',
    correction: 'Show only the seated dog on the stationary sled during the introductory pan; reserve sledding for its later source event.' };
  f.controls.provider = request => {
    const data = parseTransport(request.messages[1].content[0].text);
    assert.deepEqual(data.blindFrameObservations.frames.map(row => row.subjectCount), [1, 0, 1, 0, 1, 0]);
    assert.equal(data.blindFrameObservations.frames[5].facts, directorFrozenTypedFrameFixture(raw.last).facts); assert.equal(data.blindFrameObservations.frames[5].framing, 'no-subject');
    return failedReply({ causal_action: failure });
  };
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, false); assert.deepEqual(result.verdicts.causal_action, failure); assert.match(result.repairPrompt, /reserve sledding for its later source event/);
  assert.equal(result.boundaryInspection.verdicts.endState.verdict, 'uncertain', 'missing final required body evidence is still unapproved');
  assert.equal(f.calls.length, 5, 'crop label recovery needs no extra observer or verdict request');
  assert.deepEqual(result.frameObservations.attempts[0].attempts, [{ attempt: 1, samplingProfile: 'grounded', raw: directorTypedPairFixture(raw) }], 'original raw full-body label and absence facts remain inspectable');
});

test('a visibility formatting retry cannot add an actor or replace previously observed empty-scene facts', async () => {
  for (const change of ['count', 'facts']) {
    const f = await fixture(), empty = { subjectCount: 0, framing: 'no-subject', bodyRegions: Object.fromEntries(Object.keys(boundaryObservation().first.bodyRegions).map(region => [region, 'no-subject'])), facts: 'The room is visibly empty without a living actor.' };
    let calls = 0;
    f.controls.observe = () => {
      const value = { first: structuredClone(empty), last: structuredClone(empty), framingChange: 'unchanged', evidence: 'The same empty room appears in both images.' };
      if (++calls === 1) value.first.bodyRegions.hands = 'outside-frame';
      else if (change === 'count') value.first = boundaryObservation().first;
      else value.first.facts = 'The actor has completed the note reading outside the visible crop.';
      return value;
    };
    await assert.rejects(f.inspector.inspect(f), error => error.code === 'director_take_boundary_invalid'
      && /preserve every frozen observed subjectCount and exact facts/.test(error.message)
      && error.boundaryInspectionAttempts.length === 2 && error.boundaryInspectionAttempts[0].raw.first.subjectCount === 0
      && error.boundaryInspectionAttempts[1].raw.first.facts !== empty.facts);
    assert.equal(calls, 2); assert.equal(f.calls.length, 2); assert.equal(qaCalls(f).length, 0, 'untrusted rewritten observation never reaches approval');
  }
});

test('animal visibility repair keeps observed paws and absence of human anatomy separate from zero living subjects', async () => {
  const f = await fixture(), animal = { subjectCount: 1, framing: 'other', bodyRegions: { head: 'visible', shoulders: 'visible', torso: 'visible', hands: 'occluded', hips: 'occluded', legs: 'occluded', feet: 'occluded' }, facts: 'One dog sits on the sled wearing a hat and jacket; the forepaws are hidden behind its front rim.' };
  for (const openingScene of [false, true]) {
    const calls = [], runtime = { async generate(request) {
      calls.push(request); const value = structuredClone(animal), data = parseTransport(request.messages[1].content[0].text);
      assert.match(request.messages[0].content, /For animals, hands means forelimbs\/paws/);
      assert.match(request.schema.properties.bodyRegions.description, /animal hands means forelimbs\/paws/);
      if (calls.length === 1) value.bodyRegions.hands = 'no-subject';
      else { assert.match(data.correction, /Animal hands means forelimbs\/paws/); assert.deepEqual(data.frozenObservationFacts, { subjectCount: 1, facts: openingScene ? animal.facts : directorTypedBlindFrameFixture(animal).facts }); }
      return openingScene ? value : directorTypedBlindFrameFixture(value);
    } };
    const result = await inspectDirectorBlindFrames({ runtime, model: { ...f.model, context: 8192 }, frames: [{ label: 'CANDIDATE', time: 0, buffer: f.colored[0] }], openingScene });
    assert.equal(result.frames[0].subjectCount, 1); assert.equal(result.frames[0].bodyRegions.hands, 'occluded'); assert.equal(result.frames[0].facts, openingScene ? animal.facts : directorFrozenTypedFrameFixture(animal).facts);
    assert.equal(calls.length, 2); assert.deepEqual(calls[0].messages[1].content.slice(1), calls[1].messages[1].content.slice(1));
    assert.equal(result.attempts[0].raw.bodyRegions.hands, 'no-subject'); assert.equal(result.attempts[1].raw.bodyRegions.hands, 'occluded');
  }
});

test('boundary metadata repair preserves a negative physical decision and rejects an optimistic replacement', async () => {
  for (const replaceWithPass of [false, true]) {
    const f = await fixture(); let calls = 0;
    const negative = { verdict: 'failed', evidence: 'The last frame lacks the required note on the table.', correction: 'Show the required note resting on the table in the final frame.' };
    f.controls.judge = request => {
      const value = { ...boundaryPass(), endState: structuredClone(negative) };
      if (++calls === 1) value.endState.correction = '';
      else {
        assert.match(parseTransport(request.messages[1].content).correction, /Preserve these observed verdicts: endState=failed/);
        if (replaceWithPass) value.endState = boundaryPass().endState;
      }
      return value;
    };
    if (replaceWithPass) await assert.rejects(f.inspector.inspect(f), error => error.code === 'director_take_boundary_invalid'
      && /preserve the observed endState verdict failed/.test(error.message) && error.boundaryInspectionAttempts.length === 2);
    else {
      const result = await f.inspector.inspect(f); assert.equal(result.passed, false); assert.deepEqual(result.boundaryInspection.verdicts.endState, negative);
      assert.equal(result.boundaryInspection.judgmentAttempts.length, 2); assert.match(result.repairPrompt, /required note resting on the table/);
    }
    assert.equal(calls, 2); assert.equal(f.calls.length, 6, 'bounded metadata retry never becomes another video generation or an approval retry');
  }
});

test('malformed boundary output repair is bounded while semantic uncertainty never requests an optimistic retry', async () => {
  const f = await fixture(); let observations = 0, judgments = 0;
  f.controls.observe = () => ++observations === 1 ? { invalid: true } : boundaryObservation();
  f.controls.judge = () => { judgments++; return { ...boundaryPass(), requiredEndVisibility: { ...boundaryPass().requiredEndVisibility, requiredBodyRegions: ['hands', 'hands'] } }; };
  await assert.rejects(f.inspector.inspect(f), error => error.code === 'director_take_boundary_invalid' && error.boundaryInspectionAttempts.length === 2 && error.boundaryInspectionAttempts.every(attempt => attempt.raw.requiredEndVisibility.requiredBodyRegions.length === 2 && /only once/.test(attempt.error.message))); assert.equal(observations, 4); assert.equal(judgments, 2); assert.equal(f.calls.length, 7);
  assert.match(parseTransport(judgeCall(f).messages[1].content).correction, /only once/);
  const other = await fixture(); other.controls.judge = () => ({ ...boundaryPass(), requiredEndVisibility: { verdict: 'uncertain', evidence: 'The required note cannot be seen on the tabletop.', correction: 'Show the note on the tabletop in the final frame.', requiredBodyRegions: ['hands'] } });
  const result = await other.inspector.inspect(other); assert.equal(other.calls.length, 5); assert.equal(result.passed, false); assert.equal(result.boundaryInspection.verdicts.endState.verdict, 'uncertain'); assert.equal(result.boundaryInspection.rawJudgment.endState.verdict, 'passed');
});

test('boundary parser recovery retains the frozen images and authority while transport failures never request reformatting', async () => {
  for (const phase of ['observe', 'judge']) {
    const f = await fixture(); let count = 0;
    f.controls[phase] = () => {
      if (++count === 1) throw Object.assign(new Error('The local AI model returned invalid structured output.'), { code: 'invalid-ai-output', statusCode: 422 });
      return phase === 'observe' ? boundaryObservation() : boundaryPass();
    };
    const result = await f.inspector.inspect(f);
    assert.equal(result.passed, true); assert.equal(f.calls.length, 6); assert.equal(f.frames.length, 7);
    const requests = f.calls.filter(call => phase === 'observe' ? call.schema === directorTakeFramePairObservationSchema : call.schema.properties.sourceSemantics);
    const read = call => parseTransport(typeof call.messages[1].content === 'string' ? call.messages[1].content : call.messages[1].content[0].text);
    const retried = read(requests[1]); assert.ok(retried.correction); delete retried.correction;
    assert.deepEqual(retried, read(requests[0])); assert.deepEqual(requests[1].messages[0], requests[0].messages[0]);
    if (phase === 'observe') assert.equal(requests[1].messages[1].content[1].image_url.url, requests[0].messages[1].content[1].image_url.url);
    const attempts = phase === 'observe' ? result.frameObservations.attempts[0].attempts : result.boundaryInspection.judgmentAttempts;
    assert.equal(attempts.length, 2); assert.equal(attempts[0].error.code, 'invalid-ai-output'); assert.ok(attempts[1].raw);
  }
  for (const phase of ['observe', 'judge']) {
    const f = await fixture(), failure = Object.assign(new Error('The analysis transport is unavailable.'), { code: 'ai-generation-failed', statusCode: 503, retryableOutput: true });
    f.controls[phase] = () => { throw failure; };
    await assert.rejects(f.inspector.inspect(f), error => error === failure && error.boundaryInspectionAttempts.length === 1);
    assert.equal(f.calls.length, phase === 'observe' ? 1 : 5);
  }
});

test('full-body observations cannot claim cropped body regions, while actual pocket occlusion remains distinct', async () => {
  const whole = boundaryObservation();
  for (const frame of [whole.first, whole.last]) { frame.framing = 'full-body'; frame.bodyRegions.legs = frame.bodyRegions.feet = 'visible'; frame.bodyRegions.hands = 'occluded'; frame.facts = 'The full body fits within the image; forearms enter visible occupied pockets and fingers are concealed by fabric.'; }
  assert.deepEqual(normalizeDirectorTakeBoundaryObservation(whole), whole);
  for (const framing of ['wide', 'full-body']) for (const region of Object.keys(whole.last.bodyRegions)) {
    const cropped = structuredClone(whole); cropped.last.framing = framing; cropped.last.bodyRegions[region] = 'outside-frame';
    assert.throws(() => normalizeDirectorTakeBoundaryObservation(cropped), { code: 'director_take_boundary_invalid', retryableOutput: true }, `${framing} cannot put ${region} outside the frame`);
  }
  const noSubject = boundaryObservation(); noSubject.last.subjectCount = 0; noSubject.last.bodyRegions = Object.fromEntries(Object.keys(noSubject.last.bodyRegions).map(region => [region, 'no-subject']));
  assert.equal(normalizeDirectorTakeBoundaryObservation(noSubject).last.framing, 'no-subject', 'consistent absence derives the informational crop label without requesting another model decision');
  assert.equal(noSubject.last.framing, 'waist-up', 'the raw observation label is retained unchanged');
  noSubject.last.framing = 'no-subject'; assert.equal(normalizeDirectorTakeBoundaryObservation(noSubject).last.subjectCount, 0);
  const f = await fixture(); let attempts = 0; f.controls.observe = () => { const result = structuredClone(whole); if (++attempts === 1) result.last.bodyRegions.hands = 'outside-frame'; return result; };
  const result = await f.inspector.inspect(f); assert.equal(result.passed, true); assert.equal(attempts, 4); assert.equal(result.boundaryInspection.observations.last.bodyRegions.hands, 'occluded'); assert.equal(result.boundaryInspection.rawObservations.last.bodyRegions.hands, 'occluded');
  assert.equal(result.frameObservations.attempts[0].attempts.length, 2); assert.equal(result.frameObservations.attempts[0].attempts[0].raw.last.bodyRegions.hands, 'outside-frame'); assert.match(result.frameObservations.attempts[0].attempts[0].error.message, /concealed pocketed hands are occluded/); assert.equal(result.frameObservations.attempts[0].attempts[1].error, undefined); assert.equal(result.boundaryInspection.judgmentAttempts.length, 1);
  assert.match(parseTransport(blindCalls(f)[1].messages[1].content[0].text).correction, /concealed pocketed hands are occluded/);
});

test('required body regions outside the last frame cannot be approved even by three syntactically valid passed verdicts', async () => {
  for (const actualVisibility of ['outside-frame', 'uncertain', 'no-subject']) {
    const f = await fixture(), observed = boundaryObservation(); observed.last.bodyRegions.hands = actualVisibility;
    if (actualVisibility === 'no-subject') { observed.last.subjectCount = 0; observed.last.framing = 'no-subject'; observed.last.bodyRegions = Object.fromEntries(Object.keys(observed.last.bodyRegions).map(region => [region, 'no-subject'])); observed.last.facts = 'The final frame shows an empty room without any living subject.'; }
    f.controls.observe = () => observed; f.controls.judge = () => boundaryPass();
    const result = await f.inspector.inspect(f);
    assert.equal(result.passed, false); assert.equal(result.checks.end_state, false); assert.equal(result.checks.ending, false); assert.equal(result.boundaryInspection.verdicts.requiredEndVisibility.verdict, 'uncertain'); assert.equal(result.boundaryInspection.verdicts.endState.verdict, 'uncertain');
    assert.equal(result.boundaryInspection.rawJudgment.requiredEndVisibility.verdict, 'passed'); assert.equal(result.boundaryInspection.rawJudgment.endState.verdict, 'passed'); assert.deepEqual(result.boundaryInspection.verdicts.requiredEndVisibility.requiredBodyRegions, ['hands']); assert.equal(f.calls.length, 5, 'no retry can launder an observed missing required region into approval');
    assert.match(result.boundaryInspection.verdicts.requiredEndVisibility.evidence, /required hands/); assert.match(result.repairPrompt, /required hands within the final frame/);
  }
});

test('complete authored prompt overrides are preserved and budgeted before extraction or video admission', async () => {
  const f = await fixture(); f.shot.prompt = 'Generated camera and state directions.'; f.shot.promptProvenance = directorPromptProvenance('Original AI directions.', f.shot.prompt);
  assert.equal(directorTakeBoundaryAuthority(f.project, f.shot).shot.authoredPrompt, undefined);
  f.shot.prompt += '\nFull human override with every object and camera detail.'; assert.equal(directorTakeBoundaryAuthority(f.project, f.shot).shot.authoredPrompt, f.shot.prompt);
  const authored = 'Keep the complete human-authored camera and exact endpoint contract. '.repeat(500); f.shot.prompt = authored; const before = structuredClone(f.project);
  await assert.rejects(f.inspector.preflight(f.project, 'native'), { code: 'director_take_inspection_context_too_large', statusCode: 413 });
  await assert.rejects(f.inspector.inspect(f), { code: 'director_take_inspection_context_too_large', statusCode: 413 });
  assert.deepEqual(f.project, before); assert.equal(f.shot.prompt, authored); assert.equal(f.calls.length, 0); assert.equal(f.probes.length, 0); assert.equal(f.frames.length, 0);
  assert.throws(() => preflightDirectorTakeBoundary({ id: 'small', context: 3000 }, f.project, f.shot), { code: 'director_take_inspection_context_too_large' });
});

test('standalone endpoint gate retains native-testable pixel provenance and refuses reversed timestamps or cancellation', async () => {
  const f = await fixture(), calls = [], args = { model: f.model, project: f.project, shot: f.shot, firstImage: { buffer: f.colored[0], time: .25 }, lastImage: { buffer: f.colored[5], time: 8.75 },
    runtime: { async generate(request) { calls.push(request); return request.schema === directorTakeBoundaryObservationSchema ? boundaryObservation() : boundaryPass(); } } };
  const result = await inspectDirectorTakeBoundary(args); assert.equal(result.passed, true); assert.equal(calls.length, 2); assert.ok(calls.every(request => request.unloadAfter === true));
  assert.deepEqual(result.sourceHashes.frames.map(item => item.sha256), [hash(f.colored[0]), hash(f.colored[5])]); assert.deepEqual(result.rawObservations, boundaryObservation()); assert.deepEqual(result.rawJudgment, boundaryPass());
  assert.deepEqual(result.observationAttempts, [{ attempt: 1, samplingProfile: 'grounded', raw: boundaryObservation() }]); assert.deepEqual(result.judgmentAttempts, [{ attempt: 1, samplingProfile: 'grounded', raw: boundaryPass() }]); assert.equal(JSON.stringify(result).includes('data:image/'), false); assert.equal(JSON.stringify(result).includes('messages'), false);
  await assert.rejects(inspectDirectorTakeBoundary({ ...args, lastImage: { ...args.lastImage, time: 0 } }), { code: 'director_take_boundary_source_invalid' });
  const controller = new AbortController(); controller.abort(); await assert.rejects(inspectDirectorTakeBoundary({ ...args, signal: controller.signal }), { name: 'AbortError' }); assert.equal(calls.length, 2);
});

test('source modality prepass precedes media observation and keeps unheard dialogue separate from passed visual quality', async () => {
  const f = await fixture(), literal = 'A bell sounds and distant voices are heard.';
  f.shot.action = literal;
  f.controls.modalities = input => {
    assert.equal(input.scope, 'current-source-modality-before-media'); assert.equal(input.cues[0].source.text, literal);
    assert.deepEqual(Object.keys(input).sort(), ['cues', 'humanDirections', 'scope']); assert.equal(f.frames.length, 0);
    return { sourceModalities: [{ cueIndex: 0, modality: 'audio' }] };
  };
  f.controls.coverage = () => [{ cueIndex: 0, verdict: 'not-assessed', evidence: 'The source calls for sound that the supplied still images cannot establish.', correction: '', frameIndices: [], pairIndices: [] }];
  const result = await f.inspector.inspect(f);
  assert.equal(f.modalityCalls.length, 1); assert.equal(f.modalityCalls[0].modelId, 'writer'); assert.equal(f.modalityCalls[0].maxTokens, 400);
  assert.equal(f.modalityCalls[0].messages.some(message => Array.isArray(message.content)), false, 'No image, audio or generated observations are supplied to source interpretation.');
  assert.equal(result.visualQualityPassed, true); assert.equal(result.completeSourceVerified, false); assert.equal(result.audioVerified, false);
  assert.equal(result.boundaryInspection.sourceCoverage[0].verdict, 'not-assessed');
  assert.equal(f.executionCalls.length, 0, 'Nonvisual-only source has no fabricated pixel execution request or pass.');
  assert.equal(result.boundaryInspection.sourceModality.passed, false, 'Source interpretation itself is never pixel approval.');
  assert.equal(result.issues.length, 0); assert.equal(result.repairPrompt, '');
  assert.ok(result.warnings.some(warning => warning.code === 'source-nonvisual-not-assessed'));
  const transported = parseTransport(judgeCall(f).messages[1].content).currentAuthority.sourceModality;
  assert.equal(transported.raw, undefined); assert.equal(transported.attempts, undefined);
  assert.equal(result.boundaryInspection.sourceModality.attempts.length, 1, 'The full prepass request outcome remains archived separately from language transport.');
});
