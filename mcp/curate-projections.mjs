// Select the Curate summary contract again at the MCP boundary. UI/provider
// objects, preview URLs and raw errors must never leak through an older server.
const numeric = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const positiveFields = (value, keys) => Object.fromEntries(keys.filter(key => numeric(value?.[key]) > 0).map(key => [key, value[key]]));
const finite = value => typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const text = (value, max = 200) => {
  if (typeof value !== 'string') return undefined;
  let result = '', bytes = 0;
  for (const character of value) {
    const cost = Buffer.byteLength(JSON.stringify(character)) - 2;
    if (bytes + cost > max) break;
    result += character; bytes += cost;
  }
  return result;
};
const list = (value, max, project) => (Array.isArray(value) ? value : []).slice(0, max).map(project);
const fields = (value, strings = [], numbers = [], booleans = []) => Object.fromEntries([
  ...strings.map(key => [key, text(value?.[key])]),
  ...numbers.map(key => [key, numeric(value?.[key])]),
  ...booleans.map(key => [key, typeof value?.[key] === 'boolean' ? value[key] : undefined]),
].filter(([, value]) => value !== undefined));
const strings = (value, max, bytes) => list(value, max, value => text(value, bytes)).filter(value => value !== undefined);
const typedText = (value, budgets) => Object.fromEntries(Object.entries(budgets).map(([key, max]) => [key, text(value?.[key], max)]).filter(([, value]) => value !== undefined));
const clippedText = (value, budgets) => Object.entries(budgets).some(([key, max]) => typeof value?.[key] === 'string' && text(value[key], max) !== value[key]);
const header = value => ({
  ...fields(value, ['id', 'createdAt', 'updatedAt', 'sort', 'period'], ['revision'], ['favorite']),
  ...typedText(value, { name: 960 }),
  selectorCounts: fields(value?.selectorCounts, [], ['creators', 'resources', 'baseModels', 'includeTerms', 'excludeTerms']),
});
const rules = value => ({
  ...fields(value, ['sort', 'period']),
  creators: list(value?.creators, 8, value => ({ ...positiveFields(value, ['userId']), ...typedText(value, { username: 576 }) })),
  resources: list(value?.resources, 8, value => ({ ...fields(value, ['kind']),
    ...positiveFields(value, value?.kind === 'model' ? ['modelId'] : ['modelId', 'modelVersionId']),
    ...typedText(value, { name: 1152, versionName: 1152, type: 384, creator: 576 }) })),
  baseModels: strings(value?.baseModels, 8, 1536), includeTerms: strings(value?.includeTerms, 12, 576), excludeTerms: strings(value?.excludeTerms, 12, 576),
});
const feed = value => ({ ...header(value), rules: rules(value?.rules),
  rulesTruncated: value?.rulesTruncated === true || ['creators', 'resources', 'baseModels'].some(key => (value?.rules?.[key]?.length || 0) > 8)
    || ['includeTerms', 'excludeTerms'].some(key => (value?.rules?.[key]?.length || 0) > 12),
});
export const curateFeeds = value => ({ ...fields(value, [], ['total', 'offset', 'limit'], ['hasMore']),
  items: list(value?.items, 100, header), selectedId: text(value?.selectedId) ?? null });
export const curateFeed = value => ({ feed: feed(value?.feed), ...fields(value, [], [], ['added']) });
export const curateRemoved = value => fields(value, [], [], ['removed']);
export const curateCatalog = value => ({ ...fields(value, ['at'], ['baseModelCount'], ['stale', 'hasError', 'baseModelsTruncated']),
  baseModels: strings(value?.baseModels, 512, 256), sorts: strings(value?.sorts, 6, 64), periods: strings(value?.periods, 5, 64) });
export const curateCreators = value => ({ ...fields(value, [], ['total'], ['hasMore']),
  items: list(value?.items, 8, value => ({ ...positiveFields(value, ['userId']), ...typedText(value, { username: 576 }) })) });
