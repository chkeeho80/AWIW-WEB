import { fail, parseIdentity } from './civitai-client.mjs';
import { requireContentRatings, requiresExpandedCatalog, filterVersionForBrowsing } from './civitai-content-ratings.mjs';

// Provider identity, browsing policy and fresh library presence are shared by
// HTTP and future tool callers. Neither transport owns these decisions.
export function createCivitaiCatalog({ client, contentRatings, checkContentRatings,
  cacheResult, storeVersion, getCachedVersion, adaptVersion, withOwnedFiles, settings }) {
  function project(result, prefs) {
    checkContentRatings(prefs);
    const version = value => filterVersionForBrowsing(value, prefs);
    return {
      ...result,
      ...(result.versions ? { versions: result.versions.map(version) } : {}),
      ...(result.items ? { items: result.items.map(item => {
        const versions = item.versions.map(version);
        return { ...item, versions, previewStatus: versions.some(v => v.previewStatus === 'available') ? 'available'
          : versions.some(v => v.previewStatus === 'unrated') ? 'unrated'
          : versions.some(v => v.previewStatus === 'filtered') ? 'filtered' : 'unavailable' };
      }) } : {}),
      contentRatingsRevision: prefs.revision,
    };
  }

  async function search(filters, { signal }) {
    const prefs = requireContentRatings(contentRatings()), q = filters.q || '';
    const result = q && parseIdentity(q).kind !== 'text'
      ? await client.resolve(q, { signal })
      : await client.search({ ...filters, nsfw: requiresExpandedCatalog(prefs.mask) }, { signal });
    signal.throwIfAborted();
    return project(cacheResult(result), prefs);
  }

  async function resolve(input, { signal }) {
    const prefs = input.scope === 'civitai' ? requireContentRatings(contentRatings()) : null;
    const identity = parseIdentity(input.identity);
    const result = prefs && identity.kind === 'text'
      ? await client.search({ q: identity.query, nsfw: requiresExpandedCatalog(prefs.mask) }, { signal })
      : await client.resolve(identity, { signal });
    signal.throwIfAborted();
    const cached = cacheResult(result);
    return prefs ? project(cached, prefs) : cached;
  }

  async function getVersion(input, { signal }) {
    const id = Number(input.versionId);
    if (!Number.isSafeInteger(id) || id < 1) throw fail(400, 'Choose an exact model version.');
    const prefs = input.scope === 'civitai' ? requireContentRatings(contentRatings()) : null;
    let version;
    if (input.cached === true) {
      version = adaptVersion(getCachedVersion(id));
      if (!version) throw fail(404, 'This model version has not been cached.');
      version = withOwnedFiles({ ...version, images: settings().mediaEnabled ? version.images : [] });
    } else {
      const result = await client.version(id, { signal });
      signal.throwIfAborted();
      version = storeVersion(result);
      if (prefs) checkContentRatings(prefs);
    }
    return prefs ? filterVersionForBrowsing(version, prefs) : version;
  }

  return { search, resolve, getVersion };
}
