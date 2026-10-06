import { fail } from './civitai-client.mjs';
import { id } from './civitai-curate-rules.mjs';
import { curateImageReferences } from './civitai-curate-images.mjs';
import { requireContentRatings, mediaAllowed, filterVersionForBrowsing, normalizeMediaRating } from './civitai-content-ratings.mjs';

const assertActive = signal => { if (signal?.aborted) throw fail(499, 'The operation was cancelled.'); };

export function createCurateResourceLookup({ client, mediaURL, resolveResources, getContentRatings }) {
  const resourceCache = new Map();
  let generation = 0;
  async function resolve(body, { signal, strictImage = false } = {}) {
    assertActive(signal);
    const started = generation;
    const prefs = getContentRatings || strictImage ? { ...requireContentRatings(getContentRatings?.()) } : null, ratingScope = prefs ? JSON.stringify([prefs.revision, prefs.mask]) : '';
    const assertRatings = () => { assertActive(signal); if (started !== generation) throw fail(409, 'Civitai settings changed. Reopen the image.'); if (getContentRatings) { const current = requireContentRatings(getContentRatings()); if (JSON.stringify([current.revision, current.mask]) !== ratingScope) throw fail(409, 'Content ratings changed. Reopen the image.'); } };
    if (!Array.isArray(body.references) || body.references.length > 40) throw fail(400, 'Use at most 40 image resource references.');
    let references = curateImageReferences({ resources: body.references }), resourceImageAllowed = true; const warnings = [];
    const imageId = id(body.imageId, true), cacheKey = JSON.stringify([imageId, references, ratingScope, strictImage]), cached = structuredClone(resourceCache.get(cacheKey));
    if (cached && cached.expires > Date.now()) references = cached.references;
    else if (!references.some(ref => ref.versionId || ref.modelId || ref.hash) && imageId && body.remote === true) {
      try {
        const page = await client.request('/api/v1/images?' + new URLSearchParams({ imageId, limit: 1, withMeta: 'true', ...(prefs ? { browsingLevel: String(prefs.mask) } : {}) }), { signal });
        assertRatings();
        if (strictImage && (!Array.isArray(page?.items) || page.items.length > 1 || page.items.some(item =>
          !item || typeof item !== 'object' || Array.isArray(item) || !Number.isSafeInteger(item.id) || item.id < 1))) throw fail(502, 'Civitai returned an invalid selected image.');
        const raw = Array.isArray(page?.items) && page.items.find(item => item?.id === imageId);
        if (strictImage && (!raw || raw.type && raw.type !== 'image' || !mediaAllowed(raw, prefs.mask))) throw fail(404, 'The selected image is unavailable for these content ratings.');
        resourceImageAllowed = !prefs || !!raw && mediaAllowed(raw, prefs.mask);
        if (raw && resourceImageAllowed) references = curateImageReferences({ ...raw, resources: [...references, ...(Array.isArray(raw.resources) ? raw.resources : [])] });
      } catch (error) { assertRatings(); if (strictImage || [409, 428].includes(error.statusCode)) throw error; warnings.push('Linked image resources could not be checked.'); if (prefs) resourceImageAllowed = false; }
      if (resourceImageAllowed && !references.some(ref => ref.versionId || ref.modelId || ref.hash) && typeof client.imageResources === 'function') {
        try { references = curateImageReferences({ resources: [...references, ...await client.imageResources(imageId, { signal })] }); }
        catch { assertActive(signal); warnings.push('The public image page could not provide linked model details.'); }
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
      const old = cached?.expires > Date.now() && cached.items.find(value => JSON.stringify(value.reference) === JSON.stringify(reference));
      if (old?.remote) { items[index] = { ...item, remote: old.remote, status: 'matched' }; continue; }
      if (body.remote !== true || remaining <= 0 || !(reference.versionId || reference.modelId || reference.hash)) continue;
      remaining--;
      try { if (resolveResources) items[index] = (await resolveResources([reference], { remote: true, signal }))[0] || item; }
      catch { assertRatings(); items[index] = { ...item, error: 'Model details are temporarily unavailable.' }; }
      if (items[index].error) warnings.push('Some linked model details could not be loaded.');
    }
    assertRatings();
    checkItems(items);
    if (prefs) for (const item of items) if (item.remote) {
      const remote = item.remote;
      if (Array.isArray(remote.images)) { const filtered = filterVersionForBrowsing(remote, prefs), cover = filtered.images.find(image => !image.type || image.type === 'image'); item.remote = { ...filtered, previewUrl: cover?.previewUrl || (cover?.url ? mediaURL(cover.url) : null), videoUrl: null }; }
      else if (!mediaAllowed(remote, prefs.mask)) item.remote = { ...remote, previewUrl: null, videoUrl: null, previewStatus: normalizeMediaRating(remote).known ? 'filtered' : 'unrated' };
    }
    if (body.remote === true && !warnings.length) { while (resourceCache.size >= 100) resourceCache.delete(resourceCache.keys().next().value); resourceCache.set(cacheKey, structuredClone({ references, items, expires: Date.now() + 600000 })); }
    return { references, items, warnings: [...new Set(warnings)] };
  }
  return { resolve, clear() { generation++; resourceCache.clear(); } };
}
