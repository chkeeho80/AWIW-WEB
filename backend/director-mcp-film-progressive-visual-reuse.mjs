import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorProductionWorkflow } from './director-mcp-production.mjs';
import { directorFilmStageCoverage } from './director-mcp-film-stage-coverage.mjs';
import { directorFilmActorKey, directorFilmCriteria, directorFilmEdit } from './director-mcp-film-policy.mjs';
import { directorMcpFilmAudioMixSchema } from './director-mcp-film-audio.mjs';
import { directorMcpSoundPlanSchema } from './director-mcp-sound-plan.mjs';
import { DIRECTOR_FILM_VISUAL_IDENTITY_METHOD, DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS } from './director-mcp-film-visual-identity.mjs';

const copy = value => structuredClone(value);
const same = (left, right) => digest(left ?? null) === digest(right ?? null);
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const saved = (op, id) => op?.projectId === id && op.snapshot?.projectId === id && op.status === 'succeeded'
  && op.result?.saveStatus === 'saved' && op.result.source?.kind === 'asset' && op.result.assetId === op.result.source.assetId && hash(op.result.sourceRevision);
const visual = item => item.reviewer === 'automatic' && (item.modalities || [item.modality]).length > 0
  && (item.modalities || [item.modality]).every(value => ['pixels', 'temporal'].includes(value));
const clipKey = clip => ({ id: clip.id ?? clip.placementId, shotId: clip.shotId, operationId: clip.operationId ?? clip.candidateOperationId,
  source: clip.source, sourceRevision: clip.sourceRevision, sourceIn: clip.sourceIn, sourceOut: clip.sourceOut,
  ...(clip.colorTransform ? { colorTransform: copy(clip.colorTransform) } : {}) });
export const DIRECTOR_NATIVE_DELIVERY_SCOPE = 'retained-native-routing-v1';

/** Mechanical routing contract only. No prose, tag or role label proves what
 * the audio sounds like. The same premix intervals must be retained verbatim. */
export function directorFilmNativeDeliveryDelta(previous, current) {
  return nativeDeliveryRouting(previous, current, current?.snapshot?.audioMix);
}
function nativeDeliveryRouting(previous, current, routedMix) {
  const reject = reason => ({ eligible: false, reason });
  if (!saved(previous, current?.projectId) || !saved(current, previous?.projectId) || previous.id === current.id) return reject('two-saved-owned-renders-required');
  const descriptor = value => ({ environmentId: value.snapshot.environmentId, projectId: value.snapshot.projectId,
    clips: value.snapshot.clips, compiledClips: value.compiled?.clips, timeMap: value.compiled?.timeMap,
    requestedOptions: value.snapshot.options, outputOptions: value.compiled?.outputOptions, measurement: value.compiled?.measurement });
  if (!same(descriptor(previous), descriptor(current)) || !previous.snapshot.clips?.length) return reject('visual-render-contract-changed');
  const oldMix = previous.snapshot.audioMix;
  if (oldMix !== undefined && (!directorMcpFilmAudioMixSchema.safeParse(oldMix).success || oldMix.original?.muted !== false || oldMix.cues?.length)) return reject('native-premix-without-added-sources-required');
  const parsed = directorMcpFilmAudioMixSchema.safeParse(routedMix);
  if (!parsed.success || parsed.data.original.muted !== true || parsed.data.original.gainDb !== 0) return reject('explicit-native-remix-required');
  const mix = parsed.data;
  if (mix.cues.length !== previous.snapshot.clips.length) return reject('one-retained-native-interval-per-placement-required');
  let cursor = 0;
  for (const [index, clip] of previous.snapshot.clips.entries()) {
    const cue = mix.cues[index], duration = clip.sourceOut - clip.sourceIn;
    if (!Number.isFinite(duration) || duration <= 0 || !['ambience', 'sfx'].includes(cue.role)
      || cue.source.kind !== 'video-audio' || cue.source.assetId !== previous.result.assetId || cue.sourceRevision !== previous.result.sourceRevision
      || cue.provenance.kind !== 'video-native-audio' || cue.provenance.operationId !== previous.id
      || cue.provenance.workId !== previous.projectId || cue.provenance.parentAssetId !== previous.result.assetId
      || cue.shotId !== clip.shotId || cue.sourceIn !== cursor || cue.sourceOut !== cursor + duration || cue.timelineStart !== cursor
      || cue.dialogueIndex !== undefined || cue.castId !== undefined || cue.utteranceId !== undefined) return reject('retained-native-source-range-or-role-changed');
    cursor += duration;
  }
  if (previous.result.measurement?.duration !== cursor || current.result.measurement?.duration !== cursor) return reject('exact-native-premix-duration-required');
  return { eligible: true, scope: DIRECTOR_NATIVE_DELIVERY_SCOPE, previousOperationId: previous.id, currentOperationId: current.id,
    source: copy(previous.result.source), sourceRevision: previous.result.sourceRevision, duration: cursor,
    fingerprint: digest({ visual: descriptor(previous), previous: previous.result.sourceRevision, current: current.result.sourceRevision, mix }) };
}

