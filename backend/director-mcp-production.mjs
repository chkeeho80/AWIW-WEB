import * as z from 'zod/v4';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorFilmRenderFingerprint } from './director-mcp-film-policy.mjs';
import { sanitizeMcpActor } from '../mcp/actor.mjs';
import { assertDirectorMaterialPreparation, directorMaterialPreparation, directorShotMaterials } from './director-mcp-materials.mjs';
import { directorSoundPlanPreparation } from './director-mcp-sound-plan.mjs';
import { directorMaterialInventoryPreparation, assertDirectorMaterialInventory } from './director-mcp-material-inventory.mjs';

const identity = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const text = max => z.string().max(max).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$/).refine(value => value.trim().length > 0);
const range = z.strictObject({ start: z.number().finite().min(0), end: z.number().finite().positive() }).refine(value => value.end > value.start);
export const directorProductionContinuitySchema = z.strictObject({
  observed: z.strictObject({ timeOfDay: text(600), brightness: text(600), place: text(1000), objects: z.array(text(600)).max(24), action: text(1200), mood: text(600) }),
  nextDirection: text(2400),
});
const planCheck = z.strictObject({ assessment: z.enum(['pass', 'fail', 'uncertain']), findings: text(3000) });
const checkNames = ['storyProgression', 'continuity', 'transitions', 'ending', 'sound'];
export const directorMcpProductionUpdateSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('resume'), sourceRequestId: z.string().uuid(), userInstruction: text(8000) }),
  z.strictObject({ kind: z.literal('mode'), mode: z.enum(['automatic', 'user-confirmation']), userInstruction: text(8000) }),
  z.strictObject({ kind: z.literal('plan-check'), checks: z.strictObject(Object.fromEntries(checkNames.map(key => [key, planCheck]))) }),
  z.strictObject({ kind: z.literal('delegation'), action: z.enum(['set', 'revoke']), delegationId: identity,
    userInstruction: text(8000), shotIds: z.array(identity).min(1).max(96).optional() }),
  z.strictObject({ kind: z.literal('present'), presentationId: identity, shotId: identity, operationId: identity,
    sourceRevision: hash, range, cumulativeRenderId: identity.optional(), cumulativeSourceRevision: hash.optional() })
    .refine(value => Boolean(value.cumulativeRenderId) === Boolean(value.cumulativeSourceRevision), 'Retain both cumulative render identity and exact source revision.'),
  z.strictObject({ kind: z.literal('choose'), presentationId: identity, action: z.enum(['keep', 'revise', 'stop']),
    authority: z.enum(['ai-director', 'client-user', 'delegated']).default('ai-director'), delegationId: identity.optional(), instruction: text(8000),
    reviewId: identity.optional(), connectionReviewId: identity.optional(), transition: z.strictObject({ kind: z.enum(['cut', 'continue', 'ending']), reason: text(2000) }).optional(),
    continuity: directorProductionContinuitySchema.optional() })
    .refine(value => value.authority === 'delegated' ? Boolean(value.delegationId) : value.delegationId === undefined, 'Only delegated choices name a current delegation.')
    .refine(value => value.action !== 'keep' || value.continuity !== undefined && value.reviewId !== undefined && value.transition !== undefined,
      'Retain the exact current temporal review, observed result, transition choice and next direction before keeping a scene.'),
]);

const copy = value => structuredClone(value);
const fail = (code, message) => Object.assign(new Error(message), { statusCode: 409, code });
const errorCodes = Object.freeze({
  state_invalid: 'director_production_state_invalid', shot_missing: 'director_production_shot_missing',
  previous_choice_required: 'director_production_previous_choice_required', delegation_stale: 'director_production_delegation_stale',
  delegation_scope_invalid: 'director_production_delegation_scope_invalid', delegation_reused: 'director_production_delegation_reused',
  stopped: 'director_production_stopped', presentation_invalid: 'director_production_presentation_invalid',
  cumulative_preview_required: 'director_production_cumulative_preview_required', presentation_reused: 'director_production_presentation_reused',
  presentation_missing: 'director_production_presentation_missing', presentation_stale: 'director_production_presentation_stale',
  delegation_required: 'director_production_delegation_required', scene_choice_required: 'director_production_scene_choice_required',
  source_check_required: 'director_production_source_check_required', selected_operation_stale: 'director_production_selected_operation_stale',
  selected_source_stale: 'director_production_selected_source_stale', continuity_required: 'director_production_continuity_required',
  planning_required: 'director_production_planning_required', assessment_required: 'director_production_assessment_required',
  mode_choice_mismatch: 'director_production_mode_choice_mismatch', transition_invalid: 'director_production_transition_invalid',
  attempt_count_required: 'director_production_attempt_count_required', attempt_limit: 'director_production_attempt_limit',
  actor_required: 'director_production_actor_required',
  connection_required: 'director_production_connection_required',
  resume_invalid: 'director_production_resume_invalid',
});
const error = (reason, message) => fail(errorCodes[reason] || errorCodes.state_invalid, message);
const shots = project => project.plan?.shots || [];
const state = project => project.authoring?.production;
export const createDirectorProductionState = () => ({ schemaVersion: 1, contractVersion: 2, mode: 'automatic', maxAttemptsPerShot: 3,
  connectionReviewVersion: 1, planning: null, delegation: null, presentations: [], selections: [], stopped: false });
