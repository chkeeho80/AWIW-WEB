import { fail } from './civitai-client.mjs';
import {createCurateMcpHttpHandler} from './civitai-curate-mcp-http.mjs';

const ROOT = '/api/civitai/curate';
export function createCurateHttpHandler(operations, options = {}) {
  const summary = createCurateMcpHttpHandler(operations, options);
  return async function handle({ method, path, body = {}, query = new URLSearchParams(), signal }) {
    if (!path.startsWith(ROOT + '/')) return null;
    if (query.has('view')) return summary({method,path,body,query,signal});
    const get = method === 'GET' || method === 'HEAD', options = { signal };
    const call = async (name, input = body) => ({ data: await operations[name](input, options) });
    if (path === ROOT + '/feeds') {
      if (get) return call('listFeeds', {});
      if (method === 'POST') return call('saveFeed');
    }
    if (path === ROOT + '/selection' && method === 'POST') return call('selectFeed');
    const feed = /^\/api\/civitai\/curate\/feeds\/(feed_[a-f0-9-]{36})(?:\/(favorite|creators|cache))?$/.exec(path);
    if (feed) {
      const input = { ...body, feedId: feed[1] };
      if (get && feed[2] === 'cache') return call('readFeedCache', input);
      if (method === 'DELETE' && !feed[2]) return call('removeFeed', input);
      if (method === 'POST' && feed[2] === 'favorite') return call('setFavorite', input);
      if (method === 'POST' && feed[2] === 'creators') return call('addCreator', input);
    }
    if (path === ROOT + '/query' && method === 'POST') return call(body.background === true ? 'startFeedQuery' : 'queryFeed');
    const job = /^\/api\/civitai\/curate\/queries\/(query_[a-f0-9-]{36})$/.exec(path);
    if (job && get) return call('getFeedQuery', { jobId: job[1] });
    if (job && method === 'DELETE') return call('cancelFeedQuery', { jobId: job[1] });
    if (path === ROOT + '/catalog' && get) return call('getCatalog', {});
    if (path === ROOT + '/creators' && method === 'POST') return call('searchCreators');
    if (path === ROOT + '/resource' && method === 'POST') return call('findResources');
    if (path === ROOT + '/resources' && method === 'POST') return call('resolveImageResources');
    if (path === ROOT + '/featured/query' && method === 'POST') return call('queryFeatured');
    if (path === ROOT + '/featured/cache' && get) return call('readFeaturedCache', {});
    const featuredImage = /^\/api\/civitai\/curate\/featured\/images\/([1-9]\d*)$/.exec(path);
    if (featuredImage && get) return call('getFeaturedImage', { imageId: Number(featuredImage[1]) });
    const featuredSync = /^\/api\/civitai\/curate\/featured\/sync\/(featured_sync_[a-f0-9-]{36})$/.exec(path);
    if (featuredSync && get) return call('readFeaturedSync', { syncId: featuredSync[1] });
    if (path === ROOT + '/collections' && get) return call('listCollections', {});
    if (path === ROOT + '/collections/register' && method === 'POST') return call('registerCollection');
    if (path === ROOT + '/collections/search' && method === 'POST') return call('searchCollections');
    if (path === ROOT + '/collections/order' && method === 'POST') return call('reorderCollections');
    const collection = /^\/api\/civitai\/curate\/collections\/([1-9]\d*)(?:\/(query|cache|move))?$/.exec(path);
    if (collection) {
      const input = { ...body, collectionId: Number(collection[1]) };
      if (get && collection[2] === 'cache') return call('readCollectionCache', { ...input, mature: (query.get?.('mature') ?? query.mature) === 'true' });
      if (method === 'POST' && collection[2] === 'query') return call('queryCollection', input);
      if (method === 'POST' && collection[2] === 'move') return call('moveCollection', input);
      if (method === 'DELETE' && !collection[2]) return call('unregisterCollection', input);
    }
    throw fail(405, 'This Curate action is not supported.');
  };
}
