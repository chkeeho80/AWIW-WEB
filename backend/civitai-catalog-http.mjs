import { fail } from './civitai-client.mjs';
import {createCivitaiMcpHttpHandler} from './civitai-mcp-http.mjs';

const CATALOG_PATHS = new Set([
  '/api/civitai/search', '/api/civitai/resolve', '/api/civitai/jobs',
  '/api/civitai/download', '/api/civitai/download/plan',
  '/api/civitai/download/destinations', '/api/civitai/download/review',
]);
const ownsCatalogPath = path => CATALOG_PATHS.has(path)
  || /^\/api\/civitai\/(?:versions\/[^/]+|jobs\/[^/]+(?:\/(?:cancel|retry))?)$/.test(path);

export function createCivitaiCatalogHttpHandler(operations) {
  const summary = createCivitaiMcpHttpHandler(operations);
  return async function handle({ method, path, query = new URLSearchParams(), body = {}, signal }) {
    // The catalog runs before other Civitai owners. A summary query on another
    // owner's route must pass through without catalog validation or effects.
    if (!ownsCatalogPath(path)) return null;
    query = query instanceof URLSearchParams ? query : new URLSearchParams(query);
    if (query.has('view')) return summary({method,path,query,body,signal});
    const get = method === 'GET' || method === 'HEAD', options = { signal };
    if (path === '/api/civitai/search') {
      if (!get) throw fail(405, 'Use GET to search the Civitai catalog.');
      return { data: await operations.search(Object.fromEntries(query), options) };
    }
    if (path === '/api/civitai/resolve') {
      if (method !== 'POST') throw fail(405, 'Use POST to resolve a Civitai identity.');
      return { data: await operations.resolve({ ...body, ...(query.get('scope') === 'civitai' ? { scope: 'civitai' } : {}) }, options) };
    }
    const version = /^\/api\/civitai\/versions\/([1-9]\d*)$/.exec(path);
    if (version) {
      if (!get) throw fail(405, 'Use GET to read a Civitai model version.');
      return { data: await operations.getVersion({ versionId: Number(version[1]), cached: query.get('cached') === '1', scope: query.get('scope') }, options) };
    }
    if (path === '/api/civitai/jobs') {
      if (!get) throw fail(405, 'Use GET to read Civitai tasks.');
      return { data: await operations.listJobs({}, options) };
    }
    const job = /^\/api\/civitai\/jobs\/([^/]+)(\/cancel|\/retry)?$/.exec(path);
    if (job) {
      const input = { jobId: job[1] };
      if (get) return { data: await operations.getJob(input, options) };
      if (method === 'POST' && job[2] === '/cancel') return { data: await operations.cancelJob(input, options) };
      if (method === 'POST' && job[2] === '/retry') return { status: 202, data: await operations.retryJob(input, options) };
      throw fail(405, 'This Civitai task action is not supported.');
    }
    if (path === '/api/civitai/download/plan') {
      if (method !== 'POST') throw fail(405, 'Use POST to plan a Civitai download.');
      return { data: await operations.planDownload(body, options) };
    }
    if (path === '/api/civitai/download') {
      if (method !== 'POST') throw fail(405, 'Use POST to start a Civitai download.');
      return { status: 202, data: await operations.startDownload(body, options) };
    }
    return null;
  };
}
