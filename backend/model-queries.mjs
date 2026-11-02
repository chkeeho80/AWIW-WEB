import { modelSummary } from './model-summary.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// HTTP and future adapters call these same read operations. Filtering, facets,
// paging and identity validation remain in the existing library/provider services.
export function createModelQueries({ library, civitai, hashEnrichment, assetProvenance }) {
  const decorate = item => assetProvenance.decorate(civitai.decorate(hashEnrichment.decorateModel(item)));
  const decorateSummaries = items => civitai.decorateSummaries(items.map(item => hashEnrichment.decorateModel(item))).map(item => modelSummary(assetProvenance.decorate(item)));
  const decorateRoleSummaries = items => {
    const cached = typeof civitai.decorateRoleSummaries === 'function' ? civitai.decorateRoleSummaries(items) : items;
    return typeof assetProvenance.decorateRoleSummaries === 'function' ? assetProvenance.decorateRoleSummaries(cached) : cached;
  };
  function list(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail(400, 'Model filters must be an object.');
    const view = input.view ?? 'full';
    if (!['full', 'summary'].includes(view)) throw fail(400, 'Unknown model view.');
    const query = { ...input, view };
    for (const key of ['q','group','sourceId','status','base','family','metadata','sort','scope','componentKind','domain']) if (query[key] === '') delete query[key];
    for (const key of ['offset', 'limit']) {
      if (query[key] === undefined) continue;
      if (!['number', 'string'].includes(typeof query[key])) throw fail(400, 'The page range is invalid.');
      const value = Number(query[key]);
      if (!Number.isInteger(value) || value < 0 || (key === 'limit' && value < 1)) throw fail(400, 'The page range is invalid.');
      query[key] = value;
    }
    query.limit = Math.min(query.limit ?? 60, 120);
    const page = library.listModels(query);
    if (view === 'full') return { ...page, items: page.items.map(decorate) };
    return { ...page, items: decorateSummaries(page.items) };
  }
  function read(id) {
    if (typeof id !== 'string' || !id.trim()) throw fail(400, 'A model ID is required.');
    const item = library.getModel(id);
    if (!item) throw fail(404, 'The model could not be found.');
    return decorate(item);
  }
  return { list, read, decorateSummaries, decorateRoleSummaries, ...(civitai.subscribeRelations ? { subscribeMetadata: listener => civitai.subscribeRelations(listener) } : {}) };
}
