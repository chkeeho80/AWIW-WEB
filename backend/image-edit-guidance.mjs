import os from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { imageEditGuidanceError as fail, normalizeImageEditGuidanceInput, normalizeImageEditGuidance, imageEditGuidanceMessages, imageEditGuidanceSchema } from './image-edit-guidance-workflow.mjs';

const GIB = 1024 ** 3, ACTIVE = new Set(['queued', 'running']);
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const clone = value => structuredClone(value);
const stamp = () => new Date().toISOString();

// This optional assistant reads only the Edit service's immutable, environment-
// scoped image records. It cannot submit a workflow or alter editing settings.
export function createImageEditGuidanceService({ runtime, textEncoderRuntime, readSourceImage, getEnvironment = () => {},
  isComfyBusy = async () => false, readMemory = () => ({ freeBytes: os.freemem(), totalBytes: os.totalmem() }), timeoutMs = 5 * 60 * 1000 } = {}) {
  if (typeof runtime?.status !== 'function' || typeof runtime?.generate !== 'function' || typeof readSourceImage !== 'function'
    || !Number.isFinite(timeoutMs) || timeoutMs <= 0) throw fail(500, 'edit_guidance_config', 'Image editing guidance requires the existing local AI runtime and verified editing-image access.');
  const runs = new Map(); let closed = false, starting = null, active = null, draining = null, closing = null;
  const open = () => { if (closed) throw fail(503, 'edit_guidance_stopped', 'Image editing guidance is stopping.'); };
  function environment(id) { open(); if (!identifier(id)) throw fail(400, 'edit_guidance_invalid_environment', 'Choose a registered ComfyUI environment.'); getEnvironment(id); }
  const busy = environmentId => Boolean((starting || active) && (!environmentId || (active?.run.input.environmentId || starting?.environmentId) === environmentId));
  function get(environmentId, id) {
    environment(environmentId); const run = runs.get(id);
    if (!run || run.input.environmentId !== environmentId) throw fail(404, 'edit_guidance_run_not_found', 'This editing-image analysis does not belong to the selected environment.');
    return run;
  }
  function update(run, fields) { Object.assign(run, fields, { updatedAt: stamp() }); }
  function finish(run, status, error = '', errorCode = '') { update(run, { status, phase: status, error, errorCode, finishedAt: stamp() }); }
  function check(signal) { open(); signal.throwIfAborted(); }
  async function models(environmentId) {
    environment(environmentId);
    const [managedResult, nativeResult] = await Promise.allSettled([runtime.status(), textEncoderRuntime?.status?.(environmentId) || Promise.resolve({ models: [] })]); open();
    if (managedResult.status === 'rejected') throw managedResult.reason;
    const state = managedResult.value || {}, native = nativeResult.status === 'fulfilled' ? nativeResult.value : { models: [] };
    const prepared = Boolean(state.runtime?.installed || state.runtime?.fallbackInstalled || state.ready) && !['stopped', 'unsupported', 'preparing'].includes(state.status) && state.preparation?.status !== 'running';
    const managed = (state.models || []).map(model => ({ id: model.id, name: model.name || model.id, provider: 'managed',
      available: Boolean(prepared && model.installed && model.vision?.installed), canAnalyze: Boolean(prepared && model.installed && model.vision?.installed),
      experimental: model.compatibility === 'unverified', bytes: Number(model.bytes) || 0, projectorBytes: Number(model.vision?.bytes) || 0,
      reason: !model.installed || !prepared ? 'Prepare this model and the local runtime in Prompt AI.' : !model.vision?.installed ? 'This model needs an installed image projector for image analysis.' : '' }));
    // Keep the full catalog visible, but never send edit_* IDs into the native
    // assistant's video-source reader. Native Edit image wiring is not provided.
    const comfy = (native?.models || []).map(model => ({ id: model.id, name: model.name || model.filename || model.id,
      provider: 'comfy', experimental: true, available: false, canAnalyze: false,
      reason: 'Experimental ComfyUI text encoders are not connected to editing images yet. Choose a prepared Prompt AI vision model.' }));
    const preferred = state.selectedModelIds || state.defaultModelIds || [];
    const ordered = [...preferred.map(id => managed.find(model => model.id === id)).filter(Boolean), ...managed.filter(model => !preferred.includes(model.id))];
    const model = ordered.find(model => model.canAnalyze && !model.experimental);
    return { groups: [{ id: 'managed', label: 'Prompt AI', models: managed }, { id: 'comfy', label: 'ComfyUI text encoders · experimental', models: comfy }],
      models: [...managed, ...comfy], analysisModelId: model?.id || '', runtimeStatus: state.status || 'unavailable',
      runtimeBusy: state.status === 'running' || state.status === 'preparing' || state.queued > 0 || state.preparation?.status === 'running' };
  }
  function reserve(model) {
    const memory = readMemory(), requiredFreeBytes = model ? model.bytes + model.projectorBytes + 3 * GIB : 0;
    return { freeBytes: memory.freeBytes, totalBytes: memory.totalBytes, requiredFreeBytes };
  }
  async function status(environmentId) {
    const state = await models(environmentId), model = state.models.find(model => model.id === state.analysisModelId), memory = reserve(model);
    let code = '', reason = '';
    if (!model) { code = 'edit_guidance_model_unavailable'; reason = 'Prepare a local vision model in Prompt AI, or continue editing manually.'; }
    else if (busy() || state.runtimeBusy) { code = 'edit_guidance_busy'; reason = 'Wait for the current local AI task to finish, or continue editing manually.'; }
    else if (!Number.isFinite(memory.freeBytes) || memory.freeBytes < memory.requiredFreeBytes) { code = 'edit_guidance_memory_low'; reason = 'Free memory is too low for optional image analysis. Continue editing manually or close other tasks.'; }
    return { ...state, environmentId, available: !code, code, reason, execution: 'cpu', memory,
      activeRun: active?.run.input.environmentId === environmentId ? clone(active.run) : null };
  }
  async function image(environmentId, sourceId) {
    const original = await readSourceImage(environmentId, sourceId);
    if (!Buffer.isBuffer(original?.buffer) || !original.buffer.length || original.buffer.length > 64 * 1024 * 1024) throw fail(400, 'edit_guidance_invalid_source', 'Choose a readable still editing image below 64 MiB.');
    const metadata = await sharp(original.buffer, { limitInputPixels: 40_000_000, animated: false, failOn: 'error' }).metadata().catch(() => null);
    if (!metadata?.width || !metadata.height || (metadata.pages || 1) !== 1
      || !(['png', 'jpeg', 'webp', 'avif'].includes(metadata.format) || metadata.format === 'heif' && metadata.compression === 'av1')) throw fail(400, 'edit_guidance_invalid_source', 'Choose a readable still editing image.');
    const source = { id: sourceId, environmentId, name: String(original.name || 'Image.png').split(/[\\/]/).at(-1).replace(/[\x00-\x1f]/g, '').slice(0, 200),
      sha256: createHash('sha256').update(original.buffer).digest('hex'), width: metadata.width, height: metadata.height };
    const buffer = await sharp(original.buffer, { limitInputPixels: 40_000_000, animated: false, failOn: 'error' }).rotate().resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer();
    return { source, dataUrl: 'data:image/jpeg;base64,' + buffer.toString('base64') };
  }
  async function assertSource(run, signal) {
    check(signal); const original = await readSourceImage(run.input.environmentId, run.input.sourceId); check(signal);
    if (!Buffer.isBuffer(original?.buffer) || createHash('sha256').update(original.buffer).digest('hex') !== run.source.sha256) throw fail(409, 'edit_guidance_source_changed', 'The editing image changed. Analyze the current image again.');
  }
  async function admission(environmentId, model, signal, modelBytes = model.bytes) {
    check(signal);
    if (await isComfyBusy(environmentId)) throw fail(409, 'edit_guidance_comfy_busy', 'Wait for ComfyUI generation to finish before analyzing the editing image.');
    check(signal); const memory = reserve({ ...model, bytes: Number(modelBytes) || model.bytes });
    if (!Number.isFinite(memory.freeBytes) || memory.freeBytes < memory.requiredFreeBytes) throw fail(409, 'edit_guidance_memory_low', 'Free memory is too low for optional image analysis. Continue editing manually or close other tasks.');
  }
  async function execute(run, prepared, model, controller) {
    const signal = controller.signal, timer = setTimeout(() => controller.abort(fail(408, 'edit_guidance_timeout', 'Image analysis took too long. Continue editing manually or try again.')), timeoutMs); timer.unref?.();
    try {
      check(signal); update(run, { status: 'running', phase: 'analyzing' }); let repair = '';
      for (let attempt = 0; attempt < 2; attempt++) {
        let output;
        try {
          output = await runtime.generate({ modelId: model.id, messages: imageEditGuidanceMessages(prepared.dataUrl, run.input.language, repair),
            schema: imageEditGuidanceSchema, maxTokens: 1000, samplingProfile:'grounded', cpuOnly: true, unloadAfter: true, signal,
            beforeLoad: async ({ modelBytes, signal }) => { await admission(run.input.environmentId, model, signal, modelBytes); await assertSource(run, signal); } });
          check(signal); const analysis = normalizeImageEditGuidance(output, { language: run.input.language, requireSubjects: true }); await assertSource(run, signal); check(signal);
          update(run, { analysis }); finish(run, 'complete'); return;
        } catch (error) {
          check(signal);
          if (!error.retryableOutput && error.code !== 'invalid-ai-output' || attempt === 1) throw error;
          // Keep the rejected candidate private to this one bounded retry. The
          // exact response explains what needs correcting; it is not a new
          // instruction, persisted receipt, public error or replacement image.
          let previous = typeof error.rejectedOutput === 'string' ? error.rejectedOutput : '';
          if (!previous) { try { previous = JSON.stringify(output ?? error.rejectedValue) || ''; } catch {} }
          repair = { issue:String(error.message || 'Invalid analysis').slice(0, 500), previous:previous.slice(0, 8000) };
          update(run, { phase: 'repairing', repairAttempts: run.repairAttempts + 1 });
        }
      }
    } catch (error) {
      if (signal.reason?.code === 'edit_guidance_timeout') finish(run, 'failed', signal.reason.message, signal.reason.code);
      else if (closed || signal.aborted || error.name === 'AbortError') finish(run, 'canceled');
      else finish(run, 'failed', String(error.message || 'Image analysis failed.').slice(0, 600), String(error.code || 'edit_guidance_failed').slice(0, 100));
    } finally { clearTimeout(timer); }
  }
  async function analyze(environmentId, body) {
    environment(environmentId); const input = normalizeImageEditGuidanceInput(body);
    if (starting || draining) throw fail(409, 'edit_guidance_busy', 'Wait for the current image analysis to finish or cancel it.');
    const controller = new AbortController(), reservation = { environmentId, controller, promise: null }; starting = reservation;
    const task = (async () => {
      const state = await models(environmentId); check(controller.signal);
      const model = state.models.find(model => model.id === (input.modelId || state.analysisModelId));
      if (!model?.available || !model.canAnalyze) throw fail(409, 'edit_guidance_model_unavailable', model?.reason || 'Choose a prepared local vision model in Prompt AI.');
      if (state.runtimeBusy) throw fail(409, 'edit_guidance_busy', 'Wait for the current local AI task to finish, or continue editing manually.');
      await admission(environmentId, model, controller.signal); const prepared = await image(environmentId, input.sourceId); check(controller.signal);
      const createdAt = stamp(), run = { id: 'edit_guidance_' + randomUUID(), status: 'queued', phase: 'queued', input: { ...input, environmentId, modelId: model.id },
        model: { id: model.id, name: model.name, provider: model.provider, experimental: model.experimental }, source: prepared.source,
        analysis: null, createdAt, updatedAt: createdAt, finishedAt: '', error: '', errorCode: '', cancelRequested: false, repairAttempts: 0 };
      runs.set(run.id, run); while (runs.size > 64) { const oldest = [...runs].find(([, item]) => !ACTIVE.has(item.status)); if (!oldest) break; runs.delete(oldest[0]); }
      active = { run, controller }; const initial = clone(run);
      draining = Promise.resolve().then(() => execute(run, prepared, model, controller)).finally(() => { active = null; draining = null; }); draining.catch(() => {});
      return initial;
    })(); reservation.promise = task;
    try { return await task; } finally { if (starting === reservation) starting = null; }
  }
  function cancel(environmentId, id) {
    const run = get(environmentId, id);
    if (ACTIVE.has(run.status) && active?.run.id === id) { update(run, { cancelRequested: true }); active.controller.abort(); }
    return clone(run);
  }
  return { status, analyze, read: (environmentId, id) => clone(get(environmentId, id)), cancel, busy,
    activityJobs: () => [...runs.values()].map(run => ({ id: run.id, status: run.status, environmentId: run.input.environmentId })),
    async handle({ method, path, body = {} }) {
      const route = /^\/api\/comfy\/environments\/([^/]+)\/image\/edit\/guidance\/(status|analyze|runs\/([A-Za-z0-9_-]{1,200})(\/cancel)?)$/.exec(path);
      if (!route) return null; const [, environmentId, action, id, cancelAction] = route; environment(environmentId);
      if (method === 'GET' && action === 'status') return { data: await status(environmentId) };
      if (method === 'POST' && action === 'analyze') return { status: 202, data: { run: await analyze(environmentId, body) } };
      if (method === 'GET' && id && !cancelAction) return { data: { run: clone(get(environmentId, id)) } };
      if (method === 'POST' && cancelAction) return { data: { run: cancel(environmentId, id) } };
      throw fail(405, 'edit_guidance_invalid_method', 'Use the supported image-analysis action.');
    },
    stop() { closed = true; starting?.controller.abort(); active?.controller.abort(); },
    close() { if (closing) return closing; this.stop(); closing = Promise.allSettled([starting?.promise, draining]).then(() => {}); return closing; },
  };
}
