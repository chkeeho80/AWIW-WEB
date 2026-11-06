import { lstat, open, realpath } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { inspectVideoUpscaleCatalog, compileVideoUpscaleWorkflow, VIDEO_UPSCALE_LIMITS } from './comfy-video-upscale-workflow.mjs';
import { withComposerHint } from './comfy-composer-hints.mjs';
import { captureComfyExecutionBinding } from './comfy-execution-binding.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const fingerprint = stat => [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const MAX_UPLOAD = VIDEO_UPSCALE_LIMITS.maxStagedBytes;

// AWIW Upscale Studio execution is shared with the Comfy canvas. Only this service's
// recorded clip job can be canceled; an unrelated running prompt is never interrupted.
export function createComfyVideoUpscaleService({ getEnvironment, request, check, submit, getJob, resolveOutput, cancelJob, validateExecutionBinding, pollMs = 1000, timeoutMs = 1200000 } = {}) {
  const pending = new Set(), sessions = new Map(); let closed = false, closing;
  function guard(signal) {
    if (closed) throw fail(503, 'Video upscaling is shutting down.');
    if (signal?.aborted) throw fail(499, 'Video upscaling was canceled.');
  }
  const assertSessionBinding = (id, session) => captureComfyExecutionBinding(validateExecutionBinding, id, session.executionBinding);
  async function inspect(id) {
    guard(); const environment = getEnvironment(id), connection = await check(environment);
    if (connection.connection !== 'connected') throw withComposerHint(fail(409, 'Start the selected ComfyUI environment before AI upscaling.'), { reasonCode: 'videoUpscaleEnvironment' });
    return { environment, schemas: await request(environment, 'object_info') };
  }
  async function catalog(id) { return inspectVideoUpscaleCatalog(await inspect(id)); }
  async function validate(id, value) {
    guard();
    if (!plain(value) || Object.keys(value).some(key => !['engine', 'model', 'vae', 'scale'].includes(key)) || value.engine !== 'seedvr2' || value.scale !== 2) throw fail(400, 'Choose SeedVR2 with 2× upscaling.');
    const { schemas } = await inspect(id), info = inspectVideoUpscaleCatalog({ schemas });
    const engine = info.engines?.find(item => item.id === value.engine);
    if (!engine?.ready) throw withComposerHint(fail(409, 'AWIW Upscale Studio video support, native SeedVR2 nodes and compatible model files must be installed before upscaling.'), engine);
    if (!engine.models.includes(value.model) || !engine.vaes.includes(value.vae)) throw withComposerHint(fail(400, 'Choose installed SeedVR2 model and VAE files.'), { reasonCode: 'videoUpscaleSelectFiles' });
    return structuredClone(value);
  }
  async function idle(environment) {
    const queue = await request(environment, 'queue');
    if (!Array.isArray(queue.queue_running) || !Array.isArray(queue.queue_pending)) throw fail(502, 'ComfyUI did not confirm its queue state.');
    if (queue.queue_running.length || queue.queue_pending.length) throw fail(409, 'Wait for the current ComfyUI queue to finish before AI upscaling.');
  }
  function delay(signal) {
    guard(signal);
    return new Promise((resolve, reject) => {
      const abort = () => { clearTimeout(timer); reject(fail(closed ? 503 : 499, closed ? 'Video upscaling is shutting down.' : 'Video upscaling was canceled.')); };
      const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, pollMs);
      signal?.addEventListener('abort', abort, { once: true });
    });
  }
  async function window(id, value) {
    guard(value.signal); const session = sessions.get(id);
    if (!session) throw fail(409, 'Begin a video upscale session before processing frames.');
    const signal = value.signal ? AbortSignal.any([session.controller.signal, value.signal]) : session.controller.signal;
    const { environment, schemas, inputName } = session;
    await idle(environment); guard(signal);
    const info = await lstat(value.inputPath), actual = await realpath(value.inputPath);
    if (!info.isFile() || info.isSymbolicLink() || info.size < 1 || info.size > MAX_UPLOAD) throw fail(413, 'The lossless video selection exceeds the 64 MiB upload budget. Select a shorter range or a smaller source video.');
    const handle = await open(actual, 'r'); let bytes;
    try {
      if (fingerprint(await handle.stat()) !== fingerprint(info)) throw fail(409, 'The staged video clip changed.');
      bytes = await handle.readFile();
    } finally { await handle.close(); }
    guard(signal);
    const staged = 'awiw_video_upscale_inputs/' + inputName;
    const sourceVideo = { filename: staged, width: value.sourceWidth, height: value.sourceHeight, fps: value.fps, frameCount: value.frameCount };
    const prepared = compileVideoUpscaleWorkflow({ schemas, sourceVideo, settings: { ...value.settings, width: value.width, height: value.height, seed: 0 }, filenamePrefix: 'AWIW/Video/Upscale/' + session.id });
    const formData = new FormData();
    formData.set('image', new Blob([bytes], { type: 'video/x-matroska' }), inputName);
    formData.set('type', 'input'); formData.set('subfolder', 'awiw_video_upscale_inputs'); formData.set('overwrite', 'true');
    await assertSessionBinding(id, session); guard(signal);
    const uploaded = await request(environment, 'upload/image', { method: 'POST', formData });
    if (uploaded?.name !== inputName || uploaded.subfolder !== 'awiw_video_upscale_inputs' || uploaded.type !== 'input') throw fail(502, 'ComfyUI did not confirm the video clip upload.');
    guard(signal);
    await assertSessionBinding(id, session); guard(signal);
    const accepted = await submit(environment, { prompt: prepared.prompt, graph: prepared.graph, name: prepared.name,
      ...(session.executionBinding ? { executionBinding: session.executionBinding } : {}),
      videoUpscale: { recipeId: 'seedvr2-video-upscale', settings: prepared.settings, outputNodeId: prepared.outputNodeId } });
    session.promptId = accepted.prompt_id;
    const started = Date.now(); let job;
    try {
      for (;;) {
        guard(signal);
        if (Date.now() - started > timeoutMs) throw fail(408, 'This video upscale clip exceeded its time limit. Select a shorter range before retrying.');
        await assertSessionBinding(id, session); guard(signal);
        job = await getJob(id, session.promptId);
        if (job.status === 'complete' && job.outputsFinalized !== false) break;
        if (['failed', 'canceled', 'interrupted'].includes(job.status)) throw fail(422, typeof job.error === 'string' ? job.error : job.error?.message || 'The native video upscale clip failed.');
        await delay(signal);
      }
      const index = (job.files || []).findIndex(file => String(file.nodeId) === String(prepared.outputNodeId) && file.type === 'temp' && /^ComfyUI_temp_video_[A-Za-z0-9_]+\.mp4$/i.test(file.filename || ''));
      if (index < 0) throw fail(502, 'ComfyUI did not return the processed video clip.');
      await assertSessionBinding(id, session); guard(signal);
      return await resolveOutput(id, session.promptId, index);
    } catch (error) {
      // Do not let the next clip overwrite a file still being read by a native job.
      if (session.promptId && !['complete', 'failed', 'canceled'].includes(job?.status)) {
        await assertSessionBinding(id, session).then(() => cancelJob(id, session.promptId)).catch(() => {});
      }
      throw error;
    } finally { session.promptId = null; }
  }
  async function run(id, operation, signal, { executionBinding } = {}) {
    guard(signal); if (sessions.has(id)) throw fail(409, 'Another AI video upscale is already active in this environment.');
    // Reserve before the first asynchronous inspection, including across projects.
    const controller = new AbortController(), abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true }); if (signal?.aborted) controller.abort();
    const session = { id: randomUUID(), promptId: null, controller }; sessions.set(id, session);
    const promise = (async () => {
      try {
        session.executionBinding = await captureComfyExecutionBinding(validateExecutionBinding, id, executionBinding);
        guard(controller.signal);
        Object.assign(session, await inspect(id), { inputName: session.id + '.mkv' });
        await assertSessionBinding(id, session); guard(controller.signal);
        await idle(session.environment); guard(controller.signal);
        return await operation(controller.signal);
      } finally { signal?.removeEventListener('abort', abort); sessions.delete(id); }
    })();
    pending.add(promise);
    try { return await promise; } finally { pending.delete(promise); }
  }
  return { catalog, validate, run, processWindow: window, busy: id => id ? sessions.has(id) : sessions.size > 0,
    async handle({ method, path }) {
      const match = path.match(/^\/api\/comfy\/environments\/([^/]+)\/video\/upscale\/catalog$/);
      if (!match) return null;
      if (method !== 'GET') throw fail(405, 'Use GET to inspect video upscale support.');
      return { data: await catalog(match[1]) };
    },
    close() { if (closing) return closing; closed = true; for (const session of sessions.values()) session.controller.abort(fail(503, 'Video upscaling is shutting down.')); return closing = Promise.allSettled([...pending]); },
  };
}
