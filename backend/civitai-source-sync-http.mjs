import { fail } from './civitai-client.mjs';
import { createSourceSyncMcpHttpHandler } from './civitai-source-sync-mcp-http.mjs';

const ROOT = '/api/civitai/source-sync';
export function createSourceSyncHttpHandler(operations) {
  const summary = createSourceSyncMcpHttpHandler(operations);
  return async function handle({ method, path, body = {}, query = new URLSearchParams(), signal }) {
    if (path !== ROOT && !path.startsWith(ROOT + '/')) return null;
    query = query instanceof URLSearchParams ? query : new URLSearchParams(query);
    if (query.has('view')) return summary({method, path, body, query, signal});
    const get = method === 'GET' || method === 'HEAD', options = { signal };
    if (get && path === ROOT + '/failures') return { data: await operations.listSourceSyncFailures(Object.fromEntries(query), options) };
    if (path === ROOT) {
      if (get) return { data: await operations.listSourceSync({}, options) };
      if (method === 'POST') return { status: 202, data: await operations.changeSourceSync(body, options) };
    }
    const source = /^\/api\/civitai\/source-sync\/([^/]+)$/.exec(path);
    if (source && method === 'POST' && source[1] !== 'failures') {
      const result = await operations.changeSourceSync({ ...body, sourceIds: [source[1]] }, options);
      return { status: 202, data: result.items[0] };
    }
    throw fail(405, 'This folder synchronization action is not supported.');
  };
}
