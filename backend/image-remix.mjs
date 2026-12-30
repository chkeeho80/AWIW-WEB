import { createAiRuns } from './ai-runs.mjs';
import { readAiPicture } from './ai-picture.mjs';
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { handoverReason } from './ai-quiet.mjs';
import { deepFreeze as freeze } from './plain-values.mjs';
import { imageRemixError as fail, normalizeImageRemixAnalysisInput, normalizeImageRemixInput, imageRemixAnalysisSchema, imageRemixSchema, imageRemixAnalysisMessages, imageRemixMessages, normalizeImageRemixAnalysis, normalizeImageRemixOutput, imageRemixWishMessages, imageRemixWishSchema, normalizeImageRemixWish, sparkDirections } from './image-remix-workflow.mjs';

const PREFIX = '/api/image/remix';
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const clone = value => structuredClone(value);

async function sourceImage(readSourceImage, input) {
  const original = await readSourceImage(input.environmentId, input.sourceId);
  try {
    const { dataUrl, picture } = await readAiPicture(original, { name: 'Source image' });
    return { source: { id: input.sourceId, environmentId: input.environmentId, ...picture }, dataUrl };
  } catch (error) { throw fail(400, 'image-remix-invalid-source', error.size ? 'Choose a verified still image below 64 MiB.' : 'This source image could not be analyzed. Choose a readable PNG, JPEG, WebP or AVIF still image.'); }
}