function readState(project) {
  const value = state(project);
  if (value === undefined) return null;
  if (value?.schemaVersion !== 1 || !['automatic', 'user-confirmation', 'scene-by-scene'].includes(value.mode) || !Array.isArray(value.presentations) || !Array.isArray(value.selections)
    || value.contractVersion !== undefined && ![1, 2].includes(value.contractVersion)
    || value.presentations.length > 96 || value.selections.length > 96) throw error('state_invalid', 'Read the retained production checkpoint before continuing.');
  return { ...value, mode: value.mode === 'scene-by-scene' ? 'user-confirmation' : value.mode,
    contractVersion: value.contractVersion ?? 1,
    maxAttemptsPerShot: Number.isSafeInteger(value.maxAttemptsPerShot) && value.maxAttemptsPerShot >= 1 && value.maxAttemptsPerShot <= 10 ? value.maxAttemptsPerShot : 3 };
}
const planningBasis = project => digest({ story: project.story ?? null, plan: project.plan ?? null,
  soundPlan: project.authoring?.soundPlan ?? null, requirements: project.authoring?.requirements || [] });
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
/** Drafts remain editable. This is structural readiness, never story/visual approval. */
function structuralPreparation(project, value) {
  if (value?.contractVersion !== 2) return { required: false, ready: true, issues: [], compatibility: 'preserved-legacy-contract',
    upgradeNextAction: 'Explicitly review and prepare the story, shot events, materials and sound elements before a separately planned contract upgrade; retained work is not silently migrated.' };
  const issues = [];
  if (!project.story) issues.push({ field: 'story', reason: 'saved-story-required' });
  if (!shots(project).length) issues.push({ field: 'plan.shots', reason: 'saved-shots-required' });
  if (!Array.isArray(project.story?.materials)) issues.push({ field: 'story.materials', reason: 'explicit-material-registry-required-empty-array-allowed' });
  for (const shot of shots(project)) {
    const add = (field, reason) => issues.push({ shotId: shot.id, field: 'plan.shots.' + field, reason });
    if (!nonempty(shot.action) && !nonempty(shot.description)) add('action', 'explicit-scene-event-required');
    for (const field of ['purpose', 'startState', 'endState']) if (!nonempty(shot[field])) add(field, 'explicit-scene-' + field + '-required');
    if (!shot.beatId || !project.story?.beats?.some(beat => beat.id === shot.beatId)) add('beatId', 'current-story-event-binding-required');
    try { directorShotMaterials(project, shot); } catch { add('materialIds', 'current-story-material-binding-required'); }
  }
  const sound = directorSoundPlanPreparation(project, { requireElements: true });
  const inventory = directorMaterialInventoryPreparation(project);
  if (!inventory.ready) issues.push({field:'materialInventory',reason:'compare-current-story-shot-subjects-against-registry'});
  if (!sound.ready) issues.push({ field: sound.issue?.field || 'soundPlan', reason: sound.issue?.reason || 'explicit-sound-elements-and-bindings-required' });
  return { required: true, ready: !issues.length, issues, sound, inventory,
    referenceInspectionsRequiredAt: 'generation-admission-for-common-and-current-shot-references', perceptionVerifiedByServer: false };
}
export function directorProductionPlanningState(project) {
  const value = readState(project), basisFingerprint = planningBasis(project), record = value?.planning;
  if (!value) return { ready: true, enabled: false, basisFingerprint };
  const preparation = structuralPreparation(project, value);
  const prerequisites = Boolean(project.story && shots(project).length && project.authoring?.soundPlan) && preparation.ready;
  const current = Boolean(record && record.basisFingerprint === basisFingerprint);
  const missingCheckIds = checkNames.filter(key => !current || record.checks?.[key]?.assessment !== 'pass');
  return { enabled: true, ready: prerequisites && current && !missingCheckIds.length, current,
    contractVersion: value.contractVersion, preparation, basisFingerprint, checks: current ? copy(record.checks) : null, missingCheckIds,
    prerequisite: prerequisites ? null : 'saved-story-shot-plan-and-sound-plan',
    nextAction: 'inspect-current-plan-and-record-five-checks', perceptionVerifiedByServer: false };
}
export function assertDirectorProductionPlanning(project) {
  const planning = directorProductionPlanningState(project);
  if (!planning.ready) throw error('planning_required', 'Inspect the current story progression, continuity, transitions, ending and sound plan before generation.');
  return planning;
}
function shotBasis(project, shotId) {
  const index = shots(project).findIndex(shot => shot.id === shotId);
  if (index < 0) throw error('shot_missing', 'Use a shot in the current saved plan.');
  if (readState(project)?.contractVersion === 2) {
    const shot = shots(project)[index], beat = project.story?.beats?.find(row => row.id === shot.beatId);
    let subjects;
    try { subjects = directorShotMaterials(project, shot); }
    catch (error) {
      if (error.code !== 'director_material_binding_invalid') throw error;
      return digest({ contractVersion: 2, invalidMaterialBinding: true, projectId: project.id, shot,
        materialRegistry: project.story?.materials ?? null });
    }
    const ids = [...new Set([...subjects.flatMap(subject => subject.referenceIds), ...(shot.referenceIds || [])])].sort();
    const references = ids.map(referenceId => ({ reference: project.references?.find(row => row.id === referenceId) ?? null,
      receipt: project.authoring?.referenceReceipts?.find(row => row.referenceId === referenceId && row.environmentId === project.environmentId) ?? null }));
    // A future scene rewrite is not a change to this already judged scene. Global
    // bible/requirements and the exact relevant event, subjects/state and source pins still invalidate it.
    return digest({ contractVersion: 2, projectId: project.id, environmentId: project.environmentId, shot,
      precedingShotIds: shots(project).slice(0, index).map(row => row.id), bible: project.story?.bible,
      objective: project.story?.continuity?.objective ?? null,
      group: project.story?.continuity?.groups?.find(row => row.id === beat?.groupId) ?? null,
      beat, subjects, references, nativeSound: {
        decision: project.authoring?.soundPlan?.shots?.find(row => row.shotId === shotId) ?? null,
        elements: (project.authoring?.soundPlan?.elements || []).filter(element => element.binding?.kind === 'native'
          && (element.scope === 'whole-work' || element.shotIds?.includes(shotId))),
      }, requirements: project.authoring?.requirements || [],
      requestInterpretation: project.authoring?.requestInterpretation ?? null });
  }
  // Preserve the exact historical contract for unmarked and v1 work.
  return digest({ projectId: project.id, environmentId: project.environmentId, shot: shots(project)[index],
    precedingShotIds: shots(project).slice(0, index).map(shot => shot.id), story: project.story,
    requirements: project.authoring?.requirements || [], requestInterpretation: project.authoring?.requestInterpretation ?? null });
}
/** Exact saved creative basis for this scene. It carries no observation claim. */
export const directorProductionShotBasis = (project, shotId) => shotBasis(project, shotId);
const selectionFor = (value, shotId) => value.selections.find(item => item.shotId === shotId);
const presentationFor = (value, shotId) => value.presentations.find(item => item.shotId === shotId);
const selectionApplies = row => row.selection?.presentationId === row.presentation?.id && row.selection?.presentationFingerprint === row.presentation?.fingerprint;
function placementMatches(project, presentation) {
  const placement = project.authoring?.film?.placements?.find(item => item.shotId === presentation.shotId);
  // A scene may be presented before entering the provisional edit. Once placed,
  // a changed selected source/range must not inherit its previous scene choice.
  if (presentation.placementId && placement?.id !== presentation.placementId) return false;
  return !placement || placement.operationId === presentation.operationId && placement.sourceRevision === presentation.sourceRevision
    && placement.sourceIn === presentation.range.start && placement.sourceOut === presentation.range.end
    && digest(placement.source) === digest(presentation.source);
}
function isCurrentPresentation(project, value, presentation, preceding) {
  if (!presentation || presentation.shotBasis !== shotBasis(project, presentation.shotId) || !placementMatches(project, presentation)) return false;
  const ids = preceding.map(item => item?.id || null);
  return presentation.predecessorFingerprint === digest(ids);
}
function assess(project, value) {
  const rows = [], valid = [];
  for (const shot of shots(project)) {
    const presentation = presentationFor(value, shot.id), selection = selectionFor(value, shot.id);
    const currentPresentation = isCurrentPresentation(project, value, presentation, valid);
    const connectionCurrent = value.contractVersion !== 2 || value.connectionReviewVersion !== 1 || rows.length === 0 || selection?.assessment?.connection?.valid === true;
    const current = currentPresentation && connectionCurrent && selection?.action === 'keep' && selection.presentationId === presentation.id
      && selection.presentationFingerprint === presentation.fingerprint && selection.assessment?.valid === true
      && selection.transition && valid.length === rows.length;
    rows.push({ shotId: shot.id, presentation, selection, currentPresentation, current });
    if (current) valid.push(selection);
  }
  return rows;
}
function replace(rows, row) { return [...rows.filter(item => item.shotId !== row.shotId), row]; }
function requirePrevious(project, value, shotId) {
  const index = shots(project).findIndex(shot => shot.id === shotId);
  if (index < 0) throw error('shot_missing', 'Use a shot in the current saved plan.');
  const previous = assess(project, value).slice(0, index);
  if (previous.some(row => !row.current)) throw error('previous_choice_required', 'Present and explicitly keep each current preceding scene before preparing this next scene.');
  return previous.map(row => row.selection);
}
function sourceMatches(resolved, input, project) {
  return resolved && resolved.projectId === project.id && resolved.shotId === input.shotId && resolved.operationId === input.operationId
    && resolved.status === 'succeeded' && resolved.source && resolved.sourceRevision === input.sourceRevision && digest(resolved.range) === digest(input.range);
}

