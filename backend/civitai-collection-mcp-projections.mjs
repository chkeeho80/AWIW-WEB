import {curateQuerySummary} from './civitai-curate-mcp-projections.mjs';

const array = value => Array.isArray(value) ? value : [];
const positive = value => Number.isSafeInteger(value) && value > 0 ? value : null;
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const bounded = (value, max) => {
  if (typeof value !== 'string') return {value: '', truncated: false};
  let output = '', bytes = 0;
  for (const character of value) {const cost = Buffer.byteLength(JSON.stringify(character)) - 2; if (bytes + cost > max) return {value: output, truncated: true}; output += character; bytes += cost;}
  return {value: output, truncated: false};
};
const text = (value, max) => bounded(value, max).value;
export function collectionSummary(item) {
  const id = positive(item.id);
  return {id, name: text(item.name, 256), creator: text(item.creator, 100), type: item.type === 'Image' ? 'Image' : null,
    read: ['Public', 'Unlisted'].includes(item.read) ? item.read : null, itemCount: Number.isSafeInteger(item.itemCount) && item.itemCount >= 0 ? item.itemCount : null,
    registeredAt: text(item.registeredAt, 40) || null, updatedAt: text(item.updatedAt, 40) || null, revision: positive(item.revision),
    pageUrl: id ? 'https://civitai.com/collections/' + id : null,
    previewStatus: ['available', 'unavailable', 'unrated', 'filtered'].includes(item.previewStatus) ? item.previewStatus : item.previewUrl ? 'available' : 'unavailable'};
}
export function collectionDetail(item) {
  const description = bounded(item.description, 4000);
  return {...collectionSummary(item), description: description.value, descriptionTruncated: description.truncated};
}
export function collectionPage(result, {offset = 0, limit = 30, q = ''} = {}) {
  const items = array(result.items).filter(item => !q || String(item.name || '').toLocaleLowerCase().includes(q.toLocaleLowerCase()));
  return {items: items.slice(offset, offset + limit).map(collectionSummary), total: items.length, offset, limit, hasMore: offset + limit < items.length};
}
export function collectionSearchSummary(result) {
  return {items: array(result.items).slice(0, 100).map(item => ({...collectionSummary(item), registered: item.registered === true})),
    nextCursor: result.nextCursor || null, sort: ['Newest', 'Most Followers'].includes(result.sort) ? result.sort : 'Most Followers',
    limitedPagination: result.limitedPagination === true, scannedCount: count(result.scannedCount), contentRatingsRevision: count(result.contentRatingsRevision), browsingLevel: count(result.browsingLevel)};
}
export function collectionQuerySummary(result, options) {
  const {feedId, feedRevision, scannedCount, requestCount, streamCount, ...page} = curateQuerySummary(result, options);
  const counters = Object.fromEntries(['scannedCount', 'requestCount', 'streamCount'].filter(key => result[key] !== undefined).map(key => [key, count(result[key])]));
  return {...page, ...counters, collectionId: positive(result.collectionId), errorStatus: Number.isInteger(result.errorStatus) && result.errorStatus >= 400 && result.errorStatus <= 599 ? result.errorStatus : null};
}
export function collectionCacheSummary(value, {offset = 0, limit = 24, includePrompts = false} = {}) {
  const result = value.result;
  return {result: result ? collectionQuerySummary({...result, items: array(result.items).slice(offset, offset + limit)}, {includePrompts, limit}) : null,
    offset, limit, total: result ? array(result.items).length : 0, hasMore: Boolean(result && offset + limit < array(result.items).length)};
}
