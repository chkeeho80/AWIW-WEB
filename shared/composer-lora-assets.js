import { appRequestInit } from './app-request.js';
const PAGE_SIZE = 24, MAX_SEARCH_RESULTS = 72, MAX_CANDIDATES = 12;
const text = (value, limit = 500) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
export const normalizeName = value => String(value || '').replaceAll('\\', '/');
export const validName = value => typeof value === 'string' && value.length > 0 && value.length <= 1024
  && !/[\u0000-\u001f]/.test(value) && !/^(?:[a-z]:|\/)/i.test(normalizeName(value))
  && !normalizeName(value).split('/').some(part => !part || part === '.' || part === '..');
const basename = value => normalizeName(value).split('/').at(-1);
const abortIfNeeded = signal => { if (signal?.aborted) throw new DOMException('LoRA lookup canceled.', 'AbortError'); };

export function normalizeComposerLoraTriggerWords(values) {
  const words = [], seen = new Set(); let length = 0;
  for (const value of Array.isArray(values) ? values : []) {
    if (typeof value !== 'string') continue;
    const word = value.trim(), key = word.toLowerCase();
    if (!word || word.length > 512 || /[\u0000-\u001f]/.test(word) || seen.has(key) || length + word.length > 4096) continue;
    words.push(word); seen.add(key); length += word.length;
    if (words.length === 64) break;
  }
  return words;
}

export function safeComposerLoraPreviewUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return '';
  return /^\/api\/(?:civitai|asset-provenance)\/media\/[a-zA-Z0-9_-]+(?:\?[^\s"<>]*)?$/.test(value)
    || /^\/api\/models\/[a-zA-Z0-9_-]+\/preview(?:\?v=[a-zA-Z0-9_.%~-]+)?$/.test(value) ? value : '';
}

/** Presentation only: callers must verify file identity before attaching this to a selection. */
export function presentationFromAsset(asset = {}, { trainedWords } = {}) {
  const modelId = text(asset.id, 160);
  let previewUrl = '';
  if (modelId && asset.hasPreview === true) {
    previewUrl = safeComposerLoraPreviewUrl(`/api/models/${encodeURIComponent(modelId)}/preview${asset.previewRevision ? '?v=' + encodeURIComponent(asset.previewRevision) : ''}`);
  } else {
    // Only app-owned image proxies are allowed. Never embed remote provider URLs.
    const candidates = [asset.remoteMedia?.posterUrl, asset.remoteMedia?.previewUrl, asset.remotePreview];
    previewUrl = candidates.map(safeComposerLoraPreviewUrl).find(Boolean) || '';
  }
  // The list's decorated summary is the chosen, revision-bound metadata source.
  // An explicit empty list also belongs to that version; do not merge older
  // local/provider words into it. Transfer words are the last local fallback.
  const triggerWords = Array.isArray(asset.metadataSummary?.triggerWords) ? asset.metadataSummary.triggerWords
    : Array.isArray(asset.triggerWords) ? asset.triggerWords : trainedWords;
  return {
    modelId, previewUrl,
    displayName: text(asset.displayName) || text(asset.name) || text(asset.file),
    version: text(asset.metadataSummary?.version),
    base: text(asset.metadataSummary?.baseModel) || (asset.base !== 'Unknown' ? text(asset.base) : '') || (asset.family !== 'OTHER' ? text(asset.family) : ''),
    triggerWords: normalizeComposerLoraTriggerWords(triggerWords),
  };
}

/** Resolve one installed execution name without scanning or syncing the library. */
/** @param {{name?:string,environmentId?:string,fetcher?:typeof fetch,signal?:AbortSignal}} [options] */
export async function resolveComposerLoraAsset({ name, environmentId, fetcher = (...args) => fetch(...args), signal } = {}) {
  abortIfNeeded(signal);
  if (!validName(name) || typeof environmentId !== 'string' || !environmentId) return null;
  const request = async (url, body) => {
    abortIfNeeded(signal);
    const response = await fetcher(url, appRequestInit(body, { signal }));
    const data = await response.json();
    abortIfNeeded(signal);
    if (!response.ok) throw Object.assign(new Error(data.error?.message || data.message || 'LoRA asset details could not be loaded.'), { statusCode: response.status });
    return data;
  };
  const file = basename(name), candidates = new Map();
  let total = null;
  for (let offset = 0; offset < MAX_SEARCH_RESULTS; offset += PAGE_SIZE) {
    const params = new URLSearchParams({ q: file, group: 'loras', scope: 'models', status: 'available', sort: 'name', limit: String(PAGE_SIZE), offset: String(offset) });
    const page = await request('/api/models?' + params);
    if (!Array.isArray(page.items) || !Number.isSafeInteger(page.total) || page.total < 0) throw new Error('The LoRA asset list was incomplete.');
    // An incomplete candidate set cannot establish an unambiguous identity.
    if (page.total > MAX_SEARCH_RESULTS || total !== null && page.total !== total) return null;
    total = page.total;
    for (const asset of page.items) {
      if (typeof asset?.id !== 'string' || !asset.id || typeof asset.fileRevision !== 'string' || !asset.fileRevision
        || asset.availability !== 'available' || !validName(asset.file) || basename(asset.file).toLowerCase() !== file.toLowerCase()) continue;
      candidates.set(asset.id, asset);
    }
    if (candidates.size > MAX_CANDIDATES) return null;
    if (offset + page.items.length >= total) break;
    if (page.items.length !== PAGE_SIZE) return null;
  }
  let match = null;
  for (const asset of candidates.values()) {
    let mapping;
    try {
      mapping = await request(`/api/comfy/environments/${encodeURIComponent(environmentId)}/lora-transfer`, { modelId: asset.id, fileRevision: asset.fileRevision });
    } catch (error) {
      // A saved asset need not be installed in this environment. Other failures
      // remain visible to the caller, which can retain the filename fallback.
      if ([404, 409].includes(error.statusCode)) continue;
      throw error;
    }
    if (!verifiedLora(mapping, asset, environmentId)
      || normalizeName(mapping.lora.name) !== normalizeName(name)) continue;
    if (match) return null;
    match = presentationFromAsset(asset, { trainedWords: mapping.lora.trainedWords });
  }
  abortIfNeeded(signal);
  return match;
}


export function verifiedLora(mapping, asset, environmentId) {
  return mapping?.verified === true && mapping.environmentId === environmentId && mapping.modelId === asset.id &&
    !!asset.fileRevision && mapping.fileRevision === asset.fileRevision && validName(mapping.lora?.name);
}

export const loraKey = (environmentId, name) => environmentId + '|' + normalizeName(name);
export const loraSearch = (word, base, offset, limit) => {
  const parameters = new URLSearchParams({ group: 'loras', status: 'available', scope: 'models', q: word, sort: 'name', limit: String(limit), offset: String(offset) });
  if (base) parameters.set('base', base);
  return '/api/models?' + parameters;
};
const SIDE_FILES = new Set(['loras', 'vae', 'text_encoders', 'clip', 'clip_vision', 'embeddings', 'controlnet', 'upscale_models']);
export const modelStem = value => basename(value).replace(/\.[a-z0-9]+$/i, '');
export async function findModelAsset(names, request) {
  for (const name of names.filter(validName).slice(0, 4)) {
    try {
      const data = await request('/api/models?' + new URLSearchParams({ status: 'available', scope: 'models', q: modelStem(name), limit: '40' }));
      const matches = (data.items || []).filter(row => !SIDE_FILES.has(row.group) && basename(row.file).toLowerCase() === basename(name).toLowerCase());
      const exact = matches.filter(row => normalizeName(row.file) === normalizeName(name));
      const hits = exact.length ? exact : matches;
      if (hits.length === 1 && hits[0].base && hits[0].base !== 'Unknown') return hits[0];
    } catch (failure) { if (failure.name === 'AbortError') throw failure; }
  }
}
