const fail = () => { throw Object.assign(new Error('The Updates summary is unsupported.'), { statusCode: 502 }); };
const sources = ['changelog', 'announcement', 'justmaier', 'civitaiofficial'];
const count = value => Number.isSafeInteger(value) && value >= 0;
const date = value => value === null || typeof value === 'string' && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === value;
const revision = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const validId = value => Number.isInteger(value) && value > 0 && value <= 2147483647;
const label = (value, maximum) => typeof value === 'string' && value.isWellFormed()
  && !/[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(value) && Buffer.byteLength(JSON.stringify(value)) - 2 <= maximum;

function header(row) {
  if (!sources.includes(row?.source) || !validId(row.id)
    || !label(row.title, 1200) || !label(row.author, 192) || !label(row.type, 192)
    || !date(row.publishedAt) || row.publishedAt === null || !date(row.updatedAt) || row.updatedAt === null
    || !Array.isArray(row.tags) || row.tags.length > 12 || row.tags.some(tag => !label(tag, 128))
    || !count(row.tagCount) || row.tagCount < row.tags.length || typeof row.tagsTruncated !== 'boolean'
    || !count(row.bodyLength) || row.bodyLength > 131072
    || !date(row.bodyUpdatedAt) || !date(row.bodyFetchedAt)
    || row.contentRatingsRevision !== null && !count(row.contentRatingsRevision)) fail();
  const booleans = ['sticky', 'bodyCached', 'bodyStale', 'bodyTruncated', 'previewAvailable', 'mediaHidden', 'textTruncated'];
  if (booleans.some(key => typeof row[key] !== 'boolean') || (row.bodyCached ? !revision(row.revision) : row.revision !== null)
    || !row.bodyCached && (row.bodyLength !== 0 || row.bodyStale)) fail();
  const pageUrl = row.source === 'changelog' ? `https://civitai.com/changelog?id=${row.id}` : `https://civitai.com/articles/${row.id}`;
  if (row.pageUrl !== pageUrl) fail();
  return Object.fromEntries(['source', 'id', 'title', 'author', 'publishedAt', 'updatedAt', 'type', 'tags', 'tagCount',
    'tagsTruncated', 'pageUrl', 'bodyLength', 'revision', 'bodyUpdatedAt', 'bodyFetchedAt', 'contentRatingsRevision', ...booleans].map(key => [key, row[key]]));
}

function feed(row, id) {
  if (row?.id !== id || !['empty', 'refreshing', 'ready', 'cached', 'error'].includes(row.status)
    || !date(row.observedAt) || !date(row.attemptedAt) || typeof row.stale !== 'boolean'
    || typeof row.hasError !== 'boolean' || !count(row.count) || row.count > 120) fail();
  const result = Object.fromEntries(['id', 'status', 'observedAt', 'attemptedAt', 'stale', 'count', 'hasError'].map(key => [key, row[key]]));
  if (id === 'articles') {
    if (!count(row.archived) || row.archived > row.count || !count(row.archivePending) || row.archivePending > 120 || !count(row.archiveErrors)) fail();
    Object.assign(result, { archived: row.archived, archivePending: row.archivePending, archiveErrors: row.archiveErrors });
  }
  return result;
}

export function updatesPage(value, input = {}) {
  const source = input.source ?? 'all', offset = input.offset ?? 0, limit = input.limit ?? 30;
  if (value?.source !== source || !['all', ...sources].includes(source) || value.offset !== offset || value.limit !== limit
    || !count(value.total) || value.total > 240 || !Array.isArray(value.items)
    || value.items.length !== Math.min(limit, Math.max(0, value.total - offset))
    || value.hasMore !== (offset + value.items.length < value.total)
    || !Array.isArray(value.sources) || value.sources.length !== 2 || !date(value.observedAt)) fail();
  const items = value.items.map(header), counts = {};
  if (new Set(items.map(row => row.source + ':' + row.id)).size !== items.length
    || source !== 'all' && items.some(row => row.source !== source)) fail();
  for (const key of sources) { if (!count(value.counts?.[key]) || value.counts[key] > 120) fail(); counts[key] = value.counts[key]; }
  if (counts.announcement + counts.justmaier + counts.civitaiofficial > 120 || value.total > Object.values(counts).reduce((a, b) => a + b, 0)) fail();
  const feeds = [feed(value.sources[0], 'changelog'), feed(value.sources[1], 'articles')];
  if (feeds[0].count !== counts.changelog || feeds[1].count !== counts.announcement + counts.justmaier + counts.civitaiofficial) fail();
  const raw = value.facets;
  if (!Array.isArray(raw?.types) || raw.types.length > 64 || raw.types.some(type => !label(type, 192))
    || !Array.isArray(raw.tags) || raw.tags.length > 128 || raw.tags.some(tag => !label(tag, 128))
    || !count(raw.typeCount) || raw.typeCount < raw.types.length || !count(raw.tagCount) || raw.tagCount < raw.tags.length
    || typeof raw.typesTruncated !== 'boolean' || typeof raw.tagsTruncated !== 'boolean') fail();
  const facets = Object.fromEntries(['types', 'typeCount', 'typesTruncated', 'tags', 'tagCount', 'tagsTruncated'].map(key => [key, raw[key]]));
  return { source, items, total: value.total, offset, limit, hasMore: value.hasMore, counts, sources: feeds, facets, observedAt: value.observedAt };
}

export function updateDetail(value, input = {}) {
  const item = header(value?.item);
  if (item.source !== input.source || item.id !== input.updateId || typeof value.cached !== 'boolean' || typeof value.hasWarning !== 'boolean') fail();
  return { item, cached: value.cached, hasWarning: value.hasWarning };
}

export function updateText(value, input = {}) {
  if (value?.source !== input.source || value.id !== input.updateId || !revision(value.revision)
    || input.revision !== undefined && value.revision !== input.revision
    || value.offset !== (input.offset ?? 0) || value.limit !== (input.limit ?? 16000)
    || !count(value.total) || value.total > 131072 || value.offset > value.total
    || typeof value.text !== 'string' || value.text.length > value.limit + 1
    || value.offset + value.text.length > value.total
    || !date(value.bodyUpdatedAt) || !date(value.bodyFetchedAt)
    || typeof value.bodyStale !== 'boolean' || typeof value.bodyTruncated !== 'boolean'
    || value.contentRatingsRevision !== null && !count(value.contentRatingsRevision)) fail();
  const end = value.offset + value.text.length, hasMore = end < value.total;
  if (value.text.length === value.limit + 1) {
    const high = value.text.charCodeAt(value.limit - 1), low = value.text.charCodeAt(value.limit);
    if (high < 0xd800 || high > 0xdbff || low < 0xdc00 || low > 0xdfff) fail();
  }
  if (value.hasMore !== hasMore || value.nextOffset !== (hasMore ? end : null)
    || hasMore && value.text.length === 0) fail();
  return Object.fromEntries(['source', 'id', 'revision', 'text', 'offset', 'limit', 'nextOffset', 'total', 'hasMore',
    'bodyStale', 'bodyTruncated', 'bodyUpdatedAt', 'bodyFetchedAt', 'contentRatingsRevision'].map(key => [key, value[key]]));
}
