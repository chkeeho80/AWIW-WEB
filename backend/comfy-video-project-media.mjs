import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const rate = value => { const [a, b = 1] = String(value || 0).split('/').map(Number); return a / b; };
const identity = value => typeof value === 'string' && value.length > 0 && value.length <= 160 && !/[\x00-\x1f/\\]/.test(value);
const fingerprint = stat => [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
const FORMATS = Object.freeze({ mp4: 'video/mp4', webm: 'video/webm', avi: 'video/x-msvideo', webp: 'image/webp' });
export const ANIMATED_WEBP_EXPORT_LIMITS = Object.freeze({ duration: 20, frames: 600, side: 2048, pixels: 2097152, totalPixels: 125829120 });
export function validateAnimatedWebpExport({ width, height, fps, durations }) {
  const duration = durations.reduce((sum, value) => sum + value, 0), frames = durations.reduce((sum, value) => sum + Math.max(1, Math.round(value * fps)), 0);
  const limits = ANIMATED_WEBP_EXPORT_LIMITS;
  if (duration > limits.duration || frames > limits.frames) throw fail(413, 'Animated WebP supports up to 20 seconds and 600 frames. Shorten the sequence or lower its FPS.');
  if (width > limits.side || height > limits.side || width * height > limits.pixels) throw fail(413, 'Animated WebP supports sides up to 2048 pixels and 2 megapixels per frame. Choose a smaller export size.');
  if (width * height * frames > limits.totalPixels) throw fail(413, 'This animated WebP would exceed the bounded animation memory budget. Reduce its dimensions, duration or FPS; video formats support longer sequences.');
}
function tool(name) {
  if (process.env[`AWIW_${name.toUpperCase()}_PATH`]) return process.env[`AWIW_${name.toUpperCase()}_PATH`];
  const value = require(name === 'ffmpeg' ? 'ffmpeg-static' : '@ffprobe-installer/ffprobe');
  return typeof value === 'string' ? value : value.path;
}
function reference(value) {
  if (!plain(value) || Object.keys(value).some(key => !['source', 'sourceRevision', 'promptId', 'fileIndex', 'trimStart', 'trimEnd', 'sceneId', 'timelineId', 'time', 'at', 'signal'].includes(key))
    || value.sourceRevision !== undefined && (typeof value.sourceRevision !== 'string' || !/^[a-f0-9]{64}$/i.test(value.sourceRevision))) {
    throw fail(400, 'Choose a recorded video result. File paths and remote URLs are not accepted.');
  }
  if (value.source !== undefined && (value.promptId !== undefined || value.fileIndex !== undefined)) throw fail(400, 'Choose one video source.');
  const selected = value.source ?? { kind: 'job', promptId: value.promptId, fileIndex: value.fileIndex };
  if (plain(selected) && selected.kind === 'asset' && typeof selected.assetId === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(selected.assetId)
    && Object.keys(selected).every(key => ['kind', 'assetId'].includes(key))) return { source: { kind: 'asset', assetId: selected.assetId } };
  if (!plain(selected) || selected.kind !== 'job' || !identity(selected.promptId) || !Number.isSafeInteger(selected.fileIndex) || selected.fileIndex < 0 || selected.fileIndex > 4096
    || Object.keys(selected).some(key => !['kind', 'promptId', 'fileIndex'].includes(key))) throw fail(400, 'Choose a recorded job video or registered Gallery video. Paths and URLs are not accepted.');
  return value.source ? { source: { kind: 'job', promptId: selected.promptId, fileIndex: selected.fileIndex } } : { promptId: selected.promptId, fileIndex: selected.fileIndex };
}
const sourceReference = ref => ref.source || { kind: 'job', promptId: ref.promptId, fileIndex: ref.fileIndex };
const sourceUrl = (environmentId, ref) => `/api/comfy/environments/${encodeURIComponent(environmentId)}/video/project-sources/${ref.kind === 'asset' ? `asset/${encodeURIComponent(ref.assetId)}` : `job/${encodeURIComponent(ref.promptId)}/${ref.fileIndex}`}/file`;
function dimension(value, fallback) {
  const result = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(result) || result < 64 || result > 4096 || result % 2) throw fail(400, 'Export dimensions must be even numbers between 64 and 4096.');
  return result;
}

