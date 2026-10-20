import { directorTypedPairFixture, directorTypedBlindFrameFixture, directorFrozenTypedFrameFixture, directorSourceExecutionFixture } from './helpers/director-typed-take-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { directorOpeningDetailReservation } from '../backend/director-opening-detail-images.mjs';
import { createDirectorMaterialInspector, normalizeDirectorMaterialInspection, normalizeDirectorCandidateCast, normalizeDirectorOpeningCandidateObservation, directorOpeningCandidateObservationSchema, directorPackMaterialInspectionFacts, directorMaterialInspectionTransport,
  directorOpeningIntentClarificationSchema, directorOpeningIntentClarificationMessages, normalizeDirectorOpeningIntentClarification } from '../backend/director-materials-inspector.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { directorContinuityStateDigest, directorPromptProvenance, directorTimelineProvenance } from '../backend/director-shot-contract.mjs';
import { directorTimelineAuthorityDigest } from '../backend/director-plan.mjs';
import { directorMaterialTasks, DIRECTOR_OPENING_INSPECTION_VERSION } from '../backend/director-materials.mjs';
import { directorNarrativeWorldTasks } from '../backend/director-narrative-plan.mjs';
import { inspectDirectorBlindFrames, directorBlindFrameReservation } from '../backend/director-take-boundary-inspector.mjs';
import { directorOpeningRequirementPolicy, directorOpeningRequirementContext, directorOpeningObservableScope, directorApprovedOpeningEvidence,
  directorOpeningSourceBinding, directorOpeningSourceBindingCurrent } from '../backend/director-opening-requirements.mjs';
import { directorOpeningClarificationSchema, directorOpeningClarificationMessages,
  normalizeDirectorOpeningClarification } from '../backend/director-opening-clarification.mjs';
import { directorOpeningIntentFixtureReply } from './helpers/director-opening-criteria-fixture.mjs';
import { bindReviewedProductionFixture } from './helpers/director-reviewed-production-fixture.mjs';

const hash = buffer => createHash('sha256').update(buffer).digest('hex');
const passed = () => ({ passed: true, description: 'One golden dog with its green sweater, fully visible against a plain background.', issues: [], repairPrompt: '' });
const observation = () => ({ description: 'A golden dog wears a dark green sweater.', subjects: ['One golden dog'], setting: 'Indistinct dark background', style: 'Photographic', uncertainties: ['Breed and hidden body details are not established.'] });
const candidateCast = (visiblePeople = 0, visibleAnimals = 1) => ({ visiblePeople, visibleAnimals, description: visiblePeople || visibleAnimals ? `${visiblePeople} people and ${visibleAnimals} animals are visible in the candidate.` : 'The room contains furniture and no living figures.', uncertainties: [] });
const castScope = (initial, uncertaintyScopes, additionalCastUncertainties = []) => ({ visiblePeople: initial.visiblePeople, visibleAnimals: initial.visibleAnimals,
  description: initial.description, uncertaintyScopes, additionalCastUncertainties });
const inspectionCalls = fixture => fixture.calls.filter(call => !call.schema.properties.actorCriteria);
const criterionChecks = fixture => fixture.calls.filter(call => call.schema.properties.actorCriteria);
const requestData = request => unpackDirectorNarrativePlanFacts(JSON.parse(typeof request.messages[1].content === 'string'
  ? request.messages[1].content : request.messages[1].content.find(part => part.type === 'text').text));
const comparisons = fixture => fixture.calls.filter(call => call.schema.properties.passed && !call.schema.properties.neededChanges);
const intentChecks = fixture => fixture.calls.filter(call => call.schema.properties.neededChanges);
const intentClarificationChecks = fixture => fixture.calls.filter(call => call.schema === directorOpeningIntentClarificationSchema);
const stateChecks = fixture => fixture.calls.filter(call => call.schema.properties.actorStates);
const blindChecks = fixture => fixture.calls.filter(call => call.schema.properties.subjectCount);
function assertUnresolvedOpening(result, f) {
  const gate = result.openingStateGate, judgment = gate.unresolvedJudgment;
  assert.equal(result.passed, false); assert.equal(gate.expectedMatch, false);
  assert.equal(gate.acceptedOpeningEvidence, undefined); assert.equal(gate.clarification, undefined);
  for (const key of ['actorStates', 'propStates', 'sceneStates']) assert.equal(Object.hasOwn(gate, key), false, 'Incomplete judgment cannot manufacture ' + key);
  assert.equal(judgment.status, 'unresolved'); assert.equal(judgment.semanticApproval, false); assert.equal(judgment.pixelApproval, false);
  const direct = Boolean(gate.actualComparison);
  assert.equal(judgment.model.id, direct ? f.project.analysisModelId : f.project.ai?.reviewModelId || f.project.modelId);
  assert.equal(judgment.model.role, direct ? 'image-analyst' : 'screenplay-reviewer');
  assert.equal(judgment.attempts.length, 2); assert.ok(judgment.attempts.every(call => call.status === 'rejected' && call.errorStage === 'normalizer'));
  assert.equal(judgment.attempts[1].correction, judgment.attempts[0].error.message);
  assert.equal(judgment.informedComparison.model.id, f.project.analysisModelId);
  assert.equal(judgment.informedComparison.model.role, 'image-analyst');
  assert.ok(gate.observation.frames[0].facts.length); assert.ok(gate.independentCandidateInventory.items.length);
  assert.equal(result.issues.some(issue => issue.code === 'uncertain'), true);
  assert.equal(comparisons(f).length, 1); assert.equal(stateChecks(f).length, 2); assert.equal(inspectionCalls(f).length, 6);
  return judgment;
}
const mockOpeningInventory = () => ({ items: [
  { category: 'scene-setting', kind: 'physical setting', region: 'whole frame', visibility: 'visible', facts: 'The simulated candidate depicts the physical setting with visible ground and surrounding structures.' },
  { category: 'image-appearance', kind: 'rendered appearance', region: 'whole frame', visibility: 'visible', facts: 'The simulated candidate has a coherent rendered color palette and readable natural lighting.' },
  { category: 'living-figure', kind: 'visible figure', region: 'center', visibility: 'visible', facts: 'The simulated figure is visible with its body, posture and surrounding contact area.' },
  { category: 'other-object', kind: 'visible scene objects', region: 'surroundings', visibility: 'visible', facts: 'The simulated scene objects have readable physical positions and visible surfaces.' },
], limitations: 'Provider fixtures test evidence transport and judgments, not native visual quality.' });
const primaryInventoryWire = inventory => ({
  sceneSetting: structuredClone(inventory.items.find(item => item.category === 'scene-setting')),
  imageAppearance: structuredClone(inventory.items.find(item => item.category === 'image-appearance')),
  items: structuredClone(inventory.items.filter(item => !['scene-setting', 'image-appearance'].includes(item.category))),
  limitations: inventory.limitations,
});
const fixtureSemanticReason = 'The frozen observed entity facts support the stated comparison with the unchanged source-owned target.';
const withFixtureReasons = rows => rows.map(row => ({ ...row, reason: row.reason ?? fixtureSemanticReason }));
const fixtureActorAspects = ['position', 'facing', 'pose', 'hands'];
function fixtureActorComparisons(row) {
  return { id: row.id, evidence: row.evidence ?? fixtureActorAspects.map(aspect => row[aspect]).filter(value => typeof value === 'string').join(' '),
    reason: row.reason ?? fixtureSemanticReason, verdict: row.verdict,
    ...(row.inventoryItemIndices ? { inventoryItemIndices: structuredClone(row.inventoryItemIndices) } : {}) };
}
const withFixtureActorComparisons = rows => rows.map(raw => { const { inventoryItemIndices, ...row } = fixtureActorComparisons(raw); return row; });
const observedActors = rows => rows.map(row => ({ id: row.id, evidence: fixtureActorComparisons(row).evidence, verdict: 'observed' }));
const observedProps = rows => rows.map(row => ({ id: row.id, evidence: row.evidence, verdict: 'observed' }));
const rejectIntent = (f, reason = 'The frozen actual observations do not establish the explicit current source relationship.') => f.intentProvider(() => ({
  passed: false, reason, neededChanges: ['Depict the complete unchanged source-owned first instant with concrete visible support for its requested content.'] }));
function groundedFixtureState(raw, schema, inventory = mockOpeningInventory()) {
  const value = structuredClone(raw);
  if (!schema.properties.actorStates.items.properties.verdict) {
    for (const field of ['actorStates', 'propStates']) value[field] = value[field]?.map(row => {
      const legacy = field === 'actorStates' && row.evidence === undefined ? fixtureActorComparisons(row) : row;
      const { verdict, reason, ...observed } = legacy;
      return { ...observed, inventoryItemIndices: observed.inventoryItemIndices ?? inventory.items.flatMap((item, index) =>
        item.visibility === 'visible' && (field === 'actorStates' ? item.category === 'living-figure' : item.category !== 'image-appearance') ? [index] : []) };
    });
    value.sceneStates ??= ['setting', 'appearance'].map(aspect => ({ aspect,
      inventoryItemIndices: inventory.items.flatMap((item, index) => item.category === (aspect === 'setting' ? 'scene-setting' : 'image-appearance') ? [index] : []) }));
    value.sceneStates = value.sceneStates?.map(({ verdict, reason, ...row }) => row);
    return value;
  }
  if (schema.properties.actorStates.items.properties.evidence) value.actorStates = value.actorStates?.map(row => row.evidence !== undefined ? row : fixtureActorComparisons(row));
  if (schema.properties.actorStates.items.properties.inventoryItemIndices) for (const field of ['actorStates', 'propStates']) value[field]?.forEach(row => {
    const verdict = row.verdict;
    row.inventoryItemIndices ??= (verdict === 'matches'
      ? inventory.items.flatMap((item, index) => item.visibility === 'visible'
        && (field === 'actorStates' ? item.category === 'living-figure' : item.category !== 'image-appearance') ? [index] : []) : []);
    if (schema.properties[field].items.properties.reason) row.reason ??= fixtureSemanticReason;
  });
  if (schema.properties.sceneStates) value.sceneStates ??= ['setting', 'appearance'].map(aspect => ({ aspect, verdict: 'matches',
    reason: 'The simulated independent evidence supports this required aspect.',
    inventoryItemIndices: inventory.items.flatMap((item, index) => item.category === (aspect === 'setting' ? 'scene-setting' : 'image-appearance') ? [index] : []) }));
  return value;
}
const blindFrame = ({ framing = 'waist-up', hands = 'visible', facts = 'The golden dog sits upright beside a garden gate with its forelimbs visible near its chest.' } = {}) => ({
  subjectCount: 1, framing, bodyRegions: { head: 'visible', shoulders: 'visible', torso: 'visible', hands,
    hips: framing === 'full-body' ? 'visible' : 'outside-frame', legs: framing === 'full-body' ? 'visible' : 'outside-frame', feet: framing === 'full-body' ? 'visible' : 'outside-frame' }, facts });

test('synthetic reviewed intent still needs a literal current target and independent observations and preserves a negative decision', () => {
  const observedEvidence = { frame: { facts: 'The synthetic candidate shows an empty shore with no dog or sled.' }, inventory: { items: [] } };
  const input = { sourceAuthority: {}, reviewedPlanOpening: { source: 'reviewed-production-plan', firstPicture: { text: 'One dog sits on a wooden sled beside the garden gate.' } }, observedEvidence };
  const decision = { passed: false, reason: 'The observed empty shore does not establish the required dog and wooden support.', neededChanges: ['Show the source-required dog seated on its wooden sled.'] };
  const reply = directorOpeningIntentFixtureReply(input, decision);
  assert.equal(reply.passed, false); assert.equal(reply.comparison, decision.reason); assert.deepEqual(reply.neededChanges, decision.neededChanges);
  assert.throws(() => directorOpeningIntentFixtureReply({ ...input, observedEvidence: {} }, decision), /literal source and independently observed facts/);
  assert.throws(() => directorOpeningIntentFixtureReply({ sourceAuthority: {}, observedEvidence }, decision), /literal source and independently observed facts/);
  assert.throws(() => directorOpeningIntentFixtureReply({ sourceAuthority: {}, unrelated: input.reviewedPlanOpening, observedEvidence }, decision), /literal source and independently observed facts/);
  assert.throws(() => directorOpeningIntentFixtureReply({ ...input, reviewedPlanOpening: { firstPicture: input.reviewedPlanOpening.firstPicture } }, decision), /literal source and independently observed facts/);
});
const matchingOpeningState = args => {
  const { currentOpening } = requestData(args);
  return { actorStates: currentOpening.actorLabels.filter(actor => !currentOpening.visibleActorIds || currentOpening.visibleActorIds.includes(actor.id)).map(actor => ({ id: actor.id, verdict: 'matches',
    position: 'The figure stands beside the visible garden gate.', facing: 'The face and torso face toward the right.', pose: 'The figure sits upright beside the gate.', hands: 'Both forelimbs are visible near the chest.' })),
    propStates: currentOpening.propDefinitions.filter(prop => !currentOpening.observableScope || currentOpening.observableScope.propIds.includes(prop.id))
      .map(prop => ({ id: prop.id, verdict: 'matches', evidence: 'The folded note is not visible outside the sweater; no contrary owner or location is shown.' })) };
};
function unpackInspection(payload) {
  const resolve = value => Array.isArray(value) ? value.map(resolve) : value && typeof value === 'object'
    ? Object.keys(value).length === 1 && Object.hasOwn(value, 'factRef')
      ? (assert.ok(Object.hasOwn(payload.sharedFacts, value.factRef)), payload.sharedFacts[value.factRef])
      : Object.keys(value).length === 1 && Object.hasOwn(value, 'textParts')
        ? value.textParts.map(resolve).join('') : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolve(item)]))
    : value;
  const decoded = resolve(payload); delete decoded.sharedFacts; return decoded;
}
const nativeMaterialProject = async () => JSON.parse(await readFile(new URL('./fixtures/director-materials-native-generation.json', import.meta.url), 'utf8'));
async function fixture() {
  const buffers = Object.fromEntries(await Promise.all([['candidate', '#c08030'], ['original', '#806030'], ['unrelated', '#0030b0'], ['canonical', '#908030']].map(async ([id, background]) => [id, await sharp({ create: { width: 24, height: 32, channels: 3, background } }).png().toBuffer()])));
  const project = { environmentId: 'authoring', modelId: 'writer', analysisModelId: 'analyst', videoSettings: { width: 512, height: 768 }, references: [
    { id: 'dog', sourceId: 'original', role: 'character', label: 'Dog' }, { id: 'other', sourceId: 'unrelated', role: 'character', label: 'Unrelated person' }],
    referenceAnalysis: [{ referenceId: 'dog', sourceId: 'original', sha256: hash(buffers.original), ...observation() }],
    story: { characters: [{ id: 'max', name: 'Max', appearance: 'Golden dog in a green sweater', referenceIds: ['dog'] }], locations: [{ id: 'yard', name: 'Yard', description: 'Garden gate left and doorway right; later Clara and the dog enter.', referenceIds: [] }],
      continuity: { groups: [{ id: 'group', locationId: 'yard', layout: 'Garden gate left, doorway right', axis: 'Left to right', cameraSide: 'Near side', props: [{ id: 'note', description: 'Folded cream note', initialState: { exists: true, location: 'Inside sweater', ownerId: '', visibility: 'hidden' } }] }] }, beats: [{ id: 'find', groupId: 'group' }] },
    plan: { shots: [{ id: 'shot1', beatId: 'find', characterIds: ['max'], locationId: 'yard', startState: 'Max sits at the gate with note hidden in his sweater.', action: 'Do not leak later action into inspection', endState: 'Do not leak final state into inspection', camera: { shotSize: 'medium', angle: 'eye-level', movement: 'pan', focusEntityId: 'max' }, continuity: { groupId: 'group', start: { actors: [{ id: 'max', position: 'Gate', facing: 'Right', travel: 'none', pose: 'Sitting' }], props: [{ id: 'note', exists: true, location: 'Inside sweater', ownerId: '', visibility: 'hidden' }] } } }] }, materials: { artifacts: [] } };
  const calls = [], reads = [], catalogs = [];
  const model = { id: 'analyst', name: 'Local image analyst', installed: true, available: true, provider: 'managed', context: 8192, vision: { installed: true }, canAnalyze: true };
  const state = { ready: true, models: [model, { id: 'writer', name: 'Local screenplay writer', installed: true, available: true, provider: 'managed', context: 8192 }] };
  let provider = args => args.schema.properties.passed ? passed() : observation(), castProvider = () => candidateCast(), blindProvider = () => blindFrame(), stateProvider = matchingOpeningState, translateState = true,
    intentProvider = () => ({ passed: true, reason: 'The independent frozen evidence supports the exact first-instant source in this synthetic contract fixture.', neededChanges: [] }),
    intentClarificationProvider = args => ({ observations: requestData(args).falliblePriorIssue.questions.map(question => ({ changeIndex: question.changeIndex,
      facts: 'The same candidate retains its previously recorded arrangement; this targeted mock supplies no new evidence of the requested relationship.' })),
      limitations: 'The targeted mock cannot establish additional physical facts.' }),
    inventoryProvider = mockOpeningInventory, currentInventory,
    clarificationProvider = () => ({ items: [], limitations: 'These mocked pixels do not establish additional physical details.' }), scopeProvider = args => {
    const initial = requestData(args).initialObservation;
    return castScope(initial, initial.uncertainties.map((_, index) => ({ index, scope: 'unclear', evidence: 'The candidate pixels do not resolve this possible living-figure ambiguity.' })));
  };
  // Colored pixels and provider replies verify contracts, not native visual quality.
  const runtime = { generate: async args => { calls.push(args); assert.equal(args.samplingProfile, 'grounded', 'Every fresh material observation, comparison and format retry uses grounded sampling.');
    if (args.schema === directorOpeningIntentClarificationSchema) return intentClarificationProvider(args);
    if (args.schema.properties.neededChanges) {
      assert.equal(args.modelId, project.analysisModelId);
      assert.equal(args.messages[1].content.filter(part => part.type === 'image_url').length, requestData(args).observedEvidence.clarification ? 5 : 1);
      return directorOpeningIntentFixtureReply(requestData(args), await intentProvider(args));
    }
    if (args.schema.properties.actorCriteria) {
      throw new Error('A fallible source selector is no longer part of material inspection.');
    }
    if (args.schema.properties.items) {
      currentInventory = requestData(args).scope === 'independent-opening-inventory' ? inventoryProvider(args) : clarificationProvider(args);
      return args.schema.properties.sceneSetting ? primaryInventoryWire(currentInventory) : structuredClone(currentInventory);
    }
    if (args.schema.properties.subjectCount) return blindProvider(args);
    if (args.schema.properties.uncertaintyScopes) return scopeProvider(args);
    if (args.schema.properties.visiblePeople) { const value = castProvider(args); return args.schema.properties.framing ? { ...value, framing: value.framing ?? 'waist-up' } : value; }
    if (args.schema.properties.actorStates) {
      const raw = stateProvider(args), value = translateState ? groundedFixtureState(raw, args.schema, currentInventory) : raw;
      return value;
    }
    return provider(args); } };
  const inspector = createDirectorMaterialInspector({ runtime, modelState: async environmentId => { catalogs.push(environmentId); return structuredClone(state); }, readSourceImage: async (environmentId, sourceId) => { reads.push({ environmentId, sourceId }); return { buffer: buffers[sourceId] }; } });
  const task = { id: 'material_max', kind: 'character', entityId: 'max', label: 'Max', prompt: 'Exactly one golden dog in a green sweater. Preserve its visible markings.', dependencyIds: [] };
  return { project, task, source: { id: 'candidate', environmentId: 'authoring' }, buffers, calls, reads, catalogs, state, inspector, provider: fn => provider = fn, intentProvider: fn => intentProvider = fn, intentClarificationProvider: fn => intentClarificationProvider = fn, castProvider: fn => castProvider = fn, blindProvider: fn => blindProvider = fn, scopeProvider: fn => scopeProvider = fn, stateProvider: fn => stateProvider = fn, rawStateProvider: fn => { translateState = false; stateProvider = fn; }, inventoryProvider: fn => inventoryProvider = fn, clarificationProvider: fn => clarificationProvider = fn };
}
function opening(f) {
  const artifacts = [['film_max', 'character', 'max', 'canonical'], ['film_yard', 'location', 'yard', 'original']].map(([id, kind, entityId, sourceId]) => ({ id, kind, entityId, sourceId, environmentId: 'authoring', label: entityId,
    inspection: { passed: true, sourceHash: hash(f.buffers[sourceId]), description: `Verified canonical ${kind} ${entityId}.` } }));
  f.project.materials.artifacts = artifacts; f.references = structuredClone(artifacts);
  f.task = { id: 'opening', fingerprint: 'fixture-opening-fingerprint', kind: 'opening', shotId: 'shot1', label: 'Opening', prompt: 'Max sits at gate. Note remains hidden.', dependencyIds: artifacts.map(item => item.id) };
  return artifacts;
}

test('fresh material observations use grounded sampling in every ownership mode without relabelling cached observations', async () => {
  for (const mode of ['canonical-character', 'source-grounded', 'manual', 'inherited']) {
    const f = await fixture();
    if (mode === 'canonical-character') f.project.referenceAnalysis = [];
    else {
      const shot = sourceStagedDogOpening(f);
      if (mode === 'manual') f.project.story.manualStoryEdit = true;
      if (mode === 'inherited') f.project.plan.shots.unshift({ id: 'previous_same_set', continuity: { groupId: shot.continuity.groupId } });
      if (mode !== 'source-grounded') f.stateProvider(matchingOpeningState);
    }
    const before = structuredClone(f.project), result = await f.inspector.inspect(f);
    assert.ok(f.calls.length >= 2);
    assert.ok(f.calls.every(request => request.samplingProfile === 'grounded'), mode);
    assert.deepEqual(f.project, before, 'Historical observations and their provenance are not relabelled or rewritten.');
    if (result.openingStateGate) {
      assert.ok(result.openingStateGate.observation.attempts.length > 0);
      assert.ok(result.openingStateGate.observation.attempts.every(attempt => attempt.samplingProfile === 'grounded'));
    }
  }
});

test('preflight admits only the selected prepared managed image analyst, before reading or generating any pixels', async () => {
  const f = await fixture(); assert.deepEqual(await f.inspector.preflight(f.project, 'generation'), { model: { id: 'analyst', name: 'Local image analyst', provider: 'managed' } });
  assert.deepEqual(f.catalogs, ['generation']); assert.equal(inspectionCalls(f).length, 0); assert.equal(f.reads.length, 0);
  const alternatives = structuredClone(f.state.models[0]); alternatives.id = 'other-ready'; f.state.models.push(alternatives);
  for (const change of [model => model.installed = false, model => model.available = false, model => model.vision.installed = false, model => model.provider = 'comfy', model => model.canAnalyze = false]) {
    const original = structuredClone(f.state.models[0]); change(f.state.models[0]);
    await assert.rejects(f.inspector.preflight(f.project, 'generation'), { code: 'director_material_analysis_model_unavailable' }); f.state.models[0] = original;
  }
  await assert.rejects(f.inspector.preflight({ ...f.project, analysisModelId: '' }, 'generation'), { code: 'director_material_analysis_model_unavailable' });
  assert.equal(inspectionCalls(f).length, 0); assert.equal(f.reads.length, 0);
});

test('opening preflight requires the exact selected text reviewer without borrowing analyst readiness or vision', async () => {
  const f = await fixture(); automaticStateOpening(f);
  f.project.ai = { reviewModelId: 'selected-reviewer' };
  const reviewer = { id: 'selected-reviewer', name: 'Selected text reviewer', installed: true, available: true, provider: 'managed', context: 8192 };
  f.state.models.push(reviewer);
  const before = structuredClone(f.project), taskIds = directorMaterialTasks(f.project, { includeComplete: true }).filter(task => task.kind === 'opening').map(task => task.id);
  assert.equal(taskIds.length, 1);
  assert.deepEqual(await f.inspector.preflight(f.project, 'generation', { taskIds }), {
    model: { id: 'analyst', name: 'Local image analyst', provider: 'managed' },
    reviewer: { id: 'selected-reviewer', name: 'Selected text reviewer', provider: 'managed', role: 'screenplay-reviewer' },
  });
  for (const change of [model => model.installed = false, model => model.available = false, model => model.provider = 'comfy']) {
    const original = structuredClone(reviewer); change(reviewer);
    await assert.rejects(f.inspector.preflight(f.project, 'generation', { taskIds }), { code: 'director_material_review_model_unavailable' });
    await assert.rejects(f.inspector.inspect(f), { code: 'director_material_review_model_unavailable' });
    Object.assign(reviewer, original);
  }
  f.project.ai.reviewModelId = 'missing-selected-reviewer';
  await assert.rejects(f.inspector.inspect(f), { code: 'director_material_review_model_unavailable' });
  f.project.ai.reviewModelId = before.ai.reviewModelId;
  await assert.rejects(f.inspector.preflight({ ...f.project, ai: {}, modelId: '' }, 'generation', { taskIds }), { code: 'director_material_review_model_unavailable' });
  assert.deepEqual(f.project, before); assert.equal(inspectionCalls(f).length, 0); assert.equal(f.reads.length, 0);
});

test('opening preflight budgets the analyst and selected reviewer independently with complete unchanged authority', async () => {
  const f = await fixture(); automaticStateOpening(f);
  const taskIds = directorMaterialTasks(f.project, { includeComplete: true }).filter(task => task.kind === 'opening').map(task => task.id);
  const before = structuredClone(f.project);
  f.state.models[0].context = 16384; f.state.models[1].context = 2048;
  await assert.rejects(f.inspector.preflight(f.project, 'generation', { taskIds }), error => {
    assert.equal(error.code, 'director_material_inspection_context_too_large');
    assert.match(error.message, /2048-token selected screenplay reviewer/); return true;
  });
  f.state.models[0].context = 2048; f.state.models[1].context = 16384;
  await assert.rejects(f.inspector.preflight(f.project, 'generation', { taskIds }), error => {
    assert.equal(error.code, 'director_material_inspection_context_too_large');
    assert.match(error.message, /2048-token analyst/); return true;
  });
  f.state.models[0].context = 8192; f.state.models[1].context = 8192;
  const result = await f.inspector.preflight(f.project, 'generation', { taskIds });
  assert.equal(result.reviewer.id, f.project.modelId);
  assert.deepEqual(f.project, before); assert.equal(inspectionCalls(f).length, 0); assert.equal(f.reads.length, 0);
});

test('JIT preflight checks only exact requested materials and rechecks a future scope without truncating its facts', async () => {
  const f = await fixture();
  f.project.story.locations.push({ id: 'future-place', name: 'Future place', description: 'Complete authored future geometry. '.repeat(1500), referenceIds: [] });
  f.project.plan.shots.push({ ...structuredClone(f.project.plan.shots[0]), id: 'future-shot', locationId: 'future-place', startState: 'Max waits in the complete future place.' });
  const before = structuredClone(f.project);
  const currentIds = directorMaterialTasks(f.project, { includeComplete: true, shotIds: ['shot1'] }).map(task => task.id);
  await f.inspector.preflight(f.project, 'generation', { taskIds: currentIds });
  const futureIds = directorMaterialTasks(f.project, { includeComplete: true, shotIds: ['future-shot'] }).map(task => task.id);
  await assert.rejects(f.inspector.preflight(f.project, 'generation', { taskIds: futureIds }), { code: 'director_material_inspection_context_too_large' });
  await assert.rejects(f.inspector.preflight(f.project, 'generation'), { code: 'director_material_inspection_context_too_large' });
  assert.deepEqual(f.project, before); assert.equal(inspectionCalls(f).length, 0); assert.equal(f.reads.length, 0);
});

test('preflight refuses empty, duplicate, non-string or unknown explicit task scopes before reading models or pixels', async () => {
  const f = await fixture(), known = directorMaterialTasks(f.project, { includeComplete: true })[0].id;
  for (const taskIds of [[], [known, known], [known, 'unknown-material'], [null], 'all'])
    await assert.rejects(f.inspector.preflight(f.project, 'generation', { taskIds }), { code: 'director_material_scope_invalid', statusCode: 400 });
  assert.equal(f.catalogs.length, 0); assert.equal(inspectionCalls(f).length, 0); assert.equal(f.reads.length, 0);
});

test('candidate-only cast observation precedes the full comparison with entity-linked, source-hash-verified reference pixels', async () => {
  const f = await fixture(), before = structuredClone(f.project), result = await f.inspector.inspect(f);
  assert.equal(result.passed, true); assert.equal(result.sourceHash, hash(f.buffers.candidate)); assert.equal(result.sourceId, 'candidate'); assert.equal(result.model.id, 'analyst');
  assert.equal(inspectionCalls(f).length, 2); assert.deepEqual(f.reads.map(item => item.sourceId), ['candidate', 'original', 'candidate', 'original']);
  const isolated = inspectionCalls(f)[0], request = comparisons(f)[0], content = request.messages[1].content, data = JSON.parse(content[0].text);
  assert.equal(isolated.schema.properties.visiblePeople.type, 'integer'); assert.equal(isolated.messages[1].content.filter(item => item.type === 'image_url').length, 1);
  assert.equal(isolated.messages[1].content[1].image_url.url, content[1].image_url.url); assert.equal(JSON.stringify(isolated.messages).includes('Max'), false); assert.equal(JSON.stringify(isolated.messages).includes('desiredMaterial'), false);
  assert.deepEqual(result.candidateCastObservation, { ...candidateCast(), sourceId: 'candidate', sourceHash: hash(f.buffers.candidate) });
  assert.deepEqual(data.candidateCastObservation, candidateCast()); assert.equal(isolated.unloadAfter, true); assert.ok(isolated.maxTokens <= 800);
  assert.match(isolated.schema.properties.uncertainties.description, /Only unresolved existence or count of living people or animals/);
  assert.match(isolated.messages[0].content, /uncertainties contains ONLY unresolved existence or count/);
  assert.match(isolated.messages[0].content, /If living cast is clear, return uncertainties: \[\]/);
  assert.match(isolated.messages[0].content, /Unknown props, clothing, materials, identity or framing do not belong in cast uncertainties/);
  assert.equal(Object.hasOwn(result, 'inspectionDiagnostics'), false, 'successful receipts do not persist transient call traces');
  assert.equal(content.filter(item => item.type === 'image_url').length, 2); assert.match(content[1].image_url.url, /^data:image\/jpeg;base64,/);
  const image = Buffer.from(content[1].image_url.url.split(',')[1], 'base64'); assert.equal((await sharp(image).metadata()).width, 24);
  assert.equal(data.desiredMaterial.requiredCastCount, 1); assert.equal(data.desiredMaterial.characters[0].id, 'max'); assert.equal(data.factualReferenceObservations.length, 1);
  assert.equal(data.factualReferenceObservations[0].description, f.project.referenceAnalysis[0].description); assert.equal(JSON.stringify(data).includes('Unrelated person'), false);
  assert.deepEqual(data.factualReferenceObservations[0].entityIds, ['max']); assert.equal(data.factualReferenceObservations[0].reference, 'reference_1');
  assert.equal(JSON.stringify(data).includes(hash(f.buffers.original)), false, 'source hashes stay in the receipt rather than occupying analyst context');
  assert.ok(data.visualInputs.images.every(item => !('sourceId' in item) && !('sha256' in item) && !('referenceId' in item)));
  assert.equal(data.visualInputs.format, 'direct'); assert.deepEqual(data.visualInputs.images.map(item => item.label), ['CANDIDATE', 'REF 1 ORIGINAL']);
  assert.match(content[2].text, /REF 1 ORIGINAL: REFERENCE/); assert.notEqual(content[1].image_url.url, content[3].image_url.url); assert.equal(result.referenceHashes[0].sha256, hash(f.buffers.original));
  assert.equal(request.unloadAfter, true); assert.ok(request.maxTokens <= 1800); assert.deepEqual(f.project, before);
});