/** Pure authored-state update. The owner resolves actual media before entry and
 * persists this result and its original request in the existing transaction. */
export function applyDirectorProductionUpdate(project, update, { resolvedPresentation, presentation, resolvedAssessment, resolvedResume, actor } = {}) {
  const parsed = directorMcpProductionUpdateSchema.safeParse(update);
  if (!parsed.success) throw Object.assign(new Error('Use the exact production update fields.'), { statusCode: 400, code: 'director_production_input_invalid' });
  const input = parsed.data, result = copy(project), value = copy(readState(project) || { ...createDirectorProductionState(), contractVersion: 1 });
  if (input.kind === 'resume') {
    const proof = resolvedResume;
    if (!value.stopped || !proof || proof.projectId !== project.id || proof.sourceRequestId !== input.sourceRequestId
      || proof.userInstruction !== input.userInstruction || !Number.isSafeInteger(proof.sourceRevision)
      || !Number.isSafeInteger(proof.stopRevision) || proof.sourceRevision <= proof.stopRevision
      || !identity.safeParse(proof.stopRequestId).success
      || (value.resumptions || []).some(row => row.sourceRequestId === input.sourceRequestId))
      throw error('resume_invalid', 'Resume requires a new exact retained subsequent user instruction after this work\'s latest STOP.');
    value.resumptions = [...(value.resumptions || []), { sourceRequestId: input.sourceRequestId, userInstruction: input.userInstruction,
      sourceRevision: proof.sourceRevision, stopRequestId: proof.stopRequestId, stopRevision: proof.stopRevision,
      previousStopChoiceIds: value.selections.filter(row => row.action === 'stop').map(row => row.id),
      authority: 'client-reported-retained-resume-instruction', humanInstructionVerifiedByServer: false }];
    value.stopped = false;
  } else if (input.kind === 'mode') {
    value.mode = input.mode;
    value.modeInstruction = { text: input.userInstruction, authority: 'client-reported-mode-instruction', humanInstructionVerifiedByServer: false };
  } else if (input.kind === 'plan-check') {
    if (!project.story || !shots(project).length || !project.authoring?.soundPlan || !structuralPreparation(project, value).ready)
      throw error('planning_required', 'Save the actual story, shot plan and sound plan before recording its five planning checks.');
    value.planning = { basisFingerprint: planningBasis(project), checks: copy(input.checks),
      authority: 'ai-director-plan-assessment', perceptionVerifiedByServer: false };
  } else if (input.kind === 'delegation') {
    if (input.action === 'revoke') {
      if (!value.delegation || value.delegation.id !== input.delegationId) throw error('delegation_stale', 'Revoke the exact current delegation.');
      value.delegation = { ...value.delegation, active: false, revocationInstruction: input.userInstruction };
    } else {
      const ids = input.shotIds || shots(project).map(shot => shot.id);
      if (!ids.length || new Set(ids).size !== ids.length || ids.some(id => !shots(project).some(shot => shot.id === id))) throw error('delegation_scope_invalid', 'Scope delegation to distinct current planned scenes.');
      if (value.delegation?.id === input.delegationId) throw error('delegation_reused', 'Use a new delegation identity for changed scope or instructions.');
      value.delegation = { id: input.delegationId, active: true, shotIds: copy(ids), userInstruction: input.userInstruction,
        authority: 'client-reported-delegation', humanInstructionVerifiedByServer: false, finalArtworkApprovalIncluded: false };
    }
  } else if (input.kind === 'present') {
    if (value.stopped) throw error('stopped', 'The retained stop instruction remains active.');
    const previous = requirePrevious(project, value, input.shotId), index = shots(project).findIndex(shot => shot.id === input.shotId);
    const resolved = resolvedPresentation || presentation;
    if (!sourceMatches(resolved, input, project)) throw error('presentation_invalid', 'Present the successful exact current-work candidate and its verified source revision and range.');
    const cumulative = resolved.cumulativeRender;
    if (value.contractVersion === 1 && index > 0 || input.cumulativeRenderId || cumulative) {
      const edit = project.authoring?.film, prefix = edit?.placements || [];
      if (!input.cumulativeRenderId || !cumulative || cumulative.id !== input.cumulativeRenderId || cumulative.status !== 'succeeded'
        || cumulative.sourceRevision !== input.cumulativeSourceRevision || !cumulative.source
        || edit?.currentRenderOperationId !== cumulative.id || cumulative.renderPlanFingerprint !== directorFilmRenderFingerprint(project)
        || prefix.length !== index + 1 || prefix.some((item, at) => item.shotId !== shots(project)[at].id)
        || !prefix.some(item => item.shotId === input.shotId && item.operationId === input.operationId && item.sourceRevision === input.sourceRevision
          && digest(item.source) === digest(resolved.source) && item.sourceIn === input.range.start && item.sourceOut === input.range.end))
        throw error('cumulative_preview_required', 'Present the saved current cumulative prefix with exactly the accepted preceding scenes and this selected scene.');
    }
    const row = { id: input.presentationId, shotId: input.shotId, operationId: input.operationId, source: copy(resolved.source), sourceRevision: input.sourceRevision,
      range: copy(input.range), shotBasis: shotBasis(project, input.shotId), predecessorFingerprint: digest(previous.map(item => item.id)),
      ...(resolved.generationDirection ? { generationDirection: copy(resolved.generationDirection) } : {}),
      ...(project.authoring?.film?.placements?.find(item => item.shotId === input.shotId)?.id
        ? { placementId: project.authoring.film.placements.find(item => item.shotId === input.shotId).id } : {}),
      ...(cumulative ? { cumulativeRender: copy(cumulative) } : {}), status: 'presented-not-consumption', playbackVerifiedByServer: false };
    row.fingerprint = digest(row);
    if (value.presentations.some(item => item.id === row.id && item.fingerprint !== row.fingerprint)) throw error('presentation_reused', 'A presentation identity cannot refer to different media or criteria.');
    value.presentations = replace(value.presentations, row);
  } else {
    const shown = value.presentations.find(item => item.id === input.presentationId);
    if (!shown) throw error('presentation_missing', 'Read and present the exact current scene before recording a choice.');
    const previous = requirePrevious(project, value, shown.shotId);
    if (!isCurrentPresentation(project, value, shown, previous)) throw error('presentation_stale', 'The shown source, selected range, criteria or preceding scene choice changed. Present the current result.');
    if (input.authority === 'delegated' && (!value.delegation?.active || value.delegation.id !== input.delegationId || !value.delegation.shotIds.includes(shown.shotId)))
      throw error('delegation_required', 'A delegated choice needs the exact active explicit delegation for this scene.');
    if (value.mode === 'user-confirmation' && input.authority === 'ai-director')
      throw error('mode_choice_mismatch', 'This work explicitly waits for a scene choice. Use the actual client choice or its exact active delegation.');
    if (input.action === 'keep') {
      const proof = resolvedAssessment;
      if (!proof || proof.valid !== true || proof.projectId !== project.id || proof.shotId !== shown.shotId || proof.operationId !== shown.operationId
        || proof.sourceRevision !== shown.sourceRevision || digest(proof.source) !== digest(shown.source) || digest(proof.range) !== digest(shown.range)
        || proof.reviewId !== input.reviewId || !hash.safeParse(proof.basisFingerprint).success || typeof proof.profileVersion !== 'string'
        || !Array.isArray(proof.temporalEvidenceIds) || !proof.temporalEvidenceIds.length || proof.temporalEvidenceIds.some(id => !identity.safeParse(id).success))
        throw error('assessment_required', 'Keep a scene only after the owner resolves its exact current judgment with issued temporal evidence.');
      const last = shots(project).at(-1)?.id === shown.shotId;
      if (value.contractVersion === 2 && value.connectionReviewVersion === 1 && previous.length && (proof.connection?.valid !== true
        || proof.connection.reviewId !== input.connectionReviewId || proof.connection.leftSelectionId !== previous.at(-1).id
        || proof.connection.rightOperationId !== shown.operationId))
        throw error('connection_required','Inspect the current scene and preceding accepted result together; a scene review or intended-cut explanation alone is not a connection judgment.');
      if (last !== (input.transition.kind === 'ending'))
        throw error('transition_invalid', 'Use ending only for the final planned scene; otherwise choose and explain a cut or continuation.');
    }
    const safeActor = sanitizeMcpActor(actor);
    const choice = { id: 'choice_' + digest({ input, presentationFingerprint: shown.fingerprint }), shotId: shown.shotId,
      presentationId: shown.id, presentationFingerprint: shown.fingerprint, operationId: shown.operationId, sourceRevision: shown.sourceRevision,
      source: copy(shown.source), range: copy(shown.range), action: input.action, authority: input.authority, instruction: input.instruction,
      ...(input.delegationId ? { delegationId: input.delegationId } : {}), ...(input.continuity ? { continuityContext: copy(input.continuity) } : {}),
      ...(input.transition ? { transition: copy(input.transition) } : {}),
      ...(input.action === 'keep' ? { assessment: copy(resolvedAssessment) } : {}),
      ...(safeActor ? { actor: safeActor } : {}), humanChoiceVerifiedByServer: false, playbackVerifiedByServer: false, artworkApproval: false };
    value.selections = replace(value.selections, choice);
    if (input.action === 'stop') value.stopped = true;
  }
  result.authoring = { ...result.authoring, production: value };
  return result;
}

