import { curateQuery } from './curate-projections.mjs';

const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const requestPattern = new RegExp(`^${uuid}$`), jobPattern = new RegExp(`^query_${uuid}$`), cursorPattern = new RegExp(`^curate_${uuid}$`);
const issueCodes = new Set(['cancelled', 'query_changed', 'provider_rate_limited', 'provider_unavailable', 'query_timed_out', 'query_failed']);
const unsupported = () => { throw Object.assign(new Error('The backend returned an unsupported Curate query summary.'), { statusCode: 502 }); };
const object = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) unsupported();
  if (Object.values(Object.getOwnPropertyDescriptors(value)).some(entry => !Object.hasOwn(entry, 'value'))) unsupported();
  return value;
};
const integer = (value, max = Number.MAX_SAFE_INTEGER, min = 0) => Number.isSafeInteger(value) && value >= min && value <= max ? value : unsupported();
const boolean = value => typeof value === 'boolean' ? value : unsupported();
const string = (value, max, pattern) => typeof value === 'string' && value.isWellFormed() && value.length <= max && (!pattern || pattern.test(value)) ? value : unsupported();
const safeLabel = (value, max) => {
  string(value, max);
  if (/[\u0000-\u001f\u007f-\u009f]/.test(value) || /(?:^[A-Za-z]:[\\/]|^\\\\|^\/|\b(?:Bearer|api[_-]?key|authorization|password|access[_-]?token|secret|token)\s*[:= ])/i.test(value)) unsupported();
  return value;
};
const array = (value, max) => Array.isArray(value) && value.length <= max ? value : unsupported();
const optional = (value, fields) => Object.fromEntries(Object.entries(fields).filter(([key]) => Object.hasOwn(value, key)).map(([key, project]) => [key, project(value[key])]));

// Reject getters and non-JSON input before Zod inspects either union branch.
export function assertCurateInput(value) {
  let count = 0; const seen = new Set();
  function visit(item, depth) {
    if (++count > 5000 || depth > 12) throw Object.assign(new Error('Use plain bounded Curate arguments.'), { statusCode: 400 });
    if (!item || typeof item !== 'object') return;
    if (seen.has(item) || ![Object.prototype, null, Array.prototype].includes(Object.getPrototypeOf(item))) throw Object.assign(new Error('Use plain bounded Curate arguments.'), { statusCode: 400 });
    seen.add(item);
    const keys = Reflect.ownKeys(item), isArray = Array.isArray(item);
    if (isArray && (keys.length !== item.length + 1 || keys.some(key => typeof key !== 'string' || key !== 'length' && (!/^(?:0|[1-9][0-9]*)$/.test(key) || Number(key) >= item.length)))) throw Object.assign(new Error('Use plain bounded Curate arguments.'), { statusCode: 400 });
    for (const key of keys) {
      const entry = Object.getOwnPropertyDescriptor(item, key);
      if (typeof key !== 'string' || !Object.hasOwn(entry, 'value') || !entry.enumerable && !(isArray && key === 'length')) throw Object.assign(new Error('Use plain bounded Curate arguments.'), { statusCode: 400 });
      visit(entry.value, depth + 1);
    }
    seen.delete(item);
  }
  visit(value, 0);
}

function imagePage(value, input = {}, paged = false) {
  object(value);
  const items = array(value.items, input.limit ?? 50);
  for (const item of items) { object(item); integer(item.id, Number.MAX_SAFE_INTEGER, 1); }
  if (value.nextCursor != null) string(value.nextCursor, 43, cursorPattern);
  for (const key of ['scannedCount', 'requestCount', 'streamCount', 'contentRatingsRevision', 'browsingLevel']) if (Object.hasOwn(value, key)) integer(value[key]);
  for (const key of ['partial', 'stale', 'cached', 'hasError', 'filteredLocally']) if (Object.hasOwn(value, key)) boolean(value[key]);
  if (Object.hasOwn(value, 'streamCount')) integer(value.streamCount, 512);
  if (value.ordering !== undefined && !['chronological', 'balanced', 'provider'].includes(value.ordering)) unsupported();
  if (value.feedId === null ? value.feedRevision !== null : typeof value.feedId !== 'string' || value.feedId.length !== 41 || !new RegExp(`^feed_${uuid}$`).test(value.feedId)) unsupported();
  if (value.feedId !== null) integer(value.feedRevision, Number.MAX_SAFE_INTEGER, 1);
  if (input.feedId !== undefined && (value.feedId !== input.feedId || value.feedRevision !== input.feedRevision) || input.rules !== undefined && value.feedId !== null) unsupported();
  const output = curateQuery(value, input);
  if (value.feedId == null) output.feedId = null;
  if (value.feedRevision == null) output.feedRevision = null;
  if (paged) {
    const offset = integer(value.offset, 50), limit = integer(value.limit, 50, 1), total = integer(value.total, 50), hasMore = boolean(value.hasMore);
    if (offset !== (input.offset ?? 0) || limit !== (input.limit ?? 24) || items.length !== Math.min(limit, Math.max(0, total - offset)) || hasMore !== (offset + items.length < total)) unsupported();
    Object.assign(output, { offset, limit, total, hasMore });
  }
  return output;
}

