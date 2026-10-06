const fail = () => { throw Object.assign(new Error('The Studio resource summary is unsupported or too large.'), { statusCode: 502 }); };
const positive = value => Number.isSafeInteger(value) && value > 0;
const sources = new Set(['all', 'recent', 'favorites', 'mine']);
const cleanString = value => typeof value === 'string' && value.isWellFormed() && !/[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(value);
const localSource = source => source === 'recent' || source === 'favorites';

// Labels are display text, never resource identity. Preserve exact IDs/cursors
// and report changed labels instead of silently dropping a source-page row.
function label(value, maximum) {
  if (typeof value !== 'string') fail();
  const clean = value.toWellFormed().replace(/[\u0000-\u001f\u007f-\u009f\p{Cf}]/gu, ' ');
  let text = '', bytes = 0;
  for (const character of clean) {
    const cost = Buffer.byteLength(JSON.stringify(character)) - 2;
    if (bytes + cost > maximum) break;
    text += character; bytes += cost;
  }
  return { text, changed: text !== value };
}
function cursor(value, source) {
  if (value === null || value === '') return null;
  if (!cleanString(value) || value.length > 2048 || (localSource(source)
    ? !/^local:(0|[1-9][0-9]{0,5})$/.test(value) : value.startsWith('local:'))) fail();
  return value;
}
export function studioResourceProfile(value, input = {}) {
  if (!cleanString(value?.username) || value.username.length > 100
    || value.username !== value.username.trim() || value.username && !/^[\p{L}\p{N}_. -]+$/u.test(value.username)
    || typeof value.hasApiKey !== 'boolean'
    || input.username !== undefined && value.username !== input.username.trim().replace(/^@/, '')) fail();
  return { username: value.username, hasApiKey: value.hasApiKey, accountVerified: false };
}
function resource(value) {
  if (!positive(value?.id) || !positive(value.modelId) || typeof value.favorite !== 'boolean'
    || typeof value.previewAvailable !== 'boolean' || typeof value.textTruncated !== 'boolean') fail();
  const labels = Object.entries({ modelName: 768, name: 768, type: 150, baseModel: 300 })
    .map(([key, maximum]) => [key, label(value[key], maximum)]);
  return { id: value.id, modelId: value.modelId, ...Object.fromEntries(labels.map(([key, result]) => [key, result.text])),
    favorite: value.favorite, previewAvailable: value.previewAvailable,
    textTruncated: value.textTruncated || labels.some(([, result]) => result.changed) };
}
export function studioResourcePage(value, input = {}) {
  const source = input.source ?? 'recent';
  if (!sources.has(source) || value?.source !== source || !Array.isArray(value.items)
    || value.items.length > (localSource(source) ? 24 : 200)
    || new Set(value.items.map(row => row?.id)).size !== value.items.length
    || value.contentRatingsRevision !== null && (!Number.isSafeInteger(value.contentRatingsRevision) || value.contentRatingsRevision < 0)) fail();
  return { source, ...studioResourceProfile(value), contentRatingsRevision: value.contentRatingsRevision,
    items: value.items.map(resource), nextCursor: cursor(value.nextCursor, source) };
}
export function studioResourcePreviews(value, input = {}) {
  if (!Array.isArray(input.versionIds) || !Array.isArray(value?.items) || value.items.length > 50
    || value.items.length !== input.versionIds.length || new Set(input.versionIds).size !== input.versionIds.length) fail();
  return { items: value.items.map((row, index) => {
    if (!positive(row?.id) || row.id !== input.versionIds[index] || typeof row.previewAvailable !== 'boolean') fail();
    return { id: row.id, previewAvailable: row.previewAvailable };
  }) };
}
export function studioResourceChange(value, input = {}) {
  const row = resource(value?.resource);
  if (row.id !== input.versionId || input.favorite !== undefined && row.favorite !== input.favorite) fail();
  return { resource: row };
}