export function directorProductionComplete(project) {
  const value = readState(project);
  if (!value) return true;
  const rows = assess(project, value), placements = project.authoring?.film?.placements || [];
  return !value.stopped && directorProductionPlanningState(project).ready && rows.length > 0 && rows.every(item => item.current)
    && placements.length === rows.length && placements.every((placement, index) => {
      const selected = rows[index].selection;
      return placement.shotId === rows[index].shotId && placement.operationId === selected.operationId
        && placement.sourceRevision === selected.sourceRevision && digest(placement.source) === digest(selected.source)
        && placement.sourceIn === selected.range.start && placement.sourceOut === selected.range.end;
    });
}
export function directorProductionGenerationContext(project, shotId) {
  const value = readState(project);
  if (!value) return { enabled: false, continuityContext: null, fingerprint: null };
  const previous = requirePrevious(project, value, shotId);
  const continuityContext = previous.length ? { version: 1, projectId: project.id, targetShotId: shotId,
    selections: previous.map(selection => ({ choiceId: selection.id, shotId: selection.shotId, presentationId: selection.presentationId,
      operationId: selection.operationId, source: copy(selection.source), sourceRevision: selection.sourceRevision, range: copy(selection.range),
      ...copy(selection.continuityContext), transition: copy(selection.transition), assessment: copy(selection.assessment) })) } : null;
  return { enabled: true, continuityContext, fingerprint: continuityContext ? digest(continuityContext) : null };
}

