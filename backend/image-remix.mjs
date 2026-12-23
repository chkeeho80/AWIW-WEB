import { createAiRuns } from './ai-runs.mjs';
import { readAiPicture } from './ai-picture.mjs';
import { referenceFor } from './reminique-assist.mjs';
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { deepFreeze as freeze } from './plain-values.mjs';
import { imageRemixError as fail, normalizeImageRemixAnalysisInput, normalizeImageRemixInput, imageRemixAnalysisSchema, imageRemixSchema, imageRemixAnalysisMessages, imageRemixMessages, normalizeImageRemixAnalysis, normalizeImageRemixOutput } from './image-remix-workflow.mjs';

const PREFIX = '/api/image/remix';
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const clone = value => structuredClone(value);

async function sourceImage(readSourceImage, input, forAnalysis) {
  const original = await readSourceImage(input.environmentId, input.sourceId);
  try {
    const { dataUrl, picture } = await readAiPicture(original, { name: 'Source image', preview: forAnalysis });
    return { source: { id: input.sourceId, environmentId: input.environmentId, ...picture }, dataUrl };
  } catch (error) { throw fail(400, 'image-remix-invalid-source', error.size ? 'Choose a verified still image below 64 MiB.' : 'This source image could not be analyzed. Choose a readable PNG, JPEG, WebP or AVIF still image.'); }
}

