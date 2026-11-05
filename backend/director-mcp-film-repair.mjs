import * as z from 'zod/v4';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorFilmEdit, directorFilmBasis, directorFilmReviewCurrent, directorFilmReviewPrepared, directorFilmRenderFingerprint, directorFilmReviewProfile, directorFilmActorKey } from './director-mcp-film-policy.mjs';
import { directorMcpAppliedGuidanceSchema, directorMcpRepairDecisionSchema, assertDirectorMcpAppliedGuidance } from './director-mcp-guidance.mjs';

const uuid = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
export const directorMcpFilmRepairsSchema = z.array(z.strictObject({ judgmentId: uuid,
  appliedGuidance: directorMcpAppliedGuidanceSchema, decisions: z.array(directorMcpRepairDecisionSchema).min(1).max(80),
})).min(1).max(64).refine(value => new Set(value.map(item => item.judgmentId)).size === value.length);
const copy = value => structuredClone(value);
const nonblockingAudioObserver = (review, item) => {
  const profile = review.profile?.items?.find(row => row.id === item.id), modalities = profile?.modalities || [profile?.modality];
  return profile?.reviewer === 'observer' && profile.blocker === false && modalities.length > 0
    && modalities.every(modality => ['audio', 'audiovisual'].includes(modality));
};
// Unsupported listening remains an explicitly unverified observation, not a
// repairable media defect. Only the owner's retained nonblocking profile can
// establish that exception; actual failures and unknown profiles stay blocking.
const negative = review => review.items.filter(item => item.result === 'fail'
  || item.result === 'uncertain' && item.delegationReady !== true && !nonblockingAudioObserver(review, item));
const fail = (message, extra = {}) => Object.assign(Error(message), { statusCode: 409, code: 'director_film_repair_plan_required', ...extra });
const same = (a, b) => digest(a) === digest(b);
const repairKinds = new Set(['film-edit', 'film-render', 'film-review', 'generate-shot']);
const executionGuidance = {
  generation: { nextAction: 'compare-exact-defect-repair-then-generate-current-shot',
    requiredAfterExecution: ['review-new-candidate', 'record-current-scene-decision', 'review-changed-selected-uses-and-assembly'] },
  edit: { nextAction: 'compare-exact-defect-repair-then-save-edit-and-render-verification-preview',
    requiredAfterExecution: ['render-current-edit', 'review-new-used-range', 'review-changed-boundaries-and-mix'] },
  render: { nextAction: 'compare-exact-defect-repair-then-render-current-edit',
    requiredAfterExecution: ['review-assembly-technical-result', 'review-changed-boundaries-and-mix'] },
  review: { nextAction: 'compare-exact-defect-repair-then-reassess-current-target',
    requiredAfterExecution: ['retain-current-target-judgment', 'review-changed-selected-uses-and-assembly'] },
  selection: { nextAction: 'repair-and-reassess-selected-use-before-keep',
    selectionRecovery: 'Keeping a scene is not corrective execution. awiw_app_director_plan_save does not accept repairs. Use the existing repair or reassessment path: awiw_app_director_shot_generate or awiw_app_director_edit_save carries applicable repairs for corrective media; awiw_app_director_review_save records supported additional observation or reassessment. Inspect the actual selected use and its incoming connection before presenting and keeping it. A declaration alone cannot resolve an actual failure. Keeping a valid predecessor does not resolve its outgoing boundary failure.',
    requiredAfterExecution: ['preserve-unresolved-boundary-observations', 'review-changed-selected-uses-and-assembly'] },
  'not-selected': { nextAction: 'read-exact-observation-and-select-corrective-execution', requiredAfterExecution: [] },
};
const audioFields = ['cueId', 'source', 'sourceRevision', 'sourceIn', 'sourceOut', 'timelineStart', 'gainDb', 'fadeIn', 'fadeOut'];
const audioValue = cue => cue ? Object.fromEntries(audioFields.map(key => [key, cue[key]])) : null;
const audioRange = cue => cue && ({ start: cue.timelineStart, end: cue.timelineStart + cue.sourceOut - cue.sourceIn });
const overlap = (left, right) => left && right && left.start < right.end && right.start < left.end;
const negativeAudio = review => negative(review).map(item => review.profile?.items?.find(profile => profile.id === item.id))
  .filter(item => item && (item.modalities || [item.modality]).some(modality => ['audio', 'audiovisual'].includes(modality)));
const audioEditTouches = (review, action) => ['render', 'boundary'].includes(review.target.kind) && negativeAudio(review).some(profile => action.audioOriginalChanged
  || (action.audioChangedRanges || []).some(selected => review.target.kind === 'render' || overlap(profile.range, selected)));

function resolvesObservation(review, observation) {
  if (!(directorFilmReviewCurrent(review, review.basisFingerprint) || directorFilmReviewPrepared(review, review.basisFingerprint))) return false;
  const defects = negative(observation);
  // An assembly-only profile cannot resolve a removed scene criterion merely
  // by omitting it. Every original defect needs its own exact follow-up pass;
  // unrelated unsupported observations may remain explicitly unverified.
  return defects.length > 0 && defects.every(item => {
    const before = observation.profile?.items?.find(profile => profile.id === item.id);
    const after = review.profile?.items?.find(profile => profile.id === item.id);
    return before && after && same([...(before.modalities || [before.modality])].sort(), [...(after.modalities || [after.modality])].sort())
      && (!before.checkKind || before.checkKind === after.checkKind) && (!after.serverCheck || after.serverCheck.result === 'pass')
      && review.items.some(result => result.id === item.id && result.result === 'pass');
  });
}

