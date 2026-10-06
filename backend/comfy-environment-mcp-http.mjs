const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const prefix = '/api/comfy/environment-management/mcp';
const actions = Object.freeze({ check: 'checkSummary', update: 'updateSummary', remove: 'removeSummary' });
const general = Object.freeze({ system: 'systemSummary', inspect: 'inspectSummary', register: 'registerSummary' });
function emptyQuery(query) {
  if (query == null) return;
  if (query instanceof URLSearchParams) {
    if ([...query.keys()].length) throw fail(400, 'Environment management routes do not accept query fields.');
    return;
  }
  if (!query || typeof query !== 'object' || Array.isArray(query) || ![Object.prototype, null].includes(Object.getPrototypeOf(query))
    || Reflect.ownKeys(query).length) throw fail(400, 'Environment management routes do not accept query fields.');
}
function inputBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || ![Object.prototype, null].includes(Object.getPrototypeOf(body))
    || Reflect.ownKeys(body).some(key => typeof key !== 'string' || !Object.getOwnPropertyDescriptor(body, key).enumerable
      || !Object.hasOwn(Object.getOwnPropertyDescriptor(body, key), 'value')))
    throw fail(400, 'Provide plain ComfyUI environment request fields.');
  return body;
}
function decoded(value) {
  try { return decodeURIComponent(value); } catch { throw fail(400, 'Use a valid ComfyUI environment route.'); }
}
export function createComfyEnvironmentMcpHttpHandler({ operations }) {
  return async ({ method, path, query, body = {}, signal }) => {
    if (path !== prefix && !path.startsWith(prefix + '/')) return null;
    emptyQuery(query); inputBody(body);
    const suffix = path.slice(prefix.length + 1), options = signal === undefined ? {} : { signal };
    if (Object.hasOwn(general, suffix)) {
      if (method !== 'POST') throw fail(405, 'Use POST for environment setup summaries.');
      return { data: await operations[general[suffix]](body, options) };
    }
    const match = /^([^/]+)(?:\/(check|update|remove))?$/.exec(suffix);
    if (!match) throw fail(404, 'Environment management route not found.');
    if (Object.hasOwn(body, 'environmentId')) throw fail(400, 'The ComfyUI environment is selected by its route.');
    const environmentId = decoded(match[1]);
    if (!match[2] && method === 'GET') {
      if (Reflect.ownKeys(body).length) throw fail(400, 'Use the route to select a ComfyUI environment.');
      return { data: await operations.getSummary({ environmentId }, options) };
    }
    if (match[2] && method === 'POST') return { data: await operations[actions[match[2]]]({ ...body, environmentId }, options) };
    throw fail(405, 'Use a supported environment management method and route.');
  };
}
