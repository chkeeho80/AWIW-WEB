import { curateImagePage } from './curate-projections.mjs';

const positive = value => Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
const text = (value, max) => {
  if (typeof value !== 'string') return '';
  let output = '', bytes = 0;
  for (const character of value) { const size = Buffer.byteLength(JSON.stringify(character)) - 2; if (bytes + size > max) break; output += character; bytes += size; }
  return output;
};
const cursor = value => typeof value === 'string' && /^featured_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value) ? value : null;
const syncPattern = /^featured_sync_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const itemState = (image, value) => ({ ...image,
  ...(['pending', 'complete', 'failed'].includes(value?.enrichmentStatus) ? {enrichmentStatus: value.enrichmentStatus} : {}),
  ...(['complete', 'unconfirmed'].includes(value?.modelLinksStatus) ? {modelLinksStatus: value.modelLinksStatus} : {}),
});
const enrichment = value => value && ['idle', 'running', 'complete', 'partial'].includes(value.status) ? {
  status: value.status, ...Object.fromEntries(['pending', 'completed', 'total', 'failed'].map(key => [key, Number.isInteger(value[key]) && value[key] >= 0 && value[key] <= 50 ? value[key] : 0])), cacheError: value.cacheError === true,
} : undefined;

export function featuredQuery(value, input = {}) {
  if (!Array.isArray(value?.items) || value.items.length > (input.limit ?? 24))
    throw Object.assign(new Error('The Featured Images page exceeds its requested limit or is invalid.'), { statusCode: 502 });
  const { scannedCount, requestCount, streamCount, ordering, filteredLocally, ...page } = curateImagePage(value, input);
  return { ...page, items: page.items.map((image, index) => itemState(image, value.items[index])), nextCursor: cursor(value.nextCursor),
    ...(syncPattern.test(value.syncId) ? {syncId: value.syncId} : {}), ...(enrichment(value.enrichment) ? {enrichment: enrichment(value.enrichment)} : {}), source: {
    title: text(value.source?.title, 128), blockId: positive(value.source?.blockId) ? value.source.blockId : null,
    collectionId: positive(value.source?.collectionId) ? value.source.collectionId : null,
  }, errorStatus: Number.isInteger(value.errorStatus) && value.errorStatus >= 400 && value.errorStatus <= 599 ? value.errorStatus : null };
}
export const featuredCache = (value, input = {}) => ({ result: value?.result == null ? null : featuredQuery(value.result, input) });
export function featuredImage(value, input = {}) {
  if (!positive(value?.image?.id) || value.image.id !== input.imageId)
    throw Object.assign(new Error('The Featured image response does not match the requested image.'), { statusCode: 502 });
  return { image: itemState(curateImagePage({ items: [value.image] }, input).items[0], value.image) };
}
export function featuredSync(value, input = {}) {
  if (value?.syncId !== input.syncId) throw Object.assign(new Error('The Featured sync response does not match the requested page.'), { statusCode: 502 });
  return featuredQuery(value, {...input, limit: 50});
}
