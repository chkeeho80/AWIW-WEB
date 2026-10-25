import { directorFilmEdit, directorFilmRenderFingerprint } from './director-mcp-film-policy.mjs';

const copy = value => structuredClone(value);
const pick = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] !== undefined).map(key => [key, copy(value[key])]));
const source = value => pick(value, ['kind', 'assetId', 'environmentId', 'promptId', 'fileIndex']);
const ref = operation => ({ projectId: operation.projectId, renderOperationId: operation.id, assetId: operation.result?.assetId,
  sourceRevision: operation.result?.sourceRevision, renderPlanFingerprint: operation.snapshot?.renderPlanFingerprint });
const cue = value => ({ ...pick(value, ['cueId', 'role', 'sourceRevision', 'sourceIn', 'sourceOut', 'timelineStart', 'gainDb', 'fadeIn', 'fadeOut']),
  source: source(value.source) });
const clip = value => ({ ...pick(value, ['placementId', 'shotId', 'candidateOperationId', 'sourceRevision', 'sourceIn', 'sourceOut']), source: source(value.source) });
const text = (value, maximum) => ({ text: typeof value === 'string' ? value.slice(0, maximum) : '',
  textLength: typeof value === 'string' ? value.length : 0, textTruncated: typeof value === 'string' && value.length > maximum });
const page = (items, fullRead, limit) => ({ items: items.slice(0, limit), total: items.length,
  returned: Math.min(items.length, limit), truncated: items.length > limit, fullRead });

/** Metadata for one immutable rendered snapshot, never a new criterion or judgment. */
export function directorFilmResultDescription({ project, operation, previousOperation, feedback = [], decisions = [], deliveries = [], limit = 12 }) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new RangeError('Use a result description limit from 1 to 50.');
  if (!operation?.snapshot || operation.projectId !== project.id || operation.status !== 'succeeded'
    || operation.result?.saveStatus !== 'saved' || !operation.result.assetId || !operation.result.sourceRevision) return null;
  const snapshot = operation.snapshot, current = directorFilmEdit(project).currentRenderOperationId === operation.id
    && directorFilmRenderFingerprint(project) === snapshot.renderPlanFingerprint;
  const fullRead = { toolName: 'awiw_app_director_film_operation_get', arguments: { projectId: project.id, operationId: operation.id } };
  const mix = snapshot.audioMix, cues = (mix?.cues || []).map(cue);
  const previous = previousOperation?.projectId === project.id && previousOperation.id !== operation.id
    && previousOperation.status === 'succeeded' && previousOperation.result?.saveStatus === 'saved' && previousOperation.snapshot
    ? previousOperation : null;
  const previousCues = previous?.snapshot.audioMix?.cues || [];
  const changes = previous ? cues.map(after => {
    const before = previousCues.find(item => item.cueId === after.cueId);
    if (!before) return { cueId: after.cueId, kind: 'added', after };
    const exactSourceAndRange = JSON.stringify(source(before.source)) === JSON.stringify(after.source)
      && ['sourceRevision', 'sourceIn', 'sourceOut', 'timelineStart', 'fadeIn', 'fadeOut'].every(key => before[key] === after[key]);
    return { cueId: after.cueId, kind: exactSourceAndRange && before.gainDb !== after.gainDb ? 'gain-change'
      : JSON.stringify(cue(before)) === JSON.stringify(after) ? 'unchanged' : 'cue-settings-changed',
    before: cue(before), after, exactSourceAndRange,
    gainDeltaDb: exactSourceAndRange && Number.isFinite(before.gainDb) && Number.isFinite(after.gainDb) ? after.gainDb - before.gainDb : null };
  }).concat(previousCues.filter(before => !cues.some(after => after.cueId === before.cueId)).map(before => ({ cueId: before.cueId, kind: 'removed', before: cue(before) }))) : [];
  const related = feedback.filter(item => item.projectId === project.id).flatMap(item => {
    const delivery = deliveries.find(row => row.id === item.deliveryId && row.projectId === project.id);
    const resolution = decisions.find(row => row.projectId === project.id && row.feedbackId === item.id
      && row.renderOperationId === operation.id && row.state === 'done');
    if (!resolution && delivery?.renderOperationId !== operation.id && delivery?.renderOperationId !== previous?.id) return [];
    return [{ feedbackId: item.id, deliveryId: item.deliveryId, sourceRenderOperationId: delivery?.renderOperationId || null,
      ...text(item.text, 1000), createdAt: item.createdAt || null,
      association: resolution ? 'retained-resolution-for-this-render' : delivery?.renderOperationId === operation.id
        ? 'request-about-this-result-not-proof-of-application' : 'request-about-prior-result-not-proof-of-application',
      ...(resolution ? { resolutionId: resolution.id, resolutionReviewIds: copy(resolution.reviewIds || []) } : {}),
      fullRead: { toolName: 'awiw_app_director_film_record_get', arguments: { projectId: project.id, kind: 'feedback', recordId: item.id } },
      humanTextVerifiedByServer: false }];
  });
  return { schemaVersion: 1, status: current ? 'current-rendered-snapshot' : 'historical-rendered-snapshot',
    scope: 'presentation-of-retained-settings-not-criteria-edit-review-or-approval', result: ref(operation),
    applied: { source: 'immutable-operation-snapshot-and-compiled-options',
      outputBasis: operation.compiled?.outputOptions ? 'compiled-normalized-output-options' : 'explicit-requested-options-only-defaults-not-inferred',
      output: pick(operation.compiled?.outputOptions || snapshot.options, ['format', 'width', 'height', 'fps']),
      originalAudio: mix ? pick(mix.original, ['muted', 'gainDb']) : null, cues: page(cues, fullRead, limit),
      clips: page((snapshot.clips || []).map(clip), fullRead, limit) },
    originalRequest: { ...text(project.authoring?.originalRequest, 1500), scope: 'retained-initial-request-not-current-mix-summary',
      fullRead: { toolName: 'awiw_app_director_project_get', arguments: { projectId: project.id } }, humanTextVerifiedByServer: false },
    registeredRequirements: { ...page(current ? (project.authoring?.requirements || []).map(item => ({
      id: item.id, kind: item.kind, ...text(item.text, 1000) })) : [],
    { toolName: 'awiw_app_director_project_get', arguments: { projectId: project.id } }, limit),
    availableForThisBasis: current, scope: current ? 'registered-text-separate-from-rendered-setting-values'
      : 'historical-criteria-not-reconstructed-from-current-project' },
    changesFromPrevious: { available: Boolean(previous), previousResult: previous ? ref(previous) : null,
      cues: page(changes, previous ? { toolName: 'awiw_app_director_film_operation_get', arguments: {
        projectId: project.id, operationId: previous.id } } : null, limit),
      scope: 'difference-between-retained-snapshots-not-acoustic-measurement-or-proof-of-feedback-application' },
    feedback: { ...page(related, { toolName: 'awiw_app_director_film_history_list', arguments: {
      projectId: project.id, kind: 'feedback', offset: 0, limit: 50 } }, limit),
    scope: 'retained-request-and-resolution-provenance-not-independent-user-or-semantic-verification' },
    metadataOnly: true, listeningVerified: false, creativeJudgmentVerified: false, approvalGranted: false };
}

