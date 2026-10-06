import {fail} from './civitai-studio-validation.mjs';

const LABEL_BUDGETS = {modelName: 768, name: 768, type: 150, baseModel: 300};
const SOURCES = ['all', 'recent', 'favorites', 'mine'];
const positive = value => Number.isSafeInteger(value) && value > 0;
const validString = (value, max) => typeof value === 'string' && value.isWellFormed() && value.length <= max
  && !/[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(value);
const localSource = source => ['recent', 'favorites'].includes(source);
const invalidSource = () => {throw fail(502, 'The Studio resource data exceeds its supported summary boundary.');};

export function studioResourceCursor(value, source) {
  if (value === null || value === undefined || value === '') return null;
  if (!validString(value, 2048)) invalidSource();
  const wrongMode = localSource(source) ? !/^local:(0|[1-9][0-9]{0,5})$/.test(value) : value.startsWith('local:');
  if (wrongMode) invalidSource();
  return value;
}

function label(value, max) {
  if (typeof value !== 'string') invalidSource();
  const safe = value.toWellFormed().replace(/[\u0000-\u001f\u007f-\u009f\p{Cf}]/gu, ' ');
  let result = '', bytes = 0;
  for (const character of safe) {
    const cost = Buffer.byteLength(JSON.stringify(character)) - 2;
    if (bytes + cost > max) break;
    result += character;
    bytes += cost;
  }
  return {value: result, changed: result !== value};
}

const availableProxy = value => typeof value === 'string' && value.length === '/api/civitai/media/'.length + 64
  && /^\/api\/civitai\/media\/[a-f0-9]{64}$/.test(value);

export function studioResourceProfile(value, requestedUsername) {
  if (!value || !validString(value.username, 100) || value.username !== value.username.trim()
    || value.username && !/^[\p{L}\p{N}_. -]+$/u.test(value.username) || typeof value.hasApiKey !== 'boolean') invalidSource();
  if (requestedUsername !== undefined && value.username !== requestedUsername) invalidSource();
  return {username: value.username, hasApiKey: value.hasApiKey, accountVerified: false};
}

export function studioResourceHeader(value) {
  if (!value || !positive(value.id) || !positive(value.modelId) || typeof value.favorite !== 'boolean') invalidSource();
  let changed = value.textTruncated === true;
  const labels = {};
  for (const [key, budget] of Object.entries(LABEL_BUDGETS)) {
    const clean = label(value[key], budget);
    labels[key] = clean.value;
    changed ||= clean.changed;
  }
  return {id: value.id, modelId: value.modelId, ...labels, favorite: value.favorite,
    previewAvailable: availableProxy(value.thumbnailUrl), textTruncated: changed};
}

export function studioResourcePage(value, source) {
  if (!SOURCES.includes(source) || !value || !Array.isArray(value.items)
    || value.items.length > (localSource(source) ? 24 : 200)) invalidSource();
  const items = value.items.map(studioResourceHeader);
  if (new Set(items.map(item => item.id)).size !== items.length) invalidSource();
  const revision = value.contentRatingsRevision ?? null;
  if (revision !== null && (!Number.isSafeInteger(revision) || revision < 0)) invalidSource();
  return {source, ...studioResourceProfile(value), contentRatingsRevision: revision, items,
    nextCursor: studioResourceCursor(value.nextCursor, source)};
}

export function studioResourcePreviews(value, ids) {
  if (!value || !Array.isArray(value.items) || value.items.length !== ids.length
    || value.items.some((item, index) => item.id !== ids[index])) invalidSource();
  return {items: value.items.map(item => ({id: item.id, previewAvailable: availableProxy(item.thumbnailUrl)}))};
}