function acceptedRows(project, requests) {
  if (!Array.isArray(requests) || requests.length > 2048) return null;
  const rows = [];
  for (const row of requests) {
    if (row.project_id !== project.id || !Number.isSafeInteger(row.applied_revision) || row.applied_revision < 1 || row.applied_revision > project.revision) return null;
    let input;
    try { input = JSON.parse(row.input_json); } catch { return null; }
    if (!plain(input) || input.requestId !== row.request_id || row.intent_digest !== digest({ kind: row.kind, projectId: project.id, input })) {
      // Creation uses a different identity contract and cannot supply a prior
      // sound plan or authorize one of the revisions in the delivery interval.
      if (row.kind === 'create') continue;
      return null;
    }
    rows.push({ ...row, input });
  }
  return rows.sort((left, right) => left.applied_revision - right.applied_revision);
}

function nativePlanEquivalent(old, current, delta, placements, audioMix) {
  if (!directorMcpSoundPlanSchema.safeParse(old).success || !directorMcpSoundPlanSchema.safeParse(current).success
    || old?.schemaVersion !== 2 || current?.schemaVersion !== 2 || old.original?.muted !== false || current.original?.muted !== true
    || old.cues?.length || old.shots?.length !== placements.length || current.shots?.length !== placements.length
    || current.cues?.length !== audioMix.cues.length) return false;
  for (const [index, placement] of placements.entries()) {
    const before = old.shots[index], after = current.shots[index], cue = audioMix.cues[index], planned = current.cues[index];
    if (before.shotId !== placement.shotId || after.shotId !== placement.shotId || before.native?.enabled !== true
      || !before.native.roles?.length || before.native.roles.some(role => !['ambience', 'sfx'].includes(role))
      || after.native?.enabled !== false || after.native.roles?.length || after.native.direction !== ''
      || !same([...new Set(cue.mixedNativeRoles || [cue.role])].sort(), [...new Set(before.native.roles)].sort())
      || planned.cueId !== cue.cueId || planned.route !== 'video-native-audio' || planned.shotId !== cue.shotId
      || planned.role !== cue.role || !same(planned.mixedNativeRoles || [], cue.mixedNativeRoles || [])
      || planned.sourceIn !== cue.sourceIn || planned.timelineStart !== cue.timelineStart || planned.duration !== cue.sourceOut - cue.sourceIn
      || planned.gainDb !== cue.gainDb || planned.fadeIn !== cue.fadeIn || planned.fadeOut !== cue.fadeOut
      || planned.castId !== undefined || planned.dialogueIndex !== undefined) return false;
    for (const role of before.native.roles) {
      const oldElements = (old.elements || []).filter(element => element.kind === role && element.binding?.kind === 'native'
        && (element.scope === 'whole-work' || element.shotIds?.includes(placement.shotId)));
      const currentElements = (current.elements || []).filter(element => element.kind === role && element.binding?.kind === 'cue'
        && element.binding.cueId === cue.cueId && element.scope === 'shots' && same(element.shotIds, [placement.shotId]));
      const required = oldElements.some(element => element.required === true);
      if (!oldElements.length || currentElements.length !== 1 || currentElements[0].required !== required || planned.required !== required) return false;
    }
  }
  return (old.elements || []).every(element => ['ambience', 'sfx'].includes(element.kind) && element.binding?.kind === 'native' && element.voice === undefined)
    && (current.elements || []).every(element => element.voice === undefined)
    && (current.elements || []).length === placements.reduce((sum, placement, index) => sum + old.shots[index].native.roles.length, 0)
    && delta.eligible;
}