test('canonical identity inspection asks for a species-appropriate face and upper wardrobe without reintroducing a full-body opening pose', async () => {
  const f = await fixture(), before = structuredClone(f.project);
  f.project.story.characters[0].appearance += ' Its complete wardrobe also includes brown shoes.';
  const expected = structuredClone(f.project);
  f.provider(() => ({ ...passed(), description: 'One dog face and upper torso show the distinctive golden markings and green sweater against a plain background.' }));
  const result = await f.inspector.inspect(f), request = comparisons(f)[0], data = requestData(request);
  assert.equal(result.passed, true); assert.equal(inspectionCalls(f).length, 2, 'the existing isolated observation and complete comparison are sufficient; no new critic was added');
  const framing = data.inspectionQuestions.find(item => item.code === 'framing').question;
  assert.match(framing, /species-appropriate head and upper body/); assert.match(framing, /readable distinctive face and visible upper wardrobe/);
  assert.match(framing, /whole-body framing, hidden limbs and a story opening pose are not this portrait's job/);
  assert.doesNotMatch(framing, /single complete character|plausibly completed/);
  assert.match(request.messages[0].content, /A canonical character is a species-appropriate face-and-upper-body identity portrait/);
  assert.match(request.messages[0].content, /without turning an animal into a person or inventing unseen breed or age/);
  assert.doesNotMatch(request.messages[0].content, /Canonical full-body portraits|establish original hidden body details/);
  assert.equal(data.desiredMaterial.characters[0].appearance, expected.story.characters[0].appearance);
  assert.equal(data.factualReferenceObservations[0].description, before.referenceAnalysis[0].description);
  assert.deepEqual(f.project, expected); assert.equal(request.messages[1].content.filter(part => part.type === 'image_url').length, 2);
});

test('stale cached observations require a separate image-pixel analysis before comparing the candidate', async () => {
  const f = await fixture(); f.project.referenceAnalysis[0].sha256 = 'stale';
  await f.inspector.inspect(f); assert.equal(inspectionCalls(f).length, 3);
  assert.equal(inspectionCalls(f)[0].schema.properties.visiblePeople.type, 'integer'); assert.equal(inspectionCalls(f)[1].schema.properties.passed, undefined); assert.equal(inspectionCalls(f)[2].schema.properties.passed.type, 'boolean');
  assert.equal(inspectionCalls(f)[1].messages[1].content.filter(item => item.type === 'image_url').length, 1); assert.equal(inspectionCalls(f)[2].messages[1].content.filter(item => item.type === 'image_url').length, 2);
  assert.notEqual(inspectionCalls(f)[1].messages[1].content[1].image_url.url, inspectionCalls(f)[2].messages[1].content[1].image_url.url);
  assert.equal(JSON.parse(inspectionCalls(f)[2].messages[1].content[0].text).factualReferenceObservations[0].uncertainties.length, 1);
});

test('material comparison keeps complete narrative and human art direction distinct from inspiration palette observations', async () => {
  for (const role of ['auto', 'location', 'style']) {
    const f = await fixture();
    Object.assign(f.project.story, { title: 'An unexpected route', synopsis: 'A journey changes its direction.',
      script: 'At dawn a traveler finds a new route. Later the traveler reaches shelter and chooses to stay.',
      bible: 'A quiet painted setting with soft morning light; the location can reinterpret the source image.',
      endingPrompt: 'The traveler settles into the shelter.' });
    Object.assign(f.project, { idea: 'Keep the new route surprising.\n', script: '', style: '' });
    Object.assign(f.project.story.locations[0], { notes: 'Maintain the visible path.', humanDirections: 'The gate stays open.', referenceIds: ['dog'] });
    Object.assign(f.project.references[0], { role, description: 'Use the winding path as inspiration.', notes: 'Keep a calm atmosphere.' });
    Object.assign(f.project.referenceAnalysis[0], { description: 'The observed source has saturated red and gold highlights and a dark violet sky.',
      setting: 'A winding path between trees at night.', style: 'Sharp photographic contrast', uncertainties: ['Time of day is not established.'] });
    f.task = { id: 'material_yard', kind: 'location', entityId: 'yard', label: 'Yard',
      prompt: 'One empty painted view of the required gate and doorway in morning light.', dependencyIds: [] };
    f.castProvider(() => candidateCast(0, 0));
    f.provider(() => ({ passed: true, description: 'The synthetic empty candidate shows the required gate and doorway.', issues: [], repairPrompt: '' }));
    const before = structuredClone(f.project), result = await f.inspector.inspect(f), request = comparisons(f)[0], data = requestData(request);
    assert.equal(result.passed, true, 'The fixture reply tests transport, not actual style approval.');
    assert.deepEqual(data.desiredMaterial.narrativeContext.confirmedStory, Object.fromEntries(['title', 'synopsis', 'script', 'bible', 'endingPrompt'].map(key => [key, before.story[key]])));
    assert.deepEqual(data.desiredMaterial.narrativeContext.humanInput, { idea: before.idea, script: '', style: '' });
    assert.equal(data.desiredMaterial.narrativeContext.filmStyle.source, 'default');
    assert.equal(data.desiredMaterial.location.notes, before.story.locations[0].notes);
    assert.equal(data.desiredMaterial.location.humanDirections, before.story.locations[0].humanDirections);
    const observed = data.factualReferenceObservations[0];
    assert.equal(observed.kind, 'inspiration'); assert.equal(observed.useFor.role, role); assert.equal(observed.useFor.locationId, 'yard');
    assert.deepEqual(observed.referenceInput, { role, label: before.references[0].label, description: before.references[0].description, notes: before.references[0].notes });
    for (const key of ['description', 'subjects', 'setting', 'style', 'uncertainties']) assert.deepEqual(observed[key], before.referenceAnalysis[0][key]);
    assert.match(request.messages[0].content, /kind=inspiration observations\/pixels are reference evidence, not authored rules/);
    assert.match(request.messages[0].content, /filmStyle.source=default is a fallback, not an override/);
    assert.match(request.messages[0].content, /Roles do not make every observed color\/light\/background mandatory/);
    assert.match(request.messages[0].content, /Narrative actions\/endings remain context/);
    assert.deepEqual(f.project, before);
  }
});

test('explicit material style stays exact and genuine native negative findings are never filtered or auto-approved', async () => {
  const f = await fixture();
  f.project.style = '  Painted monochrome identity with a visible striped upper garment.\n';
  f.project.story.script = 'The traveler leaves the station and later finds a home.';
  f.project.story.bible = 'A consistent illustrated world.';
  const negative = { passed: false, description: 'The synthetic figure has the wrong upper garment.',
    issues: [{ code: 'identity', message: 'The required striped upper garment is absent.' }],
    repairPrompt: 'Preserve the approved identity and paint the required visible striped upper garment.' };
  f.provider(() => structuredClone(negative));
  const before = structuredClone(f.project), result = await f.inspector.inspect(f), data = requestData(comparisons(f)[0]);
  assert.equal(data.desiredMaterial.narrativeContext.humanInput.style, before.style);
  assert.equal(data.desiredMaterial.narrativeContext.filmStyle.source, 'project');
  assert.deepEqual(data.desiredMaterial.narrativeContext.confirmedStory, { script: before.story.script, bible: before.story.bible });
  for (const key of ['passed', 'description', 'issues', 'repairPrompt']) assert.deepEqual(result[key], negative[key]);
  assert.equal(comparisons(f).length, 1); assert.deepEqual(f.project, before);
});

test('authority instructions never turn an inspiration-only palette criticism into app approval or erase the native finding', async () => {
  const f = await fixture();
  f.project.story.bible = 'A coherent illustrated world with no fixed color match.';
  f.project.style = '';
  f.project.referenceAnalysis[0].description = 'The source image has a bright scarlet and turquoise palette.';
  const negative = { passed: false, description: 'The synthetic candidate has a different rendered palette.',
    issues: [{ code: 'identity', message: 'The candidate does not match the observed scarlet and turquoise palette.' }],
    repairPrompt: 'Match the observed scarlet and turquoise palette.' };
  f.provider(() => structuredClone(negative));
  const before = structuredClone(f.project), result = await f.inspector.inspect(f), request = comparisons(f)[0];
  for (const key of ['passed', 'description', 'issues', 'repairPrompt']) assert.deepEqual(result[key], negative[key]);
  assert.match(request.messages[0].content, /observation prose alone cannot supply it/);
  assert.equal(requestData(request).factualReferenceObservations[0].description, before.referenceAnalysis[0].description);
  assert.deepEqual(f.project, before);
});

test('opening material comparison retains complete story context and canonical role without replacing first-instant authority', async () => {
  const f = await fixture(); opening(f);
  f.project.story.script = 'The dog begins beside the gate. Later it enters the doorway.';
  f.project.story.bible = 'A coherent painted courtyard.';
  f.project.style = 'Fine ink lines with restrained shading.';
  const before = structuredClone(f.project);
  await f.inspector.inspect(f);
  const data = requestData(comparisons(f)[0]);
  assert.deepEqual(data.desiredMaterial.narrativeContext.confirmedStory, { script: before.story.script, bible: before.story.bible });
  assert.equal(data.desiredMaterial.narrativeContext.humanInput.style, before.style);
  assert.deepEqual(data.desiredMaterial.shotOpening.state, before.plan.shots[0].continuity.start);
  assert.equal(data.factualReferenceObservations[0].useFor.role, 'character');
  assert.equal(data.factualReferenceObservations[1].kind, 'character'); assert.equal(data.factualReferenceObservations[1].useFor.role, 'character');
  assert.equal(data.factualReferenceObservations[1].referenceInput, undefined, 'Canonical evidence is not relabelled as user inspiration.');
  assert.equal(data.factualReferenceObservations[2].kind, 'location'); assert.equal(data.factualReferenceObservations[2].useFor.role, 'location');
  assert.deepEqual(f.project, before);
});

test('oversized complete material story authority fails preflight honestly before any model call or image read', async () => {
  const f = await fixture();
  f.project.story.script = 'A complete unshortened narrative fact. '.repeat(2500);
  f.project.story.bible = 'The full material style remains distinct from observations.';
  const before = structuredClone(f.project);
  await assert.rejects(f.inspector.preflight(f.project, 'generation'), { code: 'director_material_inspection_context_too_large', statusCode: 413 });
  assert.deepEqual(f.project, before); assert.equal(f.calls.length, 0); assert.equal(f.reads.length, 0);
});

test('material overflow transport restores every source, role, observation and correction without changing pixels or native schema', () => {
  const complete = 'An exact complete authored setting with deliberate whitespace.\n'.repeat(40);
  const payload = { desiredMaterial: { narrativeContext: { confirmedStory: { script: complete, bible: complete }, humanInput: { style: complete } }, prompt: complete },
    factualReferenceObservations: Array.from({ length: 6 }, (_, index) => ({ reference: 'reference_' + index, kind: 'inspiration',
      description: complete, useFor: { role: index % 2 ? 'style' : 'auto', candidateCast: false }, uncertainty: 'Unknown concealed details remain unknown.' })),
    correction: { passed: false, issues: [{ code: 'location', message: complete }] } };
  const original = structuredClone(payload), messages = [{ role: 'system', content: 'Judge complete unchanged material data against actual candidate evidence.' },
    { role: 'user', content: [{ type: 'text', text: JSON.stringify(payload) }, { type: 'image_url', image_url: { url: 'data:image/png;base64,frozen_candidate' } }] }];
  const before = structuredClone(messages), selected = directorMaterialInspectionTransport(messages, payload, { context: 8192 });
  assert.notEqual(selected, messages); assert.ok(JSON.stringify(selected).length < JSON.stringify(messages).length);
  assert.deepEqual(unpackDirectorNarrativePlanFacts(JSON.parse(selected[1].content[0].text)), original);
  assert.deepEqual(selected[1].content[1], before[1].content[1]);
  assert.deepEqual(payload, original); assert.deepEqual(messages, before);
  assert.match(selected[0].content, /factRows columns map each ordered row back to its complete object/);
});

test('material transport keeps small requests and codec literal collisions unchanged instead of inventing authority', () => {
  for (const payload of [{ desiredMaterial: { prompt: 'A short exact requirement.' } },
    { desiredMaterial: { prompt: 'Complete unique authored fact. '.repeat(400), humanDirections: { factRef: 'literal-human-value' } },
      factualReferenceObservations: [{ textParts: ['Literal authored object, not a codec command.'] }] }]) {
    const messages = [{ role: 'system', content: 'Judge exact data.' }, { role: 'user', content: [{ type: 'text', text: JSON.stringify(payload) }] }], before = structuredClone(messages);
    const context = payload.desiredMaterial.humanDirections ? 2048 : 16384;
    assert.equal(directorMaterialInspectionTransport(messages, payload, { context }), messages);
    assert.deepEqual(messages, before);
  }
});

test('opening inspections use canonical verified identity observations and exact static start geometry without later action leakage', async () => {
  const f = await fixture(), [artifact] = opening(f);
  await f.inspector.inspect(f); assert.equal(inspectionCalls(f).length, 2);
  const request = comparisons(f)[0], data = requestData(request);
  assert.equal(data.factualReferenceObservations.length, 3); assert.equal(data.factualReferenceObservations[1].description, artifact.inspection.description);
  assert.equal(request.messages[1].content.filter(item => item.type === 'image_url').length, 3); assert.equal(data.visualInputs.images.length, 3);
  assert.equal(data.visualInputs.images[1].reference, 'reference_2'); assert.equal(data.visualInputs.images[1].entityId, artifact.entityId, 'opening retains the canonical pixel-to-identity association without storage IDs');
  assert.deepEqual(data.desiredMaterial.shotOpening.state, f.project.plan.shots[0].continuity.start); assert.equal(data.desiredMaterial.shotOpening.camera.movement, undefined);
  assert.equal(data.desiredMaterial.shotOpening.frame.height, 768); assert.equal(JSON.stringify(data).includes('Do not leak'), false); assert.equal(data.desiredMaterial.shotOpening.geometry.axis, 'Left to right');
});

test('a candidate replaced during isolated or comparative analysis cannot receive a stale visual verdict', async () => {
  for (const phase of ['isolated', 'comparison']) {
    const f = await fixture(), before = structuredClone(f.project);
    const replace = () => { f.buffers.candidate = f.buffers.unrelated; };
    if (phase === 'isolated') f.castProvider(() => { replace(); return candidateCast(); });
    else f.provider(() => { replace(); return passed(); });
    await assert.rejects(f.inspector.inspect(f), error => {
      assert.equal(error.code, 'director_material_inspection_source_changed'); assert.equal(error.statusCode, 409);
      assert.equal(error.retryableOutput, undefined); assert.match(error.message, /candidate changed/); return true;
    });
    assert.equal(comparisons(f).length, 1, 'a stale source fails after analysis without requesting a correction or approving it');
    assert.deepEqual(f.project, before);
  }
});

test('a changed canonical reference is rejected in its original owning environment after analysis', async () => {
  const f = await fixture(); opening(f);
  f.project.materials.artifacts[0].environmentId = 'canonical-owner'; f.references[0].environmentId = 'canonical-owner';
  const before = structuredClone(f.project);
  f.provider(() => { f.buffers.canonical = f.buffers.unrelated; return passed(); });
  await assert.rejects(f.inspector.inspect(f), { code: 'director_material_inspection_source_changed', statusCode: 409, message: 'The material reference changed during inspection.' });
  assert.deepEqual(f.reads.filter(read => read.sourceId === 'canonical'), Array(2).fill({ environmentId: 'canonical-owner', sourceId: 'canonical' }));
  assert.equal(comparisons(f).length, 1); assert.deepEqual(f.project, before);
});

test('opening inspiration observations remain source-bound even when their pixels are omitted from the comparison tiles', async () => {
  const f = await fixture(); opening(f);
  f.project.references[0].sourceId = 'unrelated';
  Object.assign(f.project.referenceAnalysis[0], { sourceId: 'unrelated', sha256: hash(f.buffers.unrelated) });
  const before = structuredClone(f.project);
  f.provider(() => { f.buffers.unrelated = f.buffers.canonical; return passed(); });
  await assert.rejects(f.inspector.inspect(f), { code: 'director_material_inspection_source_changed', statusCode: 409 });
  const data = JSON.parse(comparisons(f)[0].messages[1].content[0].text);
  assert.equal(data.factualReferenceObservations.some(item => item.reference === 'reference_1'), true);
  assert.equal(data.visualInputs.images.some(item => item.reference === 'reference_1'), false);
  assert.equal(f.reads.filter(read => read.sourceId === 'unrelated').length, 2); assert.deepEqual(f.project, before);
});

test('unchanged candidate, canonical pixels and inspiration observations retain their approved receipt after the final source check', async () => {
  const f = await fixture(); opening(f);
  const before = structuredClone(f.project), result = await f.inspector.inspect(f);
  assert.equal(result.passed, true); assert.equal(result.sourceHash, hash(f.buffers.candidate));
  assert.deepEqual(result.referenceHashes.map(reference => reference.sha256), [hash(f.buffers.canonical), hash(f.buffers.original)]);
  const initial = [{ environmentId: 'authoring', sourceId: 'candidate' }, { environmentId: 'authoring', sourceId: 'original' },
    { environmentId: 'authoring', sourceId: 'canonical' }, { environmentId: 'authoring', sourceId: 'original' }];
  assert.deepEqual(f.reads, [...initial, ...initial]); assert.equal(inspectionCalls(f).length, 2); assert.deepEqual(f.project, before);
});

test('opening approval requires every canonical cast and location dependency pixel exactly once before any analysis call', async () => {
  for (const mutate of [f => f.references.pop(), f => f.references.shift(), f => f.references.push(f.references[0]),
    f => f.task.dependencyIds.push(f.task.dependencyIds[0]), f => f.task.dependencyIds.pop(),
    f => f.references[0] = { ...f.references[0], sourceId: 'unrelated' }, f => f.project.materials.artifacts = []]) {
    const f = await fixture(); opening(f); mutate(f);
    await assert.rejects(f.inspector.inspect(f), { code: 'director_material_inspection_dependencies_required' });
    assert.equal(inspectionCalls(f).length, 0, 'no optimistic caption-only verdict is requested'); assert.equal(f.reads.length, 0);
  }
});

test('all linked original pixels are preserved in one labeled sheet when direct-image count exceeds four', async () => {
  const f = await fixture();
  f.project.references = Array.from({ length: 5 }, (_, index) => ({ id: `dog${index}`, sourceId: index % 2 ? 'canonical' : 'original', label: `Dog view ${index}`, role: 'character' }));
  f.project.story.characters[0].referenceIds = f.project.references.map(item => item.id);
  f.project.referenceAnalysis = f.project.references.map(reference => ({ referenceId: reference.id, sourceId: reference.sourceId, sha256: hash(f.buffers[reference.sourceId]), ...observation() }));
  const result = await f.inspector.inspect(f), content = comparisons(f)[0].messages[1].content, data = JSON.parse(content[0].text);
  assert.equal(content.filter(item => item.type === 'image_url').length, 1); assert.equal(result.visualInputFormat, 'labeled-sheet');
  assert.equal(data.visualInputs.images.length, 6); assert.deepEqual(result.referenceHashes.map(item => item.referenceId), f.project.references.map(item => item.id));
  assert.equal(data.factualReferenceObservations.length, 5); const sheet = await sharp(Buffer.from(content[1].image_url.url.split(',')[1], 'base64')).metadata(); assert.equal(sheet.width, 960); assert.ok(sheet.height <= 1024);
});

test('actual four-image token cost selects a sheet on a smaller context while retaining every canonical dependency pixel', async () => {
  const f = await fixture(); f.state.models[0].context = 6144;
  f.project.story.characters.push({ id: 'clara', name: 'Clara', appearance: 'Woman in a red coat', referenceIds: [] }); f.project.plan.shots[0].characterIds.push('clara');
  const artifacts = [['character', 'max', 'canonical'], ['character', 'clara', 'unrelated'], ['location', 'yard', 'original']].map(([kind, entityId, sourceId], index) => ({ id: `film${index}`, kind, entityId, sourceId, environmentId: 'authoring', label: entityId, inspection: { passed: true, sourceHash: hash(f.buffers[sourceId]), description: `Verified canonical ${kind} ${entityId}` } }));
  f.project.materials.artifacts = artifacts; f.references = artifacts; f.task = { id: 'opening', kind: 'opening', shotId: 'shot1', label: 'Opening', prompt: 'Two recurring subjects in the empty yard.', dependencyIds: artifacts.map(item => item.id) };
  f.castProvider(() => candidateCast(1, 1));
  const result = await f.inspector.inspect(f), content = comparisons(f)[0].messages[1].content, data = JSON.parse(content[0].text);
  assert.equal(result.visualInputFormat, 'labeled-sheet'); assert.equal(content.filter(item => item.type === 'image_url').length, 1); assert.equal(data.visualInputs.images.length, 4); assert.equal(data.desiredMaterial.requiredCastCount, 2);
  assert.deepEqual(result.referenceHashes.map(item => item.referenceId), artifacts.map(item => item.id));
});

test('measured direct-image context rejection retries every unchanged fact and pixel in one labeled sheet', async () => {
  for (const imageCount of [2, 3, 4]) {
    const f = await fixture();
    f.project.references = ['original', 'canonical', 'unrelated'].slice(0, imageCount - 1).map((sourceId, index) => ({ id: `dog_view_${index}`, sourceId, label: `Observed dog view ${index}`, role: 'character' }));
    f.project.story.characters[0].referenceIds = f.project.references.map(reference => reference.id);
    f.project.referenceAnalysis = f.project.references.map((reference, index) => ({ referenceId: reference.id, sourceId: reference.sourceId, sha256: hash(f.buffers[reference.sourceId]), ...observation(), description: `Complete distinguishing identity fact from view ${index}.` }));
    const before = structuredClone(f.project);
    f.provider(args => {
      if (comparisons(f).length === 1 && args.messages[1].content.filter(part => part.type === 'image_url').length > 1)
        throw Object.assign(new Error('The measured image request exceeds the context.'), { code: 'ai-context-too-large', statusCode: 400 });
      return passed();
    });
    const result = await f.inspector.inspect(f);
    if (comparisons(f).length === 1) {
      assert.equal(imageCount, 4, 'The complete added story/role authority makes the four-image estimate choose its existing sheet fallback.');
      assert.equal(result.visualInputFormat, 'labeled-sheet'); assert.equal(result.passed, true);
      const data = requestData(comparisons(f)[0]);
      assert.equal(data.visualInputs.images.length, imageCount);
      assert.deepEqual(data.factualReferenceObservations.map(item => item.description), before.referenceAnalysis.map(item => item.description));
      assert.deepEqual(f.project, before); continue;
    }
    assert.equal(inspectionCalls(f).length, 3); assert.equal(result.passed, true); assert.equal(result.visualInputFormat, 'labeled-sheet');
    const [direct, sheet] = comparisons(f), directData = JSON.parse(direct.messages[1].content[0].text), sheetData = JSON.parse(sheet.messages[1].content[0].text);
    const directImages = direct.messages[1].content.filter(item => item.type === 'image_url'), sheetImages = sheet.messages[1].content.filter(item => item.type === 'image_url');
    assert.equal(directImages.length, imageCount, 'the estimate admitted the complete direct request before the actual tokenizer rejected it');
    assert.equal(sheetImages.length, 1); assert.deepEqual(sheet.schema, direct.schema); assert.equal(sheet.maxTokens, direct.maxTokens); assert.equal(sheet.modelId, direct.modelId); assert.equal(sheet.unloadAfter, true);
    assert.equal(sheet.messages[0].content, direct.messages[0].content);
    assert.deepEqual(sheetData, { ...directData, nextImage: 'LABELED SHEET: evaluate only its large CANDIDATE tile; other tiles are references.', visualInputs: { ...directData.visualInputs, format: 'labeled-sheet' } }, 'only the labeled pixel transport changes; no facts or labels are omitted, shortened or corrected');
    const sourceIds = ['candidate', ...f.project.references.map(reference => reference.sourceId)];
    assert.deepEqual(f.reads.map(read => read.sourceId), [...sourceIds, ...sourceIds], 'sheet recovery reuses the owned pixels; the final verdict rechecks every source once');
    assert.deepEqual(result.referenceHashes.map(reference => reference.referenceId), f.project.references.map(reference => reference.id));
    assert.deepEqual(f.project, before);
    const sheetBuffer = Buffer.from(sheetImages[0].image_url.url.split(',')[1], 'base64');
    for (let index = 0; index < directImages.length; index++) {
      const directBuffer = Buffer.from(directImages[index].image_url.url.split(',')[1], 'base64'), metadata = await sharp(directBuffer).metadata();
      const expected = await sharp(directBuffer).extract({ left: Math.floor(metadata.width / 2), top: Math.floor(metadata.height / 2), width: 1, height: 1 }).raw().toBuffer();
      const actual = await sharp(sheetBuffer).extract({ left: index ? (index - 1) * 240 + 120 : 480, top: index ? 480 : 208, width: 1, height: 1 }).raw().toBuffer();
      assert.ok([...expected].every((channel, channelIndex) => Math.abs(channel - actual[channelIndex]) <= 8), `candidate/reference ${index} actual pixel content remains present in the sheet`);
    }
  }
});

test('measured context rejection of the complete one-sheet recovery remains an explicit failure', async () => {
  const f = await fixture();
  f.provider(() => { throw Object.assign(new Error(comparisons(f).length === 1 ? 'Direct request is too large.' : 'Complete sheet request is too large.'), { code: 'ai-context-too-large', statusCode: 400 }); });
  await assert.rejects(f.inspector.inspect(f), { code: 'ai-context-too-large', statusCode: 400, message: 'Complete sheet request is too large.' });
  assert.equal(inspectionCalls(f).length, 3); assert.equal(JSON.parse(comparisons(f)[1].messages[1].content[0].text).visualInputs.format, 'labeled-sheet');
  assert.deepEqual(f.reads.map(read => read.sourceId), ['candidate', 'original']);
  const oneImage = await fixture(); oneImage.task = { id: 'location', kind: 'location', entityId: 'yard', label: 'Yard', prompt: 'Empty establishing view.', dependencyIds: [] };
  oneImage.castProvider(() => candidateCast(0, 0));
  oneImage.provider(() => { throw Object.assign(new Error('One-image request is too large.'), { code: 'ai-context-too-large' }); });
  await assert.rejects(oneImage.inspector.inspect(oneImage), { code: 'ai-context-too-large' }); assert.equal(oneImage.calls.length, 2, 'a single comparison image does not enter a redundant sheet-retry loop');
  const alreadySheet = await fixture();
  alreadySheet.project.references = Array.from({ length: 5 }, (_, index) => ({ id: `view${index}`, sourceId: 'original', role: 'character' }));
  alreadySheet.project.story.characters[0].referenceIds = alreadySheet.project.references.map(reference => reference.id);
  alreadySheet.project.referenceAnalysis = alreadySheet.project.references.map(reference => ({ referenceId: reference.id, sourceId: reference.sourceId, sha256: hash(alreadySheet.buffers.original), ...observation() }));
  alreadySheet.provider(() => { throw Object.assign(new Error('Initial complete sheet is too large.'), { code: 'ai-context-too-large' }); });
  await assert.rejects(alreadySheet.inspector.inspect(alreadySheet), { code: 'ai-context-too-large', message: 'Initial complete sheet is too large.' });
  assert.equal(alreadySheet.calls.length, 2); assert.equal(JSON.parse(comparisons(alreadySheet)[0].messages[1].content[0].text).visualInputs.format, 'labeled-sheet', 'an already-sheet failure never loops');
});

test('cancellation between measured context rejection and sheet retry cannot admit another analysis', async () => {
  const f = await fixture(), controller = new AbortController(), before = structuredClone(f.project);
  f.provider(() => { controller.abort(); throw Object.assign(new Error('Measured context rejection.'), { code: 'ai-context-too-large', statusCode: 400 }); });
  await assert.rejects(f.inspector.inspect({ ...f, signal: controller.signal }), { name: 'AbortError' });
  assert.equal(inspectionCalls(f).length, 2); assert.deepEqual(f.reads.map(read => read.sourceId), ['candidate', 'original']); assert.deepEqual(f.project, before);
});

test('empty canonical locations preserve authored place facts even when their description mentions later cast', async () => {
  const f = await fixture(); f.task = { id: 'location', kind: 'location', entityId: 'yard', label: 'Yard', prompt: 'Empty establishing view.', dependencyIds: [] };
  f.castProvider(() => candidateCast(0, 0));
  await f.inspector.inspect(f); const data = JSON.parse(comparisons(f)[0].messages[1].content[0].text);
  assert.equal(data.desiredMaterial.requiredCastCount, 0); assert.deepEqual(data.desiredMaterial.characters, []); assert.equal(data.desiredMaterial.location.description, f.project.story.locations[0].description);
  assert.equal(data.factualReferenceObservations.length, 0); assert.deepEqual(f.reads.map(item => item.sourceId), ['candidate', 'candidate']);
});

test('a valid negative canonical location comparison retains all findings and exact frozen cast uncertainty without a metadata retry', async () => {
  for (const reportsUncertainty of [false, true]) {
    const f = await fixture(), question = 'The two visible dogs may be repeated bodies rather than one physical dog represented twice.';
    f.task = { id: 'location', kind: 'location', entityId: 'yard', label: 'Yard', prompt: 'Empty establishing view.', dependencyIds: [] };
    const initial = { ...candidateCast(0, 2), uncertainties: [question] }, before = structuredClone(f.project);
    const negative = { passed: false, description: 'Two vertically stacked garden scenes each contain a dog and sled.',
      issues: [{ code: 'cast-count', message: 'The empty setting contains two visible animals.' }, { code: 'props', message: 'The extra sled is outside the requested static set.' },
        ...(reportsUncertainty ? [{ code: 'uncertain', message: 'The repeated dog bodies remain unresolved.' }] : [])],
      repairPrompt: 'Render one empty garden with its unchanged gate and doorway; remove living figures and the extra sled.' };
    f.castProvider(() => initial); f.provider(() => negative);
    const result = await f.inspector.inspect(f);
    assert.equal(result.passed, false); assert.equal(result.description, negative.description); assert.equal(result.repairPrompt, negative.repairPrompt);
    assert.deepEqual(result.issues.slice(0, negative.issues.length), negative.issues);
    assert.deepEqual(result.issues.map(issue => issue.code), ['cast-count', 'props', 'uncertain']);
    assert.deepEqual(result.candidateCastGate, { passed: false, authority: 'frozen-candidate-only-observation', uncertainties: [question], comparisonDescription: negative.description });
    assert.deepEqual(result.candidateCastObservation.uncertainties, [question]);
    assert.equal(comparisons(f).length, 1, 'valid failed quality evidence must reach image repair without a comparator grammar retry');
    assert.equal(inspectionCalls(f).length, 3, 'one blind cast, one scope decision and one negative comparison');
    assert.deepEqual(result.candidateCastScopeReview.initialObservation.uncertainties, [question], 'the original isolated question remains in its scope ledger');
    result.candidateCastGate.uncertainties.push('Receipt-only mutation');
    assert.deepEqual(initial.uncertainties, [question]); assert.deepEqual(result.candidateCastObservation.uncertainties, [question]); assert.deepEqual(f.project, before);
  }
});

test('canonical location cast uncertainty still rejects optimistic approval and invalid or repairless negative answers', async () => {
  for (const value of [passed(), { passed: false, description: 'A dog occupies the empty yard.', issues: [{ code: 'cast-count', message: 'Unexpected dog.' }], repairPrompt: '' },
    { passed: false, description: 'A dog occupies the empty yard.', issues: [{ code: 'unsupported', message: 'Unexpected dog.' }], repairPrompt: 'Render the unchanged empty yard.' }]) {
    const f = await fixture(), question = 'The distant animal-shaped body could be another dog.';
    f.task = { id: 'location', kind: 'location', entityId: 'yard', label: 'Yard', prompt: 'Empty establishing view.', dependencyIds: [] };
    f.castProvider(() => ({ ...candidateCast(0, 1), uncertainties: [question] })); f.provider(() => value);
    await assert.rejects(f.inspector.inspect(f), error => {
      assert.equal(error.code, 'director_material_inspection_invalid');
      assert.deepEqual(error.inspectionDiagnostics.candidateCastObservation.uncertainties, [question]);
      assert.equal(error.inspectionDiagnostics.calls.filter(call => call.phase === 'material-comparison').length, 2);
      return true;
    });
    assert.equal(comparisons(f).length, 2, 'only malformed or optimistic contradictory output uses the bounded metadata retry');
  }
});

test('an occupied location inspiration has only place authority in the empty candidate inspection', async () => {
  const f = await fixture(); emptyRoomWithHumanReference(f);
  await f.inspector.inspect(f);
  const request = comparisons(f)[0], data = requestData(request);
  assert.deepEqual(data.inspectionQuestions.map(question => question.code), ['cast-count', 'location', 'props', 'framing']);
  assert.equal(data.inspectionQuestions.some(question => question.code === 'identity' || question.code === 'state'), false);
  assert.deepEqual(data.factualReferenceObservations[0].useFor, { role: 'character', characterIdentityIds: [], locationId: 'yard', candidateCast: false, candidatePose: false });
  assert.equal(data.factualReferenceObservations[0].description, 'One man in a dark jacket stands beside blue curtains.');
  assert.equal(data.desiredMaterial.location.description, f.project.story.locations[0].description);
  assert.equal(data.desiredMaterial.prompt, f.task.prompt);
  assert.equal(request.messages[1].content.filter(part => part.type === 'image_url').length, 2, 'the human-bearing source pixels remain available for architecture comparison');
});

test('each material receives focused obligations while opening state and canonical identity remain distinct', async () => {
  const f = await fixture(); await f.inspector.inspect(f);
  const portrait = JSON.parse(comparisons(f)[0].messages[1].content[0].text);
  assert.deepEqual(portrait.inspectionQuestions.map(question => question.code), ['cast-count', 'identity', 'framing']);
  assert.equal(portrait.desiredMaterial.prompt, f.task.prompt);
  assert.deepEqual(portrait.factualReferenceObservations[0].useFor, { role: 'character', characterIdentityIds: ['max'], locationId: '', candidateCast: false, candidatePose: false });
  f.calls.length = 0; opening(f); await f.inspector.inspect(f);
  const frame = JSON.parse(comparisons(f)[0].messages[1].content[0].text);
  assert.deepEqual(frame.inspectionQuestions.map(question => question.code), ['cast-count', 'identity', 'location', 'state', 'props', 'framing']);
  assert.deepEqual(frame.factualReferenceObservations.map(item => item.useFor), [
    { role: 'character', characterIdentityIds: ['max'], locationId: '', candidateCast: false, candidatePose: false },
    { role: 'character', characterIdentityIds: ['max'], locationId: '', candidateCast: false, candidatePose: false },
    { role: 'location', characterIdentityIds: [], locationId: 'yard', candidateCast: false, candidatePose: false },
  ]);
  assert.deepEqual(frame.desiredMaterial.shotOpening.state, f.project.plan.shots[0].continuity.start);
  assert.equal(frame.desiredMaterial.shotOpening.state.props[0].visibility, 'hidden');
  assert.match(frame.inspectionQuestions.find(question => question.code === 'props').question, /hidden\/offscreen prop need not be visible/);
  assert.match(frame.inspectionQuestions.find(question => question.code === 'state').question, /not later action, end state or neutral reference poses/);
});

function fullBodyHumanOpening(f) {
  opening(f); f.project.story.characters[0].name = 'Young Man'; f.project.story.characters[0].appearance = 'One adult man in a dark navy suit.';
  const shot = f.project.plan.shots[0]; shot.camera = { shotSize: 'medium', angle: 'eye-level', movement: 'static', focusEntityId: 'max' };
  shot.prompt = 'Structured medium static shot.'; shot.promptProvenance = directorPromptProvenance('Original generated camera direction.', shot.prompt);
  f.castProvider(() => ({ ...candidateCast(1, 0), description: 'The one adult man is visible from the top of his head through both feet with floor below them.', framing: 'full-body' }));
  f.blindProvider(() => blindFrame({ framing: 'full-body', facts: 'The man stands beside the garden doorway, fully visible from head to feet, with both arms near his torso.' }));
  return shot;
}

function automaticStateOpening(f) {
  const shot = fullBodyHumanOpening(f);
  shot.startState = 'The man stands left of the doorway facing the viewer, with both hands inside his pockets. The cream note stays hidden in his sweater.';
  shot.continuity.start.actors[0] = { id: 'max', position: 'Left of doorway', facing: 'Viewer', travel: 'none', pose: 'Standing with both hands in pockets' };
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  f.castProvider(() => ({ ...candidateCast(1, 0), description: 'One man is visible waist-up beside the garden gate.', framing: 'waist-up' }));
  f.blindProvider(() => blindFrame({ hands: 'occluded', facts: 'The man stands left of the doorway facing the viewer, with visible forearms entering both pockets and fingers occluded inside them.' }));
  f.stateProvider(args => ({ ...matchingOpeningState(args), actorStates: [{ id: 'max', verdict: 'matches', position: 'The man stands to the left of the visible doorway.',
    facing: 'His face and torso face the viewer.', pose: 'He stands upright with both forearms angled into pockets.', hands: 'The visible forearms enter both pockets; the fingers are hidden inside them.' }] }));
  return shot;
}
function unknownOpeningHands(args) {
  const value = matchingOpeningState(args);
  return { ...value, actorStates: value.actorStates.map(actor => ({ ...actor, verdict: 'unverifiable',
    position: 'The man stands in the center of the room.', facing: 'His face and torso face the viewer.', pose: 'The bent arms extend behind the torso.',
    hands: 'Both hands are occluded behind the torso; no hand near the bouquet can be seen.' })),
    };
}

test('only current automatic openings get a blind candidate observation followed by text-only complete start-state comparison', async () => {
  const f = await fixture(), shot = automaticStateOpening(f), before = structuredClone(f.project);
  const result = await f.inspector.inspect(f), [request] = stateChecks(f), input = requestData(request), parts = request.messages[1].content;
  assert.equal(stateChecks(f).length, 1); assert.equal(inspectionCalls(f).length, 5); assert.equal(comparisons(f).length, 1); assert.equal(blindChecks(f).length, 1);
  assert.equal(request.modelId, f.project.modelId);
  assert.ok(f.calls.filter(call => call !== request).every(call => call.modelId === f.project.analysisModelId));
  assert.ok(request.maxTokens <= 1600); assert.equal(request.unloadAfter, true); assert.equal(parts.filter(part => part.type === 'image_url').length, 0);
  const blind = blindChecks(f)[0], blindParts = blind.messages[1].content;
  assert.equal(blindParts.filter(part => part.type === 'image_url').length, 1);
  const castPixels = Buffer.from(inspectionCalls(f)[0].messages[1].content[1].image_url.url.split(',')[1], 'base64');
  const blindPixels = Buffer.from(blindParts.find(part => part.type === 'image_url').image_url.url.split(',')[1], 'base64');
  const [castSize, blindSize] = await Promise.all([sharp(castPixels).metadata(), sharp(blindPixels).metadata()]);
  assert.deepEqual([blindSize.width, blindSize.height], [castSize.width, castSize.height], 'the blind observer retains the entire candidate frame rather than a pose crop');
  assert.deepEqual(JSON.parse(blindParts[0].text), { scope: 'blind-direct-images', frames: [{ label: 'CANDIDATE', time: 0 }] });
  assert.equal(JSON.stringify(blind.messages).includes(shot.startState), false);
  assert.equal(JSON.stringify(blind.messages).includes(shot.action), false);
  assert.equal(JSON.stringify(blind.messages).includes('currentOpening'), false);
  assert.equal(JSON.stringify(blind.messages).includes('Young Man'), false);
  assert.equal(JSON.stringify(blind.messages).includes('canonical'), false);
  assert.deepEqual(input.observation, result.openingStateGate.observation.frames[0]);
  assert.equal(input.observation.bodyRegions.hands, 'occluded');
  assert.match(input.observation.facts, /visible forearms entering both pockets/);
  assert.equal(result.openingStateGate.observation.sourceHashes.length, 1);
  assert.equal(result.openingStateGate.observation.sourceHashes[0].sha256, hash(castPixels));
  assert.equal(result.openingStateGate.observation.scope, 'blind-direct-images');
  assert.equal(input.image, 'CANDIDATE ONLY'); assert.equal(input.currentOpening.startState, shot.startState); assert.deepEqual(input.currentOpening.start, shot.continuity.start);
  assert.deepEqual(input.currentOpening.camera, { shotSize: 'medium', angle: 'eye-level', focusEntityId: 'max' });
  assert.deepEqual(input.currentOpening.actorLabels, [{ id: 'max', name: 'Young Man' }]); assert.deepEqual(input.currentOpening.propDefinitions, [{ id: 'note', description: 'Folded cream note' }]);
  assert.equal(JSON.stringify(input).includes('initialState'), false); assert.equal(input.currentOpening.currentAction, shot.action);
  assert.equal(JSON.stringify(input).includes(shot.endState), false); assert.equal(input.currentOpening.actorLabels[0].appearance, undefined);
  assert.equal(input.requiredScene.appearance, result.openingStateGate.authority.filmAppearance);
  assert.equal(JSON.stringify(input).includes('Original generated camera'), false); assert.equal(JSON.stringify(input).includes('factualReferenceObservations'), false);
  assert.match(request.messages[0].content, /nearby arms cannot establish contact or custody/); assert.match(request.messages[0].content, /Hidden\/offscreen\/absent props need no invented depiction/);
  assert.match(request.messages[0].content, /the expected ledger and source are requirements, never observed proof/);
  assert.match(request.messages[0].content, /Use actorLabels and propDefinitions to map observed figures and objects to registry IDs/);
  assert.equal(result.passed, true); assert.equal(result.openingStateGate.expectedMatch, true); assert.equal(result.openingStateGate.sourceHash, hash(f.buffers.candidate));
  assert.equal(result.openingStateGate.model.id, f.project.modelId); assert.equal(result.openingStateGate.model.role, 'screenplay-reviewer');
  assert.equal(result.openingStateGate.observationModel.id, f.project.analysisModelId); assert.deepEqual(result.openingStateGate.authority.start, shot.continuity.start); assert.deepEqual(f.project, before);
});

function sourceInitialPoseOpening(f, action) {
  // The selected production analyst has 16K context; source-only text review
  // fixtures previously used the separate 8K writer before direct pixels.
  f.state.models[0].context = 16384;
  const shot = automaticStateOpening(f);
  f.project.language = 'English'; f.project.story.pipeline = 'narrative-first-v1';
  const source = action + '\n'; f.project.story.script = source + '\nA later scene has a different completed posture.';
  f.project.story.storyboard = { sourceRanges: [{ eventId: shot.beatId, mode: 'temporal-source-coverage', startOffset: 0, endOffset: source.length, sourceText: source }] };
  shot.action = action; shot.startState = 'The man stands left of the doorway, facing the viewer, in a neutral pose. The note remains hidden.';
  shot.continuity.start.actors[0].pose = 'neutral'; shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  compileSourceFixturePicture(f, shot);
  return shot;
}

function compileSourceFixturePicture(f, shot) {
  shot.duration = 10;
  // This opening fixture authors a hold through all four windows. Compile
  // its exact physical END from that hold instead of leaving legacy data.
  shot.continuity.end = structuredClone(shot.continuity.start);
  const actors = Object.fromEntries(shot.continuity.start.actors.map(({ id, ...state }) => [id, { presence: 'in-scene', ...state }]));
  const ids = shot.camera.frameCast?.startIds || Object.keys(actors);
  // This synthetic full-scene camera explicitly selects its visible START
  // objects. Hidden or future objects remain only in the physical ledger.
  const framedPropIds = shot.continuity.start.props.filter(prop => prop.exists && prop.visibility === 'visible').map(prop => prop.id);
  shot.camera.frameCast = { startIds: ids, endIds: shot.camera.frameCast?.endIds || ids };
  shot.timeline = { version: 1, duration: 10, opening: { actors, props: structuredClone(shot.continuity.start.props) },
    firstPicture: { version: 1, text: 'A single current-camera view depicts the complete source-requested ready-to-act instant in its current setting, before any later action.' },
    segments: [0, 1, 2, 3].map(index => ({ index, startSeconds: index * 2.5, endSeconds: (index + 1) * 2.5,
      actors: Object.fromEntries(Object.entries(actors).map(([id, state]) => [id, { action: '', endState: index === 3
        ? Object.fromEntries(Object.entries({ presence: 'in-scene', ...structuredClone(shot.continuity.end.actors.find(actor => actor.id === id) || state) }).filter(([key]) => key !== 'id'))
        : structuredClone(state) }])),
      propChanges: index === 3 ? Object.fromEntries(shot.continuity.end.props.map(({ id, ...state }) => [id, state])) : {},
      camera: { ...shot.camera, framedActorIds: ids, framedPropIds, direction: 'A stable current view.', endPicture: 'scene' }, dialogue: [], sound: {} })) };
  shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: directorTimelineAuthorityDigest(f.project, shot) });
}

