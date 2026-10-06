const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const queryValue = (query, key) => query?.get ? query.get(key) : query?.[key];
function summaryQuery(query, allowed) {
  const entries = query?.entries ? [...query.entries()] : Object.entries(query || {}), seen = new Set(), values = {};
  for (const [key, value] of entries) {
    if (seen.has(key) || !allowed.includes(key)) throw fail(400, 'Use supported summary Launcher query fields once.');
    seen.add(key); values[key] = value;
  }
  if (values.view !== 'summary') throw fail(400, 'Use the summary Launcher view.');
  if (values.limit !== undefined) {
    if (!/^[1-9][0-9]{0,4}$/.test(String(values.limit))) throw fail(400, 'Use a valid log text limit.');
    values.limit = Number(values.limit);
  }
  return values;
}
const launcherPath = /^\/api\/comfy\/environments\/[^/]+\/(?:runtime|launch-options)(?:\/|$)/;
const actionPath = /^\/api\/comfy\/environments\/([^/]+)\/(runtime(?:\/(?:start|restart|stop|logs|log-file))?|launch-options(?:\/(?:preview|presets|import-script|model-paths))?)$/;
const mutations = Object.freeze({
  'runtime/start': ['startRuntime', 202], 'runtime/restart': ['restartRuntime', 202], 'runtime/stop': ['stopRuntime'],
  'launch-options/preview': ['previewLaunchOptions'], 'launch-options/presets': ['updateLaunchPreset'],
  'launch-options/import-script': ['importLaunchScript'], 'launch-options/model-paths': ['createModelPathConfig'],
});

// Only route/method/query/status mapping lives here. Every accepted operation
// uses the same validation, locks, owned-process rules and shutdown admission.
export function createComfyRuntimeHttpHandler({ operations, assertAvailable, assertEnvironment }) {
  return async function handle({ method, path, body = {}, query, signal }) {
    if (launcherPath.test(path)) assertAvailable();
    const match = actionPath.exec(path);
    if (!match) return null;
    const environmentId = decodeURIComponent(match[1]), action = match[2];
    const options = signal === undefined ? {} : { signal };
    const view = queryValue(query, 'view');
    if (view !== undefined && view !== null) {
      const allowed = action === 'runtime/logs' ? ['view', 'runId', 'after', 'limit']
        : action === 'runtime' ? ['view', 'runId'] : ['view'];
      const values = summaryQuery(query, allowed);
      if (method === 'GET' && ['runtime', 'runtime/logs', 'launch-options'].includes(action)) {
        if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length)
          throw fail(400, 'Use query fields for summary Launcher reads.');
        const operation = { runtime: 'readRuntime', 'runtime/logs': 'readRuntimeLogs', 'launch-options': 'readLaunchOptions' }[action];
        return { data: await operations[operation]({ environmentId, ...values }, options) };
      }
      if (method === 'POST' && ['runtime/start', 'runtime/restart', 'runtime/stop'].includes(action)) {
        const fields = action === 'runtime/start' ? ['presetId'] : ['runId'];
        if (!body || typeof body !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(body))
          || Reflect.ownKeys(body).some(key => !fields.includes(key))
          || Object.values(Object.getOwnPropertyDescriptors(body)).some(item => !item.enumerable || !Object.hasOwn(item, 'value')))
          throw fail(400, 'Use supported summary Launcher request fields.');
        const [operation, status] = mutations[action];
        const data = await operations[operation]({ ...body, environmentId, view: values.view }, options);
        return status ? { status, data } : { data };
      }
      await assertEnvironment({ environmentId }, options);
      throw fail(405, 'Unsupported summary Launcher method or action.');
    }
    const read = { environmentId, runId: body?.runId || queryValue(query, 'runId') || '' };
    if (method === 'GET' && action === 'runtime') return { data: await operations.readRuntime(read, options) };
    if (['GET', 'POST'].includes(method) && action === 'runtime/logs') return { data: await operations.readRuntimeLogs(read, options) };
    if (method === 'GET' && action === 'runtime/log-file') return { file: await operations.openRuntimeLog(read, options) };
    if (method === 'GET' && action === 'launch-options') return { data: await operations.readLaunchOptions({ environmentId }, options) };
    if (method !== 'POST') { await assertEnvironment({ environmentId }, options); throw fail(405, 'Unsupported Launcher method.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) { await assertEnvironment({ environmentId }, options); throw fail(400, 'Provide a Launcher request object.'); }
    const mutation = Object.hasOwn(mutations, action) ? mutations[action] : null;
    if (!mutation) { await assertEnvironment({ environmentId }, options); throw fail(405, 'Unsupported Launcher action.'); }
    const [operation, status] = mutation;
    const data = await operations[operation]({ ...body, environmentId }, options);
    return status ? { status, data } : { data };
  };
}
