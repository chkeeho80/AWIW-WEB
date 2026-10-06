const invalid = () => { throw Object.assign(new Error('The Comfy diagnostic summary is unsupported.'), { statusCode: 502 }); };
const record = value => value && typeof value === 'object' && !Array.isArray(value) ? value : invalid();
const controls = /[\p{Cc}\p{Cf}]/u;
const exact = (value, max, pattern) => typeof value === 'string' && value.length <= max && value.isWellFormed()
  && !controls.test(value) && pattern.test(value) ? value : invalid();
const identifier = value => exact(value, 200, /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const digest = value => exact(value, 64, /^[a-f0-9]{64}$/);
const uuid = value => exact(value, 36, /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const boolean = value => typeof value === 'boolean' ? value : invalid();
const integer = (value, maximum) => Number.isSafeInteger(value) && value >= 0 && value <= maximum ? value : invalid();
const timestamp = value => value === null ? null : typeof value === 'string' && value.length === 24
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value ? value : invalid();
const helpers = ['python', 'dependencies', 'packages', 'torch'];
const active = ['queued', 'running'];

function environment(value, input) {
  const environmentId = identifier(value.environmentId);
  if (environmentId !== input.environmentId) invalid();
  return environmentId;
}

function identity(value, input) {
  const result = { environmentId: environment(value, input), jobId: identifier(value.jobId), revision: digest(value.revision) };
  if (input.jobId !== undefined && result.jobId !== input.jobId) invalid();
  return result;
}

function job(value, input) {
  const source = record(value), result = identity(source, input);
  const origin = ['mcp', 'legacy'].includes(source.origin) ? source.origin : invalid();
  const helper = helpers.includes(source.helper) || source.helper === null && origin === 'legacy' ? source.helper : invalid();
  const status = [...active, 'complete', 'failed', 'canceled', 'interrupted', 'stopped'].includes(source.status) ? source.status : invalid();
  const requestId = source.requestId === null && origin === 'legacy' ? null : uuid(source.requestId);
  const canCancel = boolean(source.canCancel), cancelRequested = boolean(source.cancelRequested);
  if (origin === 'mcp' && requestId !== result.jobId || origin === 'legacy' && requestId !== null
    || canCancel && (origin !== 'mcp' || !active.includes(status))) invalid();
  return { ...result, helper, status, startedAt: timestamp(source.startedAt), finishedAt: timestamp(source.finishedAt),
    hasError: boolean(source.hasError), cancelRequested, canCancel, outputLength: integer(source.outputLength, 60000),
    retainedTruncated: boolean(source.retainedTruncated), origin, requestId };
}

export function diagnosticList(value, input = {}) {
  const source = record(value), result = { environmentId: environment(source, input), revision: digest(source.revision),
    offset: integer(source.offset, 100), limit: integer(source.limit, 100), total: integer(source.total, 100), hasMore: boolean(source.hasMore) };
  if (result.offset !== (input.offset ?? 0) || result.limit !== (input.limit ?? 30) || !result.limit
    || input.revision !== undefined && result.revision !== input.revision || result.offset > result.total
    || result.hasMore !== (result.offset + result.limit < result.total) || source.retainedLimit !== 100
    || !Array.isArray(source.jobs) || source.jobs.length !== Math.min(result.limit, result.total - result.offset)) invalid();
  const jobs = source.jobs.map(row => job(row, input));
  if (new Set(jobs.map(row => row.jobId)).size !== jobs.length) invalid();
  return { ...result, retainedLimit: 100, jobs };
}

export function diagnosticGet(value, input = {}) { return job(value, input); }

export function diagnosticLog(value, input = {}) {
  const source = record(value), result = identity(source, input);
  const offset = integer(source.offset, 60000), limit = integer(source.limit, 16000), totalLength = integer(source.totalLength, 60000);
  const text = typeof source.text === 'string' && source.text.length <= limit && source.text.isWellFormed()
    && !/[\p{Cf}\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u.test(source.text) ? source.text : invalid();
  const nextOffset = integer(source.nextOffset, 60000), hasMore = boolean(source.hasMore);
  if (offset !== (input.offset ?? 0) || limit !== (input.limit ?? 8000) || !limit || offset > totalLength
    || input.revision !== undefined && result.revision !== input.revision || nextOffset !== offset + text.length
    || nextOffset > totalLength || hasMore !== (nextOffset < totalLength) || hasMore && text.length === 0) invalid();
  return { ...result, offset, nextOffset, limit, totalLength, text, hasMore,
    retainedTruncated: boolean(source.retainedTruncated), complete: boolean(source.complete) };
}

export function diagnosticRun(value, input = {}) {
  const result = job(value, input);
  if (result.origin !== 'mcp' || result.jobId !== input.requestId || result.helper !== input.helper) invalid();
  return { ...result, reused: boolean(value.reused) };
}

export function diagnosticCancel(value, input = {}) {
  const result = job(value, input);
  if (result.origin !== 'mcp' || !result.cancelRequested || value.requested !== true) invalid();
  return { ...result, requested: true };
}