/** A retained same-work checkpoint. This is not a reconstructed approval or a
 * new generation basis; only exact old pins can validate this read-only view. */
export function directorFilmProgressiveVisualReuseCandidate({ project, currentOperation, previousOperations, requests }) {
  const reject = reason => ({ eligible: false, reason });
  try {
    if (project?.authoring?.production?.contractVersion !== 2 || project.authoring.production.connectionReviewVersion !== 1
      || project.authoring.production.stopped || directorFilmEdit(project).currentRenderOperationId !== currentOperation?.id
      || !saved(currentOperation, project.id)
      || currentOperation.snapshot.reviewCriteriaFingerprint !== digest(directorFilmCriteria(project))) return reject('current-saved-progressive-render-required');
    const rows = acceptedRows(project, requests);
    if (!rows) return reject('accepted-journal-unavailable');
    const renderRow = rows.find(row => row.request_id === currentOperation.requestId && row.kind === 'film-render' && row.operation_id === currentOperation.id);
    if (!renderRow) return reject('current-render-request-unavailable');
    const previous = (Array.isArray(previousOperations) ? previousOperations : []).find(op => directorFilmNativeDeliveryDelta(op, currentOperation).eligible);
    if (!previous) return reject('same-native-premix-render-unavailable');
    const baseline = rows.find(row => row.request_id === previous.requestId && row.kind === 'film-render' && row.operation_id === previous.id);
    if (!baseline || baseline.applied_revision >= renderRow.applied_revision) return reject('prior-render-request-unavailable');
    const interval = rows.filter(row => row.applied_revision > baseline.applied_revision);
    if (interval.length !== project.revision - baseline.applied_revision || interval.some((row, index) => row.applied_revision !== baseline.applied_revision + index + 1
      || row.input.expectedRevision !== row.applied_revision - 1)) return reject('delivery-journal-gap');
    const oldSound = rows.filter(row => row.applied_revision <= baseline.applied_revision && row.input.soundPlan).at(-1);
    if (!oldSound) return reject('original-sound-plan-unavailable');
    const contextProject = copy(project), film = directorFilmEdit(contextProject);
    contextProject.authoring.soundPlan = copy(oldSound.input.soundPlan);
    contextProject.authoring.film = { ...film, currentRenderOperationId: previous.id };
    if (previous.snapshot.audioMix === undefined) delete contextProject.authoring.film.audioMix;
    else contextProject.authoring.film.audioMix = copy(previous.snapshot.audioMix);
    const delta = directorFilmNativeDeliveryDelta(previous, currentOperation);
    if (!same(film.placements.map(clipKey), previous.snapshot.clips.map(clipKey))
      || !same(film.audioMix, currentOperation.snapshot.audioMix)
      || previous.snapshot.reviewCriteriaFingerprint !== digest(directorFilmCriteria(contextProject))
      || !directorProductionWorkflow(contextProject).complete) return reject('original-scene-checkpoint-stale');
    let soundChanged = false, editChanged = false, activeSound = contextProject.authoring.soundPlan, activeMix = previous.snapshot.audioMix;
    for (const [index, row] of interval.entries()) {
      const input = row.input;
      if (row.kind === 'plan-save') {
        if (Object.keys(input).some(key => !['requestId', 'expectedRevision', 'soundPlan'].includes(key)) || !input.soundPlan) return reject('generation-or-story-intent-changed');
        const nextEdit = interval.slice(index + 1).find(next => next.kind === 'film-edit');
        if (!nextEdit || !nativePlanEquivalent(contextProject.authoring.soundPlan, input.soundPlan,
          nativeDeliveryRouting(previous, currentOperation, nextEdit.input.audioMix), film.placements, nextEdit.input.audioMix)) return reject('native-sound-intent-or-role-changed');
        activeSound = input.soundPlan;
        soundChanged = true;
      } else if (row.kind === 'film-edit') {
        if (Object.keys(input).some(key => !['requestId', 'expectedRevision', 'placements', 'audioMix', 'reason', 'revisionFeedback'].includes(key))
          || !same(input.placements, film.placements.map(({ source, ...placement }) => { void source; return placement; }))
          || !nativePlanEquivalent(contextProject.authoring.soundPlan, activeSound,
            nativeDeliveryRouting(previous, currentOperation, input.audioMix), film.placements, input.audioMix)) return reject('video-edit-or-audio-source-changed');
        activeMix = input.audioMix;
        editChanged = true;
      } else if (row.kind === 'film-render') {
        if (Object.keys(input).some(key => !['requestId', 'expectedRevision', 'options'].includes(key)) || !same(input.options, previous.snapshot.options)) return reject('output-options-changed');
      } else if (!['film-deliver', 'film-review', 'film-next-actions', 'film-evidence'].includes(row.kind)) return reject('unsupported-intervening-change');
    }
    if (!soundChanged || !editChanged || !same(activeMix, film.audioMix) || !same(activeSound, project.authoring.soundPlan)
      || !nativePlanEquivalent(contextProject.authoring.soundPlan, project.authoring.soundPlan, delta, film.placements, film.audioMix)) return reject('explicit-native-delivery-change-required');
    return { eligible: true, reason: 'retained-native-delivery-candidate', contextProject, previousOperationId: previous.id,
      baselineRevision: baseline.applied_revision, currentRevision: project.revision, deliveryDelta: delta,
      requestIds: interval.map(row => row.request_id), originalSoundPlanRequestId: oldSound.request_id };
  } catch { return reject('retained-progressive-context-invalid'); }
}

