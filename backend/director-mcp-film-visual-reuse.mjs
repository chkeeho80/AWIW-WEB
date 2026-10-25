import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorFilmActorKey, directorFilmBasis, directorFilmCriteria, directorFilmEdit,
  directorFilmReviewPrepared, directorFilmReviewProfile, DIRECTOR_FILM_REVIEW_PROFILE } from './director-mcp-film-policy.mjs';
import { DIRECTOR_FILM_VISUAL_IDENTITY_METHOD, DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS } from './director-mcp-film-visual-identity.mjs';

const historyLimit = 100, profileLimit = 128;
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const same = (left, right) => digest(left) === digest(right);
const range = value => plain(value) && value.start === 0 && Number.isFinite(value.end) && value.end > 0;
const source = value => plain(value) && value.kind === 'asset' && typeof value.assetId === 'string' && value.assetId.length > 0 && value.assetId.length <= 200;
const operationSaved = (value, project) => value?.projectId === project.id && value.snapshot?.projectId === project.id
  && value.status === 'succeeded' && value.result?.saveStatus === 'saved' && hash(value.result.sourceRevision) && source(value.result.source)
  && value.result.assetId === value.result.source.assetId;
const scope = 'Reuse eligible prior same-actor visual evidence only after exact video identity; never copy a whole review, audio/AV judgment, user acceptance or approval.';
const fallback = (project, currentOperation) => ({ toolName: 'awiw_app_director_evidence_prepare',
  arguments: { projectId: project?.id, target: { kind: 'render', operationId: currentOperation?.id }, kind: 'temporal' } });
const modalities = item => item.modalities || [item.modality];
const visual = item => item.reviewer === 'automatic' && modalities(item).length > 0
  && modalities(item).every(value => ['pixels', 'temporal'].includes(value));
const visualDescription = item => ({ id: item.id, modalities: [...modalities(item)].sort(), range: structuredClone(item.range) });
const visualItems = profile => profile.items.filter(visual).map(visualDescription).sort((left, right) => left.id.localeCompare(right.id));

function context({ project, currentOperation, reviews }) {
  if (!project?.id || !project.authoring || !operationSaved(currentOperation, project)
    || directorFilmEdit(project).currentRenderOperationId !== currentOperation.id) return { reason: 'current-saved-render-required' };
  const criteria = digest(directorFilmCriteria(project));
  if (currentOperation.snapshot.reviewCriteriaFingerprint !== criteria) return { reason: 'current-criteria-stale' };
  if (!Array.isArray(reviews)) return { reason: 'authoritative-newest-first-history-required' };
  if (reviews.length > historyLimit) return { reason: 'review-history-truncated', criteria, scanned: historyLimit, truncated: true };
  return { criteria, scanned: reviews.length, truncated: false };
}

function reviewReason({ project, currentOperation, review, actor, criteria }) {
  if (!plain(review) || review.projectId !== project.id || review.target?.kind !== 'render'
    || !review.target.operationId || review.target.operationId === currentOperation.id) return 'prior-whole-render-review-required';
  if (!hash(review.basisFingerprint) || review.reviewCriteriaFingerprint !== criteria) return 'prior-review-criteria-stale';
  if (!Object.hasOwn(review, 'actor') || directorFilmActorKey(review.actor) !== directorFilmActorKey(actor)) return 'different-actor';
  if (!hash(review.sourceRevision) || !source(review.source) || !range(review.range)) return 'prior-exact-source-range-required';
  if (review.profileVersion !== DIRECTOR_FILM_REVIEW_PROFILE || review.profile?.id !== DIRECTOR_FILM_REVIEW_PROFILE
    || !Array.isArray(review.profile.items) || !review.profile.items.length || review.profile.items.length > profileLimit
    || !Array.isArray(review.items) || review.items.length !== review.profile.items.length
    || review.profile.items.some(item => typeof item.id !== 'string' || !item.id || item.id.length > 400 || !Array.isArray(modalities(item)))
    || new Set(review.profile.items.map(item => item.id)).size !== review.profile.items.length
    || new Set(review.items.map(item => item.id)).size !== review.items.length) return 'prior-current-profile-required';
  if (!directorFilmReviewPrepared(review, review.basisFingerprint)) return 'prior-review-not-prepared';
  const selected = review.profile.items.filter(visual);
  if (!selected.length || selected.some(item => !same(item.range, review.range)
    || review.items.find(value => value.id === item.id)?.result !== 'pass')) return 'prior-visual-items-not-all-pass';
  return null;
}

