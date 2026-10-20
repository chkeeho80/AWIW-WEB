import { createHash } from 'node:crypto';
import { directorContinuityStateCurrent, directorStructuredPromptCurrent, directorTimelineCurrent } from './director-shot-contract.mjs';
import { directorOpeningActionAuthority, directorOpeningCharacterIds, directorOpeningCamera, DIRECTOR_OPENING_INSPECTION_VERSION } from './director-materials.mjs';
import { directorGeneratedStoryScriptDigest } from './director-story.mjs';
import { directorTimelineAuthorityDigest } from './director-plan.mjs';
import { directorOpeningIntentReviewCurrent } from './director-opening-intent-review.mjs';
import { directorReviewedProductionAuthority, directorProductionSourceText } from './director-production-source.mjs';
import { directorPlanSemanticReviewCurrent } from './director-plan-semantic-review.mjs';

const fields = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] !== undefined).map(key => [key, value[key]]));
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');

export const directorOpeningUsesDirectPixels = authority => ['source-grounded-new-set', 'reviewed-production-plan']
  .includes((authority?.requirementPolicy || authority)?.mode);
function reviewedAuthority(project, shot) {
  const authority = directorReviewedProductionAuthority(project, shot,
    { reviewCurrent: directorPlanSemanticReviewCurrent });
  if (!authority) return null;
  // Material attachment records execution inputs after the first instant has
  // been inspected. Those owned links must not change its semantic authority
  // and invalidate the very inspection that made them attachable. Keep manual
  // source/reference choices and every authored shot field in the projection.
  const materials = (project.materials?.artifacts || []).filter(artifact => artifact.environmentId === project.environmentId);
  const automaticIds = new Set(materials.map(artifact => artifact.id));
  const automaticOpening = materials.some(artifact => artifact.kind === 'opening' && artifact.shotId === shot.id
    && artifact.sourceId === shot.sourceId && shot.generatedReferenceIds?.includes(artifact.id));
  if (authority.shot.sourceId === '' || automaticOpening) delete authority.shot.sourceId;
  if (Array.isArray(authority.shot.generatedReferenceIds)) {
    const authored = authority.shot.generatedReferenceIds.filter(id => !automaticIds.has(id));
    if (authored.length) authority.shot.generatedReferenceIds = authored;
    else delete authority.shot.generatedReferenceIds;
  }
  return authority;
}

function humanDirections(project, shot) {
  const directions = fields(project, ['idea', 'script', 'style']);
  const references = (project.references || []).map(reference => {
    const entityIds = [...(project.story?.characters || []), ...(project.story?.locations || [])]
      .filter(entity => entity.referenceIds?.includes(reference.id)).map(entity => entity.id);
    return { ...fields(reference, ['id', 'label', 'description', 'notes']), entityIds,
      currentEntityReference: entityIds.some(id => shot.characterIds?.includes(id) || id === shot.locationId) };
  });
  const comments = (project.comments || []).filter(comment => !comment.shotId || comment.shotId === shot.id || comment.shotId === shot.beatId);
  return { ...directions, ...(references.length ? { references } : {}), ...(comments.length ? { comments: structuredClone(comments) } : {}) };
}

// Requirement ownership is separate from whether visible evidence passes.
// Unknown/manual contracts and inherited same-set physical states stay strict.
export function directorOpeningRequirementPolicy(project, shot) {
  const policy = (mode, reason) => ({ version: 1, mode, reason });
  if (!directorStructuredPromptCurrent(shot) || !directorContinuityStateCurrent(shot)) return policy('planned-contract-required', 'unverified-automatic-contract');
  const index = project.plan?.shots?.findIndex(item => item.id === shot.id) ?? -1;
  const previous = project.plan?.shots?.[index - 1], canvas = project.materials?.openingCanvases?.[shot.id];
  const inheritsPhysicalState = canvas || previous && previous.continuity?.groupId === shot.continuity?.groupId;
  if (reviewedAuthority(project, shot)) return inheritsPhysicalState
    ? policy('continuity-locked', 'incoming-physical-continuity') : policy('reviewed-production-plan', 'current-whole-plan-approval');
  const action = directorOpeningActionAuthority(project, shot);
  if (!action?.sourcePassage || project.story?.manualStoryEdit === true) return policy('planned-contract-required', 'source-or-human-state-unverified');
  if (index < 0) return policy('planned-contract-required', 'shot-not-in-current-plan');
  if (inheritsPhysicalState) return policy('continuity-locked', 'incoming-physical-continuity');
  return policy('source-grounded-new-set', index === 0 ? 'automatic-first-opening' : 'automatic-new-physical-set');
}

