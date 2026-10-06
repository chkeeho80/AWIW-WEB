import { compileMusicWorkflow, inspectMusicCatalog } from './comfy-music-workflow.mjs';
import { imageOutputLocation } from './comfy-image-service.mjs';
import { preflightVideoOutput } from './comfy-video-output.mjs';
import { captureComfyExecutionBinding, withComfyExecutionBinding } from './comfy-execution-binding.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// Native audio and video writers share the same Comfy output-directory rules.
async function preflightMusicOutput(prefix, location, beforeMutation) {
  try { return await preflightVideoOutput({ prefix, location, beforeMutation }); }
  catch (error) { error.message = error.message.replace(/video/gi, 'music'); throw error; }
}

// HTTP, browser Composer, and future API/MCP adapters share these operations.
export function createComfyMusicService({ getEnvironment, request, check, submit, listJobs, getJob, validateExecutionBinding }) {
  const pending = new Set(), preparing = new Map(); let closed = false, closing;
  function run(operation, preparingId = null) {
    if (closed) return Promise.reject(fail(503, 'Music generation is shutting down.'));
    if (preparingId !== null) preparing.set(preparingId, (preparing.get(preparingId) ?? 0) + 1);
    const promise = Promise.resolve().then(operation); pending.add(promise);
    const finish = () => {
      pending.delete(promise);
      if (preparingId !== null) {
        const remaining = preparing.get(preparingId) - 1;
        if (remaining) preparing.set(preparingId, remaining); else preparing.delete(preparingId);
      }
    };
    promise.then(finish, finish); return promise;
  }
  async function inspect(environmentId) {
    const environment = getEnvironment(environmentId), connection = await check(environment);
    if (connection.connection !== 'connected') throw fail(409, 'ComfyUI is not running or cannot be reached. Start the selected environment in Launcher and try again.');
    const schemas = await request(environment, 'object_info');
    if (!plain(schemas)) throw fail(409, 'The ComfyUI node catalog is unavailable. Refresh the selected environment.');
    return { environment, connection, schemas };
  }
  async function catalog(environmentId) {
    const { environment, connection, schemas } = await inspect(environmentId);
    return { ...inspectMusicCatalog({ schemas, connection }), environment: connection,
      options: { output: imageOutputLocation(environment, connection) } };
  }
  async function prepare(environmentId, body = {}) {
    if (!plain(body) || !plain(body.settings ?? body)) throw fail(400, 'Provide Music generation settings.');
    const binding = await captureComfyExecutionBinding(validateExecutionBinding, environmentId, body.executionBinding);
    const { environment, connection, schemas } = await inspect(environmentId);
    const prepared = compileMusicWorkflow({ settings: body.settings ?? body, schemas, connection });
    const beforeMutation = () => captureComfyExecutionBinding(validateExecutionBinding, environmentId, binding);
    await beforeMutation();
    await preflightMusicOutput(prepared.outputPrefix, imageOutputLocation(environment, connection), beforeMutation);
    return withComfyExecutionBinding(prepared, binding);
  }
  async function generate(environmentId, body = {}) {
    // Recompile against live schemas on every submit; client graphs cannot
    // bypass recipe validation or change the immutable generation settings.
    const prepared = await prepare(environmentId, body);
    const result = await submit(getEnvironment(environmentId), {
      prompt: prepared.prompt, graph: prepared.graph, name: prepared.name,
      music: { settings: prepared.settings, recipeId: prepared.recipeId },
      ...(prepared.executionBinding === undefined ? {} : { executionBinding: prepared.executionBinding }),
    });
    return { ...result, settings: prepared.settings, graph: prepared.graph, recipeId: prepared.recipeId };
  }
  async function handle({ method, path, body = {} }) {
    const route = path.match(/^\/api\/comfy\/environments\/([^/]+)\/music\/(catalog|prepare|generate|jobs)(?:\/([^/]+))?$/);
    if (!route) return null;
    const [, environmentId, action, promptId] = route;
    getEnvironment(environmentId);
    if (action === 'catalog' && method === 'GET' && !promptId) return { data: await run(() => catalog(environmentId)) };
    if (action === 'prepare' && method === 'POST' && !promptId) return { data: await run(() => prepare(environmentId, body), environmentId) };
    if (action === 'generate' && method === 'POST' && !promptId) return { status: 202, data: await run(() => generate(environmentId, body), environmentId) };
    if (action === 'jobs' && method === 'GET') return { data: await run(() => promptId ? getJob(environmentId, decodeURIComponent(promptId)) : listJobs(environmentId)) };
    throw fail(405, 'This Music action does not support that method.');
  }
  return { catalog: id => run(() => catalog(id)), prepare: (id, body) => run(() => prepare(id, body), id),
    generate: (id, body) => run(() => generate(id, body), id), listJobs, getJob, handle,
    isPreparing: id => id == null ? preparing.size > 0 : preparing.has(id),
    close() { if (closing) return closing; closed = true; closing = Promise.allSettled([...pending]).then(() => {}); return closing; },
  };
}
