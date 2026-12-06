import {fail} from './civitai-client.mjs';

const SOURCE_STATUSES = new Set(['idle', 'scanning', 'ready', 'paused', 'error']);
const SYNC_STATUSES = new Set(['disabled', 'paused', 'error', 'running', 'waiting', 'queued', 'complete']);
const PHASES = new Set(['waiting', 'quick', 'hashing', 'metadata', 'thumbnail', 'sync', 'complete']);
const FAILURE_PHASES = new Set(['hashing', 'metadata', 'thumbnail', 'sync']);
const REASONS = new Set(['identity-mismatch', 'hash-not-found', 'hash-ambiguous', 'not-found', 'legacy-hash-recheck']);
// quickChecked: files through the 64 KiB AutoV1 lookup. provisional: files shown
// with an unverified AutoV1 match that the SHA-256 pass has not confirmed yet.
const COUNTERS = ['total', 'completed', 'failed', 'pending', 'matched', 'noMatch', 'cached', 'previewFailed', 'quickChecked', 'provisional'];
const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
const invalid = () => {throw fail(502, 'The folder synchronization data is invalid.');};

export function sourceSyncIdentifier(value) {
  return typeof value === 'string' && value.length >= 1 && value.length <= 200
    && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value) && !/[^A-Za-z0-9_-]/.test(value);
}

function date(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || value.length > 40 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)
    || !Number.isFinite(Date.parse(value))) invalid();
  return new Date(value).toISOString();
}

function label(value) {
  if (typeof value !== 'string') invalid();
  // Source labels normally are basenames. A root-folder fallback or a legacy
  // label must not turn the metadata read into an installation-path read.
  const leaf = value.split(/[\\/]/).filter(Boolean).at(-1) || 'Model folder';
  const visible = /^[A-Za-z]:$/.test(leaf) ? 'Model folder' : leaf;
  const safe = visible.toWellFormed().replace(/[\u0000-\u001f\u007f-\u009f\p{Cf}]/gu, ' ');
  let result = '', bytes = 0;
  for (const character of safe) {
    const cost = Buffer.byteLength(JSON.stringify(character)) - 2;
    if (bytes + cost > 512) break;
    result += character;
    bytes += cost;
  }
  return {name: result, textTruncated: result !== value};
}

export function sourceSyncSummary(value) {
  const sync = value?.civitaiSync;
  if (!value || !sourceSyncIdentifier(value.id) || !sync || typeof value.civitaiAutoSync !== 'boolean'
    || typeof sync.enabled !== 'boolean' || sync.enabled !== value.civitaiAutoSync
    || !SYNC_STATUSES.has(sync.status) || !PHASES.has(sync.phase)
    || !nonnegative(value.modelCount) || COUNTERS.some(key => !nonnegative(sync[key]))) invalid();
  if (sync.completed > sync.total || sync.failed > sync.completed || sync.pending !== sync.total - sync.completed
    || ['matched', 'noMatch', 'cached', 'previewFailed', 'quickChecked', 'provisional'].some(key => sync[key] > sync.total)) invalid();
  const bytesDone = sync.bytesDone ?? null, bytesTotal = sync.bytesTotal ?? null;
  if (bytesDone !== null && !nonnegative(bytesDone) || bytesTotal !== null && !nonnegative(bytesTotal)
    || bytesDone !== null && bytesTotal !== null && bytesDone > bytesTotal) invalid();
  return {
    sourceId: value.id,
    ...label(value.name),
    sourceStatus: SOURCE_STATUSES.has(value.status) ? value.status : 'unknown',
    localPaused: value.userPaused === true || value.paused === true,
    modelCount: value.modelCount,
    lastScanAt: date(value.lastScanAt),
    enabled: sync.enabled,
    status: sync.status,
    phase: sync.phase,
    updatedAt: date(sync.updatedAt),
    ...Object.fromEntries(COUNTERS.map(key => [key, sync[key]])),
    failureRevision: date(sync.failureRevision),
    bytesDone,
    bytesTotal,
    retryAt: date(sync.retryAt),
    hasError: Boolean(sync.error || value.error || value.watchError),
  };
}

export function sourceSyncPage(value, {sourceId, offset, limit}) {
  if (!value || !Array.isArray(value.items) || value.items.some(item => !sourceSyncIdentifier(item?.id))
    || new Set(value.items.map(item => item.id)).size !== value.items.length) invalid();
  if (sourceId && !value.items.some(item => item.id === sourceId)) throw fail(404, 'The model folder is no longer registered.');
  const selected = sourceId ? value.items.filter(item => item.id === sourceId) : value.items;
  const total = selected.length, items = selected.slice(offset, offset + limit).map(sourceSyncSummary);
  const hasMore = offset + items.length < total;
  return {items, total, offset, limit, nextOffset: hasMore ? offset + items.length : null, hasMore, sourceId: sourceId ?? null};
}

export function sourceSyncFailuresPage(value, {sourceId, offset, limit}) {
  if (!value || !Array.isArray(value.items) || value.items.length > limit || !nonnegative(value.total)
    || value.offset !== offset || value.limit !== limit || value.items.length !== Math.min(limit, Math.max(0, value.total - offset))) invalid();
  const items = value.items.map(item => {
    if (!sourceSyncIdentifier(item?.assetId) || !sourceSyncIdentifier(item.sourceId)
      || sourceId && item.sourceId !== sourceId || !FAILURE_PHASES.has(item.phase)) invalid();
    return {assetId: item.assetId, sourceId: item.sourceId, phase: item.phase,
      reasonCode: REASONS.has(item.reasonCode) ? item.reasonCode : null, updatedAt: date(item.updatedAt)};
  });
  if (new Set(items.map(item => item.assetId)).size !== items.length) invalid();
  const hasMore = offset + items.length < value.total;
  return {items, total: value.total, offset, limit, nextOffset: hasMore ? offset + items.length : null, hasMore, sourceId: sourceId ?? null};
}

export function sourceSyncChanged(value, sourceIds, enabled) {
  if (!value || !Array.isArray(value.items) || value.items.length !== sourceIds.length
    || new Set(value.items.map(item => item?.id)).size !== sourceIds.length
    || value.items.some(item => !sourceIds.includes(item?.id))) invalid();
  const items = value.items.map(sourceSyncSummary);
  if (items.some(item => item.enabled !== enabled)) invalid();
  return {items};
}