export const curateResources = value => ({ ...fields(value, [], ['total'], ['hasMore']),
  items: list(value?.items, 10, value => ({ ...fields(value, [], ['modelId', 'versionCount'], ['versionsTruncated']),
    ...typedText(value, { name: 768, type: 256, creator: 384 }),
    versions: list(value?.versions, 8, value => ({ ...fields(value, [], ['modelVersionId']), ...typedText(value, { versionName: 768, baseModel: 1024 }) })),
  })) });
const image = (value, includePrompts) => {
  const resourceBudgets = { hash: 128, algorithm: 24, name: 96, type: 32 }, reasonBudgets = { kind: 24, label: 64, evidence: 64 };
  const resources = list(value?.resources, 8, value => ({ ...fields(value, [], ['modelId', 'versionId']),
    ...typedText(value, resourceBudgets) }));
  const reasons = list(value?.reasons, 8, value => ({ ...typedText(value, { kind: 24, label: 64 }),
    ...(typeof value?.evidence === 'string' ? { evidence: text(value.evidence, 64) } : numeric(value?.evidence) !== undefined ? { evidence: value.evidence } : {}),
  }));
  const parameters = Object.fromEntries(['seed', 'steps', 'cfgScale', 'clipSkip'].map(key => [key, finite(value?.parameters?.[key])]).filter(([, value]) => value !== undefined));
  const sampler = text(value?.parameters?.sampler, 96);
  if (sampler !== undefined && !/[\\/:]/.test(sampler)) parameters.sampler = sampler;
  const result = { ...fields(value, ['metadataStatus'], ['id', 'width', 'height', 'nsfwLevel', 'resourceCount', 'reasonCount'],
    ['hasPrompt', 'hasNegativePrompt', 'resourcesTruncated', 'reasonsTruncated']),
    ...typedText(value, { username: 96, createdAt: 40, baseModel: 128 }),
    contentRating: fields(value?.contentRating, ['level'], ['mask'], ['known', 'blocked']),
    resources, reasons, parameters,
    resourceCount: numeric(value?.resourceCount) ?? (Array.isArray(value?.resources) ? value.resources.length : 0),
    reasonCount: numeric(value?.reasonCount) ?? (Array.isArray(value?.reasons) ? value.reasons.length : 0),
    resourcesTruncated: value?.resourcesTruncated === true || (value?.resources?.length || 0) > 8
      || (Array.isArray(value?.resources) && value.resources.slice(0, 8).some(value => clippedText(value, resourceBudgets))),
    reasonsTruncated: value?.reasonsTruncated === true || (value?.reasons?.length || 0) > 8
      || (Array.isArray(value?.reasons) && value.reasons.slice(0, 8).some(value => clippedText(value, reasonBudgets))),
    ...(numeric(value?.id) > 0 ? { pageUrl: `https://civitai.com/images/${value.id}` } : {}),
  };
  if (includePrompts) for (const key of ['prompt', 'negativePrompt']) {
    const bounded = text(value?.[key], 2048);
    if (bounded !== undefined) result[key] = bounded;
    result[`${key}Truncated`] = value?.[`${key}Truncated`] === true || bounded !== value?.[key] && typeof value?.[key] === 'string';
  }
  return result;
};
export const curateImagePage = (value, input = {}) => ({
  ...fields(value, ['at', 'ordering'], ['scannedCount', 'requestCount', 'streamCount', 'contentRatingsRevision', 'browsingLevel'],
    ['partial', 'stale', 'cached', 'hasError', 'filteredLocally']),
  items: list(value?.items, 50, value => image(value, input.includePrompts === true)),
});
export const curateQuery = (value, input = {}) => ({
  ...curateImagePage(value, input), ...fields(value, ['feedId'], ['feedRevision']),
  nextCursor: typeof value?.nextCursor === 'string' && /^curate_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value.nextCursor) ? value.nextCursor : null,
});
export const curateCache = (value, input) => ({ ...fields(value, [], ['offset', 'limit', 'total'], ['hasMore']),
  result: value?.result == null ? null : { ...curateQuery(value.result, input), nextCursor: null },
});