export async function createImageRemixService({ dataDir, runtime, textEncoderRuntime, readSourceImage, askBrain = null, chooseBrain = null, onActivity = () => {} } = {}) {
  if (!path.isAbsolute(dataDir || '') || typeof runtime?.status !== 'function' || typeof runtime?.generate !== 'function' || typeof readSourceImage !== 'function') throw fail(500, 'image-remix-service-config', 'Image variations require a data directory, shared Prompt AI runtime and verified image access.');
  for (const place of [dataDir, path.join(dataDir, 'image-remix.sqlite3')]) if ((await lstat(place).catch(error => { if (error.code === 'ENOENT') return null; throw error; }))?.isSymbolicLink()) throw fail(403, 'image-remix-unsafe-storage', 'Image variation storage must be a regular local directory.');
  const summary = run => ({ id: run.id, kind: run.kind, status: run.status, phase: run.phase, input: clone(run.input), source: clone(run.source), createdAt: run.createdAt, updatedAt: run.updatedAt, finishedAt: run.finishedAt, completedStages: run.completedStages, totalStages: run.totalStages, candidateCount: run.candidates.length, writer: run.writer?.name || '', error: run.error, errorCode: run.errorCode, cancelRequested: run.cancelRequested, repairAttempts: run.repairAttempts });
  const runs = await createAiRuns({ dataDir, file: 'image-remix.sqlite3', table: 'image_remix_runs', shown: 60, maxBytes: 256 * 1024, idPrefix: 'image_remix_', kind: 'image-remix', summary, onActivity,
    errors: { stopping: () => fail(503, 'image-remix-stopped', 'Image variations are stopping.'), missing: () => fail(404, 'image-remix-run-not-found', 'This image variation request could not be found.'), tooLarge: () => fail(413, 'image-remix-record-too-large', 'This image variation record exceeds the save limit.'),
      busy: () => fail(409, 'image-remix-busy', 'Wait for the current image variation request to finish or cancel it.'), endpoint: () => fail(404, 'image-remix-endpoint-not-found', 'Image variation endpoint not found.') },
    interrupted: ['AWIW stopped before this image variation request finished. Its source and original analysis were kept.', 'image-remix-interrupted'],
    failure: (run, error) => [String(error.message || 'The image variations failed.').slice(0, 1200), String(error.code || 'image-remix-generation-failed').slice(0, 100)] });
  const { assertOpen, check, save, finish } = runs;

  async function modelState(environmentId) {
    const [managedResult, nativeResult] = await Promise.allSettled([runtime.status(), environmentId && textEncoderRuntime ? textEncoderRuntime.status(environmentId) : Promise.resolve({ ready: false, models: [], reason: environmentId ? 'ComfyUI text encoder access is unavailable.' : 'Choose a ComfyUI environment.' })]);
    assertOpen();
    if (managedResult.status === 'rejected') throw managedResult.reason;
    const state = managedResult.value, native = nativeResult.status === 'fulfilled' ? nativeResult.value : { ready: false, models: [], reason: String(nativeResult.reason?.message || 'ComfyUI text encoder access is unavailable.').slice(0, 1000) };
    const engineReady = !state?.preparation?.status?.includes('running') && !['stopped', 'unsupported', 'preparing'].includes(state?.status) && Boolean(state?.ready || state?.runtime?.installed || state?.runtime?.fallbackInstalled);
    const managed = (state.models || []).map(model => {
      const available = Boolean(engineReady && model.installed), canAnalyze = Boolean(available && model.vision?.installed);
      return { ...clone(model), provider: 'managed', name: model.name || model.id, available, canAnalyze, experimental: model.compatibility === 'unverified', reason: available ? canAnalyze || !model.vision ? '' : 'Prepare this model’s image projector in Prompt AI.' : 'Prepare this model and the local runtime in Prompt AI.' };
    });
    // Entire loader catalog stays selectable for deliberate trials. Node
    // availability is evidence of input wiring, not vision model compatibility.
    const comfy = (native.models || []).map(model => {
      const available = Boolean(native.ready && model.available && model.installed && model.environmentId === environmentId);
      return { ...clone(model), provider: 'comfy', name: model.name || model.filename || model.id, available, canAnalyze: Boolean(available && model.vision?.available !== false), experimental: true, reason: available ? 'Experimental: generation and image understanding depend on this exact text encoder.' : String(model.reason || native.reason || 'Start the selected ComfyUI environment and check its native AI nodes.') };
    });
    const preferred = state.selectedModelIds || state.defaultModelIds || [];
    const ordered = [...preferred.map(id => managed.find(model => model.id === id)).filter(Boolean), ...managed.filter(model => !preferred.includes(model.id))];
    const defaultAnalysis = ordered.find(model => model.canAnalyze && !model.experimental);
    return { groups: [{ id: 'managed', label: 'Prompt AI', models: managed }, { id: 'comfy', label: 'ComfyUI text encoders · experimental', models: comfy }], models: [...managed, ...comfy], analysisModelId: defaultAnalysis?.id || '', analysisReady: Boolean(defaultAnalysis), nativeReason: native.reason || '', runtime: clone(state) };
  }
  function selectedModel(state, input) {
    const modelId = input.modelId ?? state.analysisModelId, model = state.models.find(candidate => candidate.id === modelId);
    if (!model) throw fail(409, 'image-remix-model-unavailable', 'Prepare the small AI that reads pictures on this PC first.');
    if (!model.available || !model.canAnalyze) throw fail(409, 'image-remix-model-unavailable', model.reason || 'The selected model is not ready for this step.');
    return model;
  }
  function provenance(model) { return { id: model.id, name: model.name, provider: model.provider, ...(model.filename ? { filename: model.filename } : {}), ...(model.environmentId ? { environmentId: model.environmentId } : {}), experimental: model.experimental }; }
  // One request to an AI, with a single automatic repair when its answer cannot be used.
  async function asked(run, signal, ask, read) {
    let problem = null;
    for (let attempt = 0; ; attempt++) {
      check(signal);
      try { const output = await ask(problem); check(signal); return read(output); }
      catch (error) {
        check(signal);
        if (attempt || !error.retryableOutput && error.code !== 'invalid-ai-output') throw error;
        problem = String(error.message || '').slice(0, 1000);
        run.repairAttempts++; run.phase = 'repairing'; run.validationFailures.push({ code: String(error.code || 'image-remix-invalid-output').slice(0, 100), message: problem }); save(run);
      }
    }
  }
  // The same picture is read once: going back to it and asking for other ways starts from what was read.
  const readings = new Map();
  async function reading(run, model, dataUrl, signal, unloadAfter) {
    const key = `${model.id} ${run.source.sha256}`, known = readings.get(key);
    if (known) return known;
    const read = await asked(run, signal, problem => {
      const messages = imageRemixAnalysisMessages(dataUrl); if (problem) messages.push({ role: 'user', content: JSON.stringify({ repair: 'Return the corrected description in the requested format.', problem }) });
      const args = { modelId: model.id, messages, schema: imageRemixAnalysisSchema, maxTokens: 1500, signal };
      return model.provider === 'comfy' ? textEncoderRuntime.generate({ ...args, environmentId: run.input.environmentId, sourceId: run.input.sourceId }) : runtime.generate({ ...args, unloadAfter });
    }, normalizeImageRemixAnalysis);
    readings.set(key, read); if (readings.size > 60) readings.delete(readings.keys().next().value);
    return read;
  }
  // Which ways the picture goes is thought of by a connected AI, given the words only. Without one, or when none of
  // them answers, they come from the app's own list, or from the small AI when there is a wish.
  async function directions(run, model, brain, signal) {
    const read = output => normalizeImageRemixOutput(output, run.input, run.analysis);
    if (brain?.kind === 'paid') {
      try {
        let by = brain.name;
        const rows = await asked(run, signal, async problem => {
          const [system, ...rest] = imageRemixMessages(run.input, run.analysis, problem), answer = await askBrain({ system: system.content, prompt: rest.map(message => message.content).join('\n\n'), schema: imageRemixSchema, maxTokens: 4000, signal });
          by = answer.brain?.name || by; return answer.data;
        }, read);
        run.writer = { kind: 'paid', name: by }; return rows;
      } catch (error) { check(signal); if (!handoverReason(error) && !['no-ai', 'no-ai-answered'].includes(error.code)) throw error; }
    }
    run.writer = { kind: 'local', name: 'local' };
    if (!run.input.idea) return sparkDirections(run.input, run.analysis);
    const small = model.provider === 'comfy' ? args => textEncoderRuntime.generate({ ...args, environmentId: run.input.environmentId, sourceId: '' }) : args => runtime.generate({ ...args, unloadAfter: true });
    return asked(run, signal, problem => small({ modelId: model.id, messages: imageRemixWishMessages(run.input, run.analysis, problem), schema: imageRemixWishSchema, maxTokens: 2000, signal }), output => normalizeImageRemixWish(output, run.input, run.analysis));
  }
  async function execute(run, dataUrl, model, brain, signal) {
    check(signal); run.status = 'running'; run.phase = 'analyzing'; save(run);
    const read = await reading(run, model, dataUrl, signal, !(run.kind === 'remix' && run.input.idea && brain?.kind !== 'paid'));
    run.analysis = freeze({ ...read, source: clone(run.source), model: provenance(model) }); run.completedStages = 1;
    if (run.kind === 'remix') { run.phase = 'composing'; save(run); run.candidates = freeze((await directions(run, model, brain, signal)).map(row => ({ ...row, model: clone(run.writer) }))); }
    run.completedStages = run.totalStages; finish(run, 'complete');
  }
  const enqueue = (input, kind) => runs.submit(async () => {
    const [state, brain] = await Promise.all([modelState(input.environmentId), kind === 'remix' ? chooseWriter() : null]);
    const model = provenance(selectedModel(state, input)), image = await sourceImage(readSourceImage, input);
    return { work: (run, signal) => execute(run, image.dataUrl, model, brain, signal),
      run: { kind, input: freeze({ ...input, modelId: model.id }), source: freeze(image.source), analysis: null, candidates: [], totalStages: kind === 'analysis' ? 1 : 2, repairAttempts: 0, validationFailures: [] } };
  });
  const analyze = body => { assertOpen(); return enqueue(normalizeImageRemixAnalysisInput(body), 'analysis'); };
  const start = body => { assertOpen(); return enqueue(normalizeImageRemixInput(body), 'remix'); };
  const chooseWriter = async () => chooseBrain && askBrain ? await chooseBrain() : null;
  async function status(environmentId) {
    assertOpen(); if (environmentId !== undefined && !identifier(environmentId)) throw fail(400, 'image-remix-invalid-environment', 'Choose a registered ComfyUI environment.');
    const state = await modelState(environmentId); assertOpen();
    let brain = null; try { const chosen = await chooseWriter(); brain = chosen?.kind === 'paid' ? { kind: 'paid', name: chosen.name } : { kind: 'local' }; } catch { brain = null; }
    return clone({ ...state, brain, environmentId: environmentId || '', ...runs.overview() });
  }
  const routes = {
    'GET /status': async ({ query }) => ({ data: await status(query?.get?.('environmentId') ?? query?.environmentId) }),
    'POST /analyze': async ({ body }) => ({ status: 202, data: { run: await analyze(body) } }),
    'POST /runs': async ({ body }) => ({ status: 202, data: { run: await start(body) } }),
  };
  return { status, analyze, start, read: runs.read, cancel: runs.cancel, activityJobs: runs.summaries,
    handle: request => runs.handle(PREFIX, routes, request),
    close: runs.close, // Prompt AI and Comfy own their shared runtime lifetimes.
  };
}
