import { inspectVideoCatalog, compileVideoWorkflow, videoOutputPrefix } from './comfy-video-workflow.mjs';
import { imageOutputLocation } from './comfy-image-service.mjs';
import { preflightVideoOutput } from './comfy-video-output.mjs';
import { inspectLtxAudioModels } from './comfy-video-audio-models.mjs';
import { captureComfyExecutionBinding, withComfyExecutionBinding } from './comfy-execution-binding.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const modelRoles = { primary: 'diffusion_models', secondary: 'diffusion_models', textEncoder: 'text_encoders', projection: 'text_encoders', vae: 'vae', audioVae: 'vae' };
const selectedModels = settings => Object.entries(modelRoles).flatMap(([key, role]) => settings?.models?.[key] && (key !== 'audioVae' || settings.generateAudio) ? [{ role, name: settings.models[key] }] : []);
function installedModels(catalog) {
  const result = { diffusion_models: new Set(), text_encoders: new Set(), vae: new Set(), loras: new Set(catalog.options.loras || []) };
  for (const recipe of catalog.recipes) for (const [key, role] of Object.entries(modelRoles)) {
    const option = { textEncoder: 'textEncoders', projection: 'projections', vae: 'vaes', audioVae: 'audioVaes' }[key] || key;
    for (const name of recipe.models[option] || []) result[role].add(name);
  }
  return result;
}