function identityMatches(proof, previous, current) {
  if (!plain(proof) || proof.schemaVersion !== 1 || proof.methodVersion !== DIRECTOR_FILM_VISUAL_IDENTITY_METHOD || proof.identical !== true
    || proof.actualAiPerception !== false || proof.audioVerified !== false || proof.approvalGranted !== false
    || !hash(proof.receiptDigest) || !hash(proof.frameTimelineDigest) || !hash(proof.visualCompilationDigest)
    || !Number.isSafeInteger(proof.frameCount) || proof.frameCount < 1 || proof.frameCount > DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS.packets) return false;
  const { receiptDigest, ...body } = proof;
  if (digest(body) !== receiptDigest) return false;
  for (const [part, op] of [[proof.previous, previous], [proof.current, current]]) if (part?.renderOperationId !== op.id
    || part.assetId !== op.result.assetId || part.sourceRevision !== op.result.sourceRevision || !hash(part.sha256) || !hash(part.videoDigest)
    || !Number.isSafeInteger(part.packetCount) || part.packetCount < 1 || part.packetCount > DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS.packets) return false;
  return proof.previous.videoDigest === proof.current.videoDigest && proof.previous.packetCount === proof.current.packetCount;
}

/** The original selection/review/evidence owners still validate all references.
 * No review or current pass is inserted, copied, reattributed or made mutable. */
