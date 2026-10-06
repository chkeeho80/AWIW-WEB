const fail = () => { throw Object.assign(new Error('The source synchronization summary is unsupported.'), { statusCode: 502 }); };
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const date = value => value === null || typeof value === 'string' && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === value;
const statuses = ['disabled', 'paused', 'error', 'running', 'waiting', 'queued', 'complete'];
const phases = ['waiting', 'hashing', 'metadata', 'thumbnail', 'sync', 'complete'];
const sourceStatuses = ['idle', 'scanning', 'ready', 'paused', 'error', 'unknown'];
const reasons = ['identity-mismatch', 'hash-not-found', 'hash-ambiguous', 'not-found', 'legacy-hash-recheck'];

function source(value) {
  if (!id(value?.sourceId) || typeof value.name !== 'string' || !value.name.isWellFormed()
    || /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(value.name)
    || Buffer.byteLength(JSON.stringify(value.name)) - 2 > 512
    || !sourceStatuses.includes(value.sourceStatus) || !statuses.includes(value.status) || !phases.includes(value.phase)) fail();
  const booleanFields = ['textTruncated', 'localPaused', 'enabled', 'hasError'];
  const countFields = ['modelCount', 'total', 'completed', 'failed', 'pending', 'matched', 'noMatch', 'cached', 'previewFailed'];
  const dateFields = ['lastScanAt', 'updatedAt', 'failureRevision', 'retryAt'];
  if (booleanFields.some(key => typeof value[key] !== 'boolean') || countFields.some(key => !count(value[key]))
    || dateFields.some(key => !date(value[key]))
    || ['bytesDone', 'bytesTotal'].some(key => value[key] !== null && !count(value[key]))) fail();
  if (value.completed > value.total || value.failed > value.completed || value.pending !== value.total - value.completed
    || ['matched', 'noMatch', 'cached', 'previewFailed'].some(key => value[key] > value.total)
    || value.bytesDone !== null && value.bytesTotal !== null && value.bytesDone > value.bytesTotal) fail();
  return Object.fromEntries(['sourceId', 'name', 'sourceStatus', 'status', 'phase',
    ...booleanFields, ...countFields, ...dateFields, 'bytesDone', 'bytesTotal'].map(key => [key, value[key]]));
}

function page(value, input, project) {
  if (!Array.isArray(value?.items) || !count(value.total) || value.offset !== (input.offset ?? 0)
    || value.limit !== (input.limit ?? 30) || value.limit < 1 || value.limit > 100
    || value.items.length !== Math.min(value.limit, Math.max(0, value.total - value.offset))
    || value.sourceId !== (input.sourceId ?? null)) fail();
  const end = value.offset + value.items.length, hasMore = end < value.total;
  if (value.hasMore !== hasMore || value.nextOffset !== (hasMore ? end : null)) fail();
  const items = value.items.map(project);
  if (input.sourceId && items.some(item => item.sourceId !== input.sourceId)) fail();
  return { items, total: value.total, offset: value.offset, limit: value.limit,
    nextOffset: value.nextOffset, hasMore, sourceId: value.sourceId };
}

export function sourceSyncPage(value, input = {}) {
  const result = page(value, input, source);
  if (new Set(result.items.map(row => row.sourceId)).size !== result.items.length) fail();
  return result;
}

export function sourceSyncFailures(value, input = {}) {
  const result = page(value, input, row => {
    if (!id(row?.assetId) || !id(row.sourceId) || !['hashing', 'metadata', 'thumbnail', 'sync'].includes(row.phase)
      || row.reasonCode !== null && !reasons.includes(row.reasonCode) || !date(row.updatedAt)) fail();
    return { assetId: row.assetId, sourceId: row.sourceId, phase: row.phase,
      reasonCode: row.reasonCode, updatedAt: row.updatedAt };
  });
  if (new Set(result.items.map(row => row.assetId)).size !== result.items.length) fail();
  return result;
}

export function sourceSyncChange(value, input = {}) {
  if (!Array.isArray(value?.items) || !Array.isArray(input.sourceIds) || value.items.length !== input.sourceIds.length) fail();
  const items = value.items.map(source), ids = new Set(items.map(row => row.sourceId));
  if (ids.size !== items.length || input.sourceIds.some(sourceId => !ids.has(sourceId))
    || items.some(row => row.enabled !== input.enabled)) fail();
  return { items };
}
