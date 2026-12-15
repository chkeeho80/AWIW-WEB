import { lstat, open, realpath } from 'node:fs/promises';
import { openAsBlob } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { inspectVideoUpscaleCatalog, compileVideoUpscaleWorkflow, normalizeVideoUpscaleSelection, VIDEO_UPSCALE_RTX_NODE, VIDEO_UPSCALE_RTX_VIDEO_NODE, VIDEO_UPSCALE_RTX_ENGINE, videoUpscaleLimits } from './comfy-video-upscale-workflow.mjs';
import { captureComfyExecutionBinding } from './comfy-execution-binding.mjs';
import { createComfyVideoUpscaleStage } from './comfy-video-upscale-stage.mjs';
import { isComfyPromptRejection } from './comfy-transport.mjs';
import { requireEngine } from './comfy-engine-state.mjs';
import { waitForJob, jobOver, jobListingFiles } from './job-wait.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const fingerprint = stat => [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');

// AWIW Upscale Studio execution is shared with the Comfy canvas. Only this service's
// recorded clip job can be canceled; an unrelated running prompt is never interrupted.
export function createComfyVideoUpscaleService({ getEnvironment, request, check, submit, getJob, resolveOutput, cancelJob, validateExecutionBinding,
  stageInput = createComfyVideoUpscaleStage(), pollMs = 1000, timeoutMs = 7200000, cancelDrainMs = 5000 } = {}) {
  const pending = new Set(), sessions = new Map(); let closed = false, closing;
  function guard(signal) {
    if (closed) throw fail(503, 'Video upscaling is shutting down.');
    if (signal?.aborted) throw fail(499, 'Video upscaling was canceled.');
  }
  const assertSessionBinding = (id, session) => captureComfyExecutionBinding(validateExecutionBinding, id, session.executionBinding);
  async function inspect(id) {
    guard(); const environment = getEnvironment(id), connection = await check(environment);
    requireEngine(connection);
    const schemas = await request(environment, 'object_info');
    // Read the selected Comfy server, including remote installations. Host GPU
    // detection must never stand in for that server's CUDA/RTX capabilities.
    const systemStats = schemas[VIDEO_UPSCALE_RTX_NODE] ? await request(environment, 'system_stats').catch(() => null) : null;
    return { environment, schemas, systemStats };
  }
  async function catalog(id) { return inspectVideoUpscaleCatalog(await inspect(id)); }
  async function validate(id, value) {
    guard();
    const info = inspectVideoUpscaleCatalog(await inspect(id));
    try { return normalizeVideoUpscaleSelection(value, info); }
    catch (error) { if (error.code === 'video_upscale_setup_required') error.statusCode = 409; throw error; }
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
    let localStage, nativePending = false;
    try {
    const { environment, schemas, systemStats } = session;
    await idle(environment); guard(signal);
    const info = await lstat(value.inputPath), actual = await realpath(value.inputPath);
    const rtx = value.settings?.engine === VIDEO_UPSCALE_RTX_ENGINE, limit = videoUpscaleLimits(value.settings?.engine).maxStagedBytes;
    if (!info.isFile() || info.isSymbolicLink() || info.size < 1 || info.size > limit) throw fail(413, `The staged video exceeds the ${rtx ? '2 GiB' : '64 MiB'} upload budget. Select a shorter range or a smaller source video.`);
    const assertCurrent = async () => {
      const current = await lstat(value.inputPath);
      if (current.isSymbolicLink() || fingerprint(current) !== fingerprint(info) || await realpath(value.inputPath) !== actual) throw fail(409, 'The staged video clip changed.');
    };
    localStage = rtx ? await stageInput({ environment, inputPath: actual, assertSourceCurrent: assertCurrent, signal }) : null;
    const inputName = localStage?.filename.split('/').at(-1) ?? session.id + (rtx && /\.mp4$/i.test(actual) ? '.mp4' : '.mkv');
    let blob;
    if (localStage) { /* The managed local server reads its exact owned file. */ }
    else if (rtx) blob = await openAsBlob(actual, { type: inputName.endsWith('.mp4') ? 'video/mp4' : 'video/x-matroska' });
    else {
      const handle = await open(actual, 'r');
      try {
        if (fingerprint(await handle.stat()) !== fingerprint(info)) throw fail(409, 'The staged video clip changed.');
        blob = new Blob([await handle.readFile()], { type: 'video/x-matroska' });
      } finally { await handle.close(); }
    }
    await assertCurrent();
    guard(signal);
    const staged = localStage?.filename ?? 'awiw_video_upscale_inputs/' + inputName;
    const sourceVideo = { filename: staged, width: value.sourceWidth, height: value.sourceHeight, fps: value.fps, frameCount: value.frameCount };
    const prepared = compileVideoUpscaleWorkflow({ schemas, systemStats, sourceVideo,
      settings: { ...value.settings, width: value.width, height: value.height, ...(value.settings?.engine === 'rtx-vsr' ? {} : { seed: 0 }) } });
    if (!localStage) {
    const formData = new FormData();
    formData.set('image', blob, inputName);
    formData.set('type', 'input'); formData.set('subfolder', 'awiw_video_upscale_inputs'); formData.set('overwrite', 'true');
    await assertSessionBinding(id, session); guard(signal);
    const uploaded = await request(environment, 'upload/image', { method: 'POST', formData, ...(rtx ? { uploadKind: 'video-upscale' } : {}), signal });
    await assertCurrent();
    if (uploaded?.name !== inputName || uploaded.subfolder !== 'awiw_video_upscale_inputs' || uploaded.type !== 'input') throw fail(502, 'ComfyUI did not confirm the video clip upload.');
    }
    guard(signal);
    await assertSessionBinding(id, session); guard(signal);
    nativePending = true;
    const accepted = await submit(environment, { prompt: prepared.prompt, graph: prepared.graph, name: prepared.name,
      ...(session.executionBinding ? { executionBinding: session.executionBinding } : {}),
      videoUpscale: { recipeId: prepared.recipeId + '-video-upscale', settings: prepared.settings, outputNodeId: prepared.outputNodeId } });
    session.promptId = accepted.prompt_id;
    let job;
    try {
      // (Cancelling and draining this prompt on the way out is done below, so the wait itself does not cancel.)
      job = await waitForJob({ signal, intervalMs: pollMs, timeoutMs, sleep: (_ms, s) => delay(s),
        stopped: () => fail(closed ? 503 : 499, closed ? 'Video upscaling is shutting down.' : 'Video upscaling was canceled.'),
        timedOut: () => fail(408, 'This video upscale clip exceeded its time limit. Select a shorter range before retrying.'),
        done: jobOver, settling: jobListingFiles, settleReads: Infinity,
        read: async () => {
          guard(signal); await assertSessionBinding(id, session); guard(signal);
          const current = await getJob(id, session.promptId);
          if (jobOver(current)) nativePending = false;
          const node = current.progress?.node;
          if (prepared.prompt[node?.id]?.class_type === VIDEO_UPSCALE_RTX_VIDEO_NODE && Number.isFinite(node.value) && Number.isFinite(node.max) && node.max > 0)
            await value.onProgress?.({ completedFrames: Math.min(value.frameCount, Math.round(value.frameCount * node.value / node.max)) });
          else if (Number.isFinite(current.progress?.completed) && Number.isFinite(current.progress?.total) && current.progress.total > 0)
            await value.onProgress?.({ completedFrames: Math.min(value.frameCount, Math.round(value.frameCount * current.progress.completed / current.progress.total)) });
          return current;
        } });
      if (job.status !== 'complete') throw fail(422, typeof job.error === 'string' ? job.error : job.error?.message || 'The native video upscale clip failed.');
      const index = (job.files || []).findIndex(file => String(file.nodeId) === String(prepared.outputNodeId) && file.type === 'temp' && /^ComfyUI_temp_video_[A-Za-z0-9_]+\.mp4$/i.test(file.filename || ''));
      if (index < 0) throw fail(502, 'ComfyUI did not return the processed video clip.');
      await assertSessionBinding(id, session); guard(signal);
      return await resolveOutput(id, session.promptId, index);
    } catch (error) {
      // Do not let the next clip overwrite a file still being read by a native job.
      if (session.promptId && nativePending) {
        try {
          await assertSessionBinding(id, session); await cancelJob(id, session.promptId);
          // Cancellation acknowledgement is not decoder termination. Keep the
          // private input until this exact prompt is observed terminal.
          const deadline = Date.now() + cancelDrainMs;
          do {
            await assertSessionBinding(id, session);
            const current = await getJob(id, session.promptId);
            if (['complete', 'failed', 'canceled', 'interrupted'].includes(current.status)) { nativePending = false; break; }
            await new Promise(resolve => setTimeout(resolve, Math.min(100, Math.max(1, deadline - Date.now()))));
          } while (Date.now() < deadline);
        } catch { /* Unconfirmed native work retains its exact private input. */ }
      }
      throw error;
    } finally { session.promptId = null; }
    } catch (error) {
      if (isComfyPromptRejection(error)) nativePending = false;
      if (localStage && nativePending) error.message += ' The temporary input was retained because native termination could not be verified.';
      throw error;
    } finally { if (!nativePending) await localStage?.dispose(); }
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
