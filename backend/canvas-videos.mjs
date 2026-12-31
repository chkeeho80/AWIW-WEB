// The videos of a canvas: what goes into them, and their making.
import { randomUUID } from 'node:crypto';
import { fail } from './app-error.mjs';
import { binding, fileIndex, mark, sourceId } from './canvas-jobs.mjs';
import { ID, words } from './canvas-layout.mjs';
import { fitShape } from './canvas-pictures.mjs';
import { runFfmpeg } from './director-canvas-join.mjs';

export function createCanvasVideos({ owned, files, jobs, sounds, videoSource, videoGenerate, videoJob, motion, readAsset }) {
  const { bytesOf, dataUrl, factsOf, fromVideo, keepFile, sizeOf } = files, { once, stopPrompt, wait } = jobs, { ownVoiceFor, stretchFor } = sounds;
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
    const env = board.environmentId, started = await videoGenerate(env, { settings, ...binding(board) }), promptId = started?.prompt_id || started?.job?.promptId; if (!ID.test(promptId || '')) throw fail(502, 'The video could not be started.'); mark(job, promptId);
    const done = await wait(() => videoJob(env, promptId), null, job.controller.signal, 45 * 60000, () => stopPrompt(env, promptId)), index = fileIndex(done, /\.(mp4|webm|mov)$/i);
    if (index < 0) throw fail(409, 'The engine finished without a video.'); return { promptId, index };
  }
  /** Moves a picture's person as a video does, or puts a person into a video. The finished video is kept with the canvas. */
  async function motionByHand(board, plan, job) {
    if (!motion) throw fail(503, 'Motion is not available in this app.');
    const env = board.environmentId, title = words(board.nodes.find(node => node.id === job.nodeId)?.title || 'Motion', 80), video = plan.video.item;
    const baseSourceId = await forVideo(board, plan.picture.item), referenceSourceId = await once(`motion:${env}:${video.key}`, async () => sourceId(await videoSource(env, { ...(video.assetId ? { assetId: video.assetId } : { dataUrl: await dataUrl(board, video), name: 'Canvas video' }), mediaType: 'video', purpose: 'motion' })));
    const { id } = await motion.start(env, { ...plan.body, baseSourceId, referenceSourceId, title, requestId: 'canvas-' + randomUUID() }); let state = null;
    const read = async () => { state = await motion.job(env, id); return { status: { done: 'complete', failed: 'failed', stopped: 'canceled' }[state.status] || 'running', error: state.error, progress: state.steps }; };
    await wait(read, { status: 'running' }, job.controller.signal, 90 * 60000, () => motion.stop(env, id).catch(() => {}));
    const saved = await keepFile(board.id, await motion.file(env, id), 'video/mp4', title + '.mp4'), item = { kind: 'video', fileId: saved.fileId, key: saved.fileId }, facts = await factsOf(owned(board.id), item);
    return { fileId: saved.fileId, ...(facts || {}), ...(state.result?.assetId ? { assetId: state.result.assetId } : {}) };
  }
  return { handToVideo, videoByHand, motionByHand };
}