function latestForBasis(reviews, review) {
  return reviews.find(value => value?.target?.kind === 'render' && value.target.operationId === review.target.operationId
    && value.basisFingerprint === review.basisFingerprint);
}

/** Advice from retained records only. The caller supplies authoritative newest-
 * first records; eligibility is not proof of current media identity/perception. */
export function directorFilmVisualReuseCandidate(input) {
  const { project, currentOperation, reviews, actor } = input;
  const base = { available: false, scope, currentRenderOperationId: currentOperation?.id ?? null,
    totalReviews: Array.isArray(reviews) ? reviews.length : 0, scanned: 0, truncated: false, fallback: fallback(project, currentOperation) };
  try {
    const state = context(input); Object.assign(base, { scanned: state.scanned || 0, truncated: Boolean(state.truncated) });
    if (state.reason) return { ...base, reason: state.reason };
    base.reviewCriteriaFingerprint = state.criteria;
    const seen = new Set();
    for (const review of reviews) {
      if (review?.target?.kind !== 'render' || !review.target.operationId || !hash(review.basisFingerprint)) continue;
      const key = digest({ target: review.target, basisFingerprint: review.basisFingerprint });
      if (seen.has(key)) continue;
      seen.add(key); // A later failure/nonprepared record cannot be skipped for an older pass.
      if (reviewReason({ project, currentOperation, review, actor, criteria: state.criteria })) continue;
      return { ...base, available: true, reason: 'eligible-prior-visual-review-not-yet-media-verified', reviewId: review.id,
        previousRenderOperationId: review.target.operationId, previousSourceRevision: review.sourceRevision,
        basisFingerprint: review.basisFingerprint, profileVersion: review.profileVersion, range: structuredClone(review.range),
        visualItems: visualItems(review.profile), visualItemIds: visualItems(review.profile).map(item => item.id),
        sameActorKey: directorFilmActorKey(actor), actualAiPerception: false, audioVerified: false, approvalGranted: false };
    }
    return { ...base, reason: 'no-eligible-prior-visual-review' };
  } catch { return { ...base, reason: 'retained-review-context-invalid' }; }
}

function verificationReason(input) {
  const { project, currentOperation, previousOperation, review, resolved, actor, reviews } = input, state = context(input);
  if (state.reason) return state.reason;
  const invalidReview = reviewReason({ project, currentOperation, review, actor, criteria: state.criteria });
  if (invalidReview) return invalidReview;
  const latest = latestForBasis(reviews, review);
  if (!latest || latest.id !== review.id || !same(latest, review)) return 'prior-review-superseded';
  if (!operationSaved(previousOperation, project) || previousOperation.id !== review.target.operationId
    || previousOperation.snapshot.reviewCriteriaFingerprint !== state.criteria) return 'prior-render-criteria-stale';
  if (!same(previousOperation.result.source, review.source) || previousOperation.result.sourceRevision !== review.sourceRevision
    || !range(review.range) || review.range.end !== previousOperation.result.measurement?.duration) return 'prior-render-source-range-stale';
  if (resolved?.target?.kind !== 'render' || resolved.target.operationId !== currentOperation.id
    || resolved.render && resolved.render.id !== currentOperation.id
    || !source(resolved.source) || !same(resolved.source, currentOperation.result.source)
    || resolved.sourceRevision !== currentOperation.result.sourceRevision || !range(resolved.range)
    || resolved.range.end !== resolved.measurement?.duration || !same(resolved.range, review.range)) return 'current-render-source-range-stale';
  const currentProfile = directorFilmReviewProfile({ project, ...resolved });
  if (!same(visualItems(currentProfile), visualItems(review.profile))) return 'current-visual-profile-differs';
  return null;
}

