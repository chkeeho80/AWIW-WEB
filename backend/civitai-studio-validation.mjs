import path from 'node:path';
import { createHash } from 'node:crypto';

export const MiB = 1024 * 1024;
export const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
export const RATINGS = { PG: 1, PG13: 2, R: 4, X: 8, XXX: 16 };
export const ATTACHMENT_MIME = {
  '.pdf': 'application/pdf', '.zip': 'application/zip', '.json': 'application/json',
  '.yaml': 'application/x-yaml', '.yml': 'application/x-yaml', '.txt': 'text/plain',
  '.md': 'text/markdown', '.py': 'text/x-python-script',
};
export const BUCKETS = new Set([
  'civitai-modelfiles', 'civitai-prod', 'civitai-prod-settled',
  'civitai-delivery-worker-prod', 'civitai-delivery-worker-prod-2023-05-01',
  'civitai-delivery-worker-prod-2023-10-01',
]);

export const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
export const json = (value, fallback = {}) => {
  try { return JSON.parse(value); } catch { return fallback; }
};
export const clone = value => JSON.parse(JSON.stringify(value));
export const stamp = () => new Date().toISOString();
export const hash = value => createHash('sha256').update(value).digest('hex');
export const imageLimit = draft => draft.kind === 'article' ? 100 : 20;
export const includedResources = image => (image.resources || []).filter(resource => resource.included !== false);

export function text(value, max, field) {
  if (typeof value !== 'string' || value.length > max || value.includes('\0')) {
    throw fail(400, `${field} is invalid or too long.`);
  }
  return value;
}

export function id(value, optional = true) {
  if (optional && (value === null || value === undefined || value === '')) return null;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) throw fail(400, 'A Civitai ID must be a positive integer.');
  return number;
}

export function tags(value, max) {
  if (!Array.isArray(value) || value.length > max) throw fail(400, `Use at most ${max} tags.`);
  return [...new Set(value.map(item => text(item, 128, 'Tag').trim().toLowerCase()).filter(Boolean))];
}

export function selectedGalleryIds(value, draft) {
  if (!Array.isArray(value) || value.length > 1000) throw fail(400, 'Choose a bounded list of Gallery images.');
  const ids = [...new Set(value.map(gid => text(gid, 180, 'Gallery ID')))];
  if (ids.some(gid => !gid) || ids.length > imageLimit(draft)) {
    throw fail(400, `This ${draft.kind === 'article' ? 'article' : 'image post'} can contain up to ${imageLimit(draft)} distinct Gallery images.`);
  }
  return ids;
}

export function resourceSnapshot(detail) {
  const resources = new Map();
  const add = value => {
    const versionId = Number(value.versionId);
    if (!Number.isSafeInteger(versionId) || versionId < 1) return;
    const previous = resources.get(versionId);
    resources.set(versionId, {
      ...previous, versionId, type: value.type || previous?.type || '',
      weight: previous?.weight ?? null, included: true,
      name: value.name || previous?.name || '', versionName: value.versionName || previous?.versionName || '',
    });
  };
  for (const reference of detail.metadata?.references || []) {
    add({ versionId: reference.versionId, type: reference.kind, name: reference.name });
  }
  for (const relation of detail.relations || []) {
    const remote = relation.remote;
    if (remote && ['exact', 'resource'].includes(remote.confidence)) {
      add({ versionId: remote.versionId, type: remote.type || relation.reference?.kind, name: remote.name, versionName: remote.version });
      continue;
    }
    const candidates = (relation.candidates || []).filter(candidate => ['exact', 'resource'].includes(candidate.confidence) && candidate.provider?.versionId);
    const versions = new Set(candidates.map(candidate => candidate.provider.versionId));
    if (versions.size === 1) {
      add({ versionId: candidates[0].provider.versionId, type: relation.reference?.kind, name: candidates[0].name });
    }
  }
  return [...resources.values()].slice(0, 20);
}

export function parsedTrpc(raw) {
  if (raw?.error) throw fail(502, 'Civitai rejected the draft request.');
  if (!raw?.result || !Object.hasOwn(raw.result, 'data')) throw fail(502, 'Civitai returned an invalid draft response.');
  const value = raw.result.data;
  return value && Object.hasOwn(value, 'json') ? value.json : value;
}

