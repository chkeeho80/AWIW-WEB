import {curateQuerySummary} from './civitai-curate-mcp-projections.mjs';
import {fail} from './civitai-client.mjs';

const cursor = /^featured_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const positive = value => Number.isSafeInteger(value) && value > 0 && value <= 2147483647 ? value : null;
const syncPattern = /^featured_sync_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const itemState = (image, source) => ({ ...image,
  ...(['pending', 'complete', 'failed'].includes(source?.enrichmentStatus) ? {enrichmentStatus: source.enrichmentStatus} : {}),
  ...(['complete', 'unconfirmed'].includes(source?.modelLinksStatus) ? {modelLinksStatus: source.modelLinksStatus} : {}),
});
const enrichment = value => value && ['idle', 'running', 'complete', 'partial'].includes(value.status) ? {
  status: value.status, ...Object.fromEntries(['pending', 'completed', 'total', 'failed'].map(key => [key, Number.isInteger(value[key]) && value[key] >= 0 && value[key] <= 50 ? value[key] : 0])), cacheError: value.cacheError === true,
} : undefined;
const text = (value, max) => {
  if (typeof value !== 'string') return '';
  let output = '', bytes = 0;
  for (const character of value) {const cost = Buffer.byteLength(JSON.stringify(character)) - 2; if (bytes + cost > max) break; output += character; bytes += cost;}
  return output;
};

export function featuredQuerySummary(result, options) {
  if (!Array.isArray(result?.items) || result.items.length > (options?.limit ?? 24)) throw fail(502, 'The Featured Images page exceeds its requested limit or is invalid.');
  const {feedId, feedRevision, scannedCount, requestCount, streamCount, ordering, filteredLocally, ...page} = curateQuerySummary(result, options);
  return {...page, items: page.items.map((image, index) => itemState(image, result.items[index])), nextCursor: typeof result.nextCursor === 'string' && cursor.test(result.nextCursor) ? result.nextCursor : null,
    ...(syncPattern.test(result.syncId) ? {syncId: result.syncId} : {}), ...(enrichment(result.enrichment) ? {enrichment: enrichment(result.enrichment)} : {}),
    source: {title: text(result.source?.title, 128), blockId: positive(result.source?.blockId), collectionId: positive(result.source?.collectionId)},
    errorStatus: Number.isInteger(result.errorStatus) && result.errorStatus >= 400 && result.errorStatus <= 599 ? result.errorStatus : null};
}

export function featuredCacheSummary(value, options) {
  return {result: value?.result ? featuredQuerySummary(value.result, options) : null};
}

export function featuredImageSummary(value, {includePrompts = false} = {}) {
  return {image: value?.image ? itemState(curateQuerySummary({items: [value.image]}, {limit: 1, includePrompts}).items[0], value.image) : null};
}
