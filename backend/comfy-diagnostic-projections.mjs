import { createHash } from 'node:crypto';
import { terminalRecordInput, terminalRecordText, terminalTextPage } from './comfy-terminal-mcp-projections.mjs';
import { comfyEnvironmentIdentity } from './comfy-environment-identity.mjs';

export const diagnosticHelpers = Object.freeze(['python', 'dependencies', 'packages', 'torch']);
export const diagnosticInput = terminalRecordInput;
export const diagnosticIdentifier = value => typeof value === 'string'
  && value.length >= 1 && value.length <= 200
  && !/[\p{Cc}\p{Cf}]/u.test(value)
  && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value);
export const diagnosticRequestId = value => typeof value === 'string' && value.length === 36
  && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
export const diagnosticRevision = value => typeof value === 'string' && value.length === 64
  && /^[a-f0-9]{64}$/.test(value);
export const diagnosticDigest = (...values) => createHash('sha256').update(JSON.stringify(values)).digest('hex');
export const diagnosticJobRevision = (job, environment) => diagnosticDigest('diagnostic', comfyEnvironmentIdentity(environment), job);

const active = status => ['queued', 'running'].includes(status);
const timestamp = value => typeof value === 'string' && value.length === 24
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value ? value : null;

export function diagnosticMetadata(job, environment) {
  if (!diagnosticIdentifier(job.id) || !['queued', 'running', 'complete', 'failed', 'canceled', 'interrupted', 'stopped'].includes(job.status)) {
    throw Object.assign(new Error('The stored diagnostic has unsupported summary data.'), { statusCode: 500 });
  }
  const mcp = job.diagnosticRequest?.requestId === job.id && diagnosticRequestId(job.id)
    && diagnosticHelpers.includes(job.diagnosticRequest.helper) && job.diagnosticRequest.helper === job.name;
  const outputLength = String(job.output || '').length;
  return {
    environmentId: environment.id,
    jobId: job.id,
    revision: diagnosticJobRevision(job, environment),
    helper: diagnosticHelpers.includes(job.name) ? job.name : null,
    status: job.status,
    startedAt: timestamp(job.startedAt),
    finishedAt: timestamp(job.finishedAt),
    hasError: Boolean(job.error),
    cancelRequested: job.cancelRequested === true,
    canCancel: Boolean(mcp && job.canCancel && active(job.status) && !job.cancelRequested),
    outputLength: Math.min(outputLength, 60_000),
    retainedTruncated: Boolean(job.outputTruncated || outputLength > 60_000),
    origin: mcp ? 'mcp' : 'legacy',
    requestId: mcp ? job.id : null,
  };
}

export function diagnosticLog(job, environment, { offset, limit }) {
  const raw = String(job.output || '');
  let retained = raw.slice(-100_000);
  const orphan = /^[\uDC00-\uDFFF]/u.test(retained);
  if (orphan) retained = retained.slice(1);
  // Redact the owner's complete retained window before applying the public
  // 60,000-character limit or any caller-selected page boundary.
  const content = terminalRecordText(retained, environment, 60_000, { tail: true });
  const page = terminalTextPage(content.text, offset, limit);
  return {
    environmentId: environment.id,
    jobId: job.id,
    revision: diagnosticJobRevision(job, environment),
    offset,
    limit,
    totalLength: content.text.length,
    ...page,
    hasMore: page.nextOffset < content.text.length,
    retainedTruncated: Boolean(job.outputTruncated || raw.length > 60_000 || orphan || content.truncated),
    complete: !active(job.status),
  };
}

export function diagnosticError(error) {
  const statusCode = [400, 404, 405, 409, 499, 500, 503].includes(error?.statusCode) ? error.statusCode : 500;
  const messages = {
    400: 'Use supported fixed diagnostic helpers, identifiers and page fields.',
    404: 'The diagnostic is not in the retained records for this environment. Missing records do not establish whether an action ran.',
    405: 'Use GET for diagnostic records or POST for fixed diagnostic actions.',
    409: 'The diagnostic request, environment or action state changed or is busy. Read the retained records before retrying.',
    499: 'Diagnostic read was canceled.',
    500: 'The diagnostic operation could not be completed. Inspect local diagnostics before retrying.',
    503: 'ComfyUI management is shutting down. Try again after AWIW starts.',
  };
  return Object.assign(new Error(messages[statusCode]), { statusCode, code: `awiw-diagnostics-${statusCode}` });
}