function sourceStagedDogOpening(f, source = 'Max the golden dog sits on a wooden sled, wearing a green sweater.') {
  const shot = sourceInitialPoseOpening(f, source);
  f.project.story.characters[0].name = 'Max'; f.project.story.characters[0].appearance = 'Golden dog in a green sweater';
  shot.continuity.start.actors[0] = { id: 'max', position: 'on sled', facing: 'towards the slope', travel: 'stationary', pose: 'sitting' };
  shot.continuity.start.props = [{ id: 'sled', exists: true, location: 'on snowy slope', ownerId: 'max', visibility: 'visible' }];
  f.project.story.continuity.groups[0].props = [{ id: 'sled', description: 'Wooden sled', initialState: structuredClone(shot.continuity.start.props[0]) }];
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  compileSourceFixturePicture(f, shot);
  f.castProvider(() => ({ ...candidateCast(0, 1), description: 'One golden dog wearing a green sweater sits on a wooden sled, facing the viewer.', framing: 'full-body' }));
  f.blindProvider(() => blindFrame({ framing: 'full-body', facts: 'One golden dog wearing a green sweater sits on a wooden sled resting on the snow. The dog faces the viewer, with both forepaws visible on the sled.' }));
  f.stateProvider(args => {
    const { currentOpening } = requestData(args);
    assert.equal(currentOpening.currentAction, source); assert.equal(currentOpening.requirementPolicy.mode, 'source-grounded-new-set');
    assert.match(args.messages[0].content, /not compatibility judgments, approval, corrections or bodily visibility requirements/);
    return { actorStates: [{ id: 'max', verdict: 'matches', position: 'Seated on the wooden sled.', facing: 'Facing the viewer.', pose: 'Sitting upright on the sled.', hands: 'Both forepaws rest visibly on the sled.' }],
      propStates: [{ id: 'sled', verdict: 'matches', evidence: 'The wooden sled rests on snow beneath the seated dog; it is not carried or worn.' }] };
  });
  return shot;
}

function cameraScopedPropOpening(f, source) {
  const shot = sourceStagedDogOpening(f, source);
  const future = { id: 'future_garment', exists: true, location: 'not-yet-entered', ownerId: 'later_actor', visibility: 'hidden' };
  f.project.story.characters.push({ id: 'later_actor', name: 'Later actor', appearance: 'A later participant wearing a pale garment.', referenceIds: [] });
  f.project.story.continuity.groups[0].props.push({ id: future.id, description: 'Pale garment for the later participant', initialState: structuredClone(future) });
  shot.continuity.start.props.push(future);
  shot.continuity.end = structuredClone(shot.continuity.start);
  shot.duration = 10;
  shot.camera.frameCast = { startIds: ['max'], endIds: ['max'] };
  const actor = { presence: 'in-scene', ...Object.fromEntries(Object.entries(shot.continuity.start.actors[0]).filter(([key]) => key !== 'id')) };
  // Explicit compiler-receipt fixture for observable-scope contracts. Its
  // provider outputs and colored pixels make no native quality claim.
  shot.timeline = { version: 1, duration: shot.duration, opening: { actors: { max: actor }, props: structuredClone(shot.continuity.start.props) },
    firstPicture: { version: 1, text: 'One dog sits on a wooden sled beside the garden gate.' },
    segments: [0, 1, 2, 3].map(index => ({ index, startSeconds: index * 2.5, endSeconds: (index + 1) * 2.5,
      actors: { max: { action: '', endState: structuredClone(actor) } }, propChanges: {},
      camera: { ...shot.camera, framedActorIds: ['max'], framedPropIds: ['sled'], direction: 'A stable view of the seated dog.', endPicture: 'scene' }, dialogue: [], sound: {} })) };
  shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: directorTimelineAuthorityDigest(f.project, shot) });
  return shot;
}

test('reviewed Plan opening comparison uses only its approved start while full future ledger remains archived', async () => {
  const f = await fixture(), shot = cameraScopedPropOpening(f);
  bindReviewedProductionFixture(f.project, { originalStory: 'A companion makes a journey through a garden. 원본 Ω' });
  f.stateProvider(args => {
    const { currentOpening } = requestData(args);
    assert.equal(currentOpening.requirementPolicy.mode, 'reviewed-production-plan');
    assert.equal(args.schema.properties.actorStates.items.properties.verdict, undefined,
      'mapping independent observations does not add a second Plan quality decision');
    return matchingOpeningState(args);
  });
  const before = structuredClone(f.project), result = await f.inspector.inspect(f);
  const packet = requestData(comparisons(f)[0]).desiredMaterial.shotOpening;
  assert.equal(packet.requirementPolicy.mode, 'reviewed-production-plan');
  assert.deepEqual(packet.reviewedPlanOpening.firstPicture, shot.timeline.firstPicture);
  assert.deepEqual(packet.reviewedPlanOpening.actors[0].physicalStart, shot.timeline.opening.actors.max);
  assert.deepEqual(packet.propDefinitions.map(prop => prop.id), ['sled']);
  assert.equal(packet.stagingProposal, undefined);
  assert.equal(packet.reviewedPlan, undefined);
  assert.equal(packet.currentFirstFrame, undefined, 'the approved starting target is transported once');
  assert.equal(JSON.stringify(packet).includes('future_garment'), false);
  assert.match(comparisons(f)[0].messages[0].content, /reviewedPlanOpening owns the first-instant pictured meaning/);
  assert.match(comparisons(f)[0].messages[0].content, /Later timed actions remain later/);
  assert.equal(result.openingStateGate.authority.reviewedPlan.originalStory, before.story.script);
  assert.deepEqual(result.openingStateGate.authority.start.props, shot.continuity.start.props);
  assert.deepEqual(result.openingStateGate.propStates.map(prop => prop.id), ['sled']);
  assert.equal(result.openingStateGate.intentReview.input.target.reviewedPlanOpening.reviewFingerprint,
    f.project.planSemanticReview.inputFingerprint);
  assert.equal(result.passed, true, 'synthetic replies establish transport only, not actual native image quality');
  assert.deepEqual(f.project, before);
});

test('camera-bound first/new-set proof requests only current visible props while preserving complete future physical authority', async () => {
  for (const newSet of [false, true]) {
    const f = await fixture(), shot = cameraScopedPropOpening(f);
    if (newSet) f.project.plan.shots.unshift({ id: 'previous_other_set', continuity: { groupId: 'other_set' } });
    const before = structuredClone(f.project);
    const result = await f.inspector.inspect(f), gate = result.openingStateGate, request = stateChecks(f)[0];
    const payload = requestData(request);
    assert.equal(payload.currentOpening.requirementPolicy.mode, 'source-grounded-new-set');
    assert.deepEqual(payload.currentOpening.observableScope, { version: 1, propIds: ['sled'] });
    assert.deepEqual(request.schema.properties.propStates.items.properties.id.enum, ['sled']);
    assert.equal(request.schema.properties.propStates.minItems, 1); assert.equal(request.schema.properties.propStates.maxItems, 1);
    assert.equal(payload.stagingProposal, undefined, 'The selected language reviewer does not receive automatic physical proposals as evidence.');
    assert.ok(payload.currentOpening.currentFirstFrame.props.every(prop => !Object.hasOwn(prop, 'physicalStart')));
    assert.equal(payload.currentOpening.propDefinitions.some(prop => prop.id === 'future_garment'), true);
    assert.equal(payload.currentOpening.currentAction, shot.action); assert.equal(payload.currentOpening.sourcePassage.sourceText, before.story.storyboard.sourceRanges[0].sourceText);
    assert.equal(result.passed, true); assert.deepEqual(gate.propStates.map(prop => prop.id), ['sled']);
    assert.deepEqual(gate.observableScope, { version: 1, propIds: ['sled'] });
    assert.deepEqual(gate.authority.start.props, shot.continuity.start.props);
    assert.equal(gate.authority.start.props[1].visibility, 'hidden');
    assert.deepEqual(gate.acceptedOpeningEvidence.observableScope, gate.observableScope);
    const artifact = { kind: 'opening', shotId: shot.id, sourceId: result.sourceId, fingerprint: 'scope-task', inspection: { ...result, taskFingerprint: 'scope-task' } };
    assert.deepEqual(directorApprovedOpeningEvidence(f.project, shot, artifact), gate.acceptedOpeningEvidence);
    const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
    const previousFingerprint = hash(JSON.stringify(canonical({ version: 1, storyId: f.project.story.id || '',
      context: directorOpeningRequirementContext(f.project, shot),
      shot: Object.fromEntries(['id', 'beatId', 'action', 'startState', 'continuity', 'camera', 'promptProvenance', 'timelineProvenance']
        .filter(key => shot[key] !== undefined).map(key => [key, shot[key]])) })));
    const oldProof = structuredClone(artifact);
    delete oldProof.inspection.openingStateGate.observableScope;
    delete oldProof.inspection.openingStateGate.acceptedOpeningEvidence.observableScope;
    oldProof.inspection.openingStateGate.acceptedOpeningEvidence.requirementFingerprint = previousFingerprint;
    assert.equal(directorApprovedOpeningEvidence(f.project, shot, oldProof), null, 'An actual pre-scope fingerprint cannot claim the newly scoped review.');
    for (const change of [value => { value.inspection.openingStateGate.acceptedOpeningEvidence.observableScope.propIds.push('future_garment'); },
      value => { const row = { id: 'future_garment', verdict: 'matches', evidence: 'The garment is not independently observed.' };
        value.inspection.openingStateGate.propStates.push(row); value.inspection.openingStateGate.acceptedOpeningEvidence.propStates.push(structuredClone(row)); },
      value => { value.inspection.openingStateGate.acceptedOpeningEvidence.requirementFingerprint = '0'.repeat(64); }]) {
      const stale = structuredClone(artifact); change(stale); assert.equal(directorApprovedOpeningEvidence(f.project, shot, stale), null);
    }
    assert.deepEqual(f.project, before); assert.equal(stateChecks(f).length, 1); assert.equal(comparisons(f).length, 1);
  }
});

test('camera-bound prop scope cannot hide a required visible mismatch, missing object or uncertain/occluded proof', async () => {
  for (const failure of ['missing', 'wrong', 'occluded', 'uncertain']) {
    const f = await fixture(); cameraScopedPropOpening(f);
    const verdict = failure === 'wrong' ? 'contradicts' : 'unverifiable';
    f.stateProvider(args => ({ ...matchingOpeningState(args), propStates: [{ id: 'sled', verdict,
      evidence: failure === 'wrong' ? 'A different visible plastic chair replaces the required wooden sled.' : `The required sled is ${failure}; these pixels do not establish it.`, inventoryItemIndices: [] }] }));
    f.provider(() => ({ passed: false, description: 'The required opening object is not established.', issues: [{ code: 'props', message: 'Required current object evidence fails.' }], repairPrompt: 'Restore the current required source object.' }));
    rejectIntent(f);
    const result = await f.inspector.inspect(f);
    assert.equal(result.passed, false); assert.equal(result.openingStateGate.expectedMatch, false);
    assert.deepEqual(result.openingStateGate.propStates.map(prop => [prop.id, prop.verdict]), [['sled', 'observed']]);
    assert.equal(result.openingStateGate.acceptedOpeningEvidence, undefined);
    assert.equal(result.issues.some(issue => issue.code === 'props'), true);
  }
});

test('source-grounded missing or occluded mappings remain observed facts and only independent intent and material decisions admit them', async () => {
  for (const visibility of ['missing', 'occluded', 'uncertain']) for (const intentPassed of [true, false]) {
    const f = await fixture(); cameraScopedPropOpening(f);
    const inventory = mockOpeningInventory();
    if (visibility !== 'missing') inventory.items[3].visibility = visibility;
    f.inventoryProvider(() => inventory);
    const indices = visibility === 'missing' ? [] : [3];
    f.stateProvider(args => ({ ...matchingOpeningState(args), propStates: [{ id: 'sled',
      evidence: `The independent object evidence is ${visibility}; no hidden surface is asserted.`, inventoryItemIndices: indices }] }));
    if (!intentPassed) rejectIntent(f, 'The independent evidence does not establish the source-required wooden support.');
    const before = structuredClone(f.project), result = await f.inspector.inspect(f), gate = result.openingStateGate;
    assert.equal(result.passed, intentPassed); assert.equal(gate.expectedMatch, intentPassed);
    assert.equal(gate.propStates[0].verdict, 'observed'); assert.equal(gate.propStates[0].reason, undefined);
    assert.deepEqual(gate.evidenceBindings.sled.inventoryItemIndices, indices);
    assert.deepEqual(gate.evidenceBindings.sled.observedFacts, indices.map(index => inventory.items[index]));
    assert.equal(gate.clarification, undefined); assert.equal(stateChecks(f).length, 1); assert.equal(intentChecks(f).length, intentPassed ? 1 : 2);
    assert.equal(intentClarificationChecks(f).length, intentPassed ? 0 : 1);
    assert.equal(gate.intentReview.input.originalInspection.passed, true); assert.equal(gate.intentReview.input.originalInspection.openingStateGate.expectedMatch, false);
    assert.equal(Boolean(gate.acceptedOpeningEvidence), intentPassed); assert.deepEqual(f.project, before);
  }
});

test('manual and inherited openings retain every physical prop obligation despite a narrower first-camera proposal', async () => {
  for (const policy of ['manual', 'inherited']) {
    const f = await fixture(), shot = cameraScopedPropOpening(f);
    if (policy === 'manual') f.project.story.manualStoryEdit = true;
    else f.project.plan.shots.unshift({ id: 'previous_same_set', continuity: { groupId: shot.continuity.groupId } });
    f.stateProvider(args => ({ ...matchingOpeningState(args), propStates: [
      { id: 'sled', verdict: 'matches', evidence: 'The required wooden sled remains beneath the seated dog.' },
      { id: 'future_garment', verdict: 'unverifiable', evidence: 'The inherited garment custody cannot be independently established.' },
    ] }));
    f.provider(() => ({ passed: false, description: 'The complete strict object contract remains unverified.', issues: [{ code: 'props', message: 'Inherited object custody is unverified.' }], repairPrompt: 'Restore the complete original physical contract.' }));
    const result = await f.inspector.inspect(f), request = stateChecks(f)[0];
    assert.deepEqual(request.schema.properties.propStates.items.properties.id.enum, ['sled', 'future_garment']);
    assert.deepEqual(directorOpeningObservableScope(result.openingStateGate.authority).propIds, ['sled', 'future_garment']);
    assert.equal(result.passed, false); assert.equal(result.openingStateGate.propStates[1].verdict, 'unverifiable');
    assert.equal(result.openingStateGate.acceptedOpeningEvidence, undefined);
  }
});

test('source-grounded scene targets keep complete source/human context while gaze failures belong to actor rows', async () => {
  const f = await fixture(), source = 'In daylight, Max sits on a wooden sled beside the garden gate, looking toward the gate and wearing a green sweater.';
  f.project.idea = 'Keep the source gaze and the readable setting. 사람의 전체 지시  그대로.';
  const shot = cameraScopedPropOpening(f, source), before = structuredClone(f.project);
  f.stateProvider(args => {
    const data = requestData(args), system = args.messages[0].content;
    assert.deepEqual(data.requiredScene, { location: { id: 'yard', name: 'Yard', description: before.story.locations[0].description }, appearance: 'Cinematic naturalistic imagery, coherent lighting and color palette, consistent film art direction.' });
    assert.equal(Object.hasOwn(data.requiredScene, 'firstPicture'), false);
    assert.deepEqual(data.currentOpening.currentFirstFrame.firstPicture, before.plan.shots[0].timeline.firstPicture);
    assert.equal(data.currentOpening.currentAction, source);
    assert.deepEqual(data.currentOpening.sourcePassage, before.story.storyboard.sourceRanges[0]);
    assert.equal(data.currentOpening.humanDirections.idea, before.idea);
    assert.equal(args.schema.properties.sceneStates.items.properties.reason, undefined); assert.equal(args.schema.properties.sceneStates.items.properties.verdict, undefined);
    assert.equal(args.modelId, f.project.analysisModelId);
    return { ...matchingOpeningState(args), actorStates: [{ id: 'max', verdict: 'contradicts',
      position: 'The dog sits on the wooden sled beside the gate.', facing: 'The dog visibly faces the camera instead of the source-required gate.',
      pose: 'The dog remains seated upright.', hands: 'Both forepaws rest on the sled.', inventoryItemIndices: [2] }],
      sceneStates: [
        { aspect: 'setting', verdict: 'matches', reason: 'The directly observed gate and ground establish the required garden setting.', inventoryItemIndices: [0] },
        { aspect: 'appearance', verdict: 'matches', reason: 'The readable natural daylight matches the required lighting and rendering.', inventoryItemIndices: [1] },
      ] };
  });
  f.provider(() => ({ passed: false, description: 'The observed gaze contradicts the required opening action.',
    issues: [{ code: 'state', message: 'The dog looks at the camera rather than the source-required gate.' }], repairPrompt: 'Restore the unchanged source gaze.' }));
  rejectIntent(f);
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, false); assert.equal(result.openingStateGate.actorStates[0].verdict, 'observed');
  assert.deepEqual(result.openingStateGate.sceneStates.map(row => row.verdict), ['observed', 'observed']);
  assert.deepEqual(result.issues.map(row => row.code), ['state']);
  assert.equal(result.openingStateGate.acceptedOpeningEvidence, undefined);
  assert.equal(inspectionCalls(f).length, 8); assert.equal(intentChecks(f).length, 2); assert.equal(intentClarificationChecks(f).length, 1); assert.equal(stateChecks(f).length, 1); assert.deepEqual(f.project, before);
});

test('source-grounded whole-actor review preserves concrete observed source contradiction and independent intent findings', async () => {
  const f = await fixture(), action = 'At dusk, a man stands on a wooden pier, staring out to sea. His hands rest at his sides.';
  f.project.idea = 'Preserve this exact first instant. 사용자의 원문  그대로.';
  const shot = sourceInitialPoseOpening(f, action), before = structuredClone(f.project);
  const facts = 'The man faces the viewer, with the sea behind his right shoulder and wooden pier boards below him.';
  f.blindProvider(() => blindFrame({ facts }));
  f.inventoryProvider(() => ({ ...mockOpeningInventory(), items: mockOpeningInventory().items.map(item => item.category === 'living-figure' ? { ...item, facts } : item) }));
  f.clarificationProvider(() => ({ ...mockOpeningInventory(), items: mockOpeningInventory().items.map(item => item.category === 'living-figure' ? { ...item, facts } : item) }));
  f.stateProvider(request => {
    const payload = requestData(request), row = request.schema.properties.actorStates.items;
    assert.equal(request.modelId, f.project.analysisModelId); assert.equal(request.messages[1].content.filter(part=>part.type==='image_url').length,1);
    assert.equal(payload.currentOpening.currentAction, action); assert.deepEqual(payload.currentOpening.sourcePassage,before.story.storyboard.sourceRanges[0]);
    assert.equal(payload.currentOpening.humanDirections.idea,before.idea); assert.equal(row.properties.facing,undefined);
    assert.deepEqual(Object.keys(row.properties),['id','evidence','inventoryItemIndices']);
    assert.ok(request.messages[0].content.includes('Camera-relative front/side/back view alone does not establish a relationship to a scene referent'));
    return {...matchingOpeningState(request),actorStates:[{id:'max',evidence:facts,reason:'The observed gaze differs from the source scene relationship.',verdict:'contradicts',inventoryItemIndices:[2]}]};
  });
  f.intentProvider(request=>{
    const data=requestData(request), observed=unpackDirectorNarrativePlanFacts(data.observedEvidence);
    const authority = directorOpeningRequirementContext(f.project, shot);
    assert.deepEqual(data.sourceAuthority, { sourcePassage: authority.sourcePassage, currentAction: action, humanDirections: authority.humanDirections });
    assert.equal(data.target, undefined); assert.equal(data.sourceAuthority.firstPicture, undefined);
    assert.equal(observed.frame.facts,facts);
    return {passed:false,reason:'The frozen observed gaze contradicts the unchanged first instant.',neededChanges:['Compose the camera, subject and source referent consistently.']};
  });
  const result=await f.inspector.inspect(f),gate=result.openingStateGate;
  assert.equal(result.passed,false); assert.equal(gate.expectedMatch,false); assert.equal(gate.acceptedOpeningEvidence,undefined);
  assert.equal(gate.actorStates[0].evidence,facts); assert.equal(gate.actorStates[0].verdict,'observed');
  assert.equal(gate.intentReview.passed,false); assert.equal(intentChecks(f).length,2); assert.equal(intentClarificationChecks(f).length,1);
  assert.equal(gate.intentReview.input.target.currentAction, action);
  assert.deepEqual(gate.intentReview.input.target.firstPicture, shot.timeline.firstPicture);
  assert.deepEqual(gate.intentReview.input.target.humanDirections, directorOpeningRequirementContext(f.project, shot).humanDirections);
  assert.deepEqual(gate.evidenceBindings.max.observedFacts.map(item=>item.facts),[facts]);
  assert.equal(gate.evidenceBindings.max.observedFacts.some(item=>item.facts===gate.actorStates[0].reason),false);
  assert.deepEqual(gate.authority.start,before.plan.shots[0].continuity.start); assert.equal(result.inspectionVersion,DIRECTOR_OPENING_INSPECTION_VERSION);
  assert.deepEqual(f.project,before);
});

test('empty source actor or prop observation evidence exhaust bounded judgment and retain unresolved nonapproval despite an optimistic comparator', async () => {
  for (const field of ['actorStates', 'propStates']) for (const evidence of ['', '   ']) {
    const f = await fixture(), shot = sourceStagedDogOpening(f), before = structuredClone(f.project);
    f.stateProvider(request => { const raw = matchingOpeningState(request); raw[field][0].evidence = evidence; return raw; });
    const result = await f.inspector.inspect(f), unresolved = assertUnresolvedOpening(result, f);
    assert.equal(unresolved.informedComparison.rawOutput.passed, true);
    assert.ok(unresolved.attempts.every(attempt => (field === 'actorStates' ? attempt.output[field][0].evidence : attempt.output[field][0].evidence) === evidence));
    assert.ok(unresolved.attempts.every(attempt => attempt.error.code === 'director_material_inspection_invalid'));
    assert.equal(result.openingStateGate.authority.currentAction, shot.action);
    assert.deepEqual(result.openingStateGate.authority.sourcePassage, before.story.storyboard.sourceRanges[0]);
    assert.deepEqual(f.project, before);
  }
});

test('manual and inherited opening rows retain their old schema and do not silently gain a source-only comparison reason', async () => {
  for (const ownership of ['manual', 'inherited']) {
    const f = await fixture(), shot = sourceStagedDogOpening(f);
    if (ownership === 'manual') f.project.story.manualStoryEdit = true;
    else f.project.plan.shots.unshift({ id: 'previous_same_set', continuity: { groupId: shot.continuity.groupId } });
    f.stateProvider(request => {
      for (const field of ['actorStates', 'propStates']) {
        assert.equal(request.schema.properties[field].items.properties.reason, undefined);
        assert.equal(request.schema.properties[field].items.required.includes('reason'), false);
      }
      assert.equal(request.schema.$defs?.actorAspect, undefined);
      assert.equal(request.schema.properties.actorStates.items.properties.facing.type, 'string');
      return matchingOpeningState(request);
    });
    const result = await f.inspector.inspect(f);
    assert.notEqual(result.openingStateGate.authority.requirementPolicy.mode, 'source-grounded-new-set');
    assert.equal(result.openingStateGate.actorStates.some(row => Object.hasOwn(row, 'reason')), false);
    assert.equal(result.openingStateGate.propStates.some(row => Object.hasOwn(row, 'reason')), false);
  }
});

test('source whole-actor contradictions and unresolved required relationships remain negative regardless of a wardrobe-only comparator', async () => {
  for(const verdict of ['contradicts','unverifiable']){
    const f=await fixture(),source='The traveler waits beside the doorway looking toward the gate.'; sourceInitialPoseOpening(f,source);
    const evidence=verdict==='contradicts'?'The figure looks toward the opposite visible doorway.':'The requested gate is outside the picture, so the gaze relation cannot be established.';
    f.stateProvider(args=>({...matchingOpeningState(args),actorStates:[{id:'max',evidence,reason:'The required source relationship is not established.',verdict,inventoryItemIndices:[]}]}));
    rejectIntent(f);
    const before=structuredClone(f.project),result=await f.inspector.inspect(f),gate=result.openingStateGate;
    assert.equal(gate.actorStates[0].verdict,'observed'); assert.equal(gate.actorStates[0].evidence,evidence);
    assert.equal(gate.expectedMatch,false); assert.equal(result.passed,false); assert.equal(gate.acceptedOpeningEvidence,undefined);
    assert.equal(stateChecks(f)[0].schema.properties.actorStates.items.properties.position,undefined); assert.deepEqual(f.project,before);
  }
});

test('source-unspecified concealed body details are not mandatory facets and current proof binds whole-actor evidence and independent intent',async()=>{
  const f=await fixture(),shot=sourceStagedDogOpening(f,'A dog sits on a wooden sled wearing a green sweater.');
  const evidence='The dog sits on the visible sled facing the viewer. Its forepaws are concealed behind the sled edge.';
  f.stateProvider(args=>({...matchingOpeningState(args),actorStates:[{id:'max',evidence,reason:'The observed seated support matches the source; no hand requirement is stated.',verdict:'matches',inventoryItemIndices:[2]}]}));
  const before=structuredClone(f.project),result=await f.inspector.inspect(f),gate=result.openingStateGate;
  assert.equal(result.passed,true); assert.equal(gate.actorStates[0].evidence,evidence);assert.equal(gate.actorStates[0].verdict,'observed');
  assert.equal(gate.authority.start.actors[0].facing,'towards the slope'); assert.equal(gate.actorStates[0].aspectComparisons,undefined);
  assert.equal(gate.intentReview.passed,true); assert.equal(gate.acceptedOpeningEvidence.version,3);
  const artifact={kind:'opening',shotId:shot.id,sourceId:result.sourceId,fingerprint:'actor-proof',inspection:{...result,taskFingerprint:'actor-proof'}};
  assert.deepEqual(directorApprovedOpeningEvidence(f.project,shot,artifact),gate.acceptedOpeningEvidence);
  for(const edit of [a=>a.inspection.openingStateGate.acceptedOpeningEvidence.actorStates[0].evidence+=' changed',a=>a.inspection.openingStateGate.acceptedOpeningEvidence.intentReview.reason+=' changed',a=>a.inspection.inspectionVersion=14]){
    const changed=structuredClone(artifact);edit(changed);assert.equal(directorApprovedOpeningEvidence(f.project,shot,changed),null);
  }
  assert.deepEqual(f.project,before);assert.equal(intentChecks(f).length,1);
});

test('source actor output allocation covers multiple actors and props with the identical allowance in preflight and actual calls', async () => {
  const f = await fixture(), shot = sourceStagedDogOpening(f, 'Two dogs sit beside three visible garden objects.');
  f.state.models.forEach(model => model.context = 16384);
  f.project.story.characters.push({ id: 'second', name: 'Second dog', appearance: 'A second golden dog.', referenceIds: [] });
  shot.characterIds.push('second'); shot.continuity.start.actors.push({ ...shot.continuity.start.actors[0], id: 'second' });
  shot.camera.frameCast = { startIds: ['max', 'second'], endIds: ['max', 'second'] };
  for (const id of ['bench', 'bowl']) {
    const prop = { id, exists: true, location: 'beside the dogs', ownerId: '', visibility: 'visible' };
    shot.continuity.start.props.push(prop); f.project.story.continuity.groups[0].props.push({ id, description: 'Visible garden ' + id, initialState: structuredClone(prop) });
  }
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  const canonical = { id: 'film_second', kind: 'character', entityId: 'second', sourceId: 'canonical', environmentId: 'authoring',
    inspection: { passed: true, sourceHash: hash(f.buffers.canonical), description: 'Verified second canonical dog.' } };
  f.project.materials.artifacts.push(canonical); f.references.push(canonical); f.task.dependencyIds.push(canonical.id);
  f.castProvider(() => ({ ...candidateCast(0, 2), framing: 'full-body' }));
  f.blindProvider(() => ({ ...blindFrame({ framing: 'full-body', facts: 'Two dogs sit beside the visible sled, bench and bowl.' }), subjectCount: 2 }));
  f.stateProvider(matchingOpeningState);
  compileSourceFixturePicture(f, shot);
  const before = structuredClone(f.project), taskIds = directorMaterialTasks(f.project, { includeComplete: true }).filter(task => task.kind === 'opening').map(task => task.id);
  assert.equal(taskIds.length, 1); await f.inspector.preflight(f.project, 'authoring', { taskIds });
  assert.equal(inspectionCalls(f).length, 0); assert.equal(f.reads.length, 0);
  const result = await f.inspector.inspect(f), call = stateChecks(f)[0];
  assert.equal(call.schema.properties.actorStates.minItems, 2); assert.equal(call.schema.properties.propStates.minItems, 3);
  assert.ok(call.maxTokens >= 1600, 'The full whole-actor evidence and all requested object records receive output allowance.');
  const maximum = { actorStates: ['max', 'second'].map(id => ({ id, evidence: 'O'.repeat(300), inventoryItemIndices: [0, 1, 2, 3, 4, 5, 6, 7] })),
    propStates: ['sled', 'bench', 'bowl'].map(id => ({ id, evidence: 'O'.repeat(240), inventoryItemIndices: [0, 1, 2, 3, 4, 5, 6, 7] })),
    sceneStates: ['setting', 'appearance'].map(aspect => ({ aspect, inventoryItemIndices: [0, 1, 2, 3, 4, 5, 6, 7] })) };
  assert.ok(call.maxTokens >= Math.ceil(JSON.stringify(maximum).length / 3) + 128);
  assert.equal(result.passed, true); assert.deepEqual(f.project, before);
  const context = f.state.models.find(model => model.id === f.project.analysisModelId).context;
  f.state.models.find(model => model.id === f.project.analysisModelId).context = call.maxTokens;
  f.calls.length = 0; f.reads.length = 0;
  await assert.rejects(f.inspector.preflight(f.project, 'authoring', { taskIds }), { code: 'director_material_inspection_context_too_large' });
  assert.equal(inspectionCalls(f).length, 0); assert.equal(f.reads.length, 0);
  f.state.models.find(model => model.id === f.project.analysisModelId).context = context;
});

