import { compileVideoPromptWorkflow, inspectVideoPromptCatalog } from './comfy-video-prompt-workflow.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);

export function createComfyVideoPromptService({ getEnvironment, request, check, submit, getJob, cancelJob, sources }) {
  const pending = new Set(), preparing = new Map(); let closed = false, closing;
  function run(operation, preparingId = null) {
    if (closed) return Promise.reject(fail(503, 'Motion prompt suggestions are shutting down.'));
    if (preparingId !== null) preparing.set(preparingId, (preparing.get(preparingId) || 0) + 1);
    const promise = Promise.resolve().then(operation); pending.add(promise);
    const finish = () => {
      pending.delete(promise);
      if (preparingId !== null) {
        const remaining = preparing.get(preparingId) - 1;
        if (remaining > 0) preparing.set(preparingId, remaining); else preparing.delete(preparingId);
      }
    };
    promise.then(finish, finish); return promise;
  }
  async function inspect(environmentId) {
    const environment = getEnvironment(environmentId), connection = await check(environment);
    if (connection.connection !== 'connected') throw fail(409, 'ComfyUI is not running or cannot be reached. Open Launcher and start the selected environment.');
    return { environment, schemas: await request(environment, 'object_info') };
  }
  async function catalog(environmentId) { return inspectVideoPromptCatalog(await inspect(environmentId)); }
  async function prepare(environmentId, body = {}) {
    if (!plain(body) || Object.keys(body).some(key => key !== 'settings') || !plain(body.settings)) throw fail(400, 'Provide motion prompt settings.');
    const settings = structuredClone(body.settings), inspected = await inspect(environmentId);
    const input = { settings, schemas: inspected.schemas, sourceImage: 'awiw_video_inputs/source.png' };
    // Validate the complete request and ownership before the upload side effect.
    compileVideoPromptWorkflow(input);
    await sources.get(environmentId, settings.sourceId);
    input.sourceImage = await sources.upload(environmentId, settings.sourceId);
    return compileVideoPromptWorkflow(input);
  }
  async function generate(environmentId, body) {
    const prepared = await prepare(environmentId, body);
    const result = await submit(getEnvironment(environmentId), { prompt: prepared.prompt, graph: prepared.graph, name: prepared.name,
      promptAssist: { settings: prepared.settings, recipeId: prepared.recipeId, outputNodeId: prepared.outputNodeId } });
    return { ...result, settings: prepared.settings, graph: prepared.graph, outputNodeId: prepared.outputNodeId };
  }
  function ownedId(environmentId, promptId) {
    getEnvironment(environmentId);
    if (!identifier(promptId)) throw fail(400, 'Choose a valid motion suggestion prompt ID.');
  }
  async function handle({ method, path, body = {} }) {
    const route = path.match(/^\/api\/comfy\/environments\/([^/]+)\/video\/prompt-assist\/(catalog|prepare|generate|jobs)(?:\/([^/]+)(?:\/(cancel))?)?$/);
    if (!route) return null;
    const [, environmentId, action, encodedId, cancel] = route;
    getEnvironment(environmentId);
    if (action === 'catalog' && method === 'GET' && !encodedId) return { data: await run(() => catalog(environmentId)) };
    if (action === 'prepare' && method === 'POST' && !encodedId) return { data: await run(() => prepare(environmentId, body), environmentId) };
    if (action === 'generate' && method === 'POST' && !encodedId) return { status: 202, data: await run(() => generate(environmentId, body), environmentId) };
    if (action === 'jobs' && encodedId) {
      let promptId; try { promptId = decodeURIComponent(encodedId); } catch { throw fail(400, 'Choose a valid motion suggestion prompt ID.'); }
      ownedId(environmentId, promptId);
      if (!cancel && method === 'GET') return { data: await run(() => getJob(environmentId, promptId)) };
      if (cancel && method === 'POST') return { data: await run(() => cancelJob(environmentId, promptId)) };
    }
    throw fail(405, 'This motion suggestion action does not support that method.');
  }
  return {
    catalog: id => run(() => catalog(id)), prepare: (id, body) => run(() => prepare(id, body), id),
    generate: (id, body) => run(() => generate(id, body), id),
    getJob: (id, promptId) => run(() => { ownedId(id, promptId); return getJob(id, promptId); }),
    cancelJob: (id, promptId) => run(() => { ownedId(id, promptId); return cancelJob(id, promptId); }),
    isPreparing: id => id == null ? preparing.size > 0 : preparing.has(id), handle,
    // sources is shared with Video; its owning service closes that store.
    close() { if (closing) return closing; closed = true; closing = Promise.allSettled([...pending]).then(() => {}); return closing; },
  };
}