export function directorOpeningRequirementContext(project, shot) {
  const requirementPolicy = directorOpeningRequirementPolicy(project, shot), canvas = project.materials?.openingCanvases?.[shot.id];
  const compiledOpeningStill = directorCompiledOpeningStill(project, shot), currentFirstFrame = directorOpeningPictureContext(project, shot);
  const reviewedPlan = requirementPolicy.mode === 'reviewed-production-plan' ? reviewedAuthority(project, shot) : null;
  return { requirementPolicy, ...directorOpeningActionAuthority(project, shot),
    ...(reviewedPlan ? { reviewedPlan } : {}),
    ...(currentFirstFrame ? { currentFirstFrame } : {}),
    ...(compiledOpeningStill ? { proposedWorldOpening: { compiledOpeningStill } } : {}),
    ...(directorOpeningUsesDirectPixels(requirementPolicy) ? { humanDirections: humanDirections(project, shot) } : {}),
    ...(canvas ? { incomingEndpoint: fields(canvas, ['version', 'ownerId', 'storyId', 'shotId', 'previousShotId', 'sourceHash', 'sourceRevision', 'time']) } : {}) };
}

// A source-grounded first picture proves only its current camera-selected
// objects. The complete ledger remains physical continuity data, including
// unseen future wardrobe. Unknown/manual/inherited contracts keep all rows.
export function directorOpeningObservableScope(authority) {
  const props = authority.start?.props || [];
  const picture = directorOpeningUsesDirectPixels(authority) && authority.currentFirstFrame;
  const ids = Array.isArray(picture?.props) ? new Set(picture.props.map(prop => prop.id)) : null;
  return { version: 1, propIds: props.filter(prop => !ids || ids.has(prop.id)).map(prop => prop.id) };
}

// The active visual target is one reviewed starting instant, not every later
// timed action or the whole source archive. Full plan approval remains bound
// separately in reviewedPlan and the requirement fingerprint.
export function directorOpeningReviewedPlanTarget(authority) {
  if (authority?.requirementPolicy?.mode !== 'reviewed-production-plan' || !authority.reviewedPlan
    || !authority.currentFirstFrame) return null;
  return { version: 1, source: 'reviewed-production-plan', reviewFingerprint: authority.reviewedPlan.reviewFingerprint,
    ...structuredClone(authority.currentFirstFrame) };
}

