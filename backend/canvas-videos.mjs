// The videos of a canvas: room for the model that makes them, what goes into them, and their making.
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { fail } from './app-error.mjs';
import { binding, fileIndex, mark, sourceId } from './canvas-jobs.mjs';
import { ID, words } from './canvas-layout.mjs';
import { fitShape } from './canvas-pictures.mjs';
import { runFfmpeg } from './director-canvas-join.mjs';

// The video model each place ran last: a larger one after another kind of model is given room first.
const VIDEO_LAST_MODEL = new Map();

export function createCanvasVideos({ owned, files, jobs, sounds, pollMs, videoSource, videoGenerate, videoJob, motion, memoryOf, releaseMemory, restartComfy, readAsset }) {
  const { bytesOf, dataUrl, factsOf, fromVideo, keepFile, sizeOf } = files, { doing, once, stopPrompt, wait } = jobs, { ownVoiceFor, stretchFor } = sounds;
  // The video model stretches a start picture to the video's shape: a 2:3 portrait started a 3:4 video with the face a tenth
  // shorter and wider — another face. So a picture of another shape is first cut to the video's shape (keeping what draws the
  // eye, the face), never squeezed.
  const forVideoShaped = async (board, item, [width, height]) => { if (item.kind !== 'image') return forVideo(board, item);
    const size = item.size || await sizeOf(board, item).catch(() => null);
    if (Array.isArray(size) && Math.abs(size[0] / size[1] - width / height) <= 0.02 * (width / height)) return forVideo(board, item);
    const bytes = await (item.assetId ? readAsset(item.assetId) : bytesOf(board, item)).catch(() => null), shaped = Buffer.isBuffer(bytes) ? await fitShape(bytes, width, height).catch(() => null) : null;
    if (!shaped) return forVideo(board, item);
    return once(`video:${board.environmentId}:${item.key}:${width}x${height}`, async () => sourceId(await videoSource(board.environmentId, { dataUrl: 'data:image/png;base64,' + shaped.toString('base64'), mediaType: 'image', name: 'Canvas start picture.png' }))); };
  const forVideo = (board, item) => once(`video:${board.environmentId}:${item.key}`, async () => sourceId(await videoSource(board.environmentId, item.assetId ? { assetId: item.assetId, ...(item.kind === 'video' || item.kind === 'audio' ? { mediaType: item.kind } : {}) }
    : item.frame || item.fileId || item.kind === 'audio' ? { dataUrl: await dataUrl(board, item), mediaType: item.kind, name: item.fileId && board.files[item.fileId].name || 'Canvas ' + item.kind } : { promptId: item.promptId, fileIndex: item.index })));
  // Free RAM before a video model is loaded (GB), and a restart of ComfyUI when it is short of CANVAS_VIDEO_RAM_GB.
  // A freshly started ComfyUI had 41.7–44.4GB free on a 61.6GB PC; the video model needs about 36GB (its text encoder and model)
  // while it loads, and at 30GB a ComfyUI that had drawn pictures for an hour crashed loading it. After pictures or sounds were made
  // there, it is restarted whatever the RAM says.
  const CANVAS_VIDEO_RAM_GB = 40;
  // Going on with the video model that is still loaded skips the clearing above — but not blindly. Between videos ComfyUI holds the
  // text encoder and the video model in RAM: about 11 GB of 64 stays free after videos up to 10 s, but after 15 s videos (362 frames,
  // 18 GB of the model pushed to RAM) the next one began with 7.8, 6 and 3.5 GB free (2026-12-13), the day the computer froze once.
  // With less free than this, the model is let go and the video begins as after another model; short videos still go on as they are.
  const CANVAS_KEPT_RAM_GB = 8;
  // A video longer than this is never begun on the model still loaded: a 15 s video begun that way with 9.1 GB free took the
  // computer down to 0.4 GB while it was made (it pulls 18 GB of the model into RAM); begun fresh, the same video kept 7.7–9.3 GB.
  const CANVAS_KEPT_MAX_SECONDS = 10;
  // Environments whose ComfyUI has run a picture or sound model since its last video: the video model is loaded only after a restart.
  const OTHER_MODELS = new Set();
  // Environments whose last video finished as it should: its model is still loaded there. (Emptied when the app starts: what ComfyUI
  // holds then is not known.)
  const VIDEO_KEPT = new Set();
  async function roomForVideo(env) { if (typeof memoryOf !== 'function') return null;
    const gb = value => Number.isFinite(value) ? Math.round(value / 2 ** 30 * 10) / 10 : null, before = gb((await memoryOf(env).catch(() => null))?.ramFree);
    const other = OTHER_MODELS.has(env), seen = before === null ? {} : { ramFreeGB: before }, also = other ? { afterOtherModels: true } : {};
    if ((before === null || before >= CANVAS_VIDEO_RAM_GB) && !other || typeof restartComfy !== 'function') return before === null && !other ? null : { ...seen, ...also };
    const tried = await Promise.resolve(restartComfy(env)).catch(error => ({ restarted: false, reason: 'restart failed: ' + String(error?.message || error).slice(0, 160) }));
    const restarted = tried === true || tried?.restarted === true, why = restarted ? null : (typeof tried?.reason === 'string' ? tried.reason : 'restart not done');
    const after = restarted ? gb((await memoryOf(env).catch(() => null))?.ramFree) : null;
    if (restarted) OTHER_MODELS.delete(env);
    return { ...seen, ...also, restarted, ...(why ? { notRestarted: why } : {}), ...(after !== null ? { ramFreeAfterGB: after } : {}) }; }
  /** Makes room for a video model before it is loaded, or goes on with the one that still is. */
  async function readyForVideo(env, loadedAs, seconds, begins = null) {
    const sameModel = VIDEO_LAST_MODEL.get(env) === loadedAs && !OTHER_MODELS.has(env) && VIDEO_KEPT.has(env), tooLong = sameModel && seconds > CANVAS_KEPT_MAX_SECONDS, keepable = sameModel && !tooLong;
    const ramNow = keepable && typeof memoryOf === 'function' ? await memoryOf(env).then(now => Number.isFinite(now?.ramFree) ? now.ramFree / 2 ** 30 : null, () => null) : null;
    const kept = keepable && !(ramNow !== null && ramNow < CANVAS_KEPT_RAM_GB), shortOfRam = keepable && !kept;
    if (!kept) await begins?.();
    if (!kept && typeof releaseMemory === 'function') { await Promise.resolve(releaseMemory(env, 'room for the video model')).catch(() => {}); if (VIDEO_LAST_MODEL.get(env) && VIDEO_LAST_MODEL.get(env) !== loadedAs) { await delay(Math.min(3000, pollMs * 2)); await Promise.resolve(releaseMemory(env, 'room for the video model')).catch(() => {}); } }
    // Freed in-process, the RAM did not always come back: loading the video model then crashed ComfyUI (access violation,
    // 0xC0000005). With less free RAM than a video model needs, ComfyUI is restarted first; what was free is noted on the take.
    const memory = kept ? { kept: true, ...(ramNow !== null ? { ramFreeGB: Math.round(ramNow * 10) / 10 } : {}) } : { ...(shortOfRam ? { letGoForRam: true, ramFreeBeforeGB: Math.round(ramNow * 10) / 10 } : {}), ...(tooLong ? { letGoForLength: true } : {}), ...(await roomForVideo(env) || {}) }; VIDEO_LAST_MODEL.set(env, loadedAs); VIDEO_KEPT.delete(env);
    return Object.keys(memory).length ? memory : null;
  }
  /** What a card made by hand puts into a video, handed to the video engine: a picture cut to the video's shape when it begins or
   * ends it, a video without its sound and only the stretch that is used, a stretch of a sound. */
  async function handToVideo(board, kind, item, { size, use, from, to }) {
    if (kind === 'picture') return size ? forVideoShaped(board, item, size) : forVideo(board, item);
    if (item.ownVoice) return ownVoiceFor(board.environmentId, item);
    const facts = await factsOf(board, item), begin = from ?? (use && facts ? use[0] / facts.fps : 0), end = to ?? (use && facts ? use[1] / facts.fps : facts?.seconds);
    // (Of a video only its sound goes in.)
    if (kind === 'sound' && item.kind === 'video') return once(`voice-of:${board.environmentId}:${item.key}:${begin}:${end}`, async () => { const { bytes } = await fromVideo(board, item, 'voice.wav', (ffmpeg, input, output) => runFfmpeg(ffmpeg, ['-ss', String(begin), '-i', input, '-t', String(Math.min((end || begin + 15) - begin, 15)), '-map', '0:a:0', '-vn', '-ac', '1', '-ar', '48000', output]).catch(() => { throw fail(409, 'The video wired in for its voice has no sound.', 'canvas_no_sound'); }));
      return sourceId(await videoSource(board.environmentId, { dataUrl: 'data:audio/wav;base64,' + bytes.toString('base64'), mediaType: 'audio', name: 'Voice of a video.wav' })); });
    // (The engine listens to fifteen seconds of a sound; how a voice sounds is heard well before that.)
    if (kind !== 'video') return stretchFor(board, item, begin, Math.min(end || begin + 15, begin + 15));
    return once(`moves:${board.environmentId}:${item.key}:${begin}:${end}`, async () => { const { bytes } = await fromVideo(board, item, 'moves.mp4', (ffmpeg, input, output) => runFfmpeg(ffmpeg, ['-ss', String(begin), '-i', input, ...(end ? ['-t', String(end - begin)] : []), '-an', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', output]));
      return sourceId(await videoSource(board.environmentId, { dataUrl: 'data:video/mp4;base64,' + bytes.toString('base64'), mediaType: 'video', name: 'Canvas movement.mp4' })); });
  }
  async function videoByHand(board, settings, plan, job) {
    const env = board.environmentId, memory = await readyForVideo(env, plan.loadedAs, plan.frames / plan.fps, () => doing(board.id, job.nodeId, 'room')); await doing(board.id, job.nodeId, '');
    try { const started = await videoGenerate(env, { settings, ...binding(board) }), promptId = started?.prompt_id || started?.job?.promptId; if (!ID.test(promptId || '')) throw fail(502, 'The video could not be started.'); mark(job, promptId);
      let done = await wait(() => videoJob(env, promptId), null, job.controller.signal, 45 * 60000, () => stopPrompt(env, promptId)), index = fileIndex(done, /\.(mp4|webm|mov)$/i);
      if (index < 0) throw fail(409, 'The engine finished without a video.'); VIDEO_KEPT.add(env); return { promptId, index }; }
    catch (error) { if (memory && error && typeof error === 'object') error.memory = memory; throw error; }
  }
  /** Moves a picture's person as a video does, or puts a person into a video. The finished video is kept with the canvas. */
  async function motionByHand(board, plan, job) {
    if (!motion) throw fail(503, 'Motion is not available in this app.');
    const env = board.environmentId, title = words(board.nodes.find(node => node.id === job.nodeId)?.title || 'Motion', 80), video = plan.video.item;
    const baseSourceId = await forVideo(board, plan.picture.item), referenceSourceId = await once(`motion:${env}:${video.key}`, async () => sourceId(await videoSource(env, { ...(video.assetId ? { assetId: video.assetId } : { dataUrl: await dataUrl(board, video), name: 'Canvas video' }), mediaType: 'video', purpose: 'motion' })));
    OTHER_MODELS.add(env); const { id } = await motion.start(env, { ...plan.body, baseSourceId, referenceSourceId, title, requestId: 'canvas-' + randomUUID() }); let state = null;
    const read = async () => { state = await motion.job(env, id); return { status: { done: 'complete', failed: 'failed', stopped: 'canceled' }[state.status] || 'running', error: state.error, progress: state.steps }; };
    await wait(read, { status: 'running' }, job.controller.signal, 90 * 60000, () => motion.stop(env, id).catch(() => {}));
    const saved = await keepFile(board.id, await motion.file(env, id), 'video/mp4', title + '.mp4'), item = { kind: 'video', fileId: saved.fileId, key: saved.fileId }, facts = await factsOf(owned(board.id), item);
    return { fileId: saved.fileId, ...(facts || {}), ...(state.result?.assetId ? { assetId: state.result.assetId } : {}) };
  }
  /** A picture or a sound was made there: the next video begins with room made for its model. */
  const otherModels = env => OTHER_MODELS.add(env);
  return { handToVideo, videoByHand, motionByHand, otherModels };
}