export async function verifyDirectorFilmProgressiveVisualReuse(input) {
  const reject = reason => ({ verified: false, reason });
  try {
    const candidate = directorFilmProgressiveVisualReuseCandidate(input);
    if (!candidate.eligible) return reject(candidate.reason);
    const { project, currentOperation, previousOperations, reviews, read, assess, media } = input;
    if (!Array.isArray(reviews) || reviews.length > 1024 || typeof read !== 'function' || typeof assess !== 'function'
      || typeof media?.compareVisualIdentity !== 'function') return reject('authoritative-stage-history-or-media-port-required');
    const before = digest({ project, currentOperation, previousOperations, reviews, requests: input.requests });
    const coverage = await directorFilmStageCoverage(candidate.contextProject, { read, assess });
    if (!coverage.applicable || !coverage.complete) return reject('original-stage-references-unavailable');
    const reviewIds = [...coverage.sceneRefs, ...coverage.connectionRefs].map(ref => ref.reviewId), visualReferences = [];
    for (const reviewId of reviewIds) {
      const review = read('reviews', reviewId, project.id), index = reviews.findIndex(value => value.id === reviewId && same(value, review));
      const choice = candidate.contextProject.authoring.production.selections.find(value => value.assessment?.reviewId === reviewId || value.assessment?.connection?.reviewId === reviewId);
      if (index < 0 || !choice || directorFilmActorKey(choice.actor) !== directorFilmActorKey(review.actor)) return reject('original-review-or-actor-missing');
      const selected = review.profile?.items?.filter(visual) || [];
      if (!selected.length || selected.some(item => review.items.find(value => value.id === item.id)?.result !== 'pass')) return reject('original-visual-judgment-not-pass');
      if (reviews.slice(0, index).some(later => (same(later.target, review.target)
        || ['candidate', 'placement'].includes(later.target?.kind) && ['candidate', 'placement'].includes(review.target?.kind)) && same(later.source, review.source)
        && later.sourceRevision === review.sourceRevision && same(later.range, review.range)
        && later.profile?.items?.some(item => visual(item) && later.items?.find(value => value.id === item.id)?.result !== 'pass'))) return reject('newer-visual-failure-or-uncertainty');
      visualReferences.push({ target: copy(review.target), source: copy(review.source), sourceRevision: review.sourceRevision, range: copy(review.range),
        reviewId, basisFingerprint: review.basisFingerprint, actorKey: directorFilmActorKey(review.actor), visualItemIds: selected.map(item => item.id),
        currentViewingInherited: false, originalJudgmentOnly: true });
    }
    const previous = previousOperations.find(value => value.id === candidate.previousOperationId);
    const identity = await media.compareVisualIdentity(previous, currentOperation, { previousSourceRevision: previous.result.sourceRevision,
      currentSourceRevision: currentOperation.result.sourceRevision, audioDeliveryScope: DIRECTOR_NATIVE_DELIVERY_SCOPE });
    if (!identityMatches(identity, previous, currentOperation)) return reject('current-video-identity-not-proven');
    if (before !== digest({ project, currentOperation, previousOperations, reviews, requests: input.requests })
      || !directorFilmProgressiveVisualReuseCandidate(input).eligible) return reject('progressive-reuse-context-changed');
    const receipt = { schemaVersion: 1, kind: 'retained-progressive-visual-reference', projectId: project.id, projectRevision: project.revision,
      previousOperationId: previous.id, currentOperationId: currentOperation.id, baselineRevision: candidate.baselineRevision,
      requestIds: candidate.requestIds, originalSoundPlanRequestId: candidate.originalSoundPlanRequestId,
      deliveryDeltaFingerprint: candidate.deliveryDelta.fingerprint, identity: copy(identity), visualReferences,
      authoredDeliveryTextMeaningVerified: false, retainedGenerationIntentOnly: true,
      actualAiPerception: false, currentViewingInherited: false, audioVerified: false, audiovisualVerified: false,
      wholeReviewCopied: false, approvalInherited: false, generationBasisChanged: false };
    const rechecked = await directorFilmStageCoverage(candidate.contextProject, { read, assess });
    if (!rechecked.complete || !same(coverage, rechecked)) return reject('original-stage-context-changed');
    return { verified: true, reason: 'exact-native-delivery-retains-stage-visual-references', receipt, contextProject: candidate.contextProject,
      coverage: { ...coverage, visualReferenceReuse: receipt, actualAiPerception: false, currentViewingInherited: false, audioVerified: false,
        scope: 'retained-original-stage-visual-references-only-current-audio-and-output-checks-still-required' } };
  } catch { return reject('retained-progressive-reference-verification-failed'); }
}
