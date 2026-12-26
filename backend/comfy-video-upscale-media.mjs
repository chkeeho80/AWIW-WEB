import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { mediaToolPath as tool } from './media-tools.mjs';
import { spawn } from 'node:child_process';
import { VIDEO_UPSCALE_LIMITS, videoUpscaleStreams, videoUpscaleProcessing, videoUpscaleLimits, videoUpscaleGeometry, estimateVideoUpscaleWorkingBytes, seedvr2WindowFrames, SEEDVR2_WINDOW_OVERLAP } from './comfy-video-upscale-workflow.mjs';
import { fail } from './app-error.mjs';
import { watchFfmpeg, FFMPEG_STALL_MS } from './ffmpeg-watch.mjs';
import { fileSignatureMs as stamp } from './file-paths.mjs';

const rate = value => { const [a, b = 1] = String(value || 0).split('/').map(Number); return a / b; };
const positive = value => Number.isFinite(value) && value > 0;
export const VIDEO_UPSCALE_MEDIA_LIMITS = Object.freeze({ inputPixels: 4194304, outputPixels: VIDEO_UPSCALE_LIMITS.maxPixels,
  outputSide: VIDEO_UPSCALE_LIMITS.maxSide, duration: VIDEO_UPSCALE_LIMITS.maxDuration, fps: VIDEO_UPSCALE_LIMITS.maxFps,
  maxWorkingBytes: VIDEO_UPSCALE_LIMITS.maxWorkingBytes, memoryEstimate: VIDEO_UPSCALE_LIMITS.memoryEstimate });
