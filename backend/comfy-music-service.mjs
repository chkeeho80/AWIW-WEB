import { isObject as plain } from './plain-values.mjs';
import { compileMusicWorkflow, inspectMusicCatalog } from './comfy-music-workflow.mjs';
import { imageOutputLocation } from './comfy-image-service.mjs';
import { preflightVideoOutput } from './comfy-video-output.mjs';
import { captureComfyExecutionBinding, withComfyExecutionBinding } from './comfy-execution-binding.mjs';
import { withComposerHint } from './comfy-composer-hints.mjs';
import { inspectAceMusicCatalog, normalizeAceMusicSettings } from './comfy-ace-music-workflow.mjs';
import { requireEngine } from './comfy-engine-state.mjs';
import { createPromptEnglish, sendInEnglish } from './prompt-english.mjs';
import { fail } from './app-error.mjs';


// Native audio and video writers share the same Comfy output-directory rules.
async function preflightMusicOutput(prefix, location, beforeMutation) {
  try { return await preflightVideoOutput({ prefix, location, beforeMutation }); }
  catch (error) { error.message = error.message.replace(/video/gi, 'music'); throw error; }
}

// HTTP, browser Composer, and future API/MCP adapters share these operations.
export function createComfyMusicService({ getEnvironment, request, readTogether = request, check, submit, listJobs, getJob, validateExecutionBinding, sources, askAi = null }) {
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
  async function inspect(environmentId, read = request) {
    const environment = getEnvironment(environmentId), connection = await check(environment);
    requireEngine(connection);
    const schemas = await read(environment, 'object_info');
    if (!plain(schemas)) throw withComposerHint(fail(409, 'The ComfyUI node catalog is unavailable. Refresh the selected environment.'), { reasonCode: 'refreshCatalog' });
    return { environment, connection, schemas };
  }
  async function catalog(environmentId) {
    const { environment, connection, schemas } = await inspect(environmentId, readTogether);
    const catalog = inspectMusicCatalog({ schemas, connection }), sourceReadiness = sources?.readiness
      ? await sources.readiness(environment, connection) : { ready: false, reason: 'Registered Music source access is unavailable.' };
    return { ...catalog, recipes: catalog.recipes.map(recipe => recipe.repaint ? { ...recipe, repaint: { ...recipe.repaint,
      ready: recipe.repaint.ready && sourceReadiness.ready, ...(!sourceReadiness.ready && recipe.repaint.ready ? { reason: sourceReadiness.reason } : {}) } } : recipe), environment: connection,
      options: { output: imageOutputLocation(environment, connection) } };
  }
  async function prepare(environmentId, body = {}) {
    if (!plain(body) || !plain(body.settings ?? body)) throw fail(400, 'Provide Music generation settings.');
    const binding = await captureComfyExecutionBinding(validateExecutionBinding, environmentId, body.executionBinding);
    const { environment, connection, schemas } = await inspect(environmentId);
    const beforeMutation = () => captureComfyExecutionBinding(validateExecutionBinding, environmentId, binding);
    let settings = body.settings ?? body, sourceAudio, compileSchemas = schemas;
    if (settings.recipeId === 'ace-step-1.5' && settings.taskType === 'repaint') {
      const catalog = inspectAceMusicCatalog({ schemas, connection });
      settings = normalizeAceMusicSettings(settings, catalog, schemas);
      if (!catalog.repaint.ready) throw fail(409, catalog.repaint.reason);
      if (!sources?.stage || !sources?.readiness) throw fail(409, 'Registered Music source access is unavailable.');
      const readiness = await sources.readiness(environment, connection); if (!readiness.ready) throw fail(409, readiness.reason);
      sourceAudio = await sources.stage(environmentId, settings.sourceAssetId, environment, connection, { expectedRevision: settings.sourceRevision, beforeMutation });
      settings = { ...settings, sourceRevision: sourceAudio.revision };
      // LoadAudio enumerates its input directory when object_info is read.
      // The first staged source cannot occur in the earlier catalog snapshot.
      await beforeMutation();
      compileSchemas = await request(environment, 'object_info');
      if (!plain(compileSchemas)) throw withComposerHint(fail(409, 'The ComfyUI node catalog is unavailable. Refresh the selected environment.'), { reasonCode: 'refreshCatalog' });
    }
    const prepared = compileMusicWorkflow({ settings, schemas: compileSchemas, connection, sourceAudio });
    await beforeMutation();
    await preflightMusicOutput(prepared.outputPrefix, imageOutputLocation(environment, connection), beforeMutation);
    return withComfyExecutionBinding(prepared, binding);
  }
  const english = createPromptEnglish({ ask: askAi });
  async function generate(environmentId, body = {}, admission = {}) {
    // Recompile against live schemas on every submit; client graphs cannot
    // bypass recipe validation or change the immutable generation settings.
    const sent = plain(body?.settings) ? await sendInEnglish(english, body.settings, 'style') : null;
    const prepared = await prepare(environmentId, sent ? { ...body, settings: sent.settings } : body);
    sent?.keep(prepared);
    const result = await submit(getEnvironment(environmentId), {
      prompt: prepared.prompt, graph: prepared.graph, name: prepared.name,
      music: { settings: prepared.settings, recipeId: prepared.recipeId },
      ...(prepared.executionBinding === undefined ? {} : { executionBinding: prepared.executionBinding }),
      // Trusted service options, never request-body fields.
      ...(admission.jobReservation ? { jobReservation: admission.jobReservation } : {}),
      ...(admission.assertExecutionAdmission ? { assertExecutionAdmission: admission.assertExecutionAdmission } : {}),
    });
    return { ...result, settings: prepared.settings, graph: prepared.graph, recipeId: prepared.recipeId };
  }
  async function handle({ method, path, query, body = {} }) {
    const sourceRoute = path.match(/^\/api\/comfy\/environments\/([^/]+)\/music\/sources(?:\/([^/]+)(?:\/(file))?)?$/);
    if (sourceRoute) {
      const [, environmentId, sourceId, action] = sourceRoute; getEnvironment(environmentId);
      if (!sources) throw fail(409, 'Registered Music source access is unavailable.');
      if (method === 'POST' && !sourceId) return { status: 201, data: await run(() => sources.source(environmentId, body), environmentId) };
      if (method === 'GET' && sourceId && !action) return { data: await run(() => sources.get(environmentId, decodeURIComponent(sourceId))) };
      if (['GET', 'HEAD'].includes(method) && sourceId && action === 'file') return { file: await run(() => sources.open(environmentId, decodeURIComponent(sourceId))) };
      throw fail(405, 'Use a supported Music source action.');
    }
    const route = path.match(/^\/api\/comfy\/environments\/([^/]+)\/music\/(catalog|prepare|generate|jobs)(?:\/([^/]+))?$/);
    if (!route) return null;
    const [, environmentId, action, promptId] = route;
    getEnvironment(environmentId);
    if (action === 'catalog' && method === 'GET' && !promptId) return { data: await run(() => catalog(environmentId)) };
    if (action === 'prepare' && method === 'POST' && !promptId) return { data: await run(() => prepare(environmentId, body), environmentId) };
    if (action === 'generate' && method === 'POST' && !promptId) return { status: 202, data: await run(() => generate(environmentId, body), environmentId) };
    if (action === 'jobs' && method === 'GET') return { data: await run(() => promptId ? getJob(environmentId, decodeURIComponent(promptId)) : listJobs(environmentId, query)) };
    throw fail(405, 'This Music action does not support that method.');
  }
  return { catalog: id => run(() => catalog(id)), prepare: (id, body) => run(() => prepare(id, body), id),
    source: (id, body) => run(() => { getEnvironment(id); if (!sources) throw fail(409, 'Registered Music source access is unavailable.'); return sources.source(id, body); }, id),
    getSource: (id, sourceId) => run(() => { getEnvironment(id); if (!sources) throw fail(409, 'Registered Music source access is unavailable.'); return sources.get(id, sourceId); }),
    generate: (id, body, admission) => run(() => generate(id, body, admission), id), listJobs, getJob, handle,
    isPreparing: id => id == null ? preparing.size > 0 : preparing.has(id),
    close() { if (closing) return closing; closed = true; closing = Promise.allSettled([...pending]).then(() => {}); return closing; },
  };
}