export function categoryItems(data) {
  const items = Array.isArray(data) ? data : data?.items;
  if (!Array.isArray(items)) throw fail(502, 'Civitai returned an invalid article category list. Try refreshing again.');
  if (!items.length) throw fail(502, 'Civitai returned no article categories. Try refreshing again.');
  if (items.some(category => !Number.isSafeInteger(category?.id) || category.id < 1 || typeof category.name !== 'string'
    || category.name.length > 100 || category.name.includes('\0') || !category.name.trim())) {
    throw fail(502, 'Civitai returned an invalid article category list. Try refreshing again.');
  }
  return items.slice(0, 100).map(category => ({ id: category.id, name: category.name.trim().toLowerCase() }));
}

export function validateStudioUploadUrl(value, { attachment = false } = {}) {
  if (typeof value !== 'string' || value.length > 8192 || /[\s\\]/.test(value)) throw fail(502, 'Civitai returned an invalid upload address.');
  let url;
  try { url = new URL(value); } catch { throw fail(502, 'Civitai returned an invalid upload address.'); }
  const r2 = /^(?:[a-z0-9-]+\.)?[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(url.hostname);
  const trusted = r2 || !attachment && (
    ['upload.image.civitai.com', 'image.civitai.com', 'upload.civitai.com'].includes(url.hostname)
    || /^[a-z0-9.-]+\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(url.hostname)
    || /^s3\.[a-z0-9-]+\.backblazeb2\.com$/.test(url.hostname)
  );
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || !trusted) {
    throw fail(502, 'The upload host is not an approved Civitai storage host.');
  }
  return url;
}

export function attachmentLocation(value, signed = false) {
  const url = validateStudioUploadUrl(value, { attachment: true });
  if (!!url.search !== signed) throw fail(502, 'Invalid attachment storage signature.');
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { throw fail(502, 'Invalid attachment storage location.'); }
  const parts = pathname.split('/').filter(Boolean);
  const hostBucket = url.hostname.match(/^([a-z0-9-]+)\.[a-f0-9]{32}\.r2\./)?.[1];
  const bucket = hostBucket || parts.shift();
  if (!BUCKETS.has(bucket) || parts.length !== 3 || parts[0] !== 'default' || !/^\d+$/.test(parts[1])
    || !ATTACHMENT_MIME[path.extname(parts[2]).toLowerCase()] || parts[2].includes('\\')) {
    throw fail(502, 'Invalid attachment storage location.');
  }
  return { bucket, key: parts.join('/'), location: url.origin + url.pathname };
}

export function safeMetadata(value, depth = 0, budget = { remaining: 8192 }) {
  if (depth > 16 || --budget.remaining < 0) return undefined;
  if (value === null || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    return /^(?:[a-z]:[\\/]|file:|\\\\)/i.test(value) || /\bbearer\s+[\w.-]{12,}/i.test(value) ? undefined : value.slice(0, 65536);
  }
  if (Array.isArray(value)) return value.slice(0, 512).map(item => safeMetadata(item, depth + 1, budget)).filter(item => item !== undefined);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value).slice(0, 256)) {
      if (key === '__proto__' || /^(?:api.?key|password|token|secret|authorization|cookie|credentials|access.?token|refresh.?token)$/i.test(key)) continue;
      const clean = safeMetadata(item, depth + 1, budget);
      if (clean !== undefined) out[key] = clean;
    }
    return out;
  }
  return undefined;
}

export function metaForImage(image) {
  const base = safeMetadata(image.meta) || {};
  const prune = (value, depth = 0) => {
    if (depth > 16 || !value || typeof value !== 'object') return;
    for (const key of Object.keys(value)) {
      const folded = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (['resources', 'modelresources', 'generationresources', 'unmatchedresources', 'model', 'modelhash', 'hashes', 'lorahashes', 'tihashes', 'civitairesources'].includes(folded)) delete value[key];
      else if (!['workflow', 'prompt'].includes(folded)) prune(value[key], depth + 1);
    }
  };
  prune(base);
  base.prompt = image.positive;
  base.negativePrompt = image.negative;
  const resources = includedResources(image);
  if (resources.length) base.civitaiResources = resources.map(resource => ({
    modelVersionId: resource.versionId, ...(resource.type ? { type: resource.type } : {}),
    ...(resource.weight !== null ? { weight: resource.weight } : {}),
  }));
  return base;
}