test('source-grounded initial intent preflight uses the exact selected image analyst before pixels without requiring an unrelated writer',async()=>{
  const f=await fixture(),shot=cameraScopedPropOpening(f,'The traveler stands beside a fountain looking toward its water.');
  f.project.ai={reviewModelId:'missing-selected-reviewer'};
  f.state.models[1].installed=false;
  const before=structuredClone(f.project),taskIds=[directorMaterialTasks(f.project,{includeComplete:true}).find(row=>row.kind==='opening').id];
  await f.inspector.preflight(f.project,'authoring',{taskIds});
  assert.equal(f.calls.length,0);assert.equal(f.reads.length,0);assert.equal(criterionChecks(f).length,0);assert.deepEqual(f.project,before);
  const result=await f.inspector.inspect(f);assert.equal(result.passed,true);
  assert.equal(intentChecks(f)[0].modelId,f.project.analysisModelId);assert.equal(result.openingStateGate.intentReview.model.role,'image-analyst');
  assert.deepEqual(f.project,before);
  const absent=await fixture();cameraScopedPropOpening(absent);absent.project.analysisModelId='missing-selected-analyst';
  await assert.rejects(absent.inspector.preflight(absent.project,'authoring'),{code:'director_material_analysis_model_unavailable'});
  await assert.rejects(absent.inspector.inspect(absent),{code:'director_material_analysis_model_unavailable'});
  assert.equal(absent.calls.length,0);assert.equal(absent.reads.length,0);
});

test('source-grounded direct comparison keeps an unobservable required landmark relation unapproved',async()=>{
 const f=await fixture(),source='The traveler stands beside a doorway looking toward a fountain beyond the courtyard.';sourceInitialPoseOpening(f,source);
 const evidence='The traveler stands beside the doorway, but the required fountain is outside the camera crop.';
 f.stateProvider(request=>{const data=requestData(request);assert.equal(data.currentOpening.currentAction,source);assert.equal(request.modelId,f.project.analysisModelId);
 assert.equal(request.messages[1].content.filter(part=>part.type==='image_url').length,1);return {...matchingOpeningState(request),actorStates:[{id:'max',evidence,reason:'The referent is insufficient to establish the gaze.',verdict:'unverifiable',inventoryItemIndices:[]}]};});
 rejectIntent(f);
 const before=structuredClone(f.project),result=await f.inspector.inspect(f),gate=result.openingStateGate;
 assert.equal(result.passed,false);assert.equal(gate.expectedMatch,false);assert.equal(gate.actorStates[0].verdict,'observed');assert.equal(gate.actorStates[0].evidence,evidence);
 assert.equal(gate.acceptedOpeningEvidence,undefined);assert.equal(gate.actualComparison.role,'image-analyst');assert.deepEqual(gate.sourceBinding,directorOpeningSourceBinding(f.project,f.project.plan.shots[0]));assert.deepEqual(f.project,before);
});

test('a holistic direct comparison retains raw negative verdict and evidence without source applicability reclassification',async()=>{
 for(const verdict of ['contradicts','unverifiable']){
  const f=await fixture();sourceStagedDogOpening(f,'The traveler looks toward the distant doorway.');
  const evidence=verdict==='contradicts'?'The gaze points away from the visible doorway.':'The doorway is outside the crop; the relative gaze is not established.';
  f.stateProvider(args=>({...matchingOpeningState(args),actorStates:[{id:'max',evidence,reason:'The required relationship is not established.',verdict,inventoryItemIndices:[]}]}));
  rejectIntent(f);
  const result=await f.inspector.inspect(f),gate=result.openingStateGate;assert.equal(result.passed,false);assert.equal(gate.actorStates[0].verdict,'observed');assert.equal(gate.actorStates[0].evidence,evidence);
  assert.equal(gate.acceptedOpeningEvidence,undefined);assert.equal(criterionChecks(f).length,0);assert.equal(gate.sourceCriteria,undefined);
 }
});

test('an observation mapper cannot add approval, a semantic reason, replacement target, cue selector or old mandatory facet fields',async()=>{
 for(const extra of ['verdict','reason','requiredRelationship','sourceCueIds','applicability','criterionSupport','facing']){
  const f=await fixture();sourceStagedDogOpening(f);
  f.rawStateProvider(request=>{const value=groundedFixtureState(matchingOpeningState(request),request.schema);value.actorStates[0][extra]=extra==='sourceCueIds'?[]:extra==='verdict'?'matches':'A replacement observed target.';return value;});
  const result=await f.inspector.inspect(f),unresolved=assertUnresolvedOpening(result,f);
  assert.ok(unresolved.attempts.every(attempt=>Object.hasOwn(attempt.output.actorStates[0],extra)));assert.equal(criterionChecks(f).length,0);assert.equal(intentChecks(f).length,0);
 }
});

test('approved app source bindings reject changed complete authority, selected analyst and pixel proof while unrelated writer preferences stay irrelevant', async () => {
  const f = await fixture(), shot = cameraScopedPropOpening(f), result = await f.inspector.inspect(f);
  const artifact = { kind: 'opening', shotId: shot.id, sourceId: result.sourceId, fingerprint: 'source-binding-proof',
    inspection: { ...result, taskFingerprint: 'source-binding-proof' } };
  assert.deepEqual(directorApprovedOpeningEvidence(f.project, shot, artifact), result.openingStateGate.acceptedOpeningEvidence);
  assert.deepEqual(result.openingStateGate.sourceBinding, directorOpeningSourceBinding(f.project, shot));
  assert.equal(result.openingStateGate.sourceCriteria, undefined);
  const comparison = result.openingStateGate.actualComparison;
  assert.deepEqual(comparison, { version: 1, model: { id: 'analyst', name: 'Local image analyst', provider: 'managed' },
    role: 'image-analyst', visualInputFormat: 'direct', sourceId: result.sourceId, sourceHash: result.sourceHash });
  assert.deepEqual(result.openingStateGate.acceptedOpeningEvidence.actualComparison, comparison);
  const unusedReviewerChanged = structuredClone(f.project); unusedReviewerChanged.ai = { reviewModelId: 'unused-unavailable-reviewer' };
  assert.deepEqual(directorApprovedOpeningEvidence(unusedReviewerChanged, shot, artifact), result.openingStateGate.acceptedOpeningEvidence);
  for (const edit of [value => value.analysisModelId = 'other-analyst',
    value => value.idea = 'A new exact human requirement.', value => value.plan.shots[0].timeline.firstPicture.text += ' ',
    value => value.story.storyboard.sourceRanges[0].sourceText += ' ']) {
    const changed = structuredClone(f.project); edit(changed); assert.equal(directorApprovedOpeningEvidence(changed, changed.plan.shots[0], artifact), null);
  }
  for (const edit of [value => value.inspection.openingStateGate.authority.sourcePassage.sourceText += ' ',
    value => value.inspection.openingStateGate.acceptedOpeningEvidence.sourceBinding.targetDigest = 'a'.repeat(64),
    value => value.inspection.openingStateGate.acceptedOpeningEvidence.actorStates[0].evidence += ' Changed actual evidence.',
    value => value.inspection.openingStateGate.acceptedOpeningEvidence.actualComparison.sourceHash = 'a'.repeat(64),
    value => { value.inspection.openingStateGate.actualComparison.model.id = 'writer'; value.inspection.openingStateGate.acceptedOpeningEvidence.actualComparison.model.id = 'writer'; },
    value => { value.inspection.openingStateGate.actualComparison.visualInputFormat = 'observations'; value.inspection.openingStateGate.acceptedOpeningEvidence.actualComparison.visualInputFormat = 'observations'; },
    value => { delete value.inspection.openingStateGate.actualComparison; delete value.inspection.openingStateGate.acceptedOpeningEvidence.actualComparison; },
    value => { delete value.inspection.openingStateGate.sourceBinding; delete value.inspection.openingStateGate.acceptedOpeningEvidence.sourceBinding; },
    value => value.inspection.inspectionVersion = 13]) {
    const changed = structuredClone(artifact); edit(changed); assert.equal(directorApprovedOpeningEvidence(f.project, shot, changed), null);
  }
  assert.equal(directorOpeningSourceBindingCurrent(f.project, shot, result.openingStateGate.sourceBinding, result.openingStateGate.authority), true);
});

test('malformed observed relationships preserve app-owned source binding and both rejected outputs without inventing state or approval', async () => {
  const f = await fixture(); sourceStagedDogOpening(f);
  const before = structuredClone(f.project);
  f.stateProvider(request => {
    const actor = fixtureActorComparisons(matchingOpeningState(request).actorStates[0]);
    actor.evidence = '';
    return { ...matchingOpeningState(request), actorStates: [actor] };
  });
  const result = await f.inspector.inspect(f), gate = result.openingStateGate, unresolved = assertUnresolvedOpening(result, f);
  assert.deepEqual(gate.sourceBinding, directorOpeningSourceBinding(f.project, f.project.plan.shots[0]));
  assert.ok(unresolved.attempts.every(attempt => attempt.output.actorStates[0].evidence === ''));
  assert.equal(unresolved.attempts[1].correction, unresolved.attempts[0].error.message);
  assert.equal(criterionChecks(f).length, 0); assert.equal(f.calls.length, 6); assert.deepEqual(f.project, before);
});

test('role ownership preserves genuine place/light/garment failures and unknown visible garment features', async () => {
  for (const defect of ['place', 'light', 'garment', 'garment-unresolved']) {
    const f = await fixture(), shot = cameraScopedPropOpening(f, 'In daylight, Max sits beside the garden gate wearing a red knitted cap.');
    const cap = { id: 'cap', exists: true, location: 'head', ownerId: 'max', visibility: 'visible' };
    shot.continuity.start.props[0] = cap;
    f.project.story.continuity.groups[0].props[0] = { id: cap.id, description: 'Red knitted cap', initialState: structuredClone(cap) };
    compileSourceFixturePicture(f, shot);
    const inventory = mockOpeningInventory();
    if (defect === 'place') inventory.items[0].facts = 'The observed setting is an enclosed room with bare walls and no garden gate.';
    if (defect === 'light') inventory.items[1].facts = 'The observed setting is dark and lit by a narrow artificial light.';
    if (defect === 'garment') inventory.items[3] = { category: 'head-or-body-clothing', kind: 'cap', region: 'head', visibility: 'visible', facts: 'The figure wears a smooth blue plastic cap.' };
    if (defect === 'garment-unresolved') inventory.items[3] = { category: 'head-or-body-clothing', kind: 'cap', region: 'head', visibility: 'occluded', facts: 'The cap shape is partly hidden and its required colour and knit texture cannot be established.' };
    f.inventoryProvider(() => inventory);
    f.stateProvider(args => ({ ...matchingOpeningState(args), propStates: [{ id: 'cap', verdict: defect === 'garment' ? 'contradicts' : defect === 'garment-unresolved' ? 'unverifiable' : 'matches',
      evidence: defect === 'garment' ? 'The required red knit is visibly replaced by smooth blue plastic.' : defect === 'garment-unresolved' ? 'The required red colour and knitted texture are not established in the visible region.' : 'The required cap remains visibly on the head.',
      inventoryItemIndices: defect.startsWith('garment') ? [3] : [0, 3] }],
      sceneStates: [
        { aspect: 'setting', verdict: defect === 'place' ? 'contradicts' : 'matches', reason: defect === 'place' ? 'The source requires the garden gate; the observed enclosed room does not depict it.' : 'The visible physical setting agrees with the current source place.', inventoryItemIndices: [0] },
        { aspect: 'appearance', verdict: defect === 'light' ? 'contradicts' : 'matches', reason: defect === 'light' ? 'The source requires daylight; the observed darkness and artificial light contradict it.' : 'The readable natural lighting agrees with the current source appearance.', inventoryItemIndices: [1] },
      ] }));
    const code = defect === 'place' ? 'location' : defect === 'light' ? 'identity' : 'props';
    f.provider(() => ({ passed: false, description: 'The mocked candidate has a concrete required-aspect defect.', issues: [{ code, message: 'The required physical depiction is not established.' }], repairPrompt: 'Restore the unchanged required physical depiction.' }));
    const before = structuredClone(f.project), result = await f.inspector.inspect(f);
    assert.equal(result.passed, false); assert.equal(result.openingStateGate.acceptedOpeningEvidence, undefined);
    assert.equal(result.issues.some(row => row.code === code), true);
    if (defect.startsWith('garment')) assert.equal(result.openingStateGate.propStates[0].verdict, 'observed');
    assert.equal(stateChecks(f).length, 1); assert.deepEqual(f.project, before);
  }
});

test('source-grounded dog opening records a compatible actual facing without making invented orientation or ownership immutable', async () => {
  const f = await fixture(), shot = sourceStagedDogOpening(f), before = structuredClone(f.project);
  const result = await f.inspector.inspect(f), gate = result.openingStateGate;
  assert.equal(result.passed, true); assert.equal(gate.expectedMatch, true);
  assert.equal(gate.authority.start.actors[0].facing, 'towards the slope'); assert.match(gate.actorStates[0].evidence, /Facing the viewer/);
  assert.equal(gate.authority.start.props[0].ownerId, 'max'); assert.match(gate.propStates[0].evidence, /not carried or worn/);
  assert.deepEqual(gate.acceptedOpeningEvidence.observation, gate.observation.frames[0]);
  assert.deepEqual(gate.acceptedOpeningEvidence.actorStates, gate.actorStates); assert.deepEqual(gate.acceptedOpeningEvidence.propStates, gate.propStates);
  assert.equal(stateChecks(f).length, 1); assert.equal(stateChecks(f)[0].maxTokens, 1600);
  const compared = unpackInspection(JSON.parse(comparisons(f)[0].messages[1].content[0].text));
  assert.equal(compared.desiredMaterial.shotOpening.requirementPolicy.mode, 'source-grounded-new-set');
  assert.match(comparisons(f)[0].messages[0].content, /required exact source\/human conditions|literal source\/human opening/);
  assert.deepEqual(f.project, before, 'neither the original source nor its proposed plan is rewritten to approve pixels');
  const artifact = { kind: 'opening', shotId: shot.id, sourceId: result.sourceId, fingerprint: 'current-task', inspection: { ...result, taskFingerprint: 'current-task' } };
  assert.deepEqual(directorApprovedOpeningEvidence(f.project, shot, artifact), gate.acceptedOpeningEvidence);
  for (const mutate of [a => a.inspection.passed = false, a => a.inspection.openingStateGate.expectedMatch = false,
    a => a.inspection.taskFingerprint = 'old-task', a => a.inspection.openingStateGate.acceptedOpeningEvidence.sourceHash = '0'.repeat(64),
    a => a.inspection.openingStateGate.acceptedOpeningEvidence.actorStates[0].verdict = 'contradicts']) {
    const stale = structuredClone(artifact); mutate(stale); assert.equal(directorApprovedOpeningEvidence(f.project, shot, stale), null);
  }
  f.project.idea = 'The dog must face left.'; assert.equal(directorApprovedOpeningEvidence(f.project, shot, artifact), null, 'new human physical requirements invalidate prior approval');
});

test('source-grounded writer sees literal source/human and observed facts while complete automatic state stays archived', async () => {
  const f = await fixture(), shot = sourceStagedDogOpening(f);
  f.project.idea = 'Keep the sweater green. 사용자 원문  그대로.';
  compileSourceFixturePicture(f, shot);
  f.task.prompt = 'Generated opening proposal: face the slope, sled physically held/carried/worn by Max. Preserve this entire original proposal.';
  const before = structuredClone(f.project), response = {
    actorStates: [{ id: 'max', verdict: 'matches', position: 'Seated on the wooden sled.', facing: 'Faces the viewer.', pose: 'Sitting upright.', hands: 'Forepaws visible on the sled.' }],
    propStates: [{ id: 'sled', verdict: 'matches', evidence: 'A dark wooden sled rests beneath the seated dog on the snow.' }],
  };
  f.stateProvider(args => {
    const data = requestData(args);
    assert.equal(data.currentOpening.currentAction, shot.action);
    assert.deepEqual(data.currentOpening.sourcePassage, before.story.storyboard.sourceRanges[0]);
    assert.equal(data.currentOpening.humanDirections.idea, before.idea);
    for (const key of ['start', 'startState', 'camera', 'geometry', 'prompt']) assert.equal(Object.hasOwn(data.currentOpening, key), false, `${key} must not be a primary physical requirement`);
    assert.equal(data.stagingProposal, undefined);
    assert.deepEqual(data.currentOpening.actorLabels, [{ id: 'max', name: 'Max' }]);
    assert.deepEqual(data.currentOpening.propDefinitions, [{ id: 'sled', description: 'Wooden sled' }]);
    assert.doesNotMatch(args.messages[0].content, /full START|expected ledger and source are requirements|restores the unchanged current opening target/);
    assert.match(args.messages[0].content, /Source, references, labels and staging supply context for mapping/);
    return structuredClone(response);
  });
  f.provider(args => {
    const data = unpackInspection(requestData(args)), desired = data.desiredMaterial, primary = desired.shotOpening;
    assert.equal(primary.currentAction, shot.action); assert.equal(primary.humanDirections.idea, before.idea);
    assert.deepEqual(primary.sourcePassage, before.story.storyboard.sourceRanges[0]);
    assert.equal(Object.hasOwn(desired, 'prompt'), false);
    for (const key of ['state', 'start', 'startState', 'camera', 'geometry']) assert.equal(Object.hasOwn(primary, key), false);
    assert.deepEqual(primary.stagingProposal.start, before.plan.shots[0].continuity.start);
    assert.equal(primary.stagingProposal.startState, before.plan.shots[0].startState);
    assert.equal(primary.stagingProposal.prompt, f.task.prompt);
    assert.deepEqual(primary.stagingProposal.geometry.props, before.story.continuity.groups[0].props);
    assert.doesNotMatch(JSON.stringify(data.inspectionQuestions), /full START/);
    assert.doesNotMatch(args.messages[0].content, /every complete desiredMaterial fact|APPEND to the complete original image prompt|full START ledger/);
    return passed();
  });
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, true); assert.equal(result.openingStateGate.expectedMatch, true);
  assert.deepEqual(result.openingStateGate.actorStates, observedActors(response.actorStates)); assert.deepEqual(result.openingStateGate.propStates, observedProps(response.propStates));
  assert.deepEqual(result.openingStateGate.authority.start, before.plan.shots[0].continuity.start);
  assert.deepEqual(f.project, before); assert.equal(stateChecks(f).length, 1); assert.equal(comparisons(f).length, 1);
});

test('source-grounded representation never turns a raw contradictory AI verdict into approval even when its written evidence seems compatible', async () => {
  const f = await fixture(); sourceStagedDogOpening(f);
  const raw = { actorStates: [{ id: 'max', verdict: 'matches', position: 'Seated on the wooden sled.', facing: 'Facing the viewer.', pose: 'Sitting upright.', hands: 'Forepaws visibly rest on the sled.' }],
    propStates: [{ id: 'sled', verdict: 'contradicts', evidence: 'A dark wooden sled is visible beneath the dog, contrary to the required wooden sled.' }] };
  f.stateProvider(() => structuredClone(raw));
  rejectIntent(f);
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, false); assert.equal(result.openingStateGate.expectedMatch, false);
  assert.deepEqual(result.openingStateGate.propStates, observedProps(raw.propStates)); assert.equal(result.openingStateGate.acceptedOpeningEvidence, undefined);
  assert.ok(result.issues.some(issue => issue.code === 'state'));
  assert.equal(stateChecks(f).length, 1); assert.equal(result.openingStateGate.clarification, undefined); assert.equal(result.openingStateGate.intentReview.passed, false);
});

test('explicit source facing and contact remain hard even when automatic staging differs and the generic comparator passes', async () => {
  const source = 'Max the golden dog sits on a wooden sled facing downhill, with both forepaws touching its front rail.';
  const f = await fixture(), shot = sourceStagedDogOpening(f, source);
  f.stateProvider(args => {
    const input = requestData(args); assert.equal(input.currentOpening.sourcePassage.sourceText, source + '\n');
    assert.match(args.messages[0].content, /Describe actual spatial relationships/);
    return { actorStates: [{ id: 'max', verdict: 'contradicts', position: 'Seated on the wooden sled.', facing: 'Facing uphill rather than the required downhill.', pose: 'Sitting upright.', hands: 'Forepaws rest on the seat rather than touching the required front rail.' }],
      propStates: [{ id: 'sled', verdict: 'matches', evidence: 'The wooden sled rests on snow beneath the dog.' }] };
  });
  rejectIntent(f);
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, false); assert.equal(result.openingStateGate.expectedMatch, false);
  assert.equal(result.openingStateGate.acceptedOpeningEvidence, undefined); assert.equal(result.issues.some(issue => issue.code === 'state'), true);
  assert.match(result.openingStateGate.actorStates[0].evidence, /rather than touching/); assert.equal(shot.action, source);
});

test('human direction is preserved exactly and unrelated reference poses cannot replace source-owned opening obligations', async () => {
  const f = await fixture(), shot = sourceStagedDogOpening(f);
  f.project.idea = 'The dog must face downhill and touch the front rail with both forepaws.';
  f.project.comments = [{ id: 'current', shotId: shot.id, text: 'Keep its muzzle pointed downhill.' }, { id: 'future', shotId: 'future-shot', text: 'Later face the lake.' }];
  f.project.references[1].notes = 'The unrelated person in this photo faces the doorway.';
  compileSourceFixturePicture(f, shot);
  f.stateProvider(args => {
    const input = requestData(args), human = input.currentOpening.humanDirections;
    assert.equal(human.idea, f.project.idea); assert.deepEqual(human.comments, [f.project.comments[0]]);
    const other = human.references.find(reference => reference.id === 'other'); assert.equal(other.currentEntityReference, false); assert.equal(other.notes, f.project.references[1].notes);
    return { actorStates: [{ id: 'max', verdict: 'contradicts', position: 'Seated on the wooden sled.', facing: 'Facing the viewer rather than the human-required downhill.', pose: 'Sitting upright.', hands: 'Both forepaws lie on the seat rather than the required rail.' }],
      propStates: [{ id: 'sled', verdict: 'matches', evidence: 'The wooden sled rests on snow beneath the dog.' }] };
  });
  rejectIntent(f);
  const result = await f.inspector.inspect(f); assert.equal(result.passed, false); assert.equal(result.openingStateGate.acceptedOpeningEvidence, undefined);
  assert.equal(f.reads.some(read => read.sourceId === 'unrelated'), false, 'unrelated identity pixels are not smuggled into the current opening comparison');
});

test('unknown/manual source and incoming same-set or actual endpoint retain strict complete START authority', async () => {
  const f = await fixture(), shot = sourceStagedDogOpening(f);
  assert.equal(directorOpeningRequirementPolicy(f.project, shot).mode, 'source-grounded-new-set');
  f.project.story.manualStoryEdit = true; assert.equal(directorOpeningRequirementPolicy(f.project, shot).mode, 'planned-contract-required'); delete f.project.story.manualStoryEdit;
  const previous = { id: 'previous', continuity: { groupId: shot.continuity.groupId } }; f.project.plan.shots.unshift(previous);
  assert.equal(directorOpeningRequirementPolicy(f.project, shot).mode, 'continuity-locked');
  f.project.plan.shots.shift();
  const endpoint = { version: 1, ownerId: 'film', shotId: shot.id, previousShotId: 'previous', sourceHash: 'a'.repeat(64), sourceRevision: 'b'.repeat(64), time: 9.9 };
  f.project.materials.openingCanvases = { [shot.id]: endpoint };
  assert.equal(directorOpeningRequirementPolicy(f.project, shot).mode, 'continuity-locked');
  assert.deepEqual(directorOpeningRequirementContext(f.project, shot).incomingEndpoint, endpoint);
  f.stateProvider(args => {
    const input = requestData(args); assert.equal(input.currentOpening.requirementPolicy.mode, 'continuity-locked');
    return { actorStates: [{ id: 'max', verdict: 'contradicts', position: 'Seated on the sled.', facing: 'Faces the viewer instead of the inherited slope direction.', pose: 'Sitting upright.', hands: 'Forepaws rest on the sled.' }],
      propStates: [{ id: 'sled', verdict: 'matches', evidence: 'The sled rests on snow beneath the dog.' }] };
  });
  const result = await f.inspector.inspect(f); assert.equal(result.passed, false); assert.equal(result.openingStateGate.acceptedOpeningEvidence, undefined);
  delete f.project.materials.openingCanvases; delete f.project.story.storyboard.sourceRanges;
  assert.equal(directorOpeningRequirementPolicy(f.project, shot).mode, 'planned-contract-required');
});

test('exact source hands-at-sides beginning is inspected even when typed pose is neutral and an optimistic comparator passes', async () => {
  const f = await fixture(), action = 'The man stands facing the doorway with his hands at his sides. A sign reads "Welcome home".';
  const shot = sourceInitialPoseOpening(f, action), before = structuredClone(f.project);
  f.blindProvider(() => blindFrame({ hands: 'occluded', facts: 'The man faces the doorway. His upper arms angle backward and both hands are concealed behind his torso.' }));
  f.castProvider(() => ({ ...candidateCast(1, 0), framing: 'waist-up', description: 'One man faces the doorway with his arms angled behind his torso; his hands are not at his sides.' }));
  f.stateProvider(args => ({ ...matchingOpeningState(args), actorStates: [{ id: 'max', verdict: 'contradicts',
    position: 'The man stands left of the doorway.', facing: 'His torso faces the doorway.', pose: 'Both arms bend behind his torso.',
    hands: 'Both hands are hidden behind his back rather than resting at his sides.' }] }));
  rejectIntent(f);
  const result = await f.inspector.inspect(f), request = stateChecks(f)[0], input = requestData(request);
  assert.equal(input.currentOpening.currentAction, action); assert.deepEqual(input.currentOpening.sourcePassage, f.project.story.storyboard.sourceRanges[0]);
  assert.equal(input.currentOpening.sourcePassage.sourceText, action + '\n'); assert.equal(input.stagingProposal, undefined);
  assert.equal(result.openingStateGate.authority.start.actors[0].pose, 'neutral');
  assert.equal(JSON.stringify(input).includes('different completed posture'), false, 'unrelated later screenplay is not opening pose authority');
  assert.match(request.messages[0].content, /Describe actual spatial relationships/);
  assert.match(request.messages[0].content, /SINGLE CANDIDATE pixels directly/);
  assert.equal(request.messages[1].content.filter(part => part.type === 'image_url').length, 1, 'Source-grounded comparison sees the same candidate, without canonical pixels.');
  const compared = unpackInspection(JSON.parse(comparisons(f)[0].messages[1].content[0].text));
  assert.equal(compared.desiredMaterial.shotOpening.currentAction, action); assert.deepEqual(compared.desiredMaterial.shotOpening.sourcePassage, input.currentOpening.sourcePassage);
  assert.equal(result.passed, false); assert.equal(result.inspectionVersion, DIRECTOR_OPENING_INSPECTION_VERSION); assert.equal(result.openingStateGate.expectedMatch, false);
  assert.equal(result.issues.some(issue => issue.code === 'state'), true); assert.match(result.openingStateGate.actorStates[0].evidence, /behind his back/);
  assert.deepEqual(result.openingStateGate.authority.start, shot.continuity.start); assert.deepEqual(f.project, before);
});

test('frozen image-only hidden-hand evidence remains unverifiable against source-at-sides authority even when material comparison approves', async () => {
  const f = await fixture(), action = 'James stands by the doorway with both hands at his sides before greeting the visitor.';
  sourceInitialPoseOpening(f, action);
  const actual = blindFrame({ hands: 'occluded', facts: 'The man stands beside the doorway with elbows angled backward. Both hands are concealed behind his torso.' });
  f.blindProvider(args => {
    const data = requestData(args);
    assert.deepEqual(data, { scope: 'blind-direct-images', frames: [{ label: 'CANDIDATE', time: 0 }] });
    assert.equal(JSON.stringify(args.messages).includes(action), false);
    assert.equal(JSON.stringify(args.messages).includes('hands at his sides'), false);
    assert.equal(JSON.stringify(args.messages).includes('currentOpening'), false);
    assert.equal(JSON.stringify(args.messages).includes('Garden gate left'), false);
    assert.equal(args.messages[1].content.filter(part => part.type === 'image_url').length, 1);
    return structuredClone(actual);
  });
  f.stateProvider(args => {
    const { observation, currentOpening, stagingProposal } = requestData(args);
    const { independentVisibleInventory, ...initialFacts } = observation;
    assert.deepEqual(initialFacts, { label: 'CANDIDATE', time: 0, ...actual });
    if (independentVisibleInventory) assert.deepEqual(independentVisibleInventory.items, []);
    assert.equal(args.messages[1].content.filter(part => part.type === 'image_url').length, 1);
    assert.equal(currentOpening.currentAction, action); assert.equal(stagingProposal, undefined);
    return { ...matchingOpeningState(args),
      actorStates: [{ id: 'max', verdict: 'unverifiable', position: 'The man stands beside the visible doorway.', facing: 'His torso faces toward the doorway.',
        pose: 'The elbows are angled backward.', hands: 'Both hands are concealed behind the torso; their required side positions cannot be seen.' }],
      };
  });
  f.provider(passed);
  rejectIntent(f);
  const before = structuredClone(f.project), result = await f.inspector.inspect(f);
  assert.equal(result.passed, false); assert.equal(result.openingStateGate.expectedMatch, false);
  assert.deepEqual(result.issues.map(issue => issue.code), ['state']);
  assert.equal(result.openingStateGate.actorStates[0].verdict, 'observed');
  assert.deepEqual(result.openingStateGate.observation.frames, [{ label: 'CANDIDATE', time: 0, ...actual }]);
  assert.equal(result.openingStateGate.comparisonDescription, passed().description);
  assert.equal(blindChecks(f).length, 1); assert.equal(stateChecks(f).length, 1); assert.equal(comparisons(f).length, 1);
  assert.equal(result.openingStateGate.clarification, undefined);
  assert.deepEqual(f.project, before);
});

test('hand transition action remains complete context without requiring its middle or final gesture in the opening', async () => {
  const f = await fixture(), action = 'The man begins with both hands resting at his sides, raises his right hand to wave, then places that hand on the table.';
  const shot = sourceInitialPoseOpening(f, action);
  shot.continuity.end = structuredClone(shot.continuity.start); shot.continuity.end.actors[0].pose = 'Right hand resting on the table';
  shot.endState = 'The right hand has reached the table.'; shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  compileSourceFixturePicture(f, shot);
  f.stateProvider(args => ({ ...matchingOpeningState(args), actorStates: [{ id: 'max', verdict: 'matches', position: 'The man stands beside the doorway.',
    facing: 'His face and torso face the doorway.', pose: 'Both arms hang relaxed along his torso.', hands: 'Both hands are visible at his sides, ready for the later wave.' }] }));
  const before = structuredClone(f.project), result = await f.inspector.inspect(f), request = stateChecks(f)[0], input = requestData(request);
  assert.equal(input.currentOpening.currentAction, action); assert.equal(input.stagingProposal, undefined);
  assert.deepEqual(result.openingStateGate.authority.start, shot.continuity.start);
  assert.equal(Object.hasOwn(input.currentOpening, 'end'), false); assert.equal(JSON.stringify(input).includes(shot.endState), false);
  assert.match(request.messages[0].content, /literal currentOpening source/);
  assert.match(request.messages[0].content, /Independent intent and material comparisons make decisions separately/);
  assert.equal(result.passed, true); assert.equal(result.openingStateGate.expectedMatch, true); assert.deepEqual(f.project, before);
  const manual = await fixture(), manualShot = sourceInitialPoseOpening(manual, action);
  manualShot.prompt = 'Human whole-prompt opening override: both hands behind his back. 원문 그대로.';
  const manualResult = await manual.inspector.inspect(manual), desired = unpackInspection(JSON.parse(comparisons(manual)[0].messages[1].content[0].text)).desiredMaterial;
  assert.equal(manualResult.passed, true); assert.equal(stateChecks(manual).length, 0);
  assert.equal(desired.shotOpening.authoredPrompt, manualShot.prompt); assert.equal(desired.shotOpening.currentAction, undefined); assert.equal(desired.shotOpening.sourcePassage, undefined);
});

test('planned close-up carries exact camera and complete START while visibly documenting unchanged offscreen body details', async () => {
  const f = await fixture(), shot = automaticStateOpening(f);
  shot.camera.shotSize = 'close-up';
  const actual = { ...candidateCast(1, 0), framing: 'head-and-shoulders', description: 'One man faces the viewer beside the doorway, shown from his head to shoulders; both hands are below the image.' };
  f.castProvider(() => actual);
  f.stateProvider(args => ({ ...matchingOpeningState(args), actorStates: [{ id: 'max', verdict: 'matches', position: 'His head and shoulders appear left of the visible doorway.',
    facing: 'His face points toward the viewer.', pose: 'The visible shoulders are upright; the lower torso and unchanged lower pose are outside the planned close-up.',
    hands: 'Neither hand is visible below this head-and-shoulders crop; their positions are not claimed as observed.' }] }));
  const result = await f.inspector.inspect(f), request = stateChecks(f)[0], input = requestData(request);
  assert.equal(result.passed, true); assert.equal(result.openingStateGate.expectedMatch, true);
  assert.deepEqual(input.currentOpening.camera, { shotSize: 'close-up', angle: 'eye-level', focusEntityId: 'max' });
  assert.deepEqual(input.currentOpening.start, shot.continuity.start); assert.equal(input.currentOpening.startState, shot.startState);
  assert.equal(result.openingFramingObservation.description, actual.description);
  assert.match(request.messages[0].content, /Unchanged facts outside the planned crop need not be re-established/);
  assert.match(request.messages[0].content, /changed contact\/custody still needs visible evidence/);
  assert.match(result.openingStateGate.actorStates[0].hands, /not claimed as observed/);
  assert.deepEqual(result.openingStateGate.authority.camera, input.currentOpening.camera);
});

