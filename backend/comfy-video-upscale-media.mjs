import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const stamp = stat => [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
const rate = value => { const [a, b = 1] = String(value || 0).split('/').map(Number); return a / b; };
const positive = value => Number.isFinite(value) && value > 0;
export const VIDEO_UPSCALE_MEDIA_LIMITS = Object.freeze({ windowFrames: 9, inputPixels: 4194304, outputPixels: 2097152, outputSide: 2048, duration: 3600, fps: 60 });
function tool(name) {
  if (process.env[`AWIW_${name.toUpperCase()}_PATH`]) return process.env[`AWIW_${name.toUpperCase()}_PATH`];
  const value = require(name === 'ffmpeg' ? 'ffmpeg-static' : '@ffprobe-installer/ffprobe');
  return typeof value === 'string' ? value : value.path;
}
const inputOptions = ['-max_alloc', '268435456', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,matroska,webm,avi'];

// The timeline service owns durable exports and original audio. This hook owns
// only a bounded silent video pipeline inside that service's private scratch.
export function createVideoUpscaleMedia({ processWindow, ffmpegPath = tool('ffmpeg'), ffprobePath = tool('ffprobe'), spawnProcess = spawn,
  processTimeoutMs = 600000, maxScratchBytes = 16 * 1024 ** 3, freeReserveBytes = 256 * 1024 ** 2,
  readFreeBytes = async directory => { const stat = await fs.statfs(directory); return Number(stat.bavail) * Number(stat.bsize); } } = {}) {
  if (typeof processWindow !== 'function') throw fail(500, 'Video upscaling requires a native window processor.');
  const pending = new Set(); let closed = false, closing;
  const canceled = () => fail(closed ? 503 : 499, closed ? 'Video upscaling is shutting down.' : 'Video upscaling was canceled.');
  const check = signal => { if (closed || signal?.aborted) throw canceled(); };
  function execute(binary, args, signal, limit = 2 * 1024 * 1024) {
    check(signal);
    return new Promise((resolve, reject) => {
      let child, finished = false, failure, size = 0, errorSize = 0;
      const chunks = [], errors = [];
      const finish = (error, output) => { if (finished) return; finished = true; clearTimeout(timer); signal.removeEventListener('abort', abort); error ? reject(error) : resolve(output); };
      const stop = error => { failure ||= error; child?.kill('SIGKILL'); };
      const abort = () => stop(canceled());
      const timer = setTimeout(() => stop(fail(408, 'Video upscale media processing exceeded its time limit.')), processTimeoutMs);
      signal.addEventListener('abort', abort, { once: true });
      try { child = spawnProcess(binary, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (error) { finish(error); return; }
      child.stdout.on('data', data => { size += data.length; if (size > limit) stop(fail(413, 'Video metadata exceeded its limit.')); else chunks.push(data); });
      child.stderr.on('data', data => { if (errorSize >= 8192) return; const part = data.subarray(0, 8192 - errorSize); errors.push(part); errorSize += part.length; });
      child.on('error', error => finish(error.code === 'ENOENT' ? fail(503, 'FFmpeg or FFprobe is unavailable.') : error));
      child.on('close', code => {
        if (failure) return finish(failure);
        if (code !== 0) return finish(fail(422, 'Video upscale media could not be processed. ' + Buffer.concat(errors).toString('utf8').trim().slice(-1200)));
        finish(null, Buffer.concat(chunks));
      });
    });
  }
  async function file(filename, signal, maxBytes = 32 * 1024 ** 3, assertCurrent) {
    check(signal);
    if (typeof filename !== 'string' || !path.isAbsolute(filename)) throw fail(409, 'The upscale video is not available as a local file.');
    const info = await fs.lstat(filename);
    if (!info.isFile() || info.isSymbolicLink() || info.size < 1 || info.size > maxBytes) throw fail(413, 'The upscale video file is unavailable or exceeds its limit.');
    const real = await fs.realpath(filename), original = stamp(info);
    const current = async () => {
      check(signal); await assertCurrent?.();
      const next = await fs.lstat(filename);
      if (!next.isFile() || next.isSymbolicLink() || stamp(next) !== original || await fs.realpath(filename) !== real) throw fail(409, 'The video changed during upscaling.');
    };
    await current(); return { path: real, size: info.size, assertCurrent: current };
  }
  async function inspect(filename, signal) {
    const bytes = await execute(ffprobePath, ['-v', 'error', ...inputOptions, '-count_frames', '-show_entries', 'stream=codec_type,width,height,avg_frame_rate,nb_read_frames,duration:format=duration', '-of', 'json', filename], signal);
    let data; try { data = JSON.parse(bytes.toString('utf8')); } catch { throw fail(422, 'The upscale video metadata could not be read.'); }
    const video = data.streams?.find(item => item.codec_type === 'video');
    if (!video) throw fail(422, 'The upscale processor returned no video stream.');
    return { width: Number(video.width), height: Number(video.height), fps: rate(video.avg_frame_rate), frames: Number(video.nb_read_frames), duration: Number(video.duration || data.format?.duration), hasAudio: data.streams.some(item => item.codec_type === 'audio') };
  }
  function requireShape(actual, expected, description) {
    if (actual.width !== expected.width || actual.height !== expected.height || actual.frames !== expected.frames || !positive(actual.fps) || Math.abs(actual.fps - expected.fps) > .0001
      || !positive(actual.duration) || Math.abs(actual.duration - expected.frames / expected.fps) > Math.max(.02, 1 / expected.fps)) {
      throw fail(422, `${description} must preserve the expected dimensions, frame count and FPS.`);
    }
  }
  async function runClip({ environmentId, input, width, height, fps, scratch, index = 0, settings, signal, onProgress = () => {} } = {}) {
    check(signal);
    if (!input || !Number.isInteger(input.width) || !Number.isInteger(input.height) || input.width < 2 || input.height < 2 || input.width * input.height > VIDEO_UPSCALE_MEDIA_LIMITS.inputPixels
      || !positive(input.duration) || !positive(fps) || fps > VIDEO_UPSCALE_MEDIA_LIMITS.fps || !Number.isInteger(width) || !Number.isInteger(height)
      || width < 4 || height < 4 || width % 2 || height % 2 || width > VIDEO_UPSCALE_MEDIA_LIMITS.outputSide || height > VIDEO_UPSCALE_MEDIA_LIMITS.outputSide || width * height > VIDEO_UPSCALE_MEDIA_LIMITS.outputPixels
      || !Number.isSafeInteger(index) || index < 0 || index > 95 || settings?.scale !== 2 || typeof environmentId !== 'string' || !environmentId) {
      throw fail(400, 'Choose a supported 2× video upscale size, FPS and clip.');
    }
    const start = input.trimStart ?? 0, end = input.trimEnd ?? input.duration;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > input.duration + .1 || end - start > VIDEO_UPSCALE_MEDIA_LIMITS.duration) throw fail(400, 'Choose a nonempty upscale trim inside the source video.');
    const frames = Math.max(1, Math.round((Math.min(end, input.duration) - start) * fps)), duration = frames / fps;
    const fit = Math.min(1, width / (input.width * 2), height / (input.height * 2));
    const sourceWidth = Math.max(2, Math.floor(input.width * fit / 2) * 2), sourceHeight = Math.max(2, Math.floor(input.height * fit / 2) * 2);
    const targetWidth = sourceWidth * 2, targetHeight = sourceHeight * 2;
    // A raw-pixel upper estimate bounds both lossless normalization and all
    // encoded windows before creating scratch or invoking a GPU processor.
    const normalizedBudget = sourceWidth * sourceHeight * 4 * frames + 16 * 1024 ** 2;
    const outputBudget = targetWidth * targetHeight * 4 * frames + 16 * 1024 ** 2;
    const windowBudget = sourceWidth * sourceHeight * 4 * VIDEO_UPSCALE_MEDIA_LIMITS.windowFrames + 16 * 1024 ** 2;
    const required = normalizedBudget + outputBudget * 2 + windowBudget;
    if (!Number.isSafeInteger(required) || required > maxScratchBytes) throw fail(413, 'The upscale clip exceeds the bounded scratch disk budget. Shorten it or choose a smaller size.');
    if (typeof scratch !== 'string' || !path.isAbsolute(scratch)) throw fail(403, 'Video upscale scratch must be a private directory.');
    const rootInfo = await fs.lstat(scratch), root = await fs.realpath(scratch);
    if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink() || root !== path.resolve(scratch)) throw fail(403, 'Video upscale scratch storage moved.');
    const free = await readFreeBytes(root);
    if (!Number.isFinite(free) || free < required + freeReserveBytes) throw fail(507, 'There is not enough free disk space for the upscale clip.');
    const own = signal;
    const folder = path.join(root, `upscale-clip-${String(index).padStart(4, '0')}`);
    const guard = async () => {
      const info = await fs.lstat(scratch);
      if (!info.isDirectory() || info.isSymbolicLink() || await fs.realpath(scratch) !== root || path.dirname(folder) !== root) throw fail(403, 'Video upscale scratch storage moved.');
      const child = await fs.lstat(folder);
      if (!child.isDirectory() || child.isSymbolicLink() || await fs.realpath(folder) !== folder) throw fail(403, 'Video upscale clip scratch storage moved.');
    };
    let made = false, completed = false;
    const work = (async () => {
      try {
        check(own); await fs.mkdir(folder); made = true; await guard();
        const original = await file(input.path, own, undefined, input.assertCurrent);
        const normalized = path.join(folder, 'normalized.mkv'), extracted = path.join(folder, 'window.mkv'), output = path.join(folder, 'processed.mp4');
        await onProgress({ stage: 'normalizing', clipIndex: index, frames, completedFrames: 0 });
        await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '2', '-i', original.path, '-ss', String(start), '-t', String(Math.min(end, input.duration) - start), '-map', '0:v:0', '-an', '-sn', '-dn', '-map_metadata', '-1', '-vf', `scale=${sourceWidth}:${sourceHeight},setsar=1,fps=${fps},tpad=stop_mode=clone:stop_duration=${1 / fps}`, '-frames:v', String(frames), '-c:v', 'ffv1', '-level', '3', '-pix_fmt', 'yuv420p', '-threads', '2', '-fs', String(normalizedBudget), '-n', normalized], own);
        await original.assertCurrent();
        requireShape(await inspect(normalized, own), { width: sourceWidth, height: sourceHeight, fps, frames }, 'The normalized source');
        const manifest = [], encodedFiles = []; let completedFrames = 0;
        for (let window = 0; completedFrames < frames; window++) {
          check(own); await guard(); await original.assertCurrent();
          const frameCount = Math.min(VIDEO_UPSCALE_MEDIA_LIMITS.windowFrames, frames - completedFrames);
          // The normalized CFR source makes windows contiguous even when the
          // original source had fractional trims or a different frame rate.
          await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '2', '-ss', String(completedFrames / fps), '-i', normalized, '-map', '0:v:0', '-an', '-sn', '-dn', '-map_metadata', '-1', '-frames:v', String(frameCount), '-c:v', 'ffv1', '-level', '3', '-pix_fmt', 'yuv420p', '-threads', '2', '-fs', String(windowBudget), '-n', extracted], own);
          requireShape(await inspect(extracted, own), { width: sourceWidth, height: sourceHeight, fps, frames: frameCount }, 'The native upscale window');
          await onProgress({ stage: 'upscaling', clipIndex: index, index: window, frames, completedFrames, frameCount });
          const name = `encoded-${String(window).padStart(5, '0')}.mp4`, encoded = path.join(folder, name);
          let result;
          try {
            result = await processWindow(environmentId, { inputPath: extracted, width: targetWidth, height: targetHeight, sourceWidth, sourceHeight, frameCount, fps, settings: { ...settings }, index: window, clipIndex: index, signal: own });
            check(own); await guard(); await original.assertCurrent();
            const processed = await file(result?.path, own, targetWidth * targetHeight * 4 * frameCount + 16 * 1024 ** 2, result?.assertCurrent);
            requireShape(await inspect(processed.path, own), { width: targetWidth, height: targetHeight, fps, frames: frameCount }, 'The native upscale result');
            await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '2', '-i', processed.path, '-map', '0:v:0', '-an', '-sn', '-dn', '-map_metadata', '-1', '-vf', `setsar=1,fps=${fps}`, '-frames:v', String(frameCount), '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-bf', '0', '-pix_fmt', 'yuv420p', '-threads', '2', '-video_track_timescale', '90000', '-fs', String(outputBudget), '-movflags', '+faststart', '-n', encoded], own);
            await processed.assertCurrent(); await original.assertCurrent();
          } finally { await result?.dispose?.(); }
          manifest.push(`file '${name}'`, `duration ${frameCount / fps}`); encodedFiles.push(encoded);
          await fs.unlink(extracted); completedFrames += frameCount;
          await onProgress({ stage: 'upscaling', clipIndex: index, index: window, frames, completedFrames, frameCount });
        }
        const list = path.join(folder, 'concat.txt'); await fs.writeFile(list, manifest.join('\n') + '\n', { flag: 'wx' });
        await onProgress({ stage: 'joining', clipIndex: index, frames, completedFrames: frames });
        await execute(ffmpegPath, ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe', '-f', 'concat', '-safe', '1', '-i', list, '-map', '0:v:0', '-an', '-c:v', 'copy', '-t', String(duration), '-map_metadata', '-1', '-movflags', '+faststart', '-n', output], own);
        requireShape(await inspect(output, own), { width: targetWidth, height: targetHeight, fps, frames }, 'The joined upscale clip');
        await original.assertCurrent(); check(own); await guard();
        for (const filename of [normalized, list, ...encodedFiles]) await fs.unlink(filename);
        completed = true; return { path: output, width: targetWidth, height: targetHeight, frames, duration, fps };
      } finally {
        if (made && !completed) { await guard(); await fs.rm(folder, { recursive: true, force: true }); }
      }
    })();
    return work;
  }
  async function processClip(value = {}) {
    check(value.signal);
    if (pending.size) throw fail(429, 'Video upscale media is already processing a clip.');
    const controller = new AbortController(), abort = () => controller.abort();
    value.signal?.addEventListener('abort', abort, { once: true }); if (value.signal?.aborted) controller.abort();
    const entry = { controller, promise: null };
    // Reserve before asynchronous filesystem checks so two clips cannot enter
    // normalization together, and shutdown also drains this preflight phase.
    entry.promise = Promise.resolve().then(() => runClip({ ...value, signal: controller.signal })).finally(() => {
      value.signal?.removeEventListener('abort', abort); pending.delete(entry);
    });
    pending.add(entry); return entry.promise;
  }
  function close() {
    if (closing) return closing; closed = true;
    for (const job of pending) job.controller.abort();
    closing = Promise.allSettled([...pending].map(job => job.promise)).then(() => undefined); return closing;
  }
  return { processClip, close };
}
