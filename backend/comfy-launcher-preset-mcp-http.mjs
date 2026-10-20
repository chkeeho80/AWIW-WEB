const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const base = /^\/api\/comfy\/environments\/([^/]+)\/launch-options\/mcp\/presets(?:\/([^/]+))?$/;
const actions = Object.freeze({ 'full-read': 'readLaunchPreset', preview: 'previewLaunchPreset', save: 'saveLaunchPreset', select: 'selectLaunchPreset',
  default: 'defaultLaunchPreset', delete: 'deleteLaunchPreset' });

function emptyQuery(query) {
  if (query === undefined || query === null) return;
  if (query instanceof URLSearchParams) {
    if ([...query.keys()].length) throw fail(400, 'Launcher preset routes do not accept query fields.');
    return;
  }
  if (!query || typeof query !== 'object' || Array.isArray(query) || ![Object.prototype, null].includes(Object.getPrototypeOf(query)))
    throw fail(400, 'Use a Launcher preset query object.');
  if (Reflect.ownKeys(query).length) throw fail(400, 'Launcher preset routes do not accept query fields.');
}

function plainBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || ![Object.prototype, null].includes(Object.getPrototypeOf(body))
    || Reflect.ownKeys(body).some(key => typeof key !== 'string' || !Object.getOwnPropertyDescriptor(body, key).enumerable
      || !Object.hasOwn(Object.getOwnPropertyDescriptor(body, key), 'value')))
    throw fail(400, 'Provide plain Launcher preset request fields.');
  if (Object.hasOwn(body, 'environmentId')) throw fail(400, 'The Launcher environment is selected by its route.');
}

export function createComfyLauncherPresetHttpHandler({ operations, assertAvailable, assertEnvironment }) {
  return async ({ method, path, body = {}, query, signal }) => {
    const match = base.exec(path);
    if (!match) return null;
    assertAvailable();
    emptyQuery(query); plainBody(body);
    const environmentId = decodeURIComponent(match[1]), target = decodeURIComponent(match[2] || '');
    const options = signal === undefined ? {} : { signal };
    if (method === 'GET' && target) {
      if (Reflect.ownKeys(body).length) throw fail(400, 'Use the route to select a Launcher preset.');
      return { data: await operations.readLaunchPreset({ environmentId, presetId: target }, options) };
    }
    if (method === 'POST' && Object.hasOwn(actions, target))
      return { data: await operations[actions[target]]({ ...body, environmentId }, options) };
    await assertEnvironment({ environmentId }, options);
    throw fail(405, 'Use a supported Launcher preset method and route.');
  };
}
