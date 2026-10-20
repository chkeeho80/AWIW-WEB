import { fail } from './civitai-client.mjs';
import { UPDATE_SOURCES, validUpdateId } from './civitai-updates-library.mjs';

import { UPDATE_BODY_LIMIT, updateBodySnapshot } from './civitai-updates-cached-body.mjs';
export { UPDATE_BODY_LIMIT, updateBodySnapshot } from './civitai-updates-cached-body.mjs';
const statuses = new Set(['empty', 'refreshing', 'ready', 'cached', 'error']);
const unsupported = () => { throw fail(502, 'The saved Updates data cannot provide a supported bounded summary.'); };
const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
const boundedCount = (value, maximum = Number.MAX_SAFE_INTEGER) => {
  if (!nonnegative(value) || value > maximum) unsupported();
  return value;
};
const boolean = value => {
  if (typeof value !== 'boolean') unsupported();
  return value;
};

function date(value, nullable = true) {
  if (nullable && (value === '' || value === null || value === undefined)) return null;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) unsupported();
  return value;
}

function label(value, maximum) {
  if (typeof value !== 'string') unsupported();
  const clean = value.toWellFormed().replace(/[\u0000-\u001f\u007f-\u009f\p{Cf}]/gu, ' ');
  let text = '', bytes = 0;
  for (const character of clean) {
    const cost = Buffer.byteLength(JSON.stringify(character)) - 2;
    if (bytes + cost > maximum) break;
    text += character;
    bytes += cost;
  }
  return { text, changed: text !== value };
}

function labels(values, maximumItems, maximumBytes) {
  if (!Array.isArray(values) || values.some(value => typeof value !== 'string')) unsupported();
  const selected = values.slice(0, maximumItems).map(value => label(value, maximumBytes));
  return { items: selected.map(value => value.text), count: values.length,
    truncated: values.length > maximumItems || selected.some(value => value.changed) };
}

function cachedMetadata(item) {
  const bodyCached = boolean(item.bodyCached), bodyTruncated = boolean(item.bodyTruncated);
  const updatedAt = date(item.updatedAt, false), bodyUpdatedAt = date(item.bodyUpdatedAt), bodyFetchedAt = date(item.bodyFetchedAt);
  const bodyLength = boundedCount(item.bodyLength, UPDATE_BODY_LIMIT);
  if (bodyCached ? typeof item.revision !== 'string' || !/^[a-f0-9]{64}$/.test(item.revision)
    : item.revision !== null || bodyLength !== 0) unsupported();
  const bodyStale = bodyCached && bodyUpdatedAt !== updatedAt;
  if (item.bodyStale !== bodyStale) unsupported();
  return { bodyCached, bodyTruncated, bodyStale, bodyLength, revision: item.revision, bodyUpdatedAt, bodyFetchedAt };
}

export function updateSummary(item) {
  if (!item || !UPDATE_SOURCES.includes(item.source) || !validUpdateId(item.id)) unsupported();
  const body = Object.hasOwn(item, 'body') ? updateBodySnapshot(item) : cachedMetadata(item), title = label(item.title, 1200), author = label(item.author, 192), type = label(item.type, 192);
  if (!title.text || !Array.isArray(item.tags) || item.tags.length > 100) unsupported();
  const tags = labels(item.tags, 12, 128), ratingRevision = item.contentRatingsRevision ?? null;
  if (ratingRevision !== null && !nonnegative(ratingRevision)) unsupported();
  const previewAvailable = typeof item.previewUrl === 'string'
    && /^\/api\/civitai\/updates\/media\/[a-f0-9]{64}$/.test(item.previewUrl)
    && item.previewUrl.length === '/api/civitai/updates/media/'.length + 64;
  return { source: item.source, id: item.id, title: title.text, author: author.text,
    publishedAt: date(item.publishedAt, false), updatedAt: date(item.updatedAt, false), type: type.text,
    tags: tags.items, tagCount: tags.count, tagsTruncated: tags.truncated, sticky: boolean(item.sticky),
    pageUrl: item.source === 'changelog' ? `https://civitai.com/changelog?id=${item.id}` : `https://civitai.com/articles/${item.id}`,
    ...body, previewAvailable, mediaHidden: item.mediaHidden === undefined ? false : boolean(item.mediaHidden),
    contentRatingsRevision: ratingRevision,
    textTruncated: item.textTruncated === true || title.changed || author.changed || type.changed || tags.truncated };
}

