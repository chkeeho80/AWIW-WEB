import { curateImagePage } from './curate-projections.mjs';

const count = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const id = value => count(value) > 0 && value <= 2147483647 ? value : undefined;
const text = (value, max) => {
  if (typeof value !== 'string') return undefined;
  let result = '', bytes = 0;
  for (const character of value) {
    const cost = Buffer.byteLength(JSON.stringify(character)) - 2;
    if (bytes + cost > max) break;
    result += character; bytes += cost;
  }
  return result;
};
const fields = (value, texts = {}, numbers = [], booleans = []) => Object.fromEntries([
  ...Object.entries(texts).map(([key, max]) => [key, text(value?.[key], max)]),
  ...numbers.map(key => [key, count(value?.[key])]),
  ...booleans.map(key => [key, typeof value?.[key] === 'boolean' ? value[key] : undefined]),
].filter(([, value]) => value !== undefined));
const cursor = value => typeof value === 'string' && /^collection_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value) ? value : null;
const list = (value, max, project) => (Array.isArray(value) ? value : []).slice(0, max).map(project);
const header = value => ({
  ...fields(value, { name: 256, creator: 100, type: 16, read: 16, previewStatus: 40 }, [], ['registered']),
  ...(id(value?.id) ? { id: value.id, pageUrl: `https://civitai.com/collections/${value.id}` } : {}),
  itemCount: count(value?.itemCount) ?? null, revision: count(value?.revision) > 0 ? value.revision : null,
  registeredAt: text(value?.registeredAt, 40) ?? null, updatedAt: text(value?.updatedAt, 40) ?? null,
});
export const collectionList = value => ({ ...fields(value, {}, ['offset', 'limit', 'total'], ['hasMore']), items: list(value?.items, 100, header) });
export const collectionDetail = value => {
  const source = value?.collection, description = text(source?.description, 4000);
  return { collection: { ...header(source), ...(description === undefined ? {} : { description }),
    descriptionTruncated: source?.descriptionTruncated === true || description !== undefined && description !== source.description } };
};
export const collectionSearch = value => {
  if (Array.isArray(value?.items) && value.items.length > 100)
    throw Object.assign(new Error('The collection search page exceeds its supported limit.'), { statusCode: 502 });
  return { ...fields(value, { sort: 32 }, ['scannedCount', 'contentRatingsRevision', 'browsingLevel'], ['limitedPagination']),
    items: list(value?.items, 100, header), nextCursor: cursor(value?.nextCursor) };
};
export const collectionQuery = (value, input = {}) => {
  // Never advance an upstream cursor after silently removing extra records.
  // This also rejects an older server's unbounded UI/cache response.
  if (Array.isArray(value?.items) && value.items.length > (input.limit ?? 50))
    throw Object.assign(new Error('The collection page exceeds its requested limit.'), { statusCode: 502 });
  return { ...curateImagePage(value, input),
    ...(id(value?.collectionId) ? { collectionId: value.collectionId } : {}), nextCursor: cursor(value?.nextCursor),
    errorStatus: Number.isInteger(value?.errorStatus) && value.errorStatus >= 400 && value.errorStatus <= 599 ? value.errorStatus : null,
  };
};
export const collectionCache = (value, input) => ({ ...fields(value, {}, ['offset', 'limit', 'total'], ['hasMore']),
  result: value?.result == null ? null : { ...collectionQuery(value.result, input), nextCursor: null },
});
export const collectionRemoved = value => ({ ...fields(value, {}, [], ['removed']), ...(id(value?.id) ? { id: value.id } : {}) });