// The world stage resolves physical presence before the shot's camera exists.
// Its prose therefore cannot decide who appears in this particular first frame.
// This projection selects typed camera-visible START facts without editing any
// source prose, world receipt or physical ledger. Current whole-plan approval
// promotes its meaningful first instant to a target; unreviewed coordinates
// remain staging proposals and no target establishes observed pixel facts.
export function directorOpeningPictureContext(project, shot) {
  if (!directorOpeningUsesDirectPixels(directorOpeningRequirementPolicy(project, shot))
    || !directorTimelineCurrent(shot, { authorityDigest: directorTimelineAuthorityDigest(project, shot) })) return null;
  const firstPicture = shot.timeline.firstPicture;
  if (firstPicture?.version !== 1 || typeof firstPicture.text !== 'string' || !firstPicture.text.trim()
    || firstPicture.text.length > 900 || /[\x00-\x1f]/u.test(firstPicture.text)) return null;
  const visibleActorIds = directorOpeningCharacterIds(project, shot), visible = new Set(visibleActorIds);
  const camera = directorOpeningCamera(project, shot), group = project.story.continuity?.groups?.find(item => item.id === shot.continuity.groupId);
  const location = project.story.locations?.find(item => item.id === shot.locationId);
  const actors = project.story.characters.filter(actor => visible.has(actor.id)).map(actor => ({
    ...fields(actor, ['id', 'name', 'appearance']),
    physicalStart: structuredClone(shot.timeline.opening.actors[actor.id]),
  }));
  // A world object can exist visibly outside the selected camera crop. Only
  // explicit camera framing supplies a pictured-object claim; its full state
  // remains in the timeline and source review regardless of this projection.
  const framedPropIds = shot.timeline.segments[0]?.camera?.framedPropIds || [];
  const framedProps = new Set(framedPropIds);
  const props = shot.timeline.opening.props.filter(prop => framedProps.has(prop.id)
    && prop.exists && prop.visibility === 'visible').map(prop => {
    const definition = group?.props?.find(item => item.id === prop.id);
    return { ...fields(definition, ['description', 'kind']), id: prop.id, physicalStart: structuredClone(prop) };
  });
  return { version: 1, shotId: shot.id, firstPicture: structuredClone(firstPicture), visibleActorIds: structuredClone(visibleActorIds),
    ...(camera ? { camera: { ...fields(camera, ['shotSize', 'angle', 'focusEntityId']), framedPropIds: props.map(prop => prop.id),
      frameCast: { startIds: structuredClone(visibleActorIds) } } } : {}),
    actors, props, ...(location ? { location: fields(location, ['id', 'name', 'description']) } : {}),
    ...(group ? { geometry: fields(group, ['layout', 'axis', 'cameraSide']) } : {}) };
}