/** Read-only reminders from authored fields, outside source/review fingerprints.
 * The AI defines and judges meaning; excerpts never infer a world rule or pass. */
function meaningReviewContext(project, shotId) {
  const truncatedFields = [];
  const excerpt = (field, value, maximum = 240) => {
    if (typeof value !== 'string') return null;
    if (value.length <= maximum) return value;
    truncatedFields.push(field);
    return value.slice(0, maximum);
  };
  const shot = shots(project).find(item => item.id === shotId), beat = project.story?.beats?.find(item => item.id === shot?.beatId);
  const sound = project.authoring?.soundPlan, native = (Array.isArray(sound?.shots) ? sound.shots : [])
    .find(item => item?.shotId === shotId)?.native;
  const elements = (Array.isArray(sound?.elements) ? sound.elements : []).filter(item => item
    && (item.scope === 'whole-work' || Array.isArray(item.shotIds) && item.shotIds.includes(shotId)));
  return {
    scope: 'authored-story-and-sound-meaning-at-current-production-stage-not-a-new-review-gate',
    story: {
      synopsis: excerpt('story.synopsis', project.story?.synopsis),
      bible: excerpt('story.bible', project.story?.bible, 480),
      objective: excerpt('story.continuity.objective', project.story?.continuity?.objective),
      ending: excerpt('story.endingPrompt', project.story?.endingPrompt),
    },
    currentShot: shot ? { shotId: shot.id, beatId: shot.beatId,
      purpose: excerpt('plan.shots.' + shot.id + '.purpose', shot.purpose),
      startState: excerpt('plan.shots.' + shot.id + '.startState', shot.startState),
      action: excerpt('plan.shots.' + shot.id + '.action', shot.action),
      endState: excerpt('plan.shots.' + shot.id + '.endState', shot.endState),
      cause: excerpt('story.beats.' + beat?.id + '.cause', beat?.cause),
      result: excerpt('story.beats.' + beat?.id + '.result', beat?.result) } : null,
    sound: { direction: excerpt('authoring.soundPlan.direction', sound?.direction),
      native: native ? { enabled: native.enabled, roles: copy(native.roles),
        direction: excerpt('authoring.soundPlan.shots.' + shotId + '.native.direction', native.direction) } : null,
      elementIds: elements.slice(0, 8).map(item => item.id), elementCount: elements.length, elementsTruncated: elements.length > 8 },
    planningChecksPath: 'workflow.production.planning.checks',
    instruction: 'Define the core meaning and its world/local scope in existing bible/objective and five planning findings. Compare actual scene, connection and cumulative observations against it; name support, contradictions, allowed variation and uncertainty in existing judgments/continuity. Inherit valid production judgments after final output; no default whole-film reinspection or acceptance gate.',
    truncatedFields,
    fullRead: { toolName: 'awiw_app_director_project_get', arguments: { projectId: project.id },
      requiredWhen: 'an excerpt is truncated, an applicable sound element needs detail, or meaning/scope is unclear' },
    semanticCompletenessVerifiedByServer: false, perceptionVerifiedByServer: false,
  };
}
/** Read-only preparation options over the accepted result. These are not part
 * of its retained generation basis and never select a reference for the AI. */
