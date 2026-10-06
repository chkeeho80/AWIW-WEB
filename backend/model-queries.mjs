import { modelSummary } from './model-summary.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// HTTP and future adapters call these same read operations. Filtering, facets,
// paging and identity validation remain in the existing library/provider services.
export function createModelQueries({ library, civitai, hashEnrichment, assetProvenance }) {
  const decorate = item => assetProvenance.decorate(civitai.decorate(hashEnrichment.decorateModel(item)));
  function list(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail(400, 'Model filters must be an object.');
    const view = input.view ?? 'full';
    if (!['full', 'summary'].includes(view)) throw fail(400, 'Unknown model view.');
    const query = { ...input, view };
    for (const key of ['q','group','sourceId','status','base','family','metadata','sort','scope','componentKind']) if (query[key] === '') delete query[key];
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
    const items = civitai.decorateSummaries(page.items.map(item => hashEnrichment.decorateModel(item)));
    return { ...page, items: items.map(item => modelSummary(assetProvenance.decorate(item))) };
  }
  function read(id) {
    if (typeof id !== 'string' || !id.trim()) throw fail(400, 'A model ID is required.');
    const item = library.getModel(id);
    if (!item) throw fail(404, 'The model could not be found.');
    return decorate(item);
  }
  return { list, read };
}
