import { fail, plainText } from './civitai-client.mjs';
import { id } from './civitai-curate-rules.mjs';
import { curateImageReferences } from './civitai-curate-images.mjs';
import { requireContentRatings, mediaAllowed, filterVersionForBrowsing, normalizeMediaRating } from './civitai-content-ratings.mjs';

const assertActive = signal => { if (signal?.aborted) throw fail(499, 'The operation was cancelled.'); };
const hasIdentity = reference => Boolean(reference.versionId || reference.modelId || reference.hash);
const attributionFor = (reference, attributions) => attributions.find(value =>
  reference.versionId ? value.versionId === reference.versionId && (!reference.modelId || value.modelId === reference.modelId)
    : reference.modelId && value.modelId === reference.modelId);

export function createCurateResourceLookup({ client, mediaURL, resolveResources, getContentRatings }) {
  const resourceCache = new Map(), imageSourceCache = new Map();
  let generation = 0;
  async function resolve(body, { signal, strictImage = false } = {}) {
    assertActive(signal);
    const started = generation;
    const prefs = getContentRatings || strictImage ? { ...requireContentRatings(getContentRatings?.()) } : null, ratingScope = prefs ? JSON.stringify([prefs.revision, prefs.mask]) : '';
    const assertRatings = () => { assertActive(signal); if (started !== generation) throw fail(409, 'Civitai settings changed. Reopen the image.'); if (getContentRatings) { const current = requireContentRatings(getContentRatings()); if (JSON.stringify([current.revision, current.mask]) !== ratingScope) throw fail(409, 'Content ratings changed. Reopen the image.'); } };
    if (!Array.isArray(body.references) || body.references.length > 40) throw fail(400, 'Use at most 40 image resource references.');
    let references = curateImageReferences({ resources: body.references }), resourceImageAllowed = true, attributions = [], sourceChecked = false; const warnings = [];
    const imageId = id(body.imageId, true), cacheKey = JSON.stringify([imageId, references, ratingScope, strictImage]), cached = structuredClone(resourceCache.get(cacheKey));
    const sourceCacheKey = JSON.stringify([imageId, ratingScope, strictImage]), sourceCached = structuredClone(imageSourceCache.get(sourceCacheKey));
    const validCache = cached && cached.expires > Date.now();
    if (validCache) { references = cached.references; attributions = cached.attributions || []; sourceChecked = cached.sourceChecked === true; }
    else if (body.remote === true && sourceCached?.expires > Date.now()) {
      references = curateImageReferences({ resources: [...references, ...sourceCached.references] }); attributions = sourceCached.attributions; sourceChecked = true;
    }
    else if ((typeof client.imageResources === 'function' || !references.some(hasIdentity) || references.some(reference => !hasIdentity(reference))) && imageId && body.remote === true) {
      let imageReferences = [];
      try {
        const page = await client.request('/api/v1/images?' + new URLSearchParams({ imageId, limit: 1, withMeta: 'true', ...(prefs ? { browsingLevel: String(prefs.mask) } : {}) }), { signal });
        assertRatings();
        if (strictImage && (!Array.isArray(page?.items) || page.items.length > 1 || page.items.some(item =>
          !item || typeof item !== 'object' || Array.isArray(item) || !Number.isSafeInteger(item.id) || item.id < 1))) throw fail(502, 'Civitai returned an invalid selected image.');
        const raw = Array.isArray(page?.items) && page.items.find(item => item?.id === imageId);
        if (strictImage && (!raw || raw.type && raw.type !== 'image' || !mediaAllowed(raw, prefs.mask))) throw fail(404, 'The selected image is unavailable for these content ratings.');
        resourceImageAllowed = !!raw && (!raw.type || raw.type === 'image') && (!prefs || mediaAllowed(raw, prefs.mask));
        if (raw && resourceImageAllowed) { imageReferences = curateImageReferences(raw); references = curateImageReferences({ resources: [...references, ...imageReferences] }); }
        else if (typeof client.imageResources === 'function') warnings.push('Linked image resources could not be checked.');
      } catch (error) { assertRatings(); if (strictImage || [409, 428].includes(error.statusCode)) throw error; warnings.push('Linked image resources could not be checked.'); resourceImageAllowed = false; }
      if (resourceImageAllowed && typeof client.imageResources === 'function') {
        try {
          const rows = await client.imageResources(imageId, { signal });
          assertRatings();
          if (!Array.isArray(rows) || rows.length > 100 || Array.from(rows).some(row => !row || typeof row !== 'object' || Array.isArray(row)
            || !Number.isSafeInteger(row.modelId) || row.modelId < 1 || !Number.isSafeInteger(row.versionId ?? row.modelVersionId) || (row.versionId ?? row.modelVersionId) < 1
            || row.versionId !== undefined && row.modelVersionId !== undefined && row.versionId !== row.modelVersionId
            || row.imageId !== undefined && row.imageId !== imageId)) throw fail(502, 'Civitai returned invalid image resource identities.');
          attributions = rows.map(row => ({ source: 'civitai-image-resources', modelId: row.modelId, versionId: row.versionId ?? row.modelVersionId,
            name: plainText(row.name || row.modelName, 256), versionName: plainText(row.versionName || row.modelVersionName, 256), type: plainText(row.type || row.modelType, 64) }));
          references = curateImageReferences({ resources: [...references, ...rows] }); sourceChecked = true;
          while (imageSourceCache.size >= 100) imageSourceCache.delete(imageSourceCache.keys().next().value);
          imageSourceCache.set(sourceCacheKey, structuredClone({ references: curateImageReferences({ resources: [...imageReferences, ...rows] }), attributions, expires: Date.now() + 600000 }));
        }
        catch { assertActive(signal); warnings.push('Civitai image resource records could not be checked.'); }
      }
    }
    assertRatings();
    const items = resolveResources ? await resolveResources(references, { remote: false, signal }) : references.map(reference => ({ reference, candidates: [], remote: null, status: 'unresolved' }));
    assertRatings();
    const checkItems = values => {
      if (strictImage && (!Array.isArray(values) || values.length !== references.length || values.some((item, index) =>
        !item || typeof item !== 'object' || JSON.stringify(item.reference) !== JSON.stringify(references[index])))) throw fail(502, 'The resource resolver returned invalid selected-image references.');
    };
    checkItems(items);
    // Resolve only the selected image, and at most eight unknown identities.
    // Local presence is checked afresh; cached provider metadata can be reused.
    let remaining = 8;
    for (let index = 0; index < items.length; index++) {
      assertRatings();
      const item = items[index], reference = references[index];
      if (item.remote || item.candidates?.some(value => ['exact', 'resource'].includes(value.confidence))) continue;
      const old = validCache && cached.items.find(value => JSON.stringify(value.reference) === JSON.stringify(reference));
      if (old?.remote) { items[index] = { ...item, remote: old.remote, status: 'matched' }; continue; }
      if (body.remote !== true || remaining <= 0 || !(reference.versionId || reference.modelId || reference.hash)) continue;
      remaining--;
      try { if (resolveResources) items[index] = (await resolveResources([reference], { remote: true, signal }))[0] || item; }
      catch { assertRatings(); items[index] = { ...item, error: 'Model details are temporarily unavailable.' }; }
      if (items[index].error) warnings.push('Some linked model details could not be loaded.');
    }
    assertRatings();
    // Metadata hashes can omit their algorithm. Compare them only with the
    // exact versions independently linked to this image, after those versions
    // have been read. This pass uses cached file hashes and performs no reads
    // from the provider or guesses from a filename/hash length.
    const knownVersionIds = sourceChecked ? [...new Set(attributions.map(value => value.versionId))] : [];
    const unresolvedHashes = knownVersionIds.length ? items.flatMap((item, index) => !item.remote && item.reference.hash
      && !item.reference.algorithm && !item.reference.hash_algorithm && !item.reference.modelId && !item.reference.versionId ? [index] : []) : [];
    if (resolveResources && unresolvedHashes.length) {
      const resolved = await resolveResources(unresolvedHashes.map(index => references[index]), { remote: false, signal, knownVersionIds });
      assertRatings();
      if (!Array.isArray(resolved) || resolved.length !== unresolvedHashes.length || resolved.some((item, index) =>
        !item || JSON.stringify(item.reference) !== JSON.stringify(references[unresolvedHashes[index]]))) throw fail(502, 'The resource resolver returned invalid selected-image references.');
      for (let index = 0; index < resolved.length; index++) if (resolved[index].remote) items[unresolvedHashes[index]] = resolved[index];
    }
    checkItems(items);
    for (const item of items) {
      const attribution = attributionFor(item.reference, attributions);
      if (attribution) item.attribution = attribution;
    }
    if (prefs) for (const item of items) if (item.remote) {
      const remote = item.remote;
      if (Array.isArray(remote.images)) { const filtered = filterVersionForBrowsing(remote, prefs), cover = filtered.images.find(image => !image.type || image.type === 'image' || image.type === 'video' && (image.posterUrl || image.previewUrl || image.posterSourceUrl)); item.remote = { ...filtered, previewUrl: cover?.posterUrl || cover?.previewUrl || (cover?.posterSourceUrl ? mediaURL(cover.posterSourceUrl, { fallback: cover.posterFallbackSourceUrl }) : cover?.type !== 'video' && cover?.url ? mediaURL(cover.url) : null), contentRating: normalizeMediaRating(cover), videoUrl: null }; }
      else if (!mediaAllowed(remote, prefs.mask)) item.remote = { ...remote, previewUrl: null, videoUrl: null, previewStatus: normalizeMediaRating(remote).known ? 'filtered' : 'unrated' };
    }
    if (body.remote === true && (!warnings.length || sourceChecked)) { while (resourceCache.size >= 100) resourceCache.delete(resourceCache.keys().next().value); resourceCache.set(cacheKey, structuredClone({ references, items, attributions, sourceChecked, expires: Date.now() + 600000 })); }
    return { references, items, warnings: [...new Set(warnings)] };
  }
  return { resolve, clear() { generation++; resourceCache.clear(); imageSourceCache.clear(); } };
}