/** Public HTTP view strips unrelated fields even if a caller supplies an oversized record. */
export function directorFilmPublicResultDescription(value) {
  if (value?.schemaVersion !== 1 || !['current-rendered-snapshot', 'historical-rendered-snapshot'].includes(value.status)) return null;
  const identity = value => pick(value, ['projectId', 'renderOperationId', 'assetId', 'sourceRevision', 'renderPlanFingerprint']);
  const read = value => value ? { toolName: value.toolName, arguments: pick(value.arguments, ['projectId', 'operationId', 'kind', 'recordId', 'offset', 'limit']) } : null;
  const bounded = (value, project) => ({ ...pick(value, ['total', 'returned', 'truncated']),
    items: Array.isArray(value?.items) ? value.items.slice(0, 50).map(project) : [], fullRead: read(value?.fullRead) });
  return { ...pick(value, ['schemaVersion', 'status', 'scope', 'metadataOnly', 'listeningVerified', 'creativeJudgmentVerified', 'approvalGranted']),
    result: identity(value.result),
    applied: { source: value.applied?.source, outputBasis: value.applied?.outputBasis, output: pick(value.applied?.output, ['format', 'width', 'height', 'fps']),
      originalAudio: value.applied?.originalAudio ? pick(value.applied.originalAudio, ['muted', 'gainDb']) : null,
      cues: bounded(value.applied?.cues, cue), clips: bounded(value.applied?.clips, clip) },
    originalRequest: { ...pick(value.originalRequest, ['text', 'textLength', 'textTruncated', 'scope', 'humanTextVerifiedByServer']), fullRead: read(value.originalRequest?.fullRead) },
    registeredRequirements: { ...bounded(value.registeredRequirements, item => pick(item, ['id', 'kind', 'text', 'textLength', 'textTruncated'])),
      ...pick(value.registeredRequirements, ['availableForThisBasis', 'scope']) },
    changesFromPrevious: { ...pick(value.changesFromPrevious, ['available', 'scope']),
      previousResult: value.changesFromPrevious?.previousResult ? identity(value.changesFromPrevious.previousResult) : null,
      cues: bounded(value.changesFromPrevious?.cues, item => ({ ...pick(item, ['cueId', 'kind', 'exactSourceAndRange', 'gainDeltaDb']),
        ...(item.before ? { before: cue(item.before) } : {}), ...(item.after ? { after: cue(item.after) } : {}) })) },
    feedback: { ...bounded(value.feedback, item => ({ ...pick(item, ['feedbackId', 'deliveryId', 'sourceRenderOperationId', 'text', 'textLength',
      'textTruncated', 'createdAt', 'association', 'resolutionId', 'resolutionReviewIds', 'humanTextVerifiedByServer']), fullRead: read(item.fullRead) })),
    ...pick(value.feedback, ['scope']) } };
}
