import { fail, plainText } from './civitai-client.mjs';
import { matchesCuratePrompt, fold } from './civitai-curate-rules.mjs';
import { requireContentRatings, normalizeMediaRating, mediaAllowed } from './civitai-content-ratings.mjs';

function metadataLayers(raw) {
  const layers = []; let meta = raw?.meta;
  while (meta && typeof meta === 'object' && !Array.isArray(meta) && layers.length < 4) { layers.push(meta); meta = meta.meta; }
  return layers;
}
export function curateImageMetadata(raw) {
  // Both {meta:{prompt,...}} and {meta:{id,meta:{prompt,...}}} are returned by
  // the public endpoint. The wrapper identity is not a generation setting.
  return Object.fromEntries(metadataLayers(raw).flatMap(meta => Object.entries(meta).filter(([key]) => !['id', 'meta'].includes(key))));
}

const referenceMetadataKeys = new Set(['resources', 'civitairesources', 'modelversionids', 'modelids', 'modelid', 'modelversionid', 'versionid']);
function hasMetadataValue(value, depth = 0) {
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean') return true;
  if (!value || typeof value !== 'object' || depth >= 4) return false;
  return Object.values(value).some(item => hasMetadataValue(item, depth + 1));
}
export function curateImageMetadataStatus(raw, meta = curateImageMetadata(raw)) {
  // Resource links are available independently of generation metadata. Neither
  // those links nor an omitted provider field prove that a prompt is available.
  if (Object.entries(meta).some(([key, value]) => !referenceMetadataKeys.has(key.toLowerCase()) && hasMetadataValue(value))) return 'present';
  if (!raw || !Object.hasOwn(raw, 'meta') || raw.meta === undefined) return 'unknown';
  let layer = raw.meta;
  for (let depth = 0; depth < 4; depth++) {
    if (layer === null) return 'none';
    if (!layer || typeof layer !== 'object' || Array.isArray(layer)) return 'unknown';
    if (!Object.hasOwn(layer, 'meta')) return 'none';
    layer = layer.meta;
  }
  return 'unknown';
}

// Civitai may provide an empty resources array alongside civitaiResources and
// top-level version IDs. These are complementary evidence, never alternatives.
export function curateImageReferences(raw = {}) {
  const layers = metadataLayers(raw), refs = new Map();
  const positive = value => typeof value !== 'boolean' && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0;
  const values = [...(Array.isArray(raw.resources) ? raw.resources : []), ...layers.flatMap(meta => [...(Array.isArray(meta.resources) ? meta.resources : []), ...(Array.isArray(meta.civitaiResources) ? meta.civitaiResources : []), ...(Array.isArray(meta.modelVersionIds) ? meta.modelVersionIds.map(versionId => ({ versionId })) : [])]), ...(Array.isArray(raw.modelVersionIds) ? raw.modelVersionIds.map(versionId => ({ versionId })) : [])];
  for (const item of values.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue;
    const modelId = positive(item.modelId), versionId = positive(item.modelVersionId || item.versionId), hash = /^[a-f\d]{8,128}$/i.test(String(item.hash || '')) ? String(item.hash) : '';
    const name = plainText(item.modelName || item.name, 256), type = plainText(item.type || item.modelType, 64), versionName = plainText(item.versionName || item.modelVersionName, 256);
    if (!modelId && !versionId && !hash && !name) continue;
    const key = versionId ? `version:${versionId}` : modelId ? `model:${modelId}` : hash ? `hash:${hash.toLowerCase()}` : `name:${fold(name)}:${fold(type)}`;
    const current = refs.get(key) || {};
    refs.set(key, { ...current, ...(modelId ? { modelId } : {}), ...(versionId ? { versionId } : {}), ...(hash ? { hash, ...(item.algorithm || item.hashType ? { algorithm: String(item.algorithm || item.hashType).slice(0, 32) } : {}) } : {}), name: name || current.name || '', type: type || current.type || '', ...(versionName || current.versionName ? { versionName: versionName || current.versionName } : {}) });
    if (refs.size >= 40) break;
  }
  return [...refs.values()];
}

export function createCurateImageNormalizer({ mediaURL, getContentRatings }) {
  return function image(raw, rules, selector) {
    if (!Number.isSafeInteger(raw?.id) || raw.id < 1 || raw.type && raw.type !== 'image') return null;
    if (getContentRatings && !mediaAllowed(raw, requireContentRatings(getContentRatings()).mask)) return null;
    const meta = curateImageMetadata(raw), originalPrompt = String(meta.prompt || ''), truncated = originalPrompt.length > 32000 || raw.promptTruncated === true;
    const prompt = originalPrompt.slice(0, 32000); if (!matchesCuratePrompt(rules, prompt, truncated)) return null;
    const safeMeta = Object.fromEntries(Object.entries(meta).filter(([key, value]) => !['prompt', 'negativePrompt'].includes(key) && ['string', 'number', 'boolean'].includes(typeof value)).slice(0, 60).map(([key, value]) => [plainText(key, 100), typeof value === 'string' ? value.slice(0, 2000) : value]));
    const refs = curateImageReferences(raw);
    const reasons = [];
    if (selector.creator) reasons.push({ kind: 'creator', label: '@' + selector.creator.username, evidence: selector.creator.userId || selector.creator.username });
    if (selector.resource) reasons.push({ kind: selector.resource.kind, label: selector.resource.versionName || selector.resource.name || `${selector.resource.kind} ${selector.resource.modelVersionId || selector.resource.modelId}`, evidence: selector.resource.modelVersionId || selector.resource.modelId });
    if (selector.baseModel) reasons.push({ kind: 'baseModel', label: selector.baseModel, evidence: selector.baseModel });
    for (const term of rules.includeTerms) reasons.push({ kind: 'prompt', label: term, evidence: term });
    if (!reasons.length) reasons.push({ kind: 'order', label: `${rules.sort} · ${rules.period}` });
    const createdAt = String(raw.createdAt || ''); if (['Newest', 'Oldest'].includes(rules.sort) && !Number.isFinite(Date.parse(createdAt))) throw fail(502, 'Civitai returned an image without a usable timestamp for date ordering.');
    return { id: raw.id, previewUrl: mediaURL(raw.url), username: plainText(raw.username || raw.user?.username, 96), createdAt, width: Number(raw.width) || 0, height: Number(raw.height) || 0, baseModel: plainText(raw.baseModel, 256), nsfwLevel: Number(raw.browsingLevel) || Number(raw.nsfwLevel) || 0, contentRating: normalizeMediaRating(raw), prompt, promptTruncated: truncated, negativePrompt: String(meta.negativePrompt || '').slice(0, 32000), meta: safeMeta, metadataStatus: curateImageMetadataStatus(raw, meta), resources: refs, reasons };
  }
}