test('a camera-visible close-up inspects James while preserving Erik in the complete physical scene authority', async () => {
  const f = await fixture(), shot = automaticStateOpening(f);
  f.project.story.characters.push({ id: 'erik', name: 'Erik', appearance: 'An older man in a black coat.', referenceIds: [] }); shot.characterIds.push('erik');
  shot.continuity.start.actors.push({ id: 'erik', position: 'opposite James', facing: 'toward James', travel: 'static', pose: 'standing still' });
  shot.startState += '\nErik remains opposite James, outside the close-up.';
  shot.camera.shotSize = 'close-up'; shot.camera.frameCast = { startIds: ['max'], endIds: ['max'] }; shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  const before = structuredClone(f.project), result = await f.inspector.inspect(f), request = stateChecks(f)[0];
  const authority = requestData(request).currentOpening, desired = unpackInspection(JSON.parse(comparisons(f)[0].messages[1].content[0].text)).desiredMaterial;
  assert.equal(result.passed, true, 'the mock isolates visible-cast scope, not visual quality');
  assert.deepEqual(authority.visibleActorIds, ['max']); assert.deepEqual(authority.start, shot.continuity.start); assert.equal(authority.startState, shot.startState);
  assert.deepEqual(authority.actorLabels, [{ id: 'max', name: 'Young Man' }, { id: 'erik', name: 'Erik' }]);
  assert.deepEqual(request.schema.properties.actorStates.items.properties.id.enum, ['max']); assert.equal(request.schema.properties.actorStates.maxItems, 1);
  assert.deepEqual(desired.characters.map(actor => actor.id), ['max']); assert.equal(desired.requiredCastCount, 1); assert.deepEqual(desired.shotOpening.state, shot.continuity.start);
  assert.deepEqual(authority.camera.frameCast, { startIds: ['max'] }); assert.match(request.messages[0].content, /visibleActorIds is the camera-visible subset, not complete physical cast/); assert.deepEqual(f.project, before);
});

test('excluding an actor from camera-visible cast never excuses a required visible prop custody contradiction', async () => {
  const f = await fixture(), shot = automaticStateOpening(f);
  f.project.story.characters.push({ id: 'erik', name: 'Erik', appearance: 'An older man in a black coat.', referenceIds: [] }); shot.characterIds.push('erik');
  shot.continuity.start.actors.push({ id: 'erik', position: 'opposite James', facing: 'toward James', travel: 'static', pose: 'holding the note' });
  Object.assign(shot.continuity.start.props[0], { ownerId: 'erik', visibility: 'visible', location: 'Erik right hand' });
  shot.camera.frameCast = { startIds: ['max'], endIds: ['max'] }; shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  f.stateProvider(args => ({ ...matchingOpeningState(args), actorStates: matchingOpeningState(args).actorStates.filter(actor => actor.id === 'max'),
    propStates: [{ id: 'note', verdict: 'unverifiable', evidence: 'Neither Erik hand nor the required visible note can be established from these pixels.' }] }));
  const result = await f.inspector.inspect(f); assert.equal(result.passed, false); assert.ok(result.issues.some(issue => issue.code === 'props'));
  assert.equal(result.openingStateGate.authority.start.props[0].ownerId, 'erik'); assert.match(stateChecks(f)[0].messages[0].content, /changed contact\/custody still needs visible evidence/);
});

test('a planned close-up never auto-approves an unseen required current gesture or visible held prop', async () => {
  for (const kind of ['gesture', 'custody']) {
    const f = await fixture(), shot = automaticStateOpening(f);
    shot.camera.shotSize = 'close-up';
    shot.startState = kind === 'gesture' ? 'The man raises his right hand in visible contact with his cheek.' : 'The man visibly holds the cream note beside his cheek in his right hand.';
    shot.continuity.start.actors[0].pose = kind === 'gesture' ? 'Right hand touches his cheek' : 'Right hand holds the visible cream note beside his cheek';
    if (kind === 'custody') Object.assign(shot.continuity.start.props[0], { visibility: 'visible', location: 'Right hand beside cheek', ownerId: 'max' });
    shot.continuity.stateDigest = directorContinuityStateDigest(shot);
    f.castProvider(() => ({ ...candidateCast(1, 0), framing: 'head-and-shoulders', description: 'One man faces the viewer; no hand or note is visible beside his cheek.' }));
    f.stateProvider(args => {
      const value = unknownOpeningHands(args);
      if (kind === 'custody') value.propStates[0] = { id: 'note', verdict: 'unverifiable', evidence: 'No note or hand appears beside the cheek, so the required visible hand-held note cannot be established.' };
      return value;
    });
    const result = await f.inspector.inspect(f), request = stateChecks(f)[0];
    assert.equal(result.passed, false, kind); assert.equal(result.openingStateGate.expectedMatch, false);
    assert.ok(result.issues.some(issue => issue.code === 'state')); assert.ok(result.issues.some(issue => issue.code === 'uncertain'));
    if (kind === 'custody') assert.ok(result.issues.some(issue => issue.code === 'props'));
    assert.match(request.messages[0].content, /contradiction cites a concrete incompatible observed fact/);
    assert.match(request.messages[0].content, /Unmentioned or uncertain required facts are unverifiable/);
    assert.deepEqual(result.openingStateGate.authority.start, shot.continuity.start);
    const data = unpackInspection(JSON.parse(comparisons(f)[0].messages[1].content[0].text));
    assert.match(data.inspectionQuestions.find(item => item.code === 'state').question, /required current contact\/custody needs evidence/);
    assert.match(data.inspectionQuestions.find(item => item.code === 'props').question, /a visibly contradictory owner or location is a defect/);
  }
});

test('blind opening cast instructions distinguish a clear same-figure reflection while still rejecting extra bodies and unresolved appearances', async () => {
  const reflected = await fixture(), shot = automaticStateOpening(reflected);
  shot.startState += ' His same-identity reflection is visible in the mirror.'; shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  reflected.task.prompt += ' Show the authored same-identity mirror reflection.';
  reflected.castProvider(() => ({ ...candidateCast(1, 0), framing: 'waist-up', description: 'One man stands beside the doorway; the same man appears reflected within a visible mirror.' }));
  assert.equal((await reflected.inspector.inspect(reflected)).passed, true);
  assert.match(reflected.calls[0].messages[0].content, /clearly identifiable mirror reflection of the same figure is another appearance, not another physical living figure/);
  assert.match(reflected.calls[0].messages[0].content, /Separate cloned bodies still count/);
  const duplicate = await fixture(); automaticStateOpening(duplicate);
  duplicate.castProvider(() => ({ ...candidateCast(2, 0), framing: 'waist-up', description: 'Two separate human bodies stand beside the doorway; neither is depicted within a mirror.' }));
  duplicate.provider(() => ({ passed: false, description: 'Two physical people appear where only one START identity is planned.', issues: [{ code: 'cast-count', message: 'An unintended second body appears outside a mirror.' }], repairPrompt: 'Keep only the one planned physical actor beside the doorway.' }));
  const result = await duplicate.inspector.inspect(duplicate); assert.equal(result.passed, false); assert.ok(result.issues.some(issue => issue.code === 'cast-count'));
  const unclear = await fixture(); automaticStateOpening(unclear);
  unclear.castProvider(() => ({ ...candidateCast(1, 0), framing: 'waist-up', description: 'One person is visible, with a second partial human-like shape by the wall.', uncertainties: ['The second partial shape might be another person or a reflection.'] }));
  unclear.provider(() => ({ passed: false, description: 'The partial second shape is not established as a mirror reflection.', issues: [{ code: 'uncertain', message: 'Its reflection versus additional body status remains unresolved.' }], repairPrompt: 'Make any intended reflection clearly identifiable in the mirror.' }));
  const unresolved = await unclear.inspector.inspect(unclear); assert.equal(unresolved.passed, false); assert.ok(unresolved.issues.some(issue => issue.code === 'uncertain'));
  assert.deepEqual(unresolved.candidateCastObservation.uncertainties, ['The second partial shape might be another person or a reflection.']);
});

test('automatic opening inspection requires only START cast rather than an actor first revealed at END', async () => {
  const f = await fixture(), shot = automaticStateOpening(f);
  f.project.story.characters.push({ id: 'clara', name: 'Clara', appearance: 'One woman in a blue coat.', referenceIds: [] });
  shot.characterIds.push('clara'); shot.camera.focusEntityId = 'clara';
  shot.continuity.end = structuredClone(shot.continuity.start);
  shot.continuity.end.actors.push({ id: 'clara', position: 'Inside the doorway', facing: 'Toward the man', travel: 'Into the room', pose: 'Standing with empty hands' });
  shot.continuity.transitionReason = 'Clara enters through the doorway later in the shot.';
  shot.action = 'Clara enters through the doorway later in the shot.';
  const extra = { id: 'film_clara', kind: 'character', entityId: 'clara', sourceId: 'unrelated', environmentId: 'authoring',
    inspection: { passed: true, sourceHash: hash(f.buffers.unrelated), description: 'A verified canonical woman in a blue coat.' } };
  f.project.materials.artifacts.push(extra); f.references.push(extra);
  const before = structuredClone(f.project), result = await f.inspector.inspect(f), data = unpackInspection(JSON.parse(comparisons(f)[0].messages[1].content[0].text));
  assert.equal(result.passed, true); assert.equal(data.desiredMaterial.requiredCastCount, 1);
  assert.deepEqual(data.desiredMaterial.characters.map(actor => actor.id), ['max']);
  assert.equal(data.desiredMaterial.shotOpening.camera.focusEntityId, '');
  assert.deepEqual(data.desiredMaterial.shotOpening.state, shot.continuity.start);
  assert.deepEqual(result.openingStateGate.actorStates.map(actor => actor.id), ['max']);
  assert.equal(data.desiredMaterial.shotOpening.currentAction, shot.action, 'later entrance remains temporal context without becoming required opening cast');
  assert.equal(result.referenceHashes.some(reference => reference.sourceId === 'unrelated'), false);
  assert.deepEqual(f.project, before); assert.deepEqual(shot.characterIds, ['max', 'clara']);
});

test('unverifiable current hands prevent approval even when the original material comparator approves every question', async () => {
  const f = await fixture(); automaticStateOpening(f); f.stateProvider(unknownOpeningHands); f.provider(passed);
  const result = await f.inspector.inspect(f), value = unknownOpeningHands(stateChecks(f)[0]);
  assert.equal(result.passed, false); assert.equal(result.openingStateGate.expectedMatch, false); assert.deepEqual(result.issues.map(issue => issue.code), ['state', 'uncertain']);
  assert.match(result.description, /grounded opening inspection found a contradiction or could not establish/);
  assert.equal(result.openingStateGate.comparisonDescription, passed().description, 'the complete original comparator description remains inspectable instead of being discarded');
  assert.deepEqual(result.openingStateGate.actorStates, value.actorStates); assert.equal(result.repairPrompt, result.openingStateGate.repairPrompt); assert.match(result.repairPrompt, /unchanged openingStateGate\.authority/);
  assert.equal(comparisons(f)[0].schema.properties.repairPrompt.maxLength, 1600 - result.openingStateGate.repairPrompt.length - 1);
  assert.equal(comparisons(f).length, 1, 'a state mismatch does not ask the optimistic main comparator to reverse the focused evidence');
});

test('a correct focused state cannot approve a candidate with a remaining canonical identity defect', async () => {
  const f = await fixture(); automaticStateOpening(f);
  f.provider(() => ({ passed: false, description: 'The actor pose matches but the required navy suit is absent.', issues: [{ code: 'identity', message: 'The required navy suit is missing.' }], repairPrompt: 'Restore the complete required navy suit identity while keeping current hand position.' }));
  const result = await f.inspector.inspect(f); assert.equal(result.passed, false); assert.equal(result.openingStateGate.expectedMatch, true); assert.deepEqual(result.issues.map(issue => issue.code), ['identity']);
  assert.match(result.repairPrompt, /navy suit identity/); assert.equal(comparisons(f)[0].schema.properties.repairPrompt.maxLength, 1600);
});

test('focused native output contains only physical rows while the app derives aggregate and immutable-target correction', async () => {
  for (const verdict of ['matches', 'contradicts', 'unverifiable']) {
    const f = await sceneCoverageOpening(), before = structuredClone(f.project);
    f.blindProvider(() => blindFrame({ framing: 'full-body', facts: completeSceneFacts }));
    let raw;
    f.stateProvider(args => {
      assert.deepEqual(Object.keys(args.schema.properties), args.schema.properties.sceneStates ? ['actorStates', 'propStates', 'sceneStates'] : ['actorStates', 'propStates']);
      assert.deepEqual(args.schema.required, args.schema.properties.sceneStates ? ['actorStates', 'propStates', 'sceneStates'] : ['actorStates', 'propStates']);
      assert.equal(args.schema.additionalProperties, false);
      assert.match(args.messages[0].content, /Return (?:only )?actorStates/);
      assert.match(args.messages[0].content, /Identity, wardrobe, style and framing have separate checks/);
      raw = matchingSceneState();
      if (verdict !== 'matches') raw.actorStates[0] = { id: 'max', verdict,
        position: 'The person stands beside the doorway instead of the room center.', facing: 'The person faces the viewer.',
        pose: 'The person has one foot forward and appears to be walking.', hands: 'Both hands are visible beside the body.' };
      return structuredClone(raw);
    });
    const result = await f.inspector.inspect(f), gate = result.openingStateGate;
    assert.equal(gate.expectedMatch, verdict === 'matches'); assert.equal(result.passed, verdict === 'matches');
    assert.deepEqual(gate.actorStates, raw.actorStates); assert.deepEqual(gate.propStates, raw.propStates);
    assert.deepEqual(gate.authority.start, before.plan.shots[0].continuity.start);
    assert.equal(gate.authority.currentAction, before.plan.shots[0].action);
    assert.deepEqual(gate.observation.frames[0].facts, completeSceneFacts);
    assert.equal(result.inspectionVersion, DIRECTOR_OPENING_INSPECTION_VERSION);
    assert.equal(stateChecks(f).length, verdict === 'matches' ? 1 : 2); assert.equal(comparisons(f).length, 1);
    if (verdict === 'matches') assert.equal(gate.repairPrompt, '');
    else {
      assert.ok(result.issues.some(issue => issue.code === 'state'));
      assert.equal(result.issues.some(issue => issue.code === 'uncertain'), verdict === 'unverifiable');
      assert.match(gate.repairPrompt, /original ready-to-act opening/);
      assert.match(gate.repairPrompt, /unchanged openingStateGate\.authority/);
      assert.doesNotMatch(gate.repairPrompt, /one foot forward|walking|Update actor|wardrobe/);
      assert.equal(result.repairPrompt, gate.repairPrompt);
    }
    assert.deepEqual(f.project, before);
  }
});

test('legacy all-match plus wardrobe rewrite output is rejected with its raw diagnosis intact, never reinterpreted as approval', async () => {
  const f = await sceneCoverageOpening(), before = structuredClone(f.project), legacy = { ...matchingSceneState(), expectedMatch: false,
    repairPrompt: "The observed subject wears a dark suit and a light-colored vest. Correction: Update actor max's wardrobe description to reflect the observed vest." };
  f.stateProvider(() => structuredClone(legacy));
  const result = await f.inspector.inspect(f), judgment = assertUnresolvedOpening(result, f), calls = judgment.attempts;
    assert.deepEqual(calls.map(call => ({ ...call.output, actorStates: call.output.actorStates.map(({ inventoryItemIndices, ...row }) => row),
      propStates: call.output.propStates.map(({ inventoryItemIndices, ...row }) => row), sceneStates: undefined })), [legacy, legacy].map(item => ({ ...item, sceneStates: undefined })));
    assert.match(calls[1].correction, /Return complete grounded actor, prop and scene states/);
  assert.doesNotMatch(result.repairPrompt, /Update actor max/);
  assert.deepEqual(f.project, before);
});

test('exhausted text-only judgment retains actual pixels and both invalid claims without inventing state or approval', async () => {
  for (const pixelPassed of [true, false]) {
    const f = await fixture(), source = 'The dog sits on a wooden sled and looks toward the garden gate.', shot = cameraScopedPropOpening(f, source);
    const inventory = mockOpeningInventory(); inventory.items[2].facts = 'The dog sits on the sled with its face looking toward the viewer.';
    f.inventoryProvider(() => inventory);
    f.stateProvider(args => ({ ...matchingOpeningState(args), actorStates: [{ id: 'max', verdict: 'matches',
      position: 'Seated on the sled.', facing: 'Looking toward the required garden gate.', pose: 'Sitting.', hands: 'Forepaws rest on the sled.', inventoryItemIndices: [99] }] }));
    const visual = pixelPassed ? passed() : { passed: false, description: 'The canonical sweater is visibly different.',
      issues: [{ code: 'identity', message: 'The required canonical green sweater is not established.' }], repairPrompt: 'Preserve the required canonical sweater.' };
    f.provider(() => structuredClone(visual));
    const before = structuredClone(f.project), result = await f.inspector.inspect(f), judgment = assertUnresolvedOpening(result, f), gate = result.openingStateGate;
    assert.deepEqual(gate.independentCandidateInventory, inventory);
    assert.match(gate.observation.frames[0].facts, /faces the viewer/);
    assert.equal(gate.authority.currentAction, source); assert.deepEqual(f.project, before);
    assert.ok(judgment.attempts.every(trace => trace.output.actorStates[0].evidence.includes('Looking toward the required garden gate.')
      && !Object.hasOwn(trace.output.actorStates[0], 'verdict') && trace.sourceHash === hash(f.buffers.candidate)));
    assert.deepEqual(judgment.informedComparison.rawOutput, visual);
    assert.equal(judgment.informedComparison.normalizedResult.passed, pixelPassed);
    if (!pixelPassed) assert.ok(result.issues.some(issue => issue.code === 'identity'), 'A separate real visual failure remains failed.');
    const artifact = { kind: 'opening', shotId: shot.id, sourceId: result.sourceId, fingerprint: 'task', inspection: { ...result, taskFingerprint: 'task' } };
    assert.equal(directorApprovedOpeningEvidence(f.project, shot, artifact), null);
    assert.match(result.repairPrompt, /unchanged/); assert.doesNotMatch(result.repairPrompt, /Looking toward the required garden gate/);
  }
});

test('unresolved-judgment recovery never absorbs runtime, canceled, changed-source or malformed observation failures', async () => {
  for (const scenario of ['runtime', 'canceled', 'changed-source', 'blind-observation']) {
    const f = await fixture(); cameraScopedPropOpening(f); const controller = new AbortController();
    f.stateProvider(args => {
      if (scenario === 'runtime') throw Object.assign(new Error('The engine rejected its output.'), { code: 'invalid-ai-output', retryableOutput: true });
      if (stateChecks(f).length === 2) {
        if (scenario === 'canceled') controller.abort();
        if (scenario === 'changed-source') f.buffers.candidate = f.buffers.unrelated;
      }
      return { ...matchingOpeningState(args), actorStates: [] };
    });
    if (scenario === 'blind-observation') f.blindProvider(() => blindFrame({ facts: '' }));
    await assert.rejects(f.inspector.inspect({ ...f, signal: controller.signal }), error => {
      if (scenario === 'runtime') assert.equal(error.code, 'invalid-ai-output');
      else if (scenario === 'canceled') assert.equal(error.name, 'AbortError');
      else if (scenario === 'changed-source') assert.equal(error.code, 'director_material_inspection_source_changed');
      else assert.equal(error.code, 'director_take_boundary_invalid');
      assert.equal(error.inspectionDiagnostics.openingStateGate, undefined);
      if (scenario === 'runtime') {
        const traces = error.inspectionDiagnostics.calls.filter(call => call.phase === 'opening-state');
        assert.equal(traces.length, 2); assert.ok(traces.every(trace => trace.errorStage === 'runtime'));
      }
      return true;
    });
    assert.equal(comparisons(f).length, 0);
    if (scenario === 'blind-observation') assert.equal(stateChecks(f).length, 0);
  }
});

test('one bounded focused format repair keeps complete source and rows while a separate wardrobe defect still prevents approval', async () => {
  const f = await sceneCoverageOpening(), before = structuredClone(f.project), current = matchingSceneState();
  const old = { ...structuredClone(current), expectedMatch: false, repairPrompt: 'Update the required dress shirt to the vest seen in the rejected candidate.' };
  f.stateProvider(args => {
    if (stateChecks(f).length === 1) return structuredClone(old);
    const first = JSON.parse(stateChecks(f)[0].messages[1].content[0].text), retry = requestData(args);
    const { correction, ...unchanged } = retry;
    assert.deepEqual(unchanged, first); assert.match(correction, /app derives the aggregate decision/);
    assert.deepEqual(args.schema, stateChecks(f)[0].schema); assert.equal(args.maxTokens, stateChecks(f)[0].maxTokens);
    return structuredClone(current);
  });
  f.provider(() => ({ passed: false, description: 'The physical posture matches, but the required dress shirt is absent in the canonical comparison.',
    issues: [{ code: 'identity', message: 'The candidate vest does not establish the required visible dress shirt.' }], repairPrompt: 'Restore the original required dress shirt while preserving the current physical START.' }));
  const result = await f.inspector.inspect(f);
  assert.equal(stateChecks(f).length, 2); assert.equal(comparisons(f).length, 1);
  assert.equal(result.openingStateGate.expectedMatch, true); assert.equal(result.openingStateGate.repairPrompt, '');
  assert.deepEqual(result.openingStateGate.actorStates, current.actorStates);
  assert.equal(result.passed, false); assert.deepEqual(result.issues.map(issue => issue.code), ['identity']);
  assert.match(result.repairPrompt, /original required dress shirt/); assert.doesNotMatch(result.repairPrompt, /Update the required/);
  assert.deepEqual(result.openingStateGate.authority.start, before.plan.shots[0].continuity.start); assert.deepEqual(f.project, before);
});

test('human prompt/state edits and non-opening materials never receive the automatic state gate', async () => {
  for (const edit of [shot => { shot.prompt += ' Human explicitly requests a new pose.'; }, shot => { shot.startState = 'Human explicitly requests sitting on a chair.'; }]) {
    const f = await fixture(), shot = automaticStateOpening(f); edit(shot);
    const result = await f.inspector.inspect(f); assert.equal(stateChecks(f).length, 0); assert.equal(inspectionCalls(f).length, 2); assert.equal(result.openingStateGate, undefined);
    const desired = unpackInspection(JSON.parse(comparisons(f)[0].messages[1].content[0].text)).desiredMaterial.shotOpening;
    assert.equal(desired.state, undefined); assert.equal(desired.geometry, undefined);
  }
  const f = await fixture(); assert.equal((await f.inspector.inspect(f)).openingStateGate, undefined); assert.equal(stateChecks(f).length, 0);
});

test('focused opening evidence needs every exact entity once and actual hands before app aggregation', async () => {
  const malformed = [value => { value.actorStates = []; }, value => { value.actorStates.push(structuredClone(value.actorStates[0])); }, value => { value.actorStates[0].id = 'wrong-actor'; },
    value => { delete value.actorStates[0].hands; }, value => { value.actorStates[0].hands = 'N/A'; }, value => { value.propStates[0].evidence = 'All checks match'; },
    value => { value.propStates[0].verdict = 'unsupported'; }, value => { value.propStates = []; }];
  for (const damage of malformed) {
    const f = await fixture(); automaticStateOpening(f); f.stateProvider(args => { const value = matchingOpeningState(args); damage(value); return value; });
    assertUnresolvedOpening(await f.inspector.inspect(f), f);
  }
});

test('app-derived state and main repairs share the existing model-prose limit without duplicating or truncating any correction', async () => {
  const f = await fixture(); automaticStateOpening(f); f.castProvider(() => ({ ...candidateCast(1, 0), description: 'The man is visible head-to-feet in the room.', framing: 'full-body' }));
  f.stateProvider(unknownOpeningHands);
  let comparisonRepair;
  f.provider(args => { comparisonRepair = 'Restore all complete canonical wardrobe details. '.padEnd(args.schema.properties.repairPrompt.maxLength, 'r');
    return { passed: false, description: 'The man has wrong wardrobe and hides both hands behind his torso.', issues: [{ code: 'identity', message: 'The wardrobe is incorrect.' }], repairPrompt: comparisonRepair }; });
  const result = await f.inspector.inspect(f), stateRepair = result.openingStateGate.repairPrompt;
  assert.ok(stateRepair.length > 0 && stateRepair.length <= 400); assert.match(stateRepair, /unchanged openingStateGate\.authority/);
  assert.equal(comparisonRepair.length, 1600 - stateRepair.length - 1); assert.equal(result.passed, false);
  assert.deepEqual(result.issues.map(issue => issue.code), ['identity', 'state', 'uncertain']);
  assert.equal(result.repairPrompt, comparisonRepair + '\n' + stateRepair);
  assert.ok(result.repairPrompt.length <= 2000); assert.equal(result.repairPrompt.split(stateRepair).length - 1, 1);
  const duplicate = await fixture(); automaticStateOpening(duplicate); duplicate.stateProvider(unknownOpeningHands);
  duplicate.provider(() => ({ passed: false, description: 'Both hands are hidden behind the actor.', issues: [{ code: 'state', message: 'The required hand location cannot be seen.' }], repairPrompt: stateRepair }));
  const deduplicated = await duplicate.inspector.inspect(duplicate); assert.equal(deduplicated.repairPrompt, deduplicated.openingStateGate.repairPrompt);
  assert.deepEqual(deduplicated.issues.map(issue => issue.code), ['state', 'uncertain']);
});

test('oversized comparison correction is explicitly rejected with complete raw state and comparison evidence retained', async () => {
  const f = await fixture(); automaticStateOpening(f); f.stateProvider(unknownOpeningHands);
  f.provider(args => ({ passed: false, description: 'The actor has both a wrong wardrobe and hidden hands.', issues: [{ code: 'identity', message: 'The suit is incorrect.' }], repairPrompt: 'r'.repeat(args.schema.properties.repairPrompt.maxLength + 1) }));
  await assert.rejects(f.inspector.inspect(f), error => {
    const traces = error.inspectionDiagnostics.calls.filter(call => call.phase === 'material-comparison');
    assert.equal(traces.length, 2); assert.equal(error.inspectionDiagnostics.openingStateGate.expectedMatch, false);
    assert.ok(traces.every(call => call.output.repairPrompt.length > comparisons(f)[0].schema.properties.repairPrompt.maxLength));
    assert.match(error.message, /complete comparison correction within its reserved/); return error.code === 'director_material_inspection_invalid';
  });
});

test('candidate bytes changed or cancellation after the focused state call cannot publish its verdict', async () => {
  for (const mode of ['changed', 'canceled']) {
    const f = await fixture(), controller = new AbortController(); automaticStateOpening(f);
    f.stateProvider(args => { const value = matchingOpeningState(args); if (mode === 'changed') f.buffers.candidate = f.buffers.unrelated; else controller.abort(); return value; });
    await assert.rejects(f.inspector.inspect({ ...f, signal: controller.signal }), mode === 'changed' ? { code: 'director_material_inspection_source_changed', statusCode: 409 } : { name: 'AbortError' });
    assert.equal(stateChecks(f).length, 1); assert.equal(comparisons(f).length, mode === 'changed' ? 1 : 0);
  }
});

test('a candidate-only crop label does not overrule the complete material comparison by subject kind or count', async () => {
  const f = await fixture(), shot = fullBodyHumanOpening(f), before = structuredClone(f.project);
  f.task.prompt = 'The complete authored opening image description remains intact. ' + f.task.prompt;
  const result = await f.inspector.inspect(f), isolated = inspectionCalls(f)[0], comparison = comparisons(f)[0], data = unpackInspection(JSON.parse(comparison.messages[1].content[0].text));
  assert.equal(isolated.schema, directorOpeningCandidateObservationSchema); assert.equal(isolated.messages[1].content.filter(item => item.type === 'image_url').length, 1);
  assert.deepEqual(JSON.parse(isolated.messages[1].content[0].text), { image: 'CANDIDATE ONLY' }); assert.equal(JSON.stringify(isolated.messages).includes(shot.prompt), false); assert.equal(JSON.stringify(isolated.messages).includes(f.task.prompt), false);
  assert.equal(result.passed, true); assert.deepEqual(result.issues, []); assert.equal(result.openingFramingGate, undefined); assert.equal(result.openingFramingObservation.framing, 'full-body');
  assert.equal(result.openingFramingObservation.sourceHash, hash(f.buffers.candidate)); assert.equal(result.inspectionVersion, DIRECTOR_OPENING_INSPECTION_VERSION);
  assert.equal(comparisons(f).length, 1); assert.equal(result.repairPrompt, '');
  assert.equal(data.desiredMaterial.prompt, f.task.prompt); assert.deepEqual(f.project, before);
});

test('opening crop labels never erase independent unresolved living-cast evidence', async () => {
  for (const question of ['A reflection could be a separate living person.', 'A partly obscured shape could be another living person.']) {
    const f = await fixture(); fullBodyHumanOpening(f); const before = structuredClone(f.project);
    const initial = { ...candidateCast(1, 0), description: 'One man is visible from head through both feet; an original cast question remains unresolved.', framing: 'full-body', uncertainties: [question] };
    const ledger = castScope(initial, [{ index: 0, scope: 'living-cast', evidence: 'The supplied candidate pixels do not resolve the original living-figure question.' }]);
    f.castProvider(() => initial); f.scopeProvider(() => ledger); f.provider(passed);
    const result = await f.inspector.inspect(f);
    assert.equal(result.passed, false); assert.deepEqual(result.issues.map(issue => issue.code), ['uncertain']);
    assert.equal(blindChecks(f).length, 1); assert.equal(stateChecks(f).length, 1); assert.ok(comparisons(f).length >= 1);
    assert.deepEqual(result.candidateCastObservation.uncertainties, [question]); assert.deepEqual(result.candidateCastScopeReview.initialObservation, initial);
    assert.deepEqual(result.candidateCastScopeReview.clarification, ledger); assert.equal(result.candidateCastObservation.sourceHash, hash(f.buffers.candidate));
    assert.equal(result.openingFramingGate, undefined);
    assert.match(result.repairPrompt, /visible identities clearly distinguishable/); assert.ok(result.repairPrompt.length <= 2000);
    assert.deepEqual(f.project, before); assert.deepEqual(initial.uncertainties, [question]);
  }
});

test('a serialized empty-array cast marker is a format error and receives only the existing correction attempt', async () => {
  const f = await fixture(); automaticStateOpening(f);
  let attempts = 0;
  f.castProvider(() => ({ ...candidateCast(1, 0), framing: 'waist-up', uncertainties: ++attempts === 1 ? ['[]'] : [] }));
  const result = await f.inspector.inspect(f);
  assert.equal(attempts, 2); assert.equal(result.passed, true);
  assert.deepEqual(result.candidateCastObservation.uncertainties, []);
  assert.equal(f.calls.filter(call => call.schema.properties.uncertaintyScopes).length, 0, 'invalid punctuation is never promoted into an observation or a living-cast scope');
  assert.match(inspectionCalls(f)[1].messages[1].content[0].text, /Use the JSON array \[\]/);
  const broken = await fixture(); automaticStateOpening(broken);
  broken.castProvider(() => ({ ...candidateCast(1, 0), framing: 'waist-up', uncertainties: ['[]'] }));
  await assert.rejects(broken.inspector.inspect(broken), error => {
    assert.deepEqual(error.inspectionDiagnostics.calls.map(call => call.output.uncertainties), [['[]'], ['[]']]);
    assert.ok(error.inspectionDiagnostics.calls.every(call => call.status === 'rejected'));
    return error.code === 'director_material_inspection_invalid';
  });
  assert.equal(broken.calls.length, 2, 'persistent invalid output does not generate more calls or an approval');
});

test('current automatic opening cast uncertainty is a failed repair receipt even if the comparator ignores it', async () => {
  for (const falsePass of [true, false]) {
    const f = await fixture(), shot = automaticStateOpening(f), before = structuredClone(f.project);
    const question = 'The shape at the doorway could be a second person or a reflection.';
    const initial = { ...candidateCast(1, 0), framing: 'waist-up', uncertainties: [question] };
    f.castProvider(() => initial);
    f.provider(falsePass ? passed : () => ({ passed: false, description: 'The visible man lacks his required navy jacket.',
      issues: [{ code: 'identity', message: 'The required jacket is missing.' }], repairPrompt: 'Restore the navy jacket.' }));
    const result = await f.inspector.inspect(f);
    assert.equal(result.passed, false); assert.equal(result.candidateCastGate.passed, false);
    assert.deepEqual(result.candidateCastGate.uncertainties, [question]);
    assert.deepEqual(result.candidateCastObservation.uncertainties, [question]);
    assert.equal(result.openingStateGate.expectedMatch, true);
    assert.deepEqual(result.openingStateGate.authority.start, shot.continuity.start);
    assert.deepEqual(result.issues.map(issue => issue.code), falsePass ? ['uncertain'] : ['identity', 'uncertain']);
    assert.ok(result.repairPrompt); assert.equal(comparisons(f).length, 1, 'known uncertainty stays failed without another comparator call');
    result.candidateCastGate.uncertainties.push('receipt-only mutation');
    assert.deepEqual(initial.uncertainties, [question]); assert.deepEqual(result.candidateCastObservation.uncertainties, [question]);
    assert.deepEqual(f.project, before);
  }
});

test('the narrow opening crop gate preserves wide/canonical, multiple-subject and authored-camera semantic inspection', async () => {
  const wide = await fixture(), wideShot = fullBodyHumanOpening(wide); wideShot.camera.shotSize = 'wide';
  assert.equal((await wide.inspector.inspect(wide)).passed, true); assert.equal(comparisons(wide).length, 1);
  const manual = await fixture(), manualShot = fullBodyHumanOpening(manual); manualShot.prompt = 'Human override: wide full-body camera, retaining "both pockets".\n전체 직접 작성 지시를 보존한다.';
  const manualResult = await manual.inspector.inspect(manual), current = unpackInspection(JSON.parse(comparisons(manual)[0].messages[1].content[0].text));
  assert.equal(manualResult.passed, true); assert.equal(current.desiredMaterial.shotOpening.authoredPrompt, manualShot.prompt); assert.match(comparisons(manual)[0].messages[0].content, /authoredPrompt overrides generated camera/);
  const place = await fixture(), placeShot = fullBodyHumanOpening(place); placeShot.camera.focusEntityId = 'yard'; assert.equal((await place.inspector.inspect(place)).passed, true);
  const group = await fixture(); fullBodyHumanOpening(group); group.project.story.characters.push({ id: 'second', name: 'Another Man', appearance: 'A distinct man.' }); group.project.plan.shots[0].characterIds.push('second');
  group.project.plan.shots[0].continuity.start.actors.push({ id: 'second', position: 'Beside the first man', facing: 'Viewer', travel: 'none', pose: 'Standing with empty hands' });
  const extra = { id: 'film_second', kind: 'character', entityId: 'second', sourceId: 'canonical', environmentId: 'authoring', inspection: { passed: true, sourceHash: hash(group.buffers.canonical), description: 'A verified second man.' } };
  group.project.materials.artifacts.push(extra); group.references.push(extra); group.task.dependencyIds.push(extra.id); group.castProvider(() => ({ ...candidateCast(2, 0), framing: 'full-body' }));
  assert.equal((await group.inspector.inspect(group)).passed, true, 'multiple-subject framing remains in the full comparator');
  const canonical = await fixture(); canonical.castProvider(() => candidateCast(1, 0)); const portrait = await canonical.inspector.inspect(canonical);
  assert.equal(portrait.passed, true); assert.equal(portrait.inspectionVersion, undefined); assert.equal(canonical.calls[0].schema.properties.framing, undefined);
});