/** Fail observations are immutable facts. Repair plans are separately journaled execution inputs. */
export function createDirectorFilmRepairPolicy({ db, resolveTarget, generation, readGuidanceRecipe }) {
  const reviews = id => db.prepare('SELECT payload FROM director_external_reviews WHERE project_id=? ORDER BY rowid DESC').all(id).map(row => JSON.parse(row.payload));
  const revision = requestId => db.prepare('SELECT applied_revision FROM director_authoring_requests WHERE request_id=?').get(requestId)?.applied_revision;
  function context(value, resolved) {
    const edit = directorFilmEdit(value), target = resolved.target;
    const applicable = target.kind === 'placement' || ['render', 'boundary'].includes(target.kind)
      && edit.currentRenderOperationId === (target.operationId || target.renderOperationId)
      && resolved.render.snapshot.renderPlanFingerprint === directorFilmRenderFingerprint(value);
    return { currentTargetAtObservation: applicable, editVersion: edit.editVersion, renderPlanFingerprint: directorFilmRenderFingerprint(value) };
  }
  function impact(value, resolved, items) {
    const edit = directorFilmEdit(value), target = resolved.target, scope = context(value, resolved);
    const observation = { items, profile: directorFilmReviewProfile({ project: value, ...resolved }) };
    if (!scope.currentTargetAtObservation || !negative(observation).length) return undefined;
    const placementIds = target.kind === 'placement' ? [target.placementId] : target.kind === 'boundary'
      ? [target.leftPlacementId, target.rightPlacementId] : edit.placements.map(item => item.id);
    return { affectsCurrentCompletion: true, ...scope,
      placementIds, shotIds: edit.placements.filter(item => placementIds.includes(item.id)).map(item => item.shotId),
      defectIds: negative(observation).map(item => item.id) };
  }
  function journalPlans(id, judgmentId) {
    return db.prepare('SELECT request_id,kind,applied_revision,input_json,operation_id FROM director_authoring_requests WHERE project_id=? ORDER BY applied_revision DESC').all(id)
      .filter(row => repairKinds.has(row.kind)).flatMap(row => {
        const input = JSON.parse(row.input_json);
        return (input.repairs || []).filter(item => item.judgmentId === judgmentId).map(plan => ({ requestId: row.request_id, kind: row.kind,
          revision: row.applied_revision, operationId: row.operation_id, input, plan }));
      });
  }
  function ownedRecord(table, projectId, id) {
    if (!id) return null;
    const row = db.prepare(`SELECT payload FROM ${table} WHERE project_id=? AND id=?`).get(projectId, id);
    return row ? JSON.parse(row.payload) : null;
  }
  function candidateReassessment(value, observation, resolved, retained) {
    try {
      const defects = negative(observation);
      // Reinspection can clarify an uncertainty, never erase an actual failure.
      if (observation.target.kind !== 'candidate' || !defects.length || defects.some(item => item.result !== 'uncertain')) return false;
      const currentBasis = directorFilmBasis(value, resolved);
      const current = retained.find(review => same(review.target, observation.target) && review.basisFingerprint === currentBasis
        && review.sourceRevision === observation.sourceRevision && same(review.source, observation.source) && same(review.range, observation.range)
        && directorFilmActorKey(review.actor) === directorFilmActorKey(observation.actor));
      if (!current || !resolvesObservation(current, observation)) return false;
      if (observation.basisFingerprint === currentBasis) return true;
      if (defects.length !== 1 || defects[0].id !== 'identity-and-cast') return false;
      const resolution = current.identityScopeResolutions?.find(item => item.judgmentId === observation.id
        && item.previousBasisFingerprint === observation.basisFingerprint && item.currentBasisFingerprint === currentBasis
        && item.sourceRevision === observation.sourceRevision && same(item.source, observation.source) && same(item.range, observation.range)
        && item.authority === 'current-scene-scope-reassessment-not-source-repair' && item.perceptionVerifiedByServer === false
        && Array.isArray(item.removedSubjectIds) && item.removedSubjectIds.length > 0 && typeof item.reason === 'string' && item.reason.trim());
      const plan = current.repairs?.find(item => item.judgmentId === observation.id);
      if (!resolution || !plan || plan.decisions?.length !== 1 || plan.decisions[0].defectId !== 'identity-and-cast'
        || plan.decisions[0].chosenAction !== 'reuse' || !plan.decisions[0].reason?.trim()) return false;
      // Only the owner can create this receipt after current evidence and the
      // actual shot-scope change have been checked. Require its exact journaled
      // review input too; an unrelated flat reuse decision is not a resolution.
      const previousRevision = revision(observation.requestId), currentRevision = revision(current.requestId);
      return Number.isSafeInteger(previousRevision) && Number.isSafeInteger(currentRevision) && currentRevision > previousRevision
        && journalPlans(value.id, observation.id).some(row => row.kind === 'film-review' && row.requestId === current.requestId
          && same(row.plan, plan));
    } catch { return false; } // A malformed receipt must preserve the observation.
  }
  const clipMatches = (clip, placement) => clip && clip.placementId === placement.id && clip.candidateOperationId === placement.operationId
    && clip.shotId === placement.shotId && clip.sourceRevision === placement.sourceRevision
    && clip.sourceIn === placement.sourceIn && clip.sourceOut === placement.sourceOut
    && same(clip.colorTransform ?? null, placement.colorTransform ?? null);
  const sameClip = (left, right) => left && right && ['placementId', 'candidateOperationId', 'shotId', 'sourceRevision', 'sourceIn', 'sourceOut']
    .every(field => left[field] === right[field]) && same(left.colorTransform ?? null, right.colorTransform ?? null);
  function reassessmentCovers(value, observation, target) {
    const previous = observation.target;
    if (target.kind === 'placement') {
      if (previous.kind === 'placement') return previous.placementId === target.placementId;
      return previous.kind === 'candidate' && directorFilmEdit(value).placements.some(item => item.id === target.placementId && item.operationId === previous.operationId);
    }
    if (target.kind === 'candidate') return previous.kind === 'candidate' && target.operationId === previous.operationId
      || previous.kind === 'placement' && directorFilmEdit(value).placements.some(item => item.id === previous.placementId && item.operationId === target.operationId);
    if (target.kind === 'boundary') return previous.kind === 'boundary' && previous.leftPlacementId === target.leftPlacementId
      && previous.rightPlacementId === target.rightPlacementId;
    if (target.kind !== 'render') return false;
    const render = ownedRecord('director_external_film_operations', value.id, target.operationId), clips = render?.snapshot?.clips || [];
    if (previous.kind === 'candidate') return clips.some(item => item.candidateOperationId === previous.operationId);
    const placementIds = observation.completionImpact?.placementIds;
    if (!placementIds?.length || !placementIds.every(id => clips.some(clip => clip.placementId === id))) return false;
    if (previous.kind === 'boundary') {
      const left = clips.findIndex(clip => clip.placementId === previous.leftPlacementId);
      return left >= 0 && clips[left + 1]?.placementId === previous.rightPlacementId;
    }
    return true;
  }
  function effectApplied(value, plan, review, observation) {
    if (!reassessmentCovers(value, observation, review.target)) return false;
    const renderId = review.target.kind === 'boundary' ? review.target.renderOperationId : review.target.kind === 'render' ? review.target.operationId : null;
    const render = renderId && ownedRecord('director_external_film_operations', value.id, renderId);
    let clips;
    if (renderId) {
      if (render?.status !== 'succeeded' || render.result?.saveStatus !== 'saved'
        || render.snapshot.renderPlanFingerprint !== review.completionContext?.renderPlanFingerprint) return false;
      clips = render.snapshot.clips;
    } else {
      // Candidate/placement passes are useful during scene production, before a
      // cumulative render exists. Bind them to the actual selected exact use.
      const selected = directorFilmEdit(value).placements.filter(item => (review.target.kind === 'placement'
        ? item.id === review.target.placementId : item.operationId === review.target.operationId)
        && !item.colorTransform
        && item.sourceRevision === review.sourceRevision && same(item.source, review.source)
        && (review.target.kind === 'placement' ? item.sourceIn === review.range.start && item.sourceOut === review.range.end
          : item.sourceIn >= review.range.start && item.sourceOut <= review.range.end));
      if (!selected.length) return false;
      clips = selected.map(item => ({ placementId: item.id, candidateOperationId: item.operationId, shotId: item.shotId,
        sourceRevision: item.sourceRevision, sourceIn: item.sourceIn, sourceOut: item.sourceOut,
        ...(item.colorTransform ? { colorTransform: copy(item.colorTransform) } : {}) }));
    }
    if (plan.kind === 'generate-shot') {
      const generated = ownedRecord('director_external_operations', value.id, plan.operationId);
      return generated?.status === 'succeeded' && clips.some(clip => clip.candidateOperationId === generated.id);
    }
    if (plan.kind === 'film-render') {
      const executed = ownedRecord('director_external_film_operations', value.id, plan.operationId);
      return executed?.status === 'succeeded' && executed.result?.saveStatus === 'saved'
        && executed.snapshot.renderPlanFingerprint === review.completionContext?.renderPlanFingerprint
        && (render ? executed.id === render.id : clips.every(clip => executed.snapshot.clips.some(item => sameClip(item, clip))));
    }
    if (plan.kind === 'film-review') {
      const row = db.prepare("SELECT payload FROM director_external_reviews WHERE project_id=? AND json_extract(payload,'$.requestId')=?").get(value.id, plan.requestId);
      const reassessment = row && JSON.parse(row.payload);
      return Boolean(reassessment?.completionContext?.currentTargetAtObservation && resolvesObservation(reassessment, observation)
        && reassessmentCovers(value, observation, reassessment.target));
    }
    const impact = ownedRecord('director_external_film_impacts', value.id, plan.requestId);
    if (!impact?.changed) return false;
    const scope = observation.target.kind === 'render' ? null : observation.target.kind === 'candidate'
      ? directorFilmEdit(value).placements.filter(item => item.operationId === observation.target.operationId).map(item => item.id)
      : observation.completionImpact?.placementIds || [];
    const effects = db.prepare('SELECT payload FROM director_external_film_impact_items WHERE project_id=? AND impact_id=?').all(value.id, plan.requestId)
      .map(row => JSON.parse(row.payload));
    const visualEffects = effects.filter(item => item.kind === 'placement' && (!scope || scope.includes(item.id))
      && item.reasons.some(reason => reason !== 'nominal-timeline-start-changed'));
    const audioItems = negativeAudio(observation), audioEffects = render && audioItems.length && ['render', 'boundary'].includes(observation.target.kind)
      ? effects.filter(item => item.kind === 'audio-original' && !same(item.before || { muted: false, gainDb: 0 }, item.after || { muted: false, gainDb: 0 })
        || item.kind === 'audio-cue' && !same(audioValue(item.before), audioValue(item.after))
          && (observation.target.kind === 'render' || audioItems.some(profile => overlap(profile.range, audioRange(item.before)) || overlap(profile.range, audioRange(item.after))))) : [];
    return visualEffects.length + audioEffects.length > 0
      && visualEffects.every(effect => effect.after ? clips.some(clip => clipMatches(clip, effect.after)) : !clips.some(clip => clip.placementId === effect.id))
      && audioEffects.every(effect => effect.kind === 'audio-original' ? same(render.snapshot.audioMix?.original ?? null, effect.after)
        : effect.after ? same(audioValue(render.snapshot.audioMix?.cues.find(cue => cue.cueId === effect.id)), audioValue(effect.after))
          : !render.snapshot.audioMix?.cues.some(cue => cue.cueId === effect.id));
  }
  // Source-bound ASR investigations may identify a candidate defect before it
  // has a current placement. Reuse the existing repair journal and follow-up
  // review checks without treating a newer declaration as a physical repair.
  function resolutionFor(value, judgmentId) {
    const observation = ownedRecord('director_external_reviews', value.id, judgmentId);
    if (!observation || !negative(observation).length) return { resolved: false };
    const observedRevision = revision(observation.requestId);
    const plans = journalPlans(value.id, judgmentId).filter(plan => plan.revision > observedRevision && plan.kind !== 'film-review');
    const seen = new Set();
    const passes = reviews(value.id).filter(review => {
      const key = digest({ target: review.target, basis: review.basisFingerprint });
      if (seen.has(key)) return false;
      seen.add(key);
      return resolvesObservation(review, observation);
    });
    for (const plan of [...plans].reverse()) for (const review of passes) {
      if (revision(review.requestId) < plan.revision) continue;
      const changed = review.sourceRevision !== observation.sourceRevision || !same(review.source, observation.source)
        || !same(review.range, observation.range)
        || review.completionContext?.renderPlanFingerprint !== observation.completionContext?.renderPlanFingerprint;
      if (!changed) continue;
      let applied = effectApplied(value, plan, review, observation);
      if (!applied && plan.kind === 'generate-shot' && observation.target.kind === 'candidate') {
        const generated = ownedRecord('director_external_operations', value.id, plan.operationId);
        const original = generation(value.id, observation.target.operationId);
        const candidate = review.target.kind === 'candidate' ? review.target.operationId
          : review.target.kind === 'placement' ? directorFilmEdit(value).placements.find(item => item.id === review.target.placementId)?.operationId : null;
        applied = generated?.status === 'succeeded' && generated.shotId === original.shotId && candidate === generated.id;
      }
      if (applied) return { resolved: true, repairRequestId: plan.requestId, resolutionJudgmentId: review.id,
        scope: 'retained-repair-execution-and-scoped-reassessment-not-current-file-validity' };
    }
    return { resolved: false, ...(plans[0] ? { repairRequestId: plans[0].requestId } : {}),
      nextAction: plans.length ? 'recheck-actual-repair-result' : 'compare-repair-choice-before-targeted-execution' };
  }
  function status(value, wholeReview) {
    const retained = reviews(value.id), scopePasses = retained.filter(item => (item.target.kind === 'candidate' || item.completionContext?.currentTargetAtObservation)
      && (directorFilmReviewCurrent(item, item.basisFingerprint) || directorFilmReviewPrepared(item, item.basisFingerprint)));
    if (wholeReview && (directorFilmReviewCurrent(wholeReview, wholeReview.basisFingerprint) || directorFilmReviewPrepared(wholeReview, wholeReview.basisFingerprint))) scopePasses.push(wholeReview);
    const observations = retained.filter(item => item.completionImpact?.affectsCurrentCompletion && negative(item).length).map(item => {
      const observedRevision = revision(item.requestId), plans = journalPlans(value.id, item.id).filter(row => row.revision > observedRevision);
      const resolution = [...plans].sort((a, b) => a.revision - b.revision).flatMap(plan => scopePasses.filter(review => resolvesObservation(review, item) && revision(review.requestId) >= plan.revision
        && effectApplied(value, plan, review, item)).map(review => ({ plan, review })))[0];
      const resolved = Boolean(resolution), plan = resolution?.plan || plans[0];
      return { judgmentId: item.id, target: copy(item.target), defectIds: negative(item).map(row => row.id),
        state: resolved ? 'resolved-in-retained-repair-and-review-history' : plan ? 'awaiting-verified-repair-effect-and-current-review' : 'repair-plan-required',
        resolutionScope: 'exact-defect-repair-and-scoped-review-history-not-current-file-validity',
        resolved, ...(resolution ? { resolutionJudgmentId: resolution.review.id } : {}), ...(plan ? { repairRequestId: plan.requestId } : {}) };
    });
    return { observations, unresolvedObservationIds: observations.filter(item => !item.resolved).map(item => item.judgmentId) };
  }
  function summary(value, wholeReview) {
    const result = status(value, wholeReview), maximum = 12;
    const retained = reviews(value.id), seenCandidates = new Set(), candidateContexts = retained.flatMap(review => {
      if (review.target.kind !== 'candidate' || !negative(review).length) return [];
      const key = digest({ target: review.target, basis: review.basisFingerprint });
      const actualFailure = negative(review).some(item => item.result === 'fail');
      if (!actualFailure && seenCandidates.has(key)) return [];
      if (!actualFailure) seenCandidates.add(key);
      try {
        const op = generation(value.id, review.target.operationId), shot = value.plan?.shots?.find(item => item.id === op.shotId);
        const source = op.origin === 'registered-asset-adoption' ? op.source
          : { kind: 'job', environmentId: op.snapshot.environmentId, promptId: op.result.promptId, fileIndex: op.result.fileIndex };
        const sourceRevision = op.sourceRevision || op.result?.measurement?.revision;
        if (!shot || !same(source, review.source) || sourceRevision && sourceRevision !== review.sourceRevision || !same(op.snapshot.visibleRange, review.range)) return [];
        const resolved = { target: review.target, source, sourceRevision: review.sourceRevision, range: review.range, shot };
        if (candidateReassessment(value, review, resolved, retained)) return [];
        const currentBasis = directorFilmBasis(value, resolved);
        return [repairContext(value, review, { observationStatus: currentBasis === review.basisFingerprint ? 'current-criteria-unverified-source' : 'historical-for-repair-only' })];
      } catch { return []; } // A record from an unavailable ownership scope is not a repair candidate.
    });
    return { observationCount: result.observations.length, unresolvedObservationCount: result.unresolvedObservationIds.length,
      observations: result.observations.slice(0, maximum).map(item => ({ ...item, defectIds: item.defectIds.slice(0, 8), defectCount: item.defectIds.length,
        readReference: { projectId: value.id, kind: 'review', recordId: item.judgmentId, offset: 0, limit: 10 } })),
      observationsTruncated: result.observations.length > maximum, unresolvedObservationIds: result.unresolvedObservationIds.slice(0, maximum),
      unresolvedObservationIdsTruncated: result.unresolvedObservationIds.length > maximum,
      candidateRepairContexts: candidateContexts.slice(0, maximum), candidateRepairContextCount: candidateContexts.length,
      candidateRepairContextsTruncated: candidateContexts.length > maximum,
      observationHistoryReadReference: { projectId: value.id, kind: 'reviews', offset: 0, limit: 10 } };
  }
  function repairContext(value, review, { observationStatus = 'retained-applicable-observation', action } = {}) {
    const executionKind = Object.hasOwn(executionGuidance, action?.kind) ? action.kind : 'not-selected';
    return { judgmentId: review.id, target: copy(review.target), defectIds: negative(review).map(item => item.id).slice(0, 32),
      observationStatus, observedSourceRevision: review.sourceRevision, observedRange: copy(review.range),
      reviewReadReference: { toolName: 'awiw_app_director_film_record_get', arguments: { projectId: value.id, kind: 'review', recordId: review.id, offset: 0, limit: 10 } },
      guidanceReadReference: { toolName: 'awiw_app_director_guidance_get', arguments: { topic: 'repair-choice' } },
      readReferences: ['project_get', 'film_get'].map(name => ({ toolName: 'awiw_app_director_' + name, arguments: { projectId: value.id } })),
      sourceVerification: action?.kind === 'edit' ? 'current-edit-sources-probed-before-repair-validation' : 'pending-current-owner-source-probe',
      ...(action?.kind === 'edit' ? { selectedPlacements: action.afterPlacements.filter(item => review.target.kind !== 'candidate' || item.operationId === review.target.operationId)
        .slice(0, 16).map(item => ({ placementId: item.id, operationId: item.operationId, sourceRevision: item.sourceRevision, range: { start: item.sourceIn, end: item.sourceOut } })) } : {}),
      executionKind, ...copy(executionGuidance[executionKind]),
      ...(executionKind === 'edit' ? { requiredAfterEdit: ['review-new-used-range', 'review-changed-boundaries-and-mix'] } : {}),
      originalJudgmentPreserved: true, creativePassInferred: false,
      instruction: 'The client supplies options, assessments, chosenAction and reason for each exact defect, consistent with this execution. Read the current plan, production checkpoint, recipe, references, todo and policy before a generation. A historical judgment is repair-planning evidence only; no corrective execution resolves the original failure or establishes a quality pass without the required new review.' };
  }
  function selectedRangeReassessed(value, observation, action) {
    // This resolves only whether the exact changed use may be selected now;
    // it never rewrites or passes the failed full original candidate.
    if (same(observation.range, action.range)) return false;
    const selected = directorFilmEdit(value).placements.find(item => item.operationId === action.operationId
      && item.sourceRevision === action.sourceRevision && same(item.source, action.source)
      && item.sourceIn === action.range.start && item.sourceOut === action.range.end);
    if (!selected) return false;
    const retained = reviews(value.id), seen = new Set();
    const currentReviews = retained.filter(review => {
      const key = digest({ target: review.target, basis: review.basisFingerprint });
      if (seen.has(key)) return false;
      seen.add(key); return true;
    });
    const observedRevision = revision(observation.requestId);
    return journalPlans(value.id, observation.id).filter(plan => plan.revision > observedRevision).some(plan => currentReviews.some(review =>
      review.target.kind === 'placement' && review.target.placementId === selected.id
      && review.completionContext?.currentTargetAtObservation
      && review.sourceRevision === action.sourceRevision && same(review.source, action.source) && same(review.range, action.range)
      && revision(review.requestId) >= plan.revision && resolvesObservation(review, observation) && effectApplied(value, plan, review, observation)));
  }
  function affects(review, value, action) {
    const target = review.target, edit = directorFilmEdit(value), changed = action.changedPlacementIds || [];
    if(target.kind==='scene-connection'){
      if(action.kind==='generation')return generation(value.id,target.operationId).shotId===action.shotId;
      if(action.kind==='selection')return action.operationId===target.operationId&&review.items.some(item=>item.id==='edit-continuity'&&item.result==='fail');
      return false; // Pair review does not block making a corrective preview.
    }
    if (action.kind === 'selection') {
      const selected = generation(value.id, action.operationId);
      const sameSourceRange = review.sourceRevision === action.sourceRevision && same(review.source, action.source) && same(review.range, action.range);
      if (target.kind === 'candidate') return target.operationId === selected.id && review.sourceRevision === action.sourceRevision
        && same(review.source, action.source) && overlap(review.range, action.range) && !selectedRangeReassessed(value, review, action);
      const selectedUse = placement => placement.operationId === selected.id && placement.sourceRevision === action.sourceRevision
        && placement.sourceIn === action.range.start && placement.sourceOut === action.range.end;
      if (target.kind === 'placement') return sameSourceRange && edit.placements.some(item => item.id === target.placementId && selectedUse(item));
      // A boundary judges the incoming use in relation to its predecessor.
      // Re-selecting an independently reviewed predecessor must remain possible
      // while repairing its successor; it neither adopts nor resolves that cut.
      // Candidate/placement defects above still block the predecessor itself.
      return target.kind === 'boundary' && edit.placements.some(item => item.id === target.rightPlacementId && selectedUse(item));
    }
    if (action.kind === 'generation') {
      if (target.kind === 'candidate') return generation(value.id, target.operationId).shotId === action.shotId;
      return review.completionImpact?.shotIds?.includes(action.shotId) && target.kind !== 'render';
    }
    if (action.kind === 'edit') {
      if (target.kind === 'candidate') return (action.introducedOperations || []).includes(target.operationId);
      if (target.kind === 'placement') return changed.includes(target.placementId);
      const audioAffected = audioEditTouches(review, action);
      if (target.kind === 'boundary') return changed.includes(target.leftPlacementId) || changed.includes(target.rightPlacementId)
        || (action.removedBoundaries || []).includes(target.leftPlacementId + ':' + target.rightPlacementId) || audioAffected;
      return target.kind === 'render' && audioAffected; // Unrelated edits cannot be inferred to repair a semantic whole-Film defect.
    }
    return action.kind === 'render' && target.kind === 'render' && edit.currentRenderOperationId === target.operationId;
  }
  async function applicable(value, action) {
    const found = reviews(value.id), seen = new Set(), candidateSeen = new Set(), current = [], retainedCandidates = [], resolvedTargets = new Map(); let wholeReview;
    for (const review of found) {
      const key = digest(review.target);
      try {
        if (!resolvedTargets.has(key)) resolvedTargets.set(key, Promise.resolve().then(() => resolveTarget(value, review.target)));
        const resolved = await resolvedTargets.get(key);
        // A plan edit changes creative criteria, not the immutable source defect.
        // Keep a separately compared correction linked to the exact retained
        // candidate. New criteria never turn its original failure into a pass.
        if (['edit', 'generation', 'selection', 'review'].includes(action.kind) && review.target.kind === 'candidate'
          && same(review.source, resolved.source) && review.sourceRevision === resolved.sourceRevision && same(review.range, resolved.range)) {
          const candidateKey = digest({ target: review.target, basis: review.basisFingerprint });
          const defects = negative(review), actualFailure = defects.some(item => item.result === 'fail');
          if (defects.length && (actualFailure || !candidateSeen.has(candidateKey))) {
            if (!actualFailure) candidateSeen.add(candidateKey);
            if ((action.kind === 'review' || affects(review, value, action)) && !candidateReassessment(value, review, resolved, found))
              retainedCandidates.push(review);
          }
        }
        if (seen.has(key)) continue;
        if (directorFilmBasis(value, resolved) !== review.basisFingerprint) continue;
        seen.add(key); if (negative(review).length) current.push(review);
        if (review.target.kind === 'render' && directorFilmEdit(value).currentRenderOperationId === review.target.operationId) wholeReview = review;
      } catch { /* An obsolete source/target is not a current negative judgment. */ }
    }
    const repairStatus = status(value, wholeReview), unresolved = new Set(repairStatus.unresolvedObservationIds);
    const formallyResolved = new Set(repairStatus.observations.filter(item => item.resolved).map(item => item.judgmentId));
    const retained = found.filter(item => unresolved.has(item.id));
    const investigated = (directorFilmEdit(value).audioInvestigations || []).filter(item => item.classification === 'actual-defect'
      && !resolutionFor(value, item.defectReviewId).resolved).map(item => ownedRecord('director_external_reviews', value.id, item.defectReviewId))
      .filter(item => item && negative(item).length);
    // A later unsupported observation cannot erase an actual sound defect.
    // Keep the original fail until its existing linked repair/review contract
    // resolves it; a new basis or an uncertain result is not that resolution.
    const observerFailures = found.filter(review => review.items.some(item => item.result === 'fail' && nonblockingAudioObserver(review, item))
      && !formallyResolved.has(review.id) && !resolutionFor(value, review.id).resolved);
    const relevant = [...new Map([...current, ...retained, ...retainedCandidates, ...investigated, ...observerFailures].map(item => [item.id, item])).values()];
    return { all: relevant, required: relevant.filter(item => affects(item, value, action)) };
  }
  async function validate(value, input, action, { onInputRejected } = {}) {
    const known = await applicable(value, action), supplied = input.repairs || [];
    const missing = known.required.filter(item => !supplied.some(plan => plan.judgmentId === item.id));
    const reject = (message, field, reason, nextAction, { declarationIndex, observation } = {}) => {
      const contexts = missing.length ? missing : observation ? [observation] : known.required;
      const error = fail(message, { repairIssue: { field, reason, executionKind: action.kind, nextAction,
        ...(declarationIndex !== undefined ? { declarationIndex } : {}),
        ...(observation?.projectId === value.id ? { ownedJudgmentId: observation.id } : {}) },
        requiredRepairs: missing.slice(0, 64).map(item => ({ judgmentId: item.id, target: item.target, defectIds: negative(item).map(row => row.id).slice(0, 32) })),
        repairRequirementSet: { scope: 'all-applicable-observations-for-this-execution', judgmentIds: known.required.slice(0, 64).map(item => item.id),
          missingJudgmentIds: missing.slice(0, 64).map(item => item.id), total: known.required.length, truncated: known.required.length > 64 || missing.length > 64 },
        requiredRepairContext: contexts.slice(0, 12).map(item => repairContext(value, item, { action })) });
      // Only this invocation's direct, nonmutating input rejection reaches the
      // owning caller. Source/recipe ports throwing an old Error do not.
      onInputRejected?.(error);
      throw error;
    };
    if (missing.length) reject('Record a compared repair plan for each exact known defect targeted by this execution. Ordinary unrelated edits remain available.',
      'repairs', 'missing-required-observations', 'read-current-repair-requirements');
    const recipe = supplied.some(item => item.appliedGuidance.recipeRules) ? await readGuidanceRecipe(value) : undefined;
    const allowed = action.kind === 'generation' ? ['change-seed', 'change-reference', 'change-model', 'permitted-plan-change', 'another-candidate']
      : action.kind === 'review' ? ['reuse', 'request-evidence'] : action.kind === 'render' ? ['reuse'] : ['reuse', 'trim', 'another-candidate', 'permitted-plan-change'];
    for (const [declarationIndex, plan] of supplied.entries()) {
      const observation = known.all.find(item => item.id === plan.judgmentId);
      if (!observation || !negative(observation).length) reject('Link repair plans to exact current or retained applicable failed/uncertain observations.',
        'repairs.judgmentId', 'unknown-or-inapplicable-observation', 'read-current-repair-requirements', { declarationIndex });
      if (action.kind === 'generation' && !affects(observation, value, action))
        reject('A corrective generation must target the same shot as its linked candidate or affected placement observation.',
          'repairs.judgmentId', 'generation-shot-mismatch', 'correct-generation-shot', { declarationIndex, observation });
      if (action.kind === 'review' && !reassessmentCovers(value, observation, input.target))
        reject('A corrective reassessment must cover the linked placement, actual boundary, candidate or whole-result scope. An unrelated positive target cannot resolve this defect.',
          'repairs.judgmentId', 'reassessment-target-mismatch', 'correct-reassessment-target', { declarationIndex, observation });
      const defects = negative(observation).map(item => item.id);
      if (new Set(plan.decisions.map(item => item.defectId)).size !== defects.length || plan.decisions.length !== defects.length
        || defects.some(id => !plan.decisions.some(item => item.defectId === id)))
        reject('Compare at least two distinct alternatives for every linked defect and choose an action consistent with this execution; stop is not permission to execute.',
          'repairs.decisions', 'defect-decisions-mismatch', 'complete-exact-defect-decisions', { declarationIndex, observation });
      const invalidDecision = plan.decisions.find(item => item.options.length < 2 || !allowed.includes(item.chosenAction));
      if (invalidDecision) reject('Compare at least two distinct alternatives for every linked defect and choose an action consistent with this execution; stop is not permission to execute.',
        invalidDecision.options.length < 2 ? 'repairs.decisions.options' : 'repairs.decisions.chosenAction',
        invalidDecision.options.length < 2 ? 'insufficient-alternatives' : 'execution-action-mismatch',
        invalidDecision.options.length < 2 ? 'compare-at-least-two-alternatives' : 'choose-compatible-execution-action', { declarationIndex, observation });
      if (action.kind === 'edit') {
        const scope = observation.target.kind === 'render' ? null : observation.completionImpact?.placementIds;
        const has = ids => ids.some(id => !scope || scope.includes(id));
        const observedRange = observation.range;
        const trimsCandidate = observation.target.kind === 'candidate' && action.afterPlacements.some(item => item.operationId === observation.target.operationId
          && item.sourceRevision === observation.sourceRevision && observedRange
          && item.sourceIn >= observedRange.start && item.sourceOut <= observedRange.end
          && (item.sourceIn !== observedRange.start || item.sourceOut !== observedRange.end));
        const changedAudio = audioEditTouches(observation, action);
        const trimmedAudio = audioEditTouches(observation, { audioChangedRanges: action.audioTrimRanges });
        const replacedAudio = audioEditTouches(observation, { audioChangedRanges: action.audioSourceChangedRanges });
        const trimApplied = observation.target.kind === 'candidate' ? trimsCandidate : has(action.rangeChangedPlacementIds) || trimmedAudio;
        if (!has(action.changedPlacementIds) && !action.removedBoundaries.length && !changedAudio
          || plan.decisions.some(item => item.chosenAction === 'trim' && !trimApplied
            || item.chosenAction === 'another-candidate' && !has(action.candidateChangedPlacementIds) && !replacedAudio))
          reject('The selected edit repair must perform its declared range or candidate change on the observed scope. A no-op is not a physical repair; use an explicit reassessment for reuse.',
            'repairs.decisions.chosenAction', 'edit-effect-missing', 'apply-declared-edit-change', { declarationIndex, observation });
      }
      try { assertDirectorMcpAppliedGuidance(plan.appliedGuidance, { recipe, requiredTopics: ['repair-choice'] }); }
      catch { reject('Apply the current repair-choice guidance before the corrective execution.',
        'repairs.appliedGuidance', 'current-guidance-required', 'read-current-repair-choice-guidance', { declarationIndex, observation }); }
    }
    return copy(supplied);
  }
  function editEffects(before, after, audioMix = directorFilmEdit(before).audioMix) {
    const old = directorFilmEdit(before).placements, next = after;
    const changedPlacementIds = [...new Set([...old, ...next].map(item => item.id))].filter(id => !same(old.find(item => item.id === id) || null, next.find(item => item.id === id) || null));
    const pairs = rows => rows.slice(0, -1).map((row, index) => row.id + ':' + rows[index + 1].id);
    const nextPairs = pairs(next);
    const oldMix = directorFilmEdit(before).audioMix, oldCues = oldMix?.cues || [], nextCues = audioMix?.cues || [];
    const changedCueIds = [...new Set([...oldCues, ...nextCues].map(item => item.cueId))]
      .filter(cueId => !same(audioValue(oldCues.find(item => item.cueId === cueId)), audioValue(nextCues.find(item => item.cueId === cueId))));
    const audioChangedRanges = changedCueIds.flatMap(cueId => [audioRange(oldCues.find(item => item.cueId === cueId)), audioRange(nextCues.find(item => item.cueId === cueId))].filter(Boolean));
    const changedAudioRanges = predicate => changedCueIds.flatMap(cueId => { const previous = oldCues.find(item => item.cueId === cueId), current = nextCues.find(item => item.cueId === cueId);
      return previous && current && predicate(previous, current) ? [audioRange(previous), audioRange(current)] : []; });
    return { kind: 'edit', afterPlacements: next, changedPlacementIds, audioChangedRanges,
      audioTrimRanges: changedAudioRanges((previous, current) => same(previous.source, current.source) && previous.sourceRevision === current.sourceRevision
        && (previous.sourceIn !== current.sourceIn || previous.sourceOut !== current.sourceOut)),
      audioSourceChangedRanges: changedAudioRanges((previous, current) => !same(previous.source, current.source) || previous.sourceRevision !== current.sourceRevision),
      audioOriginalChanged: !same(oldMix?.original || { muted: false, gainDb: 0 }, audioMix?.original || { muted: false, gainDb: 0 }),
      removedBoundaries: pairs(old).filter(pair => !nextPairs.includes(pair)),
      rangeChangedPlacementIds: next.filter(item => old.some(previous => previous.id === item.id && previous.operationId === item.operationId
        && (previous.sourceIn !== item.sourceIn || previous.sourceOut !== item.sourceOut))).map(item => item.id),
      candidateChangedPlacementIds: next.filter(item => !old.some(previous => previous.id === item.id && previous.operationId === item.operationId)).map(item => item.id),
      introducedOperations: next.filter(item => !old.some(previous => previous.id === item.id && previous.operationId === item.operationId
        && previous.sourceRevision === item.sourceRevision && previous.sourceIn === item.sourceIn && previous.sourceOut === item.sourceOut)).map(item => item.operationId) };
  }
  return { context, impact, status, summary, validate, editEffects, resolutionFor };
}