function nextReferencePreparation(project, shotId, context) {
  const previous = context?.selections?.at(-1);
  if (!previous) return null;
  const shot = shots(project).find(item => item.id === shotId);
  const placement = project.authoring?.film?.placements?.find(item => item.shotId === previous.shotId
    && item.operationId === previous.operationId && item.sourceRevision === previous.sourceRevision
    && item.sourceIn === previous.range.start && item.sourceOut === previous.range.end
    && digest(item.source) === digest(previous.source));
  return {
    scope: 'observed-preceding-result-reference-options-not-automatic-conditioning', targetShotId: shotId,
    previous: { choiceId: previous.choiceId, shotId: previous.shotId, operationId: previous.operationId,
      source: copy(previous.source), sourceRevision: previous.sourceRevision, range: copy(previous.range),
      observed: copy(previous.observed), nextDirection: previous.nextDirection },
    selectedReferenceIds: copy(shot?.referenceIds || []),
    sourcePlacement: placement ? { placementId: placement.id, sourceRevision: placement.sourceRevision,
      range: { start: placement.sourceIn, end: placement.sourceOut } } : null,
    endpointReferenceOption: placement ? { toolName: 'awiw_app_director_reference_prepare',
      arguments: { projectId: project.id, expectedRevision: project.revision, placementId: placement.id,
        edge: 'end', targetShotId: shotId }, requiresNewRequestId: true, requiresNewReferenceId: true,
      requiresAuthoredPurpose: true, admission: 'owner-rechecks-exact-current-placement-and-visual-review' } : null,
    ...(placement ? {} : { placementPreparation: { toolName: 'awiw_app_director_film_get',
      arguments: { projectId: project.id }, nextAction: 'read-current-edit-save-the-exact-used-placement-and-inspect-its-current-visual-review-before-reference-prepare' } }),
    recipeContractRead: { toolName: 'awiw_app_director_shot_prompt_preview',
      arguments: { projectId: project.id, expectedRevision: project.revision, shotId, guidanceOnly: true } },
    instruction: 'Compare the actual accepted ending with the next scene purpose before choosing conditioning. Where continuity needs the observed subject state, consider this exact used endpoint through existing reference_prepare and retain applicable common identity references. Read the current recipe and image budget first; Ref2VA selects referenceIds, while a supported start-image mode uses its start source. Never add a derived image to an unsupported mode or mistake an end-source frame for a next-shot last-frame constraint. A planned cut, another useful observed frame/range or no prior-image conditioning may be appropriate with a concrete reason. Missing placement requires an exact saved use and current visual review, not a render merely to obtain a reference. Inspect compiled sourceReceipts/derivedReferenceDependencies, then judge the actual new result; these options do not prove conditioning or continuity.',
    perceptionVerifiedByServer: false, generationAdmitted: false,
  };
}
export function directorProductionWorkflow(project) {
  const value = readState(project);
  if (!value) return { enabled: false, complete: true, phase: 'legacy-ungated', contractVersion: 1,
    compatibility: 'preserved-legacy-contract', upgradeNextAction: 'Prepare an explicit production-contract upgrade separately; retained work was not migrated.' };
  const rows = assess(project, value), next = rows.find(item => !item.current), complete = directorProductionComplete(project);
  const scenesAccepted = rows.length > 0 && rows.every(item => item.current);
  const planning = directorProductionPlanningState(project);
  const assessmentPending = !value.stopped && next?.currentPresentation === true && !(selectionApplies(next) && ['revise', 'stop'].includes(next.selection.action));
  const delegated = Boolean(next && value.delegation?.active && value.delegation.shotIds.includes(next.shotId));
  const waiting = assessmentPending && value.mode === 'user-confirmation' && !delegated;
  const nextContext = next && !value.stopped ? directorProductionGenerationContext(project, next.shotId) : null;
  const materials = next ? directorMaterialPreparation(project, next.shotId) : null;
  return { enabled: true, contractVersion: value.contractVersion, mode: value.mode, planning, materials, scenesAccepted, aiWorkRemaining: !value.stopped && !complete && !waiting,
    phase: value.stopped ? 'stopped' : !planning.ready ? 'planning-check-required' : complete ? 'production-scenes-accepted'
      : scenesAccepted ? 'prepare-final-assembly' : waiting ? 'awaiting-scene-choice' : assessmentPending ? 'automatic-scene-assessment' : 'prepare-next-scene', complete,
    nextShotId: next?.shotId || null, pendingPresentation: assessmentPending ? copy(next.presentation) : null,
    ...(next?.selection && next.presentation && selectionApplies(next) ? { lastSceneDecision: { shotId: next.shotId, presentationId: next.presentation.id,
      operationId: next.presentation.operationId, action: next.selection.action, choiceId: next.selection.id } } : {}),
    meaningReviewContext: meaningReviewContext(project, next?.shotId || shots(project).at(-1)?.id),
    normalChoiceWait: Boolean(waiting),
    connectionReview: next && value.contractVersion === 2 && value.connectionReviewVersion === 1 && shots(project).findIndex(shot=>shot.id===next.shotId)>0 ? {
      required:true, currentSceneOperationId:assessmentPending?next.presentation.operationId:null,
      ...(assessmentPending ? {prepare:{toolName:'awiw_app_director_evidence_prepare',arguments:{projectId:project.id,
        expectedRevision:project.revision,target:{kind:'scene-connection',operationId:next.presentation.operationId,windowSeconds:1},kind:'temporal',purpose:'connection'},requiresNewRequestId:true}}:{}),
      scope:'actual-preceding-end-and-current-start-plus-story-state-not-a-user-approval',
      nextAction:'inspect-both-current-source-windows-and-save-connection-judgment'} : {required:false},
    nextGenerationInput: planning.ready && materials?.ready && nextContext && !assessmentPending ? { shotId: next.shotId,
      ...(nextContext.continuityContext ? { continuity: { context: nextContext.continuityContext, fingerprint: nextContext.fingerprint } } : {}) } : null,
    nextReferencePreparation: next && !value.stopped && !assessmentPending
      ? nextReferencePreparation(project, next.shotId, nextContext?.continuityContext) : null,
    delegation: value.delegation ? copy(value.delegation) : null,
    choices: rows.filter(item => item.selection).map(item => ({ shotId: item.shotId, ...copy(item.selection), current: item.current })),
    selectionInvalidations: rows.filter(item => item.selection?.action === 'keep' && !item.current).map(item => ({ shotId: item.shotId, choiceId: item.selection.id, reason: 'source-selection-criteria-or-predecessor-changed' })),
    maxAttemptsPerShot: value.maxAttemptsPerShot,
    attemptLimitPurpose: 'resource-stop-cap-not-a-quality-target-or-required-regeneration-count',
    cumulativePreviewPolicy: value.contractVersion === 2 ? 'scene-choice-may-precede-assembly-supplied-cumulative-prefix-must-still-be-exact' : 'legacy-prefix-required-after-first-scene',
    ...(value.contractVersion === 1 ? { compatibility: 'preserved-legacy-contract', upgradeNextAction: planning.preparation.upgradeNextAction } : {}),
    nextAction: value.stopped ? 'honor-stop' : !planning.ready ? 'inspect-current-plan-and-record-five-checks'
      : complete ? value.contractVersion === 1 ? 'finish-current-film-reviews-and-separate-final-approval' : 'present-current-result-with-production-judgments-and-output-technical-checks'
      : scenesAccepted ? 'assemble-current-accepted-scenes'
      : materials && !materials.ready ? 'prepare-and-inspect-common-and-current-shot-reference-images'
      : waiting ? 'record-explicit-scene-choice' : assessmentPending ? 'assess-current-scene-and-record-director-decision' : 'prepare-current-scene-with-accepted-continuity',
    artworkApproval: false, perceptionVerifiedByServer: false };
}

