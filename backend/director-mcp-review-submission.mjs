// Read-only technical references for existing Film review writes. This module
// neither declares media consumption nor manufactures a creative judgment.
const copy = value => structuredClone(value);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const identity = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const tool = (name, args) => ({ toolName: 'awiw_app_director_' + name, arguments: copy(args) });
const commonFields = ['requestId', 'expectedRevision', 'target', 'basisFingerprint', 'profileVersion', 'evidenceIds',
  'consumption', 'items', 'appliedGuidance', 'repairDecisions', 'repairs', 'audioObservations'];
const scopedFields = ['identityComparisons', 'connectionObservations', 'connectionResolutions', 'feedbackResolutions', 'visualReuse'];
const exactRange = value => value && Number.isFinite(value.start) && Number.isFinite(value.end)
  && value.start >= 0 && value.end > value.start && value.end <= 14400 ? { start: value.start, end: value.end } : null;

function exactSource(value, depth = 0) {
  if (!value || typeof value !== 'object') return null;
  if (value.kind === 'asset' && identity(value.assetId)) return { kind: 'asset', assetId: value.assetId };
  if (value.kind === 'job' && identity(value.environmentId) && identity(value.promptId) && Number.isSafeInteger(value.fileIndex) && value.fileIndex >= 0 && value.fileIndex <= 4096)
    return { kind: 'job', environmentId: value.environmentId, promptId: value.promptId, fileIndex: value.fileIndex };
  if (value.kind !== 'scene-connection' || depth > 0) return null;
  const side = item => {
    const source = exactSource(item?.source, depth + 1), range = exactRange(item?.range);
    return source && range && hash(item?.sourceRevision) ? { source, sourceRevision: item.sourceRevision, range } : null;
  };
  const left = side(value.left), right = side(value.right);
  return left && right ? { kind: 'scene-connection', left, right } : null;
}

function exactTarget(value) {
  if (!value || typeof value !== 'object') return null;
  const { kind } = value;
  if (['candidate', 'render', 'scene-connection'].includes(kind) && uuid(value.operationId)) {
    if (kind !== 'scene-connection') return { kind, operationId: value.operationId };
    if (value.windowSeconds !== undefined && (!Number.isFinite(value.windowSeconds) || value.windowSeconds <= 0 || value.windowSeconds > 5)) return null;
    return { kind, operationId: value.operationId, ...(value.windowSeconds === undefined ? {} : { windowSeconds: value.windowSeconds }) };
  }
  if (kind === 'placement' && identity(value.placementId)) return { kind, placementId: value.placementId };
  if (kind === 'boundary' && uuid(value.renderOperationId) && identity(value.leftPlacementId) && identity(value.rightPlacementId)) {
    if (value.windowSeconds !== undefined && (!Number.isFinite(value.windowSeconds) || value.windowSeconds <= 0 || value.windowSeconds > 5)) return null;
    return { kind, renderOperationId: value.renderOperationId, leftPlacementId: value.leftPlacementId, rightPlacementId: value.rightPlacementId,
      ...(value.windowSeconds === undefined ? {} : { windowSeconds: value.windowSeconds }) };
  }
  return null;
}

export function directorFilmReviewFieldPolicy(kind) {
  if (!['candidate', 'placement', 'render', 'boundary', 'scene-connection'].includes(kind)) return null;
  const applicable = kind === 'scene-connection' ? ['connectionObservations', 'connectionResolutions']
    : kind === 'render' ? ['feedbackResolutions', 'visualReuse']
      : ['candidate', 'placement'].includes(kind) ? ['identityComparisons'] : [];
  return { targetKind: kind, allowedFields: [...commonFields, ...applicable],
    omitFields: scopedFields.filter(field => !applicable.includes(field)),
    instruction: kind === 'scene-connection'
      ? 'This is a comparison of the original preceding-end/current-start sources. A passing connection needs its actual five-dimension connectionObservations and applicable unresolved-failure links.'
      : kind === 'boundary'
        ? 'This is a boundary in the actual saved render. Do not submit original-scene connectionObservations or connectionResolutions. Judge the returned boundary profile with its exact output evidence.'
        : kind === 'render'
          ? 'Use the exact current assembly profile. Feedback settlement and any offered visualReuse remain separate explicit inputs; they do not inherit a pass, listening or acceptance.'
          : 'Use the exact candidate or placed source range and applicable identity comparisons. Original-scene connection judgments are a separate target.' };
}