// Timeline work is CPU-only and serialized. References are resolved by the job
// service, so neither an HTTP path nor an FFmpeg option can become an input file.
export async function createComfyVideoProjectMedia({ directory, resolveJobFile, resolveAssetFile, ffmpegPath = tool('ffmpeg'), ffprobePath = tool('ffprobe'),
  processTimeoutMs = 600000, maxPending = 16, spawnProcess = spawn } = {}) {
  if (!directory || typeof resolveJobFile !== 'function') throw fail(500, 'Video project media requires private storage and a job-file resolver.');
  await fs.mkdir(directory, { recursive: true });
  if ((await fs.lstat(directory)).isSymbolicLink()) throw fail(403, 'Video project media storage must be a private directory.');
  const root = await fs.realpath(directory), records = new Map(), reserved = new Set(), queue = [], pending = new Set();
  let closed = false, running = null, closing;
  const stopped = () => fail(503, 'Video project media is shutting down.');
  const canceled = () => fail(499, 'Video project media was canceled.');
  async function checkRoot() {
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || await fs.realpath(directory) !== root) throw fail(403, 'Video project media storage moved.');
  }
  const owned = name => {
    const result = path.resolve(root, name);
    if (path.dirname(result) !== root || name !== path.basename(name)) throw fail(403, 'Invalid project media path.');
    return result;
  };
  const check = signal => { if (closed) throw stopped(); if (signal?.aborted) throw canceled(); };
  function pump() {
    if (running || closed || !queue.length) return;
    const job = queue.shift(); running = job;
    Promise.resolve().then(() => { check(job.controller.signal); return job.work(job.controller.signal); })
      .then(job.resolve, job.reject).finally(() => { job.detach(); pending.delete(job); running = null; pump(); });
  }
  function enqueue(work, signal) {
    if (closed) return Promise.reject(stopped());
    if (signal?.aborted) return Promise.reject(canceled());
    if (pending.size >= maxPending) return Promise.reject(fail(429, 'Video project media is busy. Try again shortly.'));
    const controller = new AbortController(); let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    const job = { work, controller, promise, resolve, reject, detach: () => signal?.removeEventListener('abort', abort) };
    const abort = () => {
      controller.abort();
      const index = queue.indexOf(job);
      if (index >= 0) { queue.splice(index, 1); pending.delete(job); job.detach(); reject(canceled()); }
    };
    signal?.addEventListener('abort', abort, { once: true });
    pending.add(job); queue.push(job); pump(); return promise;
  }
  function execute(binary, args, signal, limit = 2 * 1024 * 1024) {
    check(signal);
    return new Promise((resolve, reject) => {
      let child, finished = false, failure, size = 0, errorSize = 0; const chunks = [], errors = [];
      const finish = (error, output) => { if (finished) return; finished = true; clearTimeout(timer); signal.removeEventListener('abort', abort); error ? reject(error) : resolve(output); };
      const stop = error => { if (!failure) failure = error; child?.kill('SIGKILL'); };
      const abort = () => stop(closed ? stopped() : canceled());
      const timer = setTimeout(() => stop(fail(408, 'Video processing exceeded its time limit.')), processTimeoutMs);
      signal.addEventListener('abort', abort, { once: true });
      try { child = spawnProcess(binary, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (error) { finish(error); return; }
      child.stdout.on('data', data => { size += data.length; if (size > limit) stop(fail(413, 'Video processing output exceeded its limit.')); else chunks.push(data); });
      child.stderr.on('data', data => { if (errorSize >= 8192) return; const part = data.subarray(0, 8192 - errorSize); errorSize += part.length; errors.push(part); });
      child.on('error', error => finish(error.code === 'ENOENT' ? fail(503, 'FFmpeg or FFprobe is unavailable. Reinstall AWIW dependencies.') : error));
      child.on('close', code => {
        if (failure) { finish(failure); return; }
        if (code !== 0) { finish(fail(422, 'The video could not be processed. ' + Buffer.concat(errors).toString('utf8').trim().slice(-1200))); return; }
        finish(null, Buffer.concat(chunks));
      });
    });
  }
  const inputOptions = ['-max_alloc', '268435456', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,matroska,webm,avi'];
  async function inspect(file, signal) {
    const bytes = await execute(ffprobePath, ['-v', 'error', ...inputOptions, '-show_entries', 'stream=codec_type,width,height,avg_frame_rate,duration:stream_side_data=rotation:format=duration,format_name', '-of', 'json', file], signal);
    let data; try { data = JSON.parse(bytes.toString('utf8')); } catch { throw fail(422, 'The video metadata could not be read.'); }
    const stream = data.streams?.find(item => item.codec_type === 'video');
    if (!stream) throw fail(422, 'The selected result has no video stream.');
    let width = Number(stream.width), height = Number(stream.height);
    if (Math.abs(Number(stream.side_data_list?.find(item => item.rotation !== undefined)?.rotation || 0)) % 180 === 90) [width, height] = [height, width];
    const duration = Number(stream.duration || data.format?.duration), fps = rate(stream.avg_frame_rate);
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width * height > 16777216
      || !Number.isFinite(duration) || duration <= 0 || duration > 14400 || !Number.isFinite(fps) || fps <= 0 || fps > 240) throw fail(413, 'The video dimensions, duration or frame rate exceed project limits.');
    return { width, height, duration, fps, hasAudio: data.streams.some(item => item.codec_type === 'audio'), container: String(data.format?.format_name || '') };
  }
  async function sourceFile(environmentId, value, signal) {
    if (!identity(environmentId)) throw fail(400, 'Choose a ComfyUI environment.');
    const ref = reference(value), selected = sourceReference(ref); check(signal);
    if (selected.kind === 'asset' && typeof resolveAssetFile !== 'function') throw fail(503, 'Gallery video access is unavailable.');
    const result = selected.kind === 'asset' ? await resolveAssetFile(selected.assetId) : await resolveJobFile(environmentId, selected.promptId, selected.fileIndex); check(signal);
    if (!result || typeof result.path !== 'string' || !path.isAbsolute(result.path)) throw fail(409, 'The recorded video is not available as a local file.');
    const stat = await fs.lstat(result.path).catch(error => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) throw fail(409, 'The video is missing. Refresh its source before using it.'); throw error; });
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > 32 * 1024 ** 3) throw fail(413, 'The recorded video is unavailable or exceeds the project input limit.');
    const file = await fs.realpath(result.path), stamp = fingerprint(stat);
    const revision = result.revision || createHash('sha256').update(JSON.stringify([selected, file, stamp])).digest('hex');
    if (value.sourceRevision && revision !== value.sourceRevision) throw fail(409, 'The timeline video changed. Add its current version again before exporting.');
    const assertCurrent = async () => {
      check(signal);
      await result.assertCurrent?.();
      const current = await fs.lstat(result.path).catch(error => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) throw fail(409, 'The video was removed during processing.'); throw error; });
      if (current.isSymbolicLink() || fingerprint(current) !== stamp || await fs.realpath(result.path) !== file) throw fail(409, 'The recorded video changed during processing.');
    };
    await assertCurrent();
    return { ...ref, path: file, filename: result.filename || path.basename(file), mimeType: result.mimeType || 'video/mp4', size: stat.size, revision, url: `${sourceUrl(environmentId, selected)}?revision=${encodeURIComponent(revision)}`, assertCurrent };
  }
  async function source(environmentId, value, signal) {
    const item = await sourceFile(environmentId, value, signal);
    return { ...item, ...await inspect(item.path, signal) };
  }
  function dto(record) {
    const base = `/api/comfy/environments/${encodeURIComponent(record.environmentId)}/video/project-exports/${record.id}`;
    return { ...record, clips: record.clips.map(clip => ({ ...clip, ...(clip.source ? { source: { ...clip.source } } : {}) })), url: `${base}/file`, ...(record.hasPreview ? { previewUrl: `${base}/preview`, previewMimeType: 'video/mp4' } : {}) };
  }
  for (const name of await fs.readdir(root)) {
    if (!name.endsWith('.json') || !UUID.test(name.slice(0, -5))) continue;
    try {
      const filename = owned(name), info = await fs.lstat(filename);
      if (!info.isFile() || info.isSymbolicLink() || info.size > 256 * 1024) continue;
      const item = JSON.parse(await fs.readFile(filename, 'utf8'));
      if (item.id === name.slice(0, -5) && item.version === 1 && item.status === 'complete' && identity(item.environmentId) && Object.hasOwn(FORMATS, item.format ?? 'mp4')
        && Array.isArray(item.clips) && item.clips.length <= 96 && item.clips.every(clip => { reference(clip); return true; })) records.set(item.id, item);
    } catch { /* A partial or damaged record never exposes its file. */ }
  }
  function probe(environmentId, value) {
    return enqueue(async signal => { const item = await source(environmentId, value, signal); await item.assertCurrent(); return { width: item.width, height: item.height, fps: item.fps, duration: item.duration, hasAudio: item.hasAudio, filename: item.filename, mimeType: item.mimeType, url: item.url, revision: item.revision }; }, value?.signal);
  }
  function frame(environmentId, value) {
    return enqueue(async signal => {
      const item = await source(environmentId, value, signal), requested = value.time ?? value.at ?? item.duration;
      if (!Number.isFinite(requested) || requested < 0 || requested > item.duration + 0.1) throw fail(400, 'Choose a frame within the selected video.');
      // The end timestamp itself is outside the final decoded frame.
      const time = Math.max(0, Math.min(requested, item.duration - 1 / item.fps));
      const ratio = Math.min(1, 2048 / Math.max(item.width, item.height));
      const width = Math.max(1, Math.round(item.width * ratio)), height = Math.max(1, Math.round(item.height * ratio));
      const buffer = await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '2', '-i', item.path, '-ss', String(time), '-map', '0:v:0', '-frames:v', '1', '-an', '-sn', '-dn', '-vf', `scale=${width}:${height}`, '-c:v', 'png', '-threads', '2', '-f', 'image2pipe', 'pipe:1'], signal, 16 * 1024 * 1024);
      await item.assertCurrent();
      if (buffer.length < 8 || !buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw fail(422, 'The selected video frame could not be decoded.');
      return { dataUrl: `data:image/png;base64,${buffer.toString('base64')}`, name: 'Previous scene frame.png', width, height, time };
    }, value?.signal);
  }
  function exportVideo(environmentId, body) {
    if (!plain(body) || Object.keys(body).some(key => !['projectId', 'exportId', 'name', 'clips', 'scenes', 'width', 'height', 'fps', 'format', 'signal'].includes(key))) return Promise.reject(fail(400, 'Invalid video export settings.'));
    const format = body.format ?? 'mp4';
    if (typeof format !== 'string' || !Object.hasOwn(FORMATS, format)) return Promise.reject(fail(400, 'Choose MP4, WebM, AVI or animated WebP for the export.'));
    const clips = body.clips ?? body.scenes;
    if (!identity(environmentId) || !identity(body.projectId) || !Array.isArray(clips) || clips.length < 1 || clips.length > 96) return Promise.reject(fail(400, 'Choose between 1 and 96 recorded scenes to export.'));
    try { clips.forEach(reference); } catch (error) { return Promise.reject(error); }
    const id = body.exportId ?? randomUUID();
    if (!UUID.test(id)) return Promise.reject(fail(400, 'Invalid video export identifier.'));
    if (records.has(id) || reserved.has(id)) return Promise.reject(fail(409, 'This video export already exists.'));
    reserved.add(id);
    return enqueue(async signal => {
      await checkRoot(); const scratch = owned(`work-${id}`), output = owned(`${id}.${format}`), preview = owned(`${id}.preview.mp4`), recordFile = owned(`${id}.json`), temporaryRecord = owned(`${id}.json.tmp`);
      let madeScratch = false, committed = false, madeOutput = false, madePreview = false, madeRecord = false;
      try {
        await fs.mkdir(scratch); madeScratch = true;
        const inputs = []; let total = 0;
        for (const clip of clips) {
          const item = await source(environmentId, clip, signal);
          const start = clip.trimStart ?? 0, end = clip.trimEnd ?? item.duration;
          if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > item.duration + 0.1 || end <= start || end - start < 1 / 240) throw fail(400, 'Scene trims must select a nonempty range inside the video.');
          total += end - start;
          if (total > 3600) throw fail(413, 'A project export is limited to one hour.');
          inputs.push({ ...item, trimStart: start, trimEnd: Math.min(end, item.duration), sceneId: typeof clip.sceneId === 'string' ? clip.sceneId.slice(0, 160) : undefined, timelineId: typeof clip.timelineId === 'string' ? clip.timelineId.slice(0, 160) : undefined });
        }
        const width = dimension(body.width, Math.min(4096, Math.ceil(inputs[0].width / 2) * 2)), height = dimension(body.height, Math.min(4096, Math.ceil(inputs[0].height / 2) * 2));
        const fps = body.fps === undefined ? Math.min(60, inputs[0].fps) : Number(body.fps);
        if (!Number.isFinite(fps) || fps < 1 || fps > 60 || width * height > 8388608) throw fail(400, 'Choose up to 60 FPS and at most 8 megapixels for the export.');
        if (format === 'webp') validateAnimatedWebpExport({ width, height, fps, durations: inputs.map(input => input.trimEnd - input.trimStart) });
        const first = inputs[0];
        const direct = format !== 'mp4' && inputs.length === 1 && ['width', 'height', 'fps'].every(key => body[key] === undefined)
          && first.trimStart === 0 && first.trimEnd === first.duration && first.width === width && first.height === height && first.fps === fps
          && /\.mp4$/i.test(first.filename) && first.container.split(',').includes('mp4');
        const withAudio = inputs.some(input => input.hasAudio);
        let joined = first.path;
        if (direct) {
          // A completed scene already has its canonical MP4. Encode its chosen
          // delivery format directly instead of adding another lossy H.264 pass.
          await first.assertCurrent();
        } else {
          const manifest = [], audioManifest = []; let assembledDuration = 0;
          for (let index = 0; index < inputs.length; index++) {
            const input = inputs[index], filename = `clip-${String(index).padStart(4, '0')}.mp4`, frames = Math.max(1, Math.round((input.trimEnd - input.trimStart) * fps));
            const duration = frames / fps; assembledDuration += duration;
            check(signal); await checkRoot(); await input.assertCurrent();
            // Independent short segments need monotonic decode timestamps: B
            // frame reordering can shorten two-frame clips during stream concat.
            await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '2', '-i', input.path, '-ss', String(input.trimStart), '-t', String(input.trimEnd - input.trimStart), '-map', '0:v:0', '-an', '-sn', '-dn', '-map_metadata', '-1', '-vf', `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fps}`, '-frames:v', String(frames), '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-bf', '0', '-pix_fmt', 'yuv420p', '-threads', '2', '-video_track_timescale', '90000', '-movflags', '+faststart', '-n', path.join(scratch, filename)], signal);
            await input.assertCurrent(); manifest.push(`file '${filename}'`, `duration ${duration}`);
            if (withAudio) {
              // PCM segments avoid codec priming gaps at each edit. Audio follows
              // the frame-rounded video duration, including silence where a clip
              // has no audio or where its audio starts late or finishes early.
              const audioFilename = `audio-${String(index).padStart(4, '0')}.wav`, samples = Math.round(duration * 48000);
              const audioInput = input.hasAudio ? [...inputOptions, '-threads', '2', '-i', input.path] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'];
              const trim = input.hasAudio ? `atrim=start=${input.trimStart}:end=${input.trimEnd},asetpts=PTS-${input.trimStart}/TB,` : '';
              await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...audioInput, '-map', '0:a:0', '-vn', '-sn', '-dn', '-map_metadata', '-1', '-af', `${trim}aresample=48000:async=1:first_pts=0,aformat=sample_fmts=s16:channel_layouts=stereo,apad=whole_len=${samples},atrim=end_sample=${samples},asetpts=N/SR/TB`, '-c:a', 'pcm_s16le', '-threads', '2', '-n', path.join(scratch, audioFilename)], signal);
              await input.assertCurrent(); audioManifest.push(`file '${audioFilename}'`);
            }
          }
          const list = path.join(scratch, 'concat.txt'); await fs.writeFile(list, manifest.join('\n') + '\n', { flag: 'wx' });
          const audioList = path.join(scratch, 'audio-concat.txt');
          if (withAudio) await fs.writeFile(audioList, audioManifest.join('\n') + '\n', { flag: 'wx' });
          joined = path.join(scratch, 'assembled.mp4');
          const audioInput = withAudio ? ['-protocol_whitelist', 'file,pipe', '-f', 'concat', '-safe', '1', '-i', audioList] : [];
          const audioOutput = withAudio ? ['-map', '1:a:0', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'] : ['-an'];
          await execute(ffmpegPath, ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe', '-f', 'concat', '-safe', '1', '-i', list, ...audioInput, '-map', '0:v:0', ...audioOutput, '-c:v', 'copy', '-t', String(assembledDuration), '-threads', '2', '-map_metadata', '-1', '-movflags', '+faststart', '-n', joined], signal);
        }
        let actual = direct ? { width: first.width, height: first.height, fps: first.fps, duration: first.duration, hasAudio: first.hasAudio } : await inspect(joined, signal), encoded = joined;
        if (format !== 'mp4') {
          encoded = path.join(scratch, `export.${format}`);
          const codecs = {
            webm: ['-c:v', 'libvpx-vp9', '-crf', '30', '-b:v', '0', '-deadline', 'good', '-cpu-used', '4', '-pix_fmt', 'yuv420p'],
            avi: ['-c:v', 'mpeg4', '-q:v', '3', '-pix_fmt', 'yuv420p'],
            webp: ['-c:v', 'libwebp_anim', '-lossless', '0', '-quality', '85', '-compression_level', '4', '-loop', '0'],
          };
          const audioOutput = actual.hasAudio && format !== 'webp' ? ['-map', '0:a:0', '-c:a', format === 'webm' ? 'libopus' : 'pcm_s16le', ...(format === 'webm' ? ['-b:a', '160k'] : []), '-ar', '48000', '-ac', '2'] : ['-an'];
          await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '2', '-i', joined, '-map', '0:v:0', ...audioOutput, '-sn', '-dn', '-map_metadata', '-1', ...codecs[format], '-t', String(actual.duration), '-threads', '2', '-n', encoded], signal);
          if (format === 'webp') {
            // Bundled FFmpeg can encode animated WebP but cannot decode it.
            // Buffering compressed bytes avoids libvips retaining a Windows
            // file lock on the temporary export; decoded frames are not loaded.
            if ((await fs.stat(encoded)).size > 128 * 1024 * 1024) throw fail(413, 'The animated WebP exceeds the 128 MiB output limit. Reduce its dimensions, duration or FPS.');
            const info = await sharp(await fs.readFile(encoded), { animated: true, limitInputPixels: ANIMATED_WEBP_EXPORT_LIMITS.totalPixels }).metadata();
            if (info.format !== 'webp' || info.width !== width || (info.pageHeight || info.height) !== height) throw fail(422, 'The animated WebP export could not be verified.');
            const duration = info.delay?.reduce((sum, delay) => sum + delay, 0) / 1000;
            actual = { ...actual, hasAudio: false, ...(Number.isFinite(duration) && duration > 0 ? { duration } : {}), animationFrames: info.pages || 1 };
          } else actual = await inspect(encoded, signal);
        }
        if (direct) await first.assertCurrent();
        check(signal); await checkRoot();
        const name = typeof body.name === 'string' ? body.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').trim().slice(0, 120) : '';
        const hasPreview = format === 'avi' || format === 'webp';
        const record = { version: 1, id, projectId: body.projectId, environmentId, name: name || 'Video project', filename: `${name || 'Video project'}.${format}`, format, extension: format, status: 'complete', mimeType: FORMATS[format], width: actual.width, height: actual.height, fps: actual.fps, duration: actual.duration, hasAudio: Boolean(actual.hasAudio), ...(actual.animationFrames ? { animationFrames: actual.animationFrames } : {}), hasPreview, ...(hasPreview ? { previewHasAudio: withAudio } : {}), createdAt: new Date().toISOString(),
          clips: inputs.map(input => ({ ...(input.source ? { source: { ...input.source }, sourceRevision: input.revision } : { promptId: input.promptId, fileIndex: input.fileIndex }), trimStart: input.trimStart, trimEnd: input.trimEnd, ...(input.sceneId ? { sceneId: input.sceneId } : {}), ...(input.timelineId ? { timelineId: input.timelineId } : {}) })) };
        // link() is exclusive: a caller cannot overwrite an existing export ID.
        await fs.link(encoded, output); madeOutput = true;
        if (hasPreview) {
          if (direct) await fs.copyFile(joined, preview, constants.COPYFILE_EXCL);
          else await fs.link(joined, preview);
          madePreview = true;
          if (direct) await first.assertCurrent();
        }
        await fs.writeFile(temporaryRecord, JSON.stringify(record), { flag: 'wx', mode: 0o600 }); madeRecord = true;
        check(signal); await fs.rename(temporaryRecord, recordFile); committed = true; records.set(id, record);
        return dto(record);
      } finally {
        // Only UUID-derived entries inside the verified private root are removed.
        await checkRoot();
        if (!committed) {
          if (madeOutput) await fs.unlink(output).catch(() => {});
          if (madePreview) await fs.unlink(preview).catch(() => {});
          if (madeRecord) await fs.unlink(temporaryRecord).catch(error => { if (error.code !== 'ENOENT') throw error; });
        }
        if (madeScratch) {
          const info = await fs.lstat(scratch);
          if (info.isSymbolicLink() || !info.isDirectory() || await fs.realpath(scratch) !== scratch || path.dirname(scratch) !== root) throw fail(403, 'Video export scratch storage moved.');
          await fs.rm(scratch, { recursive: true, force: true });
        }
      }
    }, body.signal).finally(() => reserved.delete(id));
  }
  async function open(environmentId, id, kind = 'file') {
    check(); const item = UUID.test(id) && records.get(id);
    if (!item || item.environmentId !== environmentId || !['file', 'preview'].includes(kind) || kind === 'preview' && !item.hasPreview) throw fail(404, 'Video export not found.');
    const format = kind === 'preview' ? 'mp4' : item.format ?? 'mp4', mime = FORMATS[format];
    await checkRoot(); const filename = owned(kind === 'preview' ? `${id}.preview.mp4` : `${id}.${format}`), info = await fs.lstat(filename);
    if (!info.isFile() || info.isSymbolicLink()) throw fail(404, 'Video export not found.');
    const handle = await fs.open(filename, 'r');
    try { const stat = await handle.stat(); if (fingerprint(stat) !== fingerprint(info)) throw fail(409, 'The exported file changed.'); }
    catch (error) { await handle.close(); throw error; }
    return { handle, mime, mimeType: mime, filename: kind === 'preview' ? `${item.name}.preview.mp4` : item.filename, path: filename, size: info.size, cacheKey: `project-export-${id}-${kind}-${info.size}-${info.mtimeMs}` };
  }
  function get(environmentId, id) {
    check(); const item = UUID.test(id) && records.get(id);
    if (!item || item.environmentId !== environmentId) throw fail(404, 'Video export not found.');
    return dto(item);
  }
  function openSource(environmentId, value) {
    return enqueue(async signal => {
      const item = await sourceFile(environmentId, value, signal);
      const info = await fs.lstat(item.path), handle = await fs.open(item.path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      try {
        if (fingerprint(await handle.stat()) !== fingerprint(info)) throw fail(409, 'The video changed before it could be opened.');
        await item.assertCurrent();
        return { handle, path: item.path, filename: item.filename, mime: item.mimeType, mimeType: item.mimeType, size: item.size, cacheKey: `project-source-${item.revision}` };
      } catch (error) { await handle.close(); throw error; }
    }, value?.signal);
  }
  async function handle({ method, path: route, query }) {
    const sourceMatch = route.match(/^\/api\/comfy\/environments\/([^/]+)\/video\/project-sources\/(asset\/([^/]+)|job\/([^/]+)\/(\d+))\/file$/);
    if (sourceMatch) {
      if (!['GET', 'HEAD'].includes(method)) throw fail(405, 'This video source action does not support that method.');
      const decode = value => { try { return decodeURIComponent(value); } catch { throw fail(400, 'Invalid video source identifier.'); } };
      const source = sourceMatch[3] ? { kind: 'asset', assetId: decode(sourceMatch[3]) } : { kind: 'job', promptId: decode(sourceMatch[4]), fileIndex: Number(sourceMatch[5]) };
      const sourceRevision = query?.get ? query.get('revision') ?? undefined : query?.revision;
      return { file: await openSource(decode(sourceMatch[1]), { source, ...(sourceRevision !== undefined ? { sourceRevision } : {}) }) };
    }
    const match = route.match(/^\/api\/comfy\/environments\/([^/]+)\/video\/project-exports\/([^/]+)\/(file|preview)$/);
    if (!match) return null;
    if (!['GET', 'HEAD'].includes(method)) throw fail(405, 'This video export action does not support that method.');
    return { file: await open(match[1], match[2], match[3]) };
  }
  function close() {
    if (closing) return closing; closed = true;
    for (const job of queue.splice(0)) { job.detach(); pending.delete(job); job.controller.abort(); job.reject(stopped()); }
    running?.controller.abort(); closing = Promise.allSettled([...pending].map(job => job.promise)).then(() => undefined); return closing;
  }
  return { probe, frame, export: exportVideo, get, open, openSource, handle, close };
}