export async function createImageRemixService({ dataDir, runtime, textEncoderRuntime, readSourceImage, askBrain = null, chooseBrain = null, onActivity = () => {} } = {}) {
  if (!path.isAbsolute(dataDir || '') || typeof runtime?.status !== 'function' || typeof runtime?.generate !== 'function' || typeof readSourceImage !== 'function') throw fail(500, 'image-remix-service-config', 'Image remix requires a data directory, shared Prompt AI runtime and verified image access.');
  for (const place of [dataDir, path.join(dataDir, 'image-remix.sqlite3')]) if ((await lstat(place).catch(error => { if (error.code === 'ENOENT') return null; throw error; }))?.isSymbolicLink()) throw fail(403, 'image-remix-unsafe-storage', 'Image remix storage must be a regular local directory.');
  const summary = run => ({ id: run.id, kind: run.kind, status: run.status, phase: run.phase, input: clone(run.input), source: clone(run.source), createdAt: run.createdAt, updatedAt: run.updatedAt, finishedAt: run.finishedAt, completedStages: run.completedStages, totalStages: run.totalStages, candidateCount: run.candidates.length, error: run.error, errorCode: run.errorCode, cancelRequested: run.cancelRequested, repairAttempts: run.repairAttempts });
  // Every request is kept: a picture made from one names it as where it came from (resolveProvenance).
  const runs = await createAiRuns({ dataDir, file: 'image-remix.sqlite3', table: 'image_remix_runs', shown: 60, maxBytes: 256 * 1024, idPrefix: 'image_remix_', kind: 'image-remix', summary, onActivity,
    errors: { stopping: () => fail(503, 'image-remix-stopped', 'Image remix is stopping.'), missing: () => fail(404, 'image-remix-run-not-found', 'This image remix request could not be found.'), tooLarge: () => fail(413, 'image-remix-record-too-large', 'This image remix record exceeds the save limit.'),
      busy: () => fail(409, 'image-remix-busy', 'Wait for the current image remix request to finish or cancel it.'), endpoint: () => fail(404, 'image-remix-endpoint-not-found', 'Image remix endpoint not found.') },
    interrupted: ['AWIW stopped before this image remix request finished. Its source and original analysis were kept.', 'image-remix-interrupted'],
    failure: (run, error) => [String(error.message || 'Image remix failed.').slice(0, 1200), String(error.code || 'image-remix-generation-failed').slice(0, 100)] });
  const { assertOpen, check, save, finish } = runs;

  async function modelState(environmentId) {
    const [managedResult, nativeResult] = await Promise.allSettled([runtime.status(), environmentId && textEncoderRuntime ? textEncoderRuntime.status(environmentId) : Promise.resolve({ ready: false, models: [], reason: environmentId ? 'ComfyUI text encoder access is unavailable.' : 'Choose a ComfyUI environment.' })]);
    assertOpen();
    if (managedResult.status === 'rejected') throw managedResult.reason;
    const state = managedResult.value, native = nativeResult.status === 'fulfilled' ? nativeResult.value : { ready: false, models: [], reason: String(nativeResult.reason?.message || 'ComfyUI text encoder access is unavailable.').slice(0, 1000) };
    const engineReady = !state?.preparation?.status?.includes('running') && !['stopped', 'unsupported', 'preparing'].includes(state?.status) && Boolean(state?.ready || state?.runtime?.installed || state?.runtime?.fallbackInstalled);
    const managed = (state.models || []).map(model => {
      const available = Boolean(engineReady && model.installed), canAnalyze = Boolean(available && model.vision?.installed);
      return { ...clone(model), provider: 'managed', name: model.name || model.id, available, canAnalyze, canRemix: available, experimental: model.compatibility === 'unverified', reason: available ? canAnalyze || !model.vision ? '' : 'Prepare this model’s image projector in Prompt AI.' : 'Prepare this model and the local runtime in Prompt AI.' };
    });
    // Entire loader catalog stays selectable for deliberate trials. Node
    // availability is evidence of input wiring, not vision model compatibility.
    const comfy = (native.models || []).map(model => {
      const available = Boolean(native.ready && model.available && model.installed && model.environmentId === environmentId);
      return { ...clone(model), provider: 'comfy', name: model.name || model.filename || model.id, available, canAnalyze: Boolean(available && model.vision?.available !== false), canRemix: available, experimental: true, reason: available ? 'Experimental: generation and image understanding depend on this exact text encoder.' : String(model.reason || native.reason || 'Start the selected ComfyUI environment and check its native AI nodes.') };
    });
    const preferred = state.selectedModelIds || state.defaultModelIds || [];
    const ordered = [...preferred.map(id => managed.find(model => model.id === id)).filter(Boolean), ...managed.filter(model => !preferred.includes(model.id))];
    const defaultAnalysis = ordered.find(model => model.canAnalyze && !model.experimental), defaultRemix = ordered.find(model => model.canRemix && !model.vision && !model.experimental) || ordered.find(model => model.canRemix && !model.experimental);
    return { groups: [{ id: 'managed', label: 'Prompt AI', models: managed }, { id: 'comfy', label: 'ComfyUI text encoders · experimental', models: comfy }], models: [...managed, ...comfy], analysisModelId: defaultAnalysis?.id || '', remixModelId: defaultRemix?.id || '', analysisReady: Boolean(defaultAnalysis), remixReady: Boolean(defaultRemix), nativeReason: native.reason || '', runtime: clone(state) };
  }
  function selectedModel(state, input, kind) {
    const modelId = input.modelId ?? (kind === 'analysis' ? state.analysisModelId : state.remixModelId), model = state.models.find(candidate => candidate.id === modelId);
    if (!model) throw fail(409, 'image-remix-model-unavailable', 'Choose an installed AI model for this image remix step.');
    if (!model.available || kind === 'analysis' && !model.canAnalyze || kind === 'remix' && !model.canRemix) throw fail(409, 'image-remix-model-unavailable', model.reason || 'The selected model is not ready for this step.');
    return model;
  }
  function provenance(model) { return { id: model.id, name: model.name, provider: model.provider, ...(model.filename ? { filename: model.filename } : {}), ...(model.environmentId ? { environmentId: model.environmentId } : {}), experimental: model.experimental }; }
  async function execute(run, dataUrl, signal) {
    check(signal); run.status = 'running'; run.phase = run.kind === 'analysis' ? 'analyzing' : 'composing'; save(run);
    const model = freeze({ id: run.input.modelId, name: run.input.modelName, provider: run.input.modelProvider, ...(run.input.modelFilename ? { filename: run.input.modelFilename } : {}), ...(run.input.modelProvider === 'comfy' ? { environmentId: run.input.environmentId } : {}), experimental: run.input.modelExperimental });
    let repair = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      check(signal); let output;
      try {
        let messages = run.kind === 'analysis' ? imageRemixAnalysisMessages(dataUrl) : imageRemixMessages(run.input, run.analysis, repair);
        if (run.kind==='remix' && !repair && run.input.change.includes('composition') && !run.input.directions?.some(row=>row.composition))
          messages=await referenceFor(messages,{task:'picture',text:run.input.idea},signal);
        if (run.kind === 'analysis' && repair) messages.push({ role: 'user', content: JSON.stringify({ repair: 'Return a corrected complete analysis in the requested format. This is the single automatic repair.', validationError: repair.error }) });
        const args = { modelId: run.input.modelId, messages, schema: run.kind === 'analysis' ? imageRemixAnalysisSchema : imageRemixSchema, maxTokens: run.kind === 'analysis' ? 3000 : 5000, signal };
        // A connected paid AI writes the three alternatives when the request asks for it; reading the picture stays on this PC.
        if (run.kind === 'remix' && run.input.brain === 'paid' && askBrain) output = (await askBrain({ system: messages[0].content, prompt: messages.slice(1).map(message => message.content).join('\n\n'), schema: args.schema, maxTokens: args.maxTokens, signal })).data;
        else output = await (run.input.modelProvider === 'comfy' ? textEncoderRuntime.generate({ ...args, environmentId: run.input.environmentId, sourceId: run.kind === 'analysis' ? run.input.sourceId : '' }) : runtime.generate({ ...args, unloadAfter: true }));
        check(signal);
        if (run.kind === 'analysis') run.analysis = freeze({ ...normalizeImageRemixAnalysis(output), source: clone(run.source), model: clone(model) });
        else run.candidates = freeze(normalizeImageRemixOutput(output, run.input, run.analysis, model));
        run.completedStages = run.totalStages; finish(run, 'complete'); return;
      } catch (error) {
        check(signal);
        if ((!error.retryableOutput && error.code !== 'invalid-ai-output') || attempt === 1) throw error;
        run.repairAttempts++; run.phase = 'repairing'; run.validationFailures.push({ code: String(error.code || 'image-remix-invalid-output').slice(0, 100), message: String(error.message || '').slice(0, 1000) }); save(run);
        // Never persist unvalidated model output. A bounded copy is supplied
        // only as repair data to the same provider and exact selected model.
        repair = { error: String(error.message || '').slice(0, 1000), output: output && JSON.stringify(output).length <= 80000 ? output : null };
      }
    }
  }
  const enqueue = (input, kind, analysisRun) => runs.submit(async () => {
    const state = await modelState(input.environmentId);
    const model = selectedModel(state, input, kind), image = await sourceImage(readSourceImage, input, kind === 'analysis');
    if (analysisRun && analysisRun.source.sha256 !== image.source.sha256) throw fail(409, 'image-remix-analysis-source-changed', 'The source image changed after analysis. Analyze the current image first.');
    const selected = provenance(model);
    const immutableInput = freeze({ ...input, modelId: selected.id, modelName: selected.name, modelProvider: selected.provider, modelExperimental: selected.experimental, ...(selected.filename ? { modelFilename: selected.filename } : {}) });
    return { work: (run, signal) => execute(run, image.dataUrl, signal),
      run: { kind, input: immutableInput, source: freeze(image.source), analysis: analysisRun ? freeze(clone(analysisRun.analysis)) : null, candidates: [], totalStages: kind === 'analysis' ? 1 : 3, repairAttempts: 0, validationFailures: [] } };
  });
  const analyze = body => { assertOpen(); return enqueue(normalizeImageRemixAnalysisInput(body), 'analysis'); };
  function start(body) {
    assertOpen(); const input = normalizeImageRemixInput(body), analysisRun = runs.read(input.analysisId);
    if (analysisRun.kind !== 'analysis' || analysisRun.status !== 'complete' || !analysisRun.analysis) throw fail(409, 'image-remix-analysis-required', 'Complete image analysis before requesting remix alternatives.');
    if (analysisRun.input.environmentId !== input.environmentId || analysisRun.input.sourceId !== input.sourceId) throw fail(409, 'image-remix-analysis-context-changed', 'This analysis belongs to another source image or environment. Analyze the current image first.');
    return enqueue(input, 'remix', analysisRun);
  }
  async function status(environmentId) {
    assertOpen(); if (environmentId !== undefined && !identifier(environmentId)) throw fail(400, 'image-remix-invalid-environment', 'Choose a registered ComfyUI environment.');
    const state = await modelState(environmentId); assertOpen();
    let brain = null; try { const chosen = chooseBrain ? await chooseBrain() : null; brain = chosen ? { kind: chosen.kind, ...(chosen.name ? { name: chosen.name } : {}) } : null; } catch { brain = null; }
    return clone({ ...state, brain, environmentId: environmentId || '', ...runs.overview() });
  }
  function resolveProvenance(environmentId, reference, positivePrompt) {
    assertOpen();
    if (!identifier(environmentId) || !reference || typeof reference !== 'object' || Array.isArray(reference) || Object.keys(reference).some(key => !['runId', 'candidateId'].includes(key)) || !identifier(reference.runId) || !identifier(reference.candidateId)) throw fail(400, 'image-remix-invalid-provenance', 'Choose a recorded image remix candidate.');
    if (typeof positivePrompt !== 'string' || !positivePrompt.trim() || positivePrompt.length > 16000 || positivePrompt.includes('\0')) throw fail(400, 'image-remix-invalid-provenance', 'Provide the actual final generation prompt.');
    const run = runs.read(reference.runId);
    if (run.kind !== 'remix' || run.status !== 'complete' || !run.analysis) throw fail(409, 'image-remix-provenance-not-complete', 'Choose a candidate from a completed image remix request.');
    if (run.input.environmentId !== environmentId || run.source.environmentId !== environmentId) throw fail(409, 'image-remix-provenance-context-changed', 'This remix candidate belongs to another ComfyUI environment.');
    const candidate = run.candidates.find(candidate => candidate.id === reference.candidateId);
    if (!candidate) throw fail(404, 'image-remix-candidate-not-found', 'The selected candidate does not belong to this image remix request.');
    return clone({ version: 1, runId: run.id, candidateId: candidate.id, analysisId: run.input.analysisId, source: run.source, sourcePrompt: run.analysis.prompt, keep: run.input.keep, change: run.input.change, idea: run.input.idea, model: candidate.model, analysisModel: run.analysis.model, candidate: { id: candidate.id, title: candidate.title, positivePrompt: candidate.positivePrompt }, positivePrompt, promptEdited: positivePrompt !== candidate.positivePrompt });
  }
  const routes = {
    'GET /status': async ({ query }) => ({ data: await status(query?.get?.('environmentId') ?? query?.environmentId) }),
    'POST /analyze': async ({ body }) => ({ status: 202, data: { run: await analyze(body) } }),
    'POST /runs': async ({ body }) => ({ status: 202, data: { run: await start(body) } }),
  };
  return { status, analyze, start, read: runs.read, cancel: runs.cancel, resolveProvenance, activityJobs: runs.summaries,
    handle: request => runs.handle(PREFIX, routes, request),
    close: runs.close, // Prompt AI and Comfy own their shared runtime lifetimes.
  };
}