test('cast uncertainty clarification preserves the original isolated crop and adds its failure to other real material defects', async () => {
  const f = await fixture(); fullBodyHumanOpening(f);
  const initial = { ...candidateCast(1, 0), description: 'One full-body man fits head-to-feet; a wall surface has an unclear material.', framing: 'full-body', uncertainties: ['The right wall material is unclear.'] };
  f.castProvider(() => initial); f.scopeProvider(() => castScope(initial, [{ index: 0, scope: 'incidental', evidence: 'The right wall is a surface and no other living figure is visible.' }]));
  f.provider(() => ({ passed: false, description: 'The figure lacks the required navy suit.', issues: [{ code: 'identity', message: 'The required navy suit is missing.' }], repairPrompt: 'Restore the complete navy suit identity.' }));
  const result = await f.inspector.inspect(f); assert.equal(result.passed, false); assert.deepEqual(result.issues.map(issue => issue.code), ['identity']);
  assert.equal(result.openingFramingObservation.description, initial.description); assert.equal(result.candidateCastObservation.framing, 'full-body'); assert.equal(result.candidateCastScopeReview.initialObservation.framing, 'full-body');
  assert.equal(result.repairPrompt, 'Restore the complete navy suit identity.'); assert.equal(comparisons(f).length, 1);
  for (const invalid of [{ ...initial, framing: 'long' }, { ...initial, framing: undefined }, { ...initial, extra: 'Unknown field.' }]) assert.throws(() => normalizeDirectorOpeningCandidateObservation(invalid), { code: 'director_material_inspection_invalid' });
});

test('a user-edited opening owns the inspection instead of a stale generated continuity ledger', async () => {
  const f = await fixture(), shot = f.project.plan.shots[0];
  opening(f);
  shot.continuity.stateDigest = directorContinuityStateDigest(shot); shot.startState = 'Max lies on a blanket beneath the doorway.';
  f.task.prompt = shot.startState;
  await f.inspector.inspect(f); const inspectedOpening = JSON.parse(comparisons(f)[0].messages[1].content[0].text).desiredMaterial.shotOpening;
  assert.equal(inspectedOpening.startState, shot.startState); assert.equal(inspectedOpening.state, undefined); assert.equal(inspectedOpening.geometry, undefined);
});

test('failed count, identity and uncertain judgments are preserved with additive corrective instructions', async () => {
  const f = await fixture(); f.provider(() => ({ passed: false, description: 'Two similar dogs are visible and their markings are unclear.', issues: [{ code: 'cast-count', message: 'Two dogs appear instead of one.' }, { code: 'identity', message: 'Distinctive sweater markings are missing.' }, { code: 'uncertain', message: 'The face is obscured.' }], repairPrompt: 'Keep exactly one golden dog. Reveal its whole face and preserve the linked sweater markings.' }));
  f.castProvider(() => candidateCast(0, 2));
  const result = await f.inspector.inspect(f); assert.equal(result.passed, false); assert.deepEqual(result.issues.map(issue => issue.code), ['cast-count', 'identity', 'uncertain']); assert.match(result.repairPrompt, /exactly one/);
  assert.equal(inspectionCalls(f).length, 2); assert.match(comparisons(f)[0].messages[0].content, /APPEND to the complete original image prompt/);
});

test('a false pass with uncertainty or repairs is rejected and cannot be stored as visual approval', async () => {
  const f = await fixture(); let count = 0;
  f.provider(() => ++count === 1 ? { ...passed(), issues: [{ code: 'uncertain', message: 'Subject face is hidden.' }] } : passed());
  const result = await f.inspector.inspect(f); assert.equal(result.passed, true); assert.equal(inspectionCalls(f).length, 3); assert.match(JSON.parse(comparisons(f)[1].messages[1].content[0].text).correction, /passed material/);
  for (const value of [{ ...passed(), repairPrompt: 'Change it.' }, { ...passed(), issues: [{ code: 'uncertain', message: 'Unknown identity' }] }, { ...passed(), passed: false }, { ...passed(), secret: 'unsupported' }, { ...passed(), issues: [{ code: 'unsupported', message: 'Wrong' }] }]) assert.throws(() => normalizeDirectorMaterialInspection(value), { retryableOutput: true });
});

test('cancellation after a runtime reply cannot produce an accepted material receipt', async () => {
  const f = await fixture(), controller = new AbortController(); f.provider(() => { controller.abort(); return passed(); });
  await assert.rejects(f.inspector.inspect({ ...f, signal: controller.signal }), { name: 'AbortError' }); assert.equal(inspectionCalls(f).length, 2);
});

function emptyRoomWithHumanReference(f) {
  f.task = { id: 'location', kind: 'location', entityId: 'yard', label: 'Curtain room', prompt: 'Unoccupied blue-curtain room with a chest, gold object and lamp on a white-clothed table.', dependencyIds: [] };
  f.project.story.locations[0].description = f.task.prompt; f.project.story.locations[0].referenceIds = ['other'];
  f.project.referenceAnalysis.push({ referenceId: 'other', sourceId: 'unrelated', sha256: hash(f.buffers.unrelated), description: 'One man in a dark jacket stands beside blue curtains.', subjects: ['One man in a jacket'], setting: 'Curtain room', style: 'Photographic', uncertainties: [] });
  f.castProvider(() => candidateCast(0, 0));
}

test('an empty location and a human inspiration are independently grounded; reference-human miscount is retried, never turned into an automatic pass', async () => {
  const f = await fixture(); emptyRoomWithHumanReference(f); const before = structuredClone(f.project);
  f.provider(() => comparisons(f).length === 1
    ? { passed: false, description: 'A man stands in the curtain room.', issues: [{ code: 'cast-count', message: 'One person appears in the candidate.' }], repairPrompt: 'Remove the man.' }
    : { passed: false, description: 'The room has zero cast, but the required lamp is missing from the table.', issues: [{ code: 'props', message: 'The required lamp is absent.' }], repairPrompt: 'Place the required lamp on the table while keeping the room unoccupied.' });
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, false); assert.deepEqual(result.issues.map(issue => issue.code), ['props']); assert.match(result.repairPrompt, /lamp/);
  assert.equal(inspectionCalls(f).length, 3); assert.equal(result.candidateCastObservation.visiblePeople, 0); assert.equal(result.candidateCastObservation.visibleAnimals, 0);
  const isolated = inspectionCalls(f)[0], [first, retry] = comparisons(f), isolatedContent = isolated.messages[1].content, retryData = JSON.parse(retry.messages[1].content[0].text);
  assert.equal(isolatedContent.filter(part => part.type === 'image_url').length, 1); assert.equal(isolatedContent[1].image_url.url, first.messages[1].content[1].image_url.url);
  assert.deepEqual(JSON.parse(isolatedContent[0].text), { image: 'CANDIDATE ONLY' }); assert.equal(JSON.stringify(isolated.messages).includes('One man'), false);
  assert.equal(retryData.factualReferenceObservations[0].description, 'One man in a dark jacket stands beside blue curtains.'); assert.match(retryData.correction, /0 people and 0 animals/);
  assert.equal(retry.messages[1].content[2].type, 'text'); assert.match(retry.messages[1].content[2].text, /REFERENCE for comparison only/);
  assert.notEqual(retry.messages[1].content[1].image_url.url, retry.messages[1].content[3].image_url.url);
  assert.deepEqual(result.referenceHashes.map(item => item.sourceId), ['unrelated']); assert.deepEqual(f.project, before);
});

test('repeated reference-human miscounts stop after one correction instead of regenerating pixels or publishing approval', async () => {
  const f = await fixture(); emptyRoomWithHumanReference(f); const before = structuredClone(f.project);
  f.provider(() => ({ passed: false, description: 'A person is visible.', issues: [{ code: 'cast-count', message: 'The room includes one man.' }], repairPrompt: 'Remove the person.' }));
  await assert.rejects(f.inspector.inspect(f), { code: 'director_material_inspection_invalid', retryableOutput: true });
  assert.equal(inspectionCalls(f).length, 3); assert.equal(comparisons(f).length, 2); assert.deepEqual(f.reads.map(read => read.sourceId), ['candidate', 'unrelated']); assert.deepEqual(f.project, before);
});

test('isolated actual extra cast cannot be overridden by an optimistic reference comparison', async () => {
  const f = await fixture(); emptyRoomWithHumanReference(f); f.castProvider(() => candidateCast(1, 0));
  f.provider(() => comparisons(f).length === 1 ? passed() : { passed: false, description: 'One person is visible beside the table.', issues: [{ code: 'cast-count', message: 'The candidate contains one person; this location requires zero.' }], repairPrompt: 'Remove the person and preserve the room, chest and table.' });
  const result = await f.inspector.inspect(f); assert.equal(result.passed, false); assert.equal(result.candidateCastObservation.visiblePeople, 1); assert.deepEqual(result.issues.map(issue => issue.code), ['cast-count']);
  assert.equal(inspectionCalls(f).length, 3); assert.match(JSON.parse(comparisons(f)[1].messages[1].content[0].text).correction, /1 living figures but requires 0/);
});

test('an ambiguous candidate figure remains an explicit uncertainty even when references appear clear', async () => {
  const f = await fixture(); emptyRoomWithHumanReference(f);
  f.castProvider(() => ({ ...candidateCast(0, 0), description: 'A partly obscured figure-like shape is visible at the left edge.', uncertainties: ['It could be a person or a furniture shape.'] }));
  f.provider(() => comparisons(f).length === 1 ? passed() : { passed: false, description: 'The edge shape cannot be identified as a living figure or furniture.', issues: [{ code: 'uncertain', message: 'Candidate cast count remains uncertain at the left edge.' }], repairPrompt: 'Render the left-edge furniture distinctly and keep the room unoccupied.' });
  const result = await f.inspector.inspect(f); assert.equal(result.passed, false); assert.deepEqual(result.issues.map(issue => issue.code), ['uncertain']); assert.equal(result.candidateCastObservation.uncertainties.length, 1); assert.equal(inspectionCalls(f).length, 4);
  assert.match(JSON.parse(comparisons(f)[1].messages[1].content[0].text).correction, /unresolved cast uncertainty/);
});

test('failed comparisons retain complete isolated cast and both rejected outputs without removing any supplied uncertainty', async () => {
  const f = await fixture(), before = structuredClone(f.project);
  const cast = { visiblePeople: 1, visibleAnimals: 0, description: 'A young man stands in the room.  ',
    uncertainties: ['The exact nature of the small white object near the man’s feet is unclear.'] };
  const outputs = [
    { passed: true, description: 'First optimistic comparison: café, "white object".  ', issues: [], repairPrompt: '' },
    { passed: true, description: 'Second optimistic comparison with the same unresolved input.', issues: [], repairPrompt: '' },
  ];
  f.castProvider(() => cast); f.provider(() => outputs[comparisons(f).length - 1]);
  let failure;
  await assert.rejects(f.inspector.inspect({ ...f, attempt: 2 }), error => { failure = error; return error.code === 'director_material_inspection_invalid'; });
  const diagnostic = failure.inspectionDiagnostics;
  assert.equal(inspectionCalls(f).length, 4); assert.equal(comparisons(f).length, 2);
  assert.equal(diagnostic.taskId, f.task.id); assert.equal(diagnostic.materialAttempt, 2);
  assert.equal(diagnostic.sourceId, 'candidate'); assert.equal(diagnostic.sourceHash, hash(f.buffers.candidate));
  assert.equal(diagnostic.environmentId, 'authoring'); assert.deepEqual(diagnostic.model, { id: 'analyst', name: 'Local image analyst', provider: 'managed' });
  assert.deepEqual(diagnostic.candidateCastObservation, { ...cast, description: cast.description.trim() });
  assert.deepEqual(diagnostic.calls.map(item => [item.phase, item.attempt, item.status]), [['candidate-cast', 1, 'accepted'], ['candidate-cast-scope', 1, 'accepted'], ['material-comparison', 1, 'rejected'], ['material-comparison', 2, 'rejected']]);
  assert.deepEqual(diagnostic.calls[0].output, cast, 'the full raw parsed output keeps original whitespace');
  assert.deepEqual(diagnostic.calls.slice(2).map(item => item.output), outputs);
  assert.ok(diagnostic.calls.every(item => item.sourceId === 'candidate' && item.sourceHash === diagnostic.sourceHash && item.visualInputFormat === 'direct'));
  for (const item of diagnostic.calls.slice(2)) {
    assert.equal(item.errorStage, 'normalizer'); assert.equal(item.error.code, failure.code); assert.equal(item.error.retryableOutput, true);
    assert.match(item.error.message, /unresolved cast uncertainty/);
  }
  assert.equal(diagnostic.calls[3].correction, diagnostic.calls[2].error.message);
  assert.equal(diagnostic.error.message, failure.message);
  assert.equal(JSON.stringify(diagnostic).includes('data:image'), false); assert.equal(JSON.stringify(diagnostic).includes('base64'), false);
  assert.equal(JSON.stringify(diagnostic).includes('messages'), false); assert.equal(Object.hasOwn(diagnostic, 'passed'), false);
  assert.deepEqual(f.project, before);
  cast.description = 'Changed after failure'; outputs[0].description = 'Changed after failure';
  assert.match(diagnostic.calls[0].output.description, /young man/); assert.match(diagnostic.calls[2].output.description, /café/);
});

test('genuine unresolved living-figure ambiguity still prevents repeated optimistic approval and remains inspectable', async () => {
  const f = await fixture();
  const cast = { ...candidateCast(0, 1), uncertainties: ['The obscured shape may be a second living animal or furniture.'] };
  f.castProvider(() => cast); f.provider(passed);
  await assert.rejects(f.inspector.inspect(f), error => {
    assert.equal(error.code, 'director_material_inspection_invalid');
    assert.deepEqual(error.inspectionDiagnostics.candidateCastObservation.uncertainties, cast.uncertainties);
    assert.deepEqual(error.inspectionDiagnostics.calls.slice(2).map(item => item.status), ['rejected', 'rejected']);
    return true;
  });
  assert.equal(inspectionCalls(f).length, 4);
});

test('an explicit candidate-only scope review separates the actual wall-material uncertainty without approving unrelated defects', async () => {
  const initial = { visiblePeople: 1, visibleAnimals: 0, description: 'A young man stands near flowers in an ornate room.',
    uncertainties: ['The exact nature and material of the wall decorations on the right side.'] };
  const clarification = castScope(initial, [{ index: 0, scope: 'incidental',
    evidence: 'The right wall has decorative surfaces, not a possible living body; one man is clearly visible near the flowers.' }]);
  for (const comparisonPass of [true, false]) {
    const f = await fixture(), originalProject = structuredClone(f.project);
    f.castProvider(() => initial); f.scopeProvider(args => {
      assert.deepEqual(f.reads.map(item => item.sourceId), ['candidate'], 'no reference has been read when cast scope is resolved');
      const content = args.messages[1].content, input = JSON.parse(content[0].text);
      assert.deepEqual(input, { image: 'CANDIDATE ONLY', initialObservation: initial });
      assert.equal(content.filter(item => item.type === 'image_url').length, 1);
      assert.equal(content[1].image_url.url, inspectionCalls(f)[0].messages[1].content[1].image_url.url);
      assert.equal(JSON.stringify(input).includes(f.task.prompt), false);
      assert.match(args.messages[0].content, /No desired count, authored story, REFERENCE image or reference observation/);
      assert.equal(args.maxTokens, 1200); assert.match(args.schema.properties.uncertaintyScopes.items.properties.scope.enum.join(','), /living-cast,incidental,unclear/);
      assert.equal(Object.hasOwn(args.schema.properties, 'uncertainties'), false, 'the schema cannot ask the model to echo or rewrite initial questions');
      assert.ok(args.schema.required.includes('additionalCastUncertainties'));
      const tokenEstimate = value => Math.ceil(value.length / 3), inputTokens = args.messages.reduce((sum, message) => sum + tokenEstimate(typeof message.content === 'string' ? message.content : message.content.filter(item => item.type === 'text').map(item => item.text).join('\n')) + 16, 0);
      assert.ok(inputTokens + tokenEstimate(JSON.stringify(args.schema)) + 1024 + args.maxTokens + 256 <= f.state.models[0].context);
      return clarification;
    });
    f.provider(() => comparisonPass ? passed() : { passed: false, description: 'The candidate is missing the required garden gate.',
      issues: [{ code: 'location', message: 'The required location does not match.' }], repairPrompt: 'Preserve one subject and restore the required garden gate.' });
    const result = await f.inspector.inspect(f);
    assert.equal(inspectionCalls(f).length, 3); assert.equal(comparisons(f).length, 1); assert.equal(result.passed, comparisonPass);
    assert.deepEqual(result.candidateCastObservation.uncertainties, []);
    assert.deepEqual(result.candidateCastScopeReview.initialObservation, initial); assert.deepEqual(result.candidateCastScopeReview.clarification, clarification);
    assert.equal(result.candidateCastScopeReview.sourceHash, hash(f.buffers.candidate));
    assert.deepEqual(JSON.parse(comparisons(f)[0].messages[1].content[0].text).candidateCastObservation.uncertainties, []);
    if (!comparisonPass) assert.deepEqual(result.issues.map(item => item.code), ['location']);
    assert.deepEqual(f.project, originalProject); assert.deepEqual(initial.uncertainties, ['The exact nature and material of the wall decorations on the right side.']);
  }
});

test('unanswered nonliving room function is incidental, with its exact original uncertainty retained outside the cast gate', async () => {
  const f = await fixture(); emptyRoomWithHumanReference(f); const originalProject = structuredClone(f.project);
  const initial = { visiblePeople: 0, visibleAnimals: 0, description: 'An unoccupied room has blue curtains, a gold-framed mirror, furniture and a rug.',
    uncertainties: ['The exact nature of the room (e.g., living room or bedroom) and its function cannot be determined.'] };
  const clarification = castScope(initial, [{ index: 0, scope: 'incidental',
    evidence: 'The unresolved question concerns the purpose of the visible furnished room, not any possible living figure; no people or animals are visible.' }]);
  f.castProvider(() => initial); f.scopeProvider(args => {
    const system = args.messages[0].content, scope = args.schema.properties.uncertaintyScopes.items.properties.scope;
    assert.match(system, /Classify relevance, not whether an uncertain detail can be answered/);
    assert.match(system, /Nonliving room use\/function, architecture, material, color and other non-cast details remain incidental even when their answers are unknown/);
    assert.match(system, /relevance to a possible living figure cannot be classified \(unclear\)/);
    assert.match(system, /An unanswered detail alone is never a reason for unclear/);
    assert.equal(system.includes('or cannot be resolved (unclear)'), false);
    assert.deepEqual(scope.enum, ['living-cast', 'incidental', 'unclear']);
    assert.match(scope.description, /Classify relevance, not whether the detail can be answered/);
    assert.match(scope.description, /even if unresolved/);
    assert.match(scope.description, /unclear means only that its relevance to a possible living figure cannot be classified/);
    assert.deepEqual(requestData(args).initialObservation, initial);
    assert.equal(args.messages[1].content.filter(part => part.type === 'image_url').length, 1);
    assert.deepEqual(f.reads.map(item => item.sourceId), ['candidate']);
    return clarification;
  });
  f.provider(args => {
    const input = unpackInspection(requestData(args));
    assert.deepEqual(input.candidateCastObservation, { ...initial, uncertainties: [] });
    assert.equal(input.desiredMaterial.requiredCastCount, 0);
    assert.equal(input.factualReferenceObservations[0].description, 'One man in a dark jacket stands beside blue curtains.');
    return { passed: true, description: 'The candidate depicts the required unoccupied curtain room and its required furniture and objects.', issues: [], repairPrompt: '' };
  });
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, true); assert.deepEqual(result.issues, []); assert.equal(inspectionCalls(f).length, 3);
  assert.equal(comparisons(f).length, 1); assert.deepEqual(result.candidateCastObservation.uncertainties, []);
  assert.deepEqual(result.candidateCastScopeReview.initialObservation, initial);
  assert.deepEqual(result.candidateCastScopeReview.clarification, clarification);
  assert.equal(result.candidateCastScopeReview.sourceHash, hash(f.buffers.candidate));
  assert.deepEqual(f.project, originalProject);
  assert.deepEqual(initial.uncertainties, ['The exact nature of the room (e.g., living room or bedroom) and its function cannot be determined.']);
});

test('living-cast or unclear scope always retains the exact original question and prevents optimistic reference approval', async () => {
  for (const scope of ['living-cast', 'unclear']) {
    const f = await fixture(), initial = { ...candidateCast(), uncertainties: ['A partly obscured shape may be another living animal.'] };
    const ledger = castScope(initial, [{ index: 0, scope, evidence: 'The candidate edge contains a partly obscured possible animal whose existence cannot be resolved.' }]);
    f.castProvider(() => initial); f.scopeProvider(() => ledger); f.provider(passed);
    await assert.rejects(f.inspector.inspect(f), error => {
      assert.equal(error.code, 'director_material_inspection_invalid'); assert.match(error.message, /unresolved cast uncertainty/);
      const diagnostic = error.inspectionDiagnostics;
      assert.deepEqual(diagnostic.candidateCastObservation, initial);
      assert.deepEqual(diagnostic.calls.map(item => [item.phase, item.attempt, item.status]), [['candidate-cast', 1, 'accepted'], ['candidate-cast-scope', 1, 'accepted'], ['material-comparison', 1, 'rejected'], ['material-comparison', 2, 'rejected']]);
      assert.deepEqual(diagnostic.calls[0].output, initial);
      assert.deepEqual(diagnostic.calls[1].output, ledger); assert.equal(diagnostic.calls[1].output.uncertaintyScopes[0].scope, scope);
      assert.equal(diagnostic.calls[3].correction, diagnostic.calls[2].error.message);
      return true;
    });
    assert.equal(inspectionCalls(f).length, 4); assert.equal(comparisons(f).length, 2);
    assert.deepEqual(JSON.parse(comparisons(f)[0].messages[1].content[0].text).candidateCastObservation.uncertainties, initial.uncertainties);
  }
});

test('scope clarification must cover every uncertainty exactly once and cannot guess away missing evidence', async () => {
  const f = await fixture(), initial = { ...candidateCast(), uncertainties: ['A left-edge shape is partly hidden.', 'A right-edge shape is partly hidden.'] };
  f.castProvider(() => initial); f.scopeProvider(() => castScope(initial, [
    { index: 0, scope: 'incidental', evidence: 'Left-edge furniture.' }, { index: 0, scope: 'incidental', evidence: 'Left-edge furniture repeated.' },
  ]));
  await assert.rejects(f.inspector.inspect(f), error => error.code === 'director_material_inspection_invalid' && /complete unique indexed/.test(error.message));
  assert.equal(inspectionCalls(f).length, 3); assert.equal(comparisons(f).length, 0);
});

test('an initial incidental wall question copied into the new-question list is rejected and explicitly corrected once', async () => {
  const f = await fixture(), initial = { visiblePeople: 1, visibleAnimals: 0, description: 'A young man stands near flowers in the ornate room.',
    uncertainties: ['The exact nature and material of the wall decorations on the right side.'] };
  const repeated = castScope(initial, [{ index: 0, scope: 'incidental', evidence: 'The uncertainty concerns wall decoration material, not the existence or count of living figures.' }], initial.uncertainties);
  f.castProvider(() => initial); f.scopeProvider(args => {
    const calls = f.calls.filter(call => call.schema.properties.uncertaintyScopes);
    const input = requestData(args);
    assert.deepEqual(input.initialObservation, initial);
    if (calls.length === 1) return repeated;
    assert.match(input.correction, /Do not copy an initial uncertainty into additionalCastUncertainties/);
    assert.match(input.correction, /exact original text is already preserved and routed by its indexed scope decision/);
    assert.match(input.correction, /only genuinely new living-figure existence\/count questions/);
    assert.deepEqual(f.reads.map(item => item.sourceId), ['candidate']);
    return { ...repeated, additionalCastUncertainties: [] };
  });
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, true); assert.deepEqual(result.candidateCastObservation.uncertainties, []);
  assert.equal(inspectionCalls(f).length, 4); assert.equal(comparisons(f).length, 1);
  assert.deepEqual(result.candidateCastScopeReview.initialObservation, initial);
  assert.deepEqual(result.candidateCastScopeReview.clarification, { ...repeated, additionalCastUncertainties: [] });
  assert.deepEqual(repeated.additionalCastUncertainties, initial.uncertainties, 'the app never mutates or deletes the original AI uncertainty');
});

test('repeated initial questions in the additional list fail closed and preserve both outputs after the bounded correction', async () => {
  const f = await fixture(), initial = { ...candidateCast(), uncertainties: ['The exact nature and material of the wall decorations on the right side.'] };
  const repeated = castScope(initial, [{ index: 0, scope: 'incidental', evidence: 'The wall-material question does not concern living cast.' }], initial.uncertainties);
  f.castProvider(() => initial); f.scopeProvider(() => repeated);
  await assert.rejects(f.inspector.inspect(f), error => {
    assert.equal(error.code, 'director_material_inspection_invalid'); assert.match(error.message, /Do not copy an initial uncertainty/);
    const scopeCalls = error.inspectionDiagnostics.calls.filter(call => call.phase === 'candidate-cast-scope');
    assert.deepEqual(scopeCalls.map(call => [call.attempt, call.status]), [[1, 'rejected'], [2, 'rejected']]);
    assert.deepEqual(scopeCalls.map(call => call.output), [repeated, repeated]);
    assert.equal(scopeCalls[1].correction, scopeCalls[0].error.message); return true;
  });
  assert.equal(inspectionCalls(f).length, 3); assert.equal(comparisons(f).length, 0); assert.deepEqual(f.reads.map(item => item.sourceId), ['candidate']);
});

test('incidental initial material questions do not suppress a newly observed living-figure uncertainty', async () => {
  const f = await fixture(), initial = { ...candidateCast(), uncertainties: ['The material of the wall decoration is unknown.'] };
  f.castProvider(() => initial); f.scopeProvider(() => castScope(initial, [{ index: 0, scope: 'incidental', evidence: 'The initial question concerns a wall object, not living cast.' }],
    ['A newly noticed edge shape could be another living animal.']));
  f.provider(passed);
  await assert.rejects(f.inspector.inspect(f), error => {
    assert.equal(error.code, 'director_material_inspection_invalid');
    assert.deepEqual(error.inspectionDiagnostics.candidateCastObservation.uncertainties, ['A newly noticed edge shape could be another living animal.']);
    assert.equal(error.inspectionDiagnostics.calls.filter(call => call.phase === 'candidate-cast-scope').length, 1); return true;
  });
  assert.equal(inspectionCalls(f).length, 4); assert.equal(comparisons(f).length, 2);
});

test('the scope ledger retains both original and additional living questions without losing any through the initial schema limit', async () => {
  const f = await fixture(), initial = { ...candidateCast(), uncertainties: ['A left-edge shape may be living.', 'A right-edge shape may be living.'] };
  const additional = ['A newly noticed central shape may be living.', 'A newly noticed distant shape may be living.'];
  const ledger = castScope(initial, [{ index: 1, scope: 'unclear', evidence: 'The right-edge shape is partly obscured.' },
    { index: 0, scope: 'living-cast', evidence: 'The left-edge shape may be a separate living body.' }], additional);
  f.castProvider(() => initial); f.scopeProvider(() => ledger);
  f.provider(() => ({ passed: false, description: 'The candidate contains unresolved possible living shapes.',
    issues: [{ code: 'uncertain', message: 'Four living-figure existence questions remain unresolved.' }], repairPrompt: 'Render cast and surrounding objects distinctly without hiding possible living bodies.' }));
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, false); assert.deepEqual(result.candidateCastObservation.uncertainties, [...initial.uncertainties, ...additional]);
  assert.deepEqual(result.candidateCastScopeReview.initialObservation, initial); assert.deepEqual(result.candidateCastScopeReview.clarification, ledger);
  assert.deepEqual(JSON.parse(comparisons(f)[0].messages[1].content[0].text).candidateCastObservation.uncertainties, [...initial.uncertainties, ...additional]);
  assert.equal(inspectionCalls(f).length, 3);
});

test('unknown or blank scope decisions cannot silently clear an original living-figure question', async () => {
  for (const decision of [{ scope: '', evidence: 'The candidate edge is partly obscured.' }, { scope: 'incidental', evidence: ' ' }]) {
    const f = await fixture(), initial = { ...candidateCast(), uncertainties: ['A partly hidden shape may be a living animal.'] };
    f.castProvider(() => initial); f.scopeProvider(() => castScope(initial, [{ index: 0, ...decision }]));
    await assert.rejects(f.inspector.inspect(f), error => error.code === 'director_material_inspection_invalid');
    assert.equal(inspectionCalls(f).length, 3); assert.equal(comparisons(f).length, 0); assert.deepEqual(f.reads.map(item => item.sourceId), ['candidate']);
  }
});

test('isolated observation uses bounded strict counts and cancellation before reference comparison', async () => {
  for (const value of [{ ...candidateCast(), visiblePeople: '0' }, { ...candidateCast(), visibleAnimals: -1 }, { ...candidateCast(), visibleAnimals: 0.5 }, { ...candidateCast(), desiredCastCount: 1 }, { ...candidateCast(), uncertainties: [''] }]) assert.throws(() => normalizeDirectorCandidateCast(value), { retryableOutput: true });
  const f = await fixture(), controller = new AbortController(); f.castProvider(() => { controller.abort(); return candidateCast(); });
  await assert.rejects(f.inspector.inspect({ ...f, signal: controller.signal }), { name: 'AbortError' }); assert.equal(inspectionCalls(f).length, 1); assert.equal(comparisons(f).length, 0); assert.deepEqual(f.reads.map(read => read.sourceId), ['candidate']);
  const malformed = await fixture(); malformed.castProvider(() => ({ ...candidateCast(), visiblePeople: 'zero' }));
  await assert.rejects(malformed.inspector.inspect(malformed), { retryableOutput: true }); assert.equal(malformed.calls.length, 2); assert.equal(comparisons(malformed).length, 0); assert.deepEqual(malformed.reads.map(read => read.sourceId), ['candidate']);
});

test('full oversized desired material facts fail honestly instead of clipping or substituting a model', async () => {
  const f = await fixture(); f.task.prompt = 'Complete approved identity and spatial fact. '.repeat(700); const original = f.task.prompt;
  await assert.rejects(f.inspector.inspect(f), { code: 'director_material_inspection_context_too_large', statusCode: 413 }); assert.equal(inspectionCalls(f).length, 0); assert.equal(f.task.prompt, original);
});

test('material preflight admits ordinary ungenerated canonical observations but rejects full over-budget facts before pixels or native GPU work', async () => {
  const f = await fixture(); await f.inspector.preflight(f.project, 'generation'); assert.equal(inspectionCalls(f).length, 0); assert.equal(f.reads.length, 0);
  f.project.story.characters[0].appearance = 'Complete authored distinguishing face, wardrobe and spatial fact. '.repeat(700);
  const before = structuredClone(f.project);
  await assert.rejects(f.inspector.preflight(f.project, 'generation'), { code: 'director_material_inspection_context_too_large', statusCode: 413 });
  assert.equal(inspectionCalls(f).length, 0); assert.equal(f.reads.length, 0); assert.deepEqual(f.project, before);
});

test('structured material fact packing reconstructs every payload byte including full prompt, nested state, Unicode, quotes and whitespace', () => {
  const appearance = 'The named actor wears the complete navy three-piece suit, with a cream shirt and a visible blue patterned tie.';
  const layout = 'The wide blue curtains occupy the back wall; the white-clothed round table is on the right and the dark furniture is on the left.';
  const state = 'Actor char_0 stands centered with hands in pockets.\nProp bouquet: on table; not held.\nThe original café, 한국어, "quoted fact" and backslash \\ remain unchanged.  ';
  const original = { desiredMaterial: { kind: 'opening', requiredCastCount: 1, characters: [{ id: 'char_0', appearance }],
    location: { id: 'loc_0', description: layout }, shotOpening: { startState: state, geometry: { layout }, state: { actors: [{ id: 'char_0', pose: 'Standing' }], props: [{ id: 'bouquet', exists: true, location: 'On the table', ownerId: '', visibility: 'visible' }] } },
    prompt: `EXACT STATE: ${state}\nAppearance: ${appearance}\nGeometry: ${layout}\nREPEATED COMPILED STATE: ${state}\n  END OF COMPLETE PROMPT\n` },
    inspectionQuestions: [{ code: 'identity', question: 'Compare actual full reference pixels.' }], candidateCastObservation: { visiblePeople: 1, visibleAnimals: 0, description: '?'.repeat(480), uncertainties: ['?'.repeat(160), '?'.repeat(160)] },
    factualReferenceObservations: [{ description: '?'.repeat(1000), subjects: ['?'.repeat(120)] }, { description: '?'.repeat(1000), subjects: ['?'.repeat(120)] }, { description: appearance, uncertainties: ['The hidden material is unknown.'] }],
    visualInputs: { format: 'labeled-sheet', images: [{ label: 'CANDIDATE' }, { label: 'REF 1' }] }, correction: 'Keep the actual unknown facts and required defect; do not approve uncertainty.', attempt: 2 };
  const before = structuredClone(original), packed = directorPackMaterialInspectionFacts(original);
  assert.ok(packed.sharedFacts); assert.ok(packed.desiredMaterial.prompt.textParts);
  assert.deepEqual(Buffer.from(JSON.stringify(unpackInspection(packed))), Buffer.from(JSON.stringify(original)));
  assert.deepEqual(packed.factualReferenceObservations, original.factualReferenceObservations);
  assert.deepEqual(packed.candidateCastObservation, original.candidateCastObservation);
  assert.equal(packed.correction, original.correction);
  assert.ok(Object.values(packed.sharedFacts).every(value => [state, appearance, layout].includes(value)));
  assert.ok(Object.values(packed.sharedFacts).every(value => !/^\?+$/.test(value)));
  assert.ok(JSON.stringify(packed).length < JSON.stringify(original).length);
  assert.deepEqual(original, before);
});

test('packing never shares synthetic reservation or observed-reference placeholders and does not invent overhead without repeated canonical facts', () => {
  const placeholder = '?'.repeat(1000), payload = { desiredMaterial: { characters: [{ appearance: placeholder }], prompt: placeholder },
    candidateCastObservation: { description: placeholder }, factualReferenceObservations: [{ description: placeholder }, { description: placeholder }] };
  assert.equal(directorPackMaterialInspectionFacts(payload), payload);
  const unique = { desiredMaterial: { characters: [{ appearance: 'A complete source-backed appearance that does not repeat anywhere in this authored prompt.' }], prompt: 'A different complete prompt preserving an independently authored detail.' } };
  assert.equal(directorPackMaterialInspectionFacts(unique), unique);
});