export function directorFilmReviewRecoveryContext({ projectId, reviewId } = {}) {
  if (!identity(projectId)) return null;
  return { currentRead: tool('film_get', { projectId }),
    receiptRead: { toolName: 'awiw_app_director_request_get', argumentTemplate: { includeInput: false }, stillRequired: ['original requestId'] },
    ...(uuid(reviewId) ? { savedReviewRead: tool('film_record_get', { projectId, kind: 'review', recordId: reviewId }) } : {}),
    missingReceiptProvesNonExecution: false, automaticRetryAuthorized: false,
    instruction: 'After an uncertain reply read the SAME original requestId and current Film. Recover a committed review through its returned exact record; do not save it again or change IDs. A missing receipt is not proof of non-execution and repeating an unchanged missing lookup does not resolve it. Inspect the original target/operation and supported recovery before any bounded ordinary correction. Stop on a host safety refusal; this context does not authorize retries or permission changes.' };
}

export function directorFilmReviewSubmissionContext({ projectId, projectRevision, target, basisFingerprint, profileVersion,
  source, sourceRevision, range, evidenceIds = [], currentBasisVerified = false } = {}) {
  const selected = exactTarget(target), fieldPolicy = directorFilmReviewFieldPolicy(target?.kind);
  if (!identity(projectId) || !selected || !fieldPolicy) return { available: false, reason: 'read-exact-current-target', perceptionVerifiedByServer: false };
  const selectedSource = exactSource(source), selectedRange = exactRange(range);
  const validProfile = typeof profileVersion === 'string' && /^external-film-review-v\d{1,3}$/.test(profileVersion);
  const pinsValid = hash(basisFingerprint) && validProfile && selectedSource && hash(sourceRevision) && selectedRange
    && Number.isSafeInteger(projectRevision) && projectRevision > 0;
  const evidence = Array.isArray(evidenceIds) ? [...new Set(evidenceIds.filter(uuid))].slice(0, 64) : [];
  const current = currentBasisVerified === true && Boolean(pinsValid);
  return { schemaVersion: 1, available: current, status: current ? 'current-read-snapshot-rechecked-on-save' : 'retained-context-current-read-required',
    target: selected, fieldPolicy,
    pins: { basisFingerprint: hash(basisFingerprint) ? basisFingerprint : null, profileVersion: validProfile ? profileVersion : null,
      source: selectedSource, sourceRevision: hash(sourceRevision) ? sourceRevision : null, range: selectedRange },
    ...(current ? { toolName: 'awiw_app_director_review_save', argumentTemplate: { projectId, expectedRevision: projectRevision,
      target: copy(selected), basisFingerprint, profileVersion, ...(evidence.length ? { evidenceIds: evidence } : {}) } } : {}),
    evidenceReads: evidence.map(evidenceId => tool('evidence_get', { projectId, evidenceId, offset: 0, limit: 10 })),
    stillRequired: ['one original requestId for this intended judgment', 'every actual current profile item and observation',
      'actual evidence IDs and honestly declared consumed parts/method', 'applicable film-review guidance',
      ...(selected.kind === 'scene-connection' ? ['actual connectionObservations and applicable prior-failure resolutions for a pass'] : []),
      ...(!current ? ['current Film target/source/range/basis/profile confirmation before a new write'] : [])],
    currentRead: tool('film_get', { projectId }), guidanceRead: tool('guidance_get', { topic: 'film-review' }),
    responseLoss: directorFilmReviewRecoveryContext({ projectId }),
    sourceAndRangeAreContextNotReviewBodyFields: true,
    consumptionDeclared: false, judgmentDeclared: false, perceptionVerifiedByServer: false,
    instruction: 'Copy only the returned current technical arguments. Add your actual observations and consumption; this template does not assert viewing or supply pass/fail. Source revision and range pin the evidence context and are not extra review_save body fields. After any authored write use its returned revision or recover the original request/current Film. Historical evidence alone cannot make this template current.' };
}
