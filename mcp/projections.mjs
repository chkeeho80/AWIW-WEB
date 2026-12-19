// Only selected, bounded fields cross the MCP boundary. The HTTP service owns
// credential redaction; these projections omit command/config/graph bodies.
const scalar = value => value === null || ['string', 'boolean'].includes(typeof value) || typeof value === 'number' && Number.isFinite(value);
const text = (value, limit = 1000) => typeof value === 'string' ? value.slice(0, limit) : value;
const pick = (value, keys, limit) => Object.fromEntries(keys.filter(key => scalar(value?.[key]))
  .map(key => [key, text(value[key], limit)]));
const list = value => Array.isArray(value) ? value : [];
const progress = value => value ? pick(value, ['completed', 'total', 'percent', 'unit', 'label', 'indeterminate'], 200) : null;

export function pageEnvironments(value, { offset, limit }) {
  const items = list(value.items), start = Math.min(offset, items.length);
  return { items: items.slice(start, start + limit).map(item => ({ ...pick(item,
    ['id', 'name', 'connection', 'checkedAt', 'hasToken', 'websocket', 'defaultForNewWork', 'ownership'], 200),
    ...(item?.executionBinding ? { executionBinding: pick(item.executionBinding,
      ['registryId', 'adapterId', 'environmentId', 'ownership'], 240) } : {}) })),
  total: items.length, offset: start, limit, hasMore: start + limit < items.length };
}

const runSummary = value => ({ ...pick(value, ['id', 'environmentId', 'name', 'state', 'owned', 'pid',
  'presetId', 'presetName', 'startedAt', 'readyAt', 'finishedAt', 'exitCode'], 200),
  hasError: value?.hasError === true || Boolean(value?.error) });

export function runtimeSummary(value) {
  return { runtime: runSummary(value?.runtime), history: list(value?.history).slice(0, 50).map(runSummary),
  // Activity logs are separately stored records, not live process stdout.
  hasError: value?.hasError === true || value?.runtime?.hasError === true || Boolean(value?.runtime?.error) };
}

export function resourceSummary(value) {
  return { ...pick(value, ['sampledAt', 'gpuStatus', 'intervalMs'], 100),
    cpu: pick(value.cpu, ['usagePercent']), memory: pick(value.memory, ['usedBytes', 'totalBytes']),
    gpus: list(value.gpus).slice(0, 64).map(item => pick(item,
      ['id', 'name', 'usagePercent', 'memoryUsedBytes', 'memoryTotalBytes', 'temperatureC'], 200)) };
}

function activitySummary(item) {
  return { ...pick(item, ['id', 'domain', 'action', 'titleEn', 'titleKo', 'target', 'status', 'createdAt',
    'startedAt', 'updatedAt', 'finishedAt', 'dismissedAt', 'route', 'taskAttentionReason', 'taskFollowUp', 'taskFollowUpAt']), progress: progress(item.progress),
  availableActions: list(item.controls).slice(0, 8).map(control => control.action)
    .filter(action => ['pause', 'resume', 'cancel', 'retry'].includes(action)) };
}

export function activityPage(value) {
  return { items: list(value.items).slice(0, 100).map(activitySummary), total: value.total,
    counts: pick(value.counts, ['active', 'attention', 'actionRequired', 'recentFailures', 'earlier', 'resolved', 'recent', 'history']),
    ...(value.taskPolicy?{taskPolicy:pick(value.taskPolicy,['period','days','attentionMeaning','failureHistorySeparated','historyRetained'])}:{}), nextCursor: value.nextCursor ?? null };
}

export function activityDetail(value) {
  const detail = value.detail ?? {}, facts = list(detail.facts), errors = list(detail.errors);
  return { ...activitySummary(value), detail: {
    ...pick(detail, ['message', 'sourceId', 'sourceKind'], 4000),
    facts: facts.slice(0, 40).map(item => pick(item, ['label', 'labelEn', 'labelKo', 'value', 'valueEn', 'valueKo'], 2000)),
    errors: errors.slice(0, 20).map(item => pick(item, ['message', 'target', 'code'], 2000)),
    truncated: facts.length > 40 || errors.length > 20,
    hasLog: typeof detail.log === 'string' && detail.log.length > 0,
    logTruncated: Boolean(detail.logTruncated),
  } };
}

export function settingsSummary(value) {
  const routing = value.downloads?.downloadRouting, summary = value.downloads?.routing;
  const transfer = value.downloads?.downloadTransfer ?? value.downloads?.transfer;
  const count = number => Number.isSafeInteger(number) && number >= 0 ? number : 0;
  return { scope: 'computer', civitai: {
    ...pick(value.civitai, ['configured', 'source', 'mediaEnabled', 'preferredDomain'], 100),
    lastCheck: value.civitai?.lastCheck ? pick(value.civitai.lastCheck, ['keyPresent', 'at', 'status'], 100) : null,
  }, downloads: { ...pick(value.downloads, ['downloadSourceId', 'showDownloadLocationNotice'], 200),
    ...(transfer ? { transfer: { ...pick(transfer, ['engine', 'thresholdMiB', 'connections'], 100), hasAria2Path: transfer.hasAria2Path === true || typeof transfer.aria2Path === 'string' && Boolean(transfer.aria2Path) } } : {}),
    routing: { hasDefaultPath: routing ? Boolean(routing.defaultPath) : summary?.hasDefaultPath === true,
      kindRules: routing ? Object.keys(routing.kinds ?? {}).length : count(summary?.kindRules),
      categoryRules: routing ? Object.keys(routing.categories ?? {}).length : count(summary?.categoryRules),
      hubRules: routing ? Object.keys(routing.hub ?? {}).length : count(summary?.hubRules) } },
  assetNavigation: pick(value.assetNavigation, ['scope', 'visibility', 'visible', 'activated'], 100),
  language: { scope: 'computer', locale: ['en', 'ko'].includes(value.language?.locale) ? value.language.locale : null },
  general: { scope: 'browser', serverReadable: false, fields: ['theme', 'reducedMotion'] } };
}
