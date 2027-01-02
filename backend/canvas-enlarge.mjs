// A video of a canvas made larger, twice or to 4K, by the app's own video enlarging: its sound stays as it was.
import { stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fail } from './app-error.mjs';
import { binding } from './canvas-jobs.mjs';
import { videoUpscaleGeometry } from './comfy-video-upscale-workflow.mjs';
import { runFfmpeg } from './director-canvas-join.mjs';

/** The ways that can make it this large, the best one first. */
const WAYS = Object.freeze({ '2x': ['relayvsr', 'rtx-vsr', 'seedvr2'], '4k': ['relayvsr', 'rtx-vsr'] });
const choice = (engine, target) => { const { engine: id, scale, ...own } = engine.defaults; return { engine: id, scale, ...(own.detail === undefined ? {} : { target, detail: own.detail }), ...(own.quality === undefined ? {} : { target, quality: own.quality, strength: own.strength }), ...(own.model === undefined ? {} : { model: own.model, vae: own.vae }) }; };

/** `upscale`: the app's video enlarging ({ catalog, prepare, process }). */
export function createCanvasEnlarging({ upscale, pollMs }) {
  /** The way a video of this size becomes larger, and how large; or why it cannot. */
  async function largerReady(board, { width, height, fps, frames, target }) {
    const { engines } = await upscale.catalog(board.environmentId), ways = WAYS[target].map(id => engines.find(row => row.id === id)), engine = ways.find(row => row?.ready);
    if (!engine) throw fail(409, ways[0]?.reason || 'No way to make a video larger is installed.', 'video_upscale_setup_required');
    const size = width && videoUpscaleGeometry({ sourceWidth: width, sourceHeight: height, fps, frames, engine: engine.id, target }); return { engine, size: size && [size.width, size.height] };
  }
  /** Makes the video at `path` larger: { path, size }. `share` hears how far it is, from 0 to 1. */
  async function larger(board, { ffmpegPath, path, width, height, fps, frames, target, signal, share }) {
    const env = board.environmentId, { engine, size } = await largerReady(board, { width, height, fps, frames, target });
    const prepared = await upscale.prepare(env, choice(engine, target)), was = await stat(path), seconds = frames / fps;
    const input = { path, width, height, duration: seconds, assertCurrent: async () => { const now = await stat(path); if (now.size !== was.size || now.mtimeMs !== was.mtimeMs) throw fail(409, 'The video changed while it was being made larger.'); } };
    // (ComfyUI takes one thing at a time here: with something else of the app in it, its end is waited for.)
    for (;;) {
      try {
        const made = await upscale.process({ environmentId: env, ...binding(board), ...(prepared.executionBinding ? { executionBinding: prepared.executionBinding } : {}), settings: prepared.settings, input, width: size[0], height: size[1], fps, scratch: dirname(path), signal, onProgress: step => { if (step.frames > 0) share(Math.min(1, (step.completedFrames || 0) / step.frames)); } });
        const output = join(dirname(path), 'larger.mp4');
        await runFfmpeg(ffmpegPath, ['-i', made.path, '-i', path, '-map', '0:v:0', '-map', '1:a:0?', '-c', 'copy', '-t', String(made.duration), '-movflags', '+faststart', output], { signal, failed: 'The sound could not be put back on the larger video.' });
        return { path: output, size: [made.width, made.height] };
      } catch (error) { if (error.code !== 'video_upscale_busy') throw error; await delay(pollMs * 2, undefined, { signal }); }
    }
  }
  return { larger, largerReady };
}
