// JSON byte budgets preserve complete Unicode characters and account for
// escaped controls. A maximum image page fits the HTTP/MCP response limit.
const bounded = (value, max = 200) => {
  if (typeof value !== 'string') return {value: '', truncated: false};
  let output = '', bytes = 0;
  for (const character of value) {const length = Buffer.byteLength(JSON.stringify(character)) - 2; if (bytes + length > max) return {value: output, truncated: true}; output += character; bytes += length;}
  return {value: output, truncated: false};
};
const text = (value, max) => bounded(value, max).value;
const array = value => Array.isArray(value) ? value : [];
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const positive = value => Number.isSafeInteger(value) && value > 0 ? value : null;
const fields = (value, names, max = 200) => Object.fromEntries(names.map(name => [name, text(value?.[name], max)]));
export function curateFeedSummary(feed) {
  const rules = feed.rules || {};
  return {id: text(feed.id, 200), name: text(feed.name, 960), revision: count(feed.revision), favorite: feed.favorite === true,
    createdAt: text(feed.createdAt, 40), updatedAt: text(feed.updatedAt, 40), sort: text(rules.sort, 40), period: text(rules.period, 20),
    selectorCounts: Object.fromEntries(['creators', 'resources', 'baseModels', 'includeTerms', 'excludeTerms'].map(key => [key, array(rules[key]).length]))};
}
export function curateFeedDetail(feed) {
  const rules = feed.rules || {}, maxima = {creators: 8, resources: 8, baseModels: 8, includeTerms: 12, excludeTerms: 12};
  return {...curateFeedSummary(feed), rules: {
    creators: array(rules.creators).slice(0, 8).map(value => ({username: text(value.username, 576), ...(positive(value.userId) ? {userId: value.userId} : {})})),
    resources: array(rules.resources).slice(0, 8).map(value => ({...fields(value, ['kind', 'name', 'versionName', 'type', 'creator'], 1152),
      ...(value.kind === 'model' ? {modelId: positive(value.modelId)} : {modelVersionId: positive(value.modelVersionId), ...(positive(value.modelId) ? {modelId: value.modelId} : {})})})),
    baseModels: array(rules.baseModels).slice(0, 8).map(value => text(value, 1536)),
    includeTerms: array(rules.includeTerms).slice(0, 12).map(value => text(value, 576)), excludeTerms: array(rules.excludeTerms).slice(0, 12).map(value => text(value, 576)),
    sort: text(rules.sort, 40), period: text(rules.period, 20)}, rulesTruncated: Object.entries(maxima).some(([key, max]) => array(rules[key]).length > max)};
}
export function curateFeedPage(result, {offset = 0, limit = 30, q = '', favorite} = {}) {
  const items = array(result.items).filter(feed => (!q || feed.name.toLocaleLowerCase().includes(q.toLocaleLowerCase())) && (favorite === undefined || feed.favorite === favorite));
  return {items: items.slice(offset, offset + limit).map(curateFeedSummary), total: items.length, offset, limit, hasMore: offset + limit < items.length, selectedId: result.selectedId || null};
}
export function curateCatalogSummary(result) {
  return {baseModels: array(result.baseModels).slice(0, 512).map(value => text(value, 256)), baseModelCount: array(result.baseModels).length,
    baseModelsTruncated: array(result.baseModels).length > 512 || array(result.baseModels).slice(0, 512).some(value => bounded(value, 256).truncated),
    sorts: array(result.sorts).slice(0, 6).map(value => text(value, 40)), periods: array(result.periods).slice(0, 5).map(value => text(value, 20)),
    at: text(result.at, 40) || null, stale: result.stale === true, hasError: Boolean(result.error)};
}
export function curateCreatorsSummary(result) {return {items: array(result.items).slice(0, 8).map(value => ({username: text(value.username, 384), ...(positive(value.userId) ? {userId: value.userId} : {})})), total: array(result.items).length, hasMore: array(result.items).length > 8};}
export function curateResourceFinderSummary(result) {
  return {items: array(result.items).slice(0, 10).map(value => ({modelId: positive(value.modelId), ...fields(value, ['name', 'type', 'creator'], 256),
    versions: array(value.versions).slice(0, 8).map(version => ({modelVersionId: positive(version.modelVersionId), versionName: text(version.versionName, 256), baseModel: text(version.baseModel, 256)})),
    versionCount: array(value.versions).length, versionsTruncated: array(value.versions).length > 8})), total: array(result.items).length, hasMore: array(result.items).length > 10};
}
function imageSummary(item, includePrompts) {
  const prompt = bounded(item.prompt, 2048), negative = bounded(item.negativePrompt, 2048), resources = array(item.resources), reasons = array(item.reasons), parameters = {};
  for (const key of ['seed', 'steps', 'cfgScale', 'clipSkip']) if (typeof item.meta?.[key] === 'number' && Number.isFinite(item.meta[key])) parameters[key] = item.meta[key];
  if (typeof item.meta?.sampler === 'string' && !/(?:https?:\/\/|[A-Za-z]:[\\/]|^\/|^\\\\)/i.test(item.meta.sampler)) parameters.sampler = text(item.meta.sampler, 96);
  const rating = item.contentRating || {};
  const resourceBudgets = {hash: 128, algorithm: 24, name: 96, type: 32}, reasonBudgets = {kind: 24, label: 64, evidence: 64};
  return {id: positive(item.id), pageUrl: positive(item.id) ? 'https://civitai.com/images/' + item.id : null, username: text(item.username, 96), createdAt: text(item.createdAt, 40),
    width: count(item.width), height: count(item.height), baseModel: text(item.baseModel, 128), nsfwLevel: count(item.nsfwLevel),
    contentRating: {mask: count(rating.mask), known: rating.known === true, blocked: rating.blocked === true, level: ['PG', 'PG13', 'R', 'X', 'XXX', 'Blocked'].includes(rating.level) ? rating.level : null},
    metadataStatus: text(item.metadataStatus, 40), hasPrompt: Boolean(item.prompt), hasNegativePrompt: Boolean(item.negativePrompt),
    resources: resources.slice(0, 8).map(value => ({modelId: positive(value.modelId), versionId: positive(value.versionId), ...Object.fromEntries(Object.entries(resourceBudgets).map(([key, max]) => [key, text(value[key], max)]))})),
    resourceCount: resources.length, resourcesTruncated: resources.length > 8 || resources.slice(0, 8).some(value => Object.entries(resourceBudgets).some(([key, max]) => bounded(value[key], max).truncated)),
    reasons: reasons.slice(0, 8).map(value => ({kind: text(value.kind, 24), label: text(value.label, 64), evidence: typeof value.evidence === 'number' && Number.isFinite(value.evidence) ? value.evidence : text(value.evidence, 64)})),
    reasonCount: reasons.length, reasonsTruncated: reasons.length > 8 || reasons.slice(0, 8).some(value => Object.entries(reasonBudgets).some(([key, max]) => bounded(value[key], max).truncated)), parameters,
    ...(includePrompts ? {prompt: prompt.value, negativePrompt: negative.value, promptTruncated: prompt.truncated || item.promptTruncated === true, negativePromptTruncated: negative.truncated || item.negativePromptTruncated === true} : {})};
}
export function curateQuerySummary(result, {includePrompts = false, limit = 50} = {}) {
  return {items: array(result.items).slice(0, limit).map(item => imageSummary(item, includePrompts)), nextCursor: result.nextCursor || null,
    partial: result.partial === true, stale: result.stale === true, cached: result.cached === true, hasError: Boolean(result.error),
    at: text(result.at, 40) || null, feedId: result.feedId || null, feedRevision: positive(result.feedRevision), ordering: text(result.ordering, 40), filteredLocally: result.filteredLocally === true,
    scannedCount: count(result.scannedCount), requestCount: count(result.requestCount), streamCount: count(result.streamCount), contentRatingsRevision: count(result.contentRatingsRevision), browsingLevel: count(result.browsingLevel)};
}
export function curateFeedCacheSummary(value, {offset = 0, limit = 24, includePrompts = false} = {}) {
  const result = value.result;
  return {result: result ? curateQuerySummary({...result, items: array(result.items).slice(offset, offset + limit)}, {includePrompts, limit}) : null,
    offset, limit, total: result ? array(result.items).length : 0, hasMore: Boolean(result && offset + limit < array(result.items).length)};
}