// Recipe operations are independent of HTTP and share Comfy's owned execution
// lifecycle. Callers provide settings and opaque source IDs, never a raw graph.
export function createComfyVideoService({ getEnvironment, request, check, submit, listJobs, getJob, sources, storageInspector, assertModelNoticeAcknowledged, validateExecutionBinding }) {
  const pending = new Set(), preparing = new Map(); let closed = false, closing;
  function run(operation, preparingId = null) {
    if (closed) return Promise.reject(fail(503, 'Video generation is shutting down.'));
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
    if (connection.connection !== 'connected') throw fail(409, 'ComfyUI is not running or cannot be reached. Open Launcher, start the selected environment, then try again.');
    const schemas = await request(environment, 'object_info');
    return { environment, connection, schemas };
  }
  async function catalog(environmentId) {
    const { environment, connection, schemas } = await inspect(environmentId);
    const value = inspectVideoCatalog({ schemas, connection });
    // Check the small initial selection, not every installed file. The storage
    // operation below resolves custom selections when a scene changes.
    const storage = await inspectStorage(environmentId, value.recipes.flatMap(recipe => selectedModels(recipe.defaults)));
    return { ...value, storage, environment: connection, options: { ...value.options, output: imageOutputLocation(environment, connection) } };
  }
  async function inspectStorage(environmentId, models) {
    const unique = [...new Map(models.map(item => [item.role + ':' + item.name, item])).values()];
    let issues = [];
    if (storageInspector) {
      try { return await storageInspector.inspect(environmentId, unique); }
      catch { issues = ['Storage information could not be checked. Model loading speed is unknown.']; }
    }
    return { models: unique.map(item => ({ ...item, path: null, mediaType: 'unknown', drive: null })), issues, checkedAt: new Date().toISOString() };
  }
  async function storage(environmentId, body) {
    if (!plain(body) || Object.keys(body).some(key => key !== 'models') || !Array.isArray(body.models) || body.models.length > 32) throw fail(400, 'Choose up to 32 installed model files to inspect.');
    const inspected = await inspect(environmentId), installed = installedModels(inspectVideoCatalog(inspected));
    const models = body.models.map(item => {
      if (!plain(item) || Object.keys(item).some(key => !['role', 'name'].includes(key)) || !Object.hasOwn(installed, item.role) || !installed[item.role].has(item.name)) throw fail(400, 'Storage can only be inspected for installed video model files.');
      return { role: item.role, name: item.name };
    });
    return inspectStorage(environmentId, models);
  }
  async function prepare(environmentId, body = {}) {
    if (!plain(body) || !plain(body.settings ?? body)) throw fail(400, 'Provide Video generation settings.');
    const binding = await captureComfyExecutionBinding(validateExecutionBinding, environmentId, body.executionBinding);
    const now = new Date(), settings = structuredClone(body.settings ?? body);
    if (settings.recipeId === 'minimax-h3' && assertModelNoticeAcknowledged) await assertModelNoticeAcknowledged('minimax-h3');
    const inspected = await inspect(environmentId);
    let sourceImage, lastSourceImage;
    const mode = settings.mode ?? inspectVideoCatalog(inspected).recipes.find(recipe => recipe.id === settings.recipeId)?.defaults?.mode;
    if (mode === 'image') {
      if (typeof settings.sourceId !== 'string' || !settings.sourceId) throw fail(400, 'Choose a starting image before generating video.');
      await sources.get(environmentId, settings.sourceId);
      // Validate everything before creating an input in the connected ComfyUI.
      sourceImage = 'awiw_video_inputs/source.png';
      if (settings.lastSourceId) {
        if (typeof settings.lastSourceId !== 'string') throw fail(400, 'Choose a saved ending image.');
        await sources.get(environmentId, settings.lastSourceId);
        lastSourceImage = 'awiw_video_inputs/ending.png';
      }
    }
    const input = { settings, schemas: inspected.schemas, connection: inspected.connection, sourceImage, lastSourceImage, now };
    let prepared = compileVideoWorkflow(input);
    let audioValidation;
    if (prepared.recipeId === 'ltx23' && prepared.settings.generateAudio) {
      const models = await inspectStorage(environmentId, [{ role: 'diffusion_models', name: prepared.settings.models.primary }, { role: 'vae', name: prepared.settings.models.audioVae }]);
      audioValidation = await inspectLtxAudioModels({
        primaryPath: models.models.find(item => item.role === 'diffusion_models' && item.name === prepared.settings.models.primary)?.path,
        audioVaePath: models.models.find(item => item.role === 'vae' && item.name === prepared.settings.models.audioVae)?.path,
      });
    }
    const beforeMutation = () => captureComfyExecutionBinding(validateExecutionBinding, environmentId, binding);
    await beforeMutation();
    await preflightVideoOutput({ prefix: videoOutputPrefix(prepared.settings, now), location: imageOutputLocation(inspected.environment, inspected.connection), beforeMutation });
    if (sourceImage) {
      await captureComfyExecutionBinding(validateExecutionBinding, environmentId, binding);
      input.sourceImage = await sources.upload(environmentId, settings.sourceId, { beforeMutation });
      if (lastSourceImage) {
        await captureComfyExecutionBinding(validateExecutionBinding, environmentId, binding);
        input.lastSourceImage = settings.lastSourceId === settings.sourceId ? input.sourceImage : await sources.upload(environmentId, settings.lastSourceId, { beforeMutation });
      }
      prepared = compileVideoWorkflow(input);
    }
    return withComfyExecutionBinding({ ...prepared, ...(audioValidation ? { audioValidation } : {}) }, binding);
  }
  async function generate(environmentId, body = {}) {
    const prepared = await prepare(environmentId, body);
    const result = await submit(getEnvironment(environmentId), {
      prompt: prepared.prompt, graph: prepared.graph, name: prepared.name || 'Composer Video',
      video: { settings: prepared.settings, recipeId: prepared.recipeId },
      ...(prepared.executionBinding === undefined ? {} : { executionBinding: prepared.executionBinding }),
    });
    return { ...result, settings: prepared.settings, graph: prepared.graph };
  }
  async function handle({ method, path, body = {} }) {
    if (!/^\/api\/comfy\/environments\/[^/]+\/video\//.test(path)) return null;
    const sourceResult = await sources.handle({ method, path, body });
    if (sourceResult) return sourceResult;
    const route = path.match(/^\/api\/comfy\/environments\/([^/]+)\/video\/(catalog|storage|prepare|generate|jobs)(?:\/([^/]+))?$/);
    if (!route) return null;
    const [, environmentId, action, promptId] = route;
    getEnvironment(environmentId);
    if (action === 'catalog' && method === 'GET' && !promptId) return { data: await run(() => catalog(environmentId)) };
    if (action === 'storage' && method === 'POST' && !promptId) return { data: await run(() => storage(environmentId, body)) };
    if (action === 'prepare' && method === 'POST' && !promptId) return { data: await run(() => prepare(environmentId, body), environmentId) };
    if (action === 'generate' && method === 'POST' && !promptId) return { status: 202, data: await run(() => generate(environmentId, body), environmentId) };
    if (action === 'jobs' && method === 'GET') return { data: await run(() => promptId ? getJob(environmentId, decodeURIComponent(promptId)) : listJobs(environmentId)) };
    throw fail(405, 'This Video action does not support that method.');
  }
  return {
    readSourceImage: (id, sourceId) => run(() => sources.read(id, sourceId)),
    catalog: id => run(() => catalog(id)), storage: (id, body) => run(() => storage(id, body)), prepare: (id, body) => run(() => prepare(id, body), id),
    generate: (id, body) => run(() => generate(id, body), id), isPreparing: id => id == null ? preparing.size > 0 : preparing.has(id), listJobs, getJob, handle,
    close() { if (closing) return closing; closed = true; closing = Promise.allSettled([...pending]).then(() => sources.close()); return closing; },
  };
}