export const curateConditionsPage = (value, input) => { if (object(value).feedId !== null || value.feedRevision !== null) unsupported(); return imagePage(value, input); };

export function curateQueryJob(value, input = {}) {
  object(value);
  const jobId = string(value.jobId, 42, jobPattern), requestId = string(value.requestId, 36, requestPattern);
  if (jobId !== 'query_' + requestId || input.jobId && input.jobId !== jobId || input.requestId && input.requestId !== requestId) unsupported();
  if (!['running', 'done', 'failed'].includes(value.status) || value.ephemeral !== true) unsupported();
  object(value.progress); const completed = integer(value.progress.completed, 512), total = integer(value.progress.total, 512);
  if (completed > total) unsupported();
  const cancelRequested = boolean(value.cancelRequested), canCancel = boolean(value.canCancel);
  if (canCancel && (value.status !== 'running' || cancelRequested)) unsupported();
  const expiresAt = value.expiresAt;
  if (value.status === 'running' ? expiresAt !== null : typeof expiresAt !== 'string' || expiresAt.length !== 24 || !Number.isFinite(Date.parse(expiresAt)) || new Date(expiresAt).toISOString() !== expiresAt) unsupported();
  if (value.issueCode !== null && !issueCodes.has(value.issueCode)) unsupported();
  const output = { jobId, requestId, status: value.status, progress: { completed, total }, ephemeral: true, expiresAt,
    cancelRequested, canCancel, issueCode: value.issueCode, result: value.result == null ? null : imagePage(value.result, input, true) };
  if (Object.hasOwn(input, 'requestId')) output.reused = boolean(value.reused);
  return output;
}

const positiveOrNull = value => value === null ? null : integer(value, Number.MAX_SAFE_INTEGER, 1);
const resourceLabel = (value, max = 192) => {
  safeLabel(value, max);
  if (Buffer.byteLength(JSON.stringify(value)) - 2 > max || /(?:https?:\/\/|[\\/]|\p{Cf}|\.safetensors\b|\.ckpt\b)/iu.test(value)) unsupported();
  return value;
};
const reference = value => {
  object(value);
  return { modelId: positiveOrNull(value.modelId), versionId: positiveOrNull(value.versionId),
    hash: string(value.hash, 128, /^(?:[a-fA-F0-9]{8,128})?$/), algorithm: resourceLabel(value.algorithm, 32), name: resourceLabel(value.name), type: resourceLabel(value.type, 64) };
};
const localCandidate = value => {
  object(value);
  if (!['exact', 'resource', 'candidate'].includes(value.confidence)) unsupported();
  return { assetId: value.assetId === null ? null : string(value.assetId, 42, new RegExp(`^model_${uuid}$`)), name: resourceLabel(value.name), confidence: value.confidence,
    basis: resourceLabel(value.basis, 96), modelId: positiveOrNull(value.modelId), modelVersionId: positiveOrNull(value.modelVersionId) };
};
const remoteResource = value => {
  object(value);
  return { modelId: positiveOrNull(value.modelId), modelVersionId: positiveOrNull(value.modelVersionId),
    name: resourceLabel(value.name), versionName: resourceLabel(value.versionName), type: resourceLabel(value.type, 64), creator: resourceLabel(value.creator, 96) };
};
export function curateImageResources(value, input) {
  object(value);
  const imageId = integer(value.imageId, Number.MAX_SAFE_INTEGER, 1);
  if (input?.imageId !== undefined && input.imageId !== imageId) unsupported();
  const references = array(value.references, 40).map(reference), items = array(value.items, 40).map(value => {
    object(value);
    if (!['matched', 'candidate', 'unresolved', 'error'].includes(value.status)) unsupported();
    const localCandidates = array(value.localCandidates, 8).map(localCandidate), localCandidateCount = integer(value.localCandidateCount), localCandidatesTruncated = boolean(value.localCandidatesTruncated);
    if (localCandidateCount < localCandidates.length || localCandidatesTruncated !== (localCandidateCount > 8) || localCandidates.length !== Math.min(8, localCandidateCount)) unsupported();
    return { reference: reference(value.reference), localCandidates, localCandidateCount, localCandidatesTruncated,
      remote: value.remote == null ? null : remoteResource(value.remote), status: value.status };
  });
  const total = integer(value.total), referenceCount = integer(value.referenceCount), referenceLimitReached = boolean(value.referenceLimitReached), referencesTruncated = boolean(value.referencesTruncated), hasMore = boolean(value.hasMore);
  if (references.length !== Math.min(40, referenceCount) || items.length !== Math.min(40, total) || referenceLimitReached !== (referenceCount >= 40) || referencesTruncated !== (referenceCount > 40) || hasMore !== (items.length < total)) unsupported();
  const codes = new Set(['image_resources_unavailable', 'image_page_resources_unavailable', 'model_details_unavailable', 'resource_details_unavailable']);
  const warnings = array(value.warnings, 4).map(value => codes.has(value) ? value : unsupported());
  return { imageId, references, referenceCount, referenceLimitReached, referencesTruncated, items, total, hasMore, warnings };
}