test('full frozen native material authority uses smaller lossless transport and keeps an honest 8K admission limit before pixels', async () => {
  const project = await nativeMaterialProject();
  // This older frozen run used JSON-string-hashed set IDs. Model its exact
  // original facts under the current planner's app-owned ID contract, without
  // adding a product compatibility branch or shrinking the 8K input.
  for (const task of directorNarrativeWorldTasks(project.story)) {
    const group = project.story.continuity.groups.find(item => item.locationId === task.locationId), previousId = group.id;
    group.id = task.id;
    for (const shot of project.plan.shots) if (shot.continuity.groupId === previousId) shot.continuity.groupId = task.id;
  }
  const before = structuredClone(project), tasks = directorMaterialTasks(project, { includeComplete: true });
  assert.equal(tasks.length, 7); assert.deepEqual(tasks.map(({ kind }) => kind), ['character', 'location', 'opening', 'opening', 'opening', 'opening', 'opening']);
  assert.equal(tasks[0].id, project.production.tasks[0].id);
  assert.match(project.production.tasks[0].prompt, /^One full-body identity portrait/);
  assert.match(tasks[0].prompt, /^One face-and-upper-body identity portrait/);
  assert.ok(tasks[0].prompt.includes(project.story.characters[0].appearance), 'the complete appearance remains intact in the newly scoped identity prompt');
  assert.notEqual(tasks[0].semanticFingerprint, project.production.tasks[0].semanticFingerprint, 'the former full-body canonical cannot satisfy the new identity task fingerprint');
  assert.equal(tasks[1].id, project.production.tasks[1].id);
  assert.notEqual(tasks[1].prompt, project.production.tasks[1].prompt, 'the old location prose is no longer mislabeled as the prepared empty physical set');
  assert.ok(tasks[1].prompt.includes('Prepared empty physical set: ' + project.story.continuity.groups[0].layout));
  assert.ok(tasks[1].prompt.includes('Additional location visual directions: ' + project.story.locations[0].imagePrompt));
  assert.ok(tasks[1].prompt.includes(project.story.continuity.groups[0].axis));
  assert.ok(tasks[1].prompt.includes(project.story.continuity.groups[0].cameraSide));
  assert.equal(tasks[2].id, project.production.tasks[2].id);
  assert.match(tasks[2].prompt.split('\n')[0], /opening shot.*focused on The Young Man/);
  for (const task of tasks.filter(item => item.kind === 'opening')) {
    const shot = project.plan.shots.find(item => item.id === task.shotId), group = project.story.continuity.groups.find(item => item.id === shot.continuity.groupId);
    assert.equal(task.openingAuthority.startState, shot.startState); assert.deepEqual(task.openingAuthority.start, shot.continuity.start);
    assert.deepEqual(task.openingAuthority.group, group);
    for (const value of [group.layout, group.axis, group.cameraSide, ...group.props.map(prop => prop.description), ...shot.continuity.start.actors.flatMap(actor => [actor.position, actor.facing, actor.travel, actor.pose]),
      ...shot.continuity.start.props.flatMap(prop => [prop.location, prop.visibility])]) assert.ok(task.prompt.includes(value), 'complete physical fact remains in the native prompt: '+value);
  }
  assert.ok(tasks.slice(3).every(task => task.sceneCanvasTaskId && task.prompt.includes('SEQUENTIAL SCENE CANVAS')));
  let calls = 0, reads = 0;
  const models = [{ id: project.analysisModelId, installed: true, available: true, context: 8192, provider: 'managed', vision: { installed: true } }, { id: project.modelId, installed: true, available: true, context: 8192, provider: 'managed' }];
  const inspector = createDirectorMaterialInspector({ runtime: { generate() { calls++; throw new Error('No GPU/model call is allowed in this preflight regression.'); } },
    modelState: async () => ({ ready: true, models }),
    readSourceImage() { reads++; throw new Error('No pixel read is allowed in this preflight regression.'); } });
  await assert.rejects(inspector.preflight(project, project.environmentId), { code: 'director_material_inspection_context_too_large' });
  assert.ok(models.every(model => model.context === 8192), 'The complete source is not truncated and a small selected model is never silently enlarged.');
  assert.equal(calls, 0); assert.equal(reads, 0); assert.deepEqual(project, before);
  // A separately selected 16K analyst/reviewer admits these complete same facts;
  // this fixture does not change the product's context or budget calculation.
  models.forEach(model => model.context = 16384);
  assert.equal((await inspector.preflight(project, project.environmentId)).model.id, project.analysisModelId);
  assert.equal(calls, 0); assert.equal(reads, 0); assert.deepEqual(project, before);
});

test('frozen fifth opening hand-near-bouquet authority cannot be approved by the prior optimistic main verdict after a focused occlusion finding', async () => {
  const project = await nativeMaterialProject(), pixels = await sharp({ create: { width: 24, height: 32, channels: 3, background: '#405060' } }).png().toBuffer();
  // Replay the real planned state and the independently observed old-five hand
  // occlusion as explicit mocked evidence. This verifies admission/transport;
  // it does not claim that these colored pixels or a local model judged a film.
  project.referenceAnalysis.forEach(item => { item.sha256 = hash(pixels); });
  const artifacts = [['character', project.story.characters[0]], ['location', project.story.locations[0]]].map(([kind, entity], index) => ({ id: 'state_canonical_' + index,
    sourceId: 'state_source_' + index, environmentId: project.environmentId, kind, entityId: entity.id,
    inspection: { passed: true, sourceHash: hash(pixels), description: 'Verified mock canonical ' + kind + ': ' + (entity.appearance || entity.description) } }));
  project.materials = { artifacts }; const shot = project.plan.shots[4], task = structuredClone(project.production.tasks.find(item => item.kind === 'opening' && item.shotId === shot.id)); task.dependencyIds = artifacts.map(item => item.id);
  const before = structuredClone(project), calls = [];
  const inspector = createDirectorMaterialInspector({ modelState: async () => ({ ready: true, models: [{ id: project.analysisModelId, installed: true, available: true, context: 8192, provider: 'managed', vision: { installed: true } }, { id: project.modelId, installed: true, available: true, context: 8192, provider: 'managed' }] }),
    readSourceImage: async () => ({ buffer: pixels }), runtime: { async generate(args) {
      calls.push(args);
      if (args.schema.properties.subjectCount) return blindFrame({ framing: 'full-body', hands: 'occluded',
        facts: 'The man stands near the center of the room with both arms bent behind his torso and both hands occluded. A bouquet rests on the table to his right.' });
      if (args.schema.properties.visiblePeople) return { ...candidateCast(1, 0), framing: 'full-body' };
      if (args.schema.properties.items) return args.schema.properties.sceneSetting ? primaryInventoryWire(mockOpeningInventory()) : mockOpeningInventory();
      if (args.schema.properties.actorStates) return groundedFixtureState({
        actorStates: [{ id: 'char_0', verdict: 'unverifiable', position: 'The man stands near the center of the visible room.', facing: 'His face and torso face the viewer.',
          pose: 'Both arms bend behind his torso.', hands: 'Both hands are occluded behind his torso; no visible hand is near the bouquet.' }],
        propStates: shot.continuity.start.props.map(prop => ({ id: prop.id, verdict: 'matches', evidence: {
          prop_suit: 'The dark three-piece suit is visibly worn by the man.', prop_bouquet: 'The bouquet rests on the right table, without a visible hand holding it.',
          prop_table: 'The white-clothed table remains visible on the right of the room.', prop_curtains: 'The blue curtains are visible behind the man.' }[prop.id] })),
        }, args.schema);
      assert.ok(args.schema.properties.passed);
      return { passed: true, description: 'All inspection questions have been answered affirmatively. The candidate image correctly depicts the required opening state and props.', issues: [], repairPrompt: '' };
    } } });
  const result = await inspector.inspect({ project, task, source: { id: 'state_candidate', environmentId: project.environmentId }, references: artifacts });
  const request = calls.find(call => call.schema.properties.actorStates), data = requestData(request);
  assert.deepEqual(data.currentOpening.start, shot.continuity.start); assert.equal(data.currentOpening.startState, shot.startState);
  assert.match(data.currentOpening.start.actors[0].pose, /hand near bouquet/); assert.equal(data.currentOpening.start.props.find(prop => prop.id === 'prop_bouquet').ownerId, '');
  assert.equal(result.passed, false); assert.deepEqual(result.issues.map(issue => issue.code), ['state', 'uncertain']);
  assert.match(result.description, /prevent approval/); assert.match(result.openingStateGate.comparisonDescription, /^All inspection questions have been answered affirmatively/);
  assert.equal(result.openingStateGate.expectedMatch, false); assert.match(result.openingStateGate.actorStates[0].hands, /occluded behind his torso/);
  assert.match(result.repairPrompt, /restoring the required current actor and prop states/); assert.match(result.openingStateGate.authority.start.actors[0].pose, /hand near bouquet/);
  assert.equal(request.messages[1].content.filter(part => part.type === 'image_url').length, 0); assert.ok(request.maxTokens <= 1600);
  assert.equal(data.observation.bodyRegions.hands, 'occluded'); assert.match(data.observation.facts, /both hands occluded/);
  assert.deepEqual(data.observation, result.openingStateGate.observation.frames[0]); assert.deepEqual(project, before);
});

test('packed native opening keeps complete source and canonical authorities through a real bounded cast correction retry without accepting the wrong count', async () => {
  const project = await nativeMaterialProject(), pixels = await sharp({ create: { width: 24, height: 32, channels: 3, background: '#405060' } }).png().toBuffer();
  // These are explicit mocked pixels/canonical receipts for transport and
  // retry tests, not a native visual or film-quality success claim.
  project.referenceAnalysis.forEach(item => { item.sha256 = hash(pixels); });
  const artifacts = [['character', project.story.characters[0]], ['location', project.story.locations[0]]].map(([kind, entity], index) => ({
    id: 'mock_canonical_' + index, sourceId: 'mock_source_' + index, environmentId: project.environmentId, kind, entityId: entity.id,
    inspection: { passed: true, sourceHash: hash(pixels), description: 'Verified mock canonical ' + kind + ': ' + (entity.appearance || entity.description) } }));
  project.materials = { artifacts }; const task = structuredClone(project.production.tasks[2]); task.dependencyIds = artifacts.map(item => item.id);
  const before = structuredClone({ project, task }), calls = [];
  const inspector = createDirectorMaterialInspector({ modelState: async () => ({ ready: true, models: [{ id: project.analysisModelId, installed: true, available: true, context: 8192, provider: 'managed', vision: { installed: true } }, { id: project.modelId, installed: true, available: true, context: 8192, provider: 'managed' }] }),
    readSourceImage: async () => ({ buffer: pixels }), runtime: { async generate(args) {
      calls.push(args);
      if (args.schema.properties.subjectCount) return { subjectCount: 0, framing: 'no-subject',
        bodyRegions: Object.fromEntries(['head', 'shoulders', 'torso', 'hands', 'hips', 'legs', 'feet'].map(region => [region, 'no-subject'])),
        facts: 'The room contains furniture and no visible person or animal.' };
      if (args.schema.properties.visiblePeople) return { ...candidateCast(0, 0), ...(args.schema.properties.framing ? { framing: 'no-subject' } : {}) };
      if (args.schema.properties.items) return args.schema.properties.sceneSetting ? primaryInventoryWire(mockOpeningInventory()) : mockOpeningInventory();
      if (args.schema.properties.actorStates) { const value = matchingOpeningState(args); return groundedFixtureState({ ...value,
        actorStates: value.actorStates.map(actor => ({ ...actor, verdict: 'contradicts', position: 'No actor appears in the visible empty room.', facing: 'No visible face or torso belongs to the required actor.', pose: 'No required actor is visible beside the furniture.', hands: 'No actor or hands appear in the empty candidate.' })),
        }, args.schema); }
      assert.ok(args.schema.properties.passed, 'All source observations are current cache-bound facts, not newly shortened captions.');
      return calls.filter(call => call.schema.properties.passed).length === 1 ? { passed: true, description: 'The empty mocked candidate has no visible person.', issues: [], repairPrompt: '' }
        : { passed: false, description: 'The empty mocked candidate contains zero figures, but the opening requires the Young Man.', issues: [{ code: 'cast-count', message: 'The required character is absent from the candidate.' }], repairPrompt: 'Show the one required Young Man in the complete exact opening state.' };
    } } });
  const result = await inspector.inspect({ project, task, source: { id: 'mock_candidate', environmentId: project.environmentId }, references: artifacts });
  assert.equal(result.passed, false); assert.deepEqual(result.issues.map(issue => issue.code), ['cast-count', 'state']);
  const comparisons = calls.filter(call => call.schema.properties.passed); assert.equal(comparisons.length, 2); assert.equal(calls.length, 6);
  assert.equal(calls.filter(call => call.schema.properties.subjectCount).length, 1);
  const raw = comparisons.map(call => JSON.parse(call.messages[1].content[0].text)), decoded = raw.map(unpackInspection);
  for (let index = 0; index < raw.length; index++) {
    assert.ok(raw[index].sharedFacts); assert.ok(raw[index].desiredMaterial.prompt.textParts);
    assert.equal(decoded[index].desiredMaterial.prompt, task.prompt);
    assert.deepEqual(decoded[index].desiredMaterial.shotOpening.state, project.plan.shots[0].continuity.start);
    assert.deepEqual(decoded[index].desiredMaterial.shotOpening.geometry.props, project.story.continuity.groups[0].props);
    assert.equal(decoded[index].factualReferenceObservations[0].description, project.referenceAnalysis[0].description);
    assert.deepEqual(decoded[index].factualReferenceObservations[0].uncertainties, project.referenceAnalysis[0].uncertainties);
    assert.deepEqual(decoded[index].factualReferenceObservations.slice(1).map(item => item.description), artifacts.map(item => item.inspection.description));
    assert.match(comparisons[index].messages[0].content, /including all original whitespace/);
    assert.match(comparisons[index].messages[0].content, /Nothing was summarized or removed/);
  }
  assert.match(decoded[1].correction, /0 living figures but requires 1/);
  const { correction, ...withoutCorrection } = decoded[1]; assert.deepEqual(withoutCorrection, decoded[0]);
  assert.deepEqual({ project, task }, before);
});

async function sceneCoverageOpening() {
  const f = await fixture(), shot = automaticStateOpening(f);
  shot.camera = { shotSize: 'wide', angle: 'eye-level', movement: 'static', focusEntityId: 'max' };
  shot.startState = 'The person stands at the room center facing forward, with a neutral expression and both hands at the sides. The rug is on the floor, curtains on the left and mirror on the right.';
  shot.action = 'The person remains at the room center, facing forward with a neutral expression and hands at the sides.';
  shot.continuity.start.actors[0] = { id: 'max', position: 'Room center', facing: 'Front', travel: 'Stationary', pose: 'Neutral expression with hands at the sides' };
  const definitions = [
    { id: 'mirror', description: 'A gold-framed mirror on the right wall', initialState: { exists: true, location: 'Right wall', ownerId: '', visibility: 'visible' } },
    { id: 'rug', description: 'A patterned rug on the floor center', initialState: { exists: true, location: 'Floor center', ownerId: '', visibility: 'visible' } },
    { id: 'curtains', description: 'Dark blue curtains along the left wall', initialState: { exists: true, location: 'Left wall', ownerId: '', visibility: 'visible' } },
  ];
  f.project.story.continuity.groups[0].props = structuredClone(definitions);
  shot.continuity.start.props = definitions.map(prop => ({ id: prop.id, ...prop.initialState }));
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  f.castProvider(() => ({ ...candidateCast(1, 0), description: 'One person stands facing forward with both hands visible at the sides.', framing: 'full-body' }));
  f.provider(passed);
  return f;
}

const completeSceneFacts = 'The person stands in the middle of the room, facing the viewer with a neutral expression. Both hands are visible hanging at the sides of the body. A patterned rug lies on the floor under the person. Dark blue curtains hang along the left wall and behind the person. A large gold-framed mirror hangs on the right wall; its surface shows the same curtain folds. No visible hand touches the mirror, rug or curtains. The foreground floor is open and no additional living figure is visible.';
const matchingSceneState = () => ({
  actorStates: [{ id: 'max', verdict: 'matches', position: 'The person stands in the middle of the room.', facing: 'The person faces the viewer.',
    pose: 'The person stands with a neutral expression.', hands: 'Both visible hands hang at the sides of the body.' }],
  propStates: [
    { id: 'mirror', verdict: 'matches', evidence: 'The gold-framed right-wall mirror shows curtain folds and has no visible holder.' },
    { id: 'rug', verdict: 'matches', evidence: 'The patterned rug lies on the floor under the person, without visible contact.' },
    { id: 'curtains', verdict: 'matches', evidence: 'Dark blue curtains hang along the left wall and behind the person, without visible contact.' },
  ] });

test('opening blind coverage retains body, floor and left/right evidence beyond a pair caption before text-only semantic comparison', async () => {
  const f = await sceneCoverageOpening(), before = structuredClone(f.project);
  assert.ok(completeSceneFacts.length > 350 && completeSceneFacts.length <= 700);
  f.blindProvider(args => {
    assert.equal(args.schema.properties.facts.maxLength, 700);
    assert.equal(args.maxTokens, 700);
    assert.match(args.messages[0].content, /Sweep the complete picture/);
    assert.match(args.messages[0].content, /floor and foreground\/background, left and right/);
    assert.match(args.messages[0].content, /without a plan, source, reference or expected state/);
    const parts = args.messages[1].content;
    assert.deepEqual(JSON.parse(parts[0].text), { scope: 'blind-direct-images', frames: [{ label: 'CANDIDATE', time: 0 }] });
    assert.equal(parts.filter(part => part.type === 'image_url').length, 1);
    return blindFrame({ framing: 'full-body', facts: completeSceneFacts });
  });
  f.stateProvider(args => {
    const data = requestData(args);
    assert.equal(data.observation.facts, completeSceneFacts);
    assert.deepEqual(data.currentOpening.start, before.plan.shots[0].continuity.start);
    assert.equal(args.messages[1].content.filter(part => part.type === 'image_url').length, 0);
    assert.match(args.messages[0].content, /physical meaning and spatial relationships rather than identical wording/);
    assert.match(args.messages[0].content, /contradiction cites a concrete incompatible observed fact/);
    return matchingSceneState();
  });
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, true);
  assert.deepEqual(result.openingStateGate.actorStates, matchingSceneState().actorStates);
  assert.equal(result.openingStateGate.observation.frames[0].facts, completeSceneFacts);
  assert.equal(blindChecks(f).length, 1); assert.equal(stateChecks(f).length, 1); assert.equal(comparisons(f).length, 1); assert.equal(inspectionCalls(f).length, 5);
  assert.deepEqual(f.project, before);
});

test('an unmentioned rug and genuinely uncertain framed surface stay unverifiable even when the direct comparator passes', async () => {
  const f = await sceneCoverageOpening(), facts = 'The person stands in the middle of the room facing the viewer with a neutral expression, with both hands visible at the sides. Dark blue curtains hang along the left wall. The gold-framed surface on the right wall is dark; whether it reflects the curtains or depicts them is uncertain.';
  f.blindProvider(() => blindFrame({ framing: 'full-body', facts }));
  f.stateProvider(args => {
    const data = requestData(args);
    assert.equal(data.observation.facts, facts);
    assert.match(args.messages[0].content, /Unmentioned or uncertain required facts are unverifiable, not observed absence or an opposite state/);
    const value = matchingSceneState();
    value.propStates[0] = { id: 'mirror', verdict: 'unverifiable', evidence: 'The right-wall surface is visibly framed, but reflection versus depicted curtain folds is uncertain.' };
    value.propStates[1] = { id: 'rug', verdict: 'unverifiable', evidence: 'The frozen observation does not describe the floor rug; it reports no observed absence either.' };
    return value;
  });
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, false); assert.equal(result.openingStateGate.expectedMatch, false);
  assert.deepEqual(result.issues.map(issue => issue.code), ['props', 'uncertain']);
  assert.ok(result.openingStateGate.actorStates.every(actor => actor.verdict === 'matches'));
  assert.deepEqual(result.openingStateGate.propStates.slice(0, 2).map(prop => prop.verdict), ['unverifiable', 'unverifiable']);
  assert.equal(result.openingStateGate.observation.frames[0].facts, facts);
  assert.equal(result.openingStateGate.comparisonDescription, passed().description);
  assert.equal(blindChecks(f).length, 1); assert.equal(stateChecks(f).length, 2); assert.equal(comparisons(f).length, 1);
  assert.equal(result.openingStateGate.clarification.status, 'unresolved');
});

test('opening scene observation opt-in expands only one still while default single and paired use complete typed short facts', async () => {
  const f = await fixture(), url = 'data:image/png;base64,' + f.buffers.candidate.toString('base64'), model = f.state.models[0], calls = [];
  const runtime = { async generate(args) {
    calls.push(args);
    if (args.schema.properties.first) return directorTypedPairFixture({ first: blindFrame(), last: blindFrame(), framingChange: 'unchanged', evidence: 'The same subject and framing remain visible in both actual frames.' });
    return args.schema.properties.facts.type === 'object' ? directorTypedBlindFrameFixture(blindFrame({ framing: 'full-body', facts: 'The person stands with visible hands at the sides.' })) : blindFrame({ framing: 'full-body', facts: completeSceneFacts });
  } };
  const single = [{ dataUrl: url, label: 'CANDIDATE', time: 0 }];
  await inspectDirectorBlindFrames({ runtime, model, frames: single });
  await inspectDirectorBlindFrames({ runtime, model, frames: single, openingScene: true });
  await inspectDirectorBlindFrames({ runtime, model, frames: [{ dataUrl: url, label: 'C1', time: 0 }, { dataUrl: url, label: 'C2', time: 1 }] });
  assert.equal(calls.length, 3);
  assert.equal(calls[0].schema.properties.facts.type, 'object');
  for (const fact of Object.values(calls[0].schema.properties.facts.properties)) assert.equal(fact.maxLength, 110);
  assert.equal(calls[1].schema.properties.facts.maxLength, 700);
  assert.equal(calls[2].schema.properties.first.properties.facts.type, 'object');
  assert.deepEqual(calls[2].schema.properties.first.properties.facts, calls[2].schema.properties.last.properties.facts);
  assert.equal(directorBlindFrameReservation()[0].facts.length, 332);
  assert.equal(directorBlindFrameReservation({ openingScene: true })[0].facts.length, 700);
  assert.equal(directorBlindFrameReservation({ count: 2 }).every(frame => frame.facts.length === 332), true);
  assert.throws(() => directorBlindFrameReservation({ count: 2, openingScene: true }), { code: 'director_take_boundary_source_invalid' });
});

test('a runtime ignoring the opening observation bound cannot truncate evidence or publish a verdict after its bounded format retry', async () => {
  const f = await fixture(), facts = 'The visible person stands with both hands at the sides beside the patterned floor rug. '.repeat(10);
  assert.ok(facts.length > 700);
  let calls = 0;
  const runtime = { async generate(args) {
    calls++;
    assert.equal(args.schema.properties.facts.maxLength, 700);
    const pattern = new RegExp(args.schema.properties.facts.pattern);
    assert.equal(pattern.test('Aaa' + 'X'.repeat(697)), true);
    assert.equal(pattern.test('Aaa' + 'X'.repeat(698)), false);
    return blindFrame({ framing: 'full-body', facts });
  } };
  await assert.rejects(inspectDirectorBlindFrames({ runtime, model: f.state.models[0], openingScene: true,
    frames: [{ dataUrl: 'data:image/png;base64,' + f.buffers.candidate.toString('base64'), label: 'CANDIDATE', time: 0 }] }), error => {
    assert.equal(error.code, 'director_take_boundary_invalid');
    assert.equal(error.boundaryInspectionAttempts.length, 2);
    assert.ok(error.boundaryInspectionAttempts.every(attempt => attempt.raw.facts === facts && attempt.error));
    return true;
  });
  assert.equal(calls, 2);
});

const visibleInventory = () => ({ items: [
  { category: 'living-figure', kind: 'small golden dog', region: 'lower center', visibility: 'visible', facts: 'The dog sits upright on the wooden support, with forepaws resting on its top.' },
  { category: 'head-or-body-clothing', kind: 'knitted cap', region: 'dog head', visibility: 'visible', facts: 'A distinct knitted cap covers the top of the head between the ears.' },
  { category: 'head-or-body-clothing', kind: 'patterned coat', region: 'dog torso', visibility: 'visible', facts: 'A patterned coat covers the torso and has openings around the forelegs.' },
  { category: 'support-or-contact-object', kind: 'wooden sled', region: 'under dog', visibility: 'visible', facts: 'The wooden sled supports the seated dog and rests on visible snow.' },
], limitations: 'Hidden garment surfaces cannot be established.' });
function omittedClothingOpening(f) {
  const shot = sourceStagedDogOpening(f, 'Max the golden dog sits on a wooden sled, wearing a knitted cap and patterned coat.');
  for (const [id, description, location] of [['cap', 'Knitted cap', 'on the head'], ['coat', 'Patterned coat', 'covering the torso']]) {
    shot.continuity.start.props.push({ id, exists: true, location, ownerId: 'max', visibility: 'visible' });
    f.project.story.continuity.groups[0].props.push({ id, description, initialState: structuredClone(shot.continuity.start.props.at(-1)) });
  }
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  f.blindProvider(() => blindFrame({ framing: 'full-body', facts: 'The dog sits on a wooden sled and appears to wear a patterned bandana around its neck. Snowy hills fill the background.' }));
  const initial = { actorStates: [{ id: 'max', verdict: 'matches', position: 'Seated on the sled.', facing: 'Facing the viewer.', pose: 'Sitting upright.', hands: 'Forepaws visibly rest on the sled.' }],
    propStates: [{ id: 'sled', verdict: 'matches', evidence: 'The sled supports the seated dog on the snow.' },
      { id: 'cap', verdict: 'contradicts', evidence: 'The caption describes a neck bandana rather than a cap.' },
      { id: 'coat', verdict: 'unverifiable', evidence: 'The caption does not separately establish a torso coat.' }] };
  f.stateProvider(() => structuredClone(initial));
  compileSourceFixturePicture(f, shot);
  return { shot, initial };
}

test('an independent visible inventory resolves a caption omission without copying expected source, references or an informed pass into perception', async () => {
  const f = await fixture(), { shot } = omittedClothingOpening(f);
  const inventory = { items: [...mockOpeningInventory().items.slice(0, 2), ...visibleInventory().items], limitations: visibleInventory().limitations };
  f.project.ai = { reviewModelId: 'selected-reviewer' };
  f.state.models.push({ id: 'selected-reviewer', name: 'Selected screenplay reviewer', installed: true, available: true, provider: 'managed', context: 8192 });
  f.inventoryProvider(args => {
    const parts = args.messages[1].content;
    assert.deepEqual(JSON.parse(parts[0].text), { image: 'CANDIDATE ONLY', scope: 'independent-opening-inventory' });
    assert.equal(parts.filter(part => part.type === 'image_url').length, 1);
    assert.equal(parts[1].image_url.url, inspectionCalls(f)[0].messages[1].content[1].image_url.url);
    const text = args.messages[0].content + parts[0].text + JSON.stringify(args.schema);
    for (const expected of [shot.action, 'Max', 'requiredCastCount', 'knitted cap', 'patterned coat', 'propDefinitions'])
      assert.equal(text.includes(expected), false, 'Independent observation has no expected content: ' + expected);
    return structuredClone(inventory);
  });
  f.clarificationProvider(() => { throw Error('Source-grounded observations cannot start a same-pixel verdict clarification.'); });
  f.stateProvider(() => ({ actorStates: [{ id: 'max', evidence: inventory.items[2].facts, inventoryItemIndices: [2] }], propStates: [
    { id: 'sled', evidence: inventory.items[5].facts, inventoryItemIndices: [5] },
    { id: 'cap', evidence: inventory.items[3].facts, inventoryItemIndices: [3] },
    { id: 'coat', evidence: inventory.items[4].facts, inventoryItemIndices: [4] },
  ] }));
  f.intentProvider(args => {
    const data = requestData(args), observed = unpackDirectorNarrativePlanFacts(data.observedEvidence);
    const authority = directorOpeningRequirementContext(f.project, shot);
    assert.deepEqual(data.sourceAuthority, { sourcePassage: authority.sourcePassage, currentAction: shot.action, humanDirections: authority.humanDirections });
    assert.equal(data.target, undefined); assert.equal(data.sourceAuthority.firstPicture, undefined);
    assert.deepEqual(observed.inventory, inventory);
    assert.equal(observed.frame.facts, 'The dog sits on a wooden sled and appears to wear a patterned bandana around its neck. Snowy hills fill the background.');
    return { passed: true, reason: 'The independently observed head cap and torso coat establish the complete source first instant despite the incomplete caption.', neededChanges: [] };
  });
  const before = structuredClone(f.project), result = await f.inspector.inspect(f), gate = result.openingStateGate;
  assert.equal(inspectionCalls(f).length, 6); assert.equal(intentChecks(f).length, 1); assert.equal(comparisons(f).length, 1); assert.equal(stateChecks(f).length, 1);
  assert.equal(blindChecks(f).length, 1); assert.equal(gate.clarification, undefined);
  assert.equal(intentChecks(f)[0].modelId, f.project.analysisModelId);
  assert.ok(stateChecks(f).every(call => call.modelId === f.project.analysisModelId && call.messages[1].content.filter(part => part.type === 'image_url').length === 1));
  assert.equal(gate.intentReview.input.originalInspection.openingStateGate.expectedMatch, false);
  assert.equal(gate.intentReview.input.originalInspection.passed, true);
  assert.equal(gate.intentReview.input.target.currentAction, shot.action);
  assert.deepEqual(gate.intentReview.input.target.firstPicture, shot.timeline.firstPicture);
  assert.deepEqual(gate.intentReview.input.target.humanDirections, directorOpeningRequirementContext(f.project, shot).humanDirections);
  assert.equal(result.passed, true); assert.equal(gate.expectedMatch, true); assert.equal(gate.intentReview.passed, true);
  for (const row of [...gate.actorStates, ...gate.propStates, ...gate.sceneStates]) { assert.equal(row.verdict, 'observed'); assert.equal(row.reason, undefined); }
  assert.deepEqual(gate.evidenceBindings.cap.observedFacts, [inventory.items[3]]);
  assert.deepEqual(gate.evidenceBindings.coat.observedFacts, [inventory.items[4]]);
  assert.equal(gate.acceptedOpeningEvidence.observation.facts, gate.observation.frames[0].facts);
  assert.deepEqual(f.project, before);
  const artifact = { kind: 'opening', shotId: shot.id, sourceId: result.sourceId, fingerprint: 'task', inspection: { ...result, taskFingerprint: 'task' } };
  assert.deepEqual(directorApprovedOpeningEvidence(f.project, shot, artifact), gate.acceptedOpeningEvidence);
  const stale = structuredClone(artifact); stale.inspection.sourceHash = '0'.repeat(64);
  assert.equal(directorApprovedOpeningEvidence(f.project, shot, stale), null);
});

test('missing, occluded and conflicting independent object evidence remains unapproved after independent source intent review', async () => {
  for (const visibility of ['not-visible', 'occluded', 'uncertain']) {
    const f = await fixture(); omittedClothingOpening(f);
    const inventory = { items: [...mockOpeningInventory().items.slice(0, 3), { category: 'head-or-body-clothing', kind: 'neck cloth', region: 'neck and torso', visibility,
      facts: 'The inspected region does not establish separate head or torso clothing.' }], limitations: 'The original cap and coat question remains unresolved.' };
    f.inventoryProvider(() => structuredClone(inventory));
    f.clarificationProvider(() => { throw Error('No source-grounded clarification call is permitted.'); });
    rejectIntent(f, 'The frozen independent object observations do not establish the required visible cap and coat.');
    const result = await f.inspector.inspect(f), gate = result.openingStateGate;
    assert.equal(result.passed, false, visibility); assert.equal(gate.expectedMatch, false);
    assert.equal(gate.clarification, undefined); assert.equal(gate.acceptedOpeningEvidence, undefined);
    assert.deepEqual(gate.independentCandidateInventory, inventory); assert.equal(inspectionCalls(f).length, 8); assert.equal(intentChecks(f).length, 2); assert.equal(intentClarificationChecks(f).length, 1);
    assert.ok(result.issues.some(issue => issue.code === 'state'));
    assert.equal(gate.intentReview.input.originalInspection.passed, true, 'An optimistic material comparison cannot override the independent negative intent.');
    assert.equal(gate.intentReview.passed, false); assert.equal(gate.propStates.every(row => row.verdict === 'observed'), true);
  }
});

test('empty observation citations do not waive source requirements and invalid coordinates retain both rejected raw attempts', async () => {
  const missing = await fixture(); omittedClothingOpening(missing);
  missing.stateProvider(args => { const value = matchingOpeningState(args); value.propStates.forEach(row => { row.inventoryItemIndices = []; }); return value; });
  rejectIntent(missing, 'The complete frozen source requires clothing that the independent observations cannot establish.');
  const result = await missing.inspector.inspect(missing);
  assert.equal(result.passed, false); assert.equal(result.openingStateGate.expectedMatch, false);
  assert.equal(result.openingStateGate.acceptedOpeningEvidence, undefined); assert.equal(result.openingStateGate.clarification, undefined);
  assert.equal(intentChecks(missing).length, 2); assert.equal(intentClarificationChecks(missing).length, 1);
  assert.ok(result.openingStateGate.propStates.every(row => row.verdict === 'observed'));
  assert.ok(Object.values(result.openingStateGate.evidenceBindings).filter(binding => binding.inventoryItemIndices.length === 0).length);
  for (const indices of [[99], [0, 0]]) {
    const f = await fixture(); omittedClothingOpening(f);
    f.stateProvider(args => { const value = matchingOpeningState(args); value.propStates.forEach(row => { row.inventoryItemIndices = structuredClone(indices); }); return value; });
    const failed = await f.inspector.inspect(f), judgment = assertUnresolvedOpening(failed, f);
    assert.equal(intentChecks(f).length, 0, 'Malformed observations do not reach an independent semantic approval.');
    assert.equal(failed.openingStateGate.clarification, undefined);
    assert.ok(judgment.attempts.every(attempt => attempt.output.propStates.every(row => JSON.stringify(row.inventoryItemIndices) === JSON.stringify(indices))));
    assert.equal(judgment.informedComparison.normalizedResult.passed, true, 'An optimistic comparator cannot turn invalid transport into approval.');
  }
});

