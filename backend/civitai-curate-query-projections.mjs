import { curateQuerySummary } from './civitai-curate-mcp-projections.mjs';

function issueCode(status) {
  return ({ 409: 'query_changed', 499: 'cancelled', 429: 'provider_rate_limited',
    502: 'provider_unavailable', 503: 'provider_unavailable', 504: 'query_timed_out' })[status] || 'query_failed';
}

export function curateBackgroundQuerySummary(job, { offset = 0, limit = 24, includePrompts = false } = {}) {
  const source = job.result;
  const total = source?.items.length || 0;
  return {
    jobId: job.jobId,
    requestId: job.requestId,
    status: job.status,
    progress: { completed: job.progress.completed, total: job.progress.total },
    ephemeral: true,
    expiresAt: job.expiresAt,
    cancelRequested: job.cancelRequested,
    canCancel: job.canCancel,
    issueCode: job.status === 'failed' ? issueCode(job.errorStatus) : null,
    result: source ? {
      ...curateQuerySummary({ ...source, items: source.items.slice(offset, offset + limit) }, { limit, includePrompts }),
      offset,
      limit,
      total,
      hasMore: offset + limit < total,
    } : null,
    ...(job.reused === undefined ? {} : { reused: job.reused }),
  };
}