function feedSummary(feed, counts) {
  if (!feed || !['changelog', 'articles'].includes(feed.id) || !statuses.has(feed.status) || typeof feed.error !== 'string') unsupported();
  const count = boundedCount(feed.count, 120);
  if (count !== (feed.id === 'changelog' ? counts.changelog : counts.announcement + counts.justmaier + counts.civitaiofficial)) unsupported();
  const result = { id: feed.id, status: feed.status, observedAt: date(feed.observedAt), attemptedAt: date(feed.attemptedAt),
    stale: boolean(feed.stale), count, hasError: Boolean(feed.error) };
  if (feed.id === 'articles') {
    result.archived = boundedCount(feed.archived, count);
    result.archivePending = boundedCount(feed.archivePending, 120);
    result.archiveErrors = boundedCount(feed.archiveErrors);
  }
  return result;
}

export function updatePage(value, { source = 'all', offset = 0, limit = 30 } = {}) {
  if (!['all', ...UPDATE_SOURCES].includes(source) || !value || !Array.isArray(value.items)
    || value.items.length > 240 || !Array.isArray(value.sources) || value.sources.length !== 2
    || value.sources[0]?.id !== 'changelog' || value.sources[1]?.id !== 'articles') unsupported();
  const counts = Object.fromEntries(UPDATE_SOURCES.map(id => [id, boundedCount(value.counts?.[id], 120)]));
  if (counts.announcement + counts.justmaier + counts.civitaiofficial > 120 || value.items.length > (source === 'all'
    ? counts.changelog + counts.announcement + counts.justmaier + counts.civitaiofficial : counts[source])) unsupported();
  const identities = new Set();
  for (const item of value.items) {
    if (!item || !UPDATE_SOURCES.includes(item.source) || !validUpdateId(item.id)
      || source !== 'all' && item.source !== source || identities.has(`${item.source}:${item.id}`)) unsupported();
    identities.add(`${item.source}:${item.id}`);
  }
  const types = labels(value.facets?.types, 64, 192), tags = labels(value.facets?.tags, 128, 128);
  return { source, items: value.items.slice(offset, offset + limit).map(updateSummary), total: value.items.length,
    offset, limit, hasMore: offset + limit < value.items.length, counts,
    sources: value.sources.map(feed => feedSummary(feed, counts)),
    facets: { types: types.items, typeCount: types.count, typesTruncated: types.truncated,
      tags: tags.items, tagCount: tags.count, tagsTruncated: tags.truncated }, observedAt: date(value.observedAt) };
}

export function updateDetail(value, { source, id }) {
  if (!value || value.item?.source !== source || value.item?.id !== id || typeof value.warning !== 'string') unsupported();
  return { item: updateSummary(value.item), cached: boolean(value.cached), hasWarning: Boolean(value.warning) };
}

export function updateTextPage(value, { source, id, offset = 0, limit = 16000, revision } = {}) {
  const summary = updateDetail(value, { source, id }).item;
  if (!summary.bodyCached) throw fail(409, 'This update body is not cached. Refresh it explicitly before reading.');
  if (revision !== undefined && revision !== summary.revision) throw fail(409, 'The cached update body changed. Read it again from the beginning.');
  const body = value.item.body;
  if (offset > body.length || offset > 0 && offset < body.length
    && /[\uD800-\uDBFF]/.test(body[offset - 1]) && /[\uDC00-\uDFFF]/.test(body[offset])) {
    throw fail(400, 'Use an offset within the cached body and between complete Unicode characters.');
  }
  let end = Math.min(body.length, offset + limit);
  if (end > offset && end < body.length && /[\uD800-\uDBFF]/.test(body[end - 1]) && /[\uDC00-\uDFFF]/.test(body[end])) end++;
  return { source, id, revision: summary.revision, text: body.slice(offset, end), offset, limit, nextOffset: end < body.length ? end : null,
    total: body.length, hasMore: end < body.length, bodyStale: summary.bodyStale, bodyTruncated: summary.bodyTruncated,
    bodyUpdatedAt: summary.bodyUpdatedAt, bodyFetchedAt: summary.bodyFetchedAt, contentRatingsRevision: summary.contentRatingsRevision };
}