function proofMatches(proof, previousOperation, currentOperation, review, resolved) {
  if (!plain(proof) || proof.schemaVersion !== 1 || proof.methodVersion !== DIRECTOR_FILM_VISUAL_IDENTITY_METHOD
    || proof.identical !== true || proof.actualAiPerception !== false || proof.audioVerified !== false || proof.approvalGranted !== false
    || !hash(proof.receiptDigest) || !hash(proof.frameTimelineDigest) || !hash(proof.visualCompilationDigest)
    || !Number.isSafeInteger(proof.frameCount) || proof.frameCount < 1 || proof.frameCount > DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS.packets) return false;
  const { receiptDigest, ...body } = proof;
  if (digest(body) !== receiptDigest) return false;
  for (const [part, operation, revision] of [[proof.previous, previousOperation, review.sourceRevision], [proof.current, currentOperation, resolved.sourceRevision]]) {
    if (!part || part.renderOperationId !== operation.id || part.sourceRevision !== revision || part.assetId !== operation.result.assetId
      || !hash(part.sha256) || !hash(part.videoDigest) || !Number.isSafeInteger(part.packetCount)
      || part.packetCount < 1 || part.packetCount > DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS.packets) return false;
  }
  return proof.previous.videoDigest === proof.current.videoDigest;
}

/** The media owner proves exact video identity. The Film owner must still
 * validate old evidence IDs/basis/source/range and same-actor issued parts,
 * record every explicit current judgment and obtain separate final acceptance. */
export async function verifyDirectorFilmVisualReuse(input) {
  const { project, currentOperation, previousOperation, review, resolved, actor, media } = input;
  const refuse = reason => ({ verified: false, reason, scope, fallback: fallback(project, currentOperation) });
  try {
    const invalid = verificationReason(input); if (invalid) return refuse(invalid);
    if (typeof media?.compareVisualIdentity !== 'function') return refuse('visual-identity-port-unavailable');
    const before = digest({ project, currentOperation, previousOperation, review, resolved, actor, reviews: input.reviews });
    const proof = await media.compareVisualIdentity(previousOperation, currentOperation,
      { previousSourceRevision: review.sourceRevision, currentSourceRevision: resolved.sourceRevision });
    if (verificationReason(input) || before !== digest({ project, currentOperation, previousOperation, review, resolved, actor, reviews: input.reviews }))
      return refuse('visual-reuse-context-changed-during-comparison');
    if (!proofMatches(proof, previousOperation, currentOperation, review, resolved)) return refuse(proof?.identical === false ? 'video-identity-not-proven' : 'visual-identity-proof-invalid');
    const selected = visualItems(review.profile);
    const receipt = { schemaVersion: 1, kind: 'same-actor-visual-evidence-reuse', reviewId: review.id,
      actorKey: directorFilmActorKey(actor), reviewCriteriaFingerprint: digest(directorFilmCriteria(project)),
      previous: { renderOperationId: previousOperation.id, source: structuredClone(review.source), sourceRevision: review.sourceRevision,
        basisFingerprint: review.basisFingerprint, range: structuredClone(review.range) },
      current: { renderOperationId: currentOperation.id, source: structuredClone(resolved.source), sourceRevision: resolved.sourceRevision,
        basisFingerprint: directorFilmBasis(project, resolved), range: structuredClone(resolved.range) },
      visualItems: selected, identity: structuredClone(proof), scope,
      oldIssuedPartsValidation: 'Required separately by the existing Film owner; this helper does not infer issuance or consumption.',
      actualAiPerception: false, newPerceptionVerified: false, audioVerified: false, audiovisualVerified: false,
      wholeReviewCopied: false, approvalGranted: false };
    return { verified: true, reviewId: review.id, previousRenderOperationId: previousOperation.id,
      currentRenderOperationId: currentOperation.id, visualItemIds: selected.map(item => item.id), receipt };
  } catch { return refuse('visual-identity-unavailable'); }
}
