import { fail } from './civitai-client.mjs';
import { UPDATES_ROOT } from './civitai-updates-library.mjs';
import { createUpdatesMcpHttpHandler } from './civitai-updates-mcp-http.mjs';

export function createUpdatesHttpHandler(operations) {
  const summary = createUpdatesMcpHttpHandler(operations);
  return async function handle({ method, path, body = {}, query = new URLSearchParams(), signal }) {
    if (path !== UPDATES_ROOT && !path.startsWith(UPDATES_ROOT + '/')) return null;
    query = query instanceof URLSearchParams ? query : new URLSearchParams(query);
    if (query.has('view')) return summary({ method, path, body, query, signal });
    const get = method === 'GET' || method === 'HEAD', options = { signal };
    if (get && path === UPDATES_ROOT) return { data: await operations.listUpdates(Object.fromEntries(query), options) };
    if (method === 'POST' && path === UPDATES_ROOT + '/refresh') return { data: await operations.refreshUpdates(body, options) };
    const media = /^\/api\/civitai\/updates\/media\/([a-f\d]{64})$/.exec(path);
    if (get && media) return { file: await operations.openMedia({ mediaId: media[1] }, options) };
    const item = /^\/api\/civitai\/updates\/(changelog|announcement|justmaier|civitaiofficial)\/([1-9]\d*)(\/refresh)?$/.exec(path);
    if (item && (get && !item[3] || method === 'POST' && item[3])) return { data: await operations[item[3] ? 'refreshUpdate' : 'getUpdate']({ source: item[1], id: Number(item[2]) }, options) };
    throw fail(404, 'The Updates action does not exist.');
  };
}