const inputOptions = ['-max_alloc', '268435456', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,matroska,webm,avi'];

// The timeline service owns durable exports and original audio. This hook owns
// only a bounded silent video pipeline inside that service's private scratch.
export function createVideoUpscaleMedia({ processWindow, ffmpegPath = tool('ffmpeg'), ffprobePath = tool('ffprobe'), spawnProcess = spawn,
  processTimeoutMs = 600000, stallTimeoutMs = FFMPEG_STALL_MS, maxScratchBytes = 16 * 1024 ** 3, maxWorkingBytes = VIDEO_UPSCALE_LIMITS.maxWorkingBytes, freeReserveBytes = 256 * 1024 ** 2,
  readFreeBytes = async directory => { const stat = await fs.statfs(directory); return Number(stat.bavail) * Number(stat.bsize); } } = {}) {
  if (typeof processWindow !== 'function') throw fail(500, 'Video upscaling requires a native window processor.');
  const pending = new Set(); let closed = false, closing;
  const canceled = () => fail(closed ? 503 : 499, closed ? 'Video upscaling is shutting down.' : 'Video upscaling was canceled.');
  const check = signal => { if (closed || signal?.aborted) throw canceled(); };
  // seconds: the length of video an FFmpeg run writes; its time limit grows with it and a stall stops it (ffmpeg-watch.mjs).
  function execute(binary, args, signal, limit = 2 * 1024 * 1024, seconds = 0) {
    check(signal);
    return new Promise((resolve, reject) => {
      let child, finished = false, failure, size = 0, errorSize = 0;
      const chunks = [], errors = [];
      const finish = (error, output) => { if (finished) return; finished = true; watch.clear(); signal.removeEventListener('abort', abort); error ? reject(error) : resolve(output); };
      const stop = error => { failure ||= error; child?.kill('SIGKILL'); };
      const abort = () => stop(canceled());
      const keep = data => { if (errorSize >= 8192 || !data.length) return; const part = data.subarray(0, 8192 - errorSize); errors.push(part); errorSize += part.length; };
      const watch = watchFfmpeg({ args, seconds, baseMs: processTimeoutMs, stallMs: stallTimeoutMs,
        onTimeout: () => stop(fail(408, 'Video upscale media processing exceeded its time limit.')), onStall: () => stop(fail(408, 'Video processing stopped making progress for two minutes, so it was stopped.')) });
      signal.addEventListener('abort', abort, { once: true });
      try { child = spawnProcess(binary, watch.args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (error) { finish(error); return; }
      child.stdout.on('data', data => { size += data.length; if (size > limit) stop(fail(413, 'Video metadata exceeded its limit.')); else chunks.push(data); });
      child.stderr.on('data', data => keep(watch.text(data)));
      child.on('error', error => finish(error.code === 'ENOENT' ? fail(503, 'FFmpeg or FFprobe is unavailable.') : error));
      child.on('close', code => {
        keep(watch.flush());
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
  function matchesShape(actual, expected) {
    return actual.width === expected.width && actual.height === expected.height && actual.frames === expected.frames && positive(actual.fps) && Math.abs(actual.fps - expected.fps) <= .0001
      && positive(actual.duration) && Math.abs(actual.duration - expected.frames / expected.fps) <= Math.max(.02, 1 / expected.fps);
  }
  function requireShape(actual, expected, description) {
    if (!matchesShape(actual, expected)) {
      throw fail(422, `${description} must preserve the expected dimensions, frame count and FPS.`);
    }
  }
  async function runClip({ environmentId, input, width, height, fps, scratch, index = 0, settings, signal, onProgress = () => {} } = {}) {
    check(signal);
    const streams = videoUpscaleStreams(settings?.engine), limits = videoUpscaleLimits(settings?.engine);
    if (!input || !Number.isInteger(input.width) || !Number.isInteger(input.height) || input.width < 2 || input.height < 2 || input.width * input.height > VIDEO_UPSCALE_MEDIA_LIMITS.inputPixels
      || !positive(input.duration) || !positive(fps) || fps > VIDEO_UPSCALE_MEDIA_LIMITS.fps || !Number.isInteger(width) || !Number.isInteger(height)
      || width < 4 || height < 4 || width % 2 || height % 2 || width > limits.maxSide || height > limits.maxSide || width * height > limits.maxPixels
      || !Number.isSafeInteger(index) || index < 0 || index > 95 || settings?.scale !== 2 || typeof environmentId !== 'string' || !environmentId) {
      throw fail(400, 'Choose a supported 2× video upscale size, FPS and clip.');
    }
    const start = input.trimStart ?? 0, end = input.trimEnd ?? input.duration;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > input.duration + .1 || end - start > VIDEO_UPSCALE_MEDIA_LIMITS.duration) throw fail(400, 'Choose a nonempty upscale trim inside the source video.');
    const frames = Math.max(1, Math.round((Math.min(end, input.duration) - start) * fps)), duration = frames / fps;
    const fit = streams ? 1 : Math.min(1, width / (input.width * 2), height / (input.height * 2));
    const sourceWidth = Math.max(2, Math.floor(input.width * fit / 2) * 2), sourceHeight = Math.max(2, Math.floor(input.height * fit / 2) * 2);
    const shape = streams ? videoUpscaleGeometry({ sourceWidth, sourceHeight, frames, fps, engine: settings.engine, target: settings.target }) : null;
    const targetWidth = shape?.width ?? sourceWidth * 2, targetHeight = shape?.height ?? sourceHeight * 2;
    // SeedVR2 keeps a window of neighbouring frames in memory: the whole clip when it fits the
    // budget, otherwise overlapping windows that are crossfaded back together.
    const budget = Math.min(VIDEO_UPSCALE_LIMITS.maxWorkingBytes, maxWorkingBytes);
    const windowFrames = streams ? frames : seedvr2WindowFrames({ sourceWidth, sourceHeight, width: targetWidth, height: targetHeight, budget });
    const windowed = !streams && frames > windowFrames;
    if (windowed && windowFrames < 2 * SEEDVR2_WINDOW_OVERLAP + 1) throw fail(413, 'This frame size is too large for SeedVR2 to keep enough neighbouring frames in memory. Choose a smaller video.');
    const workingBytes = shape?.workingBytes ?? estimateVideoUpscaleWorkingBytes({ sourceWidth, sourceHeight, width: targetWidth, height: targetHeight, frames: Math.min(frames, windowFrames) });
    if (!Number.isSafeInteger(workingBytes) || workingBytes > budget) {
      throw fail(413, 'This selection exceeds AWIW’s decoded-video working-set budget (up to 4 GiB, estimated RGB tensors). Select a smaller video.');
    }
    // Bound the one lossless staging file plus private output copies before
    // scratch creation. Temporal context stays intact throughout the clip.
    const normalizedBudget = streams ? limits.maxStagedBytes : sourceWidth * sourceHeight * 4 * frames + 16 * 1024 ** 2;
    const outputBudget = streams ? 4 * 1024 ** 3 : targetWidth * targetHeight * 4 * frames + 16 * 1024 ** 2;
    const required = normalizedBudget + outputBudget * 2;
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
        let normalized = path.join(folder, streams ? 'normalized.mp4' : 'normalized.mkv');
        const output = path.join(folder, 'processed.mp4');
        if (windowed) {
          await windows({ environmentId, original, start, fps, frames, windowFrames, sourceWidth, sourceHeight, targetWidth, targetHeight, folder, output, settings, index, own, guard, onProgress, normalizedBudget, outputBudget });
          requireShape(await inspect(output, own), { width: targetWidth, height: targetHeight, fps, frames }, 'The joined upscale windows');
          await original.assertCurrent(); check(own); await guard();
          completed = true; return { path: output, width: targetWidth, height: targetHeight, frames, duration, fps,
            workingBytes, processing: { ...videoUpscaleProcessing(settings.engine), mode: 'overlapping-windows', windowFrames, overlapFrames: SEEDVR2_WINDOW_OVERLAP }, pixelGeometry: 'square-rgb-frames' };
        }
        await onProgress({ stage: 'normalizing', clipIndex: index, frames, completedFrames: 0 });
        // RTX and RelayVSR read a compressed, file-backed clip sequentially. A compatible
        // full MP4 needs no intermediate lossy encode or giant FFV1 staging.
        const direct = streams && start === 0 && end === input.duration && sourceWidth === input.width && sourceHeight === input.height
          && /\.mp4$/i.test(original.path) && original.size <= normalizedBudget;
        if (direct && matchesShape(await inspect(original.path, own), { width: sourceWidth, height: sourceHeight, fps, frames })) {
          normalized = original.path;
        } else await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '2', '-i', original.path, '-ss', String(start), '-t', String(Math.min(end, input.duration) - start), '-map', '0:v:0', '-an', '-sn', '-dn', '-map_metadata', '-1', '-vf', `scale=${sourceWidth}:${sourceHeight},setsar=1,fps=${fps},tpad=stop_mode=clone:stop_duration=${1 / fps}`, '-frames:v', String(frames),
          ...(streams ? ['-c:v', 'libx264', '-preset', 'fast', '-crf', '16', '-bf', '0', '-movflags', '+faststart'] : ['-c:v', 'ffv1', '-level', '3']),
          '-pix_fmt', 'yuv420p', '-threads', '2', '-fs', String(normalizedBudget), '-n', normalized], own, undefined, frames / fps);
        await original.assertCurrent();
        requireShape(await inspect(normalized, own), { width: sourceWidth, height: sourceHeight, fps, frames }, 'The normalized source');
        check(own); await guard(); await original.assertCurrent();
        await onProgress({ stage: 'upscaling', clipIndex: index, index: 0, frames, completedFrames: 0, frameCount: frames });
        let result;
        try {
          result = await processWindow(environmentId, { inputPath: normalized, width: targetWidth, height: targetHeight, sourceWidth, sourceHeight,
            frameCount: frames, fps, settings: { ...settings }, index: 0, clipIndex: index, signal: own,
            onProgress: progress => onProgress({ stage: 'upscaling', clipIndex: index, frames, frameCount: frames, ...progress }) });
          check(own); await guard(); await original.assertCurrent();
          const processed = await file(result?.path, own, outputBudget, result?.assertCurrent);
          requireShape(await inspect(processed.path, own), { width: targetWidth, height: targetHeight, fps, frames }, 'The native upscale result');
          await fs.copyFile(processed.path, output, constants.COPYFILE_EXCL);
          await processed.assertCurrent(); await original.assertCurrent(); check(own); await guard();
        } finally { await result?.dispose?.(); }
        requireShape(await inspect(output, own), { width: targetWidth, height: targetHeight, fps, frames }, 'The copied upscale clip');
        await onProgress({ stage: 'upscaling', clipIndex: index, index: 0, frames, completedFrames: frames, frameCount: frames });
        await original.assertCurrent(); check(own); await guard();
        if (normalized !== original.path) await fs.unlink(normalized);
        completed = true; return { path: output, width: targetWidth, height: targetHeight, frames, duration, fps,
          workingBytes, processing: videoUpscaleProcessing(settings.engine), pixelGeometry: 'square-rgb-frames' };
      } finally {
        if (made && !completed) { await guard(); await fs.rm(folder, { recursive: true, force: true }); }
      }
    })();
    return work;
  }
  // Long SeedVR2 clips: each window is normalized and upscaled on its own (one window in memory at
  // a time), then the windows are joined with crossfades across their overlapping frames.
  async function windows({ environmentId, original, start, fps, frames, windowFrames, sourceWidth, sourceHeight, targetWidth, targetHeight, folder, output, settings, index, own, guard, onProgress, normalizedBudget, outputBudget }) {
    const step = windowFrames - SEEDVR2_WINDOW_OVERLAP, starts = [];
    for (let s = 0; ; s += step) { if (s + windowFrames >= frames) { starts.push(Math.max(0, frames - windowFrames)); break; } starts.push(s); }
    const plan = [...new Set(starts)].map(s => ({ start: s, frames: Math.min(windowFrames, frames - s) }));
    const pieces = [];
    for (const [k, part] of plan.entries()) {
      check(own); await guard();
      const segment = path.join(folder, `window-${String(k).padStart(3, '0')}.mkv`), upscaled = path.join(folder, `window-${String(k).padStart(3, '0')}.mp4`);
      const from = start + part.start / fps;
      await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '2', '-i', original.path, '-ss', String(from), '-t', String(part.frames / fps + 1 / fps), '-map', '0:v:0', '-an', '-sn', '-dn', '-map_metadata', '-1',
        '-vf', `scale=${sourceWidth}:${sourceHeight},setsar=1,fps=${fps},tpad=stop_mode=clone:stop_duration=${1 / fps}`, '-frames:v', String(part.frames),
        '-c:v', 'ffv1', '-level', '3', '-pix_fmt', 'yuv420p', '-threads', '2', '-fs', String(normalizedBudget), '-n', segment], own, undefined, part.frames / fps);
      requireShape(await inspect(segment, own), { width: sourceWidth, height: sourceHeight, fps, frames: part.frames }, 'A normalized upscale window');
      await original.assertCurrent();
      const done = part.start;
      await onProgress({ stage: 'upscaling', clipIndex: index, index: k, windows: plan.length, frames, frameCount: frames, completedFrames: done });
      let result;
      try {
        result = await processWindow(environmentId, { inputPath: segment, width: targetWidth, height: targetHeight, sourceWidth, sourceHeight,
          frameCount: part.frames, fps, settings: { ...settings }, index: k, clipIndex: index, signal: own,
          onProgress: progress => onProgress({ stage: 'upscaling', clipIndex: index, index: k, windows: plan.length, frames, frameCount: frames,
            completedFrames: done + Math.min(part.frames, Number(progress?.completedFrames) || 0) }) });
        check(own); await guard();
        const processed = await file(result?.path, own, outputBudget, result?.assertCurrent);
        requireShape(await inspect(processed.path, own), { width: targetWidth, height: targetHeight, fps, frames: part.frames }, 'An upscaled window');
        await fs.copyFile(processed.path, upscaled, constants.COPYFILE_EXCL);
        await processed.assertCurrent();
      } finally { await result?.dispose?.(); }
      await fs.unlink(segment);
      pieces.push({ path: upscaled, ...part });
    }
    // Join: each new window fades in over the frames it shares with the timeline so far.
    const inputs = pieces.flatMap(piece => ['-i', piece.path]);
    const chain = pieces.map((_, k) => `[${k}:v]fps=${fps},format=yuv420p,setsar=1,settb=AVTB[p${k}]`);
    let label = 'p0', length = pieces[0].frames;
    for (let k = 1; k < pieces.length; k++) {
      const overlap = pieces[k - 1].start + pieces[k - 1].frames - pieces[k].start;
      chain.push(`[${label}][p${k}]xfade=transition=fade:duration=${(overlap / fps).toFixed(6)}:offset=${((length - overlap) / fps).toFixed(6)}[x${k}]`);
      label = 'x' + k; length += pieces[k].frames - overlap;
    }
    await onProgress({ stage: 'joining', clipIndex: index, frames, frameCount: frames, completedFrames: frames });
    await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputs, '-filter_complex', chain.join(';'), '-map', `[${label}]`, '-frames:v', String(frames), '-an',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '14', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-threads', '2', '-n', output], own, undefined, frames / fps);
    for (const piece of pieces) await fs.unlink(piece.path).catch(() => {});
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
