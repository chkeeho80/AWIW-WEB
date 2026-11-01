import {curateQuerySummary} from './civitai-curate-mcp-projections.mjs';
import {fail} from './civitai-client.mjs';

const cursor = /^featured_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const positive = value => Number.isSafeInteger(value) && value > 0 && value <= 2147483647 ? value : null;
const text = (value, max) => {
  if (typeof value !== 'string') return '';
  let output = '', bytes = 0;
  for (const character of value) {const cost = Buffer.byteLength(JSON.stringify(character)) - 2; if (bytes + cost > max) break; output += character; bytes += cost;}
  return output;
};

export function featuredQuerySummary(result, options) {
  if (!Array.isArray(result?.items) || result.items.length > (options?.limit ?? 24)) throw fail(502, 'The Featured Images page exceeds its requested limit or is invalid.');
  const {feedId, feedRevision, scannedCount, requestCount, streamCount, ordering, filteredLocally, ...page} = curateQuerySummary(result, options);
  return {...page, nextCursor: typeof result.nextCursor === 'string' && cursor.test(result.nextCursor) ? result.nextCursor : null,
    source: {title: text(result.source?.title, 128), blockId: positive(result.source?.blockId), collectionId: positive(result.source?.collectionId)},
    errorStatus: Number.isInteger(result.errorStatus) && result.errorStatus >= 400 && result.errorStatus <= 599 ? result.errorStatus : null};
}

export function featuredCacheSummary(value, options) {
  return {result: value?.result ? featuredQuerySummary(value.result, options) : null};
}

export function featuredImageSummary(value, {includePrompts = false} = {}) {
  return {image: value?.image ? curateQuerySummary({items: [value.image]}, {limit: 1, includePrompts}).items[0] : null};
}