// A first-instant description is a source interpretation from the existing
// world stage. It cannot survive a changed source, human input or timed plan.
export function directorCompiledOpeningStill(project, shot) {
  if (!directorOpeningUsesDirectPixels(directorOpeningRequirementPolicy(project, shot))
    || !directorTimelineCurrent(shot, { authorityDigest: directorTimelineAuthorityDigest(project, shot) })) return null;
  const staging = project.story?.storyboard?.initialStaging, source = directorOpeningActionAuthority(project, shot)?.sourcePassage;
  const sourceText = directorProductionSourceText(project.story);
  if (staging?.version !== 2 || !source || typeof sourceText !== 'string'
    || staging.scriptDigest !== directorGeneratedStoryScriptDigest(sourceText)) return null;
  const sets = (staging.sets || []).filter(set => set.groupId === shot.continuity.groupId && set.locationId === shot.locationId);
  if (sets.length !== 1) return null;
  const set = sets[0], range = set.openingSourceRange, still = set.openingStill;
  if (still?.version !== 1 || typeof still.text !== 'string' || !still.text.trim() || still.text.length > 900
    || /[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(still.text)
    || range?.shotId !== shot.id || range.eventId !== shot.beatId
    || ['mode', 'startFraction', 'endFraction', 'startOffset', 'endOffset', 'sourceText'].some(key => range[key] !== source[key])
    || range.sourceText !== sourceText.slice(range.startOffset, range.endOffset)) return null;
  return { version: 1, text: still.text, sourceRange: structuredClone(range), scriptDigest: staging.scriptDigest,
    authorityDigest: shot.timelineProvenance.authorityDigest };
}

export function directorOpeningRequirementFingerprint(project, shot) {
  const context = directorOpeningRequirementContext(project, shot);
  return digest({ version: 1, storyId: project.story?.id || '', context,
    observableScope: directorOpeningObservableScope({ ...context, start: shot.continuity?.start }),
    shot: fields(shot, ['id', 'beatId', 'action', 'startState', 'continuity', 'camera', 'promptProvenance', 'timelineProvenance']) });
}

// Bind the complete first-instant authority before any candidate pixels exist.
// This is exact application provenance, not an AI-selected interpretation or
// a visual approval. Full literals remain archived in openingStateGate.authority.
const openingSourceTarget = authority => ({ ...fields(authority, ['projectId', 'shotId', 'currentAction', 'sourcePassage', 'humanDirections', 'currentFirstFrame']) });
export function directorOpeningSourceBinding(project, shot) {
  if (!directorOpeningUsesDirectPixels(directorOpeningRequirementPolicy(project, shot))) return null;
  const target = { projectId: project.id || '', shotId: shot.id, ...directorOpeningRequirementContext(project, shot) };
  return { version: 1, requirementFingerprint: directorOpeningRequirementFingerprint(project, shot), targetDigest: digest(openingSourceTarget(target)) };
}
export function directorOpeningSourceBindingCurrent(project, shot, binding, authority) {
  const current = directorOpeningSourceBinding(project, shot);
  return Boolean(current && binding && digest(binding) === digest(current)
    && (!authority || digest(openingSourceTarget(authority)) === current.targetDigest));
}

// A failed gate, stale source/bytes or edited requirement can never provide a
// replacement opening. Callers also retain their existing owned-source checks.
export function directorApprovedOpeningEvidence(project, shot, artifact) {
  const inspection = artifact?.inspection, gate = inspection?.openingStateGate, evidence = gate?.acceptedOpeningEvidence;
  const observableScope = directorOpeningObservableScope({ ...directorOpeningRequirementContext(project, shot), start: shot.continuity?.start });
  if (!directorOpeningUsesDirectPixels(directorOpeningRequirementPolicy(project, shot))
    || artifact?.kind !== 'opening' || artifact.shotId !== shot.id || inspection?.passed !== true
    || typeof artifact.fingerprint !== 'string' || !artifact.fingerprint || inspection.taskFingerprint !== artifact.fingerprint
    || inspection.inspectionVersion !== DIRECTOR_OPENING_INSPECTION_VERSION || gate?.expectedMatch !== true
    || evidence?.version !== 3 || !directorOpeningUsesDirectPixels(evidence.policy)
    || evidence.policy.mode !== directorOpeningRequirementPolicy(project, shot).mode
    || evidence.requirementFingerprint !== directorOpeningRequirementFingerprint(project, shot)
    || Boolean(evidence.observableScope) !== Boolean(gate.observableScope)
    || evidence.observableScope && (digest(evidence.observableScope) !== digest(observableScope) || digest(gate.observableScope) !== digest(observableScope))
    || artifact.sourceId !== inspection.sourceId || evidence.sourceId !== artifact.sourceId || gate.sourceId !== artifact.sourceId
    || !/^[a-f0-9]{64}$/i.test(inspection.sourceHash || '') || evidence.sourceHash !== inspection.sourceHash || gate.sourceHash !== inspection.sourceHash
    || !Array.isArray(evidence.actorStates) || !Array.isArray(evidence.propStates) || !Array.isArray(gate.actorStates) || !Array.isArray(gate.propStates)
    || !Array.isArray(evidence.sceneStates) || evidence.sceneStates.length !== 2 || !Array.isArray(gate.sceneStates)
    || new Set(evidence.sceneStates.map(row => row.aspect)).size !== 2 || evidence.sceneStates.some(row => !['setting', 'appearance'].includes(row.aspect))
    || [...evidence.actorStates, ...evidence.propStates, ...evidence.sceneStates].some(row => row.verdict !== 'observed')
    || !evidence.independentCandidateInventory || !Array.isArray(evidence.independentCandidateInventory.items) || !gate.independentCandidateInventory
    || !evidence.evidenceBindings || !gate.evidenceBindings
    || !evidence.observation || typeof evidence.observation.facts !== 'string' || !gate.observation?.frames?.[0]
    || digest(evidence.actorStates) !== digest(gate.actorStates) || digest(evidence.propStates) !== digest(gate.propStates)
    || digest(evidence.observation) !== digest(gate.observation?.frames?.[0])
    || digest(evidence.sceneStates) !== digest(gate.sceneStates) || digest(evidence.evidenceBindings) !== digest(gate.evidenceBindings)
    || digest(evidence.independentCandidateInventory) !== digest(gate.independentCandidateInventory)) return null;
  const sameIds = (rows, ids) => rows.length === ids.length && new Set(rows.map(row => row.id)).size === ids.length && rows.every(row => ids.includes(row.id));
  if (!sameIds(evidence.actorStates, directorOpeningCharacterIds(project, shot))
    || !sameIds(evidence.propStates, observableScope.propIds)) return null;
  if (!evidence.sourceBinding || !gate.authority || digest(evidence.sourceBinding) !== digest(gate.sourceBinding)
    || !directorOpeningSourceBindingCurrent(project, shot, evidence.sourceBinding, gate.authority)) return null;
  const comparison = evidence.actualComparison;
  if (comparison?.version !== 1 || comparison.role !== 'image-analyst' || comparison.visualInputFormat !== 'direct'
    || comparison.model?.id !== project.analysisModelId || comparison.model.provider !== 'managed'
    || comparison.sourceId !== artifact.sourceId || comparison.sourceHash !== inspection.sourceHash
    || digest(comparison) !== digest(gate.actualComparison)
    || gate.model?.id !== comparison.model.id || gate.model.provider !== 'managed' || gate.model.role !== comparison.role
    || inspection.model?.id !== comparison.model.id || inspection.model.provider !== 'managed') return null;
  for (const actor of evidence.actorStates) if (typeof actor.evidence !== 'string' || !actor.evidence.trim() || actor.evidence.length > 300) return null;
  for (const prop of evidence.propStates) if (typeof prop.evidence !== 'string' || !prop.evidence.trim() || prop.evidence.length > 240) return null;
  const intent = evidence.intentReview, originalInspection = intent?.input?.originalInspection, originalGate = originalInspection?.openingStateGate;
  const intentBinding = intent?.input?.binding;
  if (intent?.passed !== true || !gate.intentReview || digest(intent) !== digest(gate.intentReview)
    || originalInspection?.passed !== true || originalGate?.expectedMatch !== false
    || originalInspection.sourceId !== artifact.sourceId || originalInspection.sourceHash !== inspection.sourceHash
    || intentBinding?.sourceId !== artifact.sourceId || intentBinding.sourceHash !== inspection.sourceHash) return null;
  const core = ['sourceBinding', 'authority', 'observation', 'independentCandidateInventory', 'sourceId', 'sourceHash',
    'actualComparison', 'actorStates', 'propStates', 'sceneStates', 'evidenceBindings', 'observableScope', 'intentClarification'];
  if (digest(fields(originalGate, core)) !== digest(fields(gate, core))) return null;
  const intentTask = { id: intentBinding.taskId, fingerprint: intentBinding.taskFingerprint, kind: 'opening', shotId: shot.id };
  if (!directorOpeningIntentReviewCurrent({ project, task: intentTask, picture: directorOpeningPictureContext(project, shot),
    requiredOpening: gate.authority, inspection: originalInspection, references: intent.input.references,
    environmentId: intentBinding.environmentId }, intent)) return null;
  const inventory = evidence.independentCandidateInventory.items;
  // Indices bind observed inventory facts; they are not a second semantic
  // decision. An omitted inventory detail cannot veto the independent current
  // intent review, which also reads the complete frame and direct observations.
  for (const key of [...evidence.actorStates.map(row => row.id), ...evidence.propStates.map(row => row.id), 'scene:setting', 'scene:appearance']) {
    const binding = evidence.evidenceBindings[key];
    if (!binding || !Array.isArray(binding.inventoryItemIndices) || !Array.isArray(binding.observedFacts)
      || new Set(binding.inventoryItemIndices).size !== binding.inventoryItemIndices.length
      || binding.inventoryItemIndices.some(index => !Number.isInteger(index) || index < 0 || index >= inventory.length)
      || digest(binding.observedFacts) !== digest(binding.inventoryItemIndices.map(index => inventory[index]))) return null;
  }
  return structuredClone(evidence);
}