test('one explicitly indexed primary inventory binds source reflection evidence without duplicate clarification coordinates', async () => {
  const f = await fixture(), shot = emptySceneOpening(f);
  const reflection = { id: 'reflection', exists: true, location: 'on the lake surface', ownerId: '', visibility: 'visible' };
  shot.continuity.start.props = [reflection];
  f.project.story.continuity.groups[0].props = [{ id: reflection.id, description: 'Visible reflection of the luminous sky on the water', initialState: structuredClone(reflection) }];
  shot.continuity.stateDigest = directorContinuityStateDigest(shot); compileSourceFixturePicture(f, shot);
  const inventory = { items: [
    { category: 'scene-setting', kind: 'lake and wooded shore', region: 'whole frame', visibility: 'visible', facts: 'A lake lies between wooded shores beneath the dark sky.' },
    { category: 'image-appearance', kind: 'blue and gold light', region: 'whole frame', visibility: 'visible', facts: 'Blue and gold light forms the image appearance.' },
    { category: 'living-figure', kind: 'person', region: 'whole frame', visibility: 'not-visible', facts: 'No living figure is visible in the inspected image.' },
    { category: 'other-object', kind: 'lake', region: 'lower frame', visibility: 'visible', facts: 'Calm water spans the lower frame.' },
    { category: 'other-object', kind: 'shore', region: 'middle frame', visibility: 'visible', facts: 'A distant shore separates water and sky.' },
    { category: 'other-object', kind: 'left trees', region: 'left frame', visibility: 'visible', facts: 'Trees form a dark edge on the left.' },
    { category: 'other-object', kind: 'right trees', region: 'right frame', visibility: 'visible', facts: 'Trees form a dark edge on the right.' },
    { category: 'other-object', kind: 'water reflection', region: 'water surface', visibility: 'visible', facts: 'Distinct elongated gold and blue reflections of the sky lie on the water.' },
  ], limitations: 'No living figures or garments are visible.' };
  const inventoryBefore = structuredClone(inventory), projectBefore = structuredClone(f.project);
  f.inventoryProvider(() => inventory);
  f.rawStateProvider(args => {
    const payload = requestData(args);
    assert.deepEqual(payload.independentCandidateInventory.items, inventory.items.map((item, index) => ({ index, ...item })));
    const schema = args.schema.properties.propStates.items;
    assert.equal(schema.properties.clarificationItemIndices, undefined); assert.equal(schema.properties.verdict, undefined); assert.equal(schema.properties.reason, undefined);
    assert.equal(schema.properties.inventoryItemIndices.items.maximum, 7);
    return { actorStates: [], propStates: [{ id: reflection.id, evidence: inventory.items[7].facts, inventoryItemIndices: [7] }],
      sceneStates: [{ aspect: 'setting', inventoryItemIndices: [0] }, { aspect: 'appearance', inventoryItemIndices: [1] }] };
  });
  const result = await f.inspector.inspect(f), gate = result.openingStateGate;
  assert.equal(result.passed, true); assert.equal(gate.clarification, undefined); assert.equal(inspectionCalls(f).length, 6); assert.equal(intentChecks(f).length, 1);
  assert.equal(gate.propStates[0].verdict, 'observed'); assert.equal(gate.propStates[0].reason, undefined);
  assert.deepEqual(gate.evidenceBindings.reflection.inventoryItemIndices, [7]);
  assert.deepEqual(gate.evidenceBindings.reflection.observedFacts, [inventory.items[7]]);
  assert.deepEqual(gate.independentCandidateInventory, inventoryBefore); assert.deepEqual(inventory, inventoryBefore); assert.deepEqual(f.project, projectBefore);
  assert.equal(gate.intentReview.input.originalInspection.openingStateGate.expectedMatch, false);
  const artifact = { kind: 'opening', shotId: shot.id, sourceId: result.sourceId, fingerprint: 'reflection-task', inspection: { ...result, taskFingerprint: 'reflection-task' } };
  assert.deepEqual(directorApprovedOpeningEvidence(f.project, shot, artifact), gate.acceptedOpeningEvidence);
});

test('clarification is limited to a genuine gate/pixel disagreement and never bypasses identity failure, manual ownership or strict physical state', async () => {
  for (const scenario of ['informed-negative', 'gate-positive', 'manual-prompt']) {
    const f = await fixture(), { shot, initial } = omittedClothingOpening(f);
    if (scenario === 'informed-negative') f.provider(() => ({ passed: false, description: 'The candidate has a different face.', issues: [{ code: 'identity', message: 'The canonical identity is contradicted.' }], repairPrompt: 'Preserve the canonical visible face.' }));
    if (scenario === 'gate-positive') f.stateProvider(() => ({ actorStates: initial.actorStates, propStates: initial.propStates.map(row => ({ ...row, verdict: 'matches' })) }));
    if (scenario === 'manual-prompt') shot.prompt += ' Exact human-authored whole-shot physical direction.';
    const result = await f.inspector.inspect(f);
    assert.equal(f.calls.some(call => call.schema.properties.items && JSON.parse(call.messages[1].content[0].text).scope === 'independent-visible-inventory'), false, scenario);
    assert.equal(result.openingStateGate?.clarification, undefined);
    if (scenario === 'informed-negative') { assert.equal(result.passed, false); assert.ok(result.issues.some(issue => issue.code === 'identity')); }
    else assert.equal(result.passed, true);
    if (scenario === 'manual-prompt') assert.equal(stateChecks(f).length, 0);
  }
  const strict = await fixture(), shot = automaticStateOpening(strict), before = structuredClone(strict.project);
  strict.stateProvider(unknownOpeningHands); strict.clarificationProvider(() => ({ items: [{ category: 'living-figure', kind: 'standing figure', region: 'near gate', visibility: 'visible', facts: 'The hands remain occluded behind the torso; their required position is not visible.' }], limitations: 'Hidden hands cannot be inferred.' }));
  const result = await strict.inspector.inspect(strict);
  assert.equal(result.openingStateGate.authority.requirementPolicy.mode, 'planned-contract-required');
  assert.equal(result.passed, false); assert.equal(result.openingStateGate.actorStates[0].verdict, 'unverifiable');
  assert.deepEqual(result.openingStateGate.authority.start, shot.continuity.start); assert.deepEqual(strict.project, before);
});

test('candidate replacement or cancellation during independent intent review cannot publish source approval', async () => {
  const changed = await fixture(); omittedClothingOpening(changed);
  changed.provider(() => { changed.buffers.candidate = Buffer.from(changed.buffers.original); return passed(); });
  await assert.rejects(changed.inspector.inspect(changed), error => error.code === 'director_material_inspection_source_changed');
  assert.equal(changed.calls.some(call => call.schema.properties.items && requestData(call).scope === 'independent-visible-inventory'), false);
  const canceled = await fixture(), controller = new AbortController(); omittedClothingOpening(canceled);
  const raw = { passed: true, reason: 'The frozen synthetic observations support the source.', neededChanges: [] };
  canceled.intentProvider(() => { controller.abort(); return structuredClone(raw); });
  await assert.rejects(canceled.inspector.inspect({ ...canceled, signal: controller.signal }), error => {
    assert.equal(error.name, 'AbortError'); assert.equal(error.inspectionDiagnostics.openingStateGate.expectedMatch, false);
    assert.equal(error.inspectionDiagnostics.openingStateGate.acceptedOpeningEvidence, undefined);
    assert.equal(error.inspectionDiagnostics.calls.at(-1).phase, 'opening-intent-review'); return true;
  });
  assert.equal(intentChecks(canceled).length, 1); assert.equal(inspectionCalls(canceled).length, 6);
  const after = await fixture(); omittedClothingOpening(after);
  after.intentProvider(() => { after.buffers.candidate = Buffer.from(after.buffers.original); return structuredClone(raw); });
  await assert.rejects(after.inspector.inspect(after), { code: 'director_material_inspection_source_changed' });
  assert.equal(intentChecks(after).length, 1); assert.equal(inspectionCalls(after).length, 6);
});

test('candidate-only inventory is bounded, factual and genuinely empty/unknown without expected-object fabrication', () => {
  const inventory = visibleInventory(); assert.deepEqual(normalizeDirectorOpeningClarification(inventory), inventory);
  const punctuation = structuredClone(inventory); punctuation.items[0].facts = 'The figure\u2019s forepaws rest on the support\u2014visible contact.';
  assert.deepEqual(normalizeDirectorOpeningClarification(punctuation), punctuation, 'Printable typographic punctuation is retained, not rejected or rewritten.');
  assert.deepEqual(normalizeDirectorOpeningClarification({ items: [], limitations: 'The empty visible frame contains no identifiable objects.' }),
    { items: [], limitations: 'The empty visible frame contains no identifiable objects.' });
  assert.equal(directorOpeningClarificationSchema.properties.items.maxItems, 8);
  const messages = directorOpeningClarificationMessages('data:image/jpeg;base64,AA==');
  assert.equal(messages[1].content.filter(part => part.type === 'image_url').length, 1);
  for (const edit of [v => { v.passed = true; }, v => { v.items[0].visibility = 'as-required'; }, v => { v.items[0].facts = 'X'.repeat(161); },
    v => { v.items[0].facts = '관측하지 않은 조건'; }, v => { v.items[0].facts = '\nUnexpected control'; }, v => { v.items = Array(9).fill(v.items[0]); },
    v => { v.items[0].kind = ''; }, v => { delete v.limitations; }]) {
    const invalid = structuredClone(inventory); edit(invalid);
    assert.throws(() => normalizeDirectorOpeningClarification(invalid), { code: 'director_material_opening_clarification_invalid' });
  }
});

test('malformed primary perception retains both bounded raw attempts without inventing inventory or source approval', async () => {
  const f = await fixture(); omittedClothingOpening(f);
  const malformed = mockOpeningInventory(); malformed.items[2].visibility = 'as-required';
  const raw = primaryInventoryWire(malformed); f.inventoryProvider(() => structuredClone(malformed));
  await assert.rejects(f.inspector.inspect(f), error => {
    assert.equal(error.code, 'director_material_opening_inventory_invalid');
    assert.equal(error.inspectionDiagnostics.openingStateGate, undefined);
    const attempts = error.inspectionDiagnostics.calls.filter(call => call.phase === 'opening-independent-inventory');
    assert.equal(attempts.length, 2);
    assert.ok(attempts.every(attempt => attempt.status === 'rejected'));
    assert.deepEqual(attempts.map(attempt => attempt.output), [raw, raw]); return true;
  });
  assert.equal(inspectionCalls(f).length, 4); assert.equal(stateChecks(f).length, 0); assert.equal(intentChecks(f).length, 0); assert.equal(comparisons(f).length, 0);
});

function emptySceneOpening(f) {
  const shot = sourceInitialPoseOpening(f, 'A broad lake reflects a luminous night sky over a wooded shore.');
  shot.characterIds = []; shot.continuity.start.actors = []; shot.continuity.start.props = [];
  shot.camera = { shotSize: 'wide', angle: 'eye-level', movement: 'static', focusEntityId: 'yard', frameCast: { startIds: [], endIds: [] } };
  f.project.story.continuity.groups[0].props = []; f.project.story.locations[0].description = shot.action;
  shot.startState = 'The lake and wooded shore are empty of living figures.';
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  compileSourceFixturePicture(f, shot);
  f.castProvider(() => ({ ...candidateCast(0, 0), framing: 'no-subject' }));
  f.blindProvider(() => ({ subjectCount: 0, framing: 'no-subject', bodyRegions: Object.fromEntries(['head', 'shoulders', 'torso', 'hands', 'hips', 'legs', 'feet'].map(key => [key, 'no-subject'])),
    facts: 'A flat page has dense pale lettering. No physical landscape or objects can be established.' }));
  f.stateProvider(() => ({ actorStates: [], propStates: [] }));
  return shot;
}

test('a truthful candidate-only scene defeats an optimistic source-aware comparison even with zero actors and zero props', async () => {
  const f = await fixture(), shot = emptySceneOpening(f), before = structuredClone(f.project);
  const inventory = { items: [
    { category: 'scene-setting', kind: 'flat written page', region: 'whole frame', visibility: 'visible', facts: 'Rows of dense lettering occupy a flat field; no depicted physical environment is discernible.' },
    { category: 'image-appearance', kind: 'high contrast graphic', region: 'whole frame', visibility: 'visible', facts: 'Pale narrow glyphs contrast with an almost uniform dark field.' },
  ], limitations: 'The lettering does not establish depicted scenery.' };
  f.inventoryProvider(args => {
    const packet = requestData(args);
    assert.deepEqual(packet, { image: 'CANDIDATE ONLY', scope: 'independent-opening-inventory' });
    assert.equal(args.messages[1].content.filter(part => part.type === 'image_url').length, 1);
    for (const target of [shot.action, shot.startState, 'requiredScene', 'sourcePassage', 'canonical']) assert.equal(JSON.stringify(args.messages).includes(target), false);
    return inventory;
  });
  f.stateProvider(args => {
    const input = requestData(args);
    assert.deepEqual(input.independentCandidateInventory, { ...inventory, items: inventory.items.map((item, index) => ({ index, ...item })) });
    assert.equal(input.currentOpening.sourcePassage.sourceText.trim(), shot.action);
    return { actorStates: [], propStates: [], sceneStates: [
      { aspect: 'setting', verdict: 'contradicts', reason: 'The observed flat written field does not depict the required physical lake and shore.', inventoryItemIndices: [0] },
      { aspect: 'appearance', verdict: 'contradicts', reason: 'The observed glyph graphic does not establish the required luminous natural scene.', inventoryItemIndices: [1] },
    ] };
  });
  f.provider(() => ({ passed: true, description: 'The required lake, trees and sky are described as visible.', issues: [], repairPrompt: '' }));
  rejectIntent(f);
  const result = await f.inspector.inspect(f), gate = result.openingStateGate;
  assert.equal(result.passed, false); assert.equal(gate.expectedMatch, false); assert.equal(gate.acceptedOpeningEvidence, undefined);
  assert.deepEqual(gate.actorStates, []); assert.deepEqual(gate.propStates, []);
  assert.deepEqual(gate.sceneStates.map(row => row.evidence), inventory.items.map(row => row.facts), 'Observed evidence is copied from frozen pixels, never the required source or optimistic comparison.');
  assert.deepEqual(gate.independentCandidateInventory, inventory); assert.deepEqual(gate.evidenceBindings['scene:setting'].observedFacts, [inventory.items[0]]);
  assert.deepEqual(result.issues.map(row => row.code), ['state']);
  assert.equal(gate.clarification, undefined, 'A real scene mismatch is not reinterpreted from the optimistic comparison.');
  assert.equal(stateChecks(f).length, 1); assert.equal(comparisons(f).length, 1); assert.deepEqual(f.project, before);
});

test('source-grounded mappings preserve exact empty and cross-category observations while invalid indices remain unresolved', async () => {
  for (const support of ['empty-setting', 'object-from-appearance', 'out-of-range']) {
    const f = await fixture(); sourceStagedDogOpening(f); const before = structuredClone(f.project);
    f.stateProvider(args => {
      const value = groundedFixtureState(matchingOpeningState(args), args.schema);
      if (support === 'empty-setting') value.sceneStates[0].inventoryItemIndices = [];
      else value.propStates[0].inventoryItemIndices = support === 'out-of-range' ? [99] : [1];
      return value;
    });
    const result = await f.inspector.inspect(f), gate = result.openingStateGate;
    if (support === 'out-of-range') {
      const judgment = assertUnresolvedOpening(result, f);
      assert.ok(judgment.attempts.every(call => call.output.propStates[0].inventoryItemIndices[0] === 99));
      assert.equal(intentChecks(f).length, 0);
    } else {
      assert.equal(result.passed, true); assert.equal(gate.expectedMatch, true);
      const binding = gate.evidenceBindings[support === 'empty-setting' ? 'scene:setting' : 'sled'];
      assert.deepEqual(binding.inventoryItemIndices, support === 'empty-setting' ? [] : [1]);
      assert.deepEqual(binding.observedFacts, support === 'empty-setting' ? [] : [mockOpeningInventory().items[1]]);
      assert.equal(gate.sceneStates[0].verdict, 'observed'); assert.equal(gate.clarification, undefined);
      assert.equal(gate.intentReview.passed, true);
    }
    assert.deepEqual(f.project, before);
  }
});

test('opening judgment receives explicit immutable inventory coordinates including nonvisible items', async () => {
  const f = await fixture(); emptySceneOpening(f);
  const inventory = { items: [
    { category: 'scene-setting', kind: 'lake and shore', region: 'whole frame', visibility: 'visible', facts: 'A lake lies between tree-lined shores beneath the night sky.' },
    { category: 'image-appearance', kind: 'nocturnal image', region: 'whole frame', visibility: 'visible', facts: 'Dark blue water reflects a golden horizon and a starry indigo sky.' },
    { category: 'living-figure', kind: 'person', region: 'whole frame', visibility: 'not-visible', facts: 'No person is visible in the inspected image.' },
    { category: 'head-or-body-clothing', kind: 'garments', region: 'whole frame', visibility: 'not-visible', facts: 'No worn clothing is visible in this image.' },
    { category: 'other-object', kind: 'water', region: 'lower frame', visibility: 'visible', facts: 'The water visibly reflects the luminous horizon.' },
  ], limitations: '' };
  const before = structuredClone(inventory);
  f.inventoryProvider(() => inventory);
  f.stateProvider(args => {
    const indexed = requestData(args).independentCandidateInventory;
    assert.deepEqual(indexed.items.map(row => row.index), [0, 1, 2, 3, 4]);
    assert.deepEqual(indexed.items.map(({ index, ...row }) => row), inventory.items);
    assert.match(args.messages[0].content, /explicit zero-based indices/);
    return { actorStates: [], propStates: [], sceneStates: [
      { aspect: 'setting', verdict: 'matches', reason: 'The actual visible lake and shore match the required setting.', inventoryItemIndices: [0, 4] },
      { aspect: 'appearance', verdict: 'matches', reason: 'The directly observed indigo sky and gold reflection match the required image.', inventoryItemIndices: [1] },
    ] };
  });
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, true);
  assert.deepEqual(result.openingStateGate.independentCandidateInventory, before);
  assert.deepEqual(result.openingStateGate.evidenceBindings['scene:setting'].observedFacts, [before.items[0], before.items[4]]);
  assert.deepEqual(inventory, before);
});

test('one targeted same-image observation can correct an initial semantic omission without rewriting source or frozen facts', async () => {
  const f = await fixture(), source = 'The dog sits on a wooden sled in pink and gold evening light.';
  f.project.idea = 'Keep the complete source setup. 사용자 원문  그대로.';
  const shot = sourceStagedDogOpening(f, source);
  const before = structuredClone(f.project), facts = 'Pink light falls across the snow and gold light is visible on the dog and sled.';
  const first = { passed: false, reason: 'The initial caption does not establish the source pink and gold lighting.', neededChanges: ['Establish the source pink and gold light.'] };
  f.intentProvider(args => {
    assert.equal(args.modelId, f.project.analysisModelId); assert.equal(args.maxTokens, 2048); assert.equal(args.reasoningTokens, 1024);
    assert.equal(args.samplingProfile, 'grounded');
    assert.equal(args.messages[1].content.filter(part => part.type === 'image_url').length, requestData(args).observedEvidence.clarification ? 5 : 1);
    assert.equal(args.messages[1].content.find(part => part.type === 'image_url').image_url.url, stateChecks(f)[0].messages[1].content[1].image_url.url);
    const data = requestData(args);
    if (!data.observedEvidence.clarification) return structuredClone(first);
    assert.deepEqual(data.observedEvidence.clarification, { observations: [{ changeIndex: 0, facts }], limitations: 'The exact light source is outside the frame.', visualProof: data.observedEvidence.clarification.visualProof });
    assert.equal(data.observedEvidence.initialReview, undefined); assert.equal(data.observedEvidence.questions, undefined);
    return { passed: true, reason: 'The additional same-image facts establish the requested light in the existing image.', neededChanges: [] };
  });
  f.intentClarificationProvider(args => {
    const data = requestData(args), authority = directorOpeningRequirementContext(f.project, shot);
    assert.equal(data.sourceAuthority, undefined);
    assert.equal(JSON.stringify(data).includes(f.project.idea), false);
    assert.equal(data.falliblePriorIssue.reason, first.reason);
    assert.deepEqual(data.falliblePriorIssue.questions, [{ changeIndex: 0, assertion: first.neededChanges[0] }]);
    assert.equal(data.independentObservations.frame.facts, requestData(stateChecks(f)[0]).observation.facts);
    assert.deepEqual(data.independentObservations.inventory, mockOpeningInventory());
    assert.equal(args.modelId, f.project.analysisModelId); assert.equal(args.maxTokens, 640); assert.equal(args.samplingProfile, 'grounded');
    assert.equal(args.messages[1].content.filter(part => part.type === 'image_url').length, 5);
    assert.equal(args.messages[1].content[1].image_url.url, stateChecks(f)[0].messages[1].content[1].image_url.url);
    assert.match(args.messages[0].content, /disputed prior assertions only/);
    return { observations: [{ changeIndex: 0, facts }], limitations: 'The exact light source is outside the frame.' };
  });
  const result = await f.inspector.inspect(f), gate = result.openingStateGate, clarification = gate.intentClarification;
  assert.equal(result.passed, true); assert.equal(gate.expectedMatch, true);
  assert.equal(intentChecks(f).length, 2); assert.equal(intentClarificationChecks(f).length, 1); assert.equal(blindChecks(f).length, 1); assert.equal(stateChecks(f).length, 1); assert.equal(comparisons(f).length, 1);
  assert.equal(clarification.status, 'complete'); assert.equal(clarification.initialReview.passed, false);
  const actualImage = { sourceId: result.sourceId, sourceHash: result.sourceHash, visualInputFormat: 'direct' };
  assert.deepEqual(clarification.initialReview.input.binding.actualImage, actualImage);
  assert.deepEqual(gate.intentReview.input.binding.actualImage, { ...actualImage, detailProof: clarification.visualProof });
  assert.equal(clarification.initialReview.model.role, 'image-analyst'); assert.equal(gate.intentReview.model.id, f.project.analysisModelId);
  assert.equal(JSON.stringify(gate.intentReview).includes('data:image'), false, 'Bound receipts preserve image metadata, not the runtime-only image URL.');
  assert.equal(clarification.initialReview.reason, first.reason); assert.deepEqual(clarification.initialReview.neededChanges, first.neededChanges);
  assert.deepEqual(clarification.rawOutput, { observations: [{ changeIndex: 0, facts }], limitations: 'The exact light source is outside the frame.' });
  assert.deepEqual(clarification.initialReview.rawOutput, clarification.initialReview.attempts.at(-1).rawOutput);
  assert.equal(clarification.initialReview.rawOutput.comparison, first.reason);
  assert.deepEqual(gate.observation, clarification.initialReview.input.originalInspection.openingStateGate.observation);
  assert.deepEqual(gate.independentCandidateInventory, clarification.initialReview.input.originalInspection.openingStateGate.independentCandidateInventory);
  assert.deepEqual(gate.intentReview.input.originalInspection.openingStateGate.intentClarification, clarification);
  assert.equal(gate.intentReview.input.originalInspection.openingStateGate.intentReview, undefined);
  assert.deepEqual(f.project, before);
  const artifact = { kind: 'opening', shotId: shot.id, sourceId: result.sourceId, fingerprint: 'targeted-proof', inspection: { ...result, taskFingerprint: 'targeted-proof' } };
  assert.deepEqual(directorApprovedOpeningEvidence(f.project, shot, artifact), gate.acceptedOpeningEvidence);
  const stale = structuredClone(artifact); stale.inspection.openingStateGate.intentClarification.observations[0].facts += ' changed';
  assert.equal(directorApprovedOpeningEvidence(f.project, shot, stale), null);
});

test('targeted observation keeps a real mismatch negative after one fresh review and cannot loop or override material identity failure', async () => {
  for (const materialPassed of [true, false]) {
    const f = await fixture(); sourceStagedDogOpening(f);
    const initial = { passed: false, reason: 'The required source support is not established.', neededChanges: ['Establish the wooden support requested by the source.'] };
    f.intentProvider(args => requestData(args).observedEvidence.clarification && !materialPassed
      ? { passed: true, reason: 'The source setup is established by the targeted facts.', neededChanges: [] } : structuredClone(initial));
    if (!materialPassed) f.provider(() => ({ passed: false, description: 'The observed canonical identity differs.', issues: [{ code: 'identity', message: 'The canonical markings are different.' }], repairPrompt: 'Preserve the canonical markings.' }));
    f.intentClarificationProvider(() => ({ observations: [{ changeIndex: 0, facts: materialPassed
      ? 'No wooden support is visible below the seated dog.' : 'A wooden sled is visible directly below the dog.' }], limitations: materialPassed ? 'The snow conceals any support beneath the dog.' : '' }));
    const result = await f.inspector.inspect(f), gate = result.openingStateGate;
    assert.equal(result.passed, false); assert.equal(gate.expectedMatch, !materialPassed); assert.equal(gate.acceptedOpeningEvidence, undefined);
    assert.equal(intentChecks(f).length, 2); assert.equal(intentClarificationChecks(f).length, 1);
    assert.equal(gate.intentClarification.initialReview.passed, false);
    assert.ok(result.issues.some(issue => issue.code === (materialPassed ? 'state' : 'identity')));
  }
});

test('a negative reason with no explicit changes is one unchanged targeted question and never a fabricated correction', async () => {
  const f = await fixture(); sourceStagedDogOpening(f);
  const reason = 'The source relationship is unresolved. '.padEnd(600, 'R');
  f.intentProvider(() => ({ passed: false, reason, neededChanges: [] }));
  f.intentClarificationProvider(args => {
    assert.deepEqual(requestData(args).falliblePriorIssue.questions, [{ changeIndex: 0, assertion: reason }]);
    return { observations: [{ changeIndex: 0, facts: 'The candidate shows the dog and sled but the distant relationship remains outside view.' }], limitations: 'The distant referent is not visible.' };
  });
  const result = await f.inspector.inspect(f);
  assert.equal(result.passed, false); assert.equal(intentChecks(f).length, 2); assert.equal(intentClarificationChecks(f).length, 1);
  assert.equal(result.openingStateGate.intentClarification.questions[0].requestedChange.length, 600);
  assert.deepEqual(result.openingStateGate.intentClarification.initialReview.neededChanges, []);
});

test('one malformed targeted output preserves the valid initial negative and exact rejected raw for image repair', async () => {
  for (const kind of ['normalizer', 'runtime-json']) {
    const f = await fixture(); sourceStagedDogOpening(f); rejectIntent(f);
    const raw = { observations: [{ changeIndex: 0, facts: 'Observed light.' }, { changeIndex: 0, facts: 'Duplicated index.' }], limitations: '' };
    f.intentClarificationProvider(() => {
      if (kind === 'normalizer') return structuredClone(raw);
      throw Object.assign(new Error('The returned JSON does not match the schema.'), { code: 'invalid-ai-output', statusCode: 422,
        rejectedOutput: JSON.stringify(raw), rejectedValue: structuredClone(raw) });
    });
    const result = await f.inspector.inspect(f), gate = result.openingStateGate, clarification = gate.intentClarification;
    assert.equal(result.passed, false); assert.equal(gate.expectedMatch, false); assert.equal(gate.acceptedOpeningEvidence, undefined);
    assert.equal(intentChecks(f).length, 1); assert.equal(intentClarificationChecks(f).length, 1);
    assert.equal(clarification.status, 'failed'); assert.equal(clarification.observations, undefined); assert.equal(clarification.attempts.length, 1);
    assert.equal(clarification.initialReview.passed, false); assert.deepEqual(gate.intentReview, clarification.initialReview);
    assert.deepEqual(clarification.rawOutput, kind === 'normalizer' ? raw : JSON.stringify(raw));
    assert.deepEqual(clarification.attempts[0].output, raw); assert.equal(clarification.attempts[0].status, 'rejected');
    assert.equal(clarification.error.code, kind === 'normalizer' ? 'director_material_intent_clarification_invalid' : 'invalid-ai-output');
    assert.ok(result.repairPrompt.length > 0); assert.ok(result.issues.some(issue => issue.code === 'state'));
  }
});

test('targeted observation cancellation, runtime, budget and source or model changes remain fatal before a new intent decision', async () => {
  for (const scenario of ['cancel', 'candidate', 'source', 'analyst', 'analyst-context', 'runtime', 'budget', 'runtime-output-without-raw', 'malformed-changed-candidate']) {
    const f = await fixture(); sourceStagedDogOpening(f); rejectIntent(f); const controller = new AbortController();
    f.intentClarificationProvider(() => {
      if (scenario === 'cancel') controller.abort();
      if (scenario === 'candidate' || scenario === 'malformed-changed-candidate') f.buffers.candidate = Buffer.from(f.buffers.original);
      if (scenario === 'source') f.project.idea = 'A changed human requirement.';
      if (scenario === 'analyst') f.state.models[0].modelPath = 'changed-analyst.gguf';
      if (scenario === 'analyst-context') f.state.models[0].context = 4096;
      if (scenario === 'runtime') throw Object.assign(new Error('Engine unavailable.'), { code: 'ai-runtime-unavailable', statusCode: 503 });
      if (scenario === 'budget') throw Object.assign(new Error('Measured context exceeded.'), { code: 'ai-context-too-large', statusCode: 413 });
      if (scenario === 'runtime-output-without-raw') throw Object.assign(new Error('The engine rejected output without a completed response.'), { code: 'invalid-ai-output', retryableOutput: true });
      return scenario === 'malformed-changed-candidate' ? { observations: [], limitations: '' }
        : { observations: [{ changeIndex: 0, facts: 'The candidate still shows the same visible dog and support.' }], limitations: '' };
    });
    await assert.rejects(f.inspector.inspect({ ...f, signal: controller.signal }), error => {
      if (scenario === 'cancel') assert.equal(error.name, 'AbortError');
      else assert.equal(error.code, scenario === 'runtime' ? 'ai-runtime-unavailable' : scenario === 'budget' ? 'ai-context-too-large'
        : scenario === 'runtime-output-without-raw' ? 'invalid-ai-output' : 'director_material_inspection_source_changed');
      const gate = error.inspectionDiagnostics.openingStateGate;
      assert.equal(gate.expectedMatch, false); assert.equal(gate.acceptedOpeningEvidence, undefined); assert.equal(gate.intentClarification.initialReview.passed, false);
      assert.equal(gate.intentClarification.attempts.length, 1); return true;
    });
    assert.equal(intentChecks(f).length, 1, scenario); assert.equal(intentClarificationChecks(f).length, 1, scenario);
  }
});

test('targeted observation schema retains complete independent facts and exact indices without permitting expected-state or approval fields', () => {
  const questions = Array.from({ length: 4 }, (_, changeIndex) => ({ changeIndex, requestedChange: ('Question ' + changeIndex).padEnd(220, 'Q') }));
  const raw = { observations: questions.map(({ changeIndex }) => ({ changeIndex, facts: ('Observed ' + changeIndex).padEnd(240, 'F') })), limitations: 'L'.repeat(160) };
  assert.deepEqual(normalizeDirectorOpeningIntentClarification(raw, questions), raw);
  for (const change of [value => value.passed = true, value => value.observations[0].expectedState = 'Required appearance',
    value => value.observations[0].facts += 'X', value => value.limitations += 'X', value => value.observations.pop(),
    value => value.observations[0].changeIndex = 4, value => value.observations[0].changeIndex = 1, value => value.observations[0].facts = ' ']) {
    const invalid = structuredClone(raw); change(invalid);
    assert.throws(() => normalizeDirectorOpeningIntentClarification(invalid, questions), { retryableOutput: true });
  }
  const authority = { sourcePassage: { sourceText: 'Complete original source\n  unchanged.' }, currentAction: 'Complete current action.', humanDirections: { idea: '사용자 원문 그대로.' } };
  const independent = { frame: { facts: 'First fallible label.' }, inventory: { items: [{ facts: 'Conflicting independent label.' }], limitations: '' } };
  const messages = directorOpeningIntentClarificationMessages(directorOpeningDetailReservation(), { reason: 'R'.repeat(600), neededChanges: questions.map(row => row.requestedChange) }, independent);
  assert.equal(JSON.parse(messages[1].content[0].text).sourceAuthority, undefined);
  assert.deepEqual(JSON.parse(messages[1].content[0].text).independentObservations, independent);
  assert.equal(messages[1].content.filter(part => part.type === 'image_url').length, 5);
  assert.deepEqual(Object.keys(directorOpeningIntentClarificationSchema.properties), ['observations', 'limitations']);
});

test('source-grounded preflight reserves future clarification before any pixels and rejects full over-budget authority honestly', async () => {
  const f = await fixture(); sourceStagedDogOpening(f);
  const before = structuredClone(f.project), taskIds = directorMaterialTasks(f.project, { includeComplete: true }).filter(task => task.kind === 'opening').map(task => task.id);
  await f.inspector.preflight(f.project, f.project.environmentId, { taskIds });
  assert.equal(f.calls.length, 0); assert.equal(f.reads.length, 0); assert.deepEqual(f.project, before);
  f.project.idea = 'Complete unchanged human instruction. '.repeat(1000); const fullIdea = f.project.idea;
  await assert.rejects(f.inspector.preflight(f.project, f.project.environmentId, { taskIds }), { code: 'director_material_inspection_context_too_large' });
  assert.equal(f.project.idea, fullIdea); assert.equal(f.calls.length, 0); assert.equal(f.reads.length, 0);
});

test('direct intent preflight reserves the candidate image within the actual selected analyst context without silently enlarging it', async () => {
  const f = await fixture(); sourceStagedDogOpening(f); f.state.models[0].context = 8192;
  const before = structuredClone(f.project), taskIds = directorMaterialTasks(f.project, { includeComplete: true }).filter(task => task.kind === 'opening').map(task => task.id);
  await assert.rejects(f.inspector.preflight(f.project, f.project.environmentId, { taskIds }), error => {
    assert.equal(error.code, 'director_opening_intent_context_too_large'); assert.equal(error.contextTokens, 8192);
    assert.equal(error.imageTokens, 5120); assert.equal(error.reasoningTokens, 1024); assert.equal(error.outputTokens, 2048);
    assert.ok(error.totalTokens > error.contextTokens); return true;
  });
  assert.equal(f.state.models[0].context, 8192); assert.equal(f.calls.length, 0); assert.equal(f.reads.length, 0); assert.deepEqual(f.project, before);
});

test('a changed selected analyst before direct intent cannot submit a new comparison using a substituted model', async () => {
  const f = await fixture(); sourceStagedDogOpening(f);
  f.provider(() => { f.project.analysisModelId = 'a-different-selected-analyst'; return passed(); });
  await assert.rejects(f.inspector.inspect(f), error => {
    assert.equal(error.code, 'director_material_inspection_source_changed');
    const last = error.inspectionDiagnostics.calls.at(-1);
    assert.equal(last.phase, 'opening-intent-review'); assert.equal(last.role, 'image-analyst'); assert.equal(last.visualInputFormat, 'direct');
    assert.equal(error.inspectionDiagnostics.openingStateGate.expectedMatch, false); return true;
  });
  assert.equal(intentChecks(f).length, 0); assert.equal(intentClarificationChecks(f).length, 0);
});

test('approved empty-setting evidence preserves its independent scene proof and rejects changed or removed bindings', async () => {
  const f = await fixture(), shot = emptySceneOpening(f);
  const inventory = { items: [
    { category: 'scene-setting', kind: 'lake and shore', region: 'whole frame', visibility: 'visible', facts: 'Open water reflects a starry sky, with trees along the distant shoreline.' },
    { category: 'image-appearance', kind: 'night landscape light', region: 'whole frame', visibility: 'visible', facts: 'Natural blue and gold light spans the water and horizon in a coherent cinematic image.' },
  ], limitations: '' };
  f.inventoryProvider(() => inventory);
  const result = await f.inspector.inspect(f), gate = result.openingStateGate;
  assert.equal(result.passed, true); assert.equal(gate.acceptedOpeningEvidence.version, 3);
  const artifact = { kind: 'opening', shotId: shot.id, sourceId: result.sourceId, fingerprint: 'proof-task', inspection: { ...result, taskFingerprint: 'proof-task' } };
  assert.deepEqual(directorApprovedOpeningEvidence(f.project, shot, artifact), gate.acceptedOpeningEvidence);
  for (const mutate of [a => delete a.inspection.openingStateGate.acceptedOpeningEvidence.sceneStates,
    a => a.inspection.openingStateGate.acceptedOpeningEvidence.evidenceBindings['scene:setting'].observedFacts[0].facts = 'A desired lake is assumed.',
    a => a.inspection.openingStateGate.independentCandidateInventory.items[0].facts = 'Changed observation.',
    a => a.inspection.openingStateGate.acceptedOpeningEvidence.version = 1]) {
    const stale = structuredClone(artifact); mutate(stale); assert.equal(directorApprovedOpeningEvidence(f.project, shot, stale), null);
  }
});
