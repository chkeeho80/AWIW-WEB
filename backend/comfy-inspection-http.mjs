const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const queryValue = (query, key) => query?.get ? query.get(key) : query?.[key];
function decoded(value) {
  try { return decodeURIComponent(value); } catch { throw fail(400, 'Use a valid inspection address.'); }
}

export function createComfyInspectionHttpHandler({ operations }) {
  return async function handle({ method, path, query, body = {}, signal }) {
    const match = /^\/api\/comfy\/environments\/([^/]+)\/(nodes(?:\/([^/]+))?|validate-workflow)$/.exec(path);
    if (!match) return null;
    const environmentId = decoded(match[1]), options = signal === undefined ? {} : { signal };
    if (match[2] === 'validate-workflow') {
      if (method !== 'POST') throw fail(405, 'Use POST to check a workflow.');
      if (!body || typeof body !== 'object' || Object.getPrototypeOf(body) !== Object.prototype
        || Reflect.ownKeys(body).some(key => typeof key !== 'string')
        || Object.values(Object.getOwnPropertyDescriptors(body)).some(field => !field.enumerable || !Object.hasOwn(field, 'value')))
        throw fail(400, 'Provide an inspection request object.');
      return { data: await operations.validateWorkflow({ ...body, environmentId }, options) };
    }
    if (method !== 'GET') throw fail(405, 'Node information is read-only.');
    if (match[3]) return { data: await operations.describeNode({ environmentId, classType: decoded(match[3]) }, options) };
    const filters = {};
    for (const key of ['query', 'category', 'offset', 'limit']) {
      const value = queryValue(query, key);
      if (value !== undefined && value !== null) filters[key] = ['offset', 'limit'].includes(key) ? (/^\d+$/.test(String(value)) ? Number(value) : NaN) : value;
    }
    return { data: await operations.searchNodes({ ...filters, environmentId }, options) };
  };
}
