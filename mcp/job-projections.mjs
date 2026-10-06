const scalar = value => value === null || ['string', 'boolean'].includes(typeof value) || typeof value === 'number' && Number.isFinite(value);
const pick = (value, keys, max = 200) => Object.fromEntries(keys.filter(key => scalar(value?.[key]))
  .map(key => [key, typeof value[key] === 'string' ? value[key].slice(0, max) : value[key]]));
const list = value => Array.isArray(value) ? value : [];
const page = value => pick(value, ['total', 'offset', 'limit', 'hasMore']);
const observationStates = new Set(['history', 'queued', 'running', 'missing', 'unavailable', 'stored']);

function observation(value) {
  return { ...pick(value, ['checkedAt']), ...(observationStates.has(value?.state) ? { state: value.state } : {}) };
}

export function jobSummary(value) {
  return { ...pick(value, ['id', 'promptId', 'environmentId', 'requestId', 'name', 'status', 'origin',
    'submittedAt', 'startedAt', 'finishedAt', 'queuePosition', 'outputCount', 'hasError', 'activityUnverified']),
    progress: value?.progress ? { ...pick(value.progress, ['status', 'completed', 'total', 'percent', 'queueRemaining']),
      node: value.progress.node ? pick(value.progress.node, ['id', 'label', 'value', 'max', 'percent']) : null } : null,
    ...(value?.observation ? { observation: observation(value.observation) } : {}) };
}

export function jobsPage(value) {
  return { ...pick(value, ['environmentId']), ...page(value), items: list(value?.items).slice(0, 100).map(jobSummary) };
}

export function jobDetail(value) {
  return { job: jobSummary(value?.job), observation: observation(value?.observation) };
}

export function jobOutputs(value, input) {
  return { environmentId: input.environmentId, promptId: input.promptId, ...page(value),
    items: list(value?.items).slice(0, 100).filter(item => Number.isSafeInteger(item?.index) && item.index >= 0)
      .map(item => ({ index: item.index,
        ...(['images', 'gifs', 'videos', 'audio'].includes(item.kind) ? { kind: item.kind } : {}),
        ...(typeof item.filename === 'string' && item.filename.length > 0 && item.filename.length <= 512
          && !/[\\/\u0000-\u001f\u007f]/.test(item.filename) && !['.', '..'].includes(item.filename) ? { filename: item.filename } : {}),
        // Reconstruct a fixed local reference instead of forwarding arbitrary
        // URLs. It is not a remotely downloadable MCP resource.
        url: `/api/comfy/environments/${encodeURIComponent(input.environmentId)}/output?promptId=${encodeURIComponent(input.promptId)}&index=${item.index}` })),
    observation: observation(value?.observation) };
}

export function submissionReceipt(value) {
  return { job: jobSummary(value?.job), reused: value?.reused === true };
}

export function cancellationReceipt(value) {
  return { requested: value?.requested === true, job: jobSummary(value?.job) };
}
