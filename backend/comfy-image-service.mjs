import { isObject as plain } from './plain-values.mjs';
import { compileImageWorkflow, listImageRecipes, imageWorkflowSnapshot } from './comfy-image-workflow.mjs';
import { workflowOptions } from '../resources/awiw-comfy-nodes/web/WorkflowTemplates/workflow_recipes.js';
import { win32, posix } from 'node:path';
import { captureComfyExecutionBinding, withComfyExecutionBinding } from './comfy-execution-binding.mjs';
import { withComposerHint } from './comfy-composer-hints.mjs';
import { comfyEnvironmentIdentity } from './comfy-environment-identity.mjs';
import { createComfyImageBlend } from './comfy-image-blend.mjs';
import { requireEngine } from './comfy-engine-state.mjs';
import { fail } from './app-error.mjs';
import { createPromptJson, isJsonPrompt } from './prompt-json.mjs';
import { createPromptEnglish, sendInEnglish } from './prompt-english.mjs';


// Live process arguments describe the current launch. A saved Launcher preset
// may have changed while ComfyUI was running and must not override them.
export function imageOutputLocation(environment, connection) {
  const unknown = { root: '', source: '', browseable: false, maxSubfolderLength: 180 };
  const system = connection?.system?.system, argv = system?.argv;
  if (!Array.isArray(argv) || !argv.every(value => typeof value === 'string')) return unknown;
  const windows = system.os === 'win32', paths = windows ? win32 : posix;
  const absolute = value => typeof value === 'string' && !/[\x00-\x1f]/.test(value)
    && (windows ? /^(?:[a-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)/i.test(value) : value.startsWith('/'));
  function argument(name) {
    let found = null;
    for (let index = 1; index < argv.length; index++) {
      if (argv[index] === name) found = argv[index + 1] ?? '';
      else if (argv[index].startsWith(name + '=')) found = argv[index].slice(name.length + 1);
    }
    return found;
  }
  const output = argument('--output-directory'), base = argument('--base-directory');
  let root = '', source = '';
  if (output !== null) {
    if (!absolute(output)) return unknown;
    root = paths.normalize(output); source = 'live-output-argument';
  } else if (base !== null) {
    if (!absolute(base)) return unknown;
    root = paths.join(base, 'output'); source = 'live-base-argument';
  } else if (absolute(argv[0]) && paths.basename(argv[0]).toLowerCase() === 'main.py') {
    root = paths.join(paths.dirname(argv[0]), 'output'); source = 'live-default';
  }
  if (!root) return unknown;
  let local = false;
  try { const host = new URL(environment.url).hostname.replace(/^\[|\]$/g, '').toLowerCase(); local = host === 'localhost' || host === '::1' || /^127\./.test(host); } catch { /* Unknown host cannot use the local picker. */ }
  return { ...unknown, root, source, browseable: local && system.os === process.platform };
}

// This application service owns Image recipes, not HTTP or the browser canvas.
// A future API/MCP adapter can use the same catalog/prepare/generate operations.
export function createComfyImageService({ getEnvironment, request, readTogether = request, check, submit, listJobs, getJob, resolveRemixProvenance, validateExecutionBinding, filterModelInputs, askAi = null }) {
  const catalogReads = new Map(), layOut = createPromptJson({ ask: askAi }), english = createPromptEnglish({ ask: askAi });
  async function inspect(environmentId, read = request) {
    const environment = getEnvironment(environmentId), connection = await check(environment);
    requireEngine(connection);
    let schemas = await read(environment, 'object_info');
    let snapshot;
    try { snapshot = await request(environment, 'anythingwhatiwant/model-studio'); }
    catch (error) {
      if ([404, 405].includes(error.upstreamStatus)) throw withComposerHint(fail(409, 'AWIW nodes are not available in the running ComfyUI. Install or update them in Workspace and restart ComfyUI.'), { reasonCode: 'imageAwiwNodesRestart' });
      throw error;
    }
    if (!Array.isArray(snapshot?.profiles)) throw withComposerHint(fail(409, 'The AWIW model catalog is incomplete. Update AWIW nodes and restart ComfyUI.'), { reasonCode: 'imageIncompleteCatalog' });
    if (filterModelInputs) ({ schemas, snapshot } = await filterModelInputs(environmentId, { schemas, snapshot, purpose: 'image' }));
    snapshot = imageWorkflowSnapshot(snapshot, schemas);
    return { environment, connection, schemas, snapshot };
  }
  async function catalog(environmentId) {
    const identity = comfyEnvironmentIdentity(getEnvironment(environmentId)), previous = catalogReads.get(environmentId);
    if (previous?.identity === identity) return structuredClone(await previous.pending);
    const record = { identity, pending: null };
    record.pending = (async () => {
      const { environment, connection, schemas, snapshot } = await inspect(environmentId, readTogether);
      if (comfyEnvironmentIdentity(getEnvironment(environmentId)) !== identity)
        throw fail(409, 'The ComfyUI environment changed while its catalog was being read. Refresh the current environment.');
      return { environment: connection, recipes: listImageRecipes(snapshot, schemas),
        options: { ...workflowOptions(snapshot), output: imageOutputLocation(environment, connection) } };
    })();
    catalogReads.set(environmentId, record);
    try { return structuredClone(await record.pending); }
    finally { if (catalogReads.get(environmentId) === record) catalogReads.delete(environmentId); }
  }
  async function prepare(environmentId, body = {}, sending = false) {
    if (!plain(body) || !plain(body.settings ?? body)) throw fail(400, 'Provide Image generation settings.');
    const binding = await captureComfyExecutionBinding(validateExecutionBinding, environmentId, body.executionBinding);
    const { schemas, snapshot } = await inspect(environmentId);
    const { modelPrompt, ...settings } = body.settings ?? body, compile = prompt => compileImageWorkflow({ settings: { ...settings, ...prompt }, schemas, snapshot });
    let prepared = compile();
    if (sending && prepared.promptFormat === 'json' && settings.prompt?.trim() && !isJsonPrompt(settings.prompt)) {
      // The model reads one JSON form: it gets the person's words laid out in it, and the settings keep both. Settings taken
      // from a picture bring the text it was made from, so the same seed gives the same picture again.
      const words = settings.prompt.trim(), { width, height } = prepared.settings, of = `${width}:${height} ${words}`;
      const text = modelPrompt?.of === of && isJsonPrompt(modelPrompt.text) ? modelPrompt.text
        : await layOut(words, { width, height, signal: AbortSignal.timeout(90_000) });
      prepared = compile({ prompt: text });
      for (const kept of [prepared.settings, prepared.graph.extra.awiw_composer.settings]) Object.assign(kept, { prompt: settings.prompt, modelPrompt: { of, text } });
    } else if (sending) {
      const sent = await sendInEnglish(english, { ...settings, modelPrompt }, 'prompt');
      if (sent.settings.prompt !== settings.prompt) { prepared = compile({ prompt: sent.settings.prompt }); sent.keep(prepared); }
    }
    return withComfyExecutionBinding(prepared, binding);
  }
  async function generate(environmentId, body = {}, admission = {}) {
    // Always compile against a fresh live catalog; a client cannot submit a stale
    // prepared graph or smuggle a different graph into this recipe operation.
    const binding = await captureComfyExecutionBinding(validateExecutionBinding, environmentId, body?.executionBinding);
    let remix;
    if (body.remix !== undefined) {
      if (!plain(body.remix) || Object.keys(body.remix).some(key => !['runId', 'candidateId'].includes(key))
        || typeof body.remix.runId !== 'string' || typeof body.remix.candidateId !== 'string') throw fail(400, 'Choose a recorded image remix candidate.');
      if (typeof resolveRemixProvenance !== 'function') throw fail(409, 'Image remix provenance is unavailable.');
      remix = await resolveRemixProvenance(environmentId, body.remix, body.settings?.prompt);
      if (!plain(remix)) throw fail(409, 'The image remix candidate could not be verified.');
    }
    const prepared = await prepare(environmentId, withComfyExecutionBinding(body, binding), true);
    if (remix) {
      prepared.settings.remix = structuredClone(remix);
      prepared.graph.extra.awiw_composer.settings.remix = structuredClone(remix);
    }
    const result = await submit(getEnvironment(environmentId), {
      prompt: prepared.prompt, graph: prepared.graph,
      name: body.name || prepared.name || 'Composer Image',
      image: { settings: prepared.settings, recipeId: prepared.recipeId },
      // Internal adapters can bind the normal Composer submission to a durable
      // reservation. These hooks are never read from an HTTP request body.
      ...(admission.jobReservation ? { jobReservation: admission.jobReservation } : {}),
      ...(admission.assertExecutionAdmission ? { assertExecutionAdmission: admission.assertExecutionAdmission } : {}),
      ...(admission.onNativeDispatch ? { onNativeDispatch: admission.onNativeDispatch } : {}),
      ...(prepared.executionBinding === undefined ? {} : { executionBinding: prepared.executionBinding }),
    });
    return { ...result, settings: prepared.settings, graph: prepared.graph };
  }
  const blend = createComfyImageBlend({ prepare, getEnvironment, request, submit, getJob });
  async function handle({ method, path, query, body = {} }) {
    const cells = path.match(/^\/api\/comfy\/environments\/([^/]+)\/image\/blend(?:\/([A-Za-z0-9_-]{1,200})(?:\/([0-9-]{3,8})(\/preview)?)?)?$/);
    if (cells) {
      const [, environmentId, promptId, key, small] = cells;
      getEnvironment(environmentId);
      if (method === 'POST' && !promptId) return { status: 202, data: await blend.start(environmentId, body) };
      if (method === 'GET' && small) return { data: await blend.preview(environmentId, promptId, key) };
      if (method === 'GET' && promptId) return key ? blend.picture(environmentId, promptId, key) : { data: await blend.status(environmentId, promptId) };
      throw fail(405, 'This Image action does not support that method.');
    }
    const route = path.match(/^\/api\/comfy\/environments\/([^/]+)\/image\/(catalog|prepare|generate|jobs)(?:\/([^/]+))?$/);
    if (!route) return null;
    const [, environmentId, action, promptId] = route;
    getEnvironment(environmentId);
    if (action === 'catalog' && method === 'GET' && !promptId) return { data: await catalog(environmentId) };
    if (action === 'prepare' && method === 'POST' && !promptId) return { data: await prepare(environmentId, body) };
    if (action === 'generate' && method === 'POST' && !promptId) return { status: 202, data: await generate(environmentId, body) };
    if (action === 'jobs' && method === 'GET') return { data: promptId ? await getJob(environmentId, decodeURIComponent(promptId)) : await listJobs(environmentId, query) };
    throw fail(405, 'This Image action does not support that method.');
  }
  return { catalog, prepare, generate, blend, listJobs, getJob, handle };
}