/** Rechecked before compile and actual dispatch. A returned context records
 * current selected prior results; it does not certify that an AI saw/heard them. */
export async function assertDirectorProductionGeneration(project, shotId, ports = {}, executionInput = {}) {
  const { operationGet, resolveSource, generationAttempts, actor } = ports;
  const value = readState(project);
  if (!value) return { enabled: false, continuityContext: null, fingerprint: null };
  if (value.stopped) throw error('stopped', 'The retained stop instruction remains active.');
  assertDirectorProductionPlanning(project);
  assertDirectorMaterialInventory(project);
  if (value.contractVersion === 2) {
    if (!Object.hasOwn(ports, 'actor')) throw error('actor_required', 'Use the authenticated execution actor to check this client\'s exact issued reference images before generation.');
    assertDirectorMaterialPreparation(project, shotId, { actor });
  }
  if (!Number.isSafeInteger(generationAttempts) || generationAttempts < 0) throw error('attempt_count_required', 'Read the existing execution owner attempt count for this scene before generation.');
  if (generationAttempts >= value.maxAttemptsPerShot) throw error('attempt_limit', 'The bounded scene attempt limit is reached. Preserve its results and report the unresolved problem and alternatives.');
  const previous = requirePrevious(project, value, shotId), current = assess(project, value).find(item => item.shotId === shotId);
  if (current.current || current.currentPresentation && !(selectionApplies(current) && current.selection?.action === 'revise'))
    throw error('scene_choice_required', 'Keep, explicitly request revision, or stop the exact shown scene before another generation.');
  for (const selection of previous) {
    if (typeof operationGet !== 'function') throw error('source_check_required', 'Read each exact accepted preceding candidate before generation.');
    const result = await operationGet(selection.operationId), op = result?.operation || result;
    if (!op || op.id !== selection.operationId || op.projectId !== project.id || op.shotId !== selection.shotId || op.status !== 'succeeded')
      throw error('selected_operation_stale', 'A selected preceding candidate no longer resolves to this successful current-work scene.');
    if (value.contractVersion === 2 && typeof resolveSource !== 'function')
      throw error('source_check_required', 'Resolve the exact bytes and source revision of each accepted preceding result before generation.');
    if (typeof resolveSource === 'function') {
      const actual = await resolveSource(copy(selection), copy(op));
      if (!actual || actual.sourceRevision !== selection.sourceRevision || digest(actual.source) !== digest(selection.source))
        throw error('selected_source_stale', 'A selected preceding source changed. Present and choose the current result.');
    }
  }
  const { continuityContext, fingerprint } = directorProductionGenerationContext(project, shotId);
  if (previous.length && (executionInput?.continuity?.fingerprint !== fingerprint || digest(executionInput.continuity.context) !== digest(continuityContext)))
    throw error('continuity_required', 'Use the exact current accepted-result continuity context and fingerprint returned by production workflow before generation.');
  return { enabled: true, continuityContext, fingerprint };
}
